// herdr-mods: the drawings drawer inside the Excalidraw panel: library-view.js's view (its list, actions and keys) drawn
// narrow, beside the canvas or over it (panel-frame.js). A row: small picture, name, then its repo and age, "Changed by
// an agent", or the words a search found in it. ⋯ or a right click opens the row's menu, the window's pane actions.
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { theme } from "herdr";
import { repoName, ago, when, unseen } from "./library.js";
import { tabCounts, rowKey, rowSize } from "./library-list.js";
import { actions, trashActions } from "./library-pane.js";
import { previewOf } from "./handoff.js";
import { zoom } from "./window-fit.js";

export const DRAWING_ROW = 64;
const DOTS = 34; // the ⋯'s width at a row's right edge: a list row can't hold its own click, so the press's x tells them apart

// What a row says under the name.
export function note(r, found, { trash, now }) {
  if (trash) return { text: `Click to bring it back, ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} left` };
  if (r.broken) return { text: "Can't read it", bad: true };
  if (found) return { text: `“${found}” is in it` };
  if (unseen(r)) return { text: "Changed by an agent", amber: true };
  const age = ago(when(r), now);
  return { text: [r.repos.length ? r.repos.map((x) => repoName(x.key)).join(", ") : "Unfiled", age === "now" ? "just now" : `${age} ago`, r.pinned ? "pinned" : null].filter(Boolean).join(", ") };
}

// The drawing's picture: the real one once drawn (library-view.js drawPictures), else the stored outline.
const picture = (v, t, r) => {
  const real = v.real.get(`${r.name}|${r.sum}`), png = typeof real === "object" && real ? real.file : previewOf(v.pngs, r.name.slice(0, -".excalidraw".length), r.sum);
  const file = png ? (png.startsWith(".previews/") ? png : `.previews/${png}`) : r.preview;
  return div().w(76).h(52).flex_none().flex().items_center().justify_center().rounded(7).border(1).border_color(t.border).bg(t.background).overflow_hidden()
    .when(!!file, (el) => el.child(image(`data/excalidraw/${file}`).w(68).h(44)));
};

const button = (t, id, label, on, filled) => div().id(id).h(32).px(13).flex().items_center().rounded(8).text_size(12).cursor_pointer()
  .when(filled, (el) => el.bg(t.solid).text_color(t.solid_foreground))
  .when(!filled, (el) => el.bg(t.raised).border(1).border_color(t.input).hover((s) => s.bg(t.hover)))
  .on_click((_e, cx) => { cx.stop_propagation(); on(cx); }).child(label);

export function drawer(v, cx) {
  const t = theme(), rows = v.rows(), row = v.current(rows), now = Date.now(), trash = v.tab === "trash";
  const counts = tabCounts(v.entries, v.trashed ?? [], v.repo?.key ?? null);
  const hold = (_e, cx) => cx.stop_propagation(); // the canvas under it takes no press, scroll or pinch
  const open = v.menu ?? v.picking ?? v.exportFor ?? v.renaming;
  const of = open && rows.find((r) => r.entry?.name === open)?.entry;
  const tab = (id, label) => div().id(`tab-${id}`).h(24).px(8).flex().items_center().gap(4).rounded(6).text_size(12).cursor_pointer()
    .when(v.tab === id, (el) => el.bg(t.background)).text_color(v.tab === id ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => v.setTab(id, cx)).child(label).when(counts[id] > 0, (el) => el.child(div().text_color(t.dim).child(String(counts[id]))));
  const drawingRow = (r, found) => {
    const n = note(r, found, { trash, now }), on = r.name === row?.name, isOpen = r.name === v.openNow && !trash;
    return h_flex().id(`row-${r.name}`).h(DRAWING_ROW).flex_none().pl(6).gap(12).items_center().rounded(10).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on && isOpen, (el) => el.bg(t.raised)).when(!on && !isOpen, (el) => el.hover((s) => s.bg(t.raised)))
      .child(picture(v, t, r))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(13).font_weight(500).child(r.title))
        .child(div().truncate().text_size(12).text_color(n.bad ? t.blocked : n.amber ? t.accent : t.muted).child(n.text)))
      .child(div().w(DOTS).flex_none().text_center().text_color(t.muted).child("\u22EF"));
  };
  const list = !rows.length ? div().flex_1().p(16).text_size(12).text_color(t.muted).child(v.emptyText())
    : div().relative().flex_1().min_h(0).w_full().px(6)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); v.press = { x: e.local_position.x / zoom(), y: e.local_position.y / zoom() }; })
      .child(v_virtual_list("drawer-list", rows.length, rows.map((r) => (r.kind === "drawing" ? DRAWING_ROW : rowSize(r))), (i) => rowKey(rows[i]),
        ({ start, end }) => rows.slice(start, end).map((r) => (r.kind === "drawing" ? drawingRow(r.entry, r.found)
          : h_flex().id(`group-${r.key}`).h(rowSize(r)).flex_none().px(8).gap(6).items_center().text_size(11).text_color(t.muted).cursor_pointer()
            .child(r.key === "older" ? (r.folded ? "\u25B8" : "\u25BE") : "").child(r.key === "older" ? `${r.label}, ${r.count}` : r.label))))
        .size_full().track_scroll(v.scroll)
        .on_item_click((key, cx) => {
          if (key.startsWith("d:") && v.press && v.press.x > v.width - DOTS - 6) return v.openMenu(key.slice(2), v.press.y, cx);
          v.clickRow(key, cx);
        })
        .on_item_secondary_click((key, _e, cx) => { if (key.startsWith("d:")) v.openMenu(key.slice(2), v.press?.y ?? 0, cx); }))
      .child(Scrollbar.vertical("drawer-list").absolute().inset_0());
  return v_flex().id("drawings-drawer").relative().w(v.width).h_full().flex_none().bg(t.popover).text_color(t.foreground).border_r_1().border_color(t.border)
    .track_focus(v.focus).on_key_down((e, cx) => v.key(e, cx))
    .on_mouse_down("left", hold).on_scroll_wheel(hold).on_pinch(hold)
    .on_size_change((size, cx) => { v.height = size.height / zoom(); cx.notify(); })
    .child(v_flex().flex_none().p(12).pb(8).gap(10)
      .child(div().relative().child(Input.new(v.query).h(32).px(10).rounded(8).border(1).border_color(t.input).bg(t.background).text_size(13))
        .when(!v.query.value(), (el) => el.child(div().absolute().left(11).top(0).h(32).flex().items_center().text_size(12).text_color(t.muted).child("Names and the words inside"))))
      .child(h_flex().flex_wrap().p(2).gap(2).rounded(8).bg(t.raised).self_start()
        .child(tab("all", "All")).when(!!v.repo, (el) => el.child(tab("repo", "This repo")))
        .child(tab("unfiled", "Unfiled")).child(tab("pinned", "Pinned")).child(tab("trash", "Trash"))))
    .child(list)
    .child(h_flex().flex_none().flex_wrap().gap(8).px(12).py(10).border_t_1().border_color(t.border)
      .child(button(t, "new", "New drawing", (cx) => v.newDrawing(cx), true))
      .child(button(t, "folder", "Open a folder\u2026", (cx) => v.chooseFolder(cx))))
    .when(!!of, (el) => el.child(rowMenu(v, t, of, trash)));
}

// The row's menu, over the drawer: what the file is (the window's pane says it too), then every action.
function rowMenu(v, t, r, trash) {
  const low = (v.menuY ?? 0) > (v.height ?? 0) / 2;
  return div().id("drawer-menu-back").absolute().top(0).left(0).size_full()
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); v.menu = v.picking = v.exportFor = null; if (v.renaming) v.commitRename(cx); cx.notify(); })
    .child(v_flex().id("drawer-menu").absolute().right(8).w(Math.min(264, v.width - 16)).when(low, (el) => el.bottom(56)).when(!low, (el) => el.top(96 + (v.menuY ?? 0)))
      .p(6).gap(6).rounded(10).bg(t.raised).border(1).border_color(t.input).shadow_lg()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(v_flex().px(8).pt(4).gap(2)
        .child(v.renaming === r.name ? Input.new(v.renameInput).h(26).px(6).rounded(5).border(1).border_color(t.accent).bg(t.background).text_size(13)
          : div().truncate().text_size(13).font_weight(600).child(r.title))
        .child(div().truncate().text_size(11).text_color(t.muted).child(`${r.name}, ${r.nodes ?? 0} shapes`))
        .when(!!r.broken, (el) => el.child(div().truncate().text_size(11).text_color(t.blocked).child(`Can't read it: ${r.broken}`))))
      .child(trash ? trashActions(v, t, r) : actions(v, t, r)));
}
