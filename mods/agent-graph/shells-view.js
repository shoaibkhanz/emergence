// An agent's background shells in the graph (lib shellItems): a dashed "7 shells" card that folds open like the earlier
// sub-agents' card, and a dashed card per shell. Methods of AgentGraph (main.js installs them on the prototype).

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { openOverlay } from "herdr";
import { shellLine, shellsLine, shellRequest, shellWriting, BREATH } from "./lib.js";
import { windowSize } from "./window-fit.js";

// One shell opened: its window over the graph (shell-detail.js), with its command and output. One that can't be read
// from here (another machine's) goes to its agent instead. top: an agent -> its repo's top folder.
export function openShell(n, top) {
  const owners = this.items(), req = shellRequest(n, owners, top);
  if (!req) return this.focusAgent(n);
  this.handoff = true; // the window takes the keyboard: the side panel mustn't (close's emergence.back)
  this.dismiss();
  const width = Math.max(640, Math.min(960, Math.round(windowSize().width * 0.8)));
  openOverlay({ mod: "agent-graph", kind: "window", key: "shell-details", width, height: 0.8,
    props: { shell: req, owner: n.owner, ownerName: owners.find((i) => i.id === n.owner)?.name ?? null, name: n.name, info: n.shell, panel: this.panel } });
}

// A shell's mark: a ring, never an agent's dot. It blinks while the shell is writing (lib shellWriting), and is still
// otherwise: open alone isn't news (a dev server is open for days).
export function shellMark(t, z, writing) {
  return div().size(7 * z).flex_none().rounded(4 * z).border_1().border_color(writing ? t.foreground : t.muted)
    .when(!!writing, (el) => el.loop("opacity", BREATH));
}

// The group card: a click (or Enter) opens it into a card per shell.
export function shellsCard(t, n, x, y, z) {
  const d = n.data, sel = this.sel === d.id;
  return this.card(t, n, x, y, z).border_dashed().cursor_pointer()
    .when(sel, (el) => el.bg(t.selected))
    .hover((s) => s.bg(sel ? t.selected : t.raised).border_color(t.input))
    .on_click((_e, cx) => { if (this.drag?.moved) return; this.sel = d.id; this.toggle(d); cx.notify(); })
    .tooltip(this.tip(d))
    .child(title(t, d.name, z, t.muted))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.shellMark(t, z, shellWriting(d.lastOutput, this.now)))
      .child(div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(shellsLine(d, this.now))));
}

// One shell: a click (or Enter) opens its window (openShell).
export function shellCard(t, n, x, y, z) {
  const d = n.data, sel = this.sel === d.id;
  return this.card(t, n, x, y, z).border_dashed().cursor_pointer()
    .when(sel, (el) => el.bg(t.selected))
    .hover((s) => s.bg(sel ? t.selected : t.raised).border_color(t.input))
    .on_click(() => { if (this.drag?.moved) return; this.sel = d.id; this.open(d); })
    .tooltip(this.tip(d))
    .child(title(t, d.name, z, t.foreground))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.shellMark(t, z, shellWriting(d.shell.outputAt, this.now)))
      .child(div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(shellLine(d.shell, this.now))));
}

const title = (t, name, z, color) => h_flex().gap(6 * z).items_center()
  .child(div().flex_none().text_size(11 * z).text_color(t.dim).child(">_"))
  .child(div().flex_1().min_w(0).truncate().text_size(13 * z).font_semibold().text_color(color).child(name));
