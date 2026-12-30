// Host-free logic for the skills mod: ranking, file grouping. Reading a skill's text is skill-text.js's.
import { imageKind } from "./file-image.js";

const subsequence = (w, s) => { let i = 0; for (const c of s) if (c === w[i]) i++; return i === w.length; };
const byName = (a, b) => a.name.localeCompare(b.name);

/** Every query word must hit the name or description. Name hits outrank description hits;
 *  a loose in-order letter match on the name ("brst" → brainstorming) ranks last. */
export function rankSkills(skills, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...skills].sort(byName);
  const scored = [];
  for (const s of skills) {
    const name = s.name.toLowerCase(), desc = (s.description ?? "").toLowerCase();
    let score = name === words.join(" ") || name === words.join("-") ? 1000 : 0;
    for (const w of words) {
      const i = name.indexOf(w);
      if (i === 0) score += 100;
      else if (i > 0) score += /[-_ ]/.test(name[i - 1]) ? 60 : 40;
      else if (desc.includes(w)) score += 10;
      else if (w.length > 2 && subsequence(w, name)) score += 5;
      else { score = -1; break; }
    }
    if (score >= 0) scored.push([score, s]);
  }
  return scored.sort((a, b) => b[0] - a[0] || byName(a[1], b[1])).map((x) => x[1]);
}

// The list's headings, by the folder a skill is in (its first source): who reads that folder.
const GROUPS = { Agents: ["Shared by your agents", "~/.agents/skills"], Claude: ["Claude Code's", "~/.claude/skills"],
  OpenCode: ["OpenCode's", "~/.config/opencode/skills"], Codex: ["Codex's", "~/.codex/skills"], Project: ["This repo's", ".agents and .claude in the repo"] };

/** Skills → [{title, path, skills}], in `order`, empty groups left out. */
export const groupSkills = (skills, order) => order.map((source) => ({ title: GROUPS[source]?.[0] ?? source, path: GROUPS[source]?.[1] ?? "",
  skills: skills.filter((s) => s.sources[0] === source) })).filter((g) => g.skills.length);

/** The All / Claude Code / Codex and others filter: a skill in several folders counts for each. */
export const byWho = (skills, who) => (who === "claude" ? skills.filter((s) => s.sources.includes("Claude") || s.sources.includes("Project"))
  : who === "others" ? skills.filter((s) => s.sources.some((x) => x !== "Claude")) : skills);

const ASSET = /\.(png|jpe?g|gif|webp|ico|icns|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|tar|jar|ttf|otf|woff2?|eot|mp[34]|mov|wav|ogg|webm|db|sqlite|bin|exe|dylib|so|o|a|pyc|class|xlsx?|docx?|pptx?|key|numbers|pages)$/i;
/** "md" renders as markdown, "code" in a read-only editor, "image" as its picture (file-image.js), "asset" is only listed. */
export const fileKind = (path) => (/\.(md|mdx|markdown)$/i.test(path) ? "md" : imageKind(path) ? "image" : ASSET.test(path) ? "asset" : "code");

/** SKILL.md, references/ docs, other docs, scripts/, other code, assets; by path within each. */
export function sortFiles(files) {
  const group = ({ path }) => {
    if (path === "SKILL.md") return 0;
    const k = fileKind(path);
    return k === "md" ? (path.startsWith("references/") ? 1 : 2) : k === "code" ? (path.startsWith("scripts/") ? 3 : 4) : 5;
  };
  return [...files].sort((a, b) => group(a) - group(b) || a.path.localeCompare(b.path));
}

/** `wc -c` lines ("  123 /abs/dir/a/b") under `dir` → [{path: "a/b", size}], without the total line. */
export function parseListing(stdout, dir) {
  const out = [];
  for (const line of stdout.split("\n")) {
    const m = /^\s*(\d+) (.+)$/.exec(line);
    if (m && m[2].startsWith(`${dir}/`)) out.push({ path: m[2].slice(dir.length + 1), size: +m[1] });
  }
  return sortFiles(out);
}

/** A link clicked in `current`'s markdown → the skill file it names, or null (external / unknown). */
export function resolveLink(url, paths, current) {
  let p = url.replace(/[#?].*$/, "");
  if (/^https?:/i.test(p) || /^mailto:/i.test(p)) return null;
  p = decodeURIComponent(p.replace(/^file:\/\//i, ""));
  const parts = current.split("/").slice(0, -1);
  for (const seg of p.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  const rel = parts.join("/");
  if (paths.includes(rel)) return rel;
  return paths.filter((f) => p === f || p.endsWith(`/${f}`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

export const formatSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
