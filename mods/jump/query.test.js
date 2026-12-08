// What a typed prefix means (query.js): one known letter and a colon at the start picks a source; else searched as typed.
import { test, expect } from "bun:test";
import { parseQuery } from "./query.js";

test("parseQuery: one known letter and a colon at the start picks a source", () => {
  expect(parseQuery("s:card")).toEqual({ source: "s", text: "card" });
  expect(parseQuery("s:")).toEqual({ source: "s", text: "" });
  expect(parseQuery("  s:card")).toEqual({ source: "s", text: "card" });
  expect(parseQuery("c:tax")).toEqual({ source: "c", text: "tax" });
});

test("parseQuery: anything else, a colon alone too, is searched as typed (no prefix searches everything)", () => {
  for (const t of ["fix: typo", "feat:x", "x:card", "card", "/card", "", ":", " : "]) expect(parseQuery(t)).toEqual({ source: null, text: t });
});
