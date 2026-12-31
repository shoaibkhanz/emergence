// The "Still there later" line of Overview's "Was the work any good?": of the work that reached main, and whose project
// then changed on 7 more days, how much is still there (outcomes.py; lib.js lastedOf).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { pct } from "./format.js";
import { FEW, untested } from "./lib.js";

const ANSWERS = [["stayed", "Stayed while its files changed"], ["alone", "Left alone, others changed"], ["replaced", "Mostly replaced"]];
// What isn't in the rate, the likeliest to be in it soon first.
const ASIDE = [["pending", "not worked out yet"], ["waiting", "not tested yet"], ["recent", "not found on main, under 2 weeks old"], ["not_on_main", "not found on main"],
  ["no_lines", "with no code lines"], ["unknown", "can't be told"]];

export const asideOf = (x) => ASIDE.filter(([k]) => x[k]).map(([k, label]) => `${x[k]} ${label}`).join(", ");

const quiet = (t, text) => div().text_size(12).text_color(t.muted).child(text);

export const lasted = {
  lastedMeter(t, r, error) {
    const x = r.lasted, about = this.about(t, "lasted", r), label = "Still there after 7 days of changes";
    if (!x) return this.meter(t, label, about, null, [], error ? `Couldn't read your repos' history: ${error}. Rescan (↻) to try again.` : "Reading your repos' history. The first time can take a few minutes.");
    const ink = { stayed: t.done, alone: alpha(t.done, 0.45), replaced: alpha(t.muted, 0.55) };
    const aside = asideOf(x), unit = `piece${x.tested === 1 ? "" : "s"} of work`;
    const counts = x.rate ? `${x.held} of ${x.tested} tested ${unit} held up`
      : x.tested ? `${x.held} of ${x.tested} tested ${unit} held up: too few for a rate (${FEW} or more).` : untested(x);
    const key = h_flex().flex_wrap().gap_x(20).gap_y(6).children(ANSWERS.map(([k, name]) => h_flex().gap(6).items_center().text_size(12)
      .child(div().size(10).flex_none().rounded(2).bg(ink[k])).child(name).child(div().text_color(t.muted).child(String(x[k])))));
    const lines = [x.kept != null && `A typical piece kept ${pct(x.kept)} of its lines.`,
      x.near && `In files changed again, ${pct(x.near.own)} of its lines stayed, against ${pct(x.near.older)} of the older lines there (${x.near.n} pieces).`].filter(Boolean).join(" ");
    return this.meter(t, label, about, x.rate, x.tested ? ANSWERS.filter(([k]) => x[k]).map(([k]) => [x[k] / x.tested, ink[k]]) : [], counts,
      [x.tested > 0 && key, lines && quiet(t, lines), aside && div().text_size(11).text_color(t.dim).child(`Not in the rate: ${aside}`),
        error && quiet(t, `From an earlier read: the last one failed (${error}). Rescan (↻) to try again.`)]);
  },
};
