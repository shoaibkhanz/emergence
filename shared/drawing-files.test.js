import { test, expect } from "bun:test";
import { listed, shapesIn } from "./drawing-files.js";

test("listed: stat's lines -> each drawing's name, size, sum (size:mtime, as index.json keeps it) and time; names with spaces kept", () => {
  expect(listed("120 1700000000 a b.excalidraw\njunk\n\n9 5 c.excalidraw\n")).toEqual([
    { name: "a b.excalidraw", size: 120, sum: "120:1700000000", modified: 1700000000000 }, { name: "c.excalidraw", size: 9, sum: "9:5", modified: 5000 }]);
});

test("shapesIn: shapes, not deleted ones or the words inside a shape", () => {
  expect(shapesIn([{ type: "rectangle" }, { type: "text", containerId: "r" }, { type: "text" }, { type: "ellipse", isDeleted: true }, null])).toBe(2);
});
