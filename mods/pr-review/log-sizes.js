// The Git log's dividers, dragged (methods of PrReview, which log-view.js adds): in the window, the list's (beside the
// log), the details' (beside it, three columns) and the diff's (under it); otherwise the pane's under the log (the
// window's two columns, a panel's); in a panel from 1,100 px, the file's. Each is a 4 px strip with the resize cursor
// and a short handle in it, at the left edge of the column right of its divider (never the log's right edge, where its
// scrollbar is) or on the top border of the pane under the log. The drag itself is shared/drag-sizes.js's; a size is kept
// in shared "pr-review.log-sizes" for the next window or panel. Only a dragged size is saved: the others follow the
// defaults below, and the pane under the log takes the height the log leaves it.
import { DragSizes } from "./drag-sizes.js";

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
  // Once, in init(): this copy's sizes, from those kept. room and underH: the split's height and the pane's under the
  // log, as last measured; a drag of a pane never dragged starts from there.
  initSizes() {
    this.logRoom = { room: 0, underH: null };
    this.logSizes = new DragSizes({ key: KEY, fit: (saved) => sizesFor(saved, { W: this.W ?? 0, H: this.H ?? 0, width: this.width ?? 0, room: this.logRoom.room }),
      start: (which) => (which === "under" && this.logRoom.underH != null ? Math.round(this.logRoom.underH) : null), pressed: () => this.handle.focus() });
  },

  sizesNow() { return this.logSizes.now(); },

  // A height on_size_change gives (real px), kept in logical px as `field`; a change redraws.
  sizeMeasured(field, size, cx) {
    const h = size.height / (this.zoom ?? 1);
    if (Math.abs(h - (this.logRoom[field] ?? 0)) <= 0.5) return;
    this.logRoom = { ...this.logRoom, [field]: h };
    cx.notify();
  },

  sizeEdge(t, which, axis) { return this.logSizes.edge(t, { id: `log-size-${which}`, which, axis, sign: SIGN[which] }); },

  // A column's strip at its left edge, beside the log: the window's list (in the log), the details and the panel's
  // file (in theirs). The panes' under the log are sizeUnder's.
  sizeSide(t, which) { return this.sizeEdge(t, which, "x").top(0).bottom(0).left(0).w(GRIP); },

  // The strip of the pane under the log, "diff" or "under", in that pane: on its top border.
  sizeUnder(t, which) { return this.sizeEdge(t, which, "y").left(0).right(0).h(GRIP).top(-GRIP / 2); },
};
