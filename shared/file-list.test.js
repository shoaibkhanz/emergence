import { beforeEach, expect, test } from "bun:test";
import { colors, stand } from "../mods/stand-ins.js";
const { fileList, fileOrder, fileTree, listShown, showFiles } = await import("./file-list.js");

const files = ["src/lib/b.ts", "src/lib/a.ts", "README.md", "src/z.ts"].map((path) => ({ path })), cx = { notify() {} };
let kept;
beforeEach(() => { kept = {}; stand.said = []; stand.clicks = {}; stand.herdr = { shared: (k) => kept[k], setShared: (k, v) => { kept[k] = v; } }; });

test("folders come first, a lone folder folds into its parent, and the arrows follow the rows", () => {
  expect(fileTree([{ path: "a/b/c.js" }])).toEqual([{ dir: true, name: "a/b", depth: 0 }, { fi: 0, name: "c.js", depth: 1 }]);
  expect(fileOrder(files)).toEqual([1, 0, 3, 2]);
});

test("file tree: folders first, folder chains fold, indices kept", () => {
  const files = ["src/lib/b.js", "README.md", "src/lib/a.js", "src/main.js", "docs/specs/x.md"].map((path) => ({ path }));
  expect(fileTree(files)).toEqual([
    { dir: true, name: "docs/specs", depth: 0 }, { fi: 4, name: "x.md", depth: 1 },
    { dir: true, name: "src", depth: 0 }, { dir: true, name: "lib", depth: 1 }, { fi: 2, name: "a.js", depth: 2 }, { fi: 0, name: "b.js", depth: 2 },
    { fi: 3, name: "main.js", depth: 1 },
    { fi: 1, name: "README.md", depth: 0 },
  ]);
});

test("a click opens that file, and the count says what the list holds", () => {
  let got;
  fileList(colors, { files, on: 0, pick: (fi) => { got = fi; }, note: ", 2 viewed" });
  expect(stand.said).toContain("4 files, 2 viewed");
  const row = fileTree(files).findIndex((r) => r.fi === 3);
  stand.clicks[`tree-${row}`]({}, cx);
  expect(got).toBe(3);
});

test("hidden in one viewer is hidden in all, and the button that says how many brings it back", () => {
  expect(listShown()).toBe(true);
  fileList(colors, { files, on: 0, pick() {} });
  stand.clicks["files-hide"]({}, cx);
  expect(listShown()).toBe(false);
  showFiles(colors, 4);
  expect(stand.said).toContain("4 files");
  stand.clicks["files-show"]({}, cx);
  expect(listShown()).toBe(true);
});

test("a list that fills the area has nothing to hide", () => {
  fileList(colors, { files, on: 0, pick() {}, place: "full" });
  expect(stand.clicks["files-hide"]).toBeUndefined();
});
