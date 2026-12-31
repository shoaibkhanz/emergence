// herdr-mods: what's around the canvas: the panel's header (Drawings, the open drawing and whether it's saved, Export,
// full size, close), the drawer beside or over the canvas, the zoom and undo card, and what an agent added.
import { div, svg } from "gpui-kit";
import { run } from "herdr";
import * as fs from "fs/promises";
import { dir } from "./store.js";
import { openWindow, panelShown } from "./open.js";
import { zoom } from "./window-fit.js";
import { uiColors } from "./theme.js";
import { addedText, seenOf, writeSeen } from "./added.js";

const NARROW = 480, BESIDE = 900, DRAWER = 320; // px: the header takes two lines under NARROW, the drawer lies over the canvas under BESIDE

const panelWidth = (view) => view.panelWidth ?? Infinity;
const beside = (view) => panelWidth(view) > BESIDE;

// The open drawing's saved state, in words.
export const saveState = (v) => (v.editing ? "Editing text, Esc to finish" : v.saveError ? `Save failed: ${v.saveError}` : v.saving ? "Saving\u2026" : v.dirty ? "Unsaved" : v.lastText == null ? "New file" : "Saved");

export function closeDrawer(view, cx) {
  view.drawerOpen = false;
  view.focus.focus();
  cx.notify();
}
// What's typed or previewed on the canvas goes into the drawing and is written, before another one can take its place
// or this one's file moves.
export async function commit(view, cx) {
  if (view.editing) view.endEdit(cx, {});
  if (view.flow) view.flowCommit(cx);
  if (view.dirty && view.status === "ready") await view.save(cx);
}
// ⌘O and the Drawings button, in the panel. make(host) builds the list (library-view.js), once per copy.
export function toggleDrawer(view, cx, make) {
  if (view.drawerOpen) return closeDrawer(view, cx);
  cx.spawn((cx) => commit(view, cx));
  view.exportMenu = null;
  view.drawerOpen = true;
  if (view.drawer) view.drawer.reopen(cx);
  else view.drawer = make({ shown: () => view.drawerOpen && panelShown(), leaving: (cx) => commit(view, cx), close: (cx) => closeDrawer(view, cx), picked: (cx) => (beside(view) ? cx.notify() : closeDrawer(view, cx)) });
  cx.notify();
}

// The header's count; and what you're looking at becomes what you've seen (added.js). Both only while on screen (tick).
export async function countDrawings(view, cx) {
  view.countDue = false;
  const names = await fs.readdir(dir()).catch(() => []);
  view.count = names.map((n) => n.name ?? n).filter((n) => n.endsWith(".excalidraw")).length;
  cx.notify();
}
export function keepSeen(view) {
  const now = seenOf(view.elements(), view.fresh ?? []);
  if (view.seen && now.size === view.seen.size && [...now].every((id) => view.seen.has(id))) return;
  view.seen = now;
  writeSeen(view.file, now).catch((e) => console.log(`excalidraw: seen: ${e?.message ?? e}`));
}

const button = (ui, id, tip, on, active) => div().id(id).h(26).flex_none().px(9).flex().items_center().gap(6).rounded(7).text_size(12).cursor_pointer()
  .when(active, (el) => el.bg(ui.selected)).hover((s) => s.bg(ui.hover)).tooltip(tip).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); on(cx); });

// The header's controls. The big window has its own title row, so it takes only Drawings and Export.
export function controls(view, t) {
  const ui = uiColors(t), ready = view.status === "ready" && !!view.file;
  const drawings = button(ui, "library", "Every drawing: search, pin, rename, trash (\u2318O)", (cx) => view.drawings(cx), !!view.drawerOpen).border(1).border_color(ui.border)
    .child(svg("mods/excalidraw/icons/folder.svg").size(14).flex_none().text_color(ui.foreground)).child("Drawings")
    .when(view.count != null, (el) => el.child(div().text_color(ui.muted).child(String(view.count))));
  const name = ready ? div().flex_1().min_w(0).flex().items_center().gap(8).text_size(12)
    .child(div().id("drawing-name").min_w(0).truncate().tooltip(view.file).child(view.file.slice(view.file.lastIndexOf("/") + 1).replace(/\.excalidraw$/, "")))
    .child(div().min_w(0).truncate().text_color(view.saveError ? t.blocked : ui.muted).child(saveState(view))) : div().flex_1();
  const exporter = ready ? button(ui, "export", "Copy or save this drawing as PNG or SVG (\u2325\u2318E)", (cx) => {
    if (view.drawerOpen && !beside(view)) closeDrawer(view, cx); // the menu opens on the canvas, which the drawer would cover
    view.toggleExportMenu(cx);
  }, !!view.exportMenu)
    .child(view.exporting ? "Exporting\u2026" : "Export") : null;
  return { drawings, name, exporter };
}

function header(view, t) {
  const ui = uiColors(t), { drawings, name, exporter } = controls(view, t), narrow = panelWidth(view) < NARROW;
  const full = view.status === "ready" && view.file && button(ui, "big", "Full size: open this drawing big, in a window (Esc closes it)", () => openWindow(view.file)).child(svg("mods/pr-review/maximize-2.svg").size(14).flex_none().text_color(ui.foreground));
  const close = view.panelCopy && button(ui, "close-panel", "Close", () => run("layout.hide", { id: "panel" })).child(svg("mods/pr-review/x.svg").size(14).flex_none().text_color(ui.foreground));
  const title = div().flex_none().text_size(15).font_weight(600).child("Excalidraw");
  const row = () => div().w_full().h(30).flex().items_center().gap(8);
  const top = row().child(title).when(!narrow, (el) => el.child(drawings).child(name)).when(narrow, (el) => el.child(div().flex_1()))
    .when(!!exporter, (el) => el.child(exporter)).when(!!full, (el) => el.child(full)).when(!!close, (el) => el.child(close));
  return div().id("excalidraw-header").flex_none().w_full().pl(14).pr(8).py(6).flex().flex_col().gap(4).bg(t.background).text_color(t.foreground)
    .child(top).when(narrow, (el) => el.child(row().child(drawings).child(name)));
}

// The canvas in its frame: the header over it and, when open, the drawer.
export function frame(view, t, canvas) {
  const wide = beside(view);
  if (view.drawer) view.drawer.width = Math.min(DRAWER, Math.max(200, panelWidth(view) - 40));
  const list = view.drawerOpen && view.drawer ? view.drawer.render(view.cx) : null;
  return div().id("excalidraw-frame").size_full().flex().flex_col()
    .on_size_change((size, cx) => { view.panelWidth = size.width / zoom(); cx.notify(); })
    .child(header(view, t))
    .child(div().relative().flex_1().min_h(0).w_full().flex()
      .when(!!list && wide, (el) => el.child(list))
      .child(div().flex_1().min_w(0).h_full().relative().child(canvas))
      .when(!!list && !wide, (el) => el
        .child(div().id("drawer-shade").absolute().top(0).left(0).size_full().bg(t.background).opacity(0.5)
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeDrawer(view, cx); }).on_scroll_wheel((_e, cx) => cx.stop_propagation()))
        .child(div().absolute().top(0).left(0).h_full().shadow_lg().child(list))));
}

// Top left, over the canvas: zoom, undo and redo.
export function zoomCard(view, t) {
  const ui = uiColors(t);
  const b = (id, label, tip, on) => button(ui, id, tip, on).child(label);
  return div().absolute().top(8).left(8).flex().items_center().gap(2).p(3).rounded(9).border(1).border_color(ui.border).bg(ui.surface).text_color(ui.foreground)
    .child(b("zoom-out", "\u2212", "Zoom out", (cx) => view.zoomBy(1 / 1.2, null, cx)))
    .child(b("zoom-reset", `${Math.round(view.vz * 100)}%`, "Zoom to 100% (\u21E70)", (cx) => view.setZoom(1, null, cx)))
    .child(b("zoom-in", "+", "Zoom in", (cx) => view.zoomBy(1.2, null, cx)))
    .child(b("undo", "\u21B6", "Undo (\u2318Z)", (cx) => view.undo(cx)))
    .child(b("redo", "\u21B7", "Redo (\u2318\u21E7Z)", (cx) => view.redo(cx)));
}

// What an agent added: a dotted outline round each shape (drawn over the canvas, never in the file) and a card to dismiss it.
export function addedMarks(view, t) {
  if (!view.fresh?.length) return [];
  const map = view.map(), els = view.fresh.map((id) => map.get(id)).filter(Boolean), ui = uiColors(t);
  if (!els.length) return [];
  const pad = 7, narrow = (view.size?.width ?? Infinity) / zoom() < 640;
  const outlines = els.slice(0, 200).map((e) => { // shortcut: a turned shape is outlined unturned; 200 is plenty to point at
    const w = e.width * view.vz + 2 * pad, h = e.height * view.vz + 2 * pad;
    return div().absolute().left((e.x + view.scrollX) * view.vz - pad).top((e.y + view.scrollY) * view.vz - pad).w(w).h(h)
      .rounded(e.type === "ellipse" ? Math.min(w, h) / 2 : 14).border(2).border_dashed().border_color(t.accent);
  });
  const card = div().absolute().top(narrow ? 52 : 8).left(0).w_full().flex().justify_center().child(
    div().flex().items_center().gap(12).p(3).pl(12).rounded(9).border(1).border_color(ui.border).bg(ui.surface).text_color(ui.foreground).text_size(12)
      .child(addedText(els.length))
      .child(button(ui, "got-it", "Remove the outlines", (cx) => { view.fresh = []; view.seenDue = true; cx.notify(); }).border(1).border_color(ui.border).child("Got it")));
  return [...outlines, card];
}
