// The real Inbox sizing the sidebar's column, with stand-ins for Herdr's modules (mods/stand-ins.js). Hidden with the
// sidebar it isn't drawn, and the same copy is drawn again when it's shown: only a size the person dragged is saved.
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Inbox } = await import("./main.js");

let sizes, saved, sent, view, cx;
// run() doesn't change layout(): lands() moves the sections to what was asked, as Herdr does a little later. Each
// section shares the height it drew (".h") only when it's drawn.
const lands = (to = sent) => { sizes = { ...sizes, ...to }; sent = {}; };
const others = () => { for (const [id, px] of Object.entries(sizes)) saved[`${id}.h`] = px; };
const draw = () => view.render(cx);

beforeEach(() => {
  sizes = { spaces: 75, ports: 32, "side-chats": 0 };
  saved = { "spaces.want": 300, "ports.want": 103, "side-chats.want": 71 };
  sent = {};
  stand.herdr = {
    layout: () => ({ id: "sidebar", size: { px: 268 }, children: Object.entries(sizes).map(([id, px]) => ({ id, size: { px } })) }),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; }, run: (cmd, a) => { if (cmd === "layout.resize") sent = { ...sent, [a.id]: a.px }; },
    theme: () => colors, settings: () => ({ zoom: 1 }), spaces: () => [], panes: () => [], machines: () => [], agents: () => [], terminals: () => [],
    keys: () => [], nextCommand: () => new Promise(() => {}), setAgentOrder() {},
  };
  view = Object.create(Inbox.prototype);
  cx = initCx();
  view.init({}, cx);
  view.ownH = 700;
  others();
});

test("its resizes land while it's hidden: drawn again, none is taken for a drag", () => {
  draw();
  expect(Object.keys(sent)).toEqual(["spaces", "ports", "side-chats"]);
  lands(); // hidden: not drawn
  draw(); others(); draw();
  expect(saved["sidebar.sized"]).toBeUndefined();
});

test("hidden once everything has landed, then drawn again at the same sizes: no drag, and nothing is resized", () => {
  draw(); lands(); others();
  view.ownH = 807 - sizes.spaces - sizes.ports - sizes["side-chats"]; // the column's 807, less the others
  draw(); lands(); others();
  for (let shown = 0; shown < 3; shown++) draw();
  expect(saved["sidebar.sized"]).toBeUndefined();
  expect(sent).toEqual({});
});

test("drawn again, it still knows its own sizes: the next one the person drags is saved", () => {
  draw(); lands(); // hidden, as it lands
  draw(); others();
  lands({ spaces: sizes.spaces - 40 });
  draw();
  expect(saved["sidebar.sized"]).toEqual({ spaces: sizes.spaces });
});

test("before Spaces has shared the height it needs, the inbox guesses: its header and room below, and 28 px a row", () => {
  delete saved["spaces.want"];
  stand.herdr.spaces = () => ["a", "b", "c"].map((id) => ({ id, name: id, tabs: [] }));
  draw();
  expect(sent.spaces).toBe(45 + 3 * 28);
});
