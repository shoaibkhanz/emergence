// The context card: tokens left before it compacts, about how many more turns, what fills it now (estimated from the
// session's log), the largest single things, and where it compacts and which setting says so. The bar (bar.js) opens
// this mod with its last answer from context.py (props { popup: "context", answer, request, live }): that draws at
// once, and cards.py's read of the log adds what fills it. Esc closes it and gives the keyboard back (dialog.js).

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, theme } from "herdr";
import { Card, heading, line, amount, facts } from "./card.js";
import { ctxDetail, ctxLegend } from "./lib.js";
import { kTok } from "./ctx-meter.js";
import { levelInk } from "./bar.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { contextInfo } from "./metric-info.js";

const PARTS = { output: "Command output", files: "Files it read", subs: "Sub-agents' answers", talk: "You and the agent", other: "Other tool results", rest: "Instructions and tools" };
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const ago = (ms) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export class ContextPopup extends Card {
  constructor(cx) {
    super("context", cx);
    this.info = false; // the ⓘ card, open (i)
  }

  // The log's read is the newer of the two, once it's in.
  answer() { return this.read?.ctx && !this.read.ctx.error ? this.read.ctx : props()?.answer ?? null; }

  key(e, cx) {
    if (e.key === "i" && this.answer()) { this.info = !this.info; cx.notify(); cx.stop_propagation(); }
    else if (e.key === "escape" && this.info) { this.info = false; cx.notify(); cx.stop_propagation(); }
    else super.key(e, cx);
  }

  body(t, a, d) {
    const about = a.estimate ? "~" : "", left = a.point ? Math.max(0, a.point - a.used) : null, ink = levelInk(t)[d.level];
    const got = this.read?.context, most = Math.max(1, ...(got?.fill ?? []).map(([, n]) => n));
    const headline = h_flex().flex_none().gap(8).items_baseline()
      .child(div().text_size(17).font_semibold().text_color(d.level === "ok" ? t.foreground : ink).child(left == null ? kTok(a.used) : `${about}${kTok(left)}`))
      .child(div().text_size(13).text_color(t.muted).child(left == null ? "tokens used" : `tokens left before ${d.title} compacts`));
    const share = a.used / (a.point || a.window || a.used);
    return [
      headline,
      ...(props()?.live && got?.turns != null ? [line(t, `About ${got.turns} more turn${got.turns === 1 ? "" : "s"}, going by its last few.`)] : []),
      div().flex_none().mt(12).h(10).w_full().rounded(5).overflow_hidden().bg(t.selected)
        .child(div().h_full().bg(d.level === "ok" ? t.foreground : ink).w(`${Math.max(0, Math.min(100, share * 100))}%`)),
      ...(!this.read ? [div().pt(16).text_size(12).text_color(t.dim).child(props()?.request ? "Reading its log…" : "")] : []),
      ...(this.read?.error ? [div().pt(16).text_size(12).text_color(t.dim).child(this.read.error)] : []),
      ...(got?.fill.length ? [heading(t, "What fills it now, estimated"),
        ...got.fill.map(([kind, n]) => amount(t, PARTS[kind] ?? kind, n / most, kTok(n)))] : []),
      ...(got?.big.length ? [heading(t, "The largest single things"), ...got.big.map((b) => h_flex().flex_none().py(4).gap(12).items_center().text_size(12)
        .child(div().flex_1().min_w(0).truncate().font_family("Geist Mono").text_color(t.foreground).child(b.what))
        .child(div().flex_none().text_color(t.muted).child(`${b.how} ${times(b.n)}`))
        .child(div().w(52).flex_none().text_right().text_color(t.foreground).child(kTok(b.tokens))))] : []),
      facts(t, [
        ...ctxLegend(a).filter(([kind]) => kind !== "left" || !a.point).map(([, name, value]) => [name, value]),
        a.point && ["Compacts at", `${about}${kTok(a.point)}${a.window ? ` of a ${kTok(a.window)} window` : ""}`],
        got && (got.compactedAt ? ["Compacted", ago(got.compactedAt)] : !this.read.partial && ["Compacted", "Not yet"]),
        ["Set by", d.setBy],
      ]),
      ...(this.read?.partial ? [line(t, "Only the newest part of a long log was read.", t.dim)] : []),
    ];
  }

  render() {
    const t = theme(), a = this.answer(), d = a ? ctxDetail(a) : null;
    const extra = d && infoDot(t, { mod: "status-plus", id: "context", info: contextInfo(a), open: this.info,
      onOpen: (open, cx) => { this.info = open; cx.notify(); } });
    return this.frame(t, "context-card", { title: div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Context"), about: d ? `${d.title}, ${d.model}` : "", extra },
      d ? this.body(t, a, d) : [div().text_color(t.dim).child("Nothing read for this pane")]);
  }
}
