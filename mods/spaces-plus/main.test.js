// Spaces drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { describe, test, expect, beforeEach } from "bun:test";
import { dirname, join } from "node:path";
import { stand, colors, initCx, textBox, booking, noKeyAsks, count, NO_COUNT } from "../stand-ins.js";
import { calls, val, inside, all, byId } from "../sidebar-setup.js";
import { programsRun } from "../../shared/hostile-repo.js";
import { actionTarget, addWorktrees } from "./lib.js";
const { default: Spaces } = await import("./main.js");

beforeEach(() => {
  stand.bars = [];
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px: 268 } }] }), theme: () => colors, spaces: () => [],
    shared: () => undefined, setShared() {}, settings: () => ({ zoom: 1.2 }), window: () => null };
});

// The rows, drawn by the real render() and grouped(), each colour its own name. shop is a repo with a worktree in a
// space (checkout) and one in none (feat/tax); hotfix is a worktree whose main checkout isn't open; notes isn't a repo;
// fresh isn't known yet; api is a repo on another machine.
const key = (folder, on = null) => JSON.stringify([on, folder]);
const SHOP = key("/r/shop/.git"), TAX = key("/w/tax");
const IDS = ["shop", "checkout", "hotfix", "notes", "fresh", "api"];
let saved, writes, ran, opened, list, view, cx, afters, took, box, next;
beforeEach(() => {
  saved = {};
  writes = [];
  ran = [];
  opened = [];
  list = IDS.map((id) => ({ id, name: id, folder: `/r/${id}`, machine: id === "api" ? "box" : undefined, active: id === "shop", status: "idle", tabs: [] }));
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  Object.assign(stand.herdr, {
    panes: () => [], machines: () => [{ name: "box", layout: "ready" }],
    theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => list, hc: async () => ({}), nextCommand: () => new Promise((r) => { next = r; }),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; writes.push(k); }, run: (...a) => { ran.push(a); }, openOverlay: (o) => { opened.push(o); },
  });
  afters = []; // timers set with cx.timer.after
  took = 0; // how many times the list was given the keyboard
  cx = Object.assign(initCx(), { stopped: 0, stop_propagation: () => { cx.stopped++; },
    focus_handle: () => ({ is_focused: () => cx.focus, focus: () => { took++; cx.focus = true; box.held = false; } }) });
  cx.timer.after = booking(() => afters);
  box = stand.input = textBox(cx);
  view = noKeyAsks(Object.create(Spaces.prototype));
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

const saying = (el, text) => all(el).find((e) => inside(e).includes(text));
const icon = (el) => (el?.calls?.[0][0] === "svg" ? el.calls[0][1] : null);
const row = (id, root = view.render(cx)) => byId(root, id.includes(":") ? id : `space-${id}`);
const WT = `wt-p:${TAX}`, OTHERS = "others-o:shop", CLEAN = "clean-c:shop";
const line = (el) => (el.calls[0][0] === "h_flex" ? el : inside(el).find((e) => e.calls[0][0] === "h_flex")); // a row's parts, left to right
const parts = (el) => all(el).map((e) => (typeof e === "string" ? e : icon(e))).filter(Boolean); // its words and icons, in order
const press = (el, name, button, ...a) => calls(el, name).find(([, b]) => b === button).at(-1)(...a);
const OURS = (name) => `mods/spaces-plus/${name}.svg`, HERDRS = (name) => `mods/workspace-chrome/${name}.svg`;

// Where each word and icon in a row starts, from the paddings, margins, gaps and widths before it (NaN: past a part
// with no set width).
function starts(el, x = 0, out = {}) {
  if (typeof el === "string" || icon(el)) return Object.assign(out, { [icon(el) ?? el]: x });
  let at = x + (val(el, "pl") ?? val(el, "px") ?? 0);
  for (const e of inside(el)) {
    const left = at + (val(e, "ml") ?? 0);
    starts(e, left, out);
    if (el.calls[0][0] === "h_flex") at = left + (val(e, "w") ?? val(e, "size") ?? NaN) + (val(el, "gap") ?? 0);
  }
  return out;
}

// The last part of a row: its status column and what's drawn in it.
function status(el) {
  const col = inside(line(el)).at(-1), [mark] = inside(col);
  return { w: val(col, "w"), fixed: calls(col, "flex_none").length > 0, centred: ["items_center", "justify_center"].every((k) => calls(col, k).length),
    mark: !mark ? null : icon(mark) ? [icon(mark), val(mark, "size"), val(mark, "text_color")] : ["dot", val(mark, "size"), val(mark, "bg")] };
}
const column = (mark) => ({ w: 14, fixed: true, centred: true, mark });

test("the list has its scrollbar", () => { view.render(cx); expect(stand.bars).toEqual(["spaces-list"]); });

test("below a rebuilt machine's heading, or one being connected again, the list still scrolls to the row itself", () => {
  const rebuilt = { name: "a-new", state: "unreachable", why: 'a different core answers there ("z")' }, scrolled = [];
  view.machines = [rebuilt, ...view.machines];
  view.reconnecting = { "b-again": { machine: { name: "b-again" }, busy: true } };
  view.list = { scroll_to_item: (at) => scrolled.push(at) };
  const items = inside(byId(view.render(cx), "spaces-list"));
  expect(items.map((e) => val(e, "id")).filter((id) => id?.startsWith("machine-"))).toEqual(["machine-local", "machine-a-new", "machine-b-again", "machine-box"]);
  expect(view.drawn).toHaveLength(items.length);
  view.scrollTo("s:api");
  expect(scrolled.map((at) => val(items[at], "id"))).toEqual(["space-api"]);
});

test("each kind of row has its own icon, all 14 px and dim", () => {
  const root = view.render(cx);
  const icons = (id) => all(row(id, root)).filter((e) => icon(e)?.startsWith("mods/spaces-plus/")).map((e) => [icon(e), val(e, "size"), val(e, "text_color")]);
  for (const [id, name] of [["shop", "folder-git-2"], ["api", "folder-git-2"], ["checkout", "git-branch"], ["hotfix", "git-branch"],
    ["notes", "folder"], ["fresh", "folder"], [WT, "git-branch"]]) expect([id, icons(id)]).toEqual([id, [[OURS(name), 14, "dim"]]]);
  for (const id of [OTHERS, CLEAN]) expect([id, icons(id)]).toEqual([id, []]);
});

test("the icons it draws are there", async () => {
  for (const name of ["folder-git-2", "git-branch", "folder"]) expect(await Bun.file(`${import.meta.dir}/${name}.svg`).exists()).toBe(true);
});

test("no row has a letter tile", () => {
  const root = view.render(cx);
  for (const id of IDS) {
    const el = row(id, root);
    expect(parts(el)).toContain(id);
    expect(parts(el)).not.toContain(id[0].toUpperCase());
    expect(all(el).filter((e) => String(val(e, "bg")).startsWith("#"))).toEqual([]);
  }
});

test("space.colors is still saved, for Herdr's picker: a new space gets one, the others keep theirs, a closed one's goes", () => {
  saved["space.colors"] = { shop: "ansi4", gone: "ansi3" };
  view.render(cx);
  expect(Object.keys(saved["space.colors"]).sort()).toEqual([...IDS].sort());
  expect(saved["space.colors"].shop).toBe("ansi4");
  const kept = saved["space.colors"];
  expect(new Set(Object.values(kept)).size).toBe(6); // each its own while there are enough
  writes = [];
  view.render(cx);
  expect(writes).not.toContain("space.colors"); // only when it changes
  list = [...list.filter((s) => s.id !== "fresh"), { id: "home", name: "~", folder: "/h", tabs: [] }, { id: "new", name: "new", folder: "/r/new", tabs: [] }];
  view.render(cx);
  const { fresh: _closed, ...stays } = kept;
  expect(saved["space.colors"]).toEqual({ ...stays, new: kept.fresh });
});

test("a row is its chevron, icon, name, note, ↑ and ↓, then the folded count and the status", () => {
  list = list.map((s) => ({ ...s, status: "working" }));
  expect(parts(row("shop"))).toEqual([HERDRS("chevron-down"), OURS("folder-git-2"), "shop", "spike", "↑1", "↓2", HERDRS("spinner")]);
  expect(parts(row("checkout"))).toEqual([OURS("git-branch"), "checkout", HERDRS("spinner")]); // feat/checkout says it again
  expect(parts(row("hotfix"))).toEqual([OURS("git-branch"), "hotfix", "billing · fix/totals", HERDRS("spinner")]);
  expect(parts(row("api"))).toEqual([OURS("folder-git-2"), "api", "payments-api", HERDRS("spinner")]);
  expect(parts(row(WT))).toEqual([OURS("git-branch"), "feat/tax", "↑3", "↓4"]);
  view.foldedSpaces.add("shop");
  expect(parts(row("shop"))).toEqual([HERDRS("chevron-right"), OURS("folder-git-2"), "shop", "spike", "↑1", "↓2", "2 worktrees", HERDRS("spinner")]);
});

test("every space's status is at the end of its row, a repo's too, each a shape of its own", () => {
  for (const [state, mark] of [["blocked", ["dot", 7, "blocked"]], ["working", [HERDRS("spinner"), 12, "working"]], ["done", [HERDRS("check"), 12, "done"]], ["idle", null]]) {
    list = list.map((s) => ({ ...s, status: state }));
    const root = view.render(cx);
    for (const id of IDS) expect([id, state, status(row(id, root))]).toEqual([id, state, column(mark)]);
    expect(status(row(WT, root))).toEqual(column(null)); // no space, so no agent: the column is there, empty
  }
});

test("a folded repo shows its own space's status, not its worktrees'", () => {
  view.foldedSpaces.add("shop");
  list = list.map((s) => ({ ...s, status: s.id === "checkout" ? "blocked" : "idle" }));
  expect(status(row("shop"))).toEqual(column(null));
  list = list.map((s) => ({ ...s, status: s.id === "shop" ? "done" : "blocked" }));
  expect(status(row("shop"))).toEqual(column([HERDRS("check"), 12, "done"]));
});

test("slots, icons and names line up, with a chevron or without, 20 px further in for a repo's worktrees", () => {
  const root = view.render(cx);
  const at = (id) => starts(row(id, root));
  expect(at("shop")).toMatchObject({ [HERDRS("chevron-down")]: 8, [OURS("folder-git-2")]: 28, shop: 50 });
  expect(at("api")).toMatchObject({ [OURS("folder-git-2")]: 28, api: 50 });
  expect(at("notes")).toMatchObject({ [OURS("folder")]: 28, notes: 50 });
  expect(at("hotfix")).toMatchObject({ [OURS("git-branch")]: 28, hotfix: 50 }); // a worktree, but at the top level
  expect(at("checkout")).toMatchObject({ [OURS("git-branch")]: 48, checkout: 70 });
  expect(at(WT)).toMatchObject({ [OURS("git-branch")]: 48, "feat/tax": 70 });
  expect(at(OTHERS)).toMatchObject({ [HERDRS("chevron-down")]: 28, "Other worktrees": 48 });
  expect(at(CLEAN)).toEqual({ "Clean up…": 48 });
  for (const id of [...IDS, WT, OTHERS]) expect([id, val(row(id, root), "px"), val(line(row(id, root)), "gap")]).toEqual([id, 8, 8]);
  expect(val(row(CLEAN, root), "px")).toBe(8);
});

test("every row is 28 px, and the height it shares is what it draws: header, rows, machine headings and the room below", () => {
  for (const change of [() => {}, () => view.othersOpen.clear(), () => view.foldedSpaces.add("shop"), () => view.folded.add("box")]) {
    change();
    const root = view.render(cx), body = byId(root, "spaces-list"), drawn = inside(body);
    const heads = drawn.filter((e) => ["machine-local", "machine-box"].includes(val(e, "id")));
    expect(heads.map((e) => val(e, "h"))).toEqual([26, 26]);
    expect(new Set(drawn.filter((e) => !heads.includes(e)).map((e) => val(e, "h")))).toEqual(new Set([28]));
    expect(saved["spaces.want"]).toBe(val(inside(root)[0], "h") + val(body, "pb") + drawn.reduce((h, e) => h + val(e, "h"), 0));
  }
});

test("without another machine there are no headings to count", () => {
  list = list.filter((s) => s.id !== "api");
  view.machines = [];
  const root = view.render(cx), body = byId(root, "spaces-list");
  expect(inside(body).map((e) => val(e, "id"))).toEqual(["space-shop", "space-checkout", OTHERS, WT, CLEAN, "space-hotfix", "space-notes", "space-fresh"]);
  expect(saved["spaces.want"]).toBe(val(inside(root)[0], "h") + val(body, "pb") + 8 * 28);
});

test("the chevron folds its repo, without pressing the row", () => {
  const chevron = () => byId(row("shop"), "fold-shop");
  expect(byId(row("checkout"), "fold-checkout")).toBeUndefined();
  press(chevron(), "on_mouse_down", "left", {}, cx);
  expect([cx.stopped, [...view.foldedSpaces], view.pressed]).toEqual([1, ["shop"], null]);
  expect(row("checkout")).toBeUndefined();
  press(chevron(), "on_mouse_down", "left", {}, cx);
  expect([...view.foldedSpaces]).toEqual([]);
  expect(row("checkout")).toBeDefined();
});

test("a click opens a space; a worktree with none gets one", () => {
  const el = row("checkout");
  press(el, "on_mouse_down", "left");
  press(el, "on_mouse_up", "left", {}, cx);
  val(row(WT), "on_click")();
  expect(ran).toEqual([["space.select", { id: "checkout" }], ["space.new", { folder: "/w/tax", machine: "" }]]);
});

test("dragging a space fades it, draws a line where it would go, and moves it there", () => {
  const drag = (from, to, edge) => {
    press(row(from), "on_mouse_down", "left");
    val(row(to), "on_mouse_move")({}, cx);
    const root = view.render(cx), mark = all(row(to, root)).find((e) => val(e, "h") === 2);
    expect([val(row(from, root), "opacity"), val(mark, "bg"), val(mark, edge), calls(mark, "absolute").length]).toEqual([0.5, "accent", 0, 1]);
    press(row(to, root), "on_mouse_up", "left", {}, cx);
  };
  drag("hotfix", "notes", "bottom");
  drag("notes", "hotfix", "top");
  expect(ran).toEqual([["space.move", { id: "hotfix", index: 4 }], ["space.move", { id: "notes", index: 3 }]]);
  press(row("notes"), "on_mouse_down", "left");
  val(row("api"), "on_mouse_move")({}, cx); // another machine's: nowhere to go
  expect(all(row("api")).some((e) => val(e, "h") === 2)).toBe(false);
});

test("a right-click opens the space's menu, or a worktree's own with archive and delete", () => {
  press(row("shop"), "on_mouse_down", "right");
  press(row("hotfix"), "on_mouse_down", "right");
  press(row(WT), "on_mouse_down", "right");
  expect(opened.map((o) => [o.mod, o.props.target?.id ?? o.props.items.map(([label]) => label)])).toEqual([["menu", "shop"],
    ["row-menu", ["Rename", "Close space", "Archive worktree…", "Delete worktree…", "Delete worktrees…"]],
    ["row-menu", ["Open", "Archive worktree…", "Delete worktree…", "Delete worktrees…"]]]);
  expect(view.menuFor).toEqual({ on: null, path: "/w/tax", label: "feat/tax", branch: "feat/tax", space: null });
});

test("what else a row shows hasn't changed: colours, tooltips, the name's limit, the arrows and the keyboard ring", () => {
  let root = view.render(cx);
  const hovered = (el) => calls(el, "hover").map(([, f]) => f({ bg: (c) => c }));
  expect([val(row("shop", root), "bg"), hovered(row("shop", root))]).toEqual(["selected", []]);
  for (const id of ["notes", WT]) expect([id, val(row(id, root), "bg"), hovered(row(id, root))]).toEqual([id, undefined, ["hover"]]);
  expect([...IDS, WT].map((id) => val(row(id, root), "tooltip"))).toEqual(Array(7).fill(undefined)); // a card instead
  for (const folder of ["/r/shop", "/r/checkout", "/r/hotfix", "/w/tax"]) view.answers.set(key(folder), { at: 0, failed: true });
  root = view.render(cx);
  expect([...IDS, WT].map((id) => val(row(id, root), "tooltip"))).toEqual([undefined, "feat/checkout. Right-click to archive or delete",
    "fix/totals. Right-click to archive or delete", undefined, undefined, undefined, "feat/tax. Right-click to archive or delete"]);
  for (const id of IDS) expect([val(saying(row(id, root), id), "max_w"), val(saying(row(id, root), id), "text_color")]).toEqual([150, "foreground"]);
  expect(["↑1", "↓2"].map((s) => val(saying(row("shop", root), s), "text_color"))).toEqual(["ansi2", "ansi1"]);
  expect(["↑3", "↓4"].map((s) => val(saying(row(WT, root), s), "text_color"))).toEqual([undefined, undefined]); // the row's grey
  const ringed = () => [...IDS, WT, OTHERS, CLEAN].filter((id) => calls(row(id, root), "border_1").length && val(row(id, root), "border_color") === "accent");
  expect(ringed()).toEqual([]);
  cx.focus = true;
  for (const [cursor, id] of [["s:shop", "shop"], [`p:${TAX}`, WT], ["o:shop", OTHERS], ["c:shop", CLEAN]]) {
    view.cur = cursor;
    root = view.render(cx);
    expect(ringed()).toEqual([id]);
  }
});

// What a part was given by the calls that match, with what each was given (true: nothing): those that say how wide it
// may be, and those that say how high it is, where its lines go and what shows.
const given = (el, re) => Object.fromEntries((el?.calls ?? []).filter(([k]) => re.test(String(k))).map(([k, a = true]) => [k, a]));
const sizing = (el) => given(el, /^(flex_(?!wrap|nowrap)|w$|w_|min_w|max_w|truncate$)/);
const lined = (el) => given(el, /^(h$|h_(?!flex)|min_h|max_h|line_height|gap|content_|overflow_|flex_wrap|flex_nowrap)/);
const FIXED = { flex_none: true }, STATUS = { w: 14, flex_none: true };
const ONE_LINE = { h: 20, line_height: "20px" };
// One line high: a second line starts 20 + 8 px down, and what's past 20 px isn't shown.
const WRAPS = { ...ONE_LINE, gap: 8, flex_wrap: true, content_start: true, overflow_hidden: true };
// What's straight in a space's row between its icon and its status, and the same less the part a count is in.
const middle = (id) => inside(line(row(id))).slice(2, -1);
const pieces = (id) => (view.foldedSpaces.has(id) ? inside(middle(id)[0]) : middle(id));
const ahead = (id, up, down) => Object.assign(view.git[key(`/r/${id}`)], { ahead: up, behind: down });

test("the name and note share a part that starts from 28 px, whatever its text, and can grow and shrink", () => {
  const check = (id, texts) => {
    const [group] = pieces(id);
    expect([id, group?.calls[0], sizing(group)]).toEqual([id, ["h_flex"], { flex_grow: 1, flex_shrink: 1, flex_basis: 28, min_w: 0 }]);
    expect([id, inside(group).map(parts)]).toEqual([id, texts]); // the name first; with no note, or no Git details, only it
  };
  for (const [id, ...texts] of [["shop", "spike"], ["checkout"], ["hotfix", "billing · fix/totals"], ["notes"], ["fresh"], ["api", "payments-api"]])
    check(id, [[id], ...texts.map((text) => [text])]);
  view.foldedSpaces.add("shop");
  check("shop", [["shop"], ["spike"]]);
});

test("the name and note's part is one line high, from the top, and hides the line that a note with no room wraps to", () => {
  for (const id of IDS) expect([id, lined(pieces(id)[0])]).toEqual([id, WRAPS]);
  view.foldedSpaces.add("shop");
  expect(lined(pieces("shop")[0])).toEqual(WRAPS);
});

test("a long name can shrink to nothing, is cut with an ellipsis, is at most 150 px, and is one line high", () => {
  const long = "a-name-that-is-much-too-long-for-any-row-in-the-sidebar";
  list = list.map((s) => ({ ...s, name: long }));
  const check = (id) => {
    const [name] = inside(pieces(id)[0]);
    expect([id, parts(name), sizing(name), lined(name)]).toEqual([id, [long], { flex_shrink: 1, min_w: 0, max_w: 150, truncate: true }, ONE_LINE]);
  };
  for (const id of IDS) check(id);
  view.foldedSpaces.add("shop");
  check("shop");
});

test("the note takes the spare space after the name, at the right, has at least 40 px, and is cut with an ellipsis", () => {
  for (const [id, text] of [["shop", "spike"], ["hotfix", "billing · fix/totals"], ["api", "payments-api"]]) {
    const [, note] = inside(pieces(id)[0]);
    expect([id, parts(note), sizing(note), lined(note)]).toEqual([id, [text], { flex_1: true, min_w: 40 }, ONE_LINE]);
    expect([calls(note, "justify_end").length, sizing(saying(note, text))]).toEqual([1, { min_w: 0, truncate: true }]);
  }
});

test("only a row with a count has a part for it, after the name and note and the arrows: one line high, hiding what wraps", () => {
  view.foldedSpaces.add("shop");
  for (const branch of ["spike", "main"]) { // with a note and without
    view.git[key("/r/shop")].branch = branch;
    const named = branch === "main" ? ["shop"] : ["shop", "spike"];
    for (const [up, down, arrows] of [[1, 2, [["↑1", "↓2"]]], [0, 0, []]]) {
      ahead("shop", up, down);
      const [outer, ...more] = middle("shop");
      expect([sizing(outer), lined(outer), more]).toEqual([{ flex_1: true, min_w: 0 }, WRAPS, []]);
      expect(inside(outer).map(parts)).toEqual([named, ...arrows, ["2 worktrees"]]);
    }
  }
});

test("without a count, the name and note's part and the arrows are straight in the row", () => {
  view.foldedSpaces.add("notes"); // folded, but with nothing to count
  const named = { shop: ["shop", "spike"], checkout: ["checkout"], hotfix: ["hotfix", "billing · fix/totals"], notes: ["notes"], fresh: ["fresh"], api: ["api", "payments-api"] };
  for (const id of IDS) expect([id, middle(id).map(parts)]).toEqual([id, [named[id], ...(id === "shop" ? [["↑1", "↓2"]] : [])]]);
  ahead("checkout", 3, 0);
  expect(middle("checkout").map(parts)).toEqual([["checkout"], ["↑3"]]);
  for (const id of IDS) expect([id, middle(id).filter((e) => sizing(e).flex_1)]).toEqual([id, []]);
});

test("the count shows whole or not at all: it never shrinks, and isn't cut", () => {
  view.foldedSpaces.add("shop");
  const count = inside(middle("shop")[0]).at(-1);
  expect([parts(count), sizing(count), lined(count)]).toEqual([["2 worktrees"], FIXED, ONE_LINE]);
  expect([val(count, "text_size"), val(count, "text_color")]).toEqual([12, "dim"]);
});

test("↑ and ↓ are a part of their own that never shrinks, drawn only when there's one to show", () => {
  for (const [id, folded] of [["shop", false], ["checkout", false], ["shop", true]]) { // with a note, without, and beside a count
    if (folded) view.foldedSpaces.add(id);
    const rest = folded ? 2 : 1; // the name and note's part, and the count
    for (const [up, down, shown] of [[12, 12, ["↑12", "↓12"]], [123, 123, ["↑123", "↓123"]], [3, 0, ["↑3"]], [0, 4, ["↓4"]]]) {
      ahead(id, up, down);
      const [group, arrows, ...more] = pieces(id);
      expect([id, parts(group).filter((s) => /[↑↓]/.test(s)), parts(arrows), more.length + 1]).toEqual([id, [], shown, rest]);
      expect([sizing(arrows), lined(arrows), val(arrows, "text_size")]).toEqual([FIXED, { ...ONE_LINE, gap: 5 }, 12]);
      expect(inside(arrows).map(sizing)).toEqual(shown.map(() => FIXED));
    }
    ahead(id, 0, 0);
    expect([id, pieces(id).length]).toEqual([id, rest]);
  }
});

test("nothing can push the status: it's last, straight in the row, never shrinks, and the row fits its end first", () => {
  const check = (id, state) => {
    const el = line(row(id)), status = inside(el).at(-1);
    expect([id, state, sizing(status), inside(status).length]).toEqual([id, state, STATUS, state === "idle" ? 0 : 1]);
    expect([sizing(el), calls(el, "justify_end").length, val(el, "gap")]).toEqual([{}, 1, 8]);
    expect(middle(id).flatMap(all).filter((e) => val(e, "w") === 14)).toEqual([]); // not in the parts before it
  };
  for (const folded of [false, true]) {
    if (folded) view.foldedSpaces.add("shop");
    for (const state of ["blocked", "working", "done", "idle"]) {
      list = list.map((s) => ({ ...s, status: state }));
      for (const id of folded ? ["shop"] : IDS) check(id, state);
    }
  }
});

// With the filter box open (its buttons and the rest are in tools.test.js): how Filter and the chevrons look, which
// match is chosen, and who gets the keyboard when a dialog closes.
describe("the filter box", () => {
  const REBUILT = { name: "box", state: "unreachable", why: 'a different core answers there ("z")' };
  const fire = () => afters.splice(0).forEach((t) => t.fn(cx));
  const draws = (n) => { for (let i = 0; i < n; i++) { view.render(cx); fire(); } };
  const onRoot = () => { const root = view.render(cx); return (id, name = "on_click") => val(byId(root, id), name); }; // handlers, kept to use with no draw between
  const click = (name) => { onRoot()("spaces-heading", "on_hover")(true, cx); onRoot()(`spaces-${name}`)({}, cx); };
  const open = (text = "") => { click("filter"); draws(1); if (text) box.type(text); };
  const close = () => { if (view.filtering) click("filter"); };
  const send = async (c) => { next(c); await new Promise((r) => setTimeout(r, 0)); }; // a command, to the real loop
  const keys = () => (cx.focus ? "list" : box.held ? "box" : "terminal"); // who has the keyboard

  test("while the box is open Filter alone looks switched on, with the same size, place and hover", () => {
    const BUTTONS = ["filter", "current", "expand", "collapse"].map((name) => `spaces-${name}`), heading = () => inside(byId(view.render(cx), "spaces-heading")).map((e) => val(e, "id"));
    const drawn = () => { const root = view.render(cx); return Object.fromEntries(BUTTONS.map((id) => [id, byId(root, id)])); };
    const look = (el) => el.calls.filter(([k]) => !["when", "hover", "on_click", "child"].includes(k));
    const hovered = (el) => { const got = [], style = new Proxy({}, { get: (_t, k) => (c) => { got.push([k, c]); return style; } }); val(el, "hover")(style); return got; };
    onRoot()("spaces-heading", "on_hover")(true, cx);
    const off = drawn();
    for (const text of ["", "notes", "zzz"]) {
      open(text);
      const on = drawn();
      expect([text, heading().slice(2, -1)]).toEqual([text, BUTTONS]);
      for (const id of BUTTONS) {
        expect([text, id, look(on[id])]).toEqual([text, id, [...look(off[id]), ...(id === "spaces-filter" ? [["bg", "selected"], ["text_color", "foreground"]] : [])]]);
        expect([hovered(on[id]), inside(on[id])[0].calls]).toEqual([hovered(off[id]), inside(off[id])[0].calls]); // its icon takes the button's colour
      }
      close();
      for (const [id, el] of Object.entries(drawn())) expect([text, id, look(el)]).toEqual([text, id, look(off[id])]);
    }
  });
  test("with text, a repo has a chevron only if one of its worktrees shows; without one nothing moves, and a press there is the row's", () => {
    view.trees = { ...view.trees, [key("/r/api/.git", "box")]: { list: [{ path: "/r/api", branch: "main" }, { path: "/w/v2", branch: "v2" }], track: {} } };
    const slotOf = (id) => inside(inside(row(id)).at(-1))[0], chevron = (id) => parts(slotOf(id)), sizes = (el) => el.calls.filter(([k]) => ["w", "flex_none"].includes(k));
    for (const folds of [[], ["shop", "api"]]) {
      view.foldedSpaces = new Set(folds);
      open();
      const blank = [HERDRS(`chevron-${folds.length ? "right" : "down"}`)];
      expect([folds, chevron("shop"), chevron("api")]).toEqual([folds, blank, blank]);
      const withOne = inside(inside(row("shop")).at(-1)).slice(1, 2).map((el) => el.calls);
      for (const [text, shop, api] of [["shop", 0, null], ["tax", 1, null], ["check", 1, null], ["a", 1, 0], ["v2", null, 1], ["api", null, 0]]) {
        box.type(text);
        for (const [id, has] of [["shop", shop], ["api", api]]) if (has !== null) {
          expect([text, id, chevron(id)]).toEqual([text, id, has ? [HERDRS("chevron-down")] : []]);
          expect([text, id, sizes(slotOf(id))]).toEqual([text, id, [["w", 12], ["flex_none"]]]);
          expect([text, id, Boolean(calls(slotOf(id), "on_mouse_down").length)]).toEqual([text, id, Boolean(has)]);
        }
        if (shop !== null) expect(inside(inside(row("shop")).at(-1)).slice(1, 2).map((el) => el.calls)).toEqual(withOne);
      }
      box.type(" ");
      expect([folds, chevron("shop"), chevron("api")]).toEqual([folds, blank, blank]);
      close();
    }
  });

  describe("the one choice of a match", () => {
    const names = (r) => r.w?.name ?? r.label;
    const STATES = {
      plain: () => {},
      "a folded repo, its Other worktrees closed": () => Object.assign(view, { foldedSpaces: new Set(["shop"]), othersOpen: new Set() }),
      "Other worktrees closed": () => Object.assign(view, { othersOpen: new Set() }),
      "a folded machine": () => Object.assign(view, { folded: new Set(["box"]) }),
      "this computer folded": () => Object.assign(view, { folded: new Set([null]) }),
      "a rebuilt machine": () => Object.assign(view, { machines: [REBUILT] }),
      "a reconnecting machine": () => Object.assign(view, { reconnecting: { box: { machine: REBUILT } } }),
      "one computer": () => { list = list.filter((s) => s.id !== "api"); view.machines = []; },
      "machines that Herdr lists first, not in name order": () => { // ↑ and ↓ go by Herdr's order, the screen by name
        const apt = { ...list[5], id: "apt", name: "apt", machine: "aaa" };
        view.seen.add("apt");
        list = [list[5], apt, ...list.slice(0, 5)];
      },
    };
    test.each(Object.keys(STATES))("Enter, ↓, the next draw and the screen agree, with no draw since the text changed: %s", (state) => {
      STATES[state]();
      const picks = {};
      for (const text of ["tax", "e", "o", "check", "ch", "api", "ap", "a", "SHOP", "zzz", "", "  "]) {
        const choose = (act) => { // the text before was another, and was drawn
          close();
          cx.focus = false;
          open("hot");
          draws(2);
          const on = onRoot();
          box.type(text);
          view.cur = "s:nothing";
          act(on);
          fire();
          return keys() === "list" ? view.cur : null;
        };
        const enter = choose(() => box.submit());
        const down = choose((on) => on("spaces-box", "on_key_down")({ key: "down", keystroke: "down" }, cx));
        choose(() => {});
        view.render(cx);
        const drawn = view.cur, matches = new Set(view.rows.filter((r) => names(r)?.toLowerCase().includes(text.trim().toLowerCase())).map((r) => r.key));
        const first = view.drawn.find((k) => matches.has(k)) ?? null;
        expect([text, enter, down]).toEqual([text, first, first]);
        if (text.trim()) expect([text, drawn]).toEqual([text, first]); // blank text hides nothing, so it moves nothing
        picks[text] = first;
      }
      expect([picks.tax, picks.check, picks.zzz]).toEqual([`p:${TAX}`, "s:checkout", null]); // not shop, only a parent
      if (state.startsWith("a re")) expect(picks.api).toBe(null);
      if (state.startsWith("machines")) expect([picks.ap, view.rows.map((r) => r.key).indexOf("s:api")]).toEqual(["s:apt", 0]);
    });
    test("the reviewer's two: a match found only past a fold, then Enter with no draw", () => {
      for (const [text, want] of [["tax", `p:${TAX}`], ["e", "s:checkout"]]) {
        Object.assign(view, { foldedSpaces: new Set(["shop"]), othersOpen: new Set() });
        open();
        draws(2);
        box.type(text);
        box.submit();
        fire();
        expect([text, keys(), view.cur]).toEqual([text, "list", want]);
        draws(2);
        expect([text, view.cur]).toEqual([text, want]);
        close();
      }
    });
  });

  describe("a dialog, once the box has had the keyboard (held is still the list)", () => {
    let at = 0;
    const dialog = (then = "terminal") => { // it opens, whoever had the keyboard loses it, and it closes
      saved["emergence.over"] = { at: ++at, open: true };
      box.held = cx.focus = false;
      view.render(cx);
      saved["emergence.over"] = { at: ++at, open: false, went: false };
      view.render(cx);
      fire();
      expect([took, keys()]).toEqual([0, then]);
    };
    const fromList = () => { cx.focus = true; draws(2); click("filter"); view.render(cx); cx.notified = 0; fire(); expect([keys(), cx.notified]).toEqual(["box", 1]); };
    test("from the box, with no redraw since it got the keyboard: it goes back to the box", () => {
      fromList(); // it asked for a redraw (above), which hasn't come
      dialog("box");
    });
    test("from the box, after the redraw: nothing takes it back; a later focus gives it to the box", async () => {
      fromList();
      view.render(cx);
      dialog();
      await send("focus");
      expect([took, keys()]).toEqual([0, "box"]);
    });
    test("from the terminal, clicked since the box was used: nothing takes it from there", () => {
      open("notes");
      draws(2);
      box.held = false; // the click
      draws(2);
      dialog();
      expect(view.filtering).toBe(true);
    });
  });
});

// ---- In a folder whose committed files also make it a Git folder (shared/hostile_repo.py), with real Git ----

function spacesIn(exec) {
  const said = [], asked = [], view = Object.create(Spaces.prototype);
  Object.assign(stand.herdr, { exec, notify: (n) => said.push(n.title), openOverlay: (o) => asked.push({ ...o.props, height: o.height }) });
  Object.assign(view, { git: {}, checked: {}, unsure: new Set(), trees: {}, kb: {}, asks: 0, opened: 0, pending: new Set(), refreshing: true, watch() {} });
  return { view, said, asked };
}

test("a repo's committed Git folder: looking at it runs none of its programs", async () => {
  const look = (kit, exec) => spacesIn(exec).view.check(JSON.stringify([null, kit]), {}), reads = ["rev-list", "for-each-ref", "for-each-ref"];
  expect(await programsRun(look)).toEqual({ ran: [], refused: reads });
  expect(await programsRun(look, true)).toEqual({ ran: reads, refused: [] }); // they would, without the option
}, 30000);

const UNCHECKED = "Couldn't check for commits that are only here.";

test("a repo's committed Git folder: delete and archive run none of its programs, and a failed check never looks safer", async () => {
  let shown; // in kit/refs: in kit itself, Git 2.54 stops at its HEAD file ("ambiguous argument") before rev-list reads anything
  // The row says main, kit's own HEAD. Git refuses to read the branch there; `head` answers it, to see the commands after it.
  const ask = (kind, head) => async (kit, exec) => {
    shown = spacesIn(async (cmd, args, o) => (head && args.includes("symbolic-ref") ? head : exec(cmd, args, o)));
    await shown.view.ask(kind, { on: null, path: `${kit}/refs`, label: "main", space: "s1", branch: "main" }, {});
  };
  for (const ssh of [false, true]) {
    for (const kind of ["delete", "archive"]) expect(await programsRun(ask(kind), true, ssh)).toEqual({ ran: ["status", "rev-list"], refused: [] }); // they would, without the option
    for (const [head, name, refused] of [[null, "refs", ["symbolic-ref", "status"]], [{ code: 0, stdout: "refs/heads/main\n", stderr: "" }, "main", ["status", "rev-list"]]]) {
      expect(await programsRun(ask("delete", head), false, ssh)).toEqual({ ran: [], refused });
      expect({ said: shown.said, asked: shown.asked }).toEqual({ said: [`Couldn't check ${name}`], asked: [] });
      expect(await programsRun(ask("archive", head), false, ssh)).toEqual({ ran: [], refused });
      expect(shown.asked.map((p) => [p.name, p.extra.warn, p.note])).toEqual([[name, "Delete permanently loses any uncommitted changes. Can't be undone.", UNCHECKED]]);
    }
  }
}, 30000);

// ---- What delete and archive say about commits that are only here (exec is a stand-in: no Git, nothing is deleted) ----

const ON = { code: 0, stdout: "refs/heads/feat/x\n", stderr: "" }, DETACHED = { code: 1, stdout: "", stderr: "" };
// What asking says and opens, the Git commands it ran and what waits for the answer, for these answers (an Error: rejected).
async function askWith(kind, only, { space = null, status = { code: 0, stdout: "" }, head = ON, label = "x", branch = "feat/x" } = {}) {
  const ran = [];
  const { view, said, asked } = spacesIn(async (_cmd, args) => {
    const what = ["symbolic-ref", "status", "rev-list"].find((c) => args.includes(c)), r = { "symbolic-ref": head, status, "rev-list": only }[what];
    ran.push(what);
    if (r instanceof Error) throw r;
    return r;
  });
  await view.ask(kind, { on: null, path: "/nowhere/x", label, space, branch }, {});
  return { said, asked, ran, waits: view.asked };
}
const THREE = "3 commits are only on feat/x: not pushed or merged. The branch keeps them.";
const UNKNOWN = [new Error("a machine away"), ...NO_COUNT].map((r) => [r, UNCHECKED]);

test("delete and archive: a count shows as before; a failed check says so, never that its branch stays; nothing else changes", async () => {
  const none = {
    delete: { height: 242, action: "Delete", danger: true, command: { name: "spaces-plus.delete" }, extra: null },
    archive: { height: 292, action: "Archive", danger: false, command: { name: "spaces-plus.archive" }, extra: { action: "Delete permanently",
      warn: "Delete permanently removes the folder now. Can't be undone.", command: { name: "spaces-plus.force-delete" } } },
  };
  const notes = [[count(1), "1 commit is only on feat/x: not pushed or merged. The branch keeps it."], [count(3), THREE], ...UNKNOWN];
  for (const kind of ["delete", "archive"]) for (const space of [null, "s1"]) {
    const [zero] = (await askWith(kind, count(0), { space })).asked;
    expect(zero).toMatchObject({ ...none[kind], note: null, height: none[kind].height + (space ? 28 : 0) });
    expect(zero.detail).toBe(kind === "delete" ? STAYS : HIDES);
    for (const [only, note] of notes) {
      const detail = kind === "delete" && note === UNCHECKED ? REMOVES : zero.detail;
      expect((await askWith(kind, only, { space })).asked).toEqual([{ ...zero, detail, note, height: zero.height + 40 }]);
    }
  }
});

test("delete and archive: a failed status, or changes, still stop delete, and archive says both", async () => {
  const failed = { code: 128, stdout: "", stderr: "fatal" }, changed = { code: 0, stdout: " M a\n" };
  for (const [only, note] of [[count(0), null], [count(3), THREE], ...UNKNOWN]) {
    expect(await askWith("delete", only, { status: failed })).toMatchObject({ said: ["Couldn't check x"], asked: [] });
    expect(await askWith("delete", only, { status: changed })).toMatchObject({ said: ["x has uncommitted changes"], asked: [] });
    for (const [status, lost] of [[failed, "any uncommitted changes"], [changed, "its 1 uncommitted change"]]) {
      expect((await askWith("archive", only, { status })).asked.map((p) => [p.extra.warn, p.note])).toEqual([[`Delete permanently loses ${lost}. Can't be undone.`, note]]);
    }
  }
});

// Not an answer to "which branch": failed, odd, rejected, or not a branch.
const NO_HEAD = [new Error("a machine away"), { code: 1 }, { code: null, stdout: "", stderr: "" }, { code: 128, stdout: "", stderr: "fatal: cannot use bare repository" },
  { code: 1, stdout: "refs/heads/feat/x\n", stderr: "" }, { code: 1, stdout: "", stderr: "odd" }, { code: 0, stdout: "", stderr: "" },
  { code: 0, stdout: "refs/heads/a\nrefs/heads/b\n", stderr: "" }, { code: 0, stdout: "refs/remotes/origin/main\n", stderr: "" }];
const STAYS = "Removes this folder from disk. Its branch stays.", LOOSE = "Removes this folder from disk. It isn't on a branch.", REMOVES = "Removes this folder from disk.";
const HIDES = "Hides it from the sidebar; the folder stays. Reopen it from ⌘E Jump.", FORCE = "Delete permanently removes the folder now. Can't be undone.";
const lost = (n) => (n === 1 ? "1 commit here is on no branch or remote: deleting leaves it behind." : `${n} commits here are on no branch or remote: deleting leaves them behind.`);

test("delete and archive go by the branch just read, never the row's: detached has none, and unknown says nothing about one", async () => {
  const cases = [[ON, "feat/x", STAYS, count(3), THREE], [ON, "feat/x", REMOVES, { code: 1 }, UNCHECKED], [DETACHED, "x", LOOSE, count(1), lost(1)], [DETACHED, "x", LOOSE, count(3), lost(3)],
    [DETACHED, "x", LOOSE, count(0), null], [DETACHED, "x", LOOSE, { code: 1 }, UNCHECKED], ...NO_HEAD.map((head) => [head, "x", REMOVES, count(0), UNCHECKED])];
  for (const [head, name, detail, only, note] of cases) for (const was of ["old", "(detached)"]) for (const kind of ["delete", "archive"]) {
    const open = { head, space: "s1", label: was, branch: was };
    const { asked: [shown], ran, waits } = await askWith(kind, only, open);
    expect([head, shown.name, shown.detail, shown.note]).toEqual([head, name, kind === "delete" ? detail : HIDES, note]);
    if (kind === "archive") expect(shown.extra.warn).toBe(FORCE); // beside the note, never instead of it
    expect(ran).toEqual(["symbolic-ref", "status", ...([ON, DETACHED].includes(head) ? ["rev-list"] : [])]);
    expect(waits).toEqual({ kind, target: { on: null, path: "/nowhere/x", label: name, space: "s1", branch: was }, keys: undefined });
    const [grey] = (await askWith(kind, only, { head, label: "its label", branch: was })).asked; // a greyed row keeps its label
    expect([grey.name, grey.detail, grey.note]).toEqual(["its label", shown.detail, note]);
  }
});

test("delete's notices have the dialog's name, and a machine that's away never looks safe or mentions a branch", async () => {
  for (const [head, name] of [[ON, "feat/x"], [DETACHED, "x"], ...NO_HEAD.map((h) => [h, "x"])]) {
    const row = { head, space: "s1", label: "(detached)", branch: "(detached)" };
    expect(await askWith("delete", count(0), { ...row, status: { code: 128, stdout: "", stderr: "fatal" } })).toMatchObject({ said: [`Couldn't check ${name}`], asked: [] });
    expect(await askWith("delete", count(0), { ...row, status: { code: 0, stdout: "?? f\n" } })).toMatchObject({ said: [`${name} has uncommitted changes`], asked: [] });
  }
  const gone = new Error("away"), away = { head: gone, status: gone, space: "s1", label: "old", branch: "old" };
  expect(await askWith("delete", gone, away)).toMatchObject({ said: ["Couldn't check x"], asked: [] });
  const { asked: [shown] } = await askWith("archive", gone, away);
  expect([shown.name, shown.detail, shown.note, shown.extra.warn]).toEqual(["x", HIDES, UNCHECKED, "Delete permanently loses any uncommitted changes. Can't be undone."]);
});

test("every read and delete runs on the worktree's own machine", async () => {
  const ran = [], words = ["--show-toplevel", "--git-common-dir", "rev-parse", "symbolic-ref", "status", "rev-list", "for-each-ref", "list", "remove"];
  const out = { "--show-toplevel": "/r\n", "--git-common-dir": "/r/.git\n", "rev-list": "0\n", "symbolic-ref": "refs/heads/x\n" }, { view } = spacesIn(async (_cmd, args, options) => {
    const word = words.find((w) => args.includes(w));
    ran.push([word, options.on]);
    return { code: 0, stdout: out[word] ?? "", stderr: "" };
  });
  const onBox = (...all) => all.map((word) => [word, "box"]), asks = ["symbolic-ref", "status", "rev-list"];
  for (const [kind, then] of [["delete", "delete"], ["archive", "force-delete"]]) {
    await view.ask(kind, { on: "box", path: "/w", label: "w", space: null, branch: "x" }, {});
    await view.act(then, {});
  }
  expect(ran.splice(0)).toEqual(onBox(...asks, "remove", ...asks, "remove"));
  stand.herdr.shared = (key) => (key === "spaces.sweep" ? { at: Date.now(), remove: [{ key: "k", on: "box", path: "/w", label: "w", space: null, force: false }], skip: [] } : undefined);
  await view.sweep({});
  expect(ran.splice(0)).toEqual(onBox("remove"));
  await view.check(JSON.stringify(["box", "/r"]), {});
  expect(ran).toEqual(onBox("--show-toplevel", "--git-common-dir", "symbolic-ref", "rev-list", "list", "for-each-ref", "for-each-ref", "rev-parse"));
});

test("delete's and archive's reads start with the option that keeps Git out of a folder's own Git files", async () => {
  const ran = [], words = ["symbolic-ref", "status", "rev-list"], out = { "symbolic-ref": "refs/heads/x\n", status: "", "rev-list": "0\n" };
  const { view } = spacesIn(async (_cmd, args) => {
    const word = words.find((w) => args.includes(w));
    ran.push([...args.slice(0, 2), word]);
    return { code: 0, stdout: out[word], stderr: "" };
  });
  for (const kind of ["delete", "archive"]) await view.ask(kind, { on: null, path: "/w", label: "w", space: null, branch: "x" }, {});
  expect(ran).toEqual([...words, ...words].map((word) => ["-c", "safe.bareRepository=explicit", word]));
});

test("two asked at once: each opens when its checks finish, but an older one never replaces a newer one", async () => {
  const outcome = async (slow, command) => { // `command` in the worktree `slow` answers last
    let answer;
    const last = new Promise((go) => { answer = go; });
    const { view, asked } = spacesIn(async (_cmd, args) => {
      if (args.includes(slow) && args.includes(command)) await last;
      return args.includes("symbolic-ref") ? ON : args.includes("status") ? { code: 0, stdout: "" } : count(0);
    });
    const asks = ["/older", "/newer"].map((path) => view.ask("delete", { on: null, path, label: path, space: null, branch: null }, {}));
    await Bun.sleep(1);
    answer();
    await Promise.all(asks);
    return [...asked.map((p) => p.path), `waits: ${view.asked.target.path}`];
  };
  for (const command of ["symbolic-ref", "status", "rev-list"]) {
    expect([command, await outcome("/newer", command)]).toEqual([command, ["/older", "/newer", "waits: /newer"]]);
    expect([command, await outcome("/older", command)]).toEqual([command, ["/newer", "waits: /newer"]]);
  }
});

test("the bulk delete's notice never says that branches stay, and still says what was skipped or refused", async () => {
  const notices = [], locked = { code: 128, stdout: "", stderr: "fatal: locked.\n" }, { view } = spacesIn(async (_cmd, args) => (args.includes("/nowhere/locked") ? locked : { code: 0, stdout: "", stderr: "" }));
  const item = (label, branch) => ({ key: label, on: null, path: `/nowhere/${label}`, label, branch, space: null, force: false });
  for (const [remove, skip] of [[[item("w", "w")], []], [[item("w", null)], []], [[item("w", "w"), item("locked", "x")], ["c"]]]) {
    Object.assign(stand.herdr, { notify: (n) => notices.push(n), shared: (key) => (key === "spaces.sweep" ? { at: Date.now(), remove, skip } : undefined) });
    await view.sweep({});
  }
  const gone = { title: "Deleted 1 worktree", body: "", level: "success" };
  expect(notices).toEqual([gone, gone, { ...gone, body: "Skipped 1 that could lose work: c. Couldn't delete locked: fatal: locked.", level: "error" }]);
});

// ---- Which branch delete and archive say, with real Git in ordinary worktrees of the test's own clone ----

// Runs use(clone, exec, git, add) there, and none of kit's programs may run. add(name, …) makes a worktree with one commit of its own.
async function inClone(use) {
  const { ran } = await programsRun(async (kit, exec) => {
    const clone = dirname(kit);
    const git = async (cwd, ...args) => {
      const r = await exec("git", args, { cwd });
      if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const add = async (name, ...args) => {
      const path = join(dirname(clone), "home", name);
      await git(clone, "worktree", "add", "-q", ...args, path);
      await git(path, "commit", "-q", "--allow-empty", "-m", `work in ${name}`); // its own: two alike in one second are the same commit
      return path;
    };
    await use(clone, exec, git, add);
  });
  expect(ran).toEqual([]);
}

// Spaces once it has looked at `dirs`, and what its rows stand for: open(dir), a space there; grey(path), a listed worktree.
async function looked(exec, ...dirs) {
  const s = spacesIn(exec), key = (dir) => JSON.stringify([null, dir]), row = (dir) => ({ w: { id: "s1" }, g: s.view.git[key(dir)], tree: null });
  for (const dir of dirs) await s.view.check(key(dir), {});
  const listed = () => addWorktrees([row(dirs[0])], s.view.trees, new Set(), {}, new Set(["s1"]));
  return { ...s, open: (dir) => actionTarget({ kind: "space", ...row(dir) }), grey: (path) => actionTarget(listed().find((r) => r.path === path)) };
}

const keeps = (b) => `1 commit is only on ${b}: not pushed or merged. The branch keeps it.`;
// Both dialogs, whole. On a branch, they're as they were at 11cf205.
const dialogs = (path, name, detail, note, open) => [["Delete", "delete", detail, 242, null],
  ["Archive", "archive", HIDES, 292, { action: "Delete permanently", warn: FORCE, command: { name: "spaces-plus.force-delete" } }]].map(([action, kind, says, height, extra]) => ({
  title: `${action} worktree?`, name, detail: says, path, warn: open ? "Its open space and terminals close." : null, note, action, danger: kind === "delete",
  command: { name: `spaces-plus.${kind}` }, extra, height: height + (open ? 28 : 0) + (note ? 40 : 0) }));
async function bothDialogs({ view, asked }, target) {
  asked.length = 0;
  for (const kind of ["delete", "archive"]) await view.ask(kind, target, {});
  return [...asked];
}

test("real Git: in an ordinary repo, looking at it gives its real ahead/behind, worktrees, and which branches are merged", async () => {
  await inClone(async (clone, exec, git, add) => {
    const feat = await add("feat", "-b", "feat"), start = await git(clone, "rev-parse", "HEAD");
    await git(clone, "branch", "-q", "--set-upstream-to=origin/main", "feat");
    await git(clone, "commit", "-q", "--allow-empty", "-m", "main's own");
    await git(clone, "branch", "done", start);
    const { view } = await looked(exec, clone, feat), repo = JSON.stringify([null, join(clone, ".git")]);
    expect([clone, feat].map((dir) => view.git[JSON.stringify([null, dir])])).toMatchObject([{ branch: "main", ahead: 1, behind: 0 }, { branch: "feat", ahead: 1, behind: 0 }]);
    expect(view.trees[repo].list.map((wt) => [wt.path, wt.branch])).toEqual([[clone, "main"], [feat, "feat"]]);
    expect(view.trees[repo].track).toEqual({ done: { ahead: 0, behind: 0 }, feat: { ahead: 1, behind: 0 }, main: { ahead: 1, behind: 0 } });
    expect([...view.trees[repo].merged]).toEqual(["done"]);
  });
}, 60000);

test("real Git: on a branch, whatever its name, the dialogs are as before; detached, they never say a branch keeps anything", async () => {
  await inClone(async (clone, exec, git, add) => {
    const on = [];
    for (const branch of ["feat/x", "(detached)", "x-(detached)"]) on.push([branch, await add(`on${on.length}`, "-b", branch)]);
    const loose = await add("loose", "--detach"), s = await looked(exec, clone, loose, ...on.map(([, path]) => path));
    for (const [branch, path] of on) expect(await bothDialogs(s, s.open(path))).toEqual(dialogs(path, branch, STAYS, keeps(branch), true));
    expect(s.open(loose).label).toBe("(detached)"); // what its row says
    expect(await bothDialogs(s, s.open(loose))).toEqual(dialogs(loose, "loose", LOOSE, lost(1), true));
    const listed = await looked(exec, clone); // with no space open in them: greyed rows
    for (const [branch, path] of on) expect(await bothDialogs(listed, listed.grey(path))).toEqual(dialogs(path, branch, STAYS, keeps(branch), false));
    expect(await bothDialogs(listed, listed.grey(loose))).toEqual(dialogs(loose, "loose", LOOSE, lost(1), false));
  });
}, 60000);

test("real Git: a worktree whose branch doesn't exist never says that its branch stays, as its commits are on no ref", async () => {
  await inClone(async (clone, exec, git, add) => {
    const orphan = await add("orphan", "--detach"), gone = await add("gone", "-b", "gone");
    await git(gone, "rm", "-rq", "."); // with files left, they'd be changes without the branch, and delete would stop there
    await git(gone, "commit", "-qm", "no files");
    const commits = [await git(orphan, "rev-parse", "HEAD"), await git(gone, "rev-parse", "HEAD")];
    await git(orphan, "switch", "-q", "--orphan", "new");
    await git(clone, "update-ref", "-d", "refs/heads/gone");
    for (const commit of commits) expect(await git(clone, "for-each-ref", "--contains", commit)).toBe("");
    const s = await looked(exec, clone, orphan, gone);
    for (const [path, name] of [[orphan, "new"], [gone, "gone"]]) {
      expect(await bothDialogs(s, s.open(path))).toEqual(dialogs(path, name, REMOVES, UNCHECKED, true));
      expect(await bothDialogs(s, s.grey(path))).toEqual(dialogs(path, name, REMOVES, UNCHECKED, false));
    }
  });
}, 60000);

test("real Git: a branch that changed since the row was read, to and from detached", async () => {
  await inClone(async (clone, exec, git, add) => {
    const left = await add("left", "-b", "was"), joined = await add("joined", "--detach"), s = await looked(exec, clone, left, joined);
    const rows = [left, joined].flatMap((path) => [s.open(path), s.grey(path)]);
    expect(rows.map((r) => r.label)).toEqual(["was", "was", "(detached)", "joined"]);
    await git(left, "switch", "-q", "--detach");
    await git(left, "commit", "-q", "--allow-empty", "-m", "more");
    await git(joined, "switch", "-q", "-c", "now");
    const shown = [];
    for (const row of rows) shown.push(...await bothDialogs(s, row));
    expect(shown).toEqual([...dialogs(left, "left", LOOSE, lost(1), true), ...dialogs(left, "was", LOOSE, lost(1), false),
      ...dialogs(joined, "now", STAYS, keeps("now"), true), ...dialogs(joined, "joined", STAYS, keeps("now"), false)]);
  });
}, 60000);

test("real Git: deleting a detached worktree leaves its commit on no branch, remote or tag, as the dialog says", async () => {
  await inClone(async (clone, exec, git, add) => {
    const W = await add("W", "--detach"), locked = await add("locked", "--detach"), commit = await git(W, "rev-parse", "HEAD");
    const s = await looked(exec, clone, W, locked);
    expect(await bothDialogs(s, s.open(W))).toEqual(dialogs(W, "W", LOOSE, lost(1), true));
    await s.view.ask("delete", s.open(W), {});
    await s.view.act("delete", {});
    expect(await git(clone, "worktree", "list", "--porcelain")).not.toContain(`${W}\n`);
    expect(await git(clone, "for-each-ref", "--contains", commit)).toBe("");
    await git(clone, "worktree", "lock", locked); // Git won't remove this one: its error has the dialog's name
    await s.view.ask("delete", s.open(locked), {});
    await s.view.act("delete", {});
    expect(s.said).toEqual(["Couldn't delete locked"]);
  });
}, 60000);

test("real Git: a space in W/kit, whose config acts on W: the branch is W's, never the one kit names", async () => {
  for (const [args, name, detail, note] of [[["--detach"], "W", LOOSE, lost(1)], [["-b", "feat"], "feat", STAYS, keeps("feat")]]) {
    await inClone(async (clone, exec, git, add) => {
      const W = await add("W", ...args), kit = join(W, "kit");
      await git(W, "config", "-f", join(kit, "config"), "core.worktree", "..");
      await git(W, "commit", "-q", "--amend", "-am", "kit acts on W"); // still W's one commit
      const s = await looked(exec, kit), commit = await git(W, "rev-parse", "HEAD");
      expect(s.open(kit)).toMatchObject({ path: W, label: "main" }); // what its row says
      expect(await bothDialogs(s, s.open(kit))).toEqual(dialogs(W, name, detail, note, true));
      await s.view.ask("delete", s.open(kit), {});
      await s.view.act("delete", {});
      expect(await git(clone, "worktree", "list", "--porcelain")).not.toContain(`${W}\n`);
      expect(await git(clone, "for-each-ref", "--contains", commit, "--format=%(refname)")).toBe(name === "feat" ? "refs/heads/feat" : "");
    });
  }
}, 60000);
