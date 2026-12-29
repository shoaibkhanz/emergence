// One background script's details: its whole command beside the end of its output, as code. In the Agents panel under (or
// beside) its row, or in a window of its own (agent-graph's own mod, props { shell, owner, ownerName, name, info, panel,
// near, at }; info: the scan's facts, shown while it reads). Read by subagents.py --shell when it opens and every 5 s
// while it's open and shows (the output grows); nothing is kept. ↵ goes to its agent (which can stop it), Esc closes.

import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, TextView } from "gpui-base";
import { props, theme } from "herdr";
import { ago, shellOutputHead, shellWriting } from "./lib.js";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { shell as readShell } from "./subagents.js";
import { detailHead, goToAgent, heading, readable, clock, roomOf, SIDE_BY_SIDE } from "./detail-head.js";
import { hollow, ring } from "./marks.js";
import { windowSize } from "./window-fit.js";

const LIVE_MS = 5000;
// A code block whose fence is longer than any run of backticks in the text, so the text can't close it (a shell's
// output is anyone's: a page it fetched, a file it printed).
const code = (text) => { const f = "`".repeat(Math.max(6, ...(text.match(/`+/g) ?? []).map((r) => r.length + 1))); return `${f}\n${text}\n${f}`; };

export class ShellDetail {
  // host: the panel, when it's drawn there (main.js dock), as Detail's.
  constructor(cx, p = props() ?? {}, host = null) {
    this.p = p;
    this.info = p.info ?? {};
    this.d = null; // subagents.py's answer: { command, by, output, more, bytes, outputAt } (a refresh's has no command, by)
    this.err = null; // the first read failed: nothing to show
    this.ended = null; // it ended, or stopped updating, after it showed something: that stays, with this note
    this.scroll = ScrollHandle.new();
    this.h = host?.h ?? cx.focus_handle();
    this.dialog = host ?? holdKeyboard(cx, () => this.h.focus()); // the keyboard goes back where it was when this closes
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host calls made before a copy's first frame never resolve
      let misses = 0; // refreshes that failed in a row: three end the live loop
      for (;;) {
        while (this.dialog.hidden?.() && !this.closed) await cx.sleep(1000); // its panel isn't showing: nothing is read
        if (this.closed) return;
        const out = await readShell(this.d ? { ...p.shell, command: false } : p.shell); // its command once: it never changes
        if (this.closed) return;
        const wrote = out?.shell && out.shell.bytes !== this.d?.bytes;
        if (out?.shell) { this.d = { ...this.d, ...out.shell }; misses = 0; }
        else if (!this.d) this.err = out?.error ?? { code: "failed", message: "Couldn't read it." };
        else if (out?.error?.code === "gone") this.ended = `${out.error.message} What it wrote is below.`;
        else if (++misses >= 3) this.ended = `Stopped updating: ${out?.error?.message ?? "Couldn't read it."}`;
        cx.notify();
        if (wrote) this.scroll.scroll_to_item(1); // to its newest lines, only when there are new ones: you may be reading up
        if (this.err || this.ended) return;
        await cx.sleep(LIVE_MS);
        if (this.closed) return;
      }
    });
  }

  // Herdr's close hook, forwarded by AgentGraph (this copy isn't the View).
  async close() {
    this.closed = true;
    this.dialog.closed();
  }

  key(e, cx) {
    if (e.key === "escape") this.dialog.dismiss();
    else if (e.key === "enter") goToAgent(this.p, this.dialog);
    else return;
    cx.stop_propagation();
  }

  // Its command: whole, selectable, or why it isn't there.
  command(t) {
    const c = this.d ? this.d.command : undefined;
    return readable(this.dialog, v_flex()).gap(8).child(heading(t, "Command"))
      .child(c ? TextView.markdown(`sh-cmd-${c.length}`, code(c)).selectable(true).scrollable(false).w_full().text_size(13)
        : div().w_full().text_color(t.muted).child(c === null ? "Its command isn't in a transcript Emergence can read." : "Reading…"))
      .child(div().text_size(12).text_color(t.dim).child("Only the agent can stop it."));
  }

  // The end of its output, scrolled to its newest line.
  output(t, now) {
    const d = this.d;
    const head = shellOutputHead(d, now);
    return v_flex().flex_1().min_h(0).min_w(0).gap(8)
      .child(heading(t, head))
      .child(!d ? div().text_color(t.muted).child("Reading…")
        : !d.output ? div().text_color(t.muted).child("It hasn't written anything yet.")
        : readable(this.dialog, v_flex()).id("sh-out").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
          .child(TextView.markdown(`sh-out-${d.bytes}`, code(d.output)).selectable(true).scrollable(false).w_full().text_size(13))
          .child(div().h(1)));
  }

  // "Started by Margo's sub-agent Build piece 5 at 12:47, last wrote 3m ago", then what to know about it.
  line(now) {
    const { startedAt, overran, byDone } = this.info, by = this.d?.by ?? this.info.by, who = this.p.ownerName, wrote = this.d?.outputAt ?? this.info.outputAt;
    const from = by ? `Started by ${who ? `${who}'s sub-agent ` : "the sub-agent "}${by}` : who ? `Started by ${who}` : "Started";
    const last = this.d?.read || (!wrote && this.d?.bytes) ? "" : wrote ? `, last wrote ${ago(wrote, now) === "now" ? "just now" : `${ago(wrote, now)} ago`}` : ", wrote nothing yet"; // read: what its agent last read, when isn't its writing
    return [`${from}${startedAt != null ? ` at ${clock(startedAt)}, open ${ago(startedAt, now) === "now" ? "less than a minute" : ago(startedAt, now)}` : ""}${last}.`,
      overran && "It ran past its time limit.", byDone && "Its sub-agent has finished."].filter(Boolean).join(" ");
  }

  render() {
    const t = theme(), now = Date.now(), beside = roomOf(this.dialog) >= SIDE_BY_SIDE;
    const head = detailHead(t, { p: this.p, host: this.dialog, name: this.p.name ?? "Script", line: this.line(now), notes: [this.ended], go: () => goToAgent(this.p, this.dialog),
      mark: this.ended || this.err ? hollow(t) : shellWriting(this.d?.outputAt ?? this.info.outputAt, now) ? ring(t) : hollow(t) });
    const body = this.err ? div().flex_1().text_color(t.muted).child(this.err.message)
      : beside ? h_flex().w_full().flex_1().min_h(0).items_stretch().gap(36)
        .child(v_flex().id("sh-cmd").flex_1().min_w(0).min_h(0).overflow_y_scroll().child(this.command(t))).child(this.output(t, now))
      : v_flex().w_full().flex_1().min_h(0).gap(18) // a long command scrolls: its output always has the larger part
        .child(v_flex().id("sh-cmd").flex_none().max_h(Math.round((this.dialog.tall?.() ?? windowSize().height * 0.8) * 0.25)).overflow_y_scroll().child(this.command(t))).child(this.output(t, now));
    if (this.dialog.dock) return v_flex().id("ag-shell").size_full().min_h(0).px(16).pt(14).pb(12).gap(14).text_size(13).child(head).child(body);
    return v_flex().id("ag-shell").track_focus(this.h).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(head).child(body)
      .child(div().flex_none().w_full().truncate().text_size(12).text_color(t.muted).child("↵ its agent, Esc closes"));
  }
}
