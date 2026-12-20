// Usage's "Did CI pass first time?" card on Overview: of the pull requests agents opened (gh pr create), how many had a
// pass as CI's first answer (ci.py; lib.js ciOf).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { pct } from "./format.js";
import { FEW, unanswered, ciAsideOf } from "./lib.js";

const quiet = (t, text) => div().text_size(12).text_color(t.muted).child(text);

export const ciCard = {
  // `asked`: GitHub's trouble on the last run (gh signed out, offline…); `error`: why ci.py itself failed.
  ciCard(t, r, asked, error) {
    const body = r.ci ? this.ciBody(t, r.ci, asked, error)
      : quiet(t, error ? `Couldn't work out CI: ${error}. Rescan (↻) to try again.` : "Asking GitHub about your agents' pull requests.");
    return this.card(t, "Did CI pass first time?", div().text_size(11).text_color(t.dim).child("pull requests agents opened"), body, this.about(t, "ci", r));
  },

  ciBody(t, x, asked, error) {
    const ink = { passed: t.done, failed: alpha(t.muted, 0.55) }, W = this.width - 32 - 30;
    const unit = `pull request${x.tested === 1 ? "" : "s"}`, aside = ciAsideOf(x);
    const head = x.rate
      ? h_flex().flex_wrap().gap_x(8).gap_y(2).items_baseline().child(div().text_size(20).line_height("26px").font_semibold().child(pct(x.rate.p)))
        .child(div().text_size(13).child("passed first time")).child(quiet(t, `${x.passed} of ${x.tested} answered ${unit} · likely ${pct(x.rate.lo)}–${pct(x.rate.hi)}`))
      : quiet(t, x.tested ? `${x.passed} of ${x.tested} answered ${unit} passed first time: too few for a rate (${FEW} or more).` : unanswered(x));
    const bar = h_flex().w(W).h(10).gap(1).rounded(4).overflow_hidden().bg(t.raised)
      .children(["passed", "failed"].filter((k) => x[k]).map((k) => div().h(10).w(Math.max(2, (x[k] / x.tested) * W - 1)).bg(ink[k])));
    const key = h_flex().flex_wrap().gap_x(20).gap_y(6).children([["passed", "Passed first time"], ["failed", "Failed first"]].map(([k, label]) =>
      h_flex().gap(6).items_center().text_size(12).child(div().size(10).flex_none().rounded(2).bg(ink[k])).child(label).child(div().text_color(t.muted).child(String(x[k])))));
    const most = x.failedFirst.length ? `Failed first most often: ${x.failedFirst.map(([name, n]) => `${name} (${n})`).join(", ")}.` : "";
    const trouble = [asked && `GitHub couldn't be asked on the last run: ${asked}.`, error && `From an earlier run: the last one failed (${error}). Rescan (↻) to try again.`].filter(Boolean).join(" ");
    return v_flex().gap(10).child(head).when(x.tested > 0, (el) => el.child(bar).child(key)).when(Boolean(most), (el) => el.child(quiet(t, most)))
      .when(Boolean(aside), (el) => el.child(div().text_size(11).text_color(t.dim).child(`Not in the rate: ${aside}`)))
      .when(Boolean(trouble), (el) => el.child(quiet(t, trouble)));
  },
};
