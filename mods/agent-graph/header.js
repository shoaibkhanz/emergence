// The panel's top row: Active | All, which view, and the buttons. A method of AgentGraph (main.js installs it).

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";
import { filterCounts, activeNudge } from "./lib.js";
import { ICON } from "./facts.js";
import { alpha } from "./marks.js";

export function header(t, items, view) {
  const W = this.panel ? this.size?.width ?? Infinity : Infinity;
  const n = filterCounts(items);
  const button = (id, tip, onClick) => h_flex().id(id).h(24).px(8).gap(6).items_center().rounded(6).flex_none()
    .border(1).border_color(t.border).text_size(12).text_color(t.muted).cursor_pointer().tooltip(tip)
    .hover((s) => s.bg(t.hover).border_color(t.input).text_color(t.foreground))
    .on_click((_e, cx) => { onClick(cx); cx.notify(); });
  const icon = (el) => el.w(24).px(0).justify_center().border_color(alpha(t.border, 0)) // icon buttons have no box, as in every panel
    .hover((s) => s.bg(t.hover).text_color(t.foreground));
  const hint = !this.panel ? "↑↓ select · ←→ fold · A active · all · ↵ open · F fit · R reset · Esc close"
    : W >= 1000 ? "↑↓ select · ←→ fold · A active · all · ↵ open · F fit · R reset" : null;
  // Active | All (A), each with what it shows: decided each time the panel opens (lib openOnActive), then yours.
  const pick = (active) => { if (this.activeOnly !== active) { this.activeOnly = active; this.view = null; this.nudge = false; } };
  // On All, a dot by the Active count says Active has something for you: amber when an agent needs you, else blue.
  const lit = activeNudge(items, { onAll: !this.activeOnly, armed: this.nudge }), tone = lit === "blocked" ? t.blocked : t.working;
  const box = (id, on, tip, onClick) => h_flex().id(id).h(20).px(8).gap(5).items_center().rounded(5).text_size(12).cursor_pointer()
    .tooltip(tip).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.background))
    .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { onClick(); cx.notify(); });
  const group = (id) => h_flex().id(id).h(24).p(2).gap(2).flex_none().items_center().rounded(7).bg(t.raised);
  const seg = (id, active, label, count, tip) => box(id, this.activeOnly === active, tip, () => pick(active))
    .child(label).when(active && !!lit, (el) => el.child(div().size(6).rounded_full().bg(tone)))
    .child(div().text_size(11).text_color(active && lit ? tone : t.dim).child(String(count)));
  return h_flex().flex_none().items_center().border_b(1).border_color(t.border)
    .map((el) => this.panel ? el.h(42).px(14).gap(8) : el.h(40).px(16).gap(12))
    .child(div().flex_none().text_size(this.panel ? 13 : 15).font_semibold().child("Agents"))
    .child(div().flex_1())
    .when(!!hint, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(hint)))
    // The view's controls sit on the right, the filter first, by refresh and expand.
    .child(group("ag-filter")
      .child(seg("ag-active", true, "Active", n.active, lit === "blocked" ? "An agent needs you: Active shows only what's going on (A)"
        : lit ? "Agents are working: Active shows only what's going on (A)" : "Agents working, needing you or finished (A)"))
      .child(seg("ag-all", false, "All", n.all, "Every agent and terminal (A)")))
    // Graph | List: the person's pick, kept; without one, what this opening chose.
    .child(group("ag-view")
      .child(box("ag-graph", view === "graph", "Show the graph", () => this.setPick("graph")).child("Graph"))
      .child(box("ag-list-pick", view === "list", "Show a list", () => this.setPick("list")).child("List")))
    // Fold every card, or open every one (history included); ←/→ fold the selected card.
    .when(this.allFolds.length > 0, (el) => el.child(icon(button("ag-fold", this.anyOpen ? "Collapse all (←/→ one card)" : "Expand all (←/→ one card)",
      () => this.setFold(this.allFolds, this.anyOpen))).child(svg(ICON(this.anyOpen ? "collapse" : "unfold")).size(13))))
    .child(icon(button("ag-refresh", "Refresh git and PRs", (cx) => this.refresh(cx, true)))
      .child(svg(ICON("refresh")).size(13).when(this.busy, (el) => el.spin(900))))
    .when(this.panel, (el) => el.child(icon(button("ag-expand", "Open in window", () => run("mod.open", { name: "agent-graph" })))
      .child(svg(ICON("expand")).size(13))));
}
