// One background shell's window: what a shell card opens (agent-graph's own mod, props { shell, owner, ownerName, name,
// info, panel }; info: the scan's facts, shown while it reads). Its whole command and the end of its output, as code,
// read by subagents.py --shell when it opens and every 5 s while it's open (the output grows); nothing is kept.
// ↵ goes to its agent (which can stop it), Esc closes.

import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, TextView } from "gpui-base";
import { run, props, theme, setShared } from "herdr";
import { ago } from "./lib.js";
import { holdKeyboard, DIALOG, dialogButton } from "./dialog.js";
import { shell as readShell } from "./subagents.js";

const LIVE_MS = 5000;
const FENCE = "`".repeat(6); // longer than any run of backticks a command or its output is likely to hold
const code = (text) => `${FENCE}\n${text}\n${FENCE}`;
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.floor(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export class ShellDetail {
  constructor(cx) {
    const p = props() ?? {};
    this.info = p.info ?? {};
    this.d = null; // subagents.py's answer: { command, description, by, output, more, bytes, outputAt }
    this.err = null;
    this.scroll = ScrollHandle.new();
    this.h = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.h.focus()); // the keyboard goes back where it was when this closes
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host calls made before a copy's first frame never resolve
      let misses = 0; // refreshes that failed in a row: three end the live loop
      for (;;) {
        const out = await readShell(p.shell);
        if (this.closed) return;
        if (out?.shell) { this.d = out.shell; this.err = null; misses = 0; }
        else if (!this.d || out?.error?.code === "gone") this.err = out?.error ?? { code: "failed", message: "Couldn't read it." };
        else misses++;
        cx.notify();
        if (this.d && !this.err) this.scroll.scroll_to_item(1); // the output's end: the newest lines
        if (this.err || misses >= 3) return;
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

  goToAgent() {
    if (props().panel) setShared("panel.carry", { id: "graph", at: Date.now() });
    run("agent.focus", { terminal: props().owner });
    this.dialog.dismiss(true); // went: the agent's terminal has the keyboard
  }

  key(e, cx) {
    if (e.key === "escape") this.dialog.dismiss();
    else if (e.key === "enter") this.goToAgent();
    else return;
    cx.stop_propagation();
  }

  // Its command: whole, selectable, or why it isn't there.
  command(t) {
    const c = this.d ? this.d.command : undefined;
    return v_flex().flex_none().gap(6)
      .child(div().text_size(12).font_medium().text_color(t.muted).child("Command"))
      .child(c ? TextView.markdown(`sh-cmd-${c.length}`, code(c)).selectable(true).scrollable(false).w_full().text_size(13)
        : div().text_size(12).text_color(t.dim).child(c === null ? "Its command isn't in a transcript Emergence can read." : "Reading…"));
  }

  // The end of its output, scrolled to its newest line.
  output(t, now) {
    const d = this.d;
    const head = !d ? "Output" : `${d.more ? "Its last lines" : "Output"} · ${size(d.bytes)}${d.outputAt ? ` · output ${ago(d.outputAt, now)} ago` : ""}`;
    return v_flex().flex_1().min_h(0).gap(6)
      .child(div().flex_none().text_size(12).font_medium().text_color(t.muted).child(head))
      .child(!d ? div().text_size(12).text_color(t.dim).child("Reading…")
        : !d.output ? div().text_size(12).text_color(t.dim).child("It hasn't written anything yet.")
        : v_flex().id("sh-out").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
          .child(TextView.markdown(`sh-out-${d.bytes}`, code(d.output)).selectable(true).scrollable(false).w_full().text_size(13))
          .child(div().h(1)));
  }

  render() {
    const t = theme(), p = props() ?? {}, i = this.info, now = Date.now(), by = this.d?.by ?? i.by;
    const facts = [p.ownerName && `from ${p.ownerName}`, by ? `started by its sub-agent: ${by}` : null,
      i.overran && "ran past its time limit", i.byDone && "its sub-agent finished"].filter(Boolean).join(" · ");
    return v_flex().id("ag-shell").track_focus(this.h).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(v_flex().flex_none().gap(4)
        .child(h_flex().h(DIALOG.title).items_center().gap(12)
          .child(div().flex_none().text_size(13).text_color(t.dim).child(">_"))
          .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(p.name ?? "Shell"))
          .when(i.startedAt != null, (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(`open ${ago(i.startedAt, now)}`)))
          .child(this.dialog.escChip(t)))
        .when(Boolean(facts), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(facts))))
      .child(this.err ? div().flex_1().text_color(t.muted).child(this.err.message)
        : v_flex().flex_1().min_h(0).gap(DIALOG.gap).child(this.command(t)).child(this.output(t, now)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child("↵ go to its agent, which can stop it · Esc closes"))
        .child(dialogButton(t, "sh-go", "Go to agent", true, false, () => this.goToAgent())));
  }
}
