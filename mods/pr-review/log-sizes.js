// The Git log's dividers, dragged (methods of PrReview, which log-view.js adds): in the window, the list's (beside the
// log), the details' (beside it, three columns) and the diff's (under it); otherwise the pane's under the log (the
// window's two columns, a panel's); in a panel from 1,100 px, the file's. Each is a 4 px strip with the resize cursor
// and a short handle in it, at the left edge of the column right of its divider (never the log's right edge, where its
// scrollbar is) or on the top border of the pane under the log. A drag follows the pointer anywhere in the window; let
// go (or at the next move with no button, outside it), the size is kept in shared "pr-review.log-sizes" for the next
// window or panel. Only a dragged size is saved: the others follow the defaults below, and the pane under the log
// takes the height the log leaves it.
import { div } from "gpui-kit";
import { setShared, shared } from "herdr";

const KEY = "pr-review.log-sizes";
export const LIST_W = 224, DETAILS_W = 320, DIFF_H = 290; // the window's, until dragged
const LOG_W = 440, FILE_MAX = 840; // the panel's log column from 1,100 px, and the most its file takes until dragged
const LOG_MIN = 400, PANEL_LOG_MIN = 320, FILE_MIN = 320, LOG_H_MIN = 300; // what a drag leaves the log, and the file
const UNDER_MIN = 120; // what a drag leaves the pane under the log, and the log over it
const GRIP = 4;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v) => (Number.isFinite(v) ? v : null); // a kept size that isn't a number is no size

// The sizes drawn: the saved ones within their limits, from the room there is: a window W × H, a panel `width` wide,
// and `room` high for the log and the pane under it (0 until measured). file: the panel's file column; the log has
// the rest (borders: 2). under: null until dragged, and until the room is measured.
export function sizesFor(kept, { W, H, width, room }) {
  const saved = { list: num(kept.list), details: num(kept.details), diff: num(kept.diff), log: num(kept.log), under: num(kept.under) };
  const list = saved.list == null ? LIST_W : clamp(saved.list, 160, 400);
  const details = saved.details == null ? DETAILS_W : Math.max(240, Math.min(saved.details, 560, W - 3 - list - LOG_MIN));
  const diff = saved.diff == null ? DIFF_H : clamp(saved.diff, 120, Math.max(120, H - LOG_H_MIN));
  const log = saved.log == null ? Math.max(LOG_W, width - 2 - FILE_MAX) : clamp(saved.log, PANEL_LOG_MIN, width - 2 - FILE_MIN);
  const under = saved.under == null || !(room > 0) ? null : clamp(saved.under, UNDER_MIN, Math.max(UNDER_MIN, room - UNDER_MIN));
  return { list, details, diff, log, file: width - 2 - log, under };
}

// Which way each grows: the list and the panel's log with the pointer, the details leftward, the panes under the log
// upward.
const SIGN = { list: 1, log: 1, details: -1, diff: -1, under: -1 };

export const logSizesView = {
  // Once, in init(): this copy's sizes, from those kept. over: the strip the pointer is on. room and underH: the
  // split's height and the pane's under the log, as last measured.
  initSizes() { this.logSizes = { saved: shared(KEY) ?? {}, drag: null, over: null, room: 0, underH: null }; },

  sizesIn(saved) { return sizesFor(saved, { W: this.W ?? 0, H: this.H ?? 0, width: this.width ?? 0, room: this.logSizes.room }); },

  sizesNow() { return this.sizesIn(this.logSizes.saved); },

  // A height on_size_change gives (real px), kept in logical px as `field`; a change redraws.
  sizeMeasured(field, size, cx) {
    const h = size.height / (this.zoom ?? 1);
    if (Math.abs(h - (this.logSizes[field] ?? 0)) <= 0.5) return;
    this.logSizes = { ...this.logSizes, [field]: h };
    cx.notify();
  },

  // The strip for `which`, absolute in the log: `place` puts it at its edge. Its handle is brighter while the pointer
  // is on the strip or it's dragged.
  sizeGrip(t, which, place) {
    const axis = which === "diff" || which === "under" ? "y" : "x", { over, drag } = this.logSizes;
    const handle = div().flex_none().w(axis === "x" ? 3 : 24).h(axis === "x" ? 24 : 3).rounded(2)
      .bg(over === which || drag?.which === which ? t.muted : t.border);
    return place(div().id(`log-size-${which}`).absolute().flex().items_center().justify_center())[axis === "x" ? "cursor_ew_resize" : "cursor_ns_resize"]()
      .child(handle)
      .on_hover((on, cx) => {
        if (on) this.logSizes = { ...this.logSizes, over: which };
        else if (this.logSizes.over === which) this.logSizes = { ...this.logSizes, over: null };
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation(); // not the window's drag
        this.handle.focus();
        const { underH } = this.logSizes, from = this.sizesNow()[which] ?? (which === "under" && underH != null ? Math.round(underH) : null);
        if (from == null) return; // the pane isn't measured yet
        this.logSizes = { ...this.logSizes, drag: { which, at: e.position[axis], from, was: this.logSizes.saved[which] } };
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        const d = this.logSizes.drag;
        if (d?.which !== which) return;
        if (e.pressed_button !== "left") return this.sizesEnd(cx);
        const want = Math.round(d.from + (SIGN[which] * (e.position[axis] - d.at)) / (this.zoom ?? 1));
        const saved = { ...this.logSizes.saved, [which]: want };
        this.logSizes = { ...this.logSizes, saved: { ...saved, [which]: this.sizesIn(saved)[which] } };
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => { if (this.logSizes.drag?.which === which) this.sizesEnd(cx); });
  },

  // The drag ends: a size it changed joins those kept (another copy's may be newer than this one's). A click alone
  // keeps nothing, in this copy either (setShared writes to disk and redraws every mod).
  sizesEnd(cx) {
    const { which, from, was } = this.logSizes.drag, saved = this.logSizes.saved, size = saved[which];
    const changed = size != null && size !== from;
    this.logSizes = { ...this.logSizes, drag: null, saved: changed ? saved : { ...saved, [which]: was } };
    if (changed) setShared(KEY, { ...(shared(KEY) ?? {}), [which]: size });
    cx.notify();
  },

  // A column's strip at its left edge, beside the log: the window's list (in the log), the details and the panel's
  // file (in theirs). The panes' under the log are sizeUnder's.
  sizeSide(t, which) { return this.sizeGrip(t, which, (g) => g.top(0).bottom(0).left(0).w(GRIP)); },

  // The strip of the pane under the log, "diff" or "under", in that pane: on its top border.
  sizeUnder(t, which) { return this.sizeGrip(t, which, (g) => g.left(0).right(0).h(GRIP).top(-GRIP / 2)); },
};
