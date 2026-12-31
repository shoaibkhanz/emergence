// Sizes a person changes by dragging an edge between two parts (the Git log's dividers, a ticket's page). It draws the
// edge, follows the pointer anywhere in the window, and keeps the size in shared[key] when you let go. What a size may
// be is the caller's: fit(saved) gives the sizes to draw, within their limits and with the defaults for those never
// dragged. Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { div } from "gpui-kit";
import { setShared, shared } from "herdr";
import { zoom } from "./window-fit.js";

const LONG = 24, THICK = 3; // px of the short handle in an edge's strip

export class DragSizes {
  // start(which): the size to drag from when fit gives none (it's as big as it happens to be), or null: not measured yet.
  // pressed(): the view takes the keyboard, say.
  constructor({ key, fit, start = () => null, pressed = () => {} }) {
    Object.assign(this, { key, fit, start, pressed, saved: shared(key) ?? {}, over: null, drag: null });
  }

  /** The sizes to draw. */
  now() { return this.fit(this.saved); }

  /** Keeps more beside the sizes, now. Another copy's may be newer than this one's, so it joins those kept. */
  keep(more) { this.saved = { ...this.saved, ...more }; setShared(this.key, { ...(shared(this.key) ?? {}), ...more }); }

  /** The strip you drag for size `which`: axis "x" | "y"; sign: 1 when it grows with the pointer, -1 against it. The
   *  caller places it. Its handle is brighter under the pointer and while it's dragged. */
  edge(t, { id, which, axis, sign }) {
    const flat = axis === "x", lit = this.over === which || this.drag?.which === which;
    return div().id(id).absolute().flex().items_center().justify_center()[flat ? "cursor_ew_resize" : "cursor_ns_resize"]()
      .child(div().flex_none().w(flat ? THICK : LONG).h(flat ? LONG : THICK).rounded(2).bg(lit ? t.muted : t.border))
      .on_hover((on, cx) => { if (on) this.over = which; else if (this.over === which) this.over = null; cx.notify(); })
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation(); // not the window's drag
        this.pressed();
        const from = this.now()[which] ?? this.start(which);
        if (from == null) return;
        this.drag = { which, at: e.position[axis], from, was: this.saved[which] };
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        if (this.drag?.which !== which) return;
        if (e.pressed_button !== "left") return this.end(cx); // let go outside the window
        const want = { ...this.saved, [which]: Math.round(this.drag.from + (sign * (e.position[axis] - this.drag.at)) / zoom()) };
        this.saved = { ...want, [which]: this.fit(want)[which] };
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => { if (this.drag?.which === which) this.end(cx); });
  }

  // A click alone keeps nothing, in this copy either (setShared writes to disk and redraws every mod).
  end(cx) {
    const { which, from, was } = this.drag, size = this.saved[which];
    this.drag = null;
    if (size != null && size !== from) this.keep({ [which]: size });
    else this.saved = { ...this.saved, [which]: was };
    cx.notify();
  }
}
