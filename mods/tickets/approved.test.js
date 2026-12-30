// The foot of an approved ticket: when Merge can be pressed, why not, and the last look first.
import { expect, test } from "bun:test";
import { colors, stand } from "../stand-ins.js";
import { replay } from "./lib.js";
stand.herdr = { exec: async () => ({ code: 1, stdout: "", stderr: "x" }), appHome: () => "/h" };
const { approvedFoot } = await import("./approved.js"), { lastLook } = await import("./last-look.js");

const t = replay([{ type: "created", id: "T1", title: "Limits", repo: "/w/api", from: "main", asked: "x", h: "codex", rev: "claude" }, { type: "opened", path: "/p", branch: "ticket/t1", base: "0" }, { type: "spec", what: "w" },
  { type: "plan", parts: [{ name: "A", asked: "a" }], want: [{ what: "In the app", cmd: "go", app: true }, { what: "It reads well" }] }, { type: "started", plan: 3 }, { type: "handin", n: 1, head: "a1", diff: [4, 1, 1], paths: ["b.js"] },
  { type: "reviewed", n: 1, head: "a1", problems: [] }, { type: "tried", n: null, cmd: "go", on: "a1", got: "passed" }, { type: "approved", n: null, head: "a1" }].map((e, i) => ({ at: i, ...e })));
const fine = { tip: "0", has: true, there: false, clash: 0, busy: false, remote: false, at: "/w/api" };
const view = (f, more) => ({ stands: f ? { T1: f } : {}, merging: null, presses: [], press(_t, id, label) { this.presses.push(id); return { child: null, label }; }, ...approvedFoot, ...lastLook, picksOf: () => ({}), ...more });
const drawn = (v, x = t) => { stand.said.length = 0; const box = v.approvedFoot(colors, x, null); return box && { said: [...stand.said], can: v.presses }; };

test("ready: you're shown what goes in and what wasn't checked, before anything does", () => {
  expect(drawn(view(fine))).toEqual({ said: ["1 check passed with the latest main"], can: ["tk-merge", "tk-no"] });
  const last = drawn(view(fine, { merging: "T1" })); expect(last.can).toEqual(["tk-merge-yes", "tk-merge-no"]);
  expect(last.said).toEqual(["Merge into main?", "1 step, 1 file, +4 −1. It stays on this Mac, and so do the branch ticket/t1 and its folder.", "Not checked: It reads well"]);
});
test("not ready: no Merge, why, and the one thing that helps; the last look goes away with it", () => {
  for (const [f, says, can] of [[null, "Looking at main…", ["tk-no"]], [{ ...fine, has: false }, "main has moved since the checks ran", ["tk-merge-act", "tk-no"]], [{ ...fine, has: false, clash: 2 }, "It conflicts with main in 2 files", ["tk-merge-act", "tk-no"]],
    [{ ...fine, busy: true }, "main has uncommitted work in its folder", ["tk-merge-see", "tk-no"]], [{ error: "gone" }, "Git couldn't read main: gone", ["tk-no"]]]) expect(drawn(view(f, { merging: "T1" }))).toEqual({ said: [says], can });
  expect(drawn(view(fine), { ...t, approved: null })).toBe(null); expect(drawn(view(fine), { ...t, merged: { commit: "b" } })).toBe(null);
});
