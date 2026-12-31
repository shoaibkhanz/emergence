// Where an open ticket's page is and how big: beside the board, under it in a narrow panel, or all of the panel.
import { DragSizes } from "./drag-sizes.js";

const BESIDE = 700, ROOMY = 1300; // px of panel from which the page is on the right, and from which the columns stay whole beside it
const PAGE_W = 480, SHARE_W = 0.56, SHARE_H = 0.6; // its width in a roomy panel, else its share of the panel
const PAGE_MIN = 340, BOARD_MIN = 290, UNDER_MIN = 160, HEAD = 46; // the least a drag leaves each, and the panel's header
const GRIP = 6;
const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(Math.max(lo, hi), v)));
const num = (v) => (Number.isFinite(v) ? v : null); // a kept size that isn't a number is no size

/** The page's sizes in a panel width × height: w beside the board, h under it. */
export const pageSizes = (kept, width, height) => ({
  w: clamp(num(kept.w) ?? (width >= ROOMY ? PAGE_W : width * SHARE_W), PAGE_MIN, width - BOARD_MIN),
  h: clamp(num(kept.h) ?? (height - HEAD) * SHARE_H, UNDER_MIN, height - HEAD - UNDER_MIN),
});

export class Page {
  // room(): the panel's { width, height } in px.
  constructor(room, pressed) {
    this.room = room;
    this.sizes = new DragSizes({ key: "tickets.page", fit: (kept) => { const { width, height } = room(); return pageSizes(kept, width, height); }, pressed });
  }
  get all() { return this.sizes.saved.all === true; }
  get beside() { return this.room().width >= BESIDE; }
  /** What it takes of the board's width. */
  get width() { return this.beside ? this.sizes.now().w : 0; }
  fill() { this.sizes.keep({ all: !this.all }); }

  /** Gives the page its room, and the edge you drag. */
  place(t, el) {
    if (this.all) return el.flex_1().w_full();
    const { w, h } = this.sizes.now(), edge = (which, axis) => this.sizes.edge(t, { id: "tk-edge", which, axis, sign: -1 });
    return this.beside ? el.relative().flex_none().w(w).h_full().border_l(1).child(edge("w", "x").top(0).bottom(0).left(0).w(GRIP))
      : el.relative().flex_none().w_full().h(h).border_t(1).child(edge("h", "y").left(0).right(0).top(0).h(GRIP));
  }
}
