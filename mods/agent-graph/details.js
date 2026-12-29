// One open sub-agent or script, wherever it's drawn. p: what a window's props say ({ detail | shell, owner, … }).
import { props } from "herdr";
import { Detail } from "./detail.js";
import { ShellDetail } from "./shell-detail.js";
import { holdKeyboard } from "./dialog.js";

export const openDetails = (cx, p, host) => (p.shell ? new ShellDetail(cx, p, host) : new Detail(cx, p, host));

/** The next one opened in the place of `was`: on the same tab, with what `was` held let go (never its window's keyboard). */
export function stepDetails(cx, was, p, host) {
  const next = openDetails(cx, { ...p, tab: p.tab ?? was.tab ?? was.p.tab }, host); // a script has no tabs: it carries the last one on
  was.dialog = { ...was.dialog, closed() {} };
  was.close();
  return next;
}

// A window of its own (what mod.open's props name). near: the rows around it when it opened, at: which one it is, so the
// arrow buttons work here too.
export function windowDetails(cx) {
  const p = props() ?? {}, near = p.near ?? [], h = cx.focus_handle(), held = holdKeyboard(cx, () => h.focus());
  let at = p.at ?? 0, view;
  const host = { ...held, h, ...(near.length > 1 ? { can: (by) => Boolean(near[at + by]),
    step(by, cx) { if (near[at + by]) { at += by; view = stepDetails(cx, view, { ...p, detail: null, shell: null, sub: null, tab: null, ...near[at] }, host); cx.notify(); } } } : {}) };
  view = openDetails(cx, p, host);
  return { render: (cx) => view.render(cx), close: () => view.close(), get view() { return view; } };
}
