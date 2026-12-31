// What a skill's files say, and which are the same skill: no Herdr here (skill-scan.js reads them). Source of truth: shared/; copies are made by
// scripts/sync-shared.sh and checked in CI. Don't edit a copy.

const fold = (lines) => lines.reduce((s, l) => (!l ? s + "\n" : s && !s.endsWith("\n") ? `${s} ${l}` : s + l), "");

function scalar(first, more) {
  const block = /^([|>])[+-]?\d*[+-]?\s*(#.*)?$/.exec(first);
  if (block) {
    while (more.length && !more[more.length - 1].trim()) more.pop();
    const indent = Math.min(...more.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
    const lines = more.map((l) => l.slice(indent).trimEnd());
    return (block[1] === "|" ? lines.join("\n") : fold(lines.map((l) => l.trim()))).trimEnd();
  }
  const text = fold([first, ...more].map((l) => l.trim()));
  const q = text[0];
  if (q === '"') {
    let out = "";
    for (let i = 1; i < text.length; i++) {
      const c = text[i];
      if (c === '"') return out;
      if (c !== "\\") { out += c; continue; }
      const n = text[++i];
      if (n === "u") { out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16)); i += 4; }
      else out += { n: "\n", t: "\t", r: "", 0: "\0" }[n] ?? n ?? "";
    }
    return out;
  }
  if (q === "'") {
    let out = "";
    for (let i = 1; i < text.length; i++) {
      if (text[i] !== "'") out += text[i];
      else if (text[i + 1] === "'") { out += "'"; i++; }
      else return out;
    }
    return out;
  }
  return text.replace(/(^|\s)#.*$/, "").trim();
}

/** `---` YAML front matter → { meta: {key: string}, body }. Only flat `key: value` scalars matter here;
 *  nested maps are kept as their folded text. Missing or unterminated front matter → { meta: {}, body: text }. */
export function parseFrontMatter(text) {
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const m = /^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { meta: {}, body: text };
  const lines = (m[1] ?? "").split("\n"), meta = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z0-9_-]+)[ \t]*:(?:[ \t]+(.*))?$/.exec(lines[i]);
    if (!kv) continue;
    const more = [];
    while (i + 1 < lines.length && (/^[ \t]/.test(lines[i + 1]) || !lines[i + 1].trim())) more.push(lines[++i]);
    meta[kv[1]] = scalar(kv[2] ?? "", more);
  }
  return { meta, body: text.slice(m[0].length) };
}

/** Scan rows {source, dir, real} → one skill per real folder with every source carrying it (in `order`).
 *  A SKILL.md nested inside another skill (a template, say) isn't a skill of its own. */
export function mergeSkills(rows, order) {
  const dirs = new Set(rows.map((r) => r.dir)), byReal = new Map();
  const nested = (dir) => { for (let p = dir; (p = p.slice(0, p.lastIndexOf("/"))); ) if (dirs.has(p)) return true; return false; };
  for (const r of rows) {
    if (!r.real || nested(r.dir)) continue;
    if (!byReal.has(r.real)) byReal.set(r.real, { real: r.real, dir: r.dir, sources: [] });
    const s = byReal.get(r.real);
    if (!s.sources.includes(r.source)) s.sources.push(r.source);
  }
  const out = [...byReal.values()];
  for (const s of out) s.sources.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return out;
}

/** installed_plugins.json `plugins` → one {id, name, marketplace, real (its folder), version} per plugin whose folder
 *  exists (`exists(path)`); a user install wins over a project one. */
export function pickPlugins(installed, exists) {
  const out = [];
  for (const [id, entries] of Object.entries(installed ?? {})) {
    const e = [].concat(entries).sort((a, b) => (b?.scope === "user") - (a?.scope === "user")).find((x) => x?.installPath && exists(x.installPath));
    const at = id.lastIndexOf("@");
    if (e) out.push({ id, name: at > 0 ? id.slice(0, at) : id, marketplace: at > 0 ? id.slice(at + 1) : "", real: e.installPath, version: e.version ?? "" });
  }
  return out;
}
