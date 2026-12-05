// What a space that isn't a Git repo says on its card (space-card.js), as parts for card().
import { test, expect } from "bun:test";
import { spaceParts, busiest } from "./space-card.js";

const BASE = { folder: "/h/notes", machine: null, agents: [], task: "", noGit: false, home: "/h" };
const parts = (more) => spaceParts({ ...BASE, ...more });

test("a plain folder with no agents: its folder, ~ for home, and the note only when Git said no repo", () => {
  expect(parts({ noGit: true })).toEqual({ folder: "~/notes", agents: null, latest: null, note: { text: "Not a Git repo", kind: "quiet" } });
  expect(parts({}).note).toBe(null); // couldn't ask, or not asked yet
});

test("~ only for this computer's home, by whole names; an empty folder is its machine's home", () => {
  expect([parts({ machine: undefined }).folder, parts({ folder: "/h" }).folder, parts({ folder: "/hx/a" }).folder, parts({ machine: "box" }).folder,
    parts({ home: undefined }).folder, parts({ folder: "" }).folder, parts({ folder: "", machine: "box" }).folder])
    .toEqual(["~/notes", "~", "/hx/a", "/h/notes", "/h/notes", "~", "~"]);
});

test("its agents counted by state, most urgent first, and the task on its own line, cleaned", () => {
  const agents = ["working", "idle", "blocked", "working", "done", "unknown"].map((status, n) => ({ status, n }));
  expect(parts({ agents, task: "  Add\na search " })).toMatchObject({ agents: "1 needs you · 1 finished · 2 working · 1 idle", latest: { text: "Add a search", kind: "task" } });
  expect([busiest(agents).n, busiest(agents.filter((a) => a.status !== "blocked")).n, busiest([]), busiest([{ status: "unknown" }])]).toEqual([2, 4, null, null]);
  expect(parts({ agents: [{ status: "idle" }], task: null })).toMatchObject({ agents: "1 idle", latest: null });
});
