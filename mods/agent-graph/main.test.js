// The graph's Git facts in a folder whose committed files also make it a Git folder (shared/hostile_repo.py), with
// stand-ins for Herdr's modules (mods/stand-ins.js) and real Git.
import { test, expect } from "bun:test";
import { stand } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
const { default: AgentGraph } = await import("./main.js");

test("an agent in a repo's committed Git folder: the graph's refresh runs none of its programs, and it keeps its card", async () => {
  let view;
  const refresh = async (kit, exec) => {
    const tasks = [], cx = { spawn: (f) => tasks.push(f(cx)), notify() {}, sleep: async () => {} };
    stand.herdr = { exec };
    view = Object.assign(Object.create(AgentGraph.prototype), { git: new Map(), prs: new Map(), sessions: {}, subs: {}, pollSubs() {},
      items: () => [{ id: "t", machine: null, cwd: kit, agent: true }] });
    view.refresh(cx);
    await Promise.all(tasks);
  };
  expect(await programsRun(refresh, true)).toEqual(["rev-list"]); // it would, without the option
  expect(await programsRun(refresh)).toEqual([]);
  expect([...view.git.values()].map((g) => g.v.branch)).toEqual(["main"]);
}, 30000);
