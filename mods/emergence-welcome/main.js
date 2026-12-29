// Welcome to Emergence: tabs-plus opens it once after an install or update, and Settings › Welcome reopens it. Six things
// to try, each ticking on first real use (shared welcome.tried.<id>, written by tabs-plus, inbox, side and jump); what
// the agent skills let your agents do; and the setup still missing. A card runs what its key runs. lib.js decides.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, shared, keys, run, exec, settings, knownAgents, props, closeOverlay } from "herdr";
import { cards, command, setup, CARDS } from "./lib.js";
import { holdKeyboard, dialogButton } from "./dialog.js";

// What an agent can be asked, thanks to the skills: [name, what it does, the words to copy].
const PROMPTS = [["Run another agent", "In a tab you can watch, then report back.", "Have Codex review this branch, read-only."],
  ["Explain with a drawing", "On the whiteboard: simple parts, then the whole.", "Draw how a request reaches the database."]];
const AGENTS = { claude: "Claude Code", codex: "Codex", pi: "pi", agy: "agy", omp: "omp", opencode: "OpenCode" };
const ok = (p) => p.then((r) => r.code === 0, () => false); // a missing program rejects: not there
// gh reads its stored token without going online (auth status checks it with GitHub); glab installed counts too.
const signedIn = async () => await ok(exec("gh", ["auth", "token"])) || await ok(exec("glab", ["--version"]));
// The theme setting is a name, or a {light, dark} pair.
const themeName = (s) => typeof s === "string" ? s : s?.dark ?? s?.light ?? null;

export default class EmergenceWelcome extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // Opened by itself (props.auto, tabs-plus after an install): it takes no keyboard and raises no dialog signal (the
    // sidebar's lists would wait on it); a click inside gives it the keyboard, so Esc works.
    this.dialog = props()?.auto ? this.quiet() : holdKeyboard(cx, () => this.handle.focus());
    this.checks = null;
    this.found = null;
    this.copied = null; // the words last copied
    cx.spawn(async (cx) => {
      const [gh, dot, known] = await Promise.all([signedIn(), ok(exec("dot", ["-V"])), knownAgents().catch(() => [])]);
      this.checks = { gh, dot };
      this.found = known.filter((a) => a.installed && AGENTS[a.key]).map((a) => AGENTS[a.key]);
      cx.notify();
    });
  }

  async close() { this.dialog.closed(); }

  quiet() {
    const dismiss = () => closeOverlay(props().overlay);
    return { dismiss, closed() {}, escChip: (t) => div().id("dialog-esc").flex_none().px(6).py(2).rounded(5).text_size(11)
      .text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(dismiss).child("Esc") };
  }

  // A card runs what its key runs; the welcome steps aside so the panel it opens has the keyboard.
  go(action) { this.dialog.dismiss(true); run(...command(action)); }

  // One thing to try: its mark (a tick once tried), what it's for, and the person's own keys for it.
  row(t, c) {
    const keycaps = c.key ? c.key.match(/[⌘⇧⌥⌃]|[^⌘⇧⌥⌃]+/g) : [];
    return h_flex().id(`ew-${c.id}`).flex_none().px(8).py(8).gap(14).items_center().rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.raised)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => this.go(c.action))
      .child(div().size(18).flex_none().flex().items_center().justify_center()
        .when(c.done, (el) => el.tooltip("Tried").text_size(15).text_color(t.done).child("✓"))
        .when(!c.done, (el) => el.child(svg(c.icon).size(18).text_color(t.muted))))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_medium().text_color(t.foreground).child(c.name))
        .child(div().text_size(12).text_color(t.muted).child(c.what)))
      .child(h_flex().flex_none().gap(3).children(keycaps.map((k) => div().h(20).min_w(20).px(5).flex().items_center().justify_center()
        .rounded(5).bg(t.raised).border_1().border_color(t.input).text_size(11).text_color(t.foreground).child(k))));
  }

  heading(t, text) {
    return div().flex_none().px(8).pt(22).pb(6).text_size(13).font_semibold().text_color(t.foreground).child(text);
  }

  // A line with a name, what it does, and a button at its right.
  line(t, name, what, button) {
    return h_flex().flex_none().mx(8).py(8).gap(20).items_center().border_b_1().border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_medium().text_color(t.foreground).child(name))
        .children([what].flat().filter(Boolean).map((w) => div().text_size(12).text_color(t.muted).child(w))))
      .when(Boolean(button), (el) => el.child(button));
  }

  copyButton(t, id, text, cx) {
    return div().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(dialogButton(t, id, this.copied === text ? "Copied" : "Copy", false, false, () => { cx.write_to_clipboard(text); this.copied = text; cx.notify(); }));
  }

  // What's missing first, with its fix.
  setupLines(t, cx) {
    const rows = setup(this.checks && { ...this.checks, theme: themeName(settings().theme) });
    const todo = rows.some((r) => r.state === "missing" || r.state === "off");
    return [this.heading(t, todo ? "Still to set up" : "Setup"), ...[...rows].sort((a, b) => (a.state === "ok") - (b.state === "ok")).map((r) =>
      this.line(t, r.state === "ok" ? `✓ ${r.name}` : r.name, r.note,
        r.fix ? dialogButton(t, `ew-fix-${r.id}`, "Turn on", false, false, () => run(...r.fix)) : r.copy ? this.copyButton(t, `ew-copy-${r.id}`, r.copy, cx) : null))];
  }

  render(cx) {
    const t = theme(), tried = Object.fromEntries(CARDS.map((c) => [c.id, shared(`welcome.tried.${c.id}`)]));
    const list = cards(keys(), tried), n = list.filter((c) => c.done).length;
    return v_flex().id("emergence-welcome").track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus()).on_key_down((e) => { if (e.key === "escape") this.dialog.dismiss(); })
      .size_full().min_h(0).rounded(14).bg(t.popover).text_size(13)
      .child(h_flex().h(52).flex_none().pl(24).pr(20).items_center().justify_between()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Emergence"))
        .child(this.dialog.escChip(t)))
      .child(v_flex().id("ew-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).pb(20)
        .child(div().relative().flex_none().h(150)
          .child(svg("mods/emergence-welcome/contours.svg").absolute().left(0).top(0).w(668).h(124).text_color(t.border))
          .child(v_flex().absolute().left(8).right(8).bottom(12).gap(6)
            .child(div().text_size(12).text_color(t.done).child("Installed: mods, keys and agent skills"))
            .child(div().max_w(440).text_size(26).line_height("31px").font_semibold().text_color(t.foreground).child("Run many agents without losing track of them"))
            .child(h_flex().gap(12).items_center()
              .child(div().flex_1().min_w(0).text_color(t.muted).child("Try each of these once. They tick off as you go."))
              .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child(`${n} / 6`))
              .child(div().w(120).h(4).flex_none().rounded(2).bg(t.border).child(div().h(4).rounded(2).bg(t.accent).w(Math.round(120 * n / 6)))))))
        .children(list.map((c) => this.row(t, c)))
        .child(this.heading(t, "Ask any agent to"))
        .children(PROMPTS.map(([name, what, words], i) => this.line(t, name, [what, `“${words}”`], this.copyButton(t, `ew-copy-${i}`, words, cx))))
        .child(div().flex_none().px(8).pt(6).text_size(11.5).text_color(t.dim).child(this.found === null ? "Looking for agents…"
          : this.found.length ? `Found here: ${this.found.join(", ")}` : "No agents found on this Mac yet."))
        .children(this.setupLines(t, cx)))
      .child(h_flex().flex_none().flex_wrap().px(24).py(12).gap(16).border_t_1().border_color(t.border).text_size(12).text_color(t.dim)
        .child("⌘⇧/ every key").child("⌘⌥, settings").child("⌘⇧L back to your old layout")
        .child("Opens once. Settings › Welcome brings it back."));
  }
}
