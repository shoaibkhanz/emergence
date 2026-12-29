// The model card: were its edits tested, where its time went, and its tool calls, sub-agents, cost, cache and what it's
// allowed to do, read from the agent's session log (cards.py) when it opens. The bar's model name opens it (props
// { popup: "model", answer, request }). A fact the harness doesn't log has no line.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, theme } from "herdr";
import { Card, heading, line, amount, facts } from "./card.js";
import { ctxDetail } from "./lib.js";

const TIMES = [["model", "Thinking and writing"], ["tools", "Running tools"], ["subs", "Waiting for sub-agents"], ["you", "Waiting for you"]];
export const dur = (ms) => {
  const m = Math.round(ms / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  return m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} days`;
};
const files = (list) => (list.length > 1 ? `${list[0]} and ${list.length - 1} more` : list[0]);

// The answer to "were its edits tested?": [words, whether it wants a look].
export function tested({ test, edited }, partial, now = Date.now()) {
  if (!test) {
    if (partial) return ["No test run found in the part of its log that was read.", edited.length > 0];
    return edited.length ? [`Nothing has been run to test its edit to ${edited[0]}.`, true] : ["It hasn't edited any files, so there's nothing to test.", false];
  }
  const n = [test.failed && `${test.failed} fail`, test.passed != null && `${test.passed} pass`].filter(Boolean).join(", ");
  const result = !test.verdict ? "its result isn't in the log" : n || (test.verdict === "pass" ? "it passed" : "it failed");
  const since = test.since.length ? `It has edited ${files(test.since)} since.` : "Nothing has been edited since.";
  return [`${test.command} ran ${dur(now - test.at)} ago: ${result}. ${since}`, test.verdict !== "pass" || test.since.length > 0];
}

export class ModelPopup extends Card {
  constructor(cx) { super("model", cx); }

  body(t, m, partial) {
    const [words, look] = tested(m, partial), total = TIMES.reduce((n, [k]) => n + m.time[k], 0);
    return [
      heading(t, "Were its edits tested?"),
      h_flex().flex_none().gap(8).items_start()
        .child(svg(look ? "mods/status-plus/info.svg" : "mods/workspace-chrome/circle-check.svg").size(14).flex_none().text_color(look ? t.working : t.muted))
        .child(div().flex_1().min_w(0).text_color(t.foreground).child(words)),
      ...(total > 0 ? [heading(t, `Where its ${dur(total)} went`),
        ...TIMES.filter(([k]) => m.time[k] > 0).map(([k, name]) => amount(t, name, m.time[k] / total, dur(m.time[k]), k === "you" ? t.accent : t.foreground))] : []),
      facts(t, [
        ["Tool calls", `${m.calls}, ${m.failed ? `${m.failed} failed` : "none failed"}`],
        ["Sub-agents", m.subs ? `${m.subs}, ${m.failedSteps ? `${m.failedSteps} step${m.failedSteps === 1 ? "" : "s"} failed` : "no failed steps"}` : "none"],
        m.cost != null && ["Cost", `$${m.cost.toFixed(2)} at API prices${m.subs ? ", with its sub-agents" : ""}`],
        m.cache != null && ["From cache", `${m.cache}% of its last request`],
        m.allowed && ["Allowed to", m.allowed],
      ]),
      ...(partial ? [line(t, "Only the newest part of a long log was read, so the counts are for that part.", t.dim)] : []),
    ];
  }

  render() {
    const t = theme(), a = props()?.answer, d = a ? ctxDetail(a) : null;
    const headline = d && h_flex().flex_none().gap(8).items_baseline()
      .child(div().text_size(17).font_semibold().text_color(t.foreground).child(d.model))
      .when(Boolean(a.effort), (el) => el.child(div().text_size(13).text_color(t.muted).child(`${a.effort} effort`)));
    const rest = this.read?.model ? this.body(t, this.read.model, this.read.partial)
      : [div().pt(16).text_size(12).text_color(t.dim).child(this.read?.error ?? (props()?.request ? "Reading its log…" : "Nothing read for this pane"))];
    return this.frame(t, "model-card", { title: div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Model"), about: d?.title ?? "" }, [headline, ...rest].filter(Boolean));
  }
}
