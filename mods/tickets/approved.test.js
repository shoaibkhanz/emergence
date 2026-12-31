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
  expect(last.said).toEqual(["Merge into main?", "1 sub-ticket, 1 file, +4 −1. It stays on this Mac, and so do the branch ticket/t1 and its folder.", "Not checked: It reads well"]);
});
test("not ready: no Merge, why, and the one thing that helps; the last look goes away with it", () => {
  for (const [f, says, can] of [[null, "Looking at main…", ["tk-no"]], [{ ...fine, has: false }, "main has moved since the checks ran", ["tk-merge-act", "tk-no"]], [{ ...fine, has: false, clash: 2 }, "It conflicts with main in 2 files", ["tk-merge-act", "tk-no"]],
    [{ ...fine, busy: true }, "main has uncommitted work in its folder", ["tk-merge-see", "tk-no"]], [{ error: "gone" }, "Git couldn't read main: gone", ["tk-no"]]]) expect(drawn(view(f, { merging: "T1" }))).toEqual({ said: [says], can });
  expect(drawn(view(fine), { ...t, approved: null })).toBe(null); expect(drawn(view(fine), { ...t, merged: { commit: "b" } })).toBe(null);
});
test("a repository with a server: the last look says where it goes and as whom, with the words you can change", () => {
  const server = { remote: "origin", base: "trunk", ref: "refs/remotes/origin/trunk", tip: "0" }, f = { ...fine, server, extra: 0, pull: null }, on = { stands: { T1: f }, merging: "T1", isWriting: () => false, picksOf: () => ({ words: {} }) };
  expect(drawn(view(f)).can).toEqual(["tk-open", "tk-no"]); const last = drawn(view({ ...f, extra: 2 }, { merging: "T1" }));
  expect(last).toEqual({ said: ["Open a pull request into trunk?", "1 sub-ticket, 1 file, +4 −1. It sends the branch ticket/t1 to origin, as you. You merge it there.", "main has 2 commits that aren't on origin yet. They go along in this pull request.", "Not checked: It reads well"], can: ["tk-merge-yes", "tk-merge-no"] });
  const v = view(f, on); stand.said.length = 0; v.pullDraft(colors, t); expect(stand.said.join("\n")).toContain("- It reads well: not checked"); expect(v.presses).toEqual(["tk-pull-words"]); expect(view(fine, { merging: "T1" }).pullDraft(colors, t)).toBe(null);
  const open = { ...t, pull: "https://github.example/a/api/pull/7", pushed: "a1" }; expect(drawn(view({ ...f, pull: { state: "OPEN", checks: "running", conflicts: false } }), open)).toEqual({ said: ["Pull request 7 is open. Its checks are still running there"], can: ["tk-no"] });
});
test("what the card asks for is what the foot's one main button does, however its pull request is", async () => {
  const { forYou } = await import("./board.js"), server = { remote: "origin", base: "main", ref: "refs/remotes/origin/main", tip: "0" }, url = "https://github.example/a/api/pull/7", seen = new Set();
  const does = { "Fix its pull request: it conflicts with main": "Send back to fix it", "Fix its pull request: its checks failed": "Send back…", "Open another pull request": "Open another…", "Send its new commits": "Send the new commits" };
  for (const state of ["OPEN", "CLOSED", "MERGED"]) for (const clash of [0, 1]) for (const conflicts of [false, true]) for (const checks of ["passed", "failed", "running", null]) for (const pushed of ["a1", "a0"]) {
    const there = { state, checks, conflicts, clash: Boolean(clash), in: false, into: "main" }, main = [], v = view({ ...fine, server, extra: 0, clash, pull: there }, { press(_t, id, label, on) { if (on) main.push(label); return { child: null, label }; } }), x = { ...t, pull: url, pushed };
    const says = forYou(x, { there })[0]?.says; drawn(v, x); expect([there, pushed, main]).toEqual([there, pushed, says ? [does[says]] : []]); seen.add(says);
  }
  expect(seen.size).toBe(5);
});
