// Usage's "Was the work any good?": one line per question (ran smoothly, passed CI first time, still there later), its
// rate with the likely range, and what lies behind it. No rate where lib.js says there's too little to tell.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { wilson } from "./lib.js";
import { pct } from "./format.js";
import { PARTS } from "./thin-bar.js"; // shared/thin-bar.js

export const quality = {
  quality(t, r) {
    const x = r.tiles, ok = Math.round(x.smooth * x.sessions), before = this.sel?.kind !== "days" && x.before && x.prev > 0 && x.smoothPrev != null;
    const points = before ? Math.round((x.smooth - x.smoothPrev) * 100) : null;
    const smooth = x.smooth == null ? null : this.meter(t, "Ran smoothly", this.about(t, "smooth", r), wilson(ok, x.sessions),
      [[x.smooth, t.done]], `${ok} of ${x.sessions} session${x.sessions === 1 ? "" : "s"}: no abort, API error or compaction${before ? `. ${points >= 0 ? "+" : ""}${points} pts on the period before` : ""}`);
    // CI only where an agent opened a pull request, or asking failed.
    const ci = this.ciAsked?.prs?.length || this.ciError ? this.ciMeter(t, r, this.ciAsked?.error, this.ciError) : null;
    return this.card(t, "Was the work any good?", null, v_flex().gap(20).children([smooth, ci, this.lastedMeter(t, r, this.workError)].filter(Boolean)));
  },

  // label and its ⓘ, the rate at the right; the bar (parts: [share, colour]) with the likely range as a line under it; the
  // counts; then `more`. No rate, no line; no parts, no bar.
  meter(t, label, about, rate, parts, counts, more = []) {
    const W = this.inner();
    return v_flex().gap(6)
      .child(h_flex().gap(4).items_center().child(div().text_size(13).child(label)).when(Boolean(about), (el) => el.child(about)).child(div().flex_1())
        .when(Boolean(rate), (el) => el.child(div().text_size(15).font_semibold().child(pct(rate.p)))))
      .when(parts.length > 0, (el) => el.child(div().relative().w(W).h(PARTS + 5)
        .child(h_flex().w(W).h(PARTS).gap(1).rounded(PARTS / 2).overflow_hidden().bg(t.raised)
          .children(parts.map(([share, ink]) => div().h(PARTS).w(Math.max(2, share * W - 1)).bg(ink))))
        .when(Boolean(rate), (bar) => bar.child(div().absolute().top(PARTS + 3).h(2).left(rate.lo * W).w(Math.max(2, (rate.hi - rate.lo) * W)).bg(t.foreground)))))
      .child(div().text_size(12).text_color(t.muted).child(rate ? `${counts}. Likely ${pct(rate.lo)}–${pct(rate.hi)}.` : counts))
      .children(more.filter(Boolean));
  },
};
