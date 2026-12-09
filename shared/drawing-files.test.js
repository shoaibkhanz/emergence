import { test, expect } from "bun:test";
import { listed, shapesIn, LIST, atVersion } from "./drawing-files.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("listed: stat's lines -> each drawing's name, size, sum (size:mtime, as index.json keeps it) and time; names with spaces kept", () => {
  expect(listed("120 1700000000 a b.excalidraw\njunk\n\n9 5 c.excalidraw\n")).toEqual([
    { name: "a b.excalidraw", size: 120, sum: "120:1700000000", modified: 1700000000000 }, { name: "c.excalidraw", size: 9, sum: "9:5", modified: 5000 }]);
});

test("shapesIn: shapes, not deleted ones or the words inside a shape", () => {
  expect(shapesIn([{ type: "rectangle" }, { type: "text", containerId: "r" }, { type: "text" }, { type: "ellipse", isDeleted: true }, null])).toBe(2);
});

// macOS only, like Herdr: LIST is BSD stat (-f is a format there, a file system's status on Linux CI).
test.skipIf(process.platform !== "darwin")("LIST: exits 0 with nothing for an empty folder (no drawings), 1 for a missing one, and lists only drawings", () => {
  const dir = mkdtempSync(join(tmpdir(), "drawings-"));
  const run = (d) => Bun.spawnSync(["sh", "-c", LIST, "sh", d]);
  const empty = run(dir);
  expect([empty.exitCode, empty.stdout.toString()]).toEqual([0, ""]);
  expect(run(join(dir, "missing")).exitCode).toBe(1);
  writeFileSync(join(dir, "a b.excalidraw"), "12345");
  writeFileSync(join(dir, "notes.txt"), "x");
  const one = run(dir);
  expect([one.exitCode, listed(one.stdout.toString()).map((f) => [f.name, f.size])]).toEqual([0, [["a b.excalidraw", 5]]]);
});

test.skipIf(process.platform !== "darwin")("atVersion: true only while the file is still that size:mtime (a picture is drawn for the version asked, never a newer one under its name)", async () => {
  const { mkdtempSync, writeFileSync, statSync } = await import("node:fs");
  const d = mkdtempSync(`${process.env.TMPDIR ?? "/tmp"}/at-version-`), f = `${d}/a.excalidraw`;
  writeFileSync(f, "{}");
  const st = statSync(f), sum = `${st.size}:${Math.floor(st.mtimeMs / 1000)}`;
  const exec = async (cmd, args) => { const p = Bun.spawnSync([cmd, ...args]); return { code: p.exitCode, stdout: p.stdout.toString() }; };
  expect([await atVersion(exec, f, sum), await atVersion(exec, f, "1:2"), await atVersion(exec, `${d}/gone.excalidraw`, sum)]).toEqual([true, false, false]);
});
