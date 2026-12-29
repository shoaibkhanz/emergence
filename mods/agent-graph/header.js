// The panel's top row: Active | All, the hours, Trails | Map, and the buttons; two rows in a narrow panel. A method of
// AgentGraph (main.js installs it).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run } from "herdr";
import { filterCounts, activeNudge } from "./lib.js";
import { RANGES } from "./history.js";
import { ICON } from "./facts.js";

const ONE_ROW = 560, WHOLE_WORDS = 760, HINT = 1000, TITLE = 330; // px of panel each needs

export function header(t, items) {
  const W = this.panel ? this.size?.width ?? Infinity : Infinity, map = this.mode === "map";
  const n = filterCounts(items);
  const icon = (id, tip, onClick, art) => h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6).text_color(t.muted).cursor_pointer().tooltip(tip)
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { onClick(cx); cx.notify(); }).child(art);
  // Active | All (A), each with what it shows: decided each time the panel opens (lib openOnActive), then yours.
  const pick = (active) => { if (this.activeOnly !== active) { this.activeOnly = active; this.view = null; this.nudge = false; } };
  // On All, a dot by the Active count says Active has something for you: amber when an agent needs you, else blue.
  const lit = activeNudge(items, { onAll: !this.activeOnly, armed: this.nudge }), tone = lit === "blocked" ? t.blocked : t.working;
  const box = (id, on, tip, onClick) => h_flex().id(id).h(20).px(W < ONE_ROW ? 6 : 8).gap(5).flex_none().items_center().rounded(5).text_size(12).cursor_pointer()
    .tooltip(tip).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.background))
    .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { onClick(); cx.notify(); });
  const group = (id) => h_flex().id(id).h(24).p(2).gap(2).flex_none().items_center().rounded(7).bg(t.raised);
  const seg = (id, active, label, count, tip) => box(id, this.activeOnly === active, tip, () => pick(active))
    .child(label).when(active && !!lit, (el) => el.child(div().size(6).rounded_full().bg(tone)))
    .child(div().text_size(11).text_color(active && lit ? tone : t.dim).child(String(count)));
  const filter = group("ag-filter")
    .child(seg("ag-active", true, "Active", n.active, lit === "blocked" ? "An agent needs you: Active shows only what's going on (A)"
      : lit ? "Agents are working: Active shows only what's going on (A)" : "Agents working, needing you or finished (A)"))
    .child(seg("ag-all", false, "All", n.all, "Every agent and terminal (A)"));
  const hours = group("ag-range").children(RANGES.map(([h, words]) => box(`ag-range-${h}`, this.range === h, `The last ${words === "1 hour" ? "hour" : words}`, () => this.setRange(h))
    .child(W < WHOLE_WORDS ? `${h}h` : words)));
  const view = group("ag-view").child(box("ag-trails-pick", !map, "Each agent's time, those needing you first", () => this.setMode("trails")).child("Trails"))
    .child(box("ag-map", map, "Each agent under its repository and worktree", () => this.setMode("map")).child("Map"));
  // Fold every card, or open every one (groups included); ←/→ fold the selected one.
  const buttons = h_flex().flex_none().gap(2).items_center()
    .when(this.allFolds.length > 0, (el) => el.child(icon("ag-fold", this.anyOpen ? "Collapse all (←/→ one)" : "Expand all (←/→ one)",
      () => this.setFold(this.allFolds, this.anyOpen), svg(ICON(this.anyOpen ? "collapse" : "unfold")).size(13))))
    .child(icon("ag-refresh", "Refresh git and PRs", (cx) => this.refresh(cx, true), svg(ICON("refresh")).size(13).when(!!this.busy, (el) => el.spin(900))))
    .when(this.panel, (el) => el.child(icon("ag-expand", "Open in window", () => run("mod.open", { name: "agent-graph" }), svg(ICON("expand")).size(13))));
  const hint = W < HINT ? null : `↑↓ move, ←→ fold, ↵ open, F next failure${map ? ", 0 fit, R reset" : ""}${this.panel ? "" : ", Esc close"}`;
  const title = div().flex_none().text_size(this.panel ? 13 : 15).font_semibold().child("Agents"), grow = () => div().flex_1();
  const row = (h) => h_flex().w_full().flex_none().h(h).items_center().px(this.panel ? (W < ONE_ROW ? 10 : 14) : 16).gap(8);
  if (W < ONE_ROW) return v_flex().flex_none().pb(8).border_b(1).border_color(t.border)
    .child(row(40).when(W >= TITLE, (el) => el.child(title)).child(filter).child(grow()).child(buttons))
    .child(row(24).child(view).child(grow()).when(!map, (el) => el.child(hours)));
  return row(42).border_b(1).border_color(t.border).child(title).child(filter).child(grow())
    .when(!!hint, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(hint)))
    .when(!map, (el) => el.child(hours)).child(view).child(buttons);
}
