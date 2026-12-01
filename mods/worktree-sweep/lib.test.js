import { test, expect } from "bun:test";
import { step, tick, plan, tally, question, risky, choices, onlyHereArgs, commitsMark } from "./lib.js";
import * as sweep from "./lib.js";
import * as spaces from "../spaces-plus/lib.js";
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

test("plan: clean ones go plainly; changed or unknown ones are skipped, or forced only when asked", () => {
  const all = new Set(["a", "b", "c", "d"]);
  expect(plan(items, all, counts, false)).toEqual({ remove: [{ ...items[0], force: false }], skip: [items[1], items[2], items[3]] });
  expect(plan(items, all, counts, true)).toEqual({
    remove: [{ ...items[0], force: false }, { ...items[1], force: true }, { ...items[2], force: true }, { ...items[3], force: true }], skip: [] });
  expect(plan(items, new Set(["b"]), counts, false)).toEqual({ remove: [], skip: [items[1]] });
});

test("choices: the confirm's buttons, the red one first and only with changes; Back is selected", () => {
  expect(choices(2, 0)).toEqual({ list: [["Back", "back"], ["Delete 2", "delete"]], sel: 0 });
  expect(choices(3, 1)).toEqual({ list: [["Delete permanently, including 1 with changes", "force"], ["Back", "back"], ["Delete 2 clean", "delete"]], sel: 1 });
  expect(choices(2, 2)).toEqual({ list: [["Delete permanently, including 2 with changes", "force"], ["Back", "back"]], sel: 1 });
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
  for (const { headOf } of [sweep, spaces]) for (const [r, head] of answers) expect([r, headOf(r)]).toEqual([r, head]);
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
    // as before: nothing to warn about, or only changes
    [[OK], "1 ticked", "Delete 1 worktree? Its folder goes; its branch stays."],
    [[OK, OK], "2 ticked", "Delete 2 worktrees? Their folders go; their branches stay."],
    [[OK, OK, CHANGED], "3 ticked · 1 with uncommitted changes", "Delete 3 worktrees? 1 has uncommitted changes: Delete skips it."],
    [[OK, CHANGED, CHANGED], "3 ticked · 2 with uncommitted changes", "Delete 3 worktrees? 2 have uncommitted changes: Delete skips them."],
    [[CHANGED], "1 ticked · 1 with uncommitted changes", "Delete 1 worktree? It has uncommitted changes."],
    [[CHANGED, CHANGED], "2 ticked · 2 with uncommitted changes", "Delete 2 worktrees? All have uncommitted changes."],
    // the branches keep them
    [[KEPT], "1 ticked · 1 with commits only on its branch", "Delete 1 worktree? 1 has commits only on its branch, which keeps them. Its folder goes; its branch stays."],
    [[KEPT, KEPT], "2 ticked · 2 with commits only on their branches", "Delete 2 worktrees? 2 have commits only on their branches, which keep them. Their folders go; their branches stay."],
    // detached: nothing keeps them, and nothing is said about branches staying
    [[LOOSE, OK], "2 ticked", "Delete 2 worktrees? Their folders go."],
    [[LOOSE], "1 ticked", "Delete 1 worktree? Its folder goes."],
    [[LOST], "1 ticked · 1 with commits on no branch", "Delete 1? 1 leaves commits on no branch. Its folder goes."],
    [[LOST, LOST, KEPT], "3 ticked · 2 with commits on no branch · 1 with commits only on its branch",
      "Delete 3? 2 leave commits on no branch. 1 has commits only on its branch, which keeps them. Their folders go."],
    [[LOST, CHANGED], "2 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 2? 1 leaves commits on no branch. Delete skips 1 with changes."],
    // a changed one's go only with Delete permanently
    [[OK, LOST_TOO], "2 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 2? If permanent, 1 leaves commits on no branch. Delete skips 1 with changes."],
    [[LOST, LOST_TOO, LOST_TOO], "3 ticked · 3 with commits on no branch · 2 with uncommitted changes", "Delete 3? 1 leaves commits on no branch (3 if permanent). Delete skips 2 with changes."],
    [[LOST_TOO], "1 ticked · 1 with commits on no branch · 1 with uncommitted changes", "Delete 1? If permanent, 1 leaves commits on no branch. It has uncommitted changes."],
    // failed checks, and what is known beside them (the clean one's 7 were hidden before)
    // (the branch may not exist then, so nothing says it stays)
    [[UNSURE], "1 ticked · 1 not checked for commits", "Delete 1? 1 not checked for commits. Its folder goes."],
    [[OK, UNSURE], "2 ticked · 1 not checked for commits", "Delete 2? 1 not checked for commits. Their folders go."],
    [[[null, 0, null]], "1 ticked · 1 not checked for commits", "Delete 1? 1 not checked for commits. Its folder goes."],
    [[["w", 0, 7], ["w", 1, null]], "2 ticked · 1 with uncommitted changes · 1 not checked for commits · 1 with commits only on its branch",
      "Delete 2? Delete skips 1 with changes. 1 not checked for commits. 1 has commits only on its branch, which keeps them."],
    [[OK, ["w", null, 0]], "2 ticked · 1 changed or unchecked", "Delete 2 worktrees? Delete skips 1 changed or unchecked."],
    [[OK, CHANGED, ["w", null, null]], "3 ticked · 2 changed or unchecked · 1 not checked for commits", "Delete 3? Delete skips 2 changed or unchecked. 1 not checked for commits."],
    [[["w", null, null]], "1 ticked · 1 changed or unchecked · 1 not checked for commits", "Delete 1? 1 changed or unchecked. 1 not checked for commits."],
    // not finished: as before, but no branch "stays"
    [[["w", undefined, undefined]], "1 ticked · 1 with uncommitted changes", "Delete 1 worktree? It has uncommitted changes."],
    [[["w", 0, undefined]], "1 ticked", "Delete 1 worktree? Its folder goes."],
    [[["w", 0, undefined], ["w", 1, undefined]], "2 ticked · 1 with uncommitted changes", "Delete 2 worktrees? 1 has uncommitted changes: Delete skips it."],
    [[[null, 0, undefined]], "1 ticked", "Delete 1 worktree? Its folder goes."],
    // the branch unknown: neither kept nor lost, its commits not checked, and nothing is said about branches staying
    [[[undefined, 0, null]], "1 ticked · 1 not checked for commits", "Delete 1? 1 not checked for commits. Its folder goes."],
    [[[undefined, 0, null], KEPT, LOST], "3 ticked · 1 with commits on no branch · 1 not checked for commits · 1 with commits only on its branch",
      "Delete 3? 1 leaves commits on no branch. 1 not checked for commits. 1 has commits only on its branch, which keeps them. Their folders go."],
    [[OK, [undefined, 4, null]], "2 ticked · 1 with uncommitted changes · 1 not checked for commits", "Delete 2? Delete skips 1 with changes. 1 not checked for commits."],
    [[[undefined, null, null]], "1 ticked · 1 changed or unchecked · 1 not checked for commits", "Delete 1? 1 changed or unchecked. 1 not checked for commits."],
    // not read yet: the same
    [[[undefined, 0, undefined], OK], "2 ticked", "Delete 2 worktrees? Their folders go."],
    [[[undefined, undefined, undefined]], "1 ticked · 1 with uncommitted changes", "Delete 1 worktree? It has uncommitted changes."],
  ];
  for (const [kinds, line, ask] of said) expect([kinds, tally(...ticked(...kinds)), question(...ticked(...kinds))]).toEqual([kinds, line, ask]);
  expect(tally(items, new Set(), {}, {}, {})).toBe("Nothing ticked");
  const [two, , ...answers] = ticked(LOST_TOO, OK);
  expect([tally, question, risky].map((says) => says(two, new Set(["1"]), ...answers))).toEqual(["1 ticked", "Delete 1 worktree? Its folder goes; its branch stays.", false]); // the unticked aren't counted
  for (const kind of [OK, KEPT, LOOSE]) expect([kind, risky(...ticked(kind, OK))]).toEqual([kind, false]);
  for (const kind of [CHANGED, ["w", null, 0], UNSURE, [null, 0, null], LOST, LOST_TOO, [undefined, 0, null]]) expect([kind, risky(...ticked(OK, kind))]).toEqual([kind, true]);
});

// Every sentence they can say (# for a number): its part, most important first, and the numbers that make it true.
const QUESTION = {
  "# leave commits on no branch": [1, (f) => !f.later && [f.now]], "# leave commits on no branch (# if permanent)": [1, (f) => f.now && f.later && [f.now, f.now + f.later]],
  "If permanent, # leave commits on no branch": [1, (f) => !f.now && [f.later]],
  "It has uncommitted changes": [2, (f) => f.n === 1 && f.d === 1 && !f.failed && []], "All have uncommitted changes": [2, (f) => f.n > 1 && f.d === f.n && !f.failed && []],
  "# have uncommitted changes: Delete skips them": [2, (f) => f.d < f.n && !f.failed && [f.d]], "Delete skips # with changes": [2, (f) => f.d < f.n && !f.failed && [f.d]],
  "Delete skips # changed or unchecked": [2, (f) => f.d < f.n && f.failed && [f.d]], "# changed or unchecked": [2, (f) => f.d === f.n && f.failed && [f.d]],
  "# not checked for commits": [3, (f) => [f.u]], "# have commits only on their branches, which keep them": [4, (f) => [f.c]],
  "Their folders go; their branches stay": [5, (f) => f.n > 1 && f.stay === f.n && []], "Their folders go": [5, (f) => f.n > 1 && f.stay < f.n && []],
  "Its folder goes; its branch stays": [5, (f) => f.n === 1 && f.stay === 1 && []], "Its folder goes": [5, (f) => f.n === 1 && f.stay === 0 && []],
};
const LINE = {
  "# with commits on no branch": [1, (f) => [f.now + f.later]], "# with uncommitted changes": [2, (f) => !f.failed && [f.d]], "# changed or unchecked": [2, (f) => f.failed && [f.d]],
  "# not checked for commits": [3, (f) => [f.u]], "# with commits only on their branches": [4, (f) => [f.c]],
};
const ONE = [["1 leaves ", "1 leave "], ["1 has ", "1 have "], ["only on its branch, which keeps them", "only on their branches, which keep them"],
  ["only on its branch", "only on their branches"], ["skips it", "skips them"]];
// A sentence's shape and numbers. "1" must have the singular words, and only "1".
function read(sentence) {
  const nums = (sentence.match(/\d+/g) ?? []).map(Number), plural = ONE.reduce((text, [one, many]) => text.replace(one, many), sentence);
  const varies = ONE.some(([one, many]) => sentence.includes(one) || sentence.includes(many));
  if (varies && nums.length && (nums[0] === 1) !== (plural !== sentence)) throw new Error(`singular or plural: ${sentence}`);
  return [plural.replace(/\d+/g, "#"), nums];
}
// Every worktree there can be (and, with no branch known, some there can't), and every mix of one, two or three of them.
const KINDS = [["w", undefined, undefined], [null, undefined, undefined], [undefined, undefined, undefined], // `status` not finished
  ...["w", null, undefined].flatMap((branch) => [0, 2, null].flatMap((changes) => [0, 1, 3, null, undefined].map((only) => [branch, changes, only])))];
const MIXES = KINDS.flatMap((a, i) => [[a], ...KINDS.slice(i).flatMap((b, j) => [[a, b], ...KINDS.slice(i + j).map((c) => [a, b, c])])]);

test("every mix of one to three worktrees: each sentence is true, none is missing, and they're in order; red if there's a risk; buttons and plan as before", () => {
  expect([KINDS.length, MIXES.length]).toEqual([48, 48 + 1176 + 19600]);
  for (const mix of MIXES) {
    const of = (test) => mix.filter(([branch, changes, only]) => test(branch, changes !== 0, only, changes)).length;
    const f = { n: mix.length, d: of((_b, changed) => changed), failed: of((_b, _c, _o, changes) => changes === null), u: of((_b, _c, only) => only === null),
      stay: of((b, _c, only) => b === "w" && [0, 1, 3].includes(only)), // a branch, and a number from its commits check
      now: of((b, changed, only) => b === null && !changed && only > 0), later: of((b, changed, only) => b === null && changed && only > 0), c: of((b, _c, only) => b === "w" && only > 0) };
    const args = ticked(...mix), [head, rest] = question(...args).replace(/\.$/, "").split("? "), [total, ...line] = tally(...args).split(" · ");
    expect([mix, total, [`Delete ${f.n}`, `Delete ${f.n} worktree${f.n === 1 ? "" : "s"}`].includes(head)]).toEqual([mix, `${f.n} ticked`, true]);
    const due = [f.now + f.later && 1, f.d && 2, f.u && 3, f.c && 4].filter(Boolean);
    for (const [says, all, parts] of [[rest.split(". "), QUESTION, f.d ? due : [...due, 5]], [line, LINE, due]]) {
      expect([mix, says, says.map((sentence) => all[read(sentence)[0]]?.[0])]).toEqual([mix, says, parts]);
      for (const sentence of says) expect([mix, sentence, all[read(sentence)[0]][1](f)]).toEqual([mix, sentence, read(sentence)[1]]);
    }
    // Red: changes, a failed check, or commits on no branch.
    expect([mix, risky(...args)]).toEqual([mix, mix.some(([b, changes, only]) => changes !== 0 || only === null || (b === null && only > 0))]);
    // What 11cf205 did: by `status` alone, whatever the branch or the commits.
    const [list, keys, counts] = args, clean = list.filter((_it, i) => mix[i][1] === 0), changed = list.filter((_it, i) => mix[i][1] !== 0);
    expect(choices(f.n, f.d)).toEqual({ sel: f.d ? 1 : 0, list: [...(f.d ? [[`Delete permanently, including ${f.d} with changes`, "force"]] : []), ["Back", "back"],
      ...(f.n > f.d ? [[`Delete ${f.n - f.d}${f.d ? " clean" : ""}`, "delete"]] : [])] });
    expect(plan(list, keys, counts, false)).toEqual({ remove: clean.map((it) => ({ ...it, force: false })), skip: changed });
    expect(plan(list, keys, counts, true)).toEqual({ remove: list.map((it) => ({ ...it, force: changed.includes(it) })), skip: [] });
  }
}, 60000);

// At zoom 1.2 in a window 800 px wide, a line has 418 px (0.7 × 800 ÷ 1.2 − 48). In macOS's own font at 12 px, the
// longest start below takes two (389 and 350 px). It's measured by hand, so this holds the words to that length.
test("parts 1 to 3 are never longer than what was measured to fit two lines in a small window", () => {
  const longest = "Delete 88? 88 leave commits on no branch (88 if permanent). Delete skips 88 changed or unchecked. 88 not checked for commits.".length;
  const some = [0, 1, 2, 11, 33];
  let most = 0;
  for (const now of some) for (const later of some) for (const changed of some) for (const failed of [0, 1]) for (const u of some) {
    const n = now + later + changed + failed + u;
    if (!n || n > 99) continue;
    const args = ticked(...times(now, [null, 0, 1]), ...times(later, [null, 1, 1]), ...times(changed, ["w", 1, 0]), ...times(failed, ["w", null, 0]), ...times(u, ["w", 0, null]));
    const upTo3 = question(...args).replace(/ (Their folders go|Its folder goes).*$/, "");
    most = Math.max(most, upTo3.length);
    expect([upTo3, upTo3.length <= longest]).toEqual([upTo3, true]);
    expect(tally(...args).length).toBeLessThanOrEqual(longest);
  }
  expect(most).toBe(longest);
});
