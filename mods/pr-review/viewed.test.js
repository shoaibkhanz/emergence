import { test, expect } from "bun:test";
import { parseDiff, hiddenRows } from "./lib.js";
import { fileMark, markOf, markFiles, viewedKey, prKey, isViewed, setViewed, viewedCount } from "./viewed.js";

const diff = (...files) => parseDiff(files.join("\n"));
const A = ["diff --git a/a.js b/a.js", "@@ -1,2 +1,2 @@", " x", "-old", "+new"].join("\n");
const B = ["diff --git a/b.js b/b.js", "@@ -1 +1 @@", "-b", "+c"].join("\n");
const key = viewedKey({ machine: "m", host: "github.com", nwo: "o/r", number: 7 });
const [a] = diff(A);
const copy = (f, over) => ({ ...structuredClone(f), ...over });
// isViewed and setViewed take a mark already worked out (markOf: null for a file that can't be ticked).
const seen = (all, k, f) => isViewed(all, k, f?.path, markOf(f));
const tick = (all, k, f, on, now) => setViewed(all, k, f?.path, markOf(f), on, now);

test("fileMark: 16 hex digits, the same after a reload, changed by a line, path or status", () => {
  expect(fileMark(a)).toMatch(/^[0-9a-f]{16}$/);
  expect(fileMark(diff(A)[0])).toBe(fileMark(a));
  const edited = diff(A.replace("+new", "+newer"))[0];
  expect(fileMark(edited)).not.toBe(fileMark(a));
  expect(fileMark(copy(a, { path: "z.js" }))).not.toBe(fileMark(a));
  expect(fileMark(copy(a, { status: "renamed" }))).not.toBe(fileMark(a));
  expect(fileMark(copy(a, { oldPath: "old.js" }))).not.toBe(fileMark(a));
});

test("fileMark: fields can't run together, and opened hidden lines don't count", () => {
  const row = (text) => ({ kind: "add", old: null, new: 1, text, hunk: 0 });
  expect(fileMark({ ...a, path: "ab", oldPath: "c" })).not.toBe(fileMark({ ...a, path: "a", oldPath: "bc" }));
  expect(fileMark({ ...a, rows: [row("a"), row("b")] })).not.toBe(fileMark({ ...a, rows: [row("a\u0000b")] }));
  expect(fileMark({ ...a, rows: [row("1")] })).not.toBe(fileMark({ ...a, rows: [{ ...row(""), new: 11 }] }));
  const opened = { ...a, rows: [...a.rows, { kind: "context", old: 9, new: 9, text: "hidden", hunk: -1, extra: true }] };
  expect(fileMark(opened)).toBe(fileMark(a));
});

test("fileMark: the same 64-bit FNV-1a as written out by hand", () => {
  expect(fileMark({ path: "a", rows: [] })).toBe("7df1a84ab1ba4ced"); // FNV-1a 64 of '["a",null,null,false,[]]', worked out in Python
});

test("viewedKey: repos, hosts, machines and numbers stay apart, with no joining collisions", () => {
  const k = (o) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: 1, ...o });
  const keys = [k({}), k({ machine: "n" }), k({ host: "g" }), k({ nwo: "o/s" }), k({ number: 2 }), k({ machine: "m:h", host: "" }), k({ machine: "m", host: ":h" })];
  expect(new Set(keys).size).toBe(keys.length);
});

test("prKey: the host from the forge's address, else the repo's path; the machine; nothing but a PR has one", () => {
  const s = (more = {}, info = {}) => ({ id: { repo: "/r/shop", machine: null }, entry: 7, ...more, info: { nwo: "a/b", url: "https://github.com/a/b", ...info } });
  expect(prKey(s())).toBe(viewedKey({ machine: null, host: "github.com", nwo: "a/b", number: 7 }));
  expect(prKey(s({}, { url: "https://gitlab.example.com/a/b" }))).toBe(viewedKey({ machine: null, host: "gitlab.example.com", nwo: "a/b", number: 7 }));
  expect(prKey(s({}, { url: "https://github.com:8443/a/b" }))).toBe(viewedKey({ machine: null, host: "/r/shop", nwo: "a/b", number: 7 }));
  expect(prKey(s({ id: { repo: "/r/shop", machine: "box" } }))).toBe(viewedKey({ machine: "box", host: "github.com", nwo: "a/b", number: 7 }));
  const keys = [s(), s({}, { nwo: "a/c", url: "https://github.com/a/c" }), s({}, { url: "https://ghe.example.com/a/b" }), s({ id: { repo: "/r/shop", machine: "box" } })].map(prKey);
  expect(new Set(keys).size).toBe(4);
  expect([prKey(s({ entry: "local" })), prKey(s({ entry: "log" })), prKey({ entry: 7, id: { repo: "/r" } }), prKey(null), prKey({ ...s(), info: {} })]).toEqual([null, null, null, null, null]);
});

test("setViewed and isViewed: tick, clear on change, stay on other changes, never mutate", () => {
  const [a1, b1] = diff(A, B);
  const frozen = Object.freeze({});
  const one = tick(frozen, key, a1, true, 1);
  expect(one).not.toBe(frozen);
  expect(frozen).toEqual({});
  expect(seen(one, key, a1)).toBe(true);
  expect(seen(one, key, b1)).toBe(false);
  const snapshot = structuredClone(one);
  expect(seen(one, key, diff(A.replace("+new", "+newer"))[0])).toBe(false);
  expect(seen(one, key, copy(a1, { path: "z.js" }))).toBe(false);
  expect(seen(one, key, copy(a1, { status: "renamed" }))).toBe(false);
  const opened = { ...a1, rows: [...a1.rows, { kind: "context", old: 9, new: 9, text: "h", hunk: -1, extra: true }] };
  expect(seen(one, key, opened)).toBe(true);
  expect(seen(JSON.parse(JSON.stringify(one)), key, diff(A)[0])).toBe(true);
  expect(seen(one, viewedKey({ machine: "m", host: "github.com", nwo: "o/other", number: 7 }), a1)).toBe(false);
  expect(seen(one, viewedKey({ machine: "m", host: "gitlab.com", nwo: "o/r", number: 7 }), a1)).toBe(false);
  expect(seen(one, viewedKey({ machine: "n", host: "github.com", nwo: "o/r", number: 7 }), a1)).toBe(false);
  const two = tick(one, key, b1, true, 2);
  expect(one).toEqual(snapshot);
  expect(seen(two, key, a1) && seen(two, key, b1)).toBe(true);
  const off = tick(two, key, a1, false, 3);
  expect(seen(off, key, a1)).toBe(false);
  expect(seen(off, key, b1)).toBe(true);
  expect(seen(two, key, a1)).toBe(true);
});

test("setViewed: keeps the 50 most recently changed PRs and drops the oldest", () => {
  let all = {};
  for (let n = 1; n <= 50; n++) all = tick(all, viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n }), a, true, n * 10);
  const k = (n) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n });
  all = tick(all, k(1), a, true, 1000); // PR 1 is now the newest
  all = tick(all, k(51), a, true, 1001);
  expect(Object.keys(all).length).toBe(50);
  expect(seen(all, k(2), a)).toBe(false);
  expect(seen(all, k(1), a)).toBe(true);
  expect(seen(all, k(51), a)).toBe(true);
  expect(seen(all, k(3), a)).toBe(true);
});

test("setViewed: a tick made after the clock was set back is kept, and still counts as the newest", () => {
  const k = (n) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n });
  let all = {};
  for (let n = 1; n <= 50; n++) all = tick(all, k(n), a, true, 1e12 + n);
  all = tick(all, k(51), a, true, 1); // the clock went back
  expect([Object.keys(all).length, seen(all, k(51), a), seen(all, k(1), a)]).toEqual([50, true, false]);
  all = tick(all, k(52), a, true, 2);
  expect([seen(all, k(51), a), seen(all, k(52), a), seen(all, k(2), a)]).toEqual([true, true, false]);
  const off = tick(all, k(51), a, false, 3); // untick: the PR has no ticks left, so it goes
  expect([Object.keys(off).length, seen(off, k(52), a)]).toEqual([49, true]);
});

test("setViewed: with the clock set back, each tick still counts as newer than the one before, past 50 PRs", () => {
  const k = (n) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n });
  let all = tick({}, k(0), a, true, 1e12);
  for (let n = 1; n <= 51; n++) {
    all = tick(all, k(n), a, true, 5); // the clock went back
    expect([n, seen(all, k(n), a)]).toEqual([n, true]);
  }
  expect([Object.keys(all).length, seen(all, k(0), a), seen(all, k(1), a), seen(all, k(2), a)]).toEqual([50, false, false, true]);
});

test("a binary file, or one with no text (an empty new file, a new mode, a pure rename), can't be ticked", () => {
  const [bin] = diff("diff --git a/i.png b/i.png", "Binary files a/i.png and b/i.png differ");
  const [empty] = diff("diff --git a/e b/e", "new file mode 100644");
  const [mode] = diff("diff --git a/run.sh b/run.sh", "old mode 100644", "new mode 100755");
  const [moved] = diff("diff --git a/x b/y", "similarity index 100%", "rename from x", "rename to y");
  for (const f of [bin, empty, mode, moved]) {
    expect(markOf(f)).toBeNull();
    expect(tick({}, key, f, true, 1)).toEqual({});
    expect(seen({ [key]: { at: 1, files: { [f.path]: fileMark(f) } } }, key, f)).toBe(false);
    expect(isViewed({ [key]: { at: 1, files: { [f.path]: fileMark(f) } } }, key, f.path, null)).toBe(false);
  }
  expect(markOf(a)).toBe(fileMark(a));
  expect(markOf({ ...a, binary: true })).toBeNull(); // whatever rows it's given
});

test("viewedCount: only files that can be ticked count; nothing until every mark is worked out, or when none can be ticked", () => {
  const [a1, b1] = diff(A, B);
  const [bin] = diff("diff --git a/i.png b/i.png", "Binary files a/i.png and b/i.png differ");
  const files = [a1, b1, bin].map((f) => ({ ...f, mark: markOf(f) }));
  const all = tick({}, key, a1, true, 1);
  expect(viewedCount(all, key, files)).toEqual({ viewed: 1, of: 2 });
  expect(viewedCount({}, key, files)).toEqual({ viewed: 0, of: 2 });
  expect(viewedCount(all, key, [...files, { ...a1, path: "later.js" }])).toBeNull(); // one not worked out yet
  expect(viewedCount(all, key, [files[2]])).toBeNull();
  expect(viewedCount(all, null, files)).toBeNull();
  expect(viewedCount(all, key, [])).toBeNull();
  expect(viewedCount("junk", key, files)).toEqual({ viewed: 0, of: 2 });
});

test("damaged saved data never throws and is never trusted", () => {
  const good = tick({}, key, a, true, 5);
  const junk = [undefined, null, 7, "x", [], [1], { [key]: null }, { [key]: 4 }, { [key]: { at: "x", files: {} } }, { [key]: { at: 1, files: null } },
    { [key]: { at: 1, files: [fileMark(a)] } }, { [key]: { at: 1, files: { [a.path]: 5 } } }];
  for (const j of junk) {
    expect(seen(j, key, a)).toBe(false);
    expect(() => tick(j, key, a, true, 1)).not.toThrow();
    expect(seen(tick(j, key, a, true, 1), key, a)).toBe(true);
    expect(() => tick(j, key, a, false, 1)).not.toThrow();
  }
  expect(seen(good, key, null)).toBe(false);
  expect(seen(good, key, {})).toBe(false);
  expect(() => tick(good, key, undefined, true, 1)).not.toThrow();
  expect(() => fileMark({})).not.toThrow();
  expect(() => setViewed(good, key, 5, "m", true, 1)).not.toThrow();
  expect(setViewed(good, key, 5, "m", true, 1)).toEqual(good);
  const mixed = tick({ bad: 3, [key]: { at: "x" } }, viewedKey({ machine: "n", host: "h", nwo: "o/r", number: 1 }), a, true, 2);
  expect(Object.keys(mixed).length).toBe(1);
});

test("keys such as __proto__ and constructor are plain data", () => {
  for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    const f = { ...a, path: name };
    expect(seen({}, name, f)).toBe(false);
    expect(seen(JSON.parse(`{"${name}":{"at":1,"files":{}}}`), name, f)).toBe(false);
    const all = tick({}, name, f, true, 1);
    expect(seen(all, name, f)).toBe(true);
    expect(seen(all, name, { ...f, path: "other" })).toBe(false);
    expect(seen(JSON.parse(JSON.stringify(all)), name, f)).toBe(true);
    expect({}.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(all)).toBe(Object.prototype);
  }
  expect(seen({}, "x", { ...a, path: "__proto__" })).toBe(false);
});

// markFiles, with a cx whose sleep(0) waits for the test: each wait is a new turn in Herdr.
function turns() {
  const waits = [];
  const cx = { notified: 0, notify() { cx.notified++; }, spawn: (task) => task(cx), sleep: (ms) => new Promise((wake) => waits.push({ ms, wake })) };
  const next = async () => { const w = waits.shift(); w?.wake(); for (let i = 0; i < 5; i++) await Promise.resolve(); return Boolean(w); };
  const finish = async () => { let n = 0; while (await next()) n++; return n; };
  return { cx, waits, next, finish };
}
const big = (path, n) => parseDiff([`diff --git a/${path} b/${path}`, `@@ -0,0 +1,${n} @@`, ...Array.from({ length: n }, (_, i) => `+line ${i} ${"x".repeat(40)}`)].join("\n"))[0];

test("markFiles: marks each file once, a step of characters a turn, the same as fileMark; none before its first wait", async () => {
  for (const step of [1000, 4096, 7, 1e9]) {
    const [bin] = diff("diff --git a/i.png b/i.png", "Binary files a/i.png and b/i.png differ");
    const d = { files: [big("a.js", 300), bin, big("b.js", 50)] };
    const t = turns();
    markFiles(d, t.cx, step);
    expect([d.files.map((f) => f.mark), t.waits.map((w) => w.ms), t.cx.notified]).toEqual([[undefined, undefined, undefined], [0], 0]);
    const n = await t.finish();
    expect(d.files.map((f) => f.mark)).toEqual([fileMark(d.files[0]), null, fileMark(d.files[2])]);
    const chars = JSON.stringify(["a.js", "a.js", "modified", false, d.files[0].rows.map((r) => [r.kind, r.old, r.new, r.text])]).length;
    if (step === 1000) expect(n).toBeGreaterThan(chars / 1000);
    if (step === 1e9) expect(n).toBe(1);
    expect([t.cx.notified, d.marking]).toEqual([1, false]);
  }
});

test("markFiles: one task for a diff state; files replaced meanwhile are marked instead, and the old ones dropped", async () => {
  const d = { files: [big("a.js", 300)] };
  const t = turns();
  markFiles(d, t.cx, 1000);
  markFiles(d, t.cx, 1000);
  expect(t.waits.length).toBe(1);
  await t.next(); await t.next();
  const old = d.files[0];
  d.files = [big("c.js", 20), big("d.js", 20)];
  markFiles(d, t.cx, 1000); // as applyDiff's caller does
  await t.finish();
  expect([old.mark, d.files.map((f) => f.mark)]).toEqual([undefined, d.files.map(fileMark)]);
  expect(t.cx.notified).toBe(1);
  markFiles(d, t.cx, 1000); // all marked: nothing to do, and nothing hashed again
  await t.finish();
  expect(d.files.map((f) => f.mark)).toEqual(d.files.map(fileMark));
});

test("markFiles: while one commit's files show, the PR's own (kept in d.full) are marked, not the commit's", async () => {
  const own = [big("a.js", 30)], commit = [big("a.js", 3)];
  const d = { files: commit, full: { files: own } };
  const t = turns();
  markFiles(d, t.cx);
  await t.finish();
  expect([own[0].mark, commit[0].mark]).toEqual([fileMark(own[0]), undefined]);
});

test("markFiles: Show the whole file while a mark is worked out still gives the mark of the PR's own changed rows", async () => {
  const body = (from, n) => Array.from({ length: n }, (_, i) => `+line ${from + i} ${"x".repeat(40)}`);
  const text = ["diff --git a/a.js b/a.js", "@@ -1,0 +11,200 @@", ...body(11, 200), "@@ -1,0 +300,200 @@", ...body(300, 200)].join("\n");
  const fresh = fileMark(parseDiff(text)[0]);
  for (const at of [0, 201, 402]) { // above the first hunk, above the second, and after the last
    const f = parseDiff(text)[0], d = { files: [f] }, t = turns();
    f.lines = Array.from({ length: 600 }, (_, i) => `l${i}`);
    markFiles(d, t.cx, 1000);
    for (let i = 0; i < 6; i++) await t.next(); // part way through the file
    expect(f.mark).toBeUndefined();
    f.rows.splice(at, 0, ...hiddenRows(f.rows, f.lines, at)); // what expand() does
    await t.finish();
    expect([at, f.mark, fileMark(f)]).toEqual([at, fresh, fresh]);
  }
});

// FNV-1a 64 of the whole text fileMark stands for, worked out at once.
function wholeMark(f) {
  const text = JSON.stringify([f.path, f.oldPath, f.status, Boolean(f.binary), f.rows.filter((r) => !r?.extra).map((r) => [r?.kind, r?.old, r?.new, r?.text])]);
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) h = ((h ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(16).padStart(16, "0");
}

test("markFiles and fileMark: the text a row at a time and a long row in slices give the whole text's mark", async () => {
  const odd = `"\\\u0001\u2028😀x\ud800y\udc00😀`; // escapes, a pair, and lone halves of one
  const long = { ...a, rows: [{ kind: "add", old: null, new: 1, text: Array.from({ length: 12 }, () => odd).join("é") }, { kind: "context" }, null, { kind: "del", old: 2, text: 5 }] };
  for (const step of [1, 2, 3, 7, 1000]) {
    const d = { files: [structuredClone(long)] };
    const t = turns();
    markFiles(d, t.cx, step);
    await t.finish();
    expect([step, d.files[0].mark, fileMark(long)]).toEqual([step, wholeMark(long), wholeMark(long)]);
  }
});

test("markFiles: no turn builds much more than a step of the text it hashes, even for one long row", async () => {
  const real = JSON.stringify;
  for (const f of [big("a.js", 4000), { ...a, rows: [{ kind: "add", old: null, new: 1, text: "y".repeat(150000) }] }]) {
    const d = { files: [f] };
    const t = turns();
    let built = 0, most = 0;
    JSON.stringify = (...args) => { const out = real(...args); built += out?.length ?? 0; return out; };
    try {
      markFiles(d, t.cx, 1000);
      while (t.waits.length) { most = Math.max(most, built); built = 0; await t.next(); }
    } finally { JSON.stringify = real; }
    expect([Math.max(most, built) <= 2000 + 100, d.files[0].mark]).toEqual([true, wholeMark(f)]);
  }
});

test("markFiles: a run that never ends holds up only its own files; one left behind ends without marking or notifying", async () => {
  const d = { files: [big("a.js", 300)] };
  const t = turns();
  markFiles(d, t.cx, 1000);
  const stuck = t.waits.shift(); // its wait never ends, as if killed
  markFiles(d, t.cx, 1000);
  expect(t.waits.length).toBe(0);
  const old = d.files[0];
  d.files = [big("a.js", 30)];
  markFiles(d, t.cx, 1000);
  await t.finish();
  expect([old.mark, d.files[0].mark, d.marking, t.cx.notified]).toEqual([undefined, fileMark(d.files[0]), false, 1]);
  stuck.wake();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect([old.mark, d.marking, t.cx.notified]).toEqual([undefined, false, 1]);
});

test("markFiles: a failed wait leaves no tick and lets the next one start", async () => {
  const d = { files: [big("a.js", 300)] };
  const cx = { notify() {}, spawn: (task) => task(cx), sleep: () => Promise.reject(new Error("gone")) };
  markFiles(d, cx, 1000);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect([d.files[0].mark, d.marking]).toEqual([undefined, false]);
});
