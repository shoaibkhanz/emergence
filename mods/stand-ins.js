// Stand-ins for Herdr's modules, so a test can draw a view: import this, then the view with `await import(…)`. One set
// for every test file: bun runs them in one process, where a module mocked again doesn't gain names it lacked. Add a
// name here when a view needs one. A Scrollbar drawn is kept, by its list's id, in stand.bars. A click handler is kept by its element's id in stand.clicks (the id
// given last before on_click; a test presses it with stand.clicks[id]()). Each file sets what Herdr's functions answer, in a beforeEach: stand.herdr = { … }.
import { mock } from "bun:test";

// An element takes any call and is itself; its calls are kept in el.calls, after what made it (["svg", path]). The text
// given to a child() is kept in stand.said too, and when() draws what it adds if its condition holds, as Herdr's does.
let lastId;
const make = (...made) => {
  const calls = [made];
  const el = new Proxy(() => el, { get: (_t, k) => k === "calls" ? calls : (...a) => {
    calls.push([k, ...a]);
    if (k === "child" && typeof a[0] === "string") stand.said.push(a[0]);
    if (k === "id") lastId = a[0];
    if (k === "on_click") stand.clicks[lastId] = a[0];
    if (k === "when" && a[0]) a[1](el);
    return el;
  } });
  return el;
};
export const colors = new Proxy({}, { get: () => "#808080" });
export const stand = { herdr: {}, input: null, said: [], bars: [], clicks: {} };

const HERDR = ["agents", "appHome", "closeOverlay", "exec", "focused", "hc", "home", "keys", "knownAgents", "layout", "machines",
  "nextCommand", "notify", "openOverlay", "panes", "props", "run", "setShared", "setAgentOrder", "settings", "shared", "spaces", "terminals", "theme",
  "watchFolder", "window"];
mock.module("herdr", () => Object.fromEntries(HERDR.map((name) => [name, (...a) => stand.herdr[name]?.(...a)])));
mock.module("gpui-kit", () => ({ View: class {}, div: () => make("div"), svg: (path) => make("svg", path), image: () => make("image") }));
mock.module("gpui-base", () => ({ v_flex: () => make("v_flex"), h_flex: () => make("h_flex"), Input: { new: () => make("Input") }, InputState: { new: () => stand.input },
  Scrollbar: { vertical: (id) => { stand.bars.push(id); return make("Scrollbar"); } }, ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, TextView: { markdown: () => make("markdown") }, Editor: { new: () => make("Editor") },
  EditorState: { new: () => ({ release() {} }) }, Textarea: { new: () => make("Textarea") }, TextareaState: { new: () => stand.input } }));

// A cx for a view's init(): its timers are kept ({ ms, fn }) in cx.timers and cx.every(ms) calls those of that period;
// spawned tasks run at once (nextCommand never answers unless a test says so); cx.notified counts the redraws asked
// for; its focus handle says cx.focus (default false).
export function initCx() {
  const cx = { timers: [], notified: 0, focus: false, notify: () => { cx.notified++; }, sleep: () => new Promise(() => {}),
    spawn: (f) => f(cx), focus_handle: () => ({ is_focused: () => cx.focus, focus() {} }),
    timer: { every: (ms, fn) => cx.timers.push({ ms, fn }), after: () => {} },
    every: (ms) => cx.timers.filter((t) => t.ms === ms).forEach((t) => t.fn(cx)) };
  return cx;
}
