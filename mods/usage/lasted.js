// Usage's "Did the work last?" card on Overview: of the work that reached main, and whose project then changed on 7 more
// days, how much is still there (outcomes.py; lib.js lastedOf).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { pct } from "./format.js";
import { FEW, untested } from "./lib.js";

const ANSWERS = [["stayed", "Stayed while its files changed"], ["alone", "Left alone, others changed"], ["replaced", "Mostly replaced"]];
// What isn't in the rate, the likeliest to be in it soon first.
const ASIDE = [["pending", "not worked out yet"], ["waiting", "not tested yet"], ["recent", "not on main, under 2 weeks old"], ["not_on_main", "not on main, or squash-merged"],
  ["no_lines", "with no code lines"], ["unknown", "can't be told"]];

export const asideOf = (x) => ASIDE.filter(([k]) => x[k]).map(([k, label]) => `${x[k]} ${label}`).join(" · ");

const quiet = (t, text) => div().text_size(12).text_color(t.muted).child(text);

export const lasted = {
  lastedCard(t, r, error) {
    const body = r.lasted ? this.lastedBody(t, r.lasted, error) : quiet(t, error ? `Couldn't read your repos' history: ${error}. Rescan (↻) to try again.` : "Reading your repos' history. The first time can take a few minutes.");
    return this.card(t, "Did the work last?", div().text_size(11).text_color(t.dim).child("after 7 days of changes"), body, this.about(t, "lasted", r));
  },

  lastedBody(t, x, error) {
    const ink = { stayed: t.done, alone: alpha(t.done, 0.45), replaced: alpha(t.muted, 0.55) };
    const aside = asideOf(x), W = this.width - 32 - 30, unit = `piece${x.tested === 1 ? "" : "s"} of work`;
    const head = x.rate
      ? h_flex().flex_wrap().gap_x(8).gap_y(2).items_baseline().child(div().text_size(20).line_height("26px").font_semibold().child(pct(x.rate.p))).child(div().text_size(13).child("held up"))
        .child(quiet(t, `${x.held} of ${x.tested} tested ${unit} · likely ${pct(x.rate.lo)}–${pct(x.rate.hi)}`))
      : quiet(t, x.tested ? `${x.held} of ${x.tested} tested ${unit} held up: too few for a rate (${FEW} or more).`
        : untested(x));
    const bar = h_flex().w(W).h(10).gap(1).rounded(4).overflow_hidden().bg(t.raised)
      .children(ANSWERS.filter(([k]) => x[k]).map(([k]) => div().h(10).w(Math.max(2, (x[k] / x.tested) * W - 1)).bg(ink[k])));
    const key = h_flex().flex_wrap().gap_x(20).gap_y(6).children(ANSWERS.map(([k, label]) => h_flex().gap(6).items_center().text_size(12)
      .child(div().size(10).flex_none().rounded(2).bg(ink[k])).child(label).child(div().text_color(t.muted).child(String(x[k])))));
    const lines = [x.kept != null && `A typical piece kept ${pct(x.kept)} of its lines.`,
      x.near && `In files changed again, ${pct(x.near.own)} of its lines stayed, against ${pct(x.near.older)} of the older lines there (${x.near.n} pieces).`].filter(Boolean).join(" ");
    return v_flex().gap(10).child(head).when(x.tested > 0, (el) => el.child(bar).child(key)).when(Boolean(lines), (el) => el.child(quiet(t, lines)))
      .when(Boolean(aside), (el) => el.child(div().text_size(11).text_color(t.dim).child(`Not in the rate: ${aside}`)))
      .when(Boolean(error), (el) => el.child(quiet(t, `From an earlier read: the last one failed (${error}). Rescan (↻) to try again.`)));
  },
};
