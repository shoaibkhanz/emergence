// The graph's Git facts in a folder whose committed files also make it a Git folder (shared/hostile_repo.py), with
// stand-ins for Herdr's modules (mods/stand-ins.js) and real Git.
import { test, expect } from "bun:test";
import { dirname } from "node:path";
import { stand } from "../stand-ins.js";
import { programsRun } from "../../shared/hostile-repo.js";
const { default: AgentGraph } = await import("./main.js");

// The graph's facts after a refresh with an agent in `cwd`.
async function factsIn(cwd, exec) {
  const tasks = [], cx = { spawn: (f) => tasks.push(f(cx)), notify() {}, sleep: async () => {} };
  stand.herdr = { exec };
  const view = Object.assign(Object.create(AgentGraph.prototype), { git: new Map(), prs: new Map(), sessions: {}, subs: {}, pollSubs() {},
    items: () => [{ id: "t", machine: null, cwd, agent: true }] });
  view.refresh(cx);
  await Promise.all(tasks);
  return [...view.git.values()].map((g) => g.v);
}

test("an agent in a repo's committed Git folder: the graph's refresh runs none of its programs, and it keeps its card", async () => {
  let facts;
  const refresh = async (kit, exec) => { facts = await factsIn(kit, exec); };
  expect(await programsRun(refresh, true)).toEqual({ ran: ["rev-list"], refused: [] }); // it would, without the option
  expect(await programsRun(refresh)).toEqual({ ran: [], refused: ["rev-list"] });
  expect(facts.map((v) => v.branch)).toEqual(["main"]);
}, 30000);

test("in an ordinary repo, the graph's refresh gives its real ahead/behind", async () => {
  let facts;
  expect(await programsRun(async (kit, exec) => {
    await exec("git", ["commit", "-q", "--allow-empty", "-m", "one ahead"], { cwd: dirname(kit) });
    facts = await factsIn(dirname(kit), exec);
  })).toEqual({ ran: [], refused: [] });
  expect(facts).toMatchObject([{ branch: "main", ahead: 1, behind: 0 }]);
}, 30000);

test("a shell card opens its details in the panel (its command and output), and from there its window, not its agent's terminal", () => {
  const overlays = [], ran = [];
  stand.herdr = { openOverlay: (o) => overlays.push(o), run: (...a) => ran.push(a), closeOverlay() {}, props: () => ({ overlay: "o" }) };
  const agent = { id: "t9", name: "Margo", agent: true, pid: 42, harness: "claude", machine: null, cwd: "/m" };
  const shell = { id: "bdev1", label: "Start the dev server" };
  const view = Object.assign(Object.create(AgentGraph.prototype), { git: new Map(), sessions: {}, subs: {}, items: () => [agent] });
  const cx = { focus_handle: () => ({ focus() {} }), spawn() {}, notify() {} };
  view.open({ id: "t9#~shells#bdev1", owner: "t9", name: shell.label, shell }, cx);
  expect([ran, overlays]).toEqual([[], []]);
  expect(view.dock.view.p).toMatchObject({ shell: { pid: 42, harness: "claude", task: "bdev1" }, ownerName: "Margo", info: shell });
  view.openWindow(view.dock.n);
  expect(view.dock).toBe(null);
  expect(overlays).toMatchObject([{ mod: "agent-graph", kind: "window", key: "shell-details",
    props: { shell: { pid: 42, harness: "claude", task: "bdev1" }, owner: "t9", ownerName: "Margo", name: "Start the dev server", info: shell } }]);
  view.items = () => [{ ...agent, machine: "box" }]; // another machine's: not readable from here, so its agent instead
  view.open({ id: "t9#~shells#bdev1", owner: "t9", name: shell.label, shell }, cx);
  expect(overlays.length).toBe(1);
  expect(ran).toEqual([["agent.focus", { terminal: "t9" }]]);
});

test("a writing shell keeps the graph checking, and it redraws when the shell goes quiet, though the scan's answer didn't change", async () => {
  const NOW = Date.now(), notes = [];
  const agents = { t9: { edited: [], subagents: [], shells: [{ id: "b1", label: "x", by: null, startedAt: NOW - 3_600_000, outputAt: Math.floor(NOW / 60000) * 60000, overran: false, byDone: false }] } };
  stand.herdr = { exec: async () => ({ code: 0, stdout: JSON.stringify({ v: 1, agents }) }), shared: () => ({}), setShared() {} };
  const view = Object.assign(Object.create(AgentGraph.prototype), { git: new Map(), sessions: {}, subs: {}, shown: () => false,
    items: () => [{ id: "t9", agent: true, harness: "claude", pid: 42, machine: null, cwd: "/m", status: "idle" }] });
  const cx = { notify: () => notes.push(1) };
  await view.readSubs(cx);
  expect(view.lively()).toBe(true); // a writing shell: read again in 5 s
  await view.readSubs(cx);
  expect(notes.length).toBe(1); // nothing changed
  const real = Date.now;
  Date.now = () => NOW + 5 * 60_000; // five minutes on, it hasn't written again
  try {
    await view.readSubs(cx);
    expect(notes.length).toBe(2); // its blink stops
    expect(view.lively()).toBe(false);
  } finally {
    Date.now = real;
  }
});
