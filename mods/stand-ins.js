// Stand-ins for Herdr's modules, so a test can draw a view: import this, then the view with `await import(…)`. One set
// for every test file: bun runs them in one process, where a module mocked again doesn't gain names it lacked. Add a
// name here when a view needs one. A Scrollbar drawn is kept, by its list's id, in stand.bars. Each file sets what Herdr's functions answer, in a beforeEach: stand.herdr = { … }.
import { mock } from "bun:test";

// An element takes any call and is itself; the text given to its child() is kept in stand.said.
const el = new Proxy(() => el, { get: (_t, k) => (...a) => { if (k === "child" && typeof a[0] === "string") stand.said.push(a[0]); return el; } });
export const colors = new Proxy({}, { get: () => "#808080" });
export const stand = { herdr: {}, input: null, said: [], bars: [] };

// exec's answers when asked for a count: count(n) is one; none of NO_COUNT is (git failed, odd output, too big).
export const count = (n) => ({ code: 0, stdout: `${n}\n` });
export const NO_COUNT = [{ code: 1 }, { code: 128, stdout: "0\n" }, { code: null, stdout: "0\n" }, { code: 0 },
  ...["", "\n", " 3\n", "3 4", "3\n4\n", "-1\n", "+1\n", "1.5\n", "1e3\n", "0x10\n", "9007199254740992\n"].map((stdout) => ({ code: 0, stdout }))];

const HERDR = ["agents", "appHome", "closeOverlay", "exec", "focused", "hc", "home", "keys", "knownAgents", "layout", "machines",
  "nextCommand", "notify", "openOverlay", "panes", "props", "run", "setShared", "setAgentOrder", "settings", "shared", "spaces", "terminals", "theme",
  "watchFolder", "window"];
mock.module("herdr", () => Object.fromEntries(HERDR.map((name) => [name, (...a) => stand.herdr[name]?.(...a)])));
mock.module("gpui-kit", () => ({ View: class {}, div: () => el, svg: () => el, image: () => el, PathBuilder: class {} }));
mock.module("gpui-base", () => ({ v_flex: () => el, h_flex: () => el, Input: { new: () => el }, InputState: { new: () => stand.input },
  Scrollbar: { vertical: (id) => { stand.bars.push(id); return el; } }, ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, TextView: { markdown: () => el }, Editor: { new: () => el },
  EditorState: { new: () => ({ release() {} }) } }));
