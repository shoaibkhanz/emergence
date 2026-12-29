// The Map: every agent as a card on a canvas you pan and zoom, repo -> worktree -> agent -> what it started. Methods of
// AgentGraph (main.js installs them on the prototype), so they read the view's state through `this`.

import { div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, home } from "herdr";
import { STATE_WORD, mix, dotsAlpha, grainOpacity, backdrop, subState, metricLine, summary, BREATH } from "./lib.js";
import { ICON, ESTIMATE } from "./facts.js";
import { alpha } from "./marks.js";

const ZMIN = 0.3, ZMAX = 2, ZFIT = 1, PAD = 48;
// A panel fits the graph to its width; below this zoom it runs off the bottom rather than shrink the text, and a panel
// too narrow for the graph even so opens on the list.
export const PANEL_PAD = 24, PANEL_Z = 0.6;
const STATUS = ["blocked", "done", "working", "idle"];
const GRAIN = 256; // grain.png's tile (logical px at zoom 1); how strong is Settings' Grain (grainOpacity)
const clamp = (z) => Math.min(ZMAX, Math.max(ZMIN, z));

export function fitView(L) {
  const W = this.area.width, H = this.area.height, p = this.panel ? PANEL_PAD : PAD;
  const wz = (W - 2 * p) / Math.max(1, L.width), hz = (H - 2 * p) / Math.max(1, L.height);
  // A panel is tall and narrow: rather than shrink text to fit the height, run off the bottom (scroll pans).
  const z = clamp(Math.min(ZFIT, wz, this.panel ? Math.max(hz, PANEL_Z) : hz));
  return { z, x: (W - L.width * z) / 2 - L.x0 * z, y: Math.max(p, (H - L.height * z) / 2) - L.y0 * z };
}

// A row asked for (this.want: the details just opened, an arrow key) comes into view: the canvas pans as little as it takes.
export function bringIn(L) {
  let id = this.want;
  while (id && !L.nodes.some((n) => n.data.id === id)) id = this.up?.get(id); // folded away: the card it's in
  const n = id && L.nodes.find((n) => n.data.id === id), v = this.view ?? this.fitted, m = 12;
  this.want = null;
  if (!n) return;
  const by = (at, len, room) => (at < m ? m - at : at + len > room - m ? Math.max(m - at, room - m - at - len) : 0);
  const dx = by(n.x * v.z + v.x, n.w * v.z, this.area.width), dy = by(n.y * v.z + v.y, n.h * v.z, this.area.height);
  if (dx || dy) this.view = { ...v, x: v.x + dx, y: v.y + dy };
}

/** The cards you can see now, top to bottom: ids. */
export function nodesShown() {
  const v = this.view ?? this.fitted;
  return !v || !this.area ? [] : this.onMap.nodes.filter((n) => n.kind === "agent" && n.x * v.z + v.x >= 0 && n.y * v.z + v.y >= 0 && n.y * v.z + v.y < this.area.height)
    .sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.data.id);
}

// Cards the person dragged keep their offset (graph px) on top of the automatic layout; edges follow.
export function moved(L) {
  const nodes = L.nodes.map((n) => { const o = this.offsets.get(n.id); return o ? { ...n, x: n.x + o.x, y: n.y + o.y } : n; });
  const by = new Map(nodes.map((n) => [n.id, n]));
  const edges = L.edges.map((e) => { const a = by.get(e.from), b = by.get(e.to); return { ...e, a: { x: a.x + a.w, y: a.y + a.h / 2 }, b: { x: b.x, y: b.y + b.h / 2 } }; });
  const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
  return { nodes, edges, x0, y0, width: Math.max(...nodes.map((n) => n.x + n.w)) - x0, height: Math.max(...nodes.map((n) => n.y + n.h)) - y0 };
}

// A drag ends on release or when the pointer leaves the canvas; arranged cards are remembered,
// and a view that was fitted before the drag fits again (the drag only pinned it while moving).
export function endDrag() {
  if (this.drag?.node && this.drag.moved) localStorage.setItem("offsets", JSON.stringify([...this.offsets]));
  if (this.drag?.fitted) this.view = null;
  this.drag = null;
}

// A backdrop layer's path, kept by its key (the same key is the same geometry; only its offset moves with the pan),
// so a still or panned canvas doesn't rebuild thousands of marks every frame.
export function backdropPath(l) {
  const hit = l.key && this.paths?.get(l.key);
  if (hit) return hit;
  let p = l.stroke ? PathBuilder.stroke(l.stroke) : PathBuilder.fill();
  for (const q of l.polys ?? []) p = p.add_polygon(q, true);
  for (const [a, b, c, d] of l.segs ?? []) p = p.move_to(a, b).line_to(c, d);
  const built = p.build();
  if (l.key) { if (!this.paths || this.paths.size > 64) this.paths = new Map(); this.paths.set(l.key, built); }
  return built;
}

export function zoomAt(f, px, py) {
  const v = this.view ?? this.fitted, z = clamp(v.z * f), k = z / v.z;
  this.view = { z, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

export function canvas(t, items, tree, L) {
  const Z = this.Z;
  let el = div().id("ag-canvas").flex_1().min_w(0).min_h(0).relative().overflow_hidden().bg(t.background)
    .map((el) => (this.drag?.moved ? el.cursor_grabbing() : el.cursor_grab()))
    .on_scroll_wheel((e, cx) => {
      if (!this.fitted) return;
      const v = this.view ?? this.fitted;
      const r = e.local_position ?? (e.bounds ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : null);
      const p = r ? { x: r.x / Z, y: r.y / Z } : { x: this.area.width / 2, y: this.area.height / 2 };
      // A mouse wheel (it reports lines) zooms, like a map; a trackpad's two-finger scroll pans; ⌘/ctrl-scroll zooms either way.
      if (e.delta_lines || e.modifiers.control || e.modifiers.platform) this.zoomAt(Math.exp((e.delta_lines ? e.delta_lines.y * 40 : e.delta.y) * 0.003), p.x, p.y);
      else this.view = { ...v, x: v.x + e.delta.x / Z, y: v.y + e.delta.y / Z };
      cx.notify();
    })
    .on_pinch((e, cx) => { // trackpad pinch zooms about the fingers
      if (!this.fitted) return;
      const r = e.local_position ?? (e.bounds ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : null);
      this.zoomAt(1 + e.delta, r ? r.x / Z : this.area.width / 2, r ? r.y / Z : this.area.height / 2);
      cx.notify();
    })
    .on_mouse_down("left", (e) => {
      if (this.fitted) this.drag = { x: e.position.x, y: e.position.y, v: { ...(this.view ?? this.fitted) }, moved: false };
    })
    .on_mouse_move((e, cx) => {
      const d = this.drag;
      if (!d) return;
      const dx = (e.position.x - d.x) / Z, dy = (e.position.y - d.y) / Z;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      if (d.node) {
        const v = (this.view ??= this.fitted); // pin the view: refitting mid-drag would slide everything
        this.offsets.set(d.node, { x: d.o.x + dx / v.z, y: d.o.y + dy / v.z });
      } else this.view = { ...d.v, x: d.v.x + dx, y: d.v.y + dy };
      cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => {
      this.endDrag();
      cx.notify();
    })
    .on_hover((h) => { if (!h) this.endDrag(); });
  if (!this.area) return el;
  // Film grain behind everything, for depth: grain.png (512px: light and dark specks, so any theme) tiled at one image
  // px per screen px on a 2x display, still while the graph pans and zooms.
  const g = GRAIN / Z, grain = grainOpacity(shared("agent-graph.filmGrain"));
  if (grain) for (let y = 0; y < this.area.height; y += g) for (let x = 0; x < this.area.width; x += g)
    el = el.child(image("mods/agent-graph/grain.png").absolute().left(x).top(y).w(g).h(g).opacity(grain));

  const quiet = (line, hint, action) => el.child(v_flex().absolute().left(0).top(0).size_full().px(16).items_center().justify_center().gap(8)
    .child(div().text_size(13).text_color(t.muted).child(line))
    .when(!!hint, (el) => el.child(div().max_w(420).text_size(12).text_color(t.dim).text_center().child(hint)))
    .when(!!action, (el) => el.child(h_flex().id("ag-empty-action").mt(4).h(24).px(10).items_center().rounded(6).border(1).border_color(t.input)
      .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { action[1](); cx.notify(); }).child(action[0]))));
  if (!items.some((i) => i.agent)) return quiet("No agents running.", "Start an agent (Claude Code, Codex, pi…) in any terminal and it appears here. Sub-agents (hc run, Claude Code's Task, omp's task) hang off their parent.");
  if (!this.loaded) return quiet("Reading repositories…");
  if (!tree.length) return quiet("Nothing active right now.", null, ["Show all", () => { this.activeOnly = false; }]);

  this.fitted = this.fitView(L);
  this.bringIn(L);
  const v = this.view ?? this.fitted, z = v.z, W = this.area.width, H = this.area.height;
  const X = (x) => x * z + v.x, Y = (y) => y * z + v.y;
  const layer = (path, color) => div().absolute().left(0).top(0).w(W).h(H).child(window.paint_path(path, color));
  const els = [];

  // The backdrop that moves with the drawing: Settings' Background (lib PATTERNS) at its strength.
  const strength = dotsAlpha(shared("agent-graph.dots"));
  if (strength) {
    const cards = L.nodes.map((n) => ({ x: X(n.x), y: Y(n.y), w: n.w * z, h: n.h * z }));
    for (const l of backdrop(shared("agent-graph.pattern"), W, H, z, v.x, v.y, cards, Date.now(), !!this.drag?.moved).layers) {
      const [ox, oy] = l.off ?? [0, 0];
      els.push(div().absolute().left(ox).top(oy).w(W + 400).h(H + 400).child(window.paint_path(this.backdropPath(l), alpha(t.foreground, Math.min(1, strength * l.alpha)))));
    }
  }

  // One stroke path per status colour; smooth horizontal S-curves.
  const ink = { blocked: t.blocked, done: alpha(t.done, 0.75), working: alpha(t.working, 0.75), idle: t.border };
  const paths = new Map();
  for (const e of L.edges) {
    const ax = X(e.a.x), ay = Y(e.a.y), bx = X(e.b.x), by = Y(e.b.y), mx = (bx - ax) / 2;
    const b = paths.get(e.status) ?? PathBuilder.stroke(e.status === "idle" ? 1.25 : 1.5);
    paths.set(e.status, b.move_to(ax, ay).cubic_bezier_to(bx, by, ax + mx, ay, bx - mx, by));
  }
  for (const st of [...STATUS].reverse()) if (paths.has(st)) els.push(layer(paths.get(st).build(), ink[st]));

  for (const n of L.nodes) els.push(this.node(t, n, X(n.x), Y(n.y), z));
  // On a card with something under it: a chevron on its right edge; once folded, what it hides rides on its bottom
  // edge (in the gap between rows, so folding never widens the graph). A history card is its own summary.
  for (const n of L.nodes) if (n.data.foldable) {
    const x = X(n.x), y = Y(n.y), w = n.w * z;
    els.push(this.chevron(t, n.data, z).absolute().left(x + w - 9 * z).top(y + (n.h / 2 - 9) * z).size(18 * z).rounded_full().justify_center()
      .border(1).border_color(t.border).bg(t.surface));
    if (n.data.folded && !n.data.group) els.push(h_flex().absolute().left(x + 12 * z).top(y + (n.h - 10) * z).w(w - 36 * z).justify_end()
      .child(this.summaryChip(t, n.data, z)));
  }
  // Zoom controls (pinch, ⌘/ctrl-scroll and - / = zoom too): − · the zoom (click: fit) · +.
  const zb = (id, tip, label, onClick) => h_flex().id(id).h(24).px(8).items_center().justify_center().text_size(12).text_color(t.muted)
    .cursor_pointer().tooltip(tip).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { onClick(); cx.notify(); }).child(label);
  els.push(h_flex().absolute().right(12).bottom(12).rounded(7).border(1).border_color(t.border).bg(t.surface).overflow_hidden().shadow_sm()
    .child(zb("ag-zoom-out", "Zoom out (-)", "−", () => this.zoomAt(0.8, W / 2, H / 2)))
    .child(zb("ag-zoom-fit", "Fit (F)", `${Math.round(z * 100)}%`, () => { this.view = null; }).min_w(52).border_l(1).border_r(1).border_color(t.border))
    .child(zb("ag-zoom-in", "Zoom in (=)", "+", () => this.zoomAt(1.25, W / 2, H / 2))));
  return el.children(els);
}

// A card at the canvas position, every length scaled by the view's zoom. Dragging a card moves just that card.
// `tone`: the colour an agent that needs looking at is drawn in (blocked, working), else none.
export function card(t, n, x, y, z, tone) {
  return v_flex().id(n.id).absolute().left(x).top(y).w(n.w * z).h(n.h * z).px(12 * z).justify_center().gap(4 * z)
    .rounded(10 * z).border(1).border_color(tone ? alpha(tone, 0.8) : t.border).bg(tone ? mix(t.background, tone, 0.08) : t.surface) // opaque: no grain through a card
    .when(this.drag?.node === n.id && this.drag.moved, (el) => el.cursor_grabbing().shadow_lg())
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      this.h.focus(); // the press stops here, so the root's focus never runs
      this.drag = { node: n.id, x: e.position.x, y: e.position.y, o: this.offsets.get(n.id) ?? { x: 0, y: 0 }, moved: false, fitted: this.view == null };
    });
}

// Where you are (lib's buildTree marks it here): an accent border and a soft halo.
export function ring(t, el, n, z, on) {
  return !on ? el : el.border_color(t.accent).child(div().absolute().left(-4 * z).top(-4 * z).w(n.w * z + 8 * z).h(n.h * z + 8 * z)
    .rounded(13 * z).border(2).border_color(alpha(t.accent, 0.3)));
}

export function node(t, n, x, y, z) {
  const d = n.data, isFoc = !!d.here;
  if (n.kind === "repo") {
    const none = d.kind === "none";
    const meta = d.machine ?? `${d.worktrees.length} ${none ? (d.worktrees.length > 1 ? "folders" : "folder") : d.worktrees.length > 1 ? "worktrees" : "worktree"}`;
    return this.card(t, n, x, y, z)
      .when(!none, (el) => el.cursor_pointer().tooltip(`Every worktree of ${d.name}`).on_click(() => { if (!this.drag?.moved) this.worktrees(d); }))
      .child(h_flex().gap(8 * z).items_center()
        .child(svg(ICON(none ? "folder" : "repo")).size(14 * z).flex_none().text_color(t.muted))
        .child(div().min_w(0).truncate().text_size(15 * z).font_semibold().text_color(none ? t.muted : t.foreground).child(d.name)))
      .child(h_flex().gap(6 * z).items_center().text_size(11 * z).text_color(t.dim)
        .when(!!d.machine, (el) => el.child(svg(ICON("server")).size(11 * z).flex_none()))
        .child(div().min_w(0).truncate().child(meta)));
  }
  if (n.kind === "worktree") {
    const git = d.kind === "worktree";
    const ab = git && (d.ahead || d.behind) ? `${d.ahead ? `↑${d.ahead}` : ""}${d.ahead && d.behind ? " " : ""}${d.behind ? `↓${d.behind}` : ""}` : "";
    const path = git ? d.path : (d.path ?? "").replace(home(), "~");
    return this.ring(t, this.card(t, n, x, y, z), n, z, isFoc)
      .when(this.sel === d.id, (el) => el.bg(t.selected))
      .on_click((_e, cx) => { if (!this.drag?.moved) { this.sel = d.id; cx.notify(); } })
      .child(h_flex().gap(8 * z).items_center()
        .child(svg(ICON(git ? "branch" : "folder")).size(14 * z).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(13 * z).text_color(t.foreground).child(git ? d.branch ?? "detached" : d.name))
        .when(!!ab, (el) => el.child(div().flex_none().text_size(11 * z).text_color(t.dim).child(ab))))
      .child(h_flex().gap(8 * z).items_center()
        .child(this.workedBy(t, d, path, 11 * z))
        .map((el) => { const f = this.worktreeConflicts(d); return f.length ? el.child(this.warn(t, `w-${d.id}`, f, z, true)) : el; })
        .map((el) => { const total = this.totalLine(d.total); return total ? el.child(div().id(`wt-${d.id}`).flex_none().text_size(11 * z).text_color(t.muted)
          .when(d.total.estimate, (el) => el.tooltip(`${total}: everything under it\n${ESTIMATE}`)).child(total)) : el; })
        .when(!!d.pr, (el) => el.child(this.chip(t, d, z))));
  }
  if (d.history || d.group === "run") return this.historyCard(t, n, x, y, z);
  if (d.shellCard) return this.shellsCard(t, n, x, y, z);
  if (d.shell) return this.shellCard(t, n, x, y, z);
  const loud = d.status === "blocked", tone = loud ? t.blocked : d.status === "working" ? t.working : null; // working stands out too
  const sel = this.sel === d.id, line = metricLine(d.m ?? d.total), tip = this.tip(d);
  const sub = d.sub, warn = this.cardConflicts(d); // sub: an in-process sub-agent (lib subItems)
  const p = d.program;
  const icon = p?.icon ? (p.tint ? svg(p.icon).size(16 * z).flex_none().text_color(t.foreground) : image(p.icon).w(16 * z).h(16 * z).flex_none()) : null;
  return this.card(t, n, x, y, z, tone)
    .when(sel && !tone, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((s) => s.bg(tone ? mix(t.background, tone, 0.14) : sel ? t.selected : t.raised).border_color(isFoc ? t.accent : tone ?? t.input).shadow_sm())
    .on_click((_e, cx) => { if (this.drag?.moved) return; if (sub) this.sel = d.id; this.open(d, cx); cx.notify(); }) // a pan that started on the card isn't a click
    .when(!!tip, (el) => el.tooltip(tip))
    .map((el) => this.ring(t, el, n, z, isFoc))
    .child(h_flex().gap(8 * z).items_center()
      .when(!!icon, (el) => el.child(icon))
      .child(div().flex_1().min_w(0).truncate().text_size(13 * z).font_semibold().text_color(t.foreground).child(d.name))
      .map((el) => this.branchTag(t, el, d, z, false)))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.dot(t, d.status, 8 * z))
      .child(sub // "Working · Run the tests" / "Finished 4m", and its edited files' count in the dim slot
        ? div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(subState(sub, this.now))
        : div().flex_none().text_size(12 * z).text_color(loud ? t.blocked : t.muted).when(loud, (el) => el.font_semibold())
          .child(d.agent ? STATE_WORD[d.status] : d.kind))
      .when(warn.length > 0, (el) => el.child(this.warn(t, `w-${d.id}`, warn, z, false)))
      .child(sub ? div().flex_none().text_size(11 * z).text_color(t.dim).child(sub.edited.length ? `✎ ${sub.edited.length}` : "")
        : div().flex_1().min_w(0).truncate().text_right().text_size(11 * z).text_color(t.dim).child(d.tab ?? (d.parent ? "sub-agent" : "")))
      .when(!!line, (el) => el.child(div().flex_none().text_size(11 * z).text_color(t.dim).child(line)))); // "⚒ 66 · ≈ $1.20": its own
}

// One card for every sub-agent an agent ran that has finished: "12 earlier sub-agents", their calls and cost. A click
// (or Enter) opens it into their cards, newest first.
export function historyCard(t, n, x, y, z) {
  const d = n.data, sel = this.sel === d.id;
  return this.card(t, n, x, y, z).cursor_pointer()
    .when(sel, (el) => el.bg(t.selected))
    .hover((s) => s.bg(sel ? t.selected : t.raised).border_color(t.input).shadow_sm())
    .on_click((_e, cx) => { if (this.drag?.moved) return; this.sel = d.id; this.toggle(d); cx.notify(); })
    .tooltip(this.tip(d))
    .child(div().min_w(0).truncate().text_size(13 * z).font_semibold().text_color(t.muted).child(d.name))
    .child(h_flex().gap(6 * z).items_center()
      .child(this.dot(t, "idle", 8 * z))
      .child(div().flex_1().min_w(0).truncate().text_size(12 * z).text_color(t.muted).child(metricLine(d.total) || "Finished")));
}

// ▾ open / ▸ folded, on a card with something under it (a fixed slot in the list, so rows line up).
export function chevron(t, d, z) {
  const el = h_flex().id(`fold-${d.id}`).w(12 * z).flex_none().items_center().text_size(11 * z).text_color(t.dim);
  return !d.foldable ? el : el.cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(d.folded ? "Open (→)" : "Fold (←)")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(d); cx.notify(); })
    .child(d.folded ? "▸" : "▾");
}

// What a folded card hides: "3 agents · 5 sub-agents · ≈ $14". A click opens it.
export function summaryChip(t, d, z) {
  return h_flex().id(`sum-${d.id}`).min_w(0).h(20 * z).px(8 * z).items_center().rounded(6 * z).border(1).border_color(t.border)
    .bg(t.surface).text_size(11 * z).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(d.below.estimate ? `Open (→)\n${ESTIMATE}` : "Open (→)")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(d); cx.notify(); })
    .child(div().min_w(0).truncate().child(summary(d.below) || "Folded"));
}
