// The Git log's split under the log (log-sizes.js's `under`): in the panel ("over", "beside") and the window's "two", the
// pane under the log drags by a strip on its top border; and every divider's handle. Through the real init() and
// render(), with stand-in Git (log-live-setup.js). Sizes are measured in real px, as on_size_change gives them.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { w, view, cx, begin, end } from "./changes-setup.js";
import { byId, calls, inside, val } from "../sidebar-setup.js";
import { draw } from "./tabs-setup.js";
import { ID, goLog, show, pick } from "./log-live-setup.js";
import { stand } from "../stand-ins.js";

beforeEach(begin);
afterEach(end);

const ZOOM = 1.2, BORDER = "#202020", MUTED = "#a0a0a0";
const themed = () => new Proxy({}, { get: (_t, k) => (k === "border" ? BORDER : k === "muted" ? MUTED : "#808080") });

async function open({ window, width, saved = {} }) {
  await goLog(window ? { window: true, saved: { "pr-review.wsize": [width, 800], ...saved } } : { saved, width });
  Object.assign(stand.herdr, { settings: () => ({ zoom: ZOOM }), theme: themed });
  await pick("log");
  view.logClick(ID(2), cx);
  await show();
}
const LAYOUTS = [["over", { width: 860 }], ["beside", { width: 1147 }], ["two", { window: true, width: 1000 }]];

const strip = (which) => byId(draw(), `log-size-${which}`);
const pane = () => byId(draw(), "log-detail");
const sized = (id, h) => val(byId(draw(), id), "on_size_change")?.({ width: 800 * ZOOM, height: h * ZOOM }, cx);
// The room for the log and the pane (the split), and the pane's own height, in logical px. In three columns "log-detail"
// is the details' column, which isn't measured.
const measure = async (room = 600, under = 300) => { sized("log-split", room); sized("log-detail", under); await show(); };
const handler = (el, name) => calls(el, name).find(([, b]) => b === "left").at(-1);
const press = (which) => handler(strip(which), "on_mouse_down")({ position: { x: 100, y: 100 } }, cx);
const move = (which, dy) => val(strip(which), "on_window_mouse_move")({ position: { x: 100, y: 100 + dy }, pressed_button: "left" }, cx);
const release = (which) => handler(strip(which), "on_window_mouse_up")({}, cx);
const drag = async (which, dy) => { press(which); move(which, dy); release(which); await show(); };
const height = () => [val(pane(), "h") ?? null, calls(pane(), "flex_none").length];
const kept = () => w.saved["pr-review.log-sizes"];

test.each(LAYOUTS)("%s: the pane under the log drags by a strip on its top border: up 60 px at zoom 1.2 is 50 px taller, kept once let go", async (layout, how) => {
  await open(how);
  await measure();
  expect([view.logLayout(), calls(strip("under"), "cursor_ns_resize").length, val(strip("under"), "h"), val(strip("under"), "top")]).toEqual([layout, 1, 4, -2]);
  expect(inside(pane()).map((el) => val(el, "id"))).toContain("log-size-under");
  await drag("under", -60);
  expect([height(), kept()]).toEqual([[350, 1], { under: 350 }]);
  await drag("under", 24); // down: shorter
  expect([height(), kept()]).toEqual([[330, 1], { under: 330 }]);
});

test.each(LAYOUTS)("%s: with nothing kept the pane draws as before, with no height of its own; a click alone keeps nothing, here or in shared", async (_layout, how) => {
  await open(how);
  expect(height()).toEqual([null, 0]);
  await measure();
  expect(height()).toEqual([null, 0]);
  press("under");
  release("under");
  await show();
  press("under");
  move("under", 0);
  release("under");
  await show();
  expect([height(), kept(), view.logSizes.drag]).toEqual([[null, 0], undefined, null]);
});

test("a drag stops where the log keeps 120 px and the pane 120 px of the room", async () => {
  await open({ width: 860 });
  await measure(600, 300);
  await drag("under", -900);
  expect([height(), kept()]).toEqual([[480, 1], { under: 480 }]);
  await drag("under", 900);
  expect([height(), kept()]).toEqual([[120, 1], { under: 120 }]);
});

test("a kept size waits for the room to be measured, then is drawn within it; a smaller room clamps it", async () => {
  await open({ width: 860, saved: { "pr-review.log-sizes": { under: 400 } } });
  expect(height()).toEqual([null, 0]);
  await measure(600);
  expect(height()).toEqual([400, 1]);
  await measure(450);
  expect([height(), kept()]).toEqual([[330, 1], { under: 400 }]);
});

test("a press before the pane is measured starts no drag", async () => {
  await open({ width: 860 });
  press("under");
  move("under", -60);
  release("under");
  await show();
  expect([view.logSizes.drag, height(), kept()]).toEqual([null, [null, 0], undefined]);
});

// ---- handles ----

const pill = (which) => inside(strip(which))[0];
const look = (which) => [val(pill(which), "w"), val(pill(which), "h"), calls(pill(which), "rounded").length, val(pill(which), "bg")];
const handles = [["list", "x"], ["details", "x"], ["diff", "y"], ["under", "y"], ["log", "x"]];
const WHERE = { list: { window: true, width: 1300 }, details: { window: true, width: 1300 }, diff: { window: true, width: 1300 },
  under: { width: 860 }, log: { width: 1147 } };

test.each(handles)("the %s divider draws a short rounded handle in the border colour, brighter while hovered or dragged, with no handlers of its own", async (which, axis) => {
  await open(WHERE[which]);
  await measure();
  const [w2, h2] = axis === "x" ? [3, 24] : [24, 3];
  expect(look(which)).toEqual([w2, h2, 1, BORDER]);
  expect(calls(pill(which), "on_mouse_down").length + calls(pill(which), "on_hover").length + calls(pill(which), "id").length).toBe(0);
  expect([val(strip(which), axis === "x" ? "w" : "h"), calls(strip(which), "justify_center").length]).toEqual([4, 1]);
  val(strip(which), "on_hover")(true, cx);
  await show();
  expect(look(which)[3]).toBe(MUTED);
  val(strip(which), "on_hover")(false, cx);
  await show();
  expect(look(which)[3]).toBe(BORDER);
  press(which);
  await show();
  expect(look(which)[3]).toBe(MUTED);
  release(which);
  await show();
  expect(look(which)[3]).toBe(BORDER);
});
