// herdr-mods: the canvas's Export menu (the card's Export ▾, ⌥⌘E). It opens upward over the canvas: Whole | Selection
// when shapes are selected, Copy as PNG, Save PNG with its size (and a warning when small text would blur), Save
// vector SVG, and the look: Canvas (as the panel shows it) or Paper (white, ink as drawn). main.js snapshots the
// selection and the PNG sizes when the menu opens and runs exportAs(kind, cx, { scope, look, copy }).

const SVG = { label: "Save vector SVG", note: "Opens with zoom in a browser; GitHub and chats show it flat" };

// sizes: { whole: pngSize, selection?: pngSize } -> what the menu shows.
export function menuModel({ sizes, scope, look, exporting }) {
  const scopes = sizes.selection ? ["whole", "selection"] : null;
  const at = scopes ? scope : "whole", size = sizes[at];
  const shrunk = size.scale < 1;
  const warning = shrunk ? `${Math.round(size.scale * 100)}% of drawn size: small text blurs.${at === "whole" ? " Export a selection for full size." : ""}` : null;
  return { scopes, scope: at, png: { label: `${size.width} × ${size.height} px`, warning }, svg: SVG, look, busy: !!exporting };
}

// The menu's element. div: gpui-kit's div (passed in, so this file loads under bun test); ui: theme.js uiColors;
// warn: the attention colour; on: { scope(s, cx), look(l, cx), copy(cx), png(cx), svg(cx) }.
export function exportMenu(div, m, ui, warn, on) {
  const stop = (fn) => (_e, cx) => { cx.stop_propagation(); if (!m.busy) fn(cx); };
  const seg = (id, options, value, pick) => div().id(id).flex().p(2).gap(2).rounded(6).border(1).border_color(ui.border).text_size(12).children(options.map(([v, label]) =>
    div().id(`${id}-${v}`).px(8).h(22).flex().items_center().rounded(4).cursor_pointer().when(v === value, (el) => el.bg(ui.selected))
      .text_color(v === value ? ui.foreground : ui.muted).on_mouse_down("left", stop((cx) => pick(v, cx))).child(label)));
  const row = (id, label, right, note, fn, noteColor) => div().id(id).px(8).py(6).flex().flex_col().gap(2).rounded(6).cursor_pointer().hover((st) => st.bg(ui.hover))
    .on_mouse_down("left", stop(fn))
    .child(div().flex().justify_between().gap(12).child(div().text_size(13).text_color(ui.foreground).child(m.busy ? "Exporting…" : label)).child(div().text_size(12).text_color(ui.muted).child(right)))
    .when(!!note, (el) => el.child(div().text_size(11).text_color(noteColor ?? ui.muted).child(note ?? "")));
  return div().id("export-menu").absolute().bottom(48).right(8).w(300).p(6).flex().flex_col().gap(2).rounded(10).border(1).border_color(ui.border).bg(ui.surface)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(!!m.scopes, (el) => el.child(div().pb(4).child(seg("export-scope", [["whole", "Whole drawing"], ["selection", "Selection"]], m.scope, on.scope))))
    .child(row("export-copy", "Copy as PNG", "⌘⇧C", null, on.copy))
    .child(row("export-png", "Save PNG", m.png.label, m.png.warning, on.png, warn))
    .child(row("export-svg", m.svg.label, "", m.svg.note, on.svg))
    .child(div().h(1).my(4).bg(ui.border))
    .child(div().px(8).h(30).flex().items_center().justify_between().child(div().text_size(13).text_color(ui.muted).child("Look"))
      .child(seg("export-look", [["canvas", "Canvas"], ["paper", "Paper"]], m.look, on.look)));
}

// ⌥⌘E, the Export key on the canvas and in the drawings window (⌘E is Jump, ⌘⇧E the layout's Excalidraw tab, and both
// run before a mod's keys). Read from the modifiers: GPUI spells the chord in its own order (alt before cmd).
export const isExportKey = (e) => e.key === "e" && e.modifiers?.alt && e.modifiers?.platform && !e.modifiers?.shift && !e.modifiers?.control;
