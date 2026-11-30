// Spaces' tools, with stand-ins for Herdr's modules (mods/stand-ins.js): the real init(), render(), rows, clicks and keys.
import { describe, test, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { stand, initCx, textBox, pressInBox, booking } from "../stand-ins.js";
const { default: Spaces } = await import("./main.js");

// The same spaces as main.test.js. shop is a repo with a worktree in a space (checkout) and one in none (feat/tax);
// hotfix is a worktree whose main checkout isn't open; notes isn't a repo; fresh isn't known yet; api is a repo on
// another machine.
const key = (folder, on = null) => JSON.stringify([on, folder]);
const px = 268, SHOP = key("/r/shop/.git"), TAX = key("/w/tax");
const IDS = ["shop", "checkout", "hotfix", "notes", "fresh", "api"];
let saved, writes, ran, opened, list, view, cx, afters, took, box;
beforeEach(() => {
  saved = {};
  writes = [];
  ran = [];
  opened = [];
  list = IDS.map((id) => ({ id, name: id, folder: `/r/${id}`, machine: id === "api" ? "box" : undefined, active: id === "shop", status: "idle", tabs: [] }));
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  stand.herdr = { panes: () => [], machines: () => [{ name: "box", layout: "ready" }], settings: () => ({ zoom: 1.2 }), window: () => ({ active: false }), focused: () => null,
    theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => list, hc: async () => ({}), nextCommand: () => new Promise(() => {}),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; writes.push(k); }, run: (...a) => { ran.push(a); }, openOverlay: (o) => { opened.push(o); } };
  afters = []; // timers set with cx.timer.after
  took = 0; // how many times the list was given the keyboard
  cx = Object.assign(initCx(), { stopped: 0, stop_propagation: () => { cx.stopped++; },
    focus_handle: () => ({ is_focused: () => cx.focus, focus: () => { expect(view.filtering && view.inBox).toBe(false); took++; cx.focus = true; box.held = false; } }) });
  cx.timer.after = booking(() => afters);
  box = stand.input = textBox(cx);
  stand.herdr.layout = () => null;
  view = Object.create(Spaces.prototype);
  view.init({}, cx);
  const git = (name, branch, more = {}) => ({ name, branch, ahead: 0, behind: 0, repo: SHOP, top: `/r/${name}`, linked: false, ...more });
  Object.assign(view, {
    foldedSpaces: new Set(), folded: new Set(), othersOpen: new Set(["shop"]), reconnecting: {}, machines: [{ name: "box", state: "connected" }],
    git: {
      [key("/r/shop")]: git("shop", "spike", { ahead: 1, behind: 2 }),
      [key("/r/checkout")]: git("shop", "feat/checkout", { linked: true, top: "/r/checkout" }),
      [key("/r/hotfix")]: git("billing", "fix/totals", { linked: true, repo: key("/r/billing/.git"), top: "/r/hotfix" }),
      [key("/r/notes")]: null,
      [key("/r/api", "box")]: git("payments-api", "main", { repo: key("/r/api/.git", "box") }),
    },
    trees: { [SHOP]: { list: [{ path: "/r/shop", branch: "spike" }, { path: "/r/checkout", branch: "feat/checkout" }, { path: "/w/tax", branch: "feat/tax" }],
      track: { "feat/tax": { ahead: 3, behind: 4 } } } },
  });
});

const calls = (el, name) => (el?.calls ?? []).filter(([k]) => k === name); // none for words, or a part that isn't drawn
const val = (el, name) => calls(el, name).at(-1)?.[1];
const inside = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : []));
const all = (el) => [el, ...inside(el).flatMap(all)];
const byId = (el, id) => all(el).find((e) => val(e, "id") === id);
const icon = (el) => (el?.calls?.[0][0] === "svg" ? el.calls[0][1] : null);
const row = (id) => byId(view.render(cx), id.includes(":") ? id : `space-${id}`);
const WT = `wt-p:${TAX}`, OTHERS = "others-o:shop", CLEAN = "clean-c:shop";
const parts = (el) => all(el).map((e) => (typeof e === "string" ? e : icon(e))).filter(Boolean); // its words and icons, in order
const press = (el, name, button, ...a) => calls(el, name).find(([, b]) => b === button).at(-1)(...a);
const OURS = (name) => `mods/spaces-plus/${name}.svg`, HERDRS = (name) => `mods/workspace-chrome/${name}.svg`;

// Spaces' tools: the four buttons in its heading and the filter box under it, drawn and pressed for real. What keys
// pressed in the box must never do to the list is in mods/sidebar-filter.test.js.
describe.each([["never fire", false], ["fire", true]])("Spaces' tools (the box's focus and blur events %s)", (_fire, events) => {
  const LABELS = { filter: "Filter", current: "Show the current space", expand: "Expand all", collapse: "Collapse all" };
  const ICONS = { filter: "list-filter", current: "locate-fixed", expand: "chevrons-up-down", collapse: "chevrons-down-up" };
  const TOOLS = Object.keys(LABELS), BUTTONS = TOOLS.map((name) => `spaces-${name}`);
  const FOLDED = { spaces: true }, REBUILT = { name: "box", state: "unreachable", why: 'a different core answers there ("z")' };
  let stored, scrolled, hidden;
  beforeEach(() => {
    stored = {};
    scrolled = [];
    hidden = false;
    globalThis.localStorage = { getItem: () => null, setItem: (k, v) => { stored[k] = JSON.parse(v); } };
    stand.herdr.layout = () => ({ id: "root", children: [{ id: "sidebar", size: { px }, ...(hidden && { hidden }) }] });
    view.list = { scroll_to_item: (at) => scrolled.push(view.drawn[at]) };
    box.events = events;
    // During a draw Herdr refuses notify(), and its docs don't say the rest is allowed, so none of it may happen then.
    let drawing = false;
    const { notify } = cx, { after } = cx.timer, render = view.render.bind(view), outside = (f) => (...a) => { if (drawing) throw new Error("during a draw"); return f(...a); };
    view.render = (c) => { drawing = true; try { return render(c); } finally { drawing = false; } };
    cx.notify = outside(notify);
    cx.timer.after = (...a) => { const task = after(...a); return { ...task, cancel: outside(task.cancel) }; };
    for (const name of ["focus", "blur", "set_value"]) box[name] = outside(box[name]);
  });
  afterEach(() => { setSystemTime(); });

  const draws = (n = 1) => { for (let i = 0; i < n; i++) { view.render(cx); fire(); } };
  const fire = (upTo = 300) => { // the timers booked for that long or less
    const due = afters.filter((t) => t.ms <= upTo);
    afters = afters.filter((t) => t.ms > upTo);
    due.forEach((t) => t.fn(cx));
  };
  const keys = () => (cx.focus ? "list" : box.held ? "box" : "terminal"); // who has the keyboard
  const onRoot = () => { const root = view.render(cx); return (id, name = "on_click") => val(byId(root, id), name); }; // handlers, kept to use with no draw between
  const heading = () => inside(view.render(cx))[0];
  const ids = (el) => inside(el).map((e) => val(e, "id"));
  const hover = (on) => val(heading(), "on_hover")(on, cx);
  const click = (name) => { hover(true); val(byId(view.render(cx), `spaces-${name}`), "on_click")({}, cx); };
  const clickName = () => val(byId(view.render(cx), "spaces-fold"), "on_click")({}, cx);
  const filterBox = () => byId(view.render(cx), "spaces-box");
  const listed = () => ids(byId(view.render(cx), "spaces-list"));
  const open = (text = "") => { click("filter"); draws(); if (text) box.type(text); };
  const close = () => { if (view.filtering) click("filter"); };
  const inBox = (k, options) => pressInBox(view.render(cx), k, cx, box, options);
  const inList = (k, is_held = false) => val(view.render(cx), "on_key_down")({ key: k, keystroke: k, is_held }, cx);
  const focuses = () => box.log.filter(([what]) => what === "focus").length;
  const lag = () => { // shared() falls behind: what's written shows only once the function this returns is called
    let stale = { ...saved };
    stand.herdr.shared = (k) => stale[k];
    return () => { stale = { ...saved }; stand.herdr.shared = (k) => saved[k]; };
  };

  describe("the buttons", () => {
    test("drawn only with the pointer on the heading, left of +; a redraw is asked for only when that changes", () => {
      expect(ids(heading())).toEqual(["spaces-fold", undefined, "space-new"]);
      cx.notified = 0;
      hover(false);
      expect(cx.notified).toBe(0);
      for (const _ of "123") { hover(true); expect(cx.notified).toBe(1); } // arrivals can outnumber departures
      expect(ids(heading())).toEqual(["spaces-fold", undefined, ...BUTTONS, "space-new"]);
      for (const _ of "12") { hover(false); expect(cx.notified).toBe(2); }
      expect(ids(heading())).toEqual(["spaces-fold", undefined, "space-new"]);
    });
    test("hovering writes nothing, runs nothing and sets no timer", () => {
      draws();
      writes = [];
      for (const on of [true, true, false, true]) { hover(on); view.render(cx); }
      expect([writes, afters, ran]).toEqual([[], [], []]);
    });
    test("it's the whole heading that's hovered, and no button blocks it: moving onto one isn't leaving", () => {
      hover(true);
      const head = heading();
      expect([val(head, "id"), all(head).filter((e) => calls(e, "on_hover").length)]).toEqual(["spaces-heading", [head]]);
      expect(all(head).filter((e) => calls(e, "occlude").length)).toEqual([]);
    });
    test("each is like +, with its own icon, tooltip and label", () => {
      hover(true);
      const root = view.render(cx), plus = byId(root, "space-new"), own = ["id", "tooltip", "role", "accessibility_label", "on_click", "hover", "child"];
      const look = (el) => el.calls.filter(([k]) => !own.includes(k));
      const hovered = (el) => { const got = [], style = new Proxy({}, { get: (_t, k) => (c) => { got.push([k, c]); return style; } }); val(el, "hover")(style); return got; };
      expect([val(plus, "size"), hovered(plus)]).toEqual([26, [["bg", "hover"], ["text_color", "foreground"]]]);
      for (const name of TOOLS) {
        const el = byId(root, `spaces-${name}`), [picture] = inside(el);
        expect([name, look(el), hovered(el)]).toEqual([name, look(plus), hovered(plus)]);
        expect(["tooltip", "role", "accessibility_label"].map((k) => val(el, k))).toEqual([LABELS[name], "button", LABELS[name]]);
        expect([icon(picture), val(picture, "size")]).toEqual([OURS(ICONS[name]), 14]);
      }
    });
    test("their icons are Lucide's shapes", async () => {
      const line = (x1, x2, y1, y2) => `<line x1="${x1}" x2="${x2}" y1="${y1}" y2="${y2}"/>`, path = (d) => `<path d="${d}"/>`;
      const shapes = { "list-filter": ["M2 5h20", "M6 12h12", "M9 19h6"].map(path), "chevrons-up-down": ["m7 15 5 5 5-5", "m7 9 5-5 5 5"].map(path),
        "chevrons-down-up": ["m7 20 5-5 5 5", "m7 4 5 5 5-5"].map(path),
        "locate-fixed": [line(2, 5, 12, 12), line(19, 22, 12, 12), line(12, 12, 2, 5), line(12, 12, 19, 22), '<circle cx="12" cy="12" r="7"/>', '<circle cx="12" cy="12" r="3"/>'] };
      for (const [name, drawn] of Object.entries(shapes))
        expect([name, (await Bun.file(`${import.meta.dir}/${name}.svg`).text()).match(/<(path|line|circle)[^>]*>/g)]).toEqual([name, drawn]);
    });
    test("at 200 px they all fit: the name gives way, to 24 px, and nothing else does", () => {
      hover(true);
      const head = heading(), [title, spacer, ...buttons] = inside(head);
      const fixed = val(head, "pl") + val(head, "pr") + val(inside(title)[0], "size") + val(title, "gap") + buttons.reduce((w, b) => w + val(b, "size"), 0);
      expect([buttons.length, buttons.every((b) => calls(b, "flex_none").length), 200 - fixed]).toEqual([5, true, 24]);
      expect([val(title, "min_w"), calls(title, "flex_none").length, calls(spacer, "flex_1").length, val(head, "gap")]).toEqual([0, 0, 1, undefined]);
    });
    test("they replace the key hint, whether it's the pointer or the open filter that shows them", () => {
      cx.focus = true;
      const hint = () => { draws(); return parts(heading()).filter((p) => p.includes("←")); };
      expect(hint()).toEqual(["← fold"]);
      hover(true);
      expect(hint()).toEqual([]);
      hover(false);
      expect(hint()).toEqual(["← fold"]);
      open();
      hover(false);
      cx.focus = true;
      expect([hint(), ids(heading()).slice(2, -1)]).toEqual([[], BUTTONS]);
      close();
      hover(false);
      expect([hint(), ids(heading()).length]).toEqual([["← fold"], 4]);
    });
    test("folded, all four still show; none folds it, and all but Collapse all open it", () => {
      for (const name of TOOLS) for (const folds of [{}, FOLDED]) {
        saved["sidebar.folds"] = folds;
        hover(true);
        expect([name, ids(heading()).slice(2, -1)]).toEqual([name, BUTTONS]);
        click(name);
        expect([name, saved["sidebar.folds"]]).toEqual([name, name === "collapse" ? folds : {}]);
        saved["sidebar.folds"] = {};
        close();
      }
    });
    test("only Filter moves the keyboard, into the box", () => {
      for (const name of ["current", "expand", "collapse", "filter"]) for (const focus of [false, true]) {
        cx.focus = focus;
        click(name);
        draws();
        expect([name, focus, cx.focus, box.held, took, ran]).toEqual([name, focus, focus && name !== "filter", name === "filter", 0, []]);
        close();
      }
    });
  });

  describe("the box", () => {
    test("'Filter spaces', 30 px high with 6 under it, above the list; a press in it doesn't reach the section", () => {
      expect(filterBox()).toBeUndefined();
      open();
      const [, outer, body, ...more] = inside(view.render(cx)), [el] = inside(outer);
      expect([val(outer, "h"), calls(outer, "flex_none").length, val(el, "id"), val(el, "h")]).toEqual([36, 1, "spaces-box", 30]);
      expect([byId(body, "spaces-list") !== undefined, more]).toEqual([true, []]);
      expect([stand.inputOptions.placeholder, inside(el).filter((e) => e.calls[0][0] === "Input").map((e) => val(e, "accessibility_label"))]).toEqual(["Filter spaces", ["Filter spaces"]]);
      press(el, "on_mouse_down", "left", {}, cx);
      expect(cx.stopped).toBe(1); // or the section would take the keyboard
    });
    test("typing filters and asks for a redraw; blanks are no text, and the box stays", () => {
      open();
      cx.notified = 0;
      box.type("notes");
      expect([cx.notified, listed()]).toEqual([1, ["machine-local", "space-notes"]]);
      box.type("   ");
      expect([listed().includes("space-fresh"), filterBox() !== undefined]).toEqual([true, true]);
    });
    test("opening it says Spaces was the last section used (a switched-off Inbox asks), but only if it wasn't", () => {
      saved["sidebar.keys"] = "ports";
      open();
      expect(saved["sidebar.keys"]).toBe("spaces");
      close();
      writes = [];
      open();
      expect(writes).not.toContain("sidebar.keys");
    });
    test("hiding the sidebar keeps it and its text, and neither is saved", () => {
      open("notes");
      hidden = true;
      cx.every(250);
      cx.every(15000);
      hidden = false;
      expect([filterBox() !== undefined, box.value(), listed()]).toEqual([true, "notes", ["machine-local", "space-notes"]]);
      expect([stored, [...new Set(writes)].sort()]).toEqual([{}, ["sidebar.keys", "space.colors", "spaces.cursor", "spaces.want"]]);
    });
    test("filtering reads no Git and starts no timer", () => {
      const asked = [], timers = cx.timers.length;
      stand.herdr.exec = (...a) => { asked.push(a); return new Promise(() => {}); };
      open();
      for (const text of ["t", "ta", "tax", ""]) { box.type(text); view.render(cx); }
      expect([asked, cx.timers.length, afters]).toEqual([[], timers, []]);
    });
  });

  describe("what it lists", () => {
    test("matches and their parents, whatever is folded, without changing what's saved", () => {
      Object.assign(view, { foldedSpaces: new Set(["shop"]), othersOpen: new Set() });
      open();
      for (const [text, want] of [["TAX", ["space-shop", WT]], ["check", ["space-shop", "space-checkout"]], ["shop", ["space-shop"]],
        ["o", ["space-shop", "space-checkout", "space-hotfix", "space-notes"]]]) {
        box.type(text);
        expect([text, listed()]).toEqual([text, ["machine-local", ...want]]);
      }
      expect([[...view.foldedSpaces], [...view.othersOpen], stored]).toEqual([["shop"], [], {}]);
    });
    test("every repo looks unfolded; its chevron, ← and → fold nothing, and what was saved still holds afterwards", () => {
      for (const folds of [["shop"], []]) {
        view.foldedSpaces = new Set(folds);
        open("tax");
        expect(parts(row("shop"))).toEqual([HERDRS("chevron-down"), OURS("folder-git-2"), "shop", "spike", "↑1", "↓2"]);
        press(byId(row("shop"), "fold-shop"), "on_mouse_down", "left", {}, cx);
        cx.focus = true;
        for (const k of ["left", "right", "h", "l"]) { view.cur = "s:shop"; inList(k); expect([k, view.cur]).toEqual([k, "s:shop"]); }
        expect([[...view.foldedSpaces], stored, opened]).toEqual([folds, {}, []]);
        close();
        expect(listed().includes(WT)).toBe(!folds.length);
      }
    });
    test("no Other worktrees or Clean up; they're back once the text is blank", () => {
      open("e");
      const special = () => listed().filter((id) => [OTHERS, CLEAN].includes(id));
      expect(special()).toEqual([]);
      box.type(" ");
      expect(special()).toEqual([OTHERS, CLEAN]);
    });
    test("a folded machine shows its matches and looks unfolded; its heading changes no fold, and its + works", () => {
      for (const folds of [["box"], []]) {
        view.folded = new Set(folds);
        open("api");
        const head = byId(view.render(cx), "machine-box");
        expect([listed(), view.rows.map((r) => r.key), parts(head).at(-1)]).toEqual([["machine-box", "space-api"], ["s:api"], HERDRS("chevron-down")]);
        val(head, "on_click")({}, cx);
        expect([[...view.folded], stored]).toEqual([folds, {}]);
        val(byId(head, "machine-add-box"), "on_click")({}, cx);
        expect(ran.at(-1)).toEqual(["space.new", { machine: "box" }]);
        close();
        expect(listed().includes("space-api")).toBe(!folds.length);
      }
    });
    test("a machine with no matches isn't drawn, whatever its state; rebuilt and reconnecting ones stay", () => {
      view.machines = [{ name: "box", state: "connected" }, { name: "empty", state: "connected" }, { name: "login", state: "needs_login" },
        { name: "off", state: "asleep" }, { ...REBUILT, name: "new" }];
      view.reconnecting = { again: { machine: { name: "again" }, busy: true } };
      for (const m of ["again", "box", "empty", "login", "new", "off"]) expect(listed()).toContain(`machine-${m}`);
      open("notes");
      expect(listed()).toEqual(["machine-local", "space-notes", "machine-again", "machine-new"]);
      box.type("api");
      expect(listed()).toEqual(["machine-again", "machine-box", "space-api", "machine-new"]);
    });
    test("with no matches it says so: with machines or without, and when the only one is on a rebuilt machine", () => {
      const says = () => { const body = byId(view.render(cx), "spaces-list"); return [parts(body).includes("No spaces match."), view.rows.length, ids(body).filter(Boolean)]; };
      open("notes");
      expect(says()).toEqual([false, 1, ["machine-local", "space-notes"]]);
      box.type("zzz");
      expect(says()).toEqual([true, 0, ["spaces-none"]]);
      view.machines = [REBUILT];
      box.type("api");
      expect(says()).toEqual([true, 0, ["spaces-none", "machine-box"]]);
      list = list.filter((s) => s.id !== "api");
      view.machines = [];
      expect(says()).toEqual([true, 0, ["spaces-none"]]);
      box.type("");
      expect(says()[0]).toBe(false);
    });
    test("a worktree that arrives while a filter is on is filtered too", () => {
      const { trees } = view;
      view.trees = {};
      open("tax");
      expect(listed()).toEqual(["spaces-none"]);
      view.trees = trees;
      expect(listed()).toEqual(["machine-local", "space-shop", WT]);
      box.type("notes");
      expect(listed()).toEqual(["machine-local", "space-notes"]);
    });
    test("a drag, a click, a right-click and the keys act on the real row", async () => {
      stand.herdr.exec = async () => ({ code: 0, stdout: "", stderr: "" });
      open("notes");
      box.type("o");
      press(row("hotfix"), "on_mouse_down", "left");
      val(row("notes"), "on_mouse_move")({}, cx);
      press(row("notes"), "on_mouse_up", "left", {}, cx);
      box.type("tax");
      val(row(WT), "on_click")();
      press(row(WT), "on_mouse_down", "right");
      expect(ran).toEqual([["space.move", { id: "hotfix", index: 4 }], ["space.new", { folder: "/w/tax", machine: "" }]]);
      expect(view.menuFor).toEqual({ on: null, path: "/w/tax", label: "feat/tax", branch: "feat/tax", space: null });
      cx.focus = true;
      view.cur = `p:${TAX}`;
      for (const [k, title] of [["left", "Delete worktree?"], ["right", "Archive worktree?"]]) {
        opened = [];
        inList(k);
        for (let i = 0; i < 20; i++) await null; // it asks once git has answered
        expect([k, opened.map((o) => [o.props.title, o.props.path])]).toEqual([k, [[title, "/w/tax"]]]);
      }
      opened = [];
      inList("shift-left");
      expect(opened[0].props.ticked).toEqual([TAX]);
      ran = [];
      inList("enter");
      expect(ran).toEqual([["space.new", { folder: "/w/tax", machine: "" }]]);
    });
  });

  describe("spaces.want", () => {
    test("doesn't follow the results; the open box adds 36, blank or not; each change is written once", () => {
      draws();
      const closed = saved["spaces.want"];
      writes = [];
      open();
      draws(3);
      expect([saved["spaces.want"], writes.filter((k) => k === "spaces.want").length]).toEqual([closed + 36, 1]);
      writes = [];
      for (const text of ["t", "tax", "zzz", "api", "  ", ""]) { box.type(text); draws(2); }
      expect([saved["spaces.want"], writes]).toEqual([closed + 36, []]);
      close();
      draws(3);
      expect([saved["spaces.want"], writes]).toEqual([closed, ["spaces.want"]]);
    });
    test("is what's folded without the filter, and 31 with Spaces folded, though its rows are still worked out", () => {
      Object.assign(view, { foldedSpaces: new Set(["shop"]), folded: new Set(["box"]) });
      for (const text of ["", "tax", "api"]) {
        open(text);
        draws();
        expect([text, saved["spaces.want"]]).toEqual([text, 31 + 14 + 4 * 28 + 2 * 26 + 36]);
        close();
      }
      open("tax");
      saved["sidebar.folds"] = FOLDED; // not by its name, so the box is still open in this draw
      view.render(cx);
      expect([saved["spaces.want"], view.rows.map((r) => r.key)]).toEqual([31, ["s:shop", `p:${TAX}`]]);
    });
  });

  test("the cursor stays on a row that still shows; if the text hides it, it goes to the first row that matches itself", () => {
    view.cur = "s:notes";
    open();
    for (const [text, cur] of [["o", "s:notes"], ["tax", `p:${TAX}`], ["zzz", null], ["check", "s:checkout"]]) {
      box.type(text);
      draws(2);
      expect([text, view.cur]).toEqual([text, cur]); // never shop, kept only as a parent
    }
    box.type("o");
    view.render(cx);
    view.cur = "s:notes";
    list = list.filter((s) => s.id !== "notes");
    draws();
    expect(view.cur).toBe("s:hotfix"); // the same text, and its space closed: the nearest, as today
  });

  describe("Enter, ↓ and Esc in the box", () => {
    const LEAVE = { enter: () => { box.submit(); inBox("enter"); }, "enter, its submit last": () => { inBox("enter"); box.submit(); }, down: () => inBox("down") };
    const ALL = { ...LEAVE, escape: () => inBox("escape") };

    test.each(Object.keys(LEAVE))("%s: the list gets the keyboard, on the first row that matches itself, with the filter still on", (k) => {
      for (const [text, cur] of [["tax", `p:${TAX}`], ["check", "s:checkout"], ["notes", "s:notes"], ["", "s:shop"], ["  ", "s:shop"]]) {
        open(text);
        draws();
        view.cur = view.rows.at(text.trim() ? 0 : -1).key;
        LEAVE[k]();
        expect([text, cx.focus, box.held]).toEqual([text, false, true]); // not until its press is over
        fire();
        expect([text, cx.focus, box.held, view.cur, filterBox() !== undefined, box.value()]).toEqual([text, true, false, cur, true, text]);
        expect([ran, opened]).toEqual([[], []]);
        close();
      }
    });
    test.each(Object.keys(LEAVE))("%s, with no matches, does nothing, and the box keeps the keyboard", (k) => {
      open("zzz");
      draws();
      writes = [];
      LEAVE[k]();
      fire();
      draws();
      expect([cx.focus, box.held, took, box.value(), view.cur, writes, ran]).toEqual([false, true, 0, "zzz", null, [], []]);
    });
    test("Esc clears and closes it, and the list gets the keyboard, with no blur(): the box is there as long as it has it", () => {
      open("tax");
      box.log = [];
      inBox("escape");
      expect([cx.focus, box.held, filterBox() !== undefined]).toEqual([false, true, true]);
      fire();
      expect([cx.focus, box.held, took, box.value(), filterBox(), box.log, ran]).toEqual([true, false, 1, "", undefined, [["set_value", ""]], []]);
    });
    test.each(Object.keys(ALL))("%s, then the box is closed, Spaces folded (shared() behind or not) or the sidebar hidden: the list isn't given the keyboard", (k) => {
      for (const [what, stop] of [["closed", close], ["folded", clickName], ["folded, behind", () => { const catchUp = lag(); clickName(); return catchUp; }], ["hidden", () => { hidden = true; }]]) {
        saved["sidebar.folds"] = {};
        hidden = false;
        open("tax");
        draws();
        ALL[k]();
        const catchUp = stop();
        fire();
        catchUp?.();
        expect([what, took, cx.focus, saved["sidebar.folds"]]).toEqual([what, 0, false, what.startsWith("folded") ? FOLDED : {}]);
        // Hidden, Esc still clears and closes it, and lets go of the keyboard, in case it's still there.
        expect([what, view.filtering, box.held, box.value()]).toEqual(what === "hidden" && k !== "escape" ? [what, true, true, "tax"] : [what, false, false, ""]);
        close();
      }
    });
    test.each(Object.keys(ALL))("%s, held down: what it repeats in the list does nothing, until another press", (k) => {
      const name = k.split(",")[0];
      stand.herdr.focused = () => ({ pane: "p1" }); // Esc in the list goes back to it
      open("o");
      draws();
      ALL[k]();
      fire();
      for (const _ of "123") inList(name, true);
      expect([ran, view.cur, took]).toEqual([[], "s:shop", 1]);
      inList("enter");
      inList("enter", true); // held from its start in the list, it repeats, as today
      expect(ran).toEqual(Array(2).fill(["space.select", { id: "shop" }]));
    });

    // A long list: 40 spaces come before the rest.
    const long = () => {
      const extra = Array.from({ length: 40 }, (_, n) => ({ ...list[3], id: `n${n}`, name: `n${n}`, active: false }));
      extra.forEach((s) => view.seen.add(s.id));
      list = [...extra, ...list];
    };
    test.each(Object.keys(ALL))("%s, in a long list: after the next draw, and only once, it scrolls to the cursor's row as it is by then", (k) => {
      long();
      for (const folds of [[], ["shop"]]) {
        view.foldedSpaces = new Set(folds);
        open("checkout");
        draws(2);
        view.cur = "s:checkout"; // its repo, kept above it, still showed, so the cursor had stayed there
        draws(1);
        scrolled = [];
        ALL[k]();
        expect([k, scrolled]).toEqual([k, []]);
        fire();
        expect([k, keys(), scrolled]).toEqual([k, "list", []]);
        draws(3);
        const at = k === "escape" && folds.length ? "s:shop" : "s:checkout"; // folded again, checkout isn't listed: its parent
        expect([k, folds, view.cur, scrolled, view.drawn.indexOf(at) > 40]).toEqual([k, folds, at, [at], k === "escape"]);
        close();
      }
    });
    test.each(Object.keys(ALL))("%s: that scroll is cancelled by folding, another button, +, or 1 s with no draw", (k) => {
      const START = Date.now();
      for (const [what, stop] of [["folding", (on) => { on("spaces-fold")({}, cx); on("spaces-fold")({}, cx); }], ["Expand all", (on) => on("spaces-expand")({}, cx)],
        ["+", (on) => on("space-new")({}, cx)], ["1 s", () => setSystemTime(START + 1001)], ["nothing", () => setSystemTime(START + 999)]]) {
        setSystemTime(START);
        saved["sidebar.folds"] = {};
        open("notes");
        draws();
        const on = onRoot();
        scrolled = [];
        ALL[k]();
        fire();
        stop(on);
        draws(2);
        expect([what, scrolled]).toEqual([what, what === "nothing" ? ["s:notes"] : []]);
        close();
      }
    });
  });

  describe("closing the box any other way", () => {
    const WAYS = { Filter: () => click("filter"), "Show the current space": () => click("current"), "Collapse all": () => click("collapse"), "folding Spaces": clickName };
    test.each(Object.keys(WAYS))("%s calls blur() before it goes, and clears it; the list isn't given the keyboard", (way) => {
      for (const held of [true, false]) {
        saved["sidebar.folds"] = {};
        open("tax");
        Object.assign(box, { held, log: [], blur: () => { box.log.push(["blur", view.filtering]); box.held = false; } });
        WAYS[way]();
        fire();
        expect([held, box.log, box.value(), box.held, filterBox()]).toEqual([held, [["blur", true], ["set_value", ""]], "", false, undefined]);
        expect([cx.focus, took, ran]).toEqual([false, 0, []]);
      }
    });
    test("folding with the keyboard in the list still gives it back, once; in the box, only blur() does", () => {
      stand.herdr.focused = () => ({ pane: "p1" });
      open("tax");
      clickName();
      expect(ran).toEqual([]);
      saved["sidebar.folds"] = {};
      open("tax");
      Object.assign(box, { held: false });
      cx.focus = true;
      clickName();
      expect(ran).toEqual([["pane.focus", { pane: "p1" }]]);
    });
    test("with no box open nothing calls blur(), and Expand all leaves an open one as it is", () => {
      for (const f of [clickName, clickName, ...["current", "expand", "collapse"].map((name) => () => click(name))]) f();
      expect(box.log).toEqual([]);
      open("tax");
      box.log = [];
      click("expand");
      draws();
      expect([filterBox() !== undefined, box.value(), box.held, box.log]).toEqual([true, "tax", true, []]);
    });
    test("a dialog opened from the box: the list doesn't take the keyboard when it closes, and the box is still there", () => {
      cx.focus = true;
      draws();
      open("tax");
      draws();
      for (const [over, held] of [[{ at: 1, open: true }, false], [{ at: 2, open: false, went: false }, false]]) {
        saved["emergence.over"] = over;
        box.held = held;
        draws(2);
      }
      expect([took, filterBox() !== undefined, box.value()]).toEqual([0, true, "tax"]);
    });
  });

  describe("Show the current space", () => {
    const current = (id) => { list = list.map((s) => ({ ...s, active: s.id === id })); };
    test("unfolds Spaces and its repo, puts the cursor on it, and scrolls to it once it's drawn", () => {
      current("checkout");
      saved["sidebar.folds"] = FOLDED;
      Object.assign(view, { foldedSpaces: new Set(["shop", "api"]), folded: new Set(["box"]), cur: "s:notes" });
      click("current");
      expect([saved["sidebar.folds"], stored, scrolled]).toEqual([{}, { "spaces.folded": ["api"] }, []]);
      draws(3);
      expect([view.cur, scrolled, [...view.folded], cx.focus, took]).toEqual(["s:checkout", ["s:checkout"], ["box"], false, 0]);
    });
    test("unfolds its machine; a folded repo that is itself the current space stays folded, and nothing is saved", () => {
      current("api");
      view.folded = new Set(["box", "other"]);
      click("current");
      draws();
      expect([stored, view.cur, scrolled, listed().includes("space-api")]).toEqual([{ "machines.folded": ["other"] }, "s:api", ["s:api"], true]);
      stored = {};
      current("shop");
      view.foldedSpaces = new Set(["shop"]);
      click("current");
      draws();
      expect([stored, [...view.foldedSpaces], view.cur]).toEqual([{}, ["shop"], "s:shop"]);
      list = list.filter((s) => s.id !== "api");
      Object.assign(view, { machines: [], folded: new Set([null]) }); // saved, but with one machine there's no heading, and it hides nothing
      click("current");
      expect([stored, [...view.folded]]).toEqual([{}, [null]]);
    });
    test("closes a filter that hides it first", () => {
      open("notes");
      draws();
      click("current");
      draws();
      expect([filterBox(), box.value(), view.cur, scrolled]).toEqual([undefined, "", "s:shop", ["s:shop"]]);
    });
    test("not in the list: it only clears the filter and unfolds Spaces, and nothing is left to scroll", () => {
      const machines = view.machines, rest = list;
      for (const [why, leave] of [["none is current", () => current("nothing")], ["not listed yet", () => { current("new"); list = [...list, { ...rest[0], id: "new", active: true }]; }],
        ["rebuilt", () => { current("api"); view.machines = [REBUILT]; }], ["reconnecting", () => { current("api"); view.reconnecting = { box: { machine: REBUILT } }; }]]) {
        Object.assign(view, { machines, reconnecting: {}, folded: new Set(["box"]), foldedSpaces: new Set(["shop"]) });
        list = rest;
        saved["sidebar.folds"] = {};
        open("notes");
        draws();
        const button = val(byId(view.render(cx), "spaces-current"), "on_click");
        saved["sidebar.folds"] = FOLDED;
        leave();
        button({}, cx);
        expect([why, saved["sidebar.folds"], view.filtering, box.value(), stored, view.cur]).toEqual([why, {}, false, "", {}, "s:notes"]);
        draws();
        expect([why, scrolled, [...view.folded]]).toEqual([why, [], ["box"]]);
      }
    });
  });

  test("Expand all empties the saved folds; machines, Other worktrees and the filter stay as they are", () => {
    Object.assign(view, { foldedSpaces: new Set(["shop", "gone"]), folded: new Set(["box"]), othersOpen: new Set() });
    open("tax");
    click("expand");
    expect([stored, [...view.foldedSpaces], [...view.folded], [...view.othersOpen], box.value()]).toEqual([{ "spaces.folded": [] }, [], ["box"], [], "tax"]);
  });
  test("Collapse all adds every repo with worktrees, whatever the filter or a folded machine hides; machines and Other worktrees stay", () => {
    const API = key("/r/api/.git", "box");
    view.trees = { ...view.trees, [API]: { list: [{ path: "/r/api", branch: "main" }, { path: "/w/v2", branch: "v2" }], track: {} } };
    for (const text of ["", "notes"]) {
      Object.assign(view, { foldedSpaces: new Set(["gone"]), folded: new Set(["box"]) });
      open(text);
      draws();
      click("collapse");
      expect([stored, [...view.folded], [...view.othersOpen]]).toEqual([{ "spaces.folded": ["gone", "shop", "api"] }, ["box"], ["shop"]]);
      expect(listed()).toEqual(["machine-local", "space-shop", "space-hotfix", "space-notes", "space-fresh", "machine-box"]);
    }
  });

  describe("what Filter and Show leave for the next unfolded draw", () => {
    const START = Date.now(), DONE = { filter: [1, []], current: [0, ["s:shop"]] }, NOT = [0, []];
    // Pressed with Spaces folded; between happens before shared() catches up, and it's drawn unfolded.
    const after = (name, between = () => {}) => {
      setSystemTime(START);
      Object.assign(box, { log: [] });
      scrolled = [];
      saved["sidebar.folds"] = FOLDED;
      hover(true);
      const catchUp = lag();
      click(name);
      writes = [];
      draws(4);
      const early = [focuses(), [...scrolled], [...writes]];
      between();
      catchUp();
      draws(3);
      const done = [focuses(), scrolled];
      close();
      expect([name, early]).toEqual([name, [0, [], []]]);
      return done;
    };
    test.each(Object.keys(DONE))("%s: done once, then, with nothing written by the draws until then", (name) => {
      expect(after(name)).toEqual(DONE[name]);
    });
    test.each(Object.keys(DONE))("%s: given up after 1 s", (name) => {
      expect(after(name, () => setSystemTime(START + 999))).toEqual(DONE[name]);
      expect(after(name, () => setSystemTime(START + 1001))).toEqual(NOT);
    });
    test.each(Object.keys(DONE))("%s: cancelled by a click on the name, +, Expand all or Collapse all; and Filter and Show replace each other's", (name) => {
      for (const between of [clickName, () => val(byId(view.render(cx), "space-new"), "on_click")({}, cx), () => click("expand"), () => click("collapse")]) expect(after(name, between)).toEqual(NOT);
      const other = name === "filter" ? "current" : "filter";
      expect(after(name, () => click(other))).toEqual(DONE[other]);
    });
    test("folding cancels it, however soon Spaces is unfolded again", () => {
      hover(true);
      const root = view.render(cx), pressed = (id) => val(byId(root, id), "on_click")({}, cx);
      for (const id of ["spaces-current", "spaces-fold", "spaces-fold"]) pressed(id); // with no draw between them
      draws(2);
      expect([saved["sidebar.folds"], scrolled]).toEqual([{}, []]);
    });
    test("Spaces ends up folded with the box open (folded just before Filter, shared() behind; or not by its name): it's closed, with blur()", () => {
      hover(true);
      const root = view.render(cx), catchUp = lag();
      for (const id of ["spaces-fold", "spaces-filter"]) val(byId(root, id), "on_click")({}, cx);
      draws(2);
      expect([box.held, view.filtering]).toEqual([true, true]);
      catchUp();
      draws();
      expect([saved["sidebar.folds"], box.held, view.filtering, box.log.at(-2)]).toEqual([FOLDED, false, false, ["blur"]]);
      cx.notified = 0;
      writes = [];
      draws(3);
      expect([cx.notified, afters, writes]).toEqual([0, [], []]);
      saved["sidebar.folds"] = {};
      open("tax");
      saved["sidebar.folds"] = FOLDED;
      draws();
      expect([box.held, view.filtering, box.value()]).toEqual([false, false, ""]);
      saved["sidebar.folds"] = {};
      open("tax");
      inBox("escape"); // the same, after Esc is pressed: it closes the box, and the buttons go
      saved["sidebar.folds"] = FOLDED;
      cx.notified = 0;
      fire();
      expect([view.filtering, box.held, took, cx.notified]).toEqual([false, false, 0, 1]);
    });
    test.each(["spaces-expand", "space-new"])("Filter, then %s, before shared() catches up: the box stays, without the keyboard, and its timer later does nothing", async (other) => {
      setSystemTime(START);
      saved["sidebar.folds"] = FOLDED;
      hover(true);
      const on = onRoot(), catchUp = lag();
      for (const id of ["spaces-filter", other]) on(id)({}, cx);
      box.type("notes");
      draws(4);
      expect([view.filtering, afters.map((t) => t.ms)]).toEqual([true, [1001]]);
      catchUp();
      draws(3);
      expect([saved["sidebar.folds"], filterBox() !== undefined, box.value(), focuses(), box.log]).toEqual([{}, true, "notes", 0, []]);
      setSystemTime(START + 1001);
      fire(1001);
      draws(2);
      expect([filterBox() !== undefined, box.value(), afters]).toEqual([true, "notes", []]);
    });
    test.each([["and nothing else", null], ["then Expand all", "spaces-expand"]])("Filter's unfold is lost (%s): its one timer closes the box after 1 s, with no draw since", (_what, other) => {
      setSystemTime(START);
      saved["sidebar.folds"] = FOLDED;
      hover(true);
      const on = onRoot();
      for (const id of ["spaces-filter", other].filter(Boolean)) on(id)({}, cx);
      saved["sidebar.folds"] = { spaces: true, inbox: true }; // another section's late write
      hover(false);
      Object.assign(cx, { notified: 0 });
      writes = [];
      for (let n = 0; n < 5; n++) { draws(); expect(afters.map((t) => t.ms)).toEqual([1001]); }
      expect([view.filtering, cx.notified, writes]).toEqual([true, 0, []]);
      setSystemTime(START + 1001);
      fire(1001);
      expect([view.filtering, box.log, cx.notified, afters]).toEqual([false, [["blur"], ["set_value", ""]], 1, []]);
      draws(5);
      expect([ids(heading()), cx.notified, writes, afters]).toEqual([["spaces-fold", undefined, "space-new"], 1, [], []]);
    });
    test("closed and opened again while its timer waits: still one timer, which closes the second box after its own 1 s", () => {
      const booked = [], { after: book } = cx.timer;
      cx.timer.after = (ms, fn) => { booked.push(ms); return book(ms, fn); };
      setSystemTime(START);
      saved["sidebar.folds"] = FOLDED;
      hover(true);
      const catchUp = lag(); // every unfold is lost
      catchUp();
      stand.herdr.setShared = (k) => writes.push(k);
      const one = () => { draws(3); expect(afters.length).toBe(1); };
      click("filter"); one();
      setSystemTime(START + 500); click("filter"); expect(view.filtering).toBe(false); click("filter"); one();
      Object.assign(cx, { notified: 0 });
      writes = [];
      setSystemTime(START + 1001); fire(1001); expect(afters.map((t) => t.ms)).toEqual([500]); // with no draw since
      expect([view.filtering, cx.notified]).toEqual([true, 0]);
      setSystemTime(START + 1501); fire(1001);
      expect([view.filtering, cx.notified, afters, booked.length]).toEqual([false, 1, [], 2]);
      draws(5);
      expect([cx.notified, writes, booked.length]).toEqual([1, [], 2]);
    });
    test("no timer is booked with the box closed, or open and unfolded, however often it's drawn", () => {
      for (const folds of [{}, FOLDED]) { saved["sidebar.folds"] = folds; for (let n = 0; n < 4; n++) { view.render(cx); expect(afters).toEqual([]); } }
      saved["sidebar.folds"] = {};
      open("tax");
      draws();
      cx.notified = 0;
      for (let n = 0; n < 4; n++) { view.render(cx); expect([afters, cx.notified]).toEqual([[], 0]); }
      click("current");
      saved["sidebar.folds"] = FOLDED; // Show waits, but with no box there's nothing to close
      view.render(cx);
      expect(afters).toEqual([]);
    });
    test("a late fold just after a box that waited has got the keyboard closes it at once: the old timer isn't in the way", () => {
      setSystemTime(START);
      saved["sidebar.folds"] = FOLDED;
      hover(true);
      const catchUp = lag();
      click("filter");
      draws(2);
      expect(afters.map((t) => t.ms)).toEqual([1001]);
      catchUp();
      draws();
      expect([keys(), afters]).toEqual(["box", []]);
      saved["sidebar.folds"] = FOLDED;
      for (let n = 0; n < 3; n++) { view.render(cx); expect(afters.map((t) => t.ms)).toEqual([0]); }
      fire();
      expect([keys(), view.filtering, afters]).toEqual(["terminal", false, []]);
    });
    test("the box gets the keyboard just after the draw that shows it, unless it's closed, folded or hidden by then", () => {
      for (const [what, stop] of [["nothing", () => {}], ["closed", close], ["folded", clickName], ["hidden", () => { hidden = true; }]]) {
        saved["sidebar.folds"] = {};
        click("filter");
        expect([what, afters]).toEqual([what, []]);
        view.render(cx);
        expect([what, afters.map((t) => t.ms), box.held]).toEqual([what, [0], false]);
        stop();
        fire();
        expect([what, box.held]).toEqual([what, what === "nothing"]);
        hidden = false;
        close();
      }
    });
  });
});
