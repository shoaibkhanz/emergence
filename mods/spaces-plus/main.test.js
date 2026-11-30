// Spaces drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
const { default: Spaces } = await import("./main.js");

let px;
beforeEach(() => {
  stand.bars = [];
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px } }] }), theme: () => colors, spaces: () => [],
    shared: () => undefined, setShared() {}, settings: () => ({ zoom: 1.2 }), window: () => null };
});
function draw(width) {
  px = width;
  stand.bars = [];
  const view = Object.create(Spaces.prototype);
  Object.assign(view, { kb: { tick() {} }, fh: { is_focused: () => false }, list: {}, foldedSpaces: new Set(), grouped: () => [], shareCursor() {} });
  view.render({});
  return stand.bars;
}

test("the list's scrollbar shows at any width: there are no narrow sizes left without one", () => {
  for (const width of [268, 48, 20]) expect(draw(width)).toEqual(["spaces-list"]);
});

// The rows, drawn by the real render() and grouped(), each colour its own name. shop is a repo with a worktree in a
// space (checkout) and one in none (feat/tax); hotfix is a worktree whose main checkout isn't open; notes isn't a repo;
// fresh isn't known yet; api is a repo on another machine.
const key = (folder, on = null) => JSON.stringify([on, folder]);
const SHOP = key("/r/shop/.git"), TAX = key("/w/tax");
const IDS = ["shop", "checkout", "hotfix", "notes", "fresh", "api"];
let saved, writes, ran, opened, list, view, cx;
beforeEach(() => {
  px = 268;
  saved = {};
  writes = [];
  ran = [];
  opened = [];
  list = IDS.map((id) => ({ id, name: id, folder: `/r/${id}`, machine: id === "api" ? "box" : undefined, active: id === "shop", status: "idle", tabs: [] }));
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  Object.assign(stand.herdr, {
    panes: () => [], machines: () => [{ name: "box", layout: "ready" }],
    theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => list, hc: async () => ({}), nextCommand: () => new Promise(() => {}),
    shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; writes.push(k); }, run: (...a) => { ran.push(a); }, openOverlay: (o) => { opened.push(o); },
  });
  cx = Object.assign(initCx(), { stopped: 0, stop_propagation: () => { cx.stopped++; } });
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
const inside = (el) => (typeof el === "string" ? [] : el.calls.flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])));
const all = (el) => [el, ...inside(el).flatMap(all)];
const byId = (el, id) => all(el).find((e) => val(e, "id") === id);
const saying = (el, text) => all(el).find((e) => inside(e).includes(text));
const icon = (el) => (typeof el !== "string" && el.calls[0][0] === "svg" ? el.calls[0][1] : null);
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

// What says how wide a part may be: every such call, with what it was given (true: nothing).
const sizing = (el) => Object.fromEntries((el?.calls ?? []).filter(([k]) => /^(flex_|w$|w_|min_w|max_w|truncate$)/.test(String(k))).map(([k, a = true]) => [k, a]));
const FIXED = { flex_none: true }, STATUS = { w: 14, flex_none: true };
// A space row's parts: its slot, its icon, the name and note in one part, then what's at its end (arrows, count, status),
// each only if drawn.
const split = (id) => {
  const [, , group, ...end] = inside(line(row(id)));
  return { group, note: inside(group)[1], end };
};
const ahead = (id, up, down) => Object.assign(view.git[key(`/r/${id}`)], { ahead: up, behind: down });

test("the name and note share a part that grows from nothing and can shrink to nothing, so it gives way before the rest", () => {
  const check = (id, texts) => {
    const { group } = split(id);
    expect([id, sizing(group), group.calls[0], val(group, "gap"), calls(group, "items_center").length]).toEqual([id, { flex_1: true, min_w: 0 }, ["h_flex"], 8, 1]);
    expect(inside(group).map(parts)).toEqual(texts);
  };
  check("shop", [["shop"], ["spike"]]);
  check("hotfix", [["hotfix"], ["billing · fix/totals"]]);
  view.foldedSpaces.add("shop");
  check("shop", [["shop"], ["spike"]]);
});

test("a long name can shrink to nothing, is cut with an ellipsis, and is still at most 150 px", () => {
  const long = "a-name-that-is-much-too-long-for-any-row-in-the-sidebar";
  list = list.map((s) => ({ ...s, name: long }));
  const check = (id) => {
    const { group } = split(id);
    expect([id, sizing(saying(group, long))]).toEqual([id, { flex_shrink: 1, min_w: 0, max_w: 150, truncate: true }]);
  };
  for (const id of IDS) check(id);
  view.foldedSpaces.add("shop");
  check("shop");
});

test("the note takes the spare space beside the name, at the right, and gives way first: to nothing, cut with an ellipsis", () => {
  for (const [id, text] of [["shop", "spike"], ["hotfix", "billing · fix/totals"], ["api", "payments-api"]]) {
    const { note } = split(id);
    expect([id, sizing(note), calls(note, "justify_end").length]).toEqual([id, { flex_1: true, min_w: 0 }, 1]);
    expect([parts(note), sizing(saying(note, text))]).toEqual([[text], { min_w: 0, truncate: true }]);
  }
});

test("with no note, or no Git details, the name's part still takes the spare space, so the status is at the far right", () => {
  for (const id of ["checkout", "notes", "fresh"]) {
    const { group, end } = split(id);
    expect([id, parts(group), sizing(group)]).toEqual([id, [id], { flex_1: true, min_w: 0 }]);
    expect(inside(group).map((e) => sizing(e).flex_1)).toEqual([undefined]); // only the name, which doesn't grow
    expect(end.map(sizing)).toEqual([STATUS]);
  }
});

test("↑ and ↓ are a part of their own that never shrinks, drawn only when there's one to show", () => {
  for (const id of ["shop", "checkout"]) { // with a note and without
    for (const [up, down, shown] of [[12, 12, ["↑12", "↓12"]], [3, 0, ["↑3"]], [0, 4, ["↓4"]]]) {
      ahead(id, up, down);
      const { group, end } = split(id);
      expect([id, parts(group).filter((s) => /[↑↓]/.test(s)), end.length, parts(end[0])]).toEqual([id, [], 2, shown]);
      expect([sizing(end[0]), val(end[0], "gap"), val(end[0], "text_size"), inside(end[0]).map(sizing)]).toEqual([FIXED, 5, 12, shown.map(() => FIXED)]);
    }
    ahead(id, 0, 0);
    expect([id, split(id).end.length]).toEqual([id, 1]); // only the status
  }
});

test("after the name and note's part come the arrows, the count and the status, and the arrows and status never shrink", () => {
  view.foldedSpaces.add("shop");
  for (const [state, mark] of [["blocked", []], ["working", [HERDRS("spinner")]], ["done", [HERDRS("check")]], ["idle", []]]) {
    list = list.map((s) => ({ ...s, status: state }));
    const { group, end } = split("shop");
    expect([group, ...end].map(parts)).toEqual([["shop", "spike"], ["↑1", "↓2"], ["2 worktrees"], mark]);
    expect([end[0], end[2]].map(sizing)).toEqual([FIXED, STATUS]);
    expect(inside(end[2]).length).toBe(state === "idle" ? 0 : 1);
  }
});

test("a folded repo's count can shrink to nothing, is cut with an ellipsis, and never grows", () => {
  view.foldedSpaces.add("shop");
  const count = saying(row("shop"), "2 worktrees");
  expect([sizing(count), val(count, "text_size"), val(count, "text_color")]).toEqual([{ flex_shrink: 1, min_w: 0, truncate: true }, 12, "dim"]);
});
