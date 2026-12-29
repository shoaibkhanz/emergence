// The bulk delete dialog's checks, with stand-ins for Herdr's modules (mods/stand-ins.js): with real Git, in a folder
// whose committed files also make it a Git folder (shared/hostile_repo.py; Spaces doesn't list one, but an old list
// could), and in ordinary worktrees; and what it shows and sends for each answer (no Git, and nothing is deleted: exec
// and shared are stand-ins).
import { test, expect, mock, afterAll } from "bun:test";
import { dirname, join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { stand, count, NO_COUNT } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
import { plan } from "./lib.js";
const { default: WorktreeSweep } = await import("./main.js");
const { default: Spaces } = await import("../spaces-plus/main.js"); // it does what the dialog sends: a test may import both, a mod can't

// The stand-ins keep only text, and are one element. In this file, each element is its own: it keeps its calls, as
// [name, ...arguments], and does what when() and map() are given. A colour is its name.
const kit = { ...await import("gpui-kit") }, flat = { ...await import("gpui-base") };
const colors = new Proxy({}, { get: (_t, name) => String(name) });
let made = []; // every element, in order
function element() {
  const calls = [], el = new Proxy({ calls }, { get: (me, k) => (k === "calls" ? me.calls : (...a) => {
    calls.push([k, ...a]);
    if (k === "child" && typeof a[0] === "string") stand.said.push(a[0]);
    if (k === "when" && a[0]) a[1](el);
    if (k === "map") a[0](el);
    return el;
  }) });
  made = [...made, el];
  return el;
}
mock.module("gpui-kit", () => ({ ...kit, div: element, svg: element }));
mock.module("gpui-base", () => ({ ...flat, h_flex: element, v_flex: element }));
afterAll(() => { mock.module("gpui-kit", () => kit); mock.module("gpui-base", () => flat); });
// The last thing given to an element's `name` call, the element with an id, and the one with a text or an element in it.
const given = (el, name) => el.calls.findLast(([k]) => k === name)?.[1];
const withId = (id) => made.find((el) => given(el, "id") === id);
const around = (what) => made.find((el) => within(el).includes(what));

let sent;
// The dialog with `items` all ticked; `done` once its checks are.
function opened(items, exec) {
  const tasks = [], cx = { focus_handle: () => ({ focus() {} }), timer: { after() {}, every() {} }, notify() {}, spawn: (f) => tasks.push(f(cx)) };
  stand.herdr = { exec, props: () => ({ items, ticked: items.map((it) => it.key) }), shared: () => undefined, theme: () => colors,
    setShared: (key, value) => { if (key === "spaces.sweep") sent = value; } };
  const view = new WorktreeSweep();
  view.init({}, cx);
  return { view, done: Promise.all(tasks) };
}
const drawn = (view) => { stand.said.length = 0; made = []; view.render(); return [...stand.said]; };
const within = (el) => el.calls.flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : []));
const textOf = (el) => (typeof el === "string" ? el : within(el).map(textOf).filter(Boolean).join(" "));
// The tooltip of an element, or of the first one in it that has one.
const tipIn = (el) => (typeof el === "string" ? null : given(el, "tooltip") ?? within(el).map(tipIn).find(Boolean) ?? null);
// A row's state, name and its state's tooltip (the name has its own), as it's drawn (checkbox, name, tag, state, Open).
function rowOf(view, it, i) {
  made = [];
  const [, name, , state] = within(view.row(it, i, colors));
  return [textOf(state), textOf(name), tipIn(state)];
}
// Whether ↵ asks, whether the Delete… button does, and whether it's dimmed and not filled.
function tries(view) {
  const cx = { stop_propagation() {}, notify() {} };
  const asks = (go) => { view.asking = null; drawn(view); go(); const asked = view.asking !== null; view.asking = null; return asked; };
  const result = { enter: asks(() => view.key({ key: "enter" }, cx)), click: asks(() => given(withId("wb-ask"), "on_click")(null, cx)) };
  drawn(view);
  return { ...result, dimmed: given(withId("wb-ask"), "opacity") === 0.5 && given(withId("wb-ask"), "bg") !== "solid" };
}
const READY = { enter: true, click: true, dimmed: false }, WAITS = { enter: false, click: false, dimmed: true };
// What each delete button sends: [key, --force] for each removed, and the labels skipped.
function sends(view) {
  return Object.fromEntries(view.asking.list.filter(([, what]) => what !== "back").map(([, what]) => {
    view.press(what);
    return [what, { remove: sent.remove.map((it) => [it.key, it.force]), skip: sent.skip }];
  }));
}

const ON = { code: 0, stdout: "refs/heads/main\n", stderr: "" }, DETACHED = { code: 1, stdout: "", stderr: "" };

test("the folder's programs never run, and a failed check is skipped or said, never clean", async () => {
  let view, items;
  // Git refuses to read the branch there; `head` answers it, to see the commits check too.
  const check = (head) => async (kit, exec) => {
    items = [{ key: "k", on: null, path: `${kit}/refs`, label: "kit", branch: "main" }]; // not kit itself: Spaces' test says why
    const dialog = opened(items, async (cmd, args, o) => (head && args.includes("symbolic-ref") ? head : exec(cmd, args, o)));
    view = dialog.view;
    await dialog.done;
  };
  for (const ssh of [false, true]) {
    expect(await programsRun(check(), true, ssh)).toEqual({ ran: ["status", "rev-list"], refused: [] }); // they would, without the option
    for (const [head, refused] of [[null, ["symbolic-ref", "status"]], [ON, ["status", "rev-list"]]]) {
      expect(await programsRun(check(head), false, ssh)).toEqual({ ran: [], refused });
      expect([view.branches, view.counts, view.only]).toEqual([head ? { k: "main" } : {}, { k: null }, { k: null }]); // unknown is missing, never null (detached)
      expect(plan(items, view.ticked, view.counts, view.only, view.branches, false)).toEqual({ remove: [], skip: items });
    }
  }
}, 30000);

// ---- Real Git, in ordinary worktrees of the test's own clone ----

// Runs use(exec, git, add) there, and none of kit's programs may run. add(name, …) makes a worktree (commit() gives it a commit of its own).
async function inClone(use) {
  expect(await programsRun(async (kit, exec) => {
    const clone = dirname(kit);
    const git = async (cwd, ...args) => {
      const r = await exec("git", args, { cwd });
      if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const add = async (name, ...how) => {
      const path = join(dirname(clone), "home", name);
      await git(clone, "worktree", "add", "-q", ...how, path);
      return path;
    };
    await use(exec, git, add);
  })).toEqual({ ran: [], refused: [] });
}
const commit = (git, path) => git(path, "commit", "-q", "--allow-empty", "-m", `work in ${path}`); // its own: two alike in one second are the same commit
const listed = (path, branch) => ({ key: path.split("/").pop(), on: null, path, label: branch ?? "its folder", branch });

// All a dialog says and does with these ticked: its rows, [words, name, tooltip], the line, the question and the buttons.
function all(view, items) {
  const rows = items.map((it, i) => rowOf(view, it, i));
  const line = drawn(view).find((text) => /^\d+ ticked/.test(text));
  view.ask();
  const says = drawn(view);
  return { rows, line, question: says.find((text) => /^Delete \d+( worktrees?)?\?/.test(text)), asking: view.asking, sends: sends(view) };
}
async function settled(items, exec) {
  const { view, done } = opened(items, exec);
  await done;
  return all(view, items);
}
const CLEAN_BUTTONS = { list: [["Back", "back"], ["Delete 1", "delete"]], sel: 0 };
const plainly = (key) => ({ asking: CLEAN_BUTTONS, sends: { delete: { remove: [[key, false]], skip: [] } } });
// One that could lose work: only the red button and Back. `force`: it has changes, or couldn't be checked for them.
const permanently = (key, force) => ({ asking: { list: [["Delete permanently", "force"], ["Back", "back"]], sel: 1 }, sends: { force: { remove: [[key, force]], skip: [] } } });
const KEPT = { line: "1 ticked · 1 with commits only on its branch", question: "Delete 1 worktree? 1 has commits only on its branch, which keeps them. Its folder goes; its branch stays." };
const NOT_CHECKED = ["commits not checked", "Couldn't check for commits that are only here."];
const NEITHER = "Couldn't check for changes, or for commits that are only here.";
const LOST_ONE = "1 commit here is on no branch or remote: deleting leaves it behind.";

test("real Git: a saved branch that's now detached, with a commit of its own: it's on no branch, and nothing says one keeps it", async () => {
  await inClone(async (exec, git, add) => {
    const left = await add("left", "-b", "feat"), items = [listed(left, "feat")];
    await git(left, "switch", "-q", "--detach");
    await commit(git, left);
    expect(await git(left, "for-each-ref", "--contains", "HEAD")).toBe("");
    const shown = await settled(items, exec);
    expect(shown).toEqual({ rows: [["1 on no branch", "feat", LOST_ONE]], line: "1 ticked · 1 with commits on no branch",
      question: "Delete 1? It has commits on no branch.", ...permanently("left", false) });
    writeFileSync(join(left, "new.txt"), "new\n");
    expect(await settled(items, exec)).toEqual({ rows: [["1 change · 1 on no branch", "feat", LOST_ONE]], line: "1 ticked · 1 with commits on no branch · 1 with uncommitted changes",
      question: "Delete 1? It has commits on no branch. It has uncommitted changes.", ...permanently("left", true) });
  });
}, 60000);

test("real Git: the branch just read is the one that counts, whatever was saved; no such branch, or a HEAD outside refs/heads/", async () => {
  await inClone(async (exec, git, add) => {
    const joined = await add("joined", "--detach"), moved = await add("moved", "-b", "feat"), odd = await add("odd", "-b", "was");
    const orphan = await add("orphan", "--detach"), gone = await add("gone", "-b", "gone");
    await git(joined, "switch", "-q", "-c", "now");
    await git(moved, "switch", "-q", "-c", "other");
    await git(gone, "rm", "-rq", "."); // with files left, they'd be changes without the branch
    for (const path of [joined, moved, odd, orphan, gone]) await commit(git, path);
    const commits = [await git(orphan, "rev-parse", "HEAD"), await git(gone, "rev-parse", "HEAD")];
    await git(orphan, "switch", "-q", "--orphan", "new");
    await git(odd, "update-ref", "-d", "refs/heads/gone");
    for (const id of commits) expect(await git(odd, "for-each-ref", "--contains", id)).toBe("");
    await git(odd, "update-ref", "refs/odd/one", "HEAD");
    await git(odd, "symbolic-ref", "HEAD", "refs/odd/one");
    for (const [path, saved, name, tip] of [[joined, null, "its folder", "now"], [moved, "feat", "feat", "other"]]) {
      expect(await settled([listed(path, saved)], exec)).toEqual({ rows: [["1 not merged", name, `1 commit only on ${tip}: not pushed or merged.`]],
        ...KEPT, ...plainly(listed(path).key) });
    }
    for (const [path, saved] of [[orphan, "new"], [gone, "gone"], [odd, "was"]]) { // HEAD names a branch that doesn't exist, or isn't one
      expect(await settled([listed(path, saved)], exec)).toEqual({ rows: [[NOT_CHECKED[0], saved, NOT_CHECKED[1]]], line: "1 ticked · 1 not checked for commits",
        question: "Delete 1? It couldn't be checked for commits.", ...permanently(listed(path).key, false) });
    }
  });
}, 60000);

// Not an answer to "which branch": rejected, failed, odd or not a branch.
const NO_HEAD = [new Error("a machine away"), { code: 1 }, { code: null, stdout: "", stderr: "" }, { code: 128, stdout: "", stderr: "fatal" },
  { code: 1, stdout: "refs/heads/feat\n", stderr: "" }, { code: 1, stdout: "", stderr: "odd" }, { code: 0, stdout: "", stderr: "" },
  { code: 0, stdout: "refs/heads/a\nrefs/heads/b\n", stderr: "" }, { code: 0, stdout: "refs/remotes/origin/feat\n", stderr: "" }];
// exec, with `answer` (an Error: rejected) for the commands that have `word`.
const answering = (exec, word, answer) => async (cmd, args, o) => {
  if (!args.includes(word)) return exec(cmd, args, o);
  if (answer instanceof Error) throw answer;
  return answer;
};

test("real Git: an unknown branch: no commits check, neither kept nor lost, and nothing says branches stay", async () => {
  await inClone(async (exec, git, add) => {
    const feat = await add("feat", "-b", "feat"), loose = await add("loose", "--detach"), away = new Error("away");
    for (const path of [feat, loose]) await commit(git, path);
    for (const [path, saved] of [[feat, "feat"], [loose, null]]) {
      const items = [listed(path, saved)], { key, label } = items[0];
      for (const head of NO_HEAD) {
        const ran = [];
        const unknown = answering((cmd, args, o) => { ran.push(args.find((a) => ["status", "rev-list"].includes(a))); return exec(cmd, args, o); }, "symbolic-ref", head);
        expect([head, await settled(items, unknown)]).toEqual([head, { rows: [[NOT_CHECKED[0], label, NOT_CHECKED[1]]], line: "1 ticked · 1 not checked for commits",
          question: "Delete 1? It couldn't be checked for commits.", ...permanently(key, false) }]);
        expect(ran).toEqual(["status"]);
      }
      expect(await settled(items, answering(exec, "-C", away))).toEqual({ rows: [["couldn't check", label, NEITHER]], line: "1 ticked · 1 changed or unchecked · 1 not checked for commits",
        question: "Delete 1? It couldn't be checked for changes. It couldn't be checked for commits.", ...permanently(key, true) });
    }
  });
}, 60000);

test("real Git: two worktrees' reads can finish in either order: neither waits for the other, each one's are in order, and the end is the same", async () => {
  await inClone(async (exec, git, add) => {
    const left = await add("left", "-b", "feat"), joined = await add("joined", "--detach"), items = [listed(left, "feat"), listed(joined, null)];
    await git(left, "switch", "-q", "--detach");
    await git(joined, "switch", "-q", "-c", "now");
    for (const path of [left, joined]) await commit(git, path);
    const order = ["symbolic-ref", "status", "rev-list"];
    for (const slow of items) for (const command of order) {
      let answer;
      const last = new Promise((go) => { answer = go; }), ran = { left: [], joined: [] }, fast = items.find((it) => it !== slow);
      const { view, done } = opened(items, async (cmd, args, o) => {
        ran[args[args.indexOf("-C") + 1].split("/").pop()].push(order.find((c) => args.includes(c)));
        if (args.includes(slow.path) && args.includes(command)) await last;
        return exec(cmd, args, o);
      });
      await Bun.sleep(1);
      expect(ran).toEqual({ [fast.key]: order, [slow.key]: order.slice(0, order.indexOf(command) + 1) });
      expect([view.only[fast.key], view.only[slow.key]]).toEqual([1, undefined]);
      expect([command, tries(view)]).toEqual([command, WAITS]); // for every ticked one's last check, so for its first two
      view.ticked = new Set([fast.key]);
      expect([command, tries(view)]).toEqual([command, READY]); // never for an unticked one
      view.ticked = new Set([slow.key]);
      const line = { "symbolic-ref": "1 ticked · 1 with uncommitted changes", status: "1 ticked · 1 with uncommitted changes", "rev-list": "1 ticked" }[command];
      expect(drawn(view)).toContain(line); // not finished: as before
      expect([tries(view), rowOf(view, slow, 0)[0]]).toEqual([WAITS, "…"]);
      view.ticked = new Set(items.map((it) => it.key));
      answer();
      await done;
      expect(all(view, items)).toEqual({ rows: [["1 on no branch", "feat", LOST_ONE], ["1 not merged", "its folder", "1 commit only on now: not pushed or merged."]],
        line: "2 ticked · 1 with commits on no branch · 1 with commits only on its branch",
        question: "Delete 2? Delete skips 1: 1 with commits on no branch. 1 has commits only on its branch, which keeps them.",
        asking: { list: [["Delete all 2 permanently", "force"], ["Back", "back"], ["Delete the other 1", "delete"]], sel: 1 },
        sends: { force: { remove: [["left", false], ["joined", false]], skip: [] }, delete: { remove: [["joined", false]], skip: ["feat"] } } });
    }
  });
}, 60000);

// ---- With stand-ins for Git's answers ----

const FAILED = [new Error("a machine away"), ...NO_COUNT];
const CLEAN = { code: 0, stdout: "" }, CHANGED = { code: 0, stdout: " M f\n" }, BROKEN = { code: 128, stdout: "" };
// The dialog for `checks`, one item each: [status's answer, the commits check's, the branch read's] (an Error: rejected).
// The saved branch is never right.
function checked(checks) {
  const items = checks.map(([, , head = ON], i) => ({ key: `k${i}`, on: null, path: `/nowhere/${i}`, label: `w${i}`, branch: head === ON ? null : "saved" }));
  return opened(items, async (_cmd, args) => {
    const [status, only, head = ON] = checks[Number(args[args.indexOf("-C") + 1].split("/").pop())];
    const r = args.includes("symbolic-ref") ? head : args.includes("status") ? status : only;
    if (r instanceof Error) throw r;
    return r;
  });
}
// What it draws before and after ↵ asks.
async function shown(checks) {
  const { view, done } = checked(checks);
  await done;
  const list = drawn(view);
  view.ask();
  return { list, asking: drawn(view) };
}

test("the rows, the line under them and the question: known counts, commits on no branch, and how many checks failed", async () => {
  const known = await shown([[CLEAN, count(0)], [CLEAN, count(1)], [CLEAN, count(3)]]), HINT = "Space ticks, ↑/↓ move, O opens one to look, ↵ deletes the ticked.";
  for (const text of ["clean", "1 not merged", "3 not merged", "3 ticked · 2 with commits only on their branches", HINT]) expect(known.list).toContain(text);
  expect(known.list).not.toContain("commits not checked");
  expect(known.asking).toContain("Delete 3 worktrees? 2 have commits only on their branches, which keep them. Their folders go; their branches stay.");
  const loose = await shown([[CLEAN, count(1), DETACHED], [CHANGED, count(2), DETACHED], [CLEAN, count(1)]]);
  for (const text of ["1 on no branch", "1 change", "1 not merged", HINT,
    "3 ticked · 2 with commits on no branch · 1 with uncommitted changes · 1 with commits only on its branch"]) expect(loose.list).toContain(text);
  expect(loose.asking).toContain("Delete 3? Delete skips 2: 2 with commits on no branch, 1 with changes. 1 has commits only on its branch, which keeps them.");
  const unknown = await shown([[CLEAN, count(1), NO_HEAD[0]], [CLEAN, count(1)]]);
  for (const text of ["commits not checked", "1 not merged", HINT, "2 ticked · 1 not checked for commits · 1 with commits only on its branch"]) expect(unknown.list).toContain(text);
  expect(unknown.asking).toContain("Delete 2? Delete skips 1: 1 not checked for commits. 1 has commits only on its branch, which keeps them.");
  expect([...known.list, ...known.asking.filter((text) => !text.startsWith("Delete 3 worktrees?")), // only the question may say it, and only when each was read
    ...[loose, unknown].flatMap(({ list, asking }) => [...list, ...asking])].filter((text) => /branch(es)? stay/i.test(text))).toEqual([]);
  for (const r of FAILED) {
    const one = await shown([[CLEAN, r]]);
    for (const text of ["commits not checked", "1 ticked · 1 not checked for commits"]) expect(one.list).toContain(text);
    expect(one.list).not.toContain("clean");
    expect(one.asking).toContain("Delete 1? It couldn't be checked for commits.");
    const mixed = await shown([[CLEAN, r], [CLEAN, count(2)], [CLEAN, count(0)]]);
    for (const text of ["commits not checked", "2 not merged", "clean", "3 ticked · 1 not checked for commits · 1 with commits only on its branch"]) expect(mixed.list).toContain(text);
    expect(mixed.asking).toContain("Delete 3? Delete skips 1: 1 not checked for commits. 1 has commits only on its branch, which keeps them.");
    const both = await shown([[BROKEN, r], [CHANGED, r], [CLEAN, count(1)]]); // status failed too: its own words in the row
    for (const text of ["couldn't check", "1 change", "commits not checked", "1 not merged", "3 ticked · 2 changed or unchecked · 2 not checked for commits · 1 with commits only on its branch"]) expect(both.list).toContain(text);
    expect(both.asking).toContain("Delete 3? Delete skips 2: 2 changed or unchecked, 2 not checked for commits. 1 has commits only on its branch, which keeps them.");
  }
});

const NEVER = new Promise(() => {});

test("a row says its changes and its commits mark together, \"…\" for a check that hasn't ended, and \"clean\" only once both say so", async () => {
  const [FAIL, AWAY] = [NO_COUNT[0], FAILED[0]], merged = (n) => [`${n} not merged`, `${n} commit${n === 1 ? "" : "s"} only on main: not pushed or merged.`];
  const rows = [[[NEVER, count(0)], "…"], [[CLEAN, NEVER], "…"], [[CLEAN, NEVER, DETACHED], "…"], [[CLEAN, count(0), NEVER], "…"],
    [[CLEAN, count(0)], "clean"], [[CLEAN, count(0), DETACHED], "clean"], [[CLEAN, count(2)], ...merged(2)], [[CLEAN, count(1), DETACHED], "1 on no branch", LOST_ONE],
    ...[FAIL, AWAY].flatMap((r) => [[[CLEAN, r], ...NOT_CHECKED], [[CLEAN, count(1), r], ...NOT_CHECKED]])];
  for (const [checks, words, tip] of rows) for (const [status, changes] of [[CLEAN], [CHANGED, "1 change"], [BROKEN, "couldn't check"], [AWAY, "couldn't check"]]) {
    const [was, ...rest] = checks, { view } = checked([[was === CLEAN ? status : was, ...rest]]), item = { key: "k0", label: "w0" };
    await Bun.sleep(1);
    // With changes, "clean" goes, but an unfinished commits check's "…" stays beside them: the row never looks finished
    // before it is. An unfinished branch read or status is always "…" alone.
    const waits = was === NEVER || rest[1] === NEVER, neither = changes === "couldn't check" && words === NOT_CHECKED[0]; // neither check worked: one short state, in red
    const all = neither ? changes : changes && !waits ? [changes, ...(words === "clean" ? [] : [words])].join(" · ") : words;
    expect([checks, changes, rowOf(view, item, 0)]).toEqual([checks, changes, [all, "w0", neither ? NEITHER : tip ?? null]]);
    if (all.includes("…")) expect([checks, changes, given(around("…"), "text_color")]).toEqual([checks, changes, "dim"]);
    const dots = made.filter((el) => given(el, "rounded") === 3 && given(el, "size") === 6).map((el) => [given(el, "bg"), given(around(el), "text_color")]);
    expect(dots).toEqual([...(changes && !waits ? [["blocked", "blocked"]] : []), ...(tip && !neither ? [["working", "muted"]] : [])]);
    expect(made.filter((el) => given(el, "tooltip")).map(textOf)).toEqual([...(tip !== undefined ? [all.split(" · ").at(-1)] : []), "w0"]); // only the mark, or "couldn't check" alone, and the name have a tooltip
  }
});

test("in a row, a long name is cut off first, with an ellipsis: its state never is", async () => {
  const { view, done } = checked([[CHANGED, count(1), DETACHED]]);
  await done;
  rowOf(view, { key: "k0", label: "w0" }, 0);
  expect(around("w0").calls.filter(([k]) => /flex|w$|truncate|overflow/.test(k))).toEqual([["flex_shrink", 1], ["min_w", 0], ["truncate"]]);
  for (let el = around("1 change"); el !== withId("ws-0"); el = around(el)) {
    expect(el.calls.filter(([k]) => /^(w|max_w|min_w|size|truncate|overflow_\w+|text_ellipsis|flex_(1|auto|initial|shrink\w*))$/.test(k))).toEqual([]);
    if (around(el) === withId("ws-0")) expect(el.calls).toContainEqual(["flex_none"]);
  }
});

test("a row's name has a tooltip with its whole name and path, and a click on the name still ticks the row", async () => {
  const { view, done } = checked([[CLEAN, count(0)]]), [item] = stand.herdr.props().items, cx = { stop_propagation() {}, notify() {} };
  await done;
  made = [];
  view.row(item, 0, colors);
  const name = around("w0");
  expect([given(name, "id"), given(name, "tooltip")]).toEqual(["wn-0", "w0\n/nowhere/0"]);
  expect(name.calls.filter(([k]) => /^on_|^occlude|^block_mouse/.test(k))).toEqual([]); // nothing on the name takes the click: it's the row's
  given(withId("ws-0"), "on_click")({ click_count: 1 }, cx);
  expect([view.ticked.has("k0"), view.cur]).toEqual([false, 0]);
  given(withId("ws-0"), "on_click")({ click_count: 2 }, cx); // a row takes every click, as before
  expect(view.ticked.has("k0")).toBe(true);
});

test("the instructions at the top are at least one line tall and can wrap: never a fixed height, never cut off", async () => {
  const { view, done } = checked([[CLEAN, count(0)]]);
  await done;
  drawn(view);
  const hint = around("Space ticks, ↑/↓ move, O opens one to look, ↵ deletes the ticked.");
  expect(hint.calls.filter(([k]) => k !== "child")).toEqual([["min_h", 18], ["flex_none"], ["text_size", 12], ["text_color", "muted"]]);
});

test("↵ and Delete… wait for each ticked worktree's `status` and commits check, however they end, and never for an unticked one's", async () => {
  const ends = { "symbolic-ref": [ON, DETACHED, { code: 128, stdout: "", stderr: "fatal" }, FAILED[0]], status: [CLEAN, CHANGED, BROKEN, FAILED[0]], "rev-list": [count(0), count(1), ...FAILED] };
  for (const [at, command] of [[2, "symbolic-ref"], [0, "status"], [1, "rev-list"]]) for (const end of ends[command]) {
    let answer, fail;
    const late = new Promise((go, no) => { answer = go; fail = no; }), slow = [CLEAN, count(0), ON].with(at, late), { view, done } = checked([[CLEAN, count(0)], slow]);
    await Bun.sleep(0);
    const waits = [[["k0", "k1"], WAITS], [["k1"], WAITS], [["k0"], READY], [[], WAITS]];
    for (const [ticked, expected] of waits) {
      view.ticked = new Set(ticked);
      expect([command, ticked, tries(view)]).toEqual([command, ticked, expected]);
      expect(drawn(view).filter((text) => /branch(es)? stay/i.test(text))).toEqual([]);
    }
    if (end instanceof Error) fail(end);
    else answer(end);
    await done;
    for (const ticked of [["k0", "k1"], ["k1"], ["k0"]]) {
      view.ticked = new Set(ticked);
      expect([command, end, ticked, tries(view)]).toEqual([command, end, ticked, READY]); // never stuck
    }
  }
  const { view, done } = checked([[CLEAN, count(0)]]);
  await done;
  for (const one of ["counts", "only"]) expect([one, tries(Object.assign(Object.create(view), { [one]: {} }))]).toEqual([one, WAITS]); // each by itself, whatever order they run in
});

test("every read runs on the worktree's own machine, and so will its delete", async () => {
  const ran = [], answers = { "symbolic-ref": DETACHED, status: CLEAN, "rev-list": count(0) }; // nothing to lose: both buttons remove it
  const { view, done } = opened([{ key: "k", on: "box", path: "/nowhere/w", label: "w", branch: null }], async (_cmd, args, options) => {
    const word = Object.keys(answers).find((w) => args.includes(w));
    ran.push([word, options.on]);
    return answers[word];
  });
  await done;
  expect(ran).toEqual([["symbolic-ref", "box"], ["status", "box"], ["rev-list", "box"]]);
  for (const what of ["delete", "force"]) {
    view.press(what);
    expect(sent.remove.map((it) => [it.path, it.on])).toEqual([["/nowhere/w", "box"]]);
  }
});

test("every read starts with the option that keeps Git out of a folder's own Git files, and an unknown branch is missing, never detached", async () => {
  const answers = { "symbolic-ref": ON, status: CLEAN, "rev-list": count(0) }, words = Object.keys(answers), ran = [];
  const one = [{ key: "k", on: null, path: "/nowhere/w", label: "w", branch: null }];
  await opened(one, async (_cmd, args) => {
    const word = words.find((w) => args.includes(w));
    ran.push([...args.slice(0, 2), word]);
    return answers[word];
  }).done;
  expect(ran).toEqual(words.map((word) => ["-c", "safe.bareRepository=explicit", word]));
  const { view, done } = opened(one, async (_cmd, args) => (args.includes("symbolic-ref") ? { code: 128, stdout: "", stderr: "fatal" } : CLEAN));
  await done;
  expect([view.branches, view.only]).toEqual([{}, { k: null }]); // null would say that it's detached
});

// The stand-ins can't lay anything out, so these two hold the calls that decide it: what's drawn is checked by hand.
test("the line and the question are at least two lines tall and grow, so no words are cut off, and the list gives up the room", async () => {
  const { view, done } = checked([[CLEAN, count(1), DETACHED], [CHANGED, count(1)]]);
  await done;
  for (const [says, color] of [[/^2 ticked/, "muted"], [/^Delete 2\?/, "blocked"]]) {
    const words = drawn(view).find((text) => says.test(text)), box = around(words), foot = around(box), root = withId("worktree-sweep");
    expect(box.calls).toEqual([["min_h", 32], ["flex_none"], ["text_size", 12], ["line_height", "16px"], ["text_color", color], ["child", words]]);
    expect(foot.calls.filter(([k]) => k !== "child")).toEqual([["flex_none"], ["gap", 10]]);
    expect(root.calls.filter(([k]) => /^(h|max_h|truncate|whitespace_\w+|overflow_\w+|text_ellipsis)$/.test(k))).toEqual([["max_h", 900]]);
    for (const el of [withId("ws-list"), around(withId("ws-list"))]) expect(el.calls.filter(([k]) => /^(h|flex_\w+|min_h)$/.test(k))).toEqual([["flex_1"], ["min_h", 0]]);
    expect([within(root).at(-1) === foot, within(root).at(-2) === around(withId("ws-list"))]).toEqual([true, true]);
    view.ask();
  }
});

test("the buttons wrap when they don't fit: the red one first and always at the left, the others always together at the right", async () => {
  // The group's own left margin takes the spare room, so nothing else can push the red one to the right.
  const BESIDE = [["flex_none"], ["ml_auto"], ["gap", 8]], WRAPS = [["flex_wrap"], ["gap", 8]], changed = [CHANGED, count(0)], clean = [CLEAN, count(0)];
  for (const [checks, red, together] of [[[changed, clean], "Delete all 2 permanently", ["Back ↵", "Delete the other 1"]],
    [[changed], "Delete permanently", ["Back ↵"]], [[clean], null, ["Back ↵", "Delete 1"]]]) {
    const { view, done } = checked(checks);
    await done;
    for (const [first, labels] of [[null, ["Cancel", `Delete ${checks.length}… ↵`]], [red, together]]) {
      drawn(view);
      const group = around(withId(first ? "wb1" : view.asking ? "wb0" : "wb-ask")), row = around(group), kept = (el) => el.calls.filter(([k]) => !/^child/.test(k));
      expect([kept(row), kept(group)]).toEqual([WRAPS, BESIDE]);
      expect([within(row).map(textOf), within(group).map(textOf)]).toEqual([[...(first ? [first] : []), labels.join(" ")], labels]);
      view.ask();
    }
  }
});

test("a double-click never confirms a delete: each of the question's buttons ignores a click counted above 1; a first, late or uncounted click works", async () => {
  const changed = [CHANGED, count(0)], clean = [CLEAN, count(0)], cx = { stop_propagation() {}, notify() {} };
  for (const checks of [[changed, clean], [changed], [clean]]) { // three buttons; the red one and Back; Back and Delete
    const { view, done } = checked(checks), { items } = stand.herdr.props();
    let closed = 0;
    stand.herdr.closeOverlay = () => { closed += 1; };
    await done;
    // A click on the button with `id` -> whether a question is open, what was sent to delete, and how often the dialog closed.
    const click = (id, event) => {
      drawn(view);
      sent = undefined;
      closed = 0;
      given(withId(id), "on_click")(event, cx);
      return { asking: view.asking !== null, sent: sent?.remove.map((it) => [it.key, it.force]) ?? null, closed };
    };
    const ASKS = { asking: true, sent: null, closed: 0 }, ONCE = { click_count: 1 };
    expect(click("wb-ask", ONCE)).toEqual(ASKS);
    for (const [i, [, what]] of view.asking.list.entries()) {
      const does = what === "back" ? { asking: false, sent: null, closed: 0 }
        : { asking: true, sent: plan(items, view.ticked, view.counts, view.only, view.branches, what === "force").remove.map((it) => [it.key, it.force]), closed: 1 };
      // No count, or 0: a click that isn't the mouse's, such as a key's or a screen reader's.
      for (const late of [ONCE, { click_count: 0 }, {}, null]) {
        view.asking = null;
        expect(click("wb-ask", ONCE)).toEqual(ASKS); // Delete… turns into the question's buttons, under the pointer
        for (const n of [2, 3, 9]) expect([what, n, click(`wb${i}`, { click_count: n })]).toEqual([what, n, ASKS]); // the rest of a double-click: nothing
        expect([what, late, click(`wb${i}`, late)]).toEqual([what, late, does]); // a new click is a choice
      }
    }
    // Only the question's buttons: the list's still take every click, and the keys are as they were (a second ↵ is Back).
    view.asking = null;
    expect(click("wb-ask", { click_count: 2 })).toEqual(ASKS);
    view.asking = null;
    expect(click("wb-cancel", { click_count: 2 })).toEqual({ asking: false, sent: null, closed: 1 });
    for (const asking of [true, false]) {
      view.key({ key: "enter" }, cx);
      expect([view.asking !== null, sent]).toEqual([asking, undefined]);
    }
  }
});

test("the question is red for each kind of risk, and muted for none; the line under the list never changes", async () => {
  const OK = [CLEAN, count(0)], safe = [[OK], [[CLEAN, count(3)]], [[CLEAN, count(0), DETACHED]], [OK, [CLEAN, count(3)]]];
  const risks = [[CHANGED, count(0)], [BROKEN, count(0)], [FAILED[0], count(0)], [CLEAN, NO_COUNT[0]], [CLEAN, FAILED[0]], [CLEAN, count(0), NO_HEAD[0]], [CLEAN, count(1), DETACHED], [CHANGED, count(1), DETACHED]];
  for (const [color, cases] of [["muted", safe], ["blocked", risks.flatMap((risk) => [[risk], [OK, risk]])]]) for (const checks of cases) {
    const { view, done } = checked(checks);
    await done;
    const line = around(drawn(view).find((text) => /^\d ticked/.test(text)));
    expect([checks, given(line, "text_color")]).toEqual([checks, "muted"]);
    view.ask();
    expect([checks, given(around(drawn(view).find((text) => /^Delete \d( worktrees?)?\?/.test(text))), "text_color")]).toEqual([checks, color]);
  }
});

// The buttons and the selected one, then what each delete button sends, once every check has ended.
async function outcome(checks) {
  const { view, done } = checked(checks);
  await done;
  view.ask();
  return { asking: view.asking, sends: sends(view) };
}

test("beside one with nothing to lose, for every set of answers: Delete skips a worktree that could lose work, the red button removes both, and --force is only for changes", async () => {
  const safe = { asking: { list: [["Back", "back"], ["Delete 2", "delete"]], sel: 0 }, sends: { delete: { remove: [["k0", false], ["k1", false]], skip: [] } } };
  const skips = (force) => ({ asking: { list: [["Delete all 2 permanently", "force"], ["Back", "back"], ["Delete the other 1", "delete"]], sel: 1 },
    sends: { force: { remove: [["k0", false], ["k1", force]], skip: [] }, delete: { remove: [["k0", false]], skip: ["w1"] } } });
  const commits = [[count(0), 0], [count(1), 1], [count(3), 3], [FAILED[0], null], [FAILED[1], null]];
  for (const status of [CLEAN, CHANGED, BROKEN]) for (const [only, n] of commits) for (const head of [ON, DETACHED, NO_HEAD[0], NO_HEAD[3]]) {
    // Changes, or a failed `status`; a failed commits check; an unknown branch (its commits aren't checked); detached with commits.
    const force = status !== CLEAN, risk = force || n === null || ![ON, DETACHED].includes(head) || (head === DETACHED && n > 0);
    expect([status, only, head, await outcome([[CLEAN, count(0)], [status, only, head]])]).toEqual([status, only, head, risk ? skips(force) : safe]);
  }
});

test("when every ticked worktree could lose work, there's only the red button and Back, also when none has changes: a clean one goes without --force", async () => {
  const red = (label, ...remove) => ({ asking: { list: [[label, "force"], ["Back", "back"]], sel: 1 }, sends: { force: { remove, skip: [] } } });
  for (const lost of [[CLEAN, count(2), DETACHED], [CLEAN, FAILED[1]], [CLEAN, count(0), NO_HEAD[3]]]) {
    expect([lost, await outcome([lost])]).toEqual([lost, red("Delete permanently", ["k0", false])]);
    expect([lost, await outcome([lost, lost])]).toEqual([lost, red("Delete all 2 permanently", ["k0", false], ["k1", false])]);
    expect([lost, await outcome([lost, [CHANGED, count(0)], [BROKEN, count(0)]])]).toEqual([lost, red("Delete all 3 permanently", ["k0", false], ["k1", true], ["k2", true])]);
  }
});

test("a check that's somehow missing when a button is pressed counts as one that could lose work: Delete leaves that worktree", async () => {
  const { view, done } = checked([[CLEAN, count(0)], [CLEAN, count(0)]]);
  await done;
  for (const one of ["counts", "only", "branches"]) {
    const odd = Object.assign(Object.create(view), { [one]: { k0: view[one].k0 } }); // k1's is gone
    odd.press("delete");
    expect([one, sent.remove.map((it) => it.key), sent.skip]).toEqual([one, ["k0"], ["w1"]]);
    odd.press("force");
    expect([one, sent.remove.map((it) => [it.key, it.force]), sent.skip]).toEqual([one, [["k0", false], ["k1", one === "counts"]], []]);
  }
});

// ---- What Spaces does with what a button sent ----

// Spaces' own code, with `exec` for its Git -> the Git commands it ran, and its notices.
async function swept(exec = async () => ({ code: 0, stdout: "", stderr: "" })) {
  const ran = [], notices = [];
  Object.assign(stand.herdr, { notify: (n) => notices.push(n), shared: (key) => (key === "spaces.sweep" ? sent : undefined),
    exec: async (cmd, args, o) => { ran.push([cmd, ...args]); return exec(cmd, args, o); } });
  await Object.assign(Object.create(Spaces.prototype), { git: {}, pending: new Set(), refreshing: true }).sweep({});
  return { ran, notices };
}
const removal = (path, force) => ["git", "-C", path, "worktree", "remove", ...(force ? ["--force"] : []), path];

test("Spaces does only what a button sent: it never removes a worktree that Delete skipped, forces only the changed ones, and says which it skipped", async () => {
  // Nothing to lose: 0, 6 (detached, no commits) and 7 (its branch keeps its commits). Could lose work: changes, a failed
  // `status`, a failed commits check, an unknown branch, and detached with commits.
  const checks = [[CLEAN, count(0)], [CHANGED, count(0)], [BROKEN, count(0)], [CLEAN, FAILED[1]], [CLEAN, count(0), NO_HEAD[3]], [CLEAN, count(2), DETACHED], [CLEAN, count(0), DETACHED], [CLEAN, count(2)]];
  const { view, done } = checked(checks), removes = (...which) => which.map(([i, force]) => removal(`/nowhere/${i}`, force));
  await done;
  view.ask();
  expect(view.asking.list.map(([label]) => label)).toEqual(["Delete all 8 permanently", "Back", "Delete the other 3"]);
  view.press("delete");
  expect(await swept()).toEqual({ ran: removes([0], [6], [7]), notices: [{ title: "Deleted 3 worktrees", body: "Skipped 5 that could lose work: w1, w2, w3, w4, w5.", level: "warning" }] });
  view.press("force");
  expect(await swept()).toEqual({ ran: removes([0], [1, true], [2, true], [3], [4], [5], [6], [7]), notices: [{ title: "Deleted 8 worktrees", body: "", level: "success" }] });
  expect(await swept()).toEqual({ ran: [], notices: [] }); // once: what was sent is gone
});

test("Spaces ignores a plan older than 10 s, and does one that's a little younger", async () => {
  const plan = (age) => ({ at: Date.now() - age, remove: [{ key: "k", on: null, path: "/nowhere/old", label: "old", force: false }], skip: [] });
  sent = plan(11000);
  expect(await swept()).toEqual({ ran: [], notices: [] });
  expect(sent).not.toBeNull(); // not even taken
  sent = plan(9000);
  expect((await swept()).ran).toEqual([removal("/nowhere/old")]);
});

test("real Git: Delete removes only the worktrees with nothing to lose, and the others keep their commits and files; then the red button removes them, with --force only for the changed one", async () => {
  await inClone(async (exec, git, add) => {
    const paths = { kept: await add("kept", "-b", "kept"), loose: await add("loose", "--detach"), lost: await add("lost", "--detach"), changed: await add("changed", "-b", "changed"), orphan: await add("orphan", "--detach") };
    const { kept, loose, lost, changed, orphan } = paths, clone = join(dirname(dirname(kept)), "clone"), at = {};
    for (const name of ["kept", "lost", "changed", "orphan"]) {
      await commit(git, paths[name]);
      at[name] = await git(paths[name], "rev-parse", "HEAD");
    }
    await git(orphan, "switch", "-q", "--orphan", "new"); // HEAD names a branch that doesn't exist: its commit is on no branch
    writeFileSync(join(changed, "new.txt"), "new\n");
    const items = [listed(kept, "kept"), listed(loose, null), listed(lost, null), listed(changed, "changed"), listed(orphan, "new")];
    const left = async () => (await git(clone, "worktree", "list", "--porcelain")).split("\n").filter((line) => line.startsWith("worktree ")).map((line) => line.split("/").pop()).sort();
    const refs = (commit) => git(clone, "for-each-ref", "--contains", commit, "--format=%(refname)");
    const asked = async (ticked) => {
      const { view, done } = opened(ticked, exec);
      await done;
      view.ask();
      return view;
    };
    const first = await asked(items);
    expect(first.asking.list.map(([label]) => label)).toEqual(["Delete all 5 permanently", "Back", "Delete the other 2"]);
    first.press("delete");
    expect(await swept(exec)).toEqual({ ran: [removal(kept), removal(loose)],
      notices: [{ title: "Deleted 2 worktrees", body: "Skipped 3 that could lose work: its folder, changed, new.", level: "warning" }] });
    expect(await left()).toEqual(["changed", "clone", "lost", "orphan"]);
    // A branch, its own worktree's HEAD, or (the orphan's) its worktree's log still has each commit.
    expect([await refs(at.kept), await refs(at.changed), await git(lost, "rev-parse", "HEAD"), await git(changed, "status", "--porcelain")])
      .toEqual(["refs/heads/kept", "refs/heads/changed", at.lost, "?? new.txt"]);
    expect(readFileSync(join(clone, ".git", "worktrees", "orphan", "logs", "HEAD"), "utf8")).toContain(at.orphan);
    const rest = await asked(items.slice(2));
    expect(rest.asking.list.map(([label]) => label)).toEqual(["Delete all 3 permanently", "Back"]);
    rest.press("force");
    expect(await swept(exec)).toEqual({ ran: [removal(lost), removal(changed, true), removal(orphan)], notices: [{ title: "Deleted 3 worktrees", body: "", level: "success" }] });
    expect([await left(), await refs(at.lost), await refs(at.orphan), await refs(at.changed)]).toEqual([["clone"], "", "", "refs/heads/changed"]); // as the question said
  });
}, 60000);

test("sizes come after the dialog is drawn, a few at a time, and stop when it closes; the button for the safe ones says what it frees", async () => {
  const { view, done } = checked([[CLEAN, count(0)], [CHANGED, count(0)]]);
  await done;
  const items = stand.herdr.props().items, answer = stand.herdr.exec, ran = [];
  stand.herdr.exec = async (cmd, args, o) => (cmd === "du" ? (ran.push(args.at(-1)), { code: 0, stdout: "831000\tx\n" }) : answer(cmd, args, o));
  expect(drawn(view)).not.toContain("851 MB");
  await view.measure({ notify() {} });
  expect(ran).toEqual(items.map((it) => it.path));
  const list = drawn(view);
  expect([list.indexOf("Nothing would be lost") < list.indexOf("w0"), list.indexOf("w0") < list.indexOf("Has work that is only here"),
    list.indexOf("Has work that is only here") < list.indexOf("w1")]).toEqual([true, true, true]);
  view.ask();
  expect(drawn(view)).toContain("Delete the other 1, free 851 MB");
  view.sizes = {};
  view.closed = true;
  await view.measure({ notify() {} });
  expect(ran.length).toBe(2);
});
