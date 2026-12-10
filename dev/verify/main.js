// Emergence's live check harness, dev only: never installed (install.sh links mods/ only); scripts/verify-live.sh
// links it in for one run and removes it after. A small window that holds the keyboard the way a panel does
// (shared/keyboard.js, the same comeBack), opens each of our dialogs with safe props, closes it by the id it got
// (Herdr runs the dialog's close(), as its own Esc does) and logs every change of who has the keyboard to
// <app>/data/verify-focus-<at>-<held|lost>.log. No mod's code is touched to check it.
//
// Commands (herdr-app do verify.<command>): open-<dialog> (the keys of DIALOGS), close, focus, quit.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { openOverlay, closeOverlay, props, theme, appHome, writeTextFile, nextCommand } from "herdr";
import { holder } from "./keyboard.js";

// Nothing here can act: confirm and the menu run a command no mod has, the sweep lists nothing, the port card is
// launchd's (pid 1: only ever closed, never Stop), the details are a sub-agent that doesn't exist.
const ORPHAN = { program: null, task: "", status: null, address: null, sub: false, probable: false, agent: false, tab: null,
  folder: null, branch: null, kind: "orphan", label: "verify", line1: "verify", line2: "", folderText: "", fact: "" };
const SERVER = { port: 65000, ports: [65000], pid: 1, command: "verify", cwd: "/tmp", url: "http://localhost:65000", web: false,
  key: "verify", kind: "server", network: false };
// name -> [mod, kind, width, height, props]: sized as their real openers size them.
export const DIALOGS = {
  confirm: ["confirm-safe", "window", 440, 242, { title: "Verify?", name: "verify", detail: "verify", path: "/tmp", warn: null,
    note: null, action: "Verify", danger: false, command: { name: "verify.noop" }, extra: null }],
  menu: ["row-menu", "popup", 230, 190, { items: [["Verify", "verify.noop", {}, "mods/row-menu/trash.svg"]] }],
  sweep: ["worktree-sweep", "window", 0.7, 0.85, { items: [], ticked: [] }],
  rename: ["rename-branch", "window", 440, 203, { on: null, path: "/tmp", branch: "verify", branches: [], pushed: null, agent: false, spaces: [], kept: false }],
  // Every note at once (renameHeight's 327): the tallest it gets, with nothing to rename (path /tmp isn't on "verify").
  renameall: ["rename-branch", "window", 440, 327, { on: null, path: "/tmp", branch: "verify", branches: [], pushed: "origin/feat/sidebar-worktree-keys-and-more", agent: true, spaces: [], kept: true }],
  port: ["port-card", "window", 560, 308, { server: SERVER, who: ORPHAN, ask: false }],
  details: ["agent-graph", "window", 1000, 0.9, { detail: { session: "00000000-0000-0000-0000-000000000000", harness: "claude",
    top: "/tmp", id: "a0000000000000000" }, owner: "ended:verify", name: "Verify", sub: null, panel: false }],
  system: ["status-plus", "window", 560, 600, { popup: true, tab: "cpu" }],
  welcome: ["emergence-welcome", "window", 880, 0.85, {}],
  keys: ["emergence-keys", "window", 680, 0.9, {}],
  settings: ["emergence-settings", "window", 560, 600, {}],
  jump: ["jump", "window", 880, 580, {}],
  // Not a dialog (no keyboard handoff): the canvas, for its drawing. fixtures/labels.excalidraw is four shapes at
  // rising heights with their words bound inside: drawn at a Herdr zoom other than 1, they must still line up.
  excalidraw: ["excalidraw", "window", 720, 480, { file: "fixtures/labels.excalidraw", window: true }],
};

export default class Verify extends View {
  init(_props, cx) {
    this.h = cx.focus_handle();
    this.ids = []; // the dialogs this opened, newest last
    this.held = null;
    this.kb = holder({ id: "verify", panel: false, focus: () => this.h.focus(), held: () => this.h.is_focused() });
    this.h.focus();
    cx.timer.every(100, (cx) => {
      const h = this.h.is_focused();
      if (h === this.held) return;
      this.held = h;
      writeTextFile(`${appHome()}/data/verify-focus-${Date.now()}-${h ? "held" : "lost"}.log`, "", null).catch(() => {});
      cx.notify(); // the holder's tick sees the change, as a panel's 250 ms timer does
    });
    cx.spawn(async (cx) => { for (;;) { this.command(await nextCommand()); cx.notify(); } });
  }

  command(c) {
    if (c === "focus") return this.h.focus();
    if (c === "quit") return closeOverlay(props().overlay);
    if (c === "close") { const id = this.ids.pop(); if (id) closeOverlay(id); return; }
    const d = c.startsWith("open-") && DIALOGS[c.slice(5)];
    if (!d) return;
    const [mod, kind, width, height, p0] = d;
    const p = p0.file ? { ...p0, file: `${appHome()}/mods/verify/${p0.file}` } : p0; // the fixture, through the link
    this.ids.push(openOverlay({ mod, kind, key: kind === "window" ? `verify-${mod}` : undefined, width, height, props: p }));
  }

  render(cx) {
    this.kb.tick(cx);
    const t = theme();
    return v_flex().id("verify").track_focus(this.h).size_full().p(12).gap(4).bg(t.popover).text_size(12)
      .child(div().text_color(t.foreground).child("Emergence live check"))
      .child(div().text_color(t.dim).child(`scripts/verify-live.sh is driving this · keyboard ${this.held ? "here" : "away"}`));
  }
}
