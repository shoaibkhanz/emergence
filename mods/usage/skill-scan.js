// Every agent skill on this Mac: the Library lists them, and a ticket can name some. Source of truth: shared/; copies are made by
// scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { exec, home, readTextFile } from "herdr";
import { mergeSkills, parseFrontMatter, pickPlugins } from "./skill-text.js";

export const ORDER = ["Agents", "Claude", "OpenCode", "Codex", "Project"];

// One line per SKILL.md found under each source: label, folder as found, real folder.
const SCAN = 'while [ $# -gt 1 ]; do l=$1; s=$2; shift 2; find -L "$s" -maxdepth 4 -name SKILL.md -type f 2>/dev/null | while IFS= read -r f; do d=${f%/SKILL.md}; printf "%s\\t%s\\t%s\\n" "$l" "$d" "$(cd -P "$d" 2>/dev/null && pwd -P)"; done; done';
const EXISTS = 'for d in "$@"; do [ -d "$d" ] && printf "%s\\n" "$d"; done';

const rows = (stdout) => stdout.split("\n").filter(Boolean).map((l) => { const [source, dir, real] = l.split("\t"); return { source, dir, real }; });

// SKILL.md front matter names and describes each skill; its body is the preview.
async function describe(skills) {
  await Promise.all(skills.map(async (s) => {
    let text = null;
    try { text = await readTextFile(`${s.real}/SKILL.md`); } catch {}
    const { meta, body } = parseFrontMatter(text ?? "");
    s.name = meta.name || s.real.split("/").pop();
    s.description = meta.description ?? "";
    s.body = text === null ? null : body;
  }));
  return skills;
}

/** Every skill in the folders agents read, and in the repository's: [{ name, description, real (its folder), body, sources }]. */
export async function scan(repo) {
  const h = home();
  const src = [["Agents", `${h}/.agents/skills`], ["Claude", `${h}/.claude/skills`], ["OpenCode", `${h}/.config/opencode/skills`], ["Codex", `${h}/.codex/skills`]];
  if (repo && repo !== h) src.push(["Project", `${repo}/.agents/skills`], ["Project", `${repo}/.claude/skills`]);
  const r = await exec("sh", ["-c", SCAN, "skills", ...src.flat()], { timeout: 20000 });
  return describe(mergeSkills(rows(r.stdout), ORDER));
}

// Installed Claude Code plugins, each with the skills it ships (many add only hooks, MCP or language servers).
export async function scanPlugins() {
  let installed;
  try { installed = JSON.parse(await readTextFile(`${home()}/.claude/plugins/installed_plugins.json`)).plugins; } catch { return []; }
  const paths = Object.values(installed ?? {}).flat().map((e) => e?.installPath).filter(Boolean);
  const found = new Set((await exec("sh", ["-c", EXISTS, "skills", ...paths])).stdout.split("\n"));
  const plugins = pickPlugins(installed, (p) => found.has(p));
  const r = await exec("sh", ["-c", SCAN, "skills", ...plugins.flatMap((p) => [p.id, `${p.real}/skills`])], { timeout: 20000 });
  const skills = await describe(mergeSkills(rows(r.stdout), plugins.map((p) => p.id)));
  await Promise.all(plugins.map(async (p) => {
    let meta = {};
    try { meta = JSON.parse(await readTextFile(`${p.real}/.claude-plugin/plugin.json`)) ?? {}; } catch {} // a missing file reads as null
    p.description = meta.description ?? "";
    p.version = meta.version || p.version;
    p.sources = [p.marketplace].filter(Boolean); // the skill window's chips when it opens the plugin's own folder
    p.skills = skills.filter((s) => s.sources[0] === p.id).map((s) => ({ ...s, sources: [p.name] }));
  }));
  return plugins;
}
