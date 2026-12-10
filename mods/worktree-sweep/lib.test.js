import { test, expect } from "bun:test";
import { step, tick, plan, tally, question, choices, onlyHereArgs, commitsMark } from "./lib.js";
import * as sweep from "./lib.js";
import * as spaces from "../spaces-plus/lib.js";
import { headOf as sharedHead } from "../../shared/git-read.js"; // Spaces' headOf (shared/git-read.js since the n/o/r keys)
import { count, NO_COUNT } from "../stand-ins.js";

const items = [{ key: "a", label: "a" }, { key: "b", label: "b" }, { key: "c", label: "c" }, { key: "d", label: "d" }];
const counts = { a: 0, b: 3, c: null }; // c: git couldn't tell; d: not known yet

test("step: ←/→ stop at the ends, Tab wraps", () => {
  expect(step(1, "left", 3)).toBe(0);
  expect(step(0, "left", 3)).toBe(0);
  expect(step(2, "right", 3)).toBe(2);
  expect(step(2, "tab", 3)).toBe(0);
  expect(step(1, "up", 3)).toBe(1);
});

test("tick: a new set with the key flipped, the old one untouched", () => {
  const one = new Set(["a"]);
  expect([...tick(one, "b")]).toEqual(["a", "b"]);
  expect([...tick(one, "a")]).toEqual([]);
  expect([...one]).toEqual(["a"]);
});

test("plan: Delete removes only those with nothing to lose; the red choice removes all, with --force only for changed or unknown ones", () => {
  const all = new Set(["a", "b", "c", "d"]), NONE = { a: 0, b: 0, c: 0, d: 0 }, ON = { a: "w", b: "w", c: "w", d: "w" }, plain = (it) => ({ ...it, force: false });
  expect(plan(items, all, counts, NONE, ON, false)).toEqual({ remove: [plain(items[0])], skip: [items[1], items[2], items[3]] });
  expect(plan(items, all, counts, NONE, ON, true)).toEqual({
    remove: [plain(items[0]), { ...items[1], force: true }, { ...items[2], force: true }, { ...items[3], force: true }], skip: [] });
  expect(plan(items, new Set(["b"]), counts, NONE, ON, false)).toEqual({ remove: [], skip: [items[1]] });
  // No changes, but b's commits could be lost: its check failed; its check, or its branch read, is missing or odd; or
  // it's detached with commits. Delete skips it; the red choice removes it plainly, as it has no changes.
  const lose = [[{ ...NONE, b: null }, ON], [{ a: 0, c: 0, d: 0 }, ON], [{ ...NONE, b: NaN }, ON], [{ ...NONE, b: "1" }, ON], [{ ...NONE, b: 1.5 }, ON], [{ ...NONE, b: -1 }, ON],
    [NONE, { a: "w", c: "w", d: "w" }], [{ ...NONE, b: 2 }, { a: "w", c: "w", d: "w" }], [{ ...NONE, b: 2 }, { ...ON, b: null }]];
  for (const [only, branches] of lose) {
    expect([only, branches, plan(items, all, NONE, only, branches, false)]).toEqual([only, branches, { remove: [items[0], items[2], items[3]].map(plain), skip: [items[1]] }]);
    expect([only, branches, plan(items, all, NONE, only, branches, true)]).toEqual([only, branches, { remove: items.map(plain), skip: [] }]);
  }
  // Commits that its own branch keeps, or detached with none: nothing to lose.
  for (const [only, branches] of [[{ ...NONE, b: 2 }, ON], [NONE, { ...ON, b: null }]]) {
    expect([only, branches, plan(items, all, NONE, only, branches, false)]).toEqual([only, branches, { remove: items.map(plain), skip: [] }]);
  }
});

test("choices: the confirm's buttons, the red one first and only when some could lose work; Back is selected; none says clean or safe", () => {
  expect(choices(2, 0)).toEqual({ list: [["Back", "back"], ["Delete 2", "delete"]], sel: 0 });
  expect(choices(1, 0)).toEqual({ list: [["Back", "back"], ["Delete 1", "delete"]], sel: 0 });
  expect(choices(3, 1)).toEqual({ list: [["Delete all 3 permanently", "force"], ["Back", "back"], ["Delete the other 2", "delete"]], sel: 1 });
  expect(choices(3, 2)).toEqual({ list: [["Delete all 3 permanently", "force"], ["Back", "back"], ["Delete the other 1", "delete"]], sel: 1 });
  expect(choices(2, 2)).toEqual({ list: [["Delete all 2 permanently", "force"], ["Back", "back"]], sel: 1 });
  expect(choices(1, 1)).toEqual({ list: [["Delete permanently", "force"], ["Back", "back"]], sel: 1 });
});

test("onlyHereArgs: the same git question as Spaces' (mods can't import each other)", () => {
  expect(onlyHereArgs("feat/x")).toEqual(spaces.onlyHereArgs("feat/x"));
  expect(onlyHereArgs(null)).toEqual(spaces.onlyHereArgs(null));
});

test("onlyHereCount: a whole number, else null, never 0; the same as Spaces'", () => {
  for (const { onlyHereCount } of [sweep, spaces]) {
    for (const n of [0, 1, 12]) expect(onlyHereCount(count(n))).toBe(n);
    for (const r of NO_COUNT) expect([r, onlyHereCount(r)]).toEqual([r, null]);
  }
});

test("headOf: git symbolic-ref's answer is a branch, detached or unknown; the same as Spaces'", () => {
  const is = (code, stdout = "", stderr = "") => ({ code, stdout, stderr }), unknown = { known: false, branch: null };
  const answers = [...["main", "feat/x/y", "(detached)", "refs/heads/x", "café x"].map((b) => [is(0, `refs/heads/${b}\n`), { known: true, branch: b }]),
    [is(0, "refs/heads/a"), { known: true, branch: "a" }], [is(1), { known: true, branch: null }],
    ...["", "\n", "main\n", "refs/heads/\n", "refs/heads/a\nb\n", "refs/heads/a\n\n", " refs/heads/a\n", "refs/heads/a b\n", "refs/heads/a\r\n", "refs/heads/a\0\n",
      "refs/remotes/origin/a\n", "refs/foo/a\n"].map((out) => [is(0, out), unknown]),
    ...[is(1, "x"), is(1, "\n"), is(1, "refs/heads/a\n"), is(1, "", "x"), is(128, "", "fatal"), is(128), is(null), is(129, "refs/heads/a\n"), is(null, "refs/heads/a\n"),
      { code: 0 }, { code: 1 }, { code: null }].map((r) => [r, unknown])];
  for (const { headOf } of [sweep, { headOf: sharedHead }]) for (const [r, head] of answers) expect([r, headOf(r)]).toEqual([r, head]);
});

test("commitsMark: a row's words and tooltip, with Spaces' words for a failed check and for commits on no branch", () => {
  for (const branch of ["w", null]) {
    for (const n of [0, undefined]) expect(commitsMark(n, branch)).toBe(null); // none, or not finished
    expect(commitsMark(null, branch)).toEqual(["commits not checked", "Couldn't check for commits that are only here."]);
    expect(commitsMark(null, branch)[1]).toBe(spaces.keptNote(null, branch));
  }
  expect(commitsMark(1, "w")).toEqual(["1 not merged", "1 commit only on w: not pushed or merged."]);
  expect(commitsMark(3, "w")).toEqual(["3 not merged", "3 commits only on w: not pushed or merged."]);
  expect(commitsMark(1, null)).toEqual(["1 on no branch", "1 commit here is on no branch or remote: deleting leaves it behind."]);
  expect(commitsMark(3, null)).toEqual(["3 on no branch", "3 commits here are on no branch or remote: deleting leaves them behind."]);
  for (const n of [1, 3]) expect(commitsMark(n, null)[1]).toBe(spaces.keptNote(n, null));
});

// ---- What the line under the list and the question say ----

// Worktrees, one per [the branch just read, files changed, commits only there]. Branch: null, detached; undefined, unknown
// or not read yet. The others: null, its check failed; undefined, not finished. The saved branch always says otherwise.
function ticked(...kinds) {
  const by = (at) => Object.fromEntries(kinds.map((kind, i) => [i, kind[at]]).filter(([, v]) => v !== undefined));
  return [kinds.map(([branch], i) => ({ key: String(i), branch: branch ? null : "saved" })), new Set(kinds.map((_k, i) => String(i))), by(1), by(2), by(0)];
}
const times = (n, kind) => Array.from({ length: n }, () => kind);

test("the line and the question, word for word", () => {
  const OK = ["w", 0, 0], KEPT = ["w", 0, 2], LOST = [null, 0, 2], LOOSE = [null, 0, 0], CHANGED = ["w", 4, 0], LOST_TOO = [null, 4, 2], UNSURE = ["w", 0, null];
  const said = [
    // nothing could be lost: as before
    [[OK], "1 ticked", "Delete 1 worktree? Its folder goes; its branch stays."],
    [[OK, OK], "2 ticked", "Delete 2 worktrees? Their folders go; their branches stay."],
    // the branches keep them
    [[KEPT], "1 ticked · 1 with commits only on its branch", "Delete 1 worktree? 1 has commits only on its branch, which keeps them. Its folder goes; its branch stays."],
    [[KEPT, KEPT], "2 ticked · 2 with commits only on their branches", "Delete 2 worktrees? 2 have commits only on their branches, which keep them. Their folders go; their branches stay."],
    // detached with no commits of its own: nothing to lose, and nothing is said about branches staying
    [[LOOSE, OK], "2 ticked", "Delete 2 worktrees? Their folders go."],
    [[LOOSE], "1 ticked", "Delete 1 worktree? Its folder goes."],
    // some could lose work: Delete skips them, and says how many and why (one worktree can be in more than one part)
    [[OK, OK, CHANGED], "3 ticked · 1 with uncommitted changes", "Delete 3? Delete skips 1: 1 with changes."],
    [[OK, CHANGED, CHANGED], "3 ticked · 2 with uncommitted changes", "Delete 3? Delete skips 2: 2 with changes."],
    [[LOST, LOST, KEPT], "3 ticked · 2 with commits on no branch · 1 with commits only on its branch",
      "Delete 3? Delete skips 2: 2 with commits on no branch. 1 has commits only on its branch, which keeps them."],
    [[OK, LOST_TOO], "2 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 2? Delete skips 1: 1 with commits on no branch, 1 with changes."],
    [[OK, UNSURE], "2 ticked · 1 not checked for commits", "Delete 2? Delete skips 1: 1 not checked for commits."],
    [[["w", 0, 7], ["w", 1, null]], "2 ticked · 1 with uncommitted changes · 1 not checked for commits · 1 with commits only on its branch",
      "Delete 2? Delete skips 1: 1 with changes, 1 not checked for commits. 1 has commits only on its branch, which keeps them."],
    [[OK, ["w", null, 0]], "2 ticked · 1 changed or unchecked", "Delete 2? Delete skips 1: 1 changed or unchecked."],
    [[OK, CHANGED, ["w", null, null]], "3 ticked · 2 changed or unchecked · 1 not checked for commits", "Delete 3? Delete skips 2: 2 changed or unchecked, 1 not checked for commits."],
    [[OK, LOST, LOST_TOO, UNSURE, ["w", null, 0]], "5 ticked · 2 with commits on no branch · 2 changed or unchecked · 1 not checked for commits",
      "Delete 5? Delete skips 4: 2 with commits on no branch, 2 changed or unchecked, 1 not checked for commits."],
    // all could: there's no plain Delete
    [[CHANGED, CHANGED], "2 ticked · 2 with uncommitted changes", "Delete 2? All could lose work: 2 with changes."],
    [[LOST, CHANGED], "2 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 2? All could lose work: 1 with commits on no branch, 1 with changes."],
    [[LOST, LOST_TOO, LOST_TOO], "3 ticked · 3 with commits on no branch · 2 with uncommitted changes", "Delete 3? All could lose work: 3 with commits on no branch, 2 with changes."],
    [[UNSURE, ["w", null, 2]], "2 ticked · 1 changed or unchecked · 1 not checked for commits · 1 with commits only on its branch",
      "Delete 2? All could lose work: 1 changed or unchecked, 1 not checked for commits. 1 has commits only on its branch, which keeps them."],
    // one, which could: a sentence for each reason
    [[CHANGED], "1 ticked · 1 with uncommitted changes", "Delete 1? It has uncommitted changes."],
    [[LOST], "1 ticked · 1 with commits on no branch", "Delete 1? It has commits on no branch."],
    [[LOST_TOO], "1 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 1? It has commits on no branch. It has uncommitted changes."],
    [[UNSURE], "1 ticked · 1 not checked for commits", "Delete 1? It couldn't be checked for commits."], // its branch may not exist, so nothing says it stays
    [[[null, 0, null]], "1 ticked · 1 not checked for commits", "Delete 1? It couldn't be checked for commits."],
    [[["w", null, 0]], "1 ticked · 1 changed or unchecked", "Delete 1? It couldn't be checked for changes."],
    [[["w", null, null]], "1 ticked · 1 changed or unchecked · 1 not checked for commits", "Delete 1? It couldn't be checked for changes. It couldn't be checked for commits."],
    [[["w", 4, 2]], "1 ticked · 1 with uncommitted changes · 1 with commits only on its branch", "Delete 1? It has uncommitted changes. 1 has commits only on its branch, which keeps them."],
    // the branch unknown: its commits weren't checked, so it's neither kept nor lost
    [[[undefined, 0, null]], "1 ticked · 1 not checked for commits", "Delete 1? It couldn't be checked for commits."],
    [[[undefined, 0, null], KEPT, LOST], "3 ticked · 1 with commits on no branch · 1 not checked for commits · 1 with commits only on its branch",
      "Delete 3? Delete skips 2: 1 with commits on no branch, 1 not checked for commits. 1 has commits only on its branch, which keeps them."],
    [[OK, [undefined, 4, null]], "2 ticked · 1 with uncommitted changes · 1 not checked for commits", "Delete 2? Delete skips 1: 1 with changes, 1 not checked for commits."],
    [[[undefined, null, null]], "1 ticked · 1 changed or unchecked · 1 not checked for commits", "Delete 1? It couldn't be checked for changes. It couldn't be checked for commits."],
    // A check that hasn't ended: the line is as before. The question is never asked then (main.test.js); if it were, a
    // missing check would count as one that could lose work.
    [[["w", undefined, undefined]], "1 ticked · 1 with uncommitted changes", "Delete 1? It has uncommitted changes. It couldn't be checked for commits."],
    [[["w", 0, undefined]], "1 ticked", "Delete 1? It couldn't be checked for commits."],
    [[["w", 0, undefined], ["w", 1, undefined]], "2 ticked · 1 with uncommitted changes", "Delete 2? All could lose work: 1 with changes, 2 not checked for commits."],
    [[[null, 0, undefined]], "1 ticked", "Delete 1? It couldn't be checked for commits."],
    [[[undefined, 0, undefined], OK], "2 ticked", "Delete 2? Delete skips 1: 1 not checked for commits."],
    [[[undefined, 0, 0], OK], "2 ticked", "Delete 2? Delete skips 1: 1 not checked for commits."], // a count with no branch read can't be trusted
    [[[undefined, undefined, undefined]], "1 ticked · 1 with uncommitted changes", "Delete 1? It has uncommitted changes. It couldn't be checked for commits."],
  ];
  for (const [kinds, line, ask] of said) expect([kinds, tally(...ticked(...kinds)), question(...ticked(...kinds))]).toEqual([kinds, line, ask]);
  expect(tally(items, new Set(), {}, {}, {})).toBe("Nothing ticked");
  const [two, , ...answers] = ticked(LOST_TOO, OK);
  expect([tally, question].map((says) => says(two, new Set(["1"]), ...answers))).toEqual(["1 ticked", "Delete 1 worktree? Its folder goes; its branch stays."]); // the unticked aren't counted
  expect(plan(two, new Set(["1"]), ...answers, false)).toEqual({ remove: [{ ...two[1], force: false }], skip: [] });
});

// Every worktree there can be (and, with no branch known, some there can't), and every mix of one, two or three of them.
const KINDS = [["w", undefined, undefined], [null, undefined, undefined], [undefined, undefined, undefined], // `status` not finished
  ...["w", null, undefined].flatMap((branch) => [0, 2, null].flatMap((changes) => [0, 1, 3, null, undefined].map((only) => [branch, changes, only])))];
const MIXES = KINDS.flatMap((a, i) => [[a], ...KINDS.slice(i).flatMap((b, j) => [[a, b], ...KINDS.slice(i + j).map((c) => [a, b, c])])]);

const few = (k, one, many) => (k === 1 ? one : many);

test("every mix of one to three worktrees: what each button removes, beside 11cf205's rule; the words say what the buttons do; no worktree is left without a button", () => {
  expect([KINDS.length, MIXES.length]).toEqual([48, 48 + 1176 + 19600]);
  for (const mix of MIXES) {
    const args = ticked(...mix), [list] = args, n = mix.length, at = (test) => list.filter((_it, i) => test(...mix[i]));
    // Each worktree by its own three answers. 11cf205 went by `status` alone (changed).
    const changed = at((_b, changes) => changes !== 0), lost = at((b, _c, only) => b === null && only > 0);
    const unsure = at((b, _c, only) => !Number.isInteger(only) || b === undefined), commits = list.filter((it) => unsure.includes(it) || lost.includes(it));
    const risk = list.filter((it) => changed.includes(it) || commits.includes(it)), r = risk.length;
    const was = { remove: list.filter((it) => !changed.includes(it)).map((it) => ({ ...it, force: false })), skip: changed };
    const plain = plan(...args, false), red = plan(...args, true), { list: buttons, sel } = choices(n, plain.skip.length);
    // 1. Delete removes what 11cf205's did, less those whose commits could be lost, and skips each one that could lose work.
    expect([mix, plain]).toEqual([mix, { remove: was.remove.filter((it) => !commits.some((c) => c.key === it.key)), skip: risk }]);
    // 2. The red choice removes every ticked one, with --force for exactly those that 11cf205 forced.
    expect([mix, red]).toEqual([mix, { remove: list.map((it) => ({ ...it, force: changed.includes(it) })), skip: [] }]);
    // 3. With no commits that could be lost, all is as at 11cf205, but for the words: buttons, first selection, skips, --force.
    if (!commits.length) expect([mix, plain, buttons.map(([, what]) => what), sel]).toEqual([mix, was, [...(changed.length ? ["force"] : []), "back", ...(n > changed.length ? ["delete"] : [])], changed.length ? 1 : 0]);
    // 4. Each button says how many it removes, and Back is selected.
    expect([mix, buttons, sel]).toEqual([mix, [...(r ? [[n === 1 ? "Delete permanently" : `Delete all ${red.remove.length} permanently`, "force"]] : []), ["Back", "back"],
      ...(n > r ? [[`Delete ${r ? "the other " : ""}${plain.remove.length}`, "delete"]] : [])], r ? 1 : 0]);
    // 5. There's a red button whenever one could lose work, so every ticked worktree has a button that removes it.
    expect([mix, new Set([...(r ? red.remove : []), ...(n > r ? plain.remove : [])].map((it) => it.key))]).toEqual([mix, new Set(list.map((it) => it.key))]);
    // The question: how many Delete skips and why, most important first. With none, that the folders go, and that
    // the branches stay only if each was read and its commits check gave a number.
    const kept = at((b, _c, only) => b === "w" && only > 0).length, stay = at((b, _c, only) => b === "w" && Number.isInteger(only)).length;
    const failed = at((_b, changes) => changes === null).length, [a, b, c] = [lost.length, changed.length, unsure.length];
    const keeps = kept && few(kept, "1 has commits only on its branch, which keeps them.", `${kept} have commits only on their branches, which keep them.`);
    const parts = [a && `${a} with commits on no branch`, b && `${b} ${failed ? "changed or unchecked" : "with changes"}`, c && `${c} not checked for commits`].filter(Boolean).join(", ");
    const one = [a && "It has commits on no branch.", b && (failed ? "It couldn't be checked for changes." : "It has uncommitted changes."), c && "It couldn't be checked for commits."];
    const says = !r ? [`Delete ${n} worktree${few(n, "", "s")}?`, keeps, `${few(n, "Its folder goes", "Their folders go")}${stay === n ? few(n, "; its branch stays", "; their branches stay") : ""}.`]
      : n === 1 ? ["Delete 1?", ...one, keeps] : [`Delete ${n}?`, `${r < n ? `Delete skips ${plain.skip.length}` : "All could lose work"}: ${parts}.`, keeps];
    expect([mix, question(...args)]).toEqual([mix, says.filter(Boolean).join(" ")]);
    // The line under the list is as it was: there, a commits check that hasn't ended isn't "not checked".
    const u = at((_b, _c, only) => only === null).length;
    expect([mix, tally(...args)]).toEqual([mix, [`${n} ticked`, a && `${a} with commits on no branch`, b && `${b} ${failed ? "changed or unchecked" : "with uncommitted changes"}`,
      u && `${u} not checked for commits`, kept && `${kept} with commits only on ${few(kept, "its branch", "their branches")}`].filter(Boolean).join(" · ")]);
  }
}, 60000);

// At zoom 1.2 in a window 800 px wide, a line has 418 px (0.7 × 800 ÷ 1.2 − 48). In macOS's own font at 12 px, the
// words that were measured by hand took two (389 and 350 px). The question's words have changed since and weren't
// measured again, so this holds them, up to the reasons, to fewer characters than those.
test("the question, up to its reasons, is never longer than the words that were measured to fit two lines in a small window", () => {
  const measured = "Delete 88? 88 leave commits on no branch (88 if permanent). Delete skips 88 changed or unchecked. 88 not checked for commits.".length;
  const longest = "Delete 88? All could lose work: 88 with commits on no branch, 88 changed or unchecked, 88 not checked for commits.".length;
  expect(longest).toBeLessThan(measured);
  const some = [0, 1, 2, 11, 33];
  let most = 0;
  for (const now of some) for (const later of some) for (const changed of some) for (const failed of [0, 1]) for (const u of some) {
    const n = now + later + changed + failed + u;
    if (!n || n > 99) continue;
    const args = ticked(...times(now, [null, 0, 1]), ...times(later, [null, 1, 1]), ...times(changed, ["w", 1, 0]), ...times(failed, ["w", null, 0]), ...times(u, ["w", 0, null]));
    const start = question(...args); // none of these has commits that a branch keeps: that part comes after
    most = Math.max(most, start.length);
    expect([start, start.length <= longest]).toEqual([start, true]);
    expect(tally(...args).length).toBeLessThanOrEqual(measured);
  }
  expect(most).toBe(longest);
});
