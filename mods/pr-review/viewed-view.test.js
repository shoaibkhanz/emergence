// Viewed ticks on a PR's files, through the real init() and render() (tabs-setup.js says how): the file header's box,
// the tree's tick, the header's count, and where none shows. Marks are worked out after the diff loads, never in a draw.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { all, byId, calls as callsOf, inside, val, words } from "../sidebar-setup.js";
import { stand } from "../stand-ins.js";
import * as ch from "./changes-setup.js";
import * as live from "./tabs-setup.js";
import * as lg from "./log-live-setup.js";
import { parseDiff } from "./lib.js";
import { viewedKey, markOf } from "./viewed.js";

beforeEach(ch.begin);
afterEach(ch.end);

const KEY = viewedKey({ machine: null, host: "github.com", nwo: "a/b", number: 7 });
const TWO = ch.patch("a.js", "x") + ch.patch("b.js", "x");
const saved = () => ch.w.saved["pr-review.viewed"];
const d7 = () => ch.view.cur.diffs.get(7);
const opened = async (more = {}) => { await live.go({ gh: { "pr diff": TWO }, ...more }); await live.press("rail-1"); };
const isTick = (e) => e?.calls?.[0]?.[1] === "mods/pr-review/check.svg";
const box = (v) => byId(live.draw(v), "file-viewed");
const boxOn = (v) => all(box(v)).some(isTick);
const ticked = (v) => inside(byId(live.draw(v), "files")).filter((row) => all(row).some(isTick)).map((row) => words(row)[0]);
const counted = (v) => live.says(v).filter((x) => /viewed|^\d+\/\d+$/.test(x));
const tips = () => all(live.draw()).flatMap((e) => callsOf(e, "tooltip").map(([, tip]) => tip));
// Saved ticks for these files of PR 7, as a copy that ticked them earlier left them.
const ticks = (text, ...paths) => {
  const files = parseDiff(text).filter((f) => paths.includes(f.path));
  return { "pr-review.viewed": { [KEY]: { at: 1, files: Object.fromEntries(files.map((f) => [f.path, markOf(f)])) } } };
};
// A draw in which any hash throws: fileMark's FNV-1a can't run without BigInt.
function hashless(draw) {
  const real = globalThis.BigInt;
  globalThis.BigInt = () => { throw new Error("hashed while drawing"); };
  try { return draw(); } finally { globalThis.BigInt = real; }
}

describe("Viewed on a PR's files", () => {
  test("ticked in the file header: the tree shows a tick, the header counts it, and it's saved under the PR's key", async () => {
    await opened();
    expect([d7().files.map((f) => typeof f.mark), words(box()), boxOn(), ticked(), counted()]).toEqual([["string", "string"], ["Viewed"], false, [], ["0 of 2 files viewed"]]);
    await live.press("file-viewed");
    expect([boxOn(), ticked(), counted()]).toEqual([true, ["a.js"], ["1 of 2 files viewed"]]);
    expect(saved()).toEqual({ [KEY]: { at: Date.now(), files: { "a.js": d7().files[0].mark } } });
    await live.press("file-viewed");
    expect([boxOn(), ticked(), counted(), saved()]).toEqual([false, [], ["0 of 2 files viewed"], {}]);
  });

  test("a drawing never hashes: not while the marks are worked out, not once they're ticked, nor narrow or under TIGHT", async () => {
    const BIG = ch.patch("a.js", ...Array.from({ length: 4000 }, (_, i) => `line ${i} ${"x".repeat(40)}`)) + ch.patch("b.js", "x");
    await opened({ holds: [0], gh: { "pr diff": BIG }, saved: ticks(BIG, "a.js") });
    expect(() => hashless(() => live.draw())).not.toThrow();
    for (let i = 0; i < 100 && ch.w.sleeps.some((s) => s.ms === 0); i++) await ch.wake(0);
    await live.press("file-viewed");
    expect(hashless(() => [boxOn(), ticked()])).toEqual([false, []]);
    await live.press("file-viewed");
    for (const width of [1200, 920, 700]) {
      ch.view.width = width;
      await live.show();
      expect(() => hashless(() => live.draw())).not.toThrow();
    }
  });

  test("until a file's mark is worked out there's no box, tick or count; it takes turns, then a tick saved earlier shows", async () => {
    const BIG = ch.patch("a.js", ...Array.from({ length: 4000 }, (_, i) => `line ${i} ${"x".repeat(40)}`)) + ch.patch("b.js", "x");
    await opened({ holds: [0], gh: { "pr diff": BIG }, saved: ticks(BIG, "a.js") });
    expect([box(), ticked(), counted(), d7().files.map((f) => f.mark)]).toEqual([undefined, [], [], [undefined, undefined]]);
    let turns = 0;
    for (; turns < 100 && ch.w.sleeps.some((s) => s.ms === 0); turns++) {
      await ch.wake(0);
      if (d7().files.some((f) => f.mark === undefined)) expect([box(), counted()]).toEqual([undefined, []]);
    }
    expect(turns).toBeGreaterThan(8); // about 190,000 characters, 20,000 a turn
    expect([boxOn(), ticked(), counted()]).toEqual([true, ["a.js"], ["1 of 2 files viewed"]]);
  });

  test("a marking task that fails shows no box or count, and the next poll marks the files", async () => {
    await live.go({ gh: { "pr diff": TWO } });
    const real = ch.cx.sleep;
    ch.cx.sleep = (ms) => (ms === 0 ? Promise.reject(new Error("gone")) : real(ms));
    try { await live.press("rail-1"); } finally { ch.cx.sleep = real; }
    expect([d7().files.map((f) => f.mark), box(), counted()]).toEqual([[undefined, undefined], undefined, []]);
    await live.later(5000);
    expect([words(box()), counted()]).toEqual([["Viewed"], ["0 of 2 files viewed"]]);
  });

  test("a marking task that never ends (killed) blocks nothing for good: Refresh marks the files", async () => {
    await opened({ holds: [0] });
    ch.w.sleeps.splice(0); // its wait never ends
    await live.later(5000);
    expect([box(), counted()]).toEqual([undefined, []]);
    await live.press("pr-refresh");
    for (let i = 0; i < 100 && ch.w.sleeps.some((s) => s.ms === 0); i++) await ch.wake(0);
    expect([words(box()), counted()]).toEqual([["Viewed"], ["0 of 2 files viewed"]]);
  });

  test("a push that changes a file's lines clears its tick; the other's stays, and so does one whose lines only open", async () => {
    await opened({ gh: { "pr diff": TWO, "api -H Accept: application/vnd.github.raw": "x\nmore\nlines\n" } });
    await live.press("file-viewed");
    await live.press("file-1");
    await live.press("file-viewed");
    expect(ticked()).toEqual(["a.js", "b.js"]);
    ch.view.expand(ch.view.cur, d7(), d7().files[1], [d7().files[1].rows.length], ch.cx); // its hidden lines opened
    await live.show();
    expect([d7().files[1].rows.filter((r) => r.extra).map((r) => r.text), ticked()]).toEqual([["more", "lines"], ["a.js", "b.js"]]);
    ch.w.gh["pr view 7"] = { ...live.pr(7, "Fix the tax"), headRefOid: "new" };
    ch.w.gh["api graphql"] = { data: { repository: { pullRequest: { ...ch.w.gh["api graphql"].data.repository.pullRequest, headRefOid: "new" } } } };
    ch.w.gh["pr diff"] = ch.patch("a.js", "y") + ch.patch("b.js", "x");
    await live.later(5000);
    expect([d7().at, ticked(), counted()]).toEqual(["new", ["b.js"], ["1 of 2 files viewed"]]);
  });

  test("two ticks in a row while shared() is behind keep both, and show at once", async () => {
    await opened({ behind: true });
    await live.press("file-viewed");
    expect(boxOn()).toBe(true);
    await live.press("file-1");
    await live.press("file-viewed");
    expect([ticked(), Object.keys(saved()[KEY].files)]).toEqual([["a.js", "b.js"], ["a.js", "b.js"]]);
    live.frame();
    await live.later(2000);
    expect(ticked()).toEqual(["a.js", "b.js"]);
  });

  // A second copy of the window on PR 7, all within the same second.
  const THREE = TWO + ch.patch("c.js", "x");
  const twoCopies = async () => {
    await opened({ gh: { "pr diff": THREE } });
    const b = await live.copy({ panel: true });
    await live.press("rail-1", b);
    return b;
  };
  const files = () => Object.keys(saved()[KEY]?.files ?? {}).sort();

  test("two copies: a tick in each within a second keeps both, and a third tick keeps all three", async () => {
    const b = await twoCopies();
    await live.press("file-viewed");
    await live.press("file-1", b);
    await live.press("file-viewed", b);
    await live.press("file-1");
    await live.press("file-1");
    await live.press("file-viewed");
    expect([files(), ticked(), ticked(b)]).toEqual([["a.js", "b.js", "c.js"], ["a.js", "b.js", "c.js"], ["a.js", "b.js", "c.js"]]);
  });

  test("two copies: a tick and an untick of one file within a second end as the later, whichever it is", async () => {
    const b = await twoCopies();
    await live.press("file-viewed"); // A ticks a.js
    await live.press("file-viewed", b); // B unticks it
    await live.press("file-1");
    await live.press("file-viewed"); // A ticks b.js
    expect([files(), ticked(), ticked(b)]).toEqual([["b.js"], ["b.js"], ["b.js"]]);
    await live.press("file-viewed"); // A unticks b.js
    await live.press("file-1", b);
    await live.press("file-viewed", b); // B ticks it again
    await live.press("file-1");
    await live.press("file-viewed"); // A ticks c.js
    expect([files(), ticked(), ticked(b)]).toEqual([["b.js", "c.js"], ["b.js", "c.js"], ["b.js", "c.js"]]);
    await live.later(2000);
    expect([files(), ticked(), ticked(b)]).toEqual([["b.js", "c.js"], ["b.js", "c.js"], ["b.js", "c.js"]]);
  });

  // shared() can show this copy's save, then the value before it again.
  test("one copy: shared() shows a tick, then the value before it; the next tick keeps both", async () => {
    await opened({ behind: true });
    const before = { ...live.did.seen };
    await live.press("file-viewed"); // a.js
    live.frame();
    await live.show();
    live.did.seen = before;
    await live.press("file-1");
    await live.press("file-viewed"); // b.js
    live.frame();
    await live.later(2000);
    expect(files()).toEqual(["a.js", "b.js"]);
  });

  test("one copy: shared() shows the first of two ticks, then falls back two saves; a third tick keeps all three", async () => {
    await opened({ behind: true, gh: { "pr diff": THREE } });
    const before = { ...live.did.seen };
    await live.press("file-viewed"); // a.js
    live.frame();
    await live.show();
    await live.press("file-1");
    await live.press("file-viewed"); // b.js, on top of a.js
    live.did.seen = before;
    expect(ticked()).toEqual(["a.js", "b.js"]);
    await live.press("file-1");
    await live.press("file-viewed"); // c.js
    expect(files()).toEqual(["a.js", "b.js", "c.js"]);
  });

  test("one copy: two ticks while behind, then shared() shows only the first; both still show, and a third keeps all", async () => {
    await opened({ behind: true, gh: { "pr diff": THREE } });
    await live.press("file-viewed"); // a.js
    const first = { ...ch.w.saved };
    await live.press("file-1");
    await live.press("file-viewed"); // b.js
    live.did.seen = first;
    expect(ticked()).toEqual(["a.js", "b.js"]);
    await live.press("file-1");
    await live.press("file-viewed"); // c.js
    expect(files()).toEqual(["a.js", "b.js", "c.js"]);
  });

  test("own saves can lag: A ticks a.js, B sees it and unticks it, A shows B's save and ticks c.js; a.js stays unticked", async () => {
    const b = await twoCopies();
    const A = ch.view, seen = new Map([[A, { ...ch.w.saved }], [b, { ...ch.w.saved }]]);
    let cur = A;
    stand.herdr.shared = (k) => seen.get(cur)[k];
    stand.herdr.setShared = (k, v) => { ch.w.saved[k] = v; };
    const press = async (id, v) => { cur = v; await live.press(id, v); };
    const deliver = (v) => { seen.set(v, { ...ch.w.saved }); };
    await press("file-viewed", A); // A's shared() doesn't show it yet
    deliver(b);
    await press("file-viewed", b); // B unticks a.js
    deliver(A);
    await press("file-1", A);
    await press("file-1", A);
    await press("file-viewed", A); // c.js
    expect(files()).toEqual(["c.js"]);
  });

  test("a draw changes none of the view's Viewed fields, also once shared() shows the tick", async () => {
    await opened({ behind: true });
    await live.press("file-viewed");
    for (const step of [() => {}, live.frame]) {
      step();
      const before = { ...ch.view };
      live.draw();
      expect(Object.keys(ch.view).filter((k) => k.startsWith("viewed") && !Object.is(ch.view[k], before[k]))).toEqual([]);
    }
  });

  test("saved ticks show in a new copy; the same number in another repo, or on another host, isn't ticked", async () => {
    await opened({ saved: ticks(TWO, "b.js") });
    expect([ticked(), counted()]).toEqual([["b.js"], ["1 of 2 files viewed"]]);
    for (const other of [{ nwo: "a/c" }, { host: "ghe.example.com" }, { machine: "box" }]) {
      const key = viewedKey({ machine: null, host: "github.com", nwo: "a/b", number: 7, ...other });
      await opened({ saved: { "pr-review.viewed": { [key]: ticks(TWO, "a.js", "b.js")["pr-review.viewed"][KEY] } } });
      expect([other, ticked(), counted()]).toEqual([other, [], ["0 of 2 files viewed"]]);
    }
  });

  test("only files that can be ticked count: a binary file and an empty new one get no box", async () => {
    const MIXED = `${ch.patch("a.js", "x")}diff --git a/e b/e\nnew file mode 100644\ndiff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n`;
    await opened({ gh: { "pr diff": MIXED } });
    expect([d7().files.map((f) => f.mark === null), counted(), words(box())]).toEqual([[false, true, true], ["0 of 1 file viewed"], ["Viewed"]]);
    for (const step of [1, 1]) {
      await live.press(`file-${step}`);
      expect(box()).toBeUndefined();
    }
  });

  // The header's room is the panel less the 281 px list. The tally sits in the header's second line with the other
  // counts, which keep their words while each fits beside the author: at a panel of 920 or 1080 alike. In the smallest
  // window (640 px) with a long login, a tick and "1/2", the words in its tooltip.
  const LONG = { ...live.pr(7, "Fix the tax"), author: { login: "samantha-reyes-okonkwo" } };
  test.each([["a panel of 920", { width: 920 }, true], ["a panel of 1080", { width: 1080 }, true],
    ["the smallest window, with a long login", { window: true, gh: { "pr diff": TWO, "pr list": [LONG], "pr view 7": LONG } }, false]])("in %s, the counts and the tally have words: %p", async (_name, size, inWords) => {
    await opened({ ...size, saved: { ...ticks(TWO, "a.js"), ...(size.window && { "pr-review.wsize": [640, 800] }) } });
    expect(live.says().includes("2 files")).toBe(inWords);
    expect([counted(), tips().includes("1 of 2 files viewed")]).toEqual([inWords ? ["1 of 2 files viewed"] : ["1/2"], !inWords]);
    expect(callsOf(byId(live.draw(), "files-viewed"), "child")[0][1].calls[0]).toEqual(["svg", "mods/pr-review/check.svg"]);
  });

  test("narrow, the PR's page counts them in words, and the file's box has no word", async () => {
    await opened({ width: 700, saved: ticks(TWO, "a.js") });
    expect(counted()).toEqual(["1 of 2 files viewed"]);
    await live.press("tree-0");
    expect([box() && words(box()), boxOn()]).toEqual([[], true]);
  });
});

describe("no Viewed tick outside a PR's own changes", () => {
  const none = (v) => [box(v), ticked(v), counted(v)];

  test("Compare branches: none, and no file's mark is worked out", async () => {
    await live.go({ gh: { "merge-base": "base1\n", log: "", diff: TWO } });
    await live.press("rail-0");
    expect([none(), ch.view.cur.diffs.get("local").files.map((f) => f.mark)]).toEqual([[undefined, [], []], [undefined, undefined]]);
  });

  test("one commit's diff: none, even for a file ticked in the whole PR; All changes shows them again", async () => {
    await opened({ gh: { ...live.ONE_COMMIT, "pr diff": TWO, "api -H": ch.patch("a.js", "x") }, saved: ticks(TWO, "a.js") });
    expect(ticked()).toEqual(["a.js"]);
    await live.press("commits-toggle");
    await live.press("commit-1234567");
    expect([d7().commit, none()]).toEqual(["1234567", [undefined, [], []]]);
    await live.press("commit-all");
    expect([boxOn(), ticked(), counted()]).toEqual([true, ["a.js"], ["1 of 2 files viewed"]]);
  });

  test("a commit picked while the marks are worked out: the PR's own files are marked, not the commit's", async () => {
    const BIG = ch.patch("a.js", ...Array.from({ length: 4000 }, (_, i) => `line ${i} ${"x".repeat(40)}`)) + ch.patch("b.js", "x");
    await opened({ holds: [0], gh: { ...live.ONE_COMMIT, "pr diff": BIG, "api -H": ch.patch("a.js", "x") }, saved: ticks(BIG, "a.js") });
    await ch.wake(0);
    await live.press("commits-toggle");
    await live.press("commit-1234567");
    const commitFiles = d7().files;
    for (let i = 0; i < 100 && ch.w.sleeps.some((s) => s.ms === 0); i++) await ch.wake(0);
    expect(commitFiles.map((f) => f.mark)).toEqual([undefined]);
    await live.press("commit-all");
    expect([ticked(), counted()]).toEqual([["a.js"], ["1 of 2 files viewed"]]);
  });

  test("Changes: none", async () => {
    await live.go({ saved: ticks(TWO, "a.js") });
    await live.pick("changes");
    await live.pickFile("a.js");
    const drawn = live.draw();
    expect([byId(drawn, "file-viewed"), words(drawn).filter((x) => /Viewed|viewed/.test(x)), ch.c().cur.diffs.get("changes").files.map((f) => f.mark)])
      .toEqual([undefined, [], [undefined]]);
  });

  test("the Git log's commit: none", async () => {
    await lg.goLog();
    ch.w.logGit = {};
    await lg.pick("log");
    val(byId(live.draw(), "log-rows"), "on_item_click")(lg.ID(2), ch.cx);
    await lg.show();
    const drawn = live.draw();
    expect(words(byId(drawn, "log-detail-diff"))).toContain("a.js"); // at 1,200 the files are under the log, the details beside it
    expect([byId(drawn, "file-viewed"), words(drawn).filter((x) => /Viewed|viewed/.test(x))]).toEqual([undefined, []]);
  });
});
