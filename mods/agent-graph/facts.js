// What an agent's card or row says beside its name, the same in every view: its branch, its pull request, what it edited,
// its calls and cost. Methods of AgentGraph (main.js installs them on the prototype).

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { home } from "herdr";
import { conflictsOf, calls, metricLine, costLabel, subState, worktreeNote, BREATH } from "./lib.js";
import { alpha } from "./marks.js";
import { failures } from "./rows.js";

const MAX_FILES = 8; // a sub-agent's edited files listed in its hover
export const ICON = (f) => `mods/agent-graph/${f}.svg`;
export const ESTIMATE = "≈ its tokens at API prices; not a bill on a subscription";
export const key = (m, p) => `${m ?? ""}|${p}`;

export function dot(t, s, size = 8) {
  return div().size(size).flex_none().rounded(size).bg(t[s] ?? t.idle)
    .when(s === "working", (el) => el.loop("opacity", BREATH)); // breathes; everything else is still
}

// An isolated sub-agent's own branch (git, not the meta's: the person may have switched it). A graph card has no room
// for the name beside its title: the icon, the name on hover; a list row (wide) shows it.
export function branchTag(t, el, d, z, named) {
  const w = d.sub?.worktree, f = w && this.git.get(key(d.machine, w))?.v, br = f?.branch;
  if (f?.gone) return el.child(h_flex().id(`br-${d.id}`).flex_none().gap(4 * z).items_center().text_size(11 * z).text_color(t.dim)
    .tooltip(`Its worktree was deleted\n${w.replace(home(), "~")}`)
    .child(svg(ICON("branch")).size(11 * z).flex_none().opacity(0.5)).when(named, (el) => el.child("worktree deleted")));
  return !br ? el : el.child(h_flex().id(`br-${d.id}`).flex_none().max_w(160 * z).gap(4 * z).items_center().text_size(11 * z).text_color(t.dim)
    .tooltip(`Works in its own worktree on ${br}\n${w.replace(home(), "~")}`)
    .child(svg(ICON("branch")).size(11 * z).flex_none()).when(named, (el) => el.child(div().min_w(0).truncate().child(br))));
}

// A worktree's dim line: the sub-agent working there ("↳ Ticket 2"), else its path.
export function workedBy(t, w, path, size, on = w.id) {
  const o = this.owners.get(w.id);
  const el = div().id(`by-${on}`).flex_1().min_w(0).truncate().text_size(size).text_color(o?.running ? t.muted : t.dim);
  return !o ? el.child(path) : el.tooltip(`${o.running ? "Working here" : "Worked here"}: ${o.task}\nA sub-agent of ${o.agent ?? "an agent"}\n${path}`).child(`↳ ${o.task}`);
}

// A worktree's total, cost first: "≈ $14, 900 calls".
export function totalLine(t) {
  return [costLabel(t), t.tools ? calls(t.tools) : ""].filter(Boolean).join(", ");
}

// A card's hover: what a sub-agent touched, else its tab; then its calls and cost, and with what's under it.
export function tip(d) {
  if (d.shellCard) return `${d.name} this agent left open: click to ${d.folded ? "open" : "fold"}`;
  const failed = failures(d), bad = failed ? `${failed} failed step${failed > 1 ? "s" : ""}` : "";
  if (d.shell) return [d.shell.by ? `Started by its sub-agent: ${d.shell.by}` : "Started by this agent", "Click: its command and output"].join("\n");
  const head = d.sub ? this.fileTip(d.sub, d.machine) : d.group ? `${d.name}: click to ${d.folded ? "open" : "fold"}` : d.tab;
  const own = d.m && metricLine(d.m), all = d.below && (d.below.tools || d.below.tokens) ? metricLine(d.total) : "";
  return [head, bad, own && `${own}${all ? " (its own)" : ""}`, all && `${d.group ? "" : "with sub-agents: "}${all}`,
    d.total?.estimate && ESTIMATE, d.total?.unpriced && "+: some requests had no known price"].filter(Boolean).join("\n");
}

export function fileName(e) {
  return e.rel ?? e.path.replace(home(), "~");
}

// The hover label: tooltips take plain text.
export function fileTip(s, machine = null) {
  if (!s.edited.length) return `${subState(s, this.now)}\nNo files edited`;
  const more = s.edited.length - MAX_FILES;
  const where = worktreeNote(s.worktree, s.worktree && this.git.get(key(machine, s.worktree))?.v); // an isolated sub-agent's own worktree
  return [subState(s, this.now), `${s.edited.length} edited${where}, ● not committed`, ...s.edited.slice(0, MAX_FILES).map((e) => `${e.dirty ? "●" : "  "} ${this.fileName(e)}`),
    ...(more > 0 ? [`+${more} more`] : [])].join("\n");
}

// One edited file: a dot while it's still uncommitted, worktree-relative, newest first (subagents.py's order).
export function file(t, e, z) {
  return h_flex().gap(6 * z).items_center().min_w(0).flex_1()
    .child(div().size(6 * z).flex_none().rounded(6 * z).when(e.dirty, (el) => el.bg(t.accent)))
    .child(div().flex_1().min_w(0).truncate().text_size(11 * z).text_color(e.dirty ? t.foreground : t.muted).child(this.fileName(e)));
}

// Files two agents or sub-agents in a worktree's tree both edited and haven't committed (lib overlaps); folded or not.
export function worktreeConflicts(w) {
  const ids = new Set(w.ids);
  return conflictsOf(this.ov, (id) => ids.has(id));
}

// A card's own overlaps; a folded one also wears those of what it hides.
export function cardConflicts(d) {
  return d.folded ? this.worktreeConflicts(d) : conflictsOf(this.ov, (id) => id === d.id);
}

// ⚠ in the blocked tone: on a card alone, on a worktree with the file (+N).
export function warn(t, id, files, z, named) {
  const label = named ? `⚠ ${files[0].split("/").pop()}${files.length > 1 ? ` +${files.length - 1}` : ""}` : "⚠";
  return h_flex().id(id).flex_none().h(18 * z).px(6 * z).items_center().rounded(5 * z).border(1).border_color(alpha(t.blocked, 0.35))
    .bg(alpha(t.blocked, 0.12)).text_size(11 * z).text_color(t.blocked)
    .tooltip(`Edited by two agents and not committed:\n${files.join("\n")}`).child(label);
}

// Beautiful UI "tool chip": icon + state, tinted by what it means.
export function chip(t, w, z) {
  const c = w.pr;
  const color = c.state === "open" ? (c.review === "changes" ? t.blocked : t.done) : c.state === "none" || c.state === "closed" ? t.dim : t.muted;
  const live = c.state !== "none";
  return h_flex().id(`pr-${w.id}`).flex_none().h(20 * z).px(8 * z).gap(4 * z).items_center().rounded(6 * z)
    .border(1).border_color(alpha(color, live ? 0.3 : 0.25)).when(live, (el) => el.bg(alpha(color, 0.1)))
    .text_size(11 * z).text_color(color)
    .when(live, (el) => el.cursor_pointer().tooltip(c.title || c.label)
      .hover((s) => s.bg(alpha(color, 0.2)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.openPr(w); }))
    .when(live, (el) => el.child(svg(ICON(c.state === "merged" ? "merge" : "pr")).size(11 * z).flex_none()))
    .child(c.label);
}
