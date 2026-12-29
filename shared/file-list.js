// The files beside a file: one folder tree, for every place that opens files (Git's changes, commits and pull requests, a
// sub-agent's Files, a skill's files). The list says how many there are and can be hidden, for every viewer at once.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, setShared } from "herdr";

const icon = (name) => svg(`mods/pr-review/${name}.svg`);
export const LIST = { w: 260, stackAt: 560, stackH: 190, underH: 270 }; // under stackAt px of room, the list goes above the file

/** Changed files → folder-tree rows: folders first, then files, each by name; a folder holding only one
 *  folder folds into it ("src/lib"). Rows: { dir: true, name, depth } | { fi, name, depth } (fi: index in files). */
export function fileTree(files) {
  const node = () => ({ dirs: new Map(), files: [] }), root = node();
  files.forEach((f, fi) => {
    const parts = f.path.split("/"), name = parts.pop();
    let n = root;
    for (const p of parts) n = n.dirs.get(p) ?? n.dirs.set(p, node()).get(p);
    n.files.push({ fi, name });
  });
  const rows = [], byName = (a, b) => (a[0] ?? a.name).localeCompare(b[0] ?? b.name);
  const walk = (n, depth) => {
    for (let [name, d] of [...n.dirs].sort(byName)) {
      while (!d.files.length && d.dirs.size === 1) { const [[k, v]] = d.dirs; name += `/${k}`; d = v; }
      rows.push({ dir: true, name, depth });
      walk(d, depth + 1);
    }
    for (const f of n.files.sort(byName)) rows.push({ fi: f.fi, name: f.name, depth });
  };
  walk(root, 0);
  return rows;
}

/** The files in the order the list shows them, as ↑ and ↓ move. */
export const fileOrder = (files) => fileTree(files).filter((r) => !r.dir).map((r) => r.fi);

// Whether the list shows: one choice, kept, for every viewer.
export const listShown = () => shared("files.list") !== false;
export const toggleList = () => setShared("files.list", !listShown());

const btn = (t, id, tip, name, press) => h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.dim)
  .hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(press).child(icon(name).size(14));
const count = (n) => `${n} file${n === 1 ? "" : "s"}`;

/** The button that brings a hidden list back, for the open file's header: it says how many files there are. */
export const showFiles = (t, n) => h_flex().id("files-show").h(26).px(8).gap(6).flex_none().items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
  .border_1().border_color(t.border).hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip("Show the files")
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { toggleList(); cx.notify(); })
  .child(icon("panel-left-open").size(14)).child(count(n));

/** The list. files: [{ path }]. on: the open one's index. pick(fi, cx) opens one. scroll: its ScrollHandle.
 *  place: "side" (a column, w wide), "top" (above the file), "under" (under another list, the file beside both) or
 *  "full" (the whole area, with nothing to hide).
 *  note: added to the count (", 2 viewed"). name: how a path is written (hostile names). away: another list has the keys.
 *  look(f, fi): { ink: the icon's colour, faint, done (a tick), tail: [elements at the right], opacity }. */
export function fileList(t, { files, on, pick, scroll, place = "side", w = LIST.w, note = "", name = (x) => x, away = false, look = () => ({}) }) {
  const rows = fileTree(files).map((r, i) => {
    const row = h_flex().id(`tree-${i}`).flex_none().mx(8).pl(8 + r.depth * 14).pr(8).gap(8).items_center().rounded(6);
    if (r.dir) return row.h(26).text_size(12).text_color(t.muted).child(icon("folder").size(13).flex_none().text_color(t.dim)).child(div().min_w(0).truncate().child(name(r.name)));
    const f = files[r.fi], open = r.fi === on, l = look(f, r.fi);
    return row.h(30).text_size(13).cursor_pointer().tooltip(name(f.path))
      .when(open, (el) => el.bg(away ? t.hover : t.selected)).hover((x) => x.bg(open ? t.selected : t.hover))
      .on_click((_e, cx) => { pick(r.fi, cx); cx.notify(); })
      .child(icon("file").size(13).flex_none().text_color(l.ink ?? t.dim))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(l.faint), (el) => el.text_color(t.muted)).child(name(r.name)))
      .when(Boolean(l.done), (el) => el.child(icon("check").size(12).flex_none().text_color(t.done)))
      .children(l.tail ?? [])
      .when(l.opacity != null, (el) => el.opacity(l.opacity));
  });
  // The rows are the scroll area's only children: scroll_to_item counts them.
  return v_flex().id("files-list").min_h(0)
    .when(place === "full", (el) => el.flex_1().min_w(0))
    .when(place === "side", (el) => el.w(w).h_full().flex_none().border_r(1).border_color(t.border))
    .when(place === "top", (el) => el.w_full().max_h(LIST.stackH).flex_none().border_b(1).border_color(t.border))
    .when(place === "under", (el) => el.w_full().max_h(LIST.underH).flex_none().border_t(1).border_color(t.border))
    .child(h_flex().h(36).flex_none().pl(16).pr(8).gap(8).items_center().text_size(12).text_color(t.muted)
      .child(div().flex_1().min_w(0).truncate().child(`${count(files.length)}${note}`))
      .when(place !== "full", (el) => el.child(btn(t, "files-hide", "Hide the files", "panel-left-close", (_e, cx) => { toggleList(); cx.notify(); }))))
    .child(v_flex().id("files").flex_1().min_h(0).pb(8).overflow_y_scrollbar().track_scroll(scroll).children(rows));
}
