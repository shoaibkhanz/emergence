// The Git log's dividers, dragged (methods of PrReview, which log-view.js adds): in the window, the list's (beside the
// log), the details' (beside it, three columns) and the diff's (under it); in a panel from 1,100 px, the file's. Each
// is a 4 px strip with the resize cursor, at the left edge of the column right of its divider (never the log's right
// edge, where its scrollbar is) or on the diff's top border. A drag follows the pointer anywhere in the window; let go
// (or at the next move with no button, outside it), the size is kept in shared "pr-review.log-sizes" for the next
// window or panel. Only a dragged size is saved: the others follow the defaults below.
import { div } from "gpui-kit";
import { setShared, shared } from "herdr";

const KEY = "pr-review.log-sizes";
export const LIST_W = 224, DETAILS_W = 320, DIFF_H = 290; // the window's, until dragged
const LOG_W = 440, FILE_MAX = 840; // the panel's log column from 1,100 px, and the most its file takes until dragged
const LOG_MIN = 400, PANEL_LOG_MIN = 320, FILE_MIN = 320, LOG_H_MIN = 300; // what a drag leaves the log, and the file
const GRIP = 4;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v) => (Number.isFinite(v) ? v : null); // a kept size that isn't a number is no size

// The sizes drawn: the saved ones within their limits, from the room there is: a window W × H, a panel `width` wide.
// file: the panel's file column; the log has the rest (borders: 2).
export function sizesFor(kept, { W, H, width }) {
  const saved = { list: num(kept.list), details: num(kept.details), diff: num(kept.diff), log: num(kept.log) };
  const list = saved.list == null ? LIST_W : clamp(saved.list, 160, 400);
  const details = saved.details == null ? DETAILS_W : Math.max(240, Math.min(saved.details, 560, W - 3 - list - LOG_MIN));
  const diff = saved.diff == null ? DIFF_H : clamp(saved.diff, 120, Math.max(120, H - LOG_H_MIN));
  const log = saved.log == null ? Math.max(LOG_W, width - 2 - FILE_MAX) : clamp(saved.log, PANEL_LOG_MIN, width - 2 - FILE_MIN);
  return { list, details, diff, log, file: width - 2 - log };
}

// Which way each grows: the list and the panel's log with the pointer, the details leftward and the diff upward.
const SIGN = { list: 1, log: 1, details: -1, diff: -1 };

export const logSizesView = {
  // Once, in init(): this copy's sizes, from those kept.
  initSizes() { this.logSizes = { saved: shared(KEY) ?? {}, drag: null }; },

  sizesNow() { return sizesFor(this.logSizes.saved, { W: this.W ?? 0, H: this.H ?? 0, width: this.width ?? 0 }); },

  // The strip for `which`, absolute in the log: `place` puts it at its edge.
  sizeGrip(which, place) {
    const axis = which === "diff" ? "y" : "x";
    return place(div().id(`log-size-${which}`).absolute())[axis === "x" ? "cursor_ew_resize" : "cursor_ns_resize"]()
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation(); // not the window's drag
        this.handle.focus();
        this.logSizes = { ...this.logSizes, drag: { which, at: e.position[axis], from: this.sizesNow()[which] } };
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        const d = this.logSizes.drag;
        if (d?.which !== which) return;
        if (e.pressed_button !== "left") return this.sizesEnd(cx);
        const want = Math.round(d.from + (SIGN[which] * (e.position[axis] - d.at)) / (this.zoom ?? 1));
        const saved = { ...this.logSizes.saved, [which]: want };
        this.logSizes = { ...this.logSizes, saved: { ...saved, [which]: sizesFor(saved, { W: this.W ?? 0, H: this.H ?? 0, width: this.width ?? 0 })[which] } };
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => { if (this.logSizes.drag?.which === which) this.sizesEnd(cx); });
  },

  // The drag ends: a size it changed joins those kept (another copy's may be newer than this one's). A click alone
  // keeps nothing (setShared writes to disk and redraws every mod).
  sizesEnd(cx) {
    const { which, from } = this.logSizes.drag, size = this.logSizes.saved[which];
    this.logSizes = { ...this.logSizes, drag: null };
    if (size != null && size !== from) setShared(KEY, { ...(shared(KEY) ?? {}), [which]: size });
    cx.notify();
  },

  // A column's strip at its left edge, beside the log: the window's list (in the log), the details and the panel's
  // file (in theirs). The diff's is sizeUnder's.
  sizeSide(which) { return this.sizeGrip(which, (g) => g.top(0).bottom(0).left(0).w(GRIP)); },

  // The diff's strip, in the list and diff's column: on the diff's top border.
  sizeUnder() {
    return this.sizeGrip("diff", (g) => g.left(0).right(0).h(GRIP).bottom(this.sizesNow().diff - GRIP / 2));
  },
};
