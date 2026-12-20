import { test, expect } from "bun:test";
import { columnsOf, fitColumns, TABLES } from "./columns.js";

test("columns are left out, least useful first, until the names have room", () => {
  const cols = [["a", 100], ["b", 100], ["c", 50]];
  expect([...fitColumns(400, 100, cols)]).toEqual(["a", "b", "c"]); // 100 + 3 gaps of 8 + 250 = 374
  expect([...fitColumns(373, 100, cols)]).toEqual(["a", "b"]);
  expect([...fitColumns(210, 100, cols)]).toEqual(["a"]);
  expect([...fitColumns(50, 100, cols)]).toEqual([]);
});

test("a column that doesn't fit isn't jumped for a smaller, less useful one", () => {
  expect([...fitColumns(170, 100, [["a", 50], ["b", 100], ["c", 1]])]).toEqual(["a"]);
});

test("the sorted column comes first, so the arrow never sits on a hidden one", () => {
  expect([...fitColumns(210, 100, [["a", 100], ["b", 100]], "b")]).toEqual(["b"]);
  expect([...fitColumns(210, 100, [["a", 100], ["b", 100]], "gone")]).toEqual(["a"]);
});

test("every table fits its card at any width the panel can have, and shows a figure", () => {
  for (const [id, { name, cols, edge }] of Object.entries(TABLES)) for (let width = 350; width <= 1400; width += 10) {
    const room = width - edge, shown = fitColumns(room, name, cols);
    expect([id, width, shown.size > 0]).toEqual([id, width, true]);
    const used = name + cols.filter(([c]) => shown.has(c)).reduce((sum, [, w]) => sum + w + 8, 0);
    expect(used).toBeLessThanOrEqual(room);
  }
});

test("wide panels keep every column", () => {
  for (const { name, cols, edge } of Object.values(TABLES)) expect(fitColumns(800 - edge, name, cols).size).toBe(cols.length);
});

test("Compare's last column standing is whether the work held up, which its note is about", () => {
  expect([...columnsOf("compare", 380)]).toEqual(["held"]);
  expect([...columnsOf("compare", 450)]).toEqual(["held", "smooth"]);
});
