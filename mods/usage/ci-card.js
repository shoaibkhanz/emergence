// The "Passed CI first time" line of Overview's "Was the work any good?": of the pull requests agents opened (gh pr
// create), how many had a pass as CI's first answer (ci.py; lib.js ciOf).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { FEW, unanswered, ciAsideOf } from "./lib.js";

const quiet = (t, text) => div().text_size(12).text_color(t.muted).child(text);

export const ciCard = {
  // `asked`: GitHub's trouble on the last run (gh signed out, offline…); `error`: why ci.py itself failed.
  ciMeter(t, r, asked, error) {
    const x = r.ci, about = this.about(t, "ci", r), label = "Passed CI first time";
    if (!x) return this.meter(t, label, about, null, [], error ? `Couldn't work out CI: ${error}. Rescan (↻) to try again.` : "Asking GitHub about your agents' pull requests.");
    const ink = { passed: t.done, failed: alpha(t.muted, 0.55) };
    const unit = `pull request${x.tested === 1 ? "" : "s"} your agents opened`, aside = ciAsideOf(x);
    const counts = x.rate ? `${x.passed} of ${x.tested} answered ${unit} passed first time`
      : x.tested ? `${x.passed} of ${x.tested} answered ${unit} passed first time: too few for a rate (${FEW} or more).` : unanswered(x);
    const key = h_flex().flex_wrap().gap_x(20).gap_y(6).children([["passed", "Passed first time"], ["failed", "Failed first"]].map(([k, name]) =>
      h_flex().gap(6).items_center().text_size(12).child(div().size(10).flex_none().rounded(2).bg(ink[k])).child(name).child(div().text_color(t.muted).child(String(x[k])))));
    const most = x.failedFirst.length ? `Failed first most often: ${x.failedFirst.map(([name, n]) => `${name} (${n})`).join(", ")}.` : "";
    const trouble = [asked && `GitHub couldn't be asked on the last run: ${asked}.`, error && `From an earlier run: the last one failed (${error}). Rescan (↻) to try again.`].filter(Boolean).join(" ");
    return this.meter(t, label, about, x.rate, x.tested ? ["passed", "failed"].filter((k) => x[k]).map((k) => [x[k] / x.tested, ink[k]]) : [], counts,
      [x.tested > 0 && key, most && quiet(t, most), aside && div().text_size(11).text_color(t.dim).child(`Not in the rate: ${aside}`), trouble && quiet(t, trouble)]);
  },
};
