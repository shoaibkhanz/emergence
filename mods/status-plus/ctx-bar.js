// The context's bar (ctx-meter.js says what): a line as long as the whole window, filled as far as it's used, with a
// tick where the agent compacts. width: px, or none for all the room; h: the tick's height.
import { div } from "gpui-kit";

const part = (x) => `${Math.max(0, Math.min(100, 100 * x))}%`;
export function ctxBar(t, { fill, mark }, ink, { width = null, h = 8, line = 2 } = {}) {
  const at = (el) => el.absolute().top((h - line) / 2).left(0).h(line).rounded(line / 2);
  return div().relative().flex_none().h(h).when(width == null, (el) => el.w_full()).when(width != null, (el) => el.w(width))
    .child(at(div()).w_full().bg(t.input)).child(at(div()).bg(ink).w(part(fill)))
    .when(mark != null, (el) => el.child(div().absolute().top(0).left(0).h(h).w(part(mark)).border_r(1).border_color(t.foreground)));
}
