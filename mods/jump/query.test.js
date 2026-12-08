// What a typed prefix means (query.js): one known letter and a colon at the start picks a source; ":" lists them.
import { test, expect } from "bun:test";
import { parseQuery, prefixRows, SOURCES } from "./query.js";
import { rowKey } from "./lib.js";

test("parseQuery: one known letter and a colon at the start picks a source", () => {
  expect(parseQuery("s:card")).toEqual({ source: "s", list: false, text: "card" });
  expect(parseQuery("s:")).toEqual({ source: "s", list: false, text: "" });
  expect(parseQuery("  s:card")).toEqual({ source: "s", list: false, text: "card" });
});

test("parseQuery: anything else is searched as typed", () => {
  for (const t of ["fix: typo", "feat:x", "c:card", "card", "/card", ""]) expect(parseQuery(t)).toEqual({ source: null, list: false, text: t });
});

test("parseQuery: a colon alone lists the prefixes", () => {
  for (const t of [":", ": ", " :"]) expect(parseQuery(t)).toEqual({ source: null, list: true, text: "" });
});

test("prefixRows: one row per source, keyed for the highlight", () => {
  expect(prefixRows().map((r) => [r.kind, r.key, r.label])).toEqual(SOURCES.map((s) => ["prefix", s.key, s.label]));
  expect(rowKey(prefixRows()[0])).toBe("prefix:s");
});
