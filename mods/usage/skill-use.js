// Which skills are used, and which installed ones aren't: the top of Usage's Skills tab.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { date } from "./format.js";
import { scan, scanPlugins } from "./skill-scan.js"; // shared/skill-scan.js

const FIRST = 12; // rows of each list until "Show all"
const bare = (name) => name.split(":").pop().trim(); // as scan.py names a skill: without its plugin

let installed = null, asked = false; // this Mac's skills, shared by every copy of Usage
/** Every installed skill, plugins' included: null until they're read, which the first ask starts. */
export function installedSkills(cx) {
  if (!asked) {
    asked = true;
    cx.spawn(async (cx) => {
      try { installed = [...await scan(null), ...(await scanPlugins()).flatMap((p) => p.skills)]; cx.notify(); } catch { asked = false; } // asked again on the next draw
    });
  }
  return installed;
}
/** ↻ reads them again; the last ones show until then. */
export const readSkillsAgain = () => { asked = false; };

/** Runs (sessions, and their sub-agents' own) in [from, to) that used each skill, most first, and the installed skills none
 *  did (null while `skills` is), each with when it was last used on record. One name in several places is one skill. */
export function useOf(sessions, { from, to, harnesses = null }, skills) {
  const seen = new Map();
  for (const s of sessions) if (!harnesses || harnesses.has(s.h)) for (const key of Object.keys(s.skills ?? {})) {
    const x = seen.get(key) ?? seen.set(key, { key, n: 0, last: 0 }).get(key);
    x.last = Math.max(x.last, s.start);
    if (s.start >= from && s.start < to) x.n++;
  }
  const used = [...seen.values()].filter((x) => x.n).sort((a, b) => b.n - a.n || b.last - a.last);
  if (!skills) return { used, idle: null, installed: 0 };
  const byName = new Map();
  for (const s of skills) {
    const name = bare(s.name), x = byName.get(name) ?? { name, sources: [], n: 0, last: null };
    const uses = [name, s.real.split("/").pop()].map((k) => seen.get(k)).filter(Boolean); // Claude calls it by name, the others read its folder
    byName.set(name, { name, sources: [...new Set([...x.sources, ...s.sources])], n: x.n + uses.reduce((n, u) => n + u.n, 0),
      last: uses.length ? Math.max(x.last ?? 0, ...uses.map((u) => u.last)) : x.last });
  }
  const idle = [...byName.values()].filter((x) => !x.n).map(({ name, sources, last }) => ({ name, sources, last }))
    .sort((a, b) => (a.last ?? 0) - (b.last ?? 0) || a.name.localeCompare(b.name));
  return { used, idle, installed: byName.size };
}

export const skillUse = {
  skillUse(t, { used, idle, installed }, p) {
    const w = this.inner(), nameW = Math.min(190, w * 0.4), bar = Math.max(24, w - nameW - 150 - 24), top = used[0]?.n ?? 1;
    const more = (id, flag, n) => (n <= FIRST ? null : div().id(id).pt(4).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this[flag] = !this[flag]; cx.notify(); }).child(this[flag] ? "Show fewer" : `Show all ${n}`));
    const list = (rows, flag, draw) => v_flex().gap(4).children([...(this[flag] ? rows : rows.slice(0, FIRST)).map(draw), more(`sk-${flag}`, flag, rows.length)].filter(Boolean));
    const name = (text) => div().w(nameW).flex_none().truncate().child(text);
    const row = () => h_flex().h(22).gap(12).items_center().text_size(12);
    const note = (text) => div().text_size(11).text_color(t.dim).child(text);
    const often = used.length ? [this.card(t, "How often each is used", note("runs, sub-agents' included"), list(used, "allUsed", (x) => row().child(name(x.key))
      .child(div().w(bar).flex_none().h(8).rounded(3).bg(t.raised).child(div().h(8).rounded(3).w(Math.max(2, (x.n / top) * bar)).bg(t.accent)))
      .child(div().w(50).flex_none().text_right().child(String(x.n)))
      .child(div().w(88).flex_none().text_right().text_size(11).text_color(t.dim).child(`last ${date(x.last)}`))))] : [];
    if (!idle?.length) return often;
    return [...often, this.card(t, `Not used in ${p.label}`, note(`${idle.length} of ${installed} installed`), list(idle, "allIdle", (x) => row().child(name(x.name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(x.sources.join(", ")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(x.last ? `last used ${date(x.last)}` : "no use on record"))))];
  },
};
