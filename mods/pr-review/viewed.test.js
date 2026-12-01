import { test, expect } from "bun:test";
import { parseDiff } from "./lib.js";
import { fileMark, viewedKey, isViewed, setViewed } from "./viewed.js";

const diff = (...files) => parseDiff(files.join("\n"));
const A = ["diff --git a/a.js b/a.js", "@@ -1,2 +1,2 @@", " x", "-old", "+new"].join("\n");
const B = ["diff --git a/b.js b/b.js", "@@ -1 +1 @@", "-b", "+c"].join("\n");
const key = viewedKey({ machine: "m", host: "github.com", nwo: "o/r", number: 7 });
const [a] = diff(A);
const copy = (f, over) => ({ ...structuredClone(f), ...over });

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

test("viewedKey: repos, hosts, machines and numbers stay apart, with no joining collisions", () => {
  const k = (o) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: 1, ...o });
  const keys = [k({}), k({ machine: "n" }), k({ host: "g" }), k({ nwo: "o/s" }), k({ number: 2 }), k({ machine: "m:h", host: "" }), k({ machine: "m", host: ":h" })];
  expect(new Set(keys).size).toBe(keys.length);
});

test("setViewed and isViewed: tick, clear on change, stay on other changes, never mutate", () => {
  const [a1, b1] = diff(A, B);
  const frozen = Object.freeze({});
  const one = setViewed(frozen, key, a1, true, 1);
  expect(one).not.toBe(frozen);
  expect(frozen).toEqual({});
  expect(isViewed(one, key, a1)).toBe(true);
  expect(isViewed(one, key, b1)).toBe(false);
  const snapshot = structuredClone(one);
  expect(isViewed(one, key, diff(A.replace("+new", "+newer"))[0])).toBe(false);
  expect(isViewed(one, key, copy(a1, { path: "z.js" }))).toBe(false);
  expect(isViewed(one, key, copy(a1, { status: "renamed" }))).toBe(false);
  const opened = { ...a1, rows: [...a1.rows, { kind: "context", old: 9, new: 9, text: "h", hunk: -1, extra: true }] };
  expect(isViewed(one, key, opened)).toBe(true);
  expect(isViewed(JSON.parse(JSON.stringify(one)), key, diff(A)[0])).toBe(true);
  expect(isViewed(one, viewedKey({ machine: "m", host: "github.com", nwo: "o/other", number: 7 }), a1)).toBe(false);
  const two = setViewed(one, key, b1, true, 2);
  expect(one).toEqual(snapshot);
  expect(isViewed(two, key, a1) && isViewed(two, key, b1)).toBe(true);
  const off = setViewed(two, key, a1, false, 3);
  expect(isViewed(off, key, a1)).toBe(false);
  expect(isViewed(off, key, b1)).toBe(true);
  expect(isViewed(two, key, a1)).toBe(true);
});

test("setViewed: keeps the 50 most recently changed PRs and drops the oldest", () => {
  let all = {};
  for (let n = 1; n <= 50; n++) all = setViewed(all, viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n }), a, true, n * 10);
  const k = (n) => viewedKey({ machine: "m", host: "h", nwo: "o/r", number: n });
  all = setViewed(all, k(1), a, true, 1000); // PR 1 is now the newest
  all = setViewed(all, k(51), a, true, 1001);
  expect(Object.keys(all).length).toBe(50);
  expect(isViewed(all, k(2), a)).toBe(false);
  expect(isViewed(all, k(1), a)).toBe(true);
  expect(isViewed(all, k(51), a)).toBe(true);
  expect(isViewed(all, k(3), a)).toBe(true);
});

test("a binary file or one with no text can't be ticked", () => {
  const [bin] = diff("diff --git a/i.png b/i.png", "Binary files a/i.png and b/i.png differ");
  const [empty] = diff("diff --git a/e b/e", "new file mode 100644");
  for (const f of [bin, empty]) {
    expect(setViewed({}, key, f, true, 1)).toEqual({});
    expect(isViewed({ [key]: { at: 1, files: { [f.path]: fileMark(f) } } }, key, f)).toBe(false);
  }
});

test("damaged saved data never throws and is never trusted", () => {
  const good = setViewed({}, key, a, true, 5);
  const junk = [undefined, null, 7, "x", [], [1], { [key]: null }, { [key]: 4 }, { [key]: { at: "x", files: {} } }, { [key]: { at: 1, files: null } },
    { [key]: { at: 1, files: [fileMark(a)] } }, { [key]: { at: 1, files: { [a.path]: 5 } } }];
  for (const j of junk) {
    expect(isViewed(j, key, a)).toBe(false);
    expect(() => setViewed(j, key, a, true, 1)).not.toThrow();
    expect(isViewed(setViewed(j, key, a, true, 1), key, a)).toBe(true);
    expect(() => setViewed(j, key, a, false, 1)).not.toThrow();
  }
  expect(isViewed(good, key, null)).toBe(false);
  expect(isViewed(good, key, {})).toBe(false);
  expect(() => setViewed(good, key, undefined, true, 1)).not.toThrow();
  expect(() => fileMark({})).not.toThrow();
  const mixed = setViewed({ bad: 3, [key]: { at: "x" } }, viewedKey({ machine: "n", host: "h", nwo: "o/r", number: 1 }), a, true, 2);
  expect(Object.keys(mixed).length).toBe(1);
});

test("keys such as __proto__ and constructor are plain data", () => {
  for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    const f = { ...a, path: name };
    expect(isViewed({}, name, f)).toBe(false);
    expect(isViewed(JSON.parse(`{"${name}":{"at":1,"files":{}}}`), name, f)).toBe(false);
    const all = setViewed({}, name, f, true, 1);
    expect(isViewed(all, name, f)).toBe(true);
    expect(isViewed(all, name, { ...f, path: "other" })).toBe(false);
    expect(isViewed(JSON.parse(JSON.stringify(all)), name, f)).toBe(true);
    expect({}.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(all)).toBe(Object.prototype);
  }
  expect(isViewed({}, "x", { ...a, path: "__proto__" })).toBe(false);
});
