// The open sub-agent's or script's details, in the panel: along its bottom, or beside the rest when it's very wide.
// this.dock: { id (its row), view (details.js), n (its card) } | null. this.inDock: the arrow keys are in the details
// (you clicked them, or pressed Enter on the open row) rather than on the rows. Methods of AgentGraph (main.js).

import { div } from "gpui-kit";
import { openOverlay, focused } from "herdr";
import { detailRequest, shellRequest } from "./lib.js";
import { openDetails, stepDetails } from "./details.js";
import { WINDOW } from "./detail-head.js";
import { windowSize } from "./window-fit.js";
import { key } from "./facts.js";

export const SIDE_FROM = 1140, SIDE_W = 400; // beside the rest from this width, this wide
const SHARE = 0.46, MIN_H = 220; // along the bottom: this much of the height
const PAD_X = 32; // detail.js's own, both sides

/** Where it goes in a body of this size: { side, w, h }. */
export function dockPlace({ width, height }) {
  return width >= SIDE_FROM ? { side: true, w: SIDE_W, h: height } : { side: false, w: width, h: Math.min(Math.round(height * 0.7), Math.max(MIN_H, Math.round(height * SHARE))) };
}

/** What reads one card: its window's props, or null when it can't be read from here (another machine's, OpenCode's). */
export function detailProps(n) {
  const owners = this.everyone(), top = (i) => this.git.get(key(i.machine, i.cwd))?.v?.top ?? null;
  const base = { owner: n.owner, ownerName: owners.find((i) => i.id === n.owner)?.name ?? null, name: n.name, panel: this.panel };
  const shell = n.shell && shellRequest(n, owners, top), detail = n.sub && detailRequest(n, owners, top, this.subs ?? {});
  return shell ? { ...base, shell, info: n.shell } : detail ? { ...base, detail, sub: n.sub } : null;
}

// What the arrows step through: everything the same agent started, in the order its rows are in, folded away or not.
function around(id) {
  const all = this.kin?.get(id.split("#")[0]) ?? [], at = all.findIndex((x) => x.id === id);
  return { all, at };
}

export function openDock(n, cx, tab = null) {
  const p = this.detailProps(n);
  if (!p) return this.focusAgent(n);
  const host = this.dockHost ??= {
    dock: true, h: this.h,
    room: () => (this.size ? dockPlace(this.size).w : WINDOW.min) - PAD_X,
    tall: () => (this.size ? dockPlace(this.size).h : windowSize().height * 0.5),
    hidden: () => !this.shown(),
    can: (by) => { const { all, at } = around.call(this, this.dock.id); return at >= 0 && Boolean(all[at + by]); },
    step: (by, cx) => { const { all, at } = around.call(this, this.dock.id); if (all[at + by]) this.openDock(all[at + by], cx); },
    bigger: () => this.openWindow(this.dock.n),
    dismiss: (went) => { if (!went) this.closeDock(); else if (!this.panel) this.dismiss(); }, // gone to its agent: the panel comes along, the details still open
    text: () => { this.reading = true; }, // pressed text (readable): comes before the press here
    closed() {},
  };
  const was = this.dock?.view, next = tab ? { ...p, tab, atFailure: tab === "steps" } : p;
  this.dock = { id: n.id, n, view: was ? stepDetails(cx, was, next, host) : openDetails(cx, next, host) };
  this.sel = n.id;
  this.reveal(n.id);
}

export function closeDock() {
  this.dock?.view.close();
  this.dock = null;
  this.inDock = false;
}

// The same details in a window of their own: bigger, and over whatever else is open. The large popup closes first: a
// window doesn't sit over a popup.
export function openWindow(n) {
  const p = this.detailProps(n), { all, at } = around.call(this, n.id), tab = this.dock?.view.tab;
  if (!p) return this.focusAgent(n);
  this.handoff = true; // the window takes the keyboard: the side panel mustn't (close's emergence.back)
  this.closeDock();
  this.dismiss();
  const near = all.map((x) => this.detailProps(x)).filter(Boolean).map(({ detail, shell, info, name }) => ({ detail, shell, info, name }));
  const width = Math.max(WINDOW.min, Math.min(WINDOW.max, Math.round(windowSize().width * 0.9))); // room for Files' list beside a file
  openOverlay({ mod: "agent-graph", kind: "window", key: p.shell ? "shell-details" : "agent-details", width, height: 0.9, props: { ...p, ...(tab ? { tab } : {}), ...(at >= 0 ? { near, at } : {}) } });
}

export function dockView(t, cx, place) {
  const el = div().id("ag-dock").flex_none().overflow_hidden().bg(t.surface).border_color(this.inDock ? t.accent : t.border)
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      if (!this.reading) this.h.focus();
      this.reading = false;
      this.inDock = true;
      cx.notify();
      cx.timer.after(50, () => { if (focused()?.terminal) this.h.focus(); }); // text that took no keyboard: it isn't left in a terminal
    });
  return (place.side ? el.w(place.w).h_full().border_l(1) : el.w_full().h(place.h).border_t(1)).child(this.dock.view.render(cx));
}
