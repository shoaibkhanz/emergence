// The top of a sub-agent's or a script's details, in the panel or in its window: its name, what it is to whom, its tabs,
// and what you can do. The name has a line of its own until there's room for everything on one.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, setShared } from "herdr";
import { dialogButton } from "./dialog.js";
import { windowSize } from "./window-fit.js";
import { DIALOG } from "./dialog.js";
import { glyph, iconButton } from "./marks.js";

export const ONE_LINE = 1000, SIDE_BY_SIDE = 640; // from these widths: the head on one line; two texts beside each other
export const WINDOW = { min: 680, max: 1000 }; // how wide its window opens

/** The px its content has: the panel says (host.room), else its window's. */
export const roomOf = (host) => host?.room?.() ?? Math.max(WINDOW.min, Math.min(WINDOW.max, Math.round(windowSize().width * 0.9))) - 2 * DIALOG.pad;

export const ended = (owner) => String(owner ?? "").startsWith("ended:"); // no terminal to go to

// To its agent's terminal. From the side panel, the panel comes along to the agent's space (tabs-plus: shared "panel.carry").
export function goToAgent(p, host) {
  if (ended(p.owner)) return;
  if (p.panel) setShared("panel.carry", { id: "graph", at: Date.now() });
  run("agent.focus", { terminal: p.owner });
  host.dismiss(true); // went: the agent's terminal has the keyboard
}

export function detailHead(t, { p, host, name, mark, line, notes = [], tabs, go }) {
  const W = roomOf(host), one = W >= (tabs ? ONE_LINE : 560);
  const title = (one ? v_flex().flex_1() : v_flex().w_full()).min_w(0).gap(3)
    .child(div().w_full().text_size(15).font_semibold().text_color(t.foreground).child(name))
    .child(h_flex().w_full().items_start().gap(7).text_size(12).text_color(t.muted).when(Boolean(mark), (el) => el.child(h_flex().h(18).flex_none().items_center().child(mark)))
      .child(div().flex_1().min_w(0).child(line)))
    .children(notes.filter(Boolean).map((x) => div().w_full().text_size(12).text_color(t.foreground).child(x)));
  const agent = ended(p.owner) ? div().flex_none().text_size(12).text_color(t.dim).child("Its agent has ended")
    : !host.dock ? dialogButton(t, "dt-go", "Go to agent", true, false, go)
    : h_flex().id("dt-go").h(26).px(10).flex_none().items_center().rounded(7).border_1().border_color(t.input).bg(t.raised).text_size(12).text_color(t.foreground)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(go).child("Go to agent");
  const acts = h_flex().flex_none().gap(2).items_center()
    .when(Boolean(host.can), (el) => el
      .child(iconButton(t, "dt-prev", "The one above", glyph("chevron-up"), (cx) => host.step(-1, cx), host.can(-1)))
      .child(iconButton(t, "dt-next", "The one below", glyph("chevron-down"), (cx) => host.step(1, cx), host.can(1))))
    .when(Boolean(host.bigger), (el) => el.child(iconButton(t, "dt-bigger", "Open in a window", svg("mods/agent-graph/expand.svg").size(13), host.bigger)))
    .child(host.dock ? iconButton(t, "dt-close", "Close (Esc)", glyph("x"), () => host.dismiss()) : host.escChip(t));
  return one ? h_flex().flex_none().w_full().items_start().gap(16).child(title).when(Boolean(tabs), (el) => el.child(tabs)).child(agent).child(acts)
    : v_flex().flex_none().w_full().gap(10).child(title)
      .child(h_flex().w_full().flex_wrap().gap(8).items_center().when(Boolean(tabs), (el) => el.child(tabs)).child(div().flex_1()).child(agent).child(acts));
}

/** Two texts beside each other, or one under the other where there's no room for both. */
export const pair = (host, a, b) => (roomOf(host) >= SIDE_BY_SIDE ? h_flex().w_full().items_start().gap(36) : v_flex().w_full().gap(22))
  .children([a, b].map((el) => (roomOf(host) >= SIDE_BY_SIDE ? el.flex_1().min_w(0) : el.w_full())));
/** Text you can select: a press on it leaves the keyboard with it, for ⌘C, where the panel would take it (dock.js). */
export const readable = (host, el) => el.on_mouse_down("left", () => host.text?.());
export const heading = (t, text, on = true) => div().flex_none().text_size(12).font_semibold().text_color(on ? t.foreground : t.muted).child(text);
export const clock = (at) => { const x = new Date(at); return `${x.getHours()}:${String(x.getMinutes()).padStart(2, "0")}`; };
