// Herdr's confirm dialog (mods/confirm), but Cancel is selected when it opens: Enter alone cancels, so a destructive
// action takes a deliberate → (or Tab) then Enter, or a click on its button. Esc cancels.
// Props: { title, detail, command: { name, args } } as confirm's, plus
//   name, path: what it acts on (a branch) and where, in a mono box (the path with home as ~, shortened in the middle);
//   action: the button's verb ("Delete"; none: no such button, only Cancel and extra); danger: draw it in the blocked colour;
//   warn (optional): a second consequence, on its own line with an amber dot; note (optional): another such line
//   (Spaces: commits only on its branch, which keeps them, or on no branch, or that it couldn't check);
//   facts (optional, a worktree's delete): { on, branch, changes, only, space, agents } as lib.js fate takes them. Then it
//   draws two lists, Deleted and Kept, with the folder's size once `du` answers there (the dialog never waits for it), and
//   is as tall as its content, so its opener passes no width or height;
//   extra (optional): { action, warn, command }, a destructive third choice: a red button at the far left, reached by
//   ← from Cancel (Tab wraps to it too), never selected when the dialog opens; its warn is a red line under the box.
// Every close (Confirm, Cancel, Esc) gives the keyboard back to where it was (shared emergence.over).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, props, theme, home, exec } from "herdr";
import { shortPath, step, duKb, sizeText, fate } from "./lib.js";
import { holdKeyboard, DIALOG, dialogButton } from "./dialog.js";

// Emergence's dialog standard (RECIPE "Dialogs"): 24px padding, 16px gaps, a 22px title row with the Esc chip, 32px
// buttons of which only the one Enter presses is filled; widths 440 / 480 / 560 / 680. Type is Herdr's (no font set), mono
// only for a path.

const WIDTH = 480;
const DU = 5000; // ms: then no size, and the program is stopped
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;

export default class ConfirmSafe extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus()); // the keyboard goes back where it was when this closes
    this.sel = props()?.extra ? 1 : 0; // the selected button, of [extra?, Cancel, action]: Cancel
    this.kb = null; // the folder's size in KB; null: not known (yet, or du failed)
    const p = props();
    if (p?.facts) cx.spawn(async (cx) => {
      this.kb = duKb(await exec("du", ["-sk", "--", p.path], { on: p.facts.on, timeout: DU }).catch(() => null));
      if (this.kb !== null) cx.notify();
    });
  }

  // `command`: what the pressed button runs (none: Cancel).
  done(command) {
    this.dialog.dismiss();
    if (command) run(command.name, command.args ?? {});
  }

  // The buttons left to right: [label, command (null: Cancel), red].
  buttons(p) {
    return [...(p.extra ? [[p.extra.action, p.extra.command, true]] : []), ["Cancel", null, false], ...(p.action ? [[p.action, p.command, !!p.danger]] : [])];
  }

  // Herdr closes a dialog on Esc itself (and on a click outside), past key(): this still runs.
  async close() { this.dialog.closed(); }

  key(e, cx) {
    const bs = this.buttons(props());
    if (e.key === "escape") this.done(null);
    else if (e.key === "enter") this.done(bs[this.sel]?.[1]);
    else if (["left", "right", "tab"].includes(e.key)) { this.sel = step(this.sel, e.key, bs.length); cx.notify(); }
    else return;
    cx.stop_propagation();
  }

  // What goes and what stays (a worktree's delete).
  lists(t, p) { // the red line under the extra button stays
    const f = fate(p.facts), head = (words) => div().font_semibold().text_color(t.foreground).child(words);
    const line = (icon, tint, el) => h_flex().gap(9).items_start()
      .child(h_flex().h(19).flex_none().items_center().child(svg(ICON(icon)).size(14).text_color(tint))).child(el.flex_1().min_w(0));
    const words = (text, red) => div().text_color(red ? t.blocked : t.foreground).child(text);
    // The folder's words and its path, on a line of its own. A remote machine's home isn't this one's.
    const folder = v_flex()
      .child(div().text_color(t.foreground).child(["The folder", p.facts.on && ` on ${p.facts.on}`, this.kb !== null && `, ${sizeText(this.kb)}`].filter(Boolean).join("")))
      .child(div().id("cs-path").font_family("Geist Mono").text_size(12).text_color(t.muted).truncate().tooltip(p.path)
        .child(shortPath(p.path, p.facts.on ? "" : home())));
    return v_flex().gap(14)
      .child(v_flex().gap(4).child(head("Deleted")).child(line("x", t.dim, folder))
        .children(f.goes.map(([text, red]) => line("x", red ? t.blocked : t.dim, words(text, red)))))
      .when(f.stays.length > 0, (el) => el.child(v_flex().gap(4).child(head("Kept"))
        .children(f.stays.map((text) => line("check", t.done, words(text))))))
      .children(f.notes.map((text) => h_flex().gap(8).items_center().text_color(t.muted)
        .child(div().size(6).flex_none().rounded(3).bg(t.working)).child(div().flex_1().min_w(0).child(text))))
      .when(Boolean(p.extra?.warn), (el) => el.child(div().text_color(t.blocked).child(p.extra?.warn ?? "")));
  }

  // Archive, close, and a delete whose opener read no facts: what it does, to what, and the lines that warn.
  plain(t, p) {
    return v_flex().flex_1().min_h(0).gap(10)
      .child(div().text_color(t.muted).child(p.detail))
      .child(v_flex().id("cs-what").px(12).py(8).gap(2).rounded(6).bg(t.surface).border_1().border_color(t.border)
        .tooltip(`${p.name}\n${p.path}`)
        .child(div().truncate().font_medium().text_color(t.foreground).child(p.name))
        .child(div().truncate().text_size(12).text_color(t.dim).child(shortPath(p.path, home()))))
      .children([p.warn, p.note].filter(Boolean).map((w) => h_flex().gap(8).items_center().text_color(t.muted)
        .child(div().size(6).flex_none().rounded(3).bg(t.working)).child(div().flex_1().min_w(0).child(w))))
      .when(Boolean(p.extra?.warn), (el) => el.child(h_flex().gap(8).items_center().text_color(t.blocked)
        .child(div().size(6).flex_none().rounded(3).bg(t.blocked)).child(div().flex_1().min_w(0).child(p.extra?.warn ?? ""))));
  }

  render() {
    const t = theme(), p = { title: "", detail: "", name: "", path: "", action: "", ...props() }; // empty: herdr-app check
    // RECIPE "Dialogs": only the selected button, the one Enter presses, is filled (solid; a destructive one in blocked), with ↵.
    // A click counted above 1 is the rest of a double-click that began before this opened (on a menu's item): ignored.
    const bs = this.buttons(p).map(([label, command, red], i) => dialogButton(t, `b${i}`, label, this.sel === i, red, (e) => { if (!(e?.click_count > 1)) this.done(command); }));
    const row = [p.extra ? bs[0] : null, div().flex_1(), ...bs.slice(p.extra ? 1 : 0)].filter(Boolean); // the extra stands apart, at the left
    const lists = Boolean(p.facts); // then as tall as what it says; else as big as its opener's window
    return v_flex().id("confirm-safe").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .map((el) => lists ? el.w(WIDTH) : el.size_full().min_h(0))
      .p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(h_flex().min_h(DIALOG.title).flex_none().items_center().gap(12)
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().text_color(t.foreground)
          .map((el) => lists ? el.child(`Delete ${p.name}?`) : el.truncate().child(p.title))) // a long branch name wraps
        .child(this.dialog.escChip(t)))
      .child(lists ? this.lists(t, p) : this.plain(t, p))
      .child(h_flex().gap(8).children(row));
  }
}
