// The keyboard and Spaces' filter box, by the section's real init(), timers, commands, holder, render() and keys.
import { describe, test, expect, afterEach, setSystemTime } from "bun:test";
import { stand, pressInBox } from "./stand-ins.js";
import { REPO, SECTIONS, KEYS, live, calls, val, all, byId } from "./sidebar-setup.js";

// Keys pressed in Spaces' filter box go from it out to the section's own on_key_down, where ← and → ask to delete or
// archive. Two things stop them: the box's handler (arrows, Enter and Esc, but never a letter, which would then not be
// typed), and the check at the start of key(). Each is tried alone: skip leaves the box's out, and a handle that
// always says it has the keyboard passes the check.
describe.each([["never fire", false], ["fire", true]])("keys pressed in Spaces' filter box (its focus and blur events %s)", (_fire, events) => {
  const git = (branch, linked) => ({ name: "shop", branch, ahead: 0, behind: 0, repo: REPO, top: linked ? `/r/shop-${branch}` : "/r/shop", linked });
  const { acts } = KEYS["spaces-plus"], MOVES = ["left", "right", "up", "down", "enter", "escape"];
  const held = ["cmd", "ctrl", "alt", "shift", "cmd-shift", "fn"].flatMap((m) => MOVES.map((k) => `${m}-${k}`));
  const others = ["ctrl-j", "ctrl-l", "ctrl-k", "ctrl-h", "delete", "backspace", "cmd-backspace", "home", "end", "pageup", "pagedown", "tab", "space", "x", "X", "5"];
  const every = [...new Set([...acts, "h", "j", "k", "l", ...MOVES, ...held, ...others])];

  // Filtered by text, with the cursor on row n of: the repo, its worktree in a space (x), Other worktrees, one in none
  // (xy), Clean up, as the text leaves them. press(k) says what the press ran or opened, and what it changed.
  // came: Herdr's focus command gave the list the keyboard first.
  async function typing({ text = "", n = 0, folds = [], skip = [], fooled = false, came = false } = {}) {
    const has = { ...SECTIONS["spaces-plus"].has, othersOpen: new Set(["s1"]), foldedSpaces: new Set(folds), seen: new Set(["s1", "s2"]),
      git: { [JSON.stringify([null, "/r/shop"])]: git("main", false), [JSON.stringify([null, "/r/shop-x"])]: git("x", true) },
      trees: { [REPO]: { list: [{ path: "/r/shop", branch: "main" }, { path: "/r/shop-x", branch: "x" }, { path: "/r/shop-xy", branch: "xy" }], track: {} } } };
    const s = await live("spaces-plus", { has, events }), [shop] = stand.herdr.spaces();
    if (came) { await s.give("focus"); s.took = []; }
    s.view.refreshGit = () => {}; // archiving asks Git again: these spaces stay as they are
    Object.assign(stand.herdr, { spaces: () => [shop, { id: "s2", name: "x", folder: "/r/shop-x", tabs: [] }], notify: (a) => s.ran.push(["notify", a.title]),
      watchFolder: () => new Promise(() => {}), // it answers when something changes, and nothing does
      openOverlay: (o) => s.ran.push(["overlay", o.mod, o.props.title]), exec: async (cmd, args) => { s.ran.push([cmd, args]); return { code: 0, stdout: "", stderr: "" }; } });
    val(byId(s.draw(), "spaces-heading"), "on_hover")(true, s.cx);
    val(byId(s.draw(), "spaces-filter"), "on_click")({}, s.cx);
    s.draw();
    s.fire();
    s.box.type(text);
    s.draw();
    const rows = s.view.rows.map((r) => r.key), { view } = s;
    view.cur = rows[n];
    s.draw();
    expect([s.box.held, s.cx.focus, view.cur]).toEqual([true, false, rows[n]]);
    if (fooled) view.fh.is_focused = () => true;
    const state = () => JSON.stringify([view.cur, [...view.foldedSpaces], [...view.othersOpen], [...view.folded], view.filtering, s.folds(), s.took.length, s.box.held]);
    const press = async (k) => {
      const root = s.draw(), was = state();
      s.ran.length = 0;
      const stopped = pressInBox(root, k, s.cx, s.box, { skip });
      for (let i = 0; i < 20; i++) await null; // a dialog opens once git has answered, which it does at once here
      return { stopped, ran: s.ran.filter(([c]) => c !== "layout.resize"), same: state() === was };
    };
    return { s, rows, press };
  }
  // Every row of each list: blank text, a folded repo, and two that filter.
  async function places() {
    const out = [];
    for (const at of [{ text: "" }, { text: "", folds: ["s1"] }, { text: "x" }, { text: "xy" }]) out.push(...(await typing(at)).rows.map((_, n) => ({ ...at, n })));
    return out;
  }

  test("there's a row of each kind to act on, and from the list ← and → would ask to delete or archive", async () => {
    expect((await typing()).rows).toEqual(["s:s1", "s:s2", "o:s1", 'p:[null,"/r/shop-xy"]', "c:s1"]);
    expect((await typing({ text: "xy" })).rows).toEqual(["s:s1", 'p:[null,"/r/shop-xy"]']);
    for (const [text, n] of [["", 1], ["", 3], ["x", 1], ["xy", 1]]) for (const [k, title] of [["left", "Delete worktree?"], ["right", "Archive worktree?"]]) {
      const { press } = await typing({ text, n, skip: ["spaces-box"], fooled: true }); // both protections gone
      expect([text, n, k, (await press(k)).ran.at(-1)]).toEqual([text, n, k, ["overlay", "confirm-safe", title]]);
    }
  });

  test.each([["both protections", {}], ["only the check in key()", { skip: ["spaces-box"] }]])("%s: no key runs, opens, folds or moves anything", async (_what, how) => {
    for (const at of await places()) {
      const { s, press } = await typing({ ...at, ...how });
      for (const k of every) {
        const { ran, same, stopped } = await press(k);
        expect([at, k, ran, same]).toEqual([at, k, [], true]);
        expect([k, stopped]).toEqual([k, !how.skip && MOVES.includes(k.split("-").at(-1))]);
        expect([k, s.box.value()]).toEqual([k, k.length === 1 ? at.text + k : at.text]); // a character is still typed
        s.box.type(at.text);
      }
      expect([s.took, s.cx.focus]).toEqual([[], false]);
    }
  });

  test("only the box's handler: no ← or → asks to delete or archive, and only letters can act on the list", async () => {
    const did = new Set();
    for (const at of await places()) for (const k of every) {
      const { ran, same } = await (await typing({ ...at, fooled: true })).press(k);
      if (ran.length || !same) did.add(k);
      expect([at, k, ran.filter(([what]) => what !== "inbox.focus" && what !== "pane.focus")]).toEqual([at, k, []]);
    }
    expect([...did].sort()).toEqual(["ctrl-j", "ctrl-l", "h", "j", "k", "l"]); // known: these move or fold, never delete or archive
  });

  // Enter sends submit, before or after it arrives as a key (if it does). during: the timer that gives the list the
  // keyboard fires after each step of the press, not once it's over.
  test.each([["after the press", false], ["before the press reaches the section", true]])("one press never both gives the list the keyboard and acts on a row: the timer %s", async (_when, during) => {
    for (const [text, n] of [["x", 0], ["xy", 1], ["", 1]]) for (const [k, submit] of [["down"], ["escape"], ["enter", "first"], ["enter", "last"], ["enter", "only"]]) {
      const { s } = await typing({ text, n }), root = s.draw();
      let stopped = false;
      const event = { key: k, keystroke: k }, cx = Object.assign(Object.create(s.cx), { stop_propagation: () => { stopped = true; } });
      const steps = [["first", "only"].includes(submit) && (() => s.box.submit()), submit !== "only" && (() => val(byId(root, "spaces-box"), "on_key_down")(event, cx)),
        submit !== "only" && (() => { if (!stopped) val(root, "on_key_down")(event, cx); }), submit === "last" && (() => s.box.submit())];
      s.ran.length = 0;
      for (const step of steps.filter(Boolean)) { step(); if (during) s.fire(); }
      s.fire();
      for (let i = 0; i < 20; i++) await null;
      expect([text, k, submit, s.took.length > 0, s.cx.focus, s.ran.filter(([c]) => c !== "layout.resize")]).toEqual([text, k, submit, true, true, []]);
    }
  });
  test("with only the check in key(), Enter's submit and its key do no more than give the list the keyboard", async () => {
    for (const first of [true, false]) {
      const { s } = await typing({ text: "xy", n: 1, skip: ["spaces-box"] });
      s.ran.length = 0;
      if (first) s.box.submit();
      pressInBox(s.draw(), "enter", s.cx, s.box, { skip: ["spaces-box"] });
      if (!first) s.box.submit();
      expect([s.cx.focus, s.ran]).toEqual([false, []]);
      s.fire();
      expect([s.cx.focus, s.took.length, s.ran, s.view.cur]).toEqual([true, 1, [], 'p:[null,"/r/shop-xy"]']);
    }
  });

  // Every way Spaces takes the keyboard back, through its real command loop, holder and timers.
  const worktree = { key: "k", on: null, path: "/r/gone", label: "gone", space: "s9" };
  const ASKS = {
    "focus (pane.go, ctrl-k in the Inbox, or sent again after a popup)": (s) => s.give("focus"),
    "⌘B (a fresh opened)": (s) => { s.state["emergence.opened"] = { id: "spaces-plus", at: Date.now() }; s.draw(); s.fire(); },
    "a dialog from the list closing": (s) => {
      s.cx.focus = true; s.draw(); s.cx.focus = false; // what the last draw saw
      for (const over of [{ at: 1, open: true }, { at: 2, open: false, went: false }]) { s.state["emergence.over"] = over; s.draw(); }
      s.fire();
    },
    "300 ms after archiving": async (s) => { s.view.asked = { kind: "archive", target: worktree, keys: true }; s.afters = []; await s.give("archive"); s.cx.notified = 0; s.fire(); expect(s.cx.notified).toBe(1); },
    "300 ms after a bulk delete": async (s) => { s.view.sweepKeys = true; s.state["spaces.sweep"] = { at: Date.now(), remove: [worktree], skip: [] }; s.afters = [];
      await s.give("sweep"); s.cx.notified = 0; s.fire(); expect(s.cx.notified).toBe(1); },
  };
  const XY = 'p:[null,"/r/shop-xy"]', has = (s) => (s.cx.focus ? "list" : s.box.held ? "box" : "terminal");
  const lose = (s) => { s.box.held = s.cx.focus = false; }; // to a popup, a click, another section
  const inList = async (s, k, is_held = false) => {
    s.ran.length = 0;
    val(s.draw(), "on_key_down")({ key: k, keystroke: k, is_held }, s.cx);
    for (let i = 0; i < 20; i++) await null;
    return s.ran.filter(([c]) => c === "overlay").map(([, , title]) => title);
  };
  const toList = (s) => { pressInBox(s.draw(), "down", s.cx, s.box); s.fire(); expect(has(s)).toBe("list"); };

  test.each(Object.keys(ASKS))("the box had the keyboard last, then %s: the box gets it, and no new or held key acts on a row", async (ask) => {
    for (const came of [true, false]) for (const k of acts) {
      const { s, press } = await typing({ text: "xy", n: 1, came });
      if (came) val(byId(s.draw(), `wt-${XY}`), "on_mouse_down"); // the row a menu would open over
      lose(s);
      await ASKS[ask](s);
      expect([ask, k, has(s), s.took]).toEqual([ask, k, "box", []]);
      for (const is_held of [false, true]) {
        const { ran, same } = await press(k); // in the box, where the keyboard is
        expect([k, ran, same || ["down", "enter"].includes(k)]).toEqual([k, [], true]);
        expect([k, is_held, await inList(s, k, is_held)]).toEqual([k, is_held, []]); // and if it reached the section
      }
    }
  });

  test.each(Object.keys(ASKS))("the list had it last, with a filter on, then %s: the list gets it, as before", async (ask) => {
    const { s } = await typing({ text: "xy", n: 1 });
    toList(s);
    s.took = [];
    lose(s);
    await ASKS[ask](s);
    expect([ask, has(s), s.took.length, s.view.filtering]).toEqual([ask, "list", 1, true]);
    expect(await inList(s, "left", true)).toEqual([]); // a key still down from before: nothing
    expect(await inList(s, "left")).toEqual(["Delete worktree?"]); // a new press works
  });

  const onBox = (s, name, button) => calls(byId(s.draw(), "spaces-box"), name).find(([, b]) => b === button)?.at(-1);
  const SIGNS = {
    ...Object.fromEntries(["left", "right", "middle"].map((button) => [`a ${button} press in it`, (s) => onBox(s, "on_mouse_down", button)({}, s.press)])),
    "typing in it": (s) => s.box.type("xyz"),
    "Enter in it, with no matches, sent only as submit": (s) => { s.box.set_value("zzz"); s.box.submit(); s.fire(); s.box.set_value("xy"); },
    ...Object.fromEntries(["left", "shift-right", "a", "delete", "home", "tab"].map((k) => [`${k} in it`, (s) => val(byId(s.draw(), "spaces-box"), "on_key_down")({ key: k.split("-").at(-1), keystroke: k }, s.press)])),
  };
  test.each(Object.keys(SIGNS))("after the list had it, %s means the box has it again, whether or not its focus event fires", async (sign) => {
    const { s } = await typing({ text: "xy", n: 1 });
    toList(s);
    let stopped = 0;
    s.press = Object.assign(Object.create(s.cx), { stop_propagation: () => { stopped++; } });
    s.took = [];
    s.cx.focus = false; // a click, or Tab, with no event we can count on
    SIGNS[sign](s);
    expect([sign, s.view.inBox, sign.includes("press") ? stopped : 1]).toEqual([sign, true, 1]);
    await s.give("focus");
    expect([sign, has(s), s.took]).toEqual([sign, "box", []]);
  });
  test("its focus event alone means it too, if it fires; its blur event never means it has gone", async () => {
    const { s } = await typing({ text: "xy", n: 1 });
    toList(s);
    s.took = [];
    s.cx.focus = false;
    s.box.held = true;
    expect(s.view.inBox).toBe(events);
    if (!events) s.box.type("xy");
    s.box.held = false;
    expect(s.view.inBox).toBe(true);
    await s.give("focus");
    expect([has(s), s.took]).toEqual(["box", []]);
  });

  test("closed any way but Esc, the next focus goes to the list, as before; so it does after Esc", async () => {
    const tool = (id) => (s) => { val(byId(s.draw(), "spaces-heading"), "on_hover")(true, s.cx); val(byId(s.draw(), id), "on_click")({}, s.cx); };
    const WAYS = { filter: tool("spaces-filter"), show: tool("spaces-current"), collapse: tool("spaces-collapse"), name: (s) => s.click(),
      late: (s) => { s.state["sidebar.folds"] = { spaces: true }; s.draw(); s.fire(); }, Esc: (s) => { pressInBox(s.draw(), "escape", s.cx, s.box); s.fire(); } };
    for (const [way, close] of Object.entries(WAYS)) {
      const { s } = await typing({ text: "xy", n: 1 });
      close(s);
      expect([way, s.view.filtering, s.view.inBox]).toEqual([way, false, false]);
      lose(s);
      s.took = [];
      await s.give("focus");
      expect([way, has(s), s.took, s.state["sidebar.folds"] ?? {}]).toEqual([way, "list", [["name", "late"].includes(way) ? {} : s.state["sidebar.folds"]], {}]);
      val(byId(s.draw(), "spaces-filter") ?? (tool("spaces-filter")(s), null), "on_click")?.({}, s.cx); // opened again: it starts as the list's
      expect([way, s.view.filtering, s.view.inBox]).toEqual([way, true, false]);
    }
  });

  test("a late fold, then focus before it's drawn: the box closes with blur(), then the list gets the keyboard; a held key does nothing, a new one works", async () => {
    const { s } = await typing({ text: "xy", n: 1 });
    pressInBox(s.draw(), "left", s.cx, s.box, { held: true });
    s.state["sidebar.folds"] = { spaces: true };
    s.box.log = [];
    await s.give("focus");
    expect([s.box.log, s.view.filtering, s.took, has(s)]).toEqual([[["blur"], ["set_value", ""]], false, [{}], "list"]);
    s.draw();
    s.view.cur = "s:s2";
    expect(await inList(s, "left", true)).toEqual([]);
    expect(await inList(s, "left")).toEqual(["Delete worktree?"]);
  });

  test("a key held in the box, or while Esc, Enter or ↓ leaves it: its repeats do nothing in the list, and a new press works", async () => {
    for (const k of ["escape", "enter", "down"]) for (const [held, title] of [["left", "Delete worktree?"], ["right", "Archive worktree?"]]) {
      const { s } = await typing({ text: "xy", n: 1 });
      pressInBox(s.draw(), held, s.cx, s.box, { held: true });
      if (k === "enter") s.box.submit(); else pressInBox(s.draw(), k, s.cx, s.box);
      const focus = s.view.fh.focus; // the flag is set before the list has the keyboard
      s.view.fh.focus = () => { expect(s.view.leftBox).toBe(true); focus(); };
      s.fire();
      s.draw();
      s.view.cur = k === "escape" ? "s:s2" : XY;
      expect([k, await inList(s, held, true), await inList(s, held, true)]).toEqual([k, [], []]);
      expect([k, await inList(s, held)]).toEqual([k, [title]]);
    }
  });
  test("with no box, every way to the list is as before: a held key acts, from its first repeat", async () => {
    for (const ask of Object.keys(ASKS)) {
      const { s } = await typing({});
      val(byId(s.draw(), "spaces-filter"), "on_click")({}, s.cx);
      lose(s);
      s.took = [];
      await ASKS[ask](s);
      s.draw();
      s.view.cur = "s:s2";
      expect([ask, has(s), s.took.length, await inList(s, "left", true)]).toEqual([ask, "list", 1, ["Delete worktree?"]]);
    }
  });

  test("with the sidebar hidden, neither the box nor the list gets a keyboard that was in the box", async () => {
    const { s } = await typing({ text: "xy", n: 1 }), shown = stand.herdr.layout;
    lose(s);
    s.box.log = [];
    stand.herdr.layout = () => ({ id: "root", children: [{ id: "sidebar", hidden: true, children: [] }] });
    await s.give("focus");
    expect([has(s), s.took, s.box.log]).toEqual(["terminal", [], []]);
    stand.herdr.layout = shown;
    await s.give("focus");
    expect([has(s), s.took]).toEqual(["box", []]);
  });

  test("a box waiting for its unfolded draw: focus leaves it to that draw; if Expand all cancelled it, the list gets the keyboard, and the box stays", async () => {
    for (const other of [null, "spaces-expand"]) {
      const { s } = await typing({});
      s.click(); // folded, so the box closes
      lose(s);
      Object.assign(s, { took: [], afters: [] });
      let stale = { ...s.state };
      stand.herdr.shared = (k) => stale[k];
      val(byId(s.draw(), "spaces-heading"), "on_hover")(true, s.cx);
      const root = s.draw();
      for (const id of ["spaces-filter", other].filter(Boolean)) val(byId(root, id), "on_click")({}, s.cx);
      await s.give("focus");
      expect([other, has(s)]).toEqual([other, other ? "list" : "terminal"]);
      stale = s.state;
      s.draw();
      if (!other) { await s.give("focus"); expect([has(s), s.took]).toEqual(["terminal", []]); } // drawn, just before its timer, which gives it to the box: never the list
      s.fire();
      expect([other, has(s), s.took.length, s.view.filtering]).toEqual([other, other ? "list" : "box", other ? 1 : 0, true]);
    }
  });

  // From the click on Filter until the box has the keyboard, the list still has it but must do nothing with it. Filter
  // is clicked for real, with the cursor on a worktree, and nothing is drawn until a test draws it.
  describe("while the box waits for the keyboard", () => {
    const START = Date.now(), WORKTREE = "s:s2", LEAVE = ["escape", "ctrl-l", "ctrl-j"];
    afterEach(() => { setSystemTime(); });

    // from: who has the keyboard. folded: Spaces is folded, and shared() stays behind until s.catchUp(). s.on(id, event,
    // button): a handler drawn before the click. s.key(k, held): a key as it reaches the section, with no draw; it says
    // what ran and whether anything changed.
    async function clicked({ from = "list", folded = false, held = null } = {}) {
      const { s } = await typing({});
      setSystemTime(START);
      val(byId(s.draw(), "spaces-filter"), "on_click")({}, s.cx); // closed again
      if (folded) s.state["sidebar.folds"] = { spaces: true };
      s.box.held = false;
      s.cx.focus = from === "list";
      s.draw();
      s.view.cur = WORKTREE;
      const root = s.draw(), state = () => JSON.stringify([s.view.cur, [...s.view.foldedSpaces], [...s.view.othersOpen], s.state["sidebar.folds"], s.view.filtering, s.took.length]);
      const cx = Object.assign(Object.create(s.cx), { stop_propagation() {} });
      s.on = (id, event = "on_click", button) => {
        const handler = button ? calls(byId(root, id), event).find(([, b]) => b === button)[2] : val(byId(root, id), event);
        return () => handler({}, cx);
      };
      s.key = async (k, is_held = false) => {
        const was = state();
        s.ran.length = 0;
        val(root, "on_key_down")({ key: k.split("-").at(-1), keystroke: k, is_held }, s.cx);
        for (let i = 0; i < 20; i++) await null;
        return [s.ran.filter(([c]) => c !== "layout.resize" && c !== "git").map(([c, a, b]) => (c === "overlay" ? b ?? a : c)), state() !== was];
      };
      if (held) { s.key(held); s.view.cur = WORKTREE; } // pressed before the click, and not let go of
      Object.assign(s, { took: [], afters: [], writes: [], catchUp() {} });
      s.ran.length = 0;
      s.box.log = [];
      if (folded) {
        let stale = { ...s.state };
        stand.herdr.shared = (k) => stale[k];
        s.catchUp = () => { stand.herdr.shared = (k) => s.state[k]; };
      }
      if (from === "press") s.cx.focus = true; // only the press itself gave it to the list
      s.on("spaces-filter")();
      return s;
    }
    const focused = (s) => s.box.log.filter(([what]) => what === "focus").length;
    const NOTHING = [[], false], ASKS_DELETE = [["Delete worktree?"], false];
    // Two moments in the wait: straight after the click, and after the draw that shows the box, just before its timer.
    const MOMENTS = { "before the draw": () => {}, "between its draws and its timer": (s) => { for (let n = 0; n < 3; n++) { s.draw(); expect(s.afters.map((t) => t.ms)).toEqual([0]); } } };
    // The wait is over without the box, and stays over.
    const over = (s) => {
      for (let n = 0; n < 2; n++) { s.catchUp(); s.draw(); s.fire(); }
      expect([focused(s), s.box.held, s.view.inBox]).toEqual([0, false, false]);
    };
    // The list works as it does today: a key held since the wait does nothing, however often; a new press acts, and so do its repeats.
    const works = async (s, k = "left") => {
      s.cx.focus = true;
      s.view.cur = WORKTREE;
      expect([await s.key(k, true), await s.key(k, true)]).toEqual([NOTHING, NOTHING]);
      expect([await s.key(k), await s.key(k, true)]).toEqual([ASKS_DELETE, ASKS_DELETE]);
    };

    test.each(Object.keys(MOMENTS))("no key does anything, new or held, %s; then the box gets the keyboard, once", async (moment) => {
      for (const folded of [false, true]) for (const k of [...acts, ...LEAVE, "ctrl-h", "x"]) {
        const s = await clicked({ folded });
        if (!folded) MOMENTS[moment](s);
        else for (let n = 0; n < 3; n++) s.draw(); // shared() behind: still drawn folded
        expect([folded, k, has(s), await s.key(k), await s.key(k, true), await s.key(k)]).toEqual([folded, k, "list", NOTHING, NOTHING, NOTHING]);
        s.catchUp();
        s.draw();
        expect([folded, k, await s.key(k)]).toEqual([folded, k, NOTHING]);
        s.fire();
        expect([folded, k, has(s), focused(s), s.took, s.view.next]).toEqual([folded, k, "box", 1, [], null]);
        s.draw(); s.fire();
        expect(focused(s)).toBe(1);
      }
    });
    test("with nothing waiting, or only a scroll, every key acts as before", async () => {
      for (const wait of [null, "cursor", "s:s1"]) {
        const s = await clicked();
        s.draw(); s.fire();
        s.on("spaces-filter")(); // closed, having had the keyboard
        s.cx.focus = true;
        if (wait) s.view.wait(wait);
        s.view.cur = WORKTREE;
        expect([wait, await s.key("left", true), await s.key("left"), await s.key("ctrl-j"), await s.key("escape")])
          .toEqual([wait, ASKS_DELETE, ASKS_DELETE, [["inbox.focus"], false], [["pane.focus"], false]]);
        s.on("space-s1", "on_mouse_down", "left")(); s.on("space-s1", "on_mouse_up", "left")(); // a click on a row leaves a scroll alone
        expect([wait, s.view.next?.to ?? null]).toEqual([wait, wait]);
      }
    });

    test.each([["just before 1 s", 999, true], ["at 1 s", 1000, true], ["just after 1 s", 1001, false]])("%s, with no draw and no timer to say so", async (_when, ms, waits) => {
      for (const folded of [false, true]) {
        const s = await clicked({ folded });
        setSystemTime(START + ms);
        if (waits) { expect([await s.key("left"), await s.key("left", true), s.afters]).toEqual([NOTHING, NOTHING, []]); continue; }
        expect(s.afters).toEqual([]);
        s.catchUp();
        s.state["sidebar.folds"] = {};
        await works(s);
        over(s);
      }
      for (const drawnAt of [0, 999, 1000]) { // drawn in time; what counts is when its timer comes
        const s = await clicked();
        setSystemTime(START + drawnAt);
        s.draw();
        setSystemTime(START + ms);
        s.fire();
        expect([drawnAt, ms, has(s), focused(s)]).toEqual([drawnAt, ms, waits ? "box" : "list", waits ? 1 : 0]);
        if (!waits) { over(s); await works(s); }
      }
    });

    const CANCELS = { "Expand all": ["spaces-expand"], "+": ["space-new"], "Show the current space": ["spaces-current"], "Filter again": ["spaces-filter"], "Collapse all": ["spaces-collapse"], "Spaces' name": ["spaces-fold"] };
    test.each(Object.keys(CANCELS))("%s cancels it: the box never takes the keyboard, and the list works as before, but for a key held since", async (what) => {
      for (const at of Object.values(MOMENTS)) for (const heldBefore of [null, "down"]) {
        const s = await clicked({ held: heldBefore });
        at(s);
        if (!heldBefore) expect(await s.key("left")).toEqual(NOTHING);
        s.on(...CANCELS[what])();
        expect([what, s.view.boxWaits()]).toEqual([what, false]);
        s.state["sidebar.folds"] = {};
        s.view.foldedSpaces = new Set();
        if (heldBefore) { s.view.cur = "s:s1"; expect([what, await s.key(heldBefore, true)]).toEqual([what, NOTHING]); } // it sent nothing during the wait
        await works(s);
        s.cx.focus = false;
        over(s);
      }
    });

    // Ways the keyboard leaves Spaces that we control, or can see: each says what it does to the keyboard itself.
    const now = (id, more) => (s) => { s.state[id] = { at: Date.now(), ...more }; };
    const row = (...events) => (s) => events.forEach((e) => s.on(...e)());
    const LEAVES = {
      "spaces-plus.back (ctrl-l, by keys.json)": (s) => s.give("back"),
      "inbox.focus (ctrl-j, by keys.json; only the list can tell)": lose,
      "a click on a terminal, from the list": lose,
      "a dialog of ours opens": now("emergence.over", { open: true }),
      "another section is opened (⌘⇧I)": now("emergence.opened", { id: "inbox" }),
      "a panel is opened": now("emergence.opened", { id: "changes" }),
      "the sidebar was hidden, and is shown again": (s) => { s.state["sidebar.shown"] = Date.now(); },
      "a space's row": row(["space-s1", "on_mouse_down", "left"], ["space-s1", "on_mouse_up", "left"]),
      "a worktree's row": row([`wt-${XY}`]),
      "a machine's +": row(["machine-add-local"]),
      "New space there": row(["machine-new-c-empty"]),
      "a space's menu": row(["space-s1", "on_mouse_down", "right"]),
      "a worktree's menu": row(["space-s2", "on_mouse_down", "right"]),
      "Clean up": row(["clean-c:s1"]),
      "the delete dialog": async (s) => {
        s.view.menuFor = { on: null, path: "/r/gone", label: "gone", branch: null, space: null };
        await s.give("ask-delete");
        for (let i = 0; i < 20; i++) await null; // once git has answered
      },
      "archiving closes a space": (s) => { s.view.asked = { kind: "archive", target: worktree, keys: false }; return s.give("archive"); },
      "a bulk delete closes a space": (s) => { s.state["spaces.sweep"] = { at: Date.now(), remove: [worktree], skip: [] }; return s.give("sweep"); },
    };
    const ONLY_FROM_THE_LIST = Object.keys(LEAVES).filter((k) => LEAVES[k] === lose);
    test.each(Object.keys(LEAVES))("%s: the box never takes the keyboard back", async (what) => {
      for (const at of Object.values(MOMENTS)) for (const drawn of [true, false]) for (const from of ONLY_FROM_THE_LIST.includes(what) ? ["list"] : ["list", "terminal"]) {
        const s = await clicked({ from });
        at(s);
        setSystemTime(START + 20);
        await LEAVES[what](s);
        expect([what, from, s.view.boxWaits()]).toEqual([what, from, false]);
        lose(s);
        if (drawn) over(s);
        await s.give("focus"); // Spaces is asked for again, at once or later: the list had it last
        over(s);
        expect([what, from, drawn, has(s), focused(s)]).toEqual([what, from, drawn, "list", 0]);
        s.state["sidebar.folds"] = {};
        await works(s);
      }
    });
    test("between two draws that see nothing, what has come and gone again still counts", async () => {
      for (const then of [(s) => { s.state["emergence.over"] = { at: Date.now(), open: false, went: false }; }, (s) => { s.state["emergence.opened"] = { id: "spaces-plus", at: Date.now() }; }]) {
        const s = await clicked({ folded: true });
        s.catchUp();
        s.state["sidebar.folds"] = { spaces: true }; // still drawn folded
        setSystemTime(START + 20);
        now("emergence.over", { open: true })(s);
        now("emergence.opened", { id: "inbox" })(s);
        s.draw();
        then(s);
        s.state["sidebar.folds"] = {};
        expect(s.view.boxWaits()).toBe(false);
        s.draw();
        expect(s.afters.filter((t) => t.ms === 0)).toEqual([]);
      }
    });
    test("what was already so when Filter was clicked doesn't count, nor does a dialog closing or ⌘B for Spaces itself", async () => {
      for (const more of [(s) => { s.state["emergence.over"] = { at: START - 1, open: true }; }, (s) => { s.state["emergence.opened"] = { id: "inbox", at: START - 1 }; },
        (s) => { s.state["sidebar.shown"] = START - 1; }, (s) => { s.state["emergence.over"] = { at: START + 5, open: false, went: false }; },
        (s) => { s.state["emergence.opened"] = { id: "spaces-plus", at: START + 5 }; }]) {
        const s = await clicked({ from: "terminal" });
        more(s);
        setSystemTime(START + 10);
        expect(s.view.boxWaits()).toBe(true);
        s.draw();
        s.fire();
        expect([has(s), s.took]).toEqual(["box", []]);
      }
      const s = await clicked({ from: "press" });
      s.cx.focus = false;
      s.draw();
      s.fire();
      expect([has(s), s.took]).toEqual(["box", []]);
    });
    test("closed and opened again before its timer comes: that timer doesn't give the new box the keyboard; the new wait does", async () => {
      const s = await clicked();
      s.draw();
      s.on("spaces-filter")(); s.on("spaces-filter")();
      s.fire();
      expect([has(s), focused(s), s.view.boxWaits(), await s.key("left")]).toEqual(["list", 0, true, NOTHING]);
      s.draw();
      s.fire();
      expect([has(s), focused(s)]).toEqual(["box", 1]);
    });

    test("a focus command in the wait: never the list; the box gets the keyboard when its timer comes", async () => {
      for (const at of Object.values(MOMENTS)) for (const from of ["list", "terminal"]) {
        const s = await clicked({ from });
        at(s);
        await s.give("focus");
        expect([from, has(s), s.took, focused(s), from === "list" ? await s.key("left") : NOTHING]).toEqual([from, from, [], 0, NOTHING]);
        s.draw();
        s.fire();
        expect([from, has(s), s.took]).toEqual([from, "box", []]);
      }
    });
    test("the sidebar hidden part-way: the box isn't given the keyboard, then or once it's shown; the list works as before", async () => {
      for (const at of Object.values(MOMENTS)) for (const from of ["list", "terminal"]) {
        const s = await clicked({ from }), shown = stand.herdr.layout;
        at(s);
        stand.herdr.layout = () => ({ id: "root", children: [{ id: "sidebar", hidden: true, children: [] }] });
        lose(s); // Herdr gives it to the terminal
        const booked = s.afters.length > 0;
        s.fire();
        expect([focused(s), has(s)]).toEqual([0, "terminal"]);
        if (booked) expect([from, s.view.next]).toEqual([from, null]); // its timer came, and the wait is over
        setSystemTime(START + 50);
        stand.herdr.layout = shown;
        s.state["sidebar.shown"] = Date.now(); // ⌘B again, with no section asked for
        over(s);
        await works(s);
      }
    });
    test("folded part-way, not by the name: no key acts in the wait, and the box closes without the keyboard", async () => {
      for (const at of Object.values(MOMENTS)) {
        const s = await clicked();
        at(s);
        s.state["sidebar.folds"] = { spaces: true };
        expect(await s.key("left")).toEqual(NOTHING);
        s.draw();
        setSystemTime(START + 1001);
        s.fire();
        s.draw(); s.fire();
        expect([s.view.filtering, focused(s), s.view.boxWaits(), s.afters]).toEqual([false, 0, false, []]);
        s.state["sidebar.folds"] = {};
        await works(s);
      }
    });
    test("folded part-way, then a focus command before its timer: the box closes, which ends the wait, and the list gets the keyboard and works", async () => {
      const s = await clicked();
      s.draw();
      s.state["sidebar.folds"] = { spaces: true };
      await s.give("focus");
      expect([s.view.filtering, s.view.boxWaits(), s.view.next, has(s), s.took.length]).toEqual([false, false, null, "list", 1]);
      await works(s);
      over(s);
    });
    test("it's one wait: one 0 ms timer however often it's drawn, nothing written, and one redraw, when the box gets the keyboard", async () => {
      const s = await clicked();
      s.draw();
      Object.assign(s, { writes: [] });
      s.cx.notified = 0;
      for (let n = 0; n < 5; n++) { s.draw(); expect([s.afters.map((t) => t.ms), s.writes, s.cx.notified]).toEqual([[0], [], 0]); }
      s.fire();
      expect([has(s), s.afters, s.writes]).toEqual(["box", [], []]);
      expect(s.cx.notified).toBe(1);
    });
  });

  test("its keys reach key() only from the box: with the box closed, nothing else in Spaces can have the keyboard", async () => {
    const { s } = await typing();
    val(byId(s.draw(), "spaces-filter"), "on_click")({}, s.cx);
    const root = s.draw();
    expect(all(root).filter((e) => calls(e, "track_focus").length || calls(e, "on_key_down").length)).toEqual([root]);
    expect(all(root).filter((e) => ["Input", "Textarea", "Editor"].includes(e.calls?.[0][0]) || calls(e, "tab_index").length || calls(e, "tab_stop").length)).toEqual([]);
  });
});
