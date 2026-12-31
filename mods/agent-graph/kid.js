// What one row under an agent says, in Trails and in the Map alike: its sign, its name, how it's going, what it cost.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { ago, costLabel, shellWriting, BREATH, STATE_WORD } from "./lib.js";
import { failures, kidTone } from "./rows.js";
import { MONO } from "./step-code.js";
import { glyph, ring, tick, hollow, needsYou } from "./marks.js";

const ran = (s) => (s.startedAt != null && (s.finishedAt ?? s.updatedAt) != null ? ago(0, Math.max(0, (s.finishedAt ?? s.updatedAt) - s.startedAt)) : null);
const lasted = (text) => (text === "now" ? "under 1m" : text);

/** The colour of its bar. */
export const toneOf = (t, d) => { const tone = kidTone(d); return tone === "idle" ? t.muted : t[tone]; };

/** How it's going: [sign, words, tone]. A failure is said before anything else. */
export function kidState(t, d, now, z = 1) {
  const bad = failures(d), { sub, shell } = d;
  const mark = (writing) => (writing ? hollow(t, z).border_color(t.foreground).loop("opacity", BREATH) : hollow(t, z)); // a script writing
  if (d.group) return [d.shellCard ? mark(shellWriting(d.lastOutput, now)) : null, bad ? `${bad} failed step${bad > 1 ? "s" : ""}` : d.shellCard ? `oldest ${ago(d.oldest, now)}` : "", bad ? t.blocked : t.muted];
  if (shell) {
    const wrote = shell.outputAt ? ago(shell.outputAt, now) : null;
    return [mark(shellWriting(shell.outputAt, now)), wrote ? (wrote === "now" ? "wrote just now" : `wrote ${wrote} ago`) : "no output", t.muted];
  }
  if (!sub) return d.status === "blocked" ? [needsYou(t, STATE_WORD.blocked, z), "", t.blocked]
    : [d.status === "working" ? ring(t, z) : d.status === "done" ? tick(t, z) : null, d.agent ? STATE_WORD[d.status] : d.kind ?? "", t.muted];
  const time = sub.running ? (sub.startedAt != null ? lasted(ago(sub.startedAt, now)) : "Working") : ran(sub) ? (ran(sub) === "now" ? "under 1m" : `ran ${ran(sub)}`) : `${ago(sub.updatedAt, now)} ago`;
  return [sub.running ? ring(t, z) : bad ? null : tick(t, z), bad ? `${bad} failed step${bad > 1 ? "s" : ""}` : time, bad ? t.blocked : t.muted];
}

export function kidStateEl(t, d, now, z = 1) {
  const [sign, words, tone] = kidState(t, d, now, z);
  return h_flex().flex_none().gap(6 * z).items_center().text_size(12 * z).text_color(tone).when(!!sign, (el) => el.child(sign)).when(!!words, (el) => el.child(words));
}

export const kidCost = (d) => (d.shell || d.shellCard ? "" : costLabel(d.group ? d.total : d.m ?? d.total ?? {}));

/** Its icon (a script's, a fold's) and name. A script is named by its command, so in the code font. */
export const kidName = (t, d, z = 1) => h_flex().flex_1().min_w(0).gap(6 * z).items_center()
  .when(!!d.group, (el) => el.child(glyph(d.folded ? "chevron-right" : "chevron-down", 13 * z).text_color(t.dim)))
  .when(!!d.shell, (el) => el.child(div().flex_none().text_size(11 * z).text_color(t.dim).child(">_")))
  .child(div().min_w(0).truncate().text_size(12 * z).text_color(d.group ? t.muted : t.foreground).when(!!d.shell, (el) => el.font_family(MONO).text_size(11.5 * z)).child(d.name));
