// Starting an agent and taking its notes, over real Git in the test's own repository. Herdr is a stand-in: `ran` is what
// it was asked to open, `sent` what an agent was told.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
const { addEvent, createTicket, readTickets } = await import("./store.js");
const { agentOf, asksYou, startAgent, Worker } = await import("./worker.js");

const T = "bun test", APP = "sh app.sh";
const PLAN = { step: "plan", what: "Each client is limited.", parts: [{ name: "Count", asked: "Count", want: [{ what: "Tests pass", cmd: T }] }, { name: "Tidy", asked: "Tidy" }], want: [{ what: "In the app", cmd: APP, app: true }] };
let root, repo, env, ran, sent, panes, code, values;
const sh = (cwd, ...args) => { const r = Bun.spawnSync(args, { cwd, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const git = (cwd, ...args) => sh(cwd, "git", "-c", "user.name=t", "-c", "user.email=t@t", ...args);
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "worker-"))); repo = join(root, "api");
  env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; // never the hook's GIT_DIR
  mkdirSync(repo); git(repo, "init", "-q", "-b", "main"); git(repo, "commit", "-q", "--allow-empty", "-m", "a");
  ran = []; sent = []; panes = []; code = 0; values = {};
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => join(root, "app"), home: () => root, settings: () => ({}), checking: () => false, panes: () => panes, shared: (k) => values[k], setShared: (k, v) => { values[k] = v; }, readTextFile: async (p) => read(p),
    writeTextFile: async (p, text, expected) => { if (read(p) !== expected) throw new Error("The file changed outside Herdr."); writeFileSync(p, text); },
    run: (name, args) => { ran.push([name, args]); panes = [{ pane: "p1", terminal: "t9", status: "working", cwd: args.folder }]; },
    hc: async (args) => { sent.push(args); return { code, stdout: "", stderr: "" }; },
    exec: async (cmd, args) => { const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const make = (more) => createTicket({ title: "Add limits", repo, from: "main", asked: "Limit each client.", h: "codex", rev: "claude", ...more });
const now = async () => (await readTickets()).at(-1);
const worker = () => new Worker({ spawn() {} });
const looks = async (w, n = 2) => { for (let i = 0; i < n; i++) await w.look(); return now(); };
const note = (t, said) => writeFileSync(join(t.place.path, ".ticket/ready.json"), typeof said === "string" ? said : JSON.stringify(said));
const idle = () => { panes = panes.map((p) => ({ ...p, status: "idle" })); };
const commit = (t, file, text = "x\n") => { mkdirSync(join(t.place.path, file, ".."), { recursive: true }); writeFileSync(join(t.place.path, file), text); git(t.place.path, "add", "."); git(t.place.path, "commit", "-q", "-m", file); return git(t.place.path, "rev-parse", "HEAD"); };
const started = async () => { await startAgent(await make()); const w = worker(); note(await now(), PLAN); const t = await looks(w); idle(); await addEvent("T1", { type: "started", plan: t.hold }); await w.look(); return { w, t: await now() }; };

test("starting gives it a branch and worktree of its own, a space you can watch, and its first task", async () => {
  await startAgent(await make());
  const t = await now(), [[name, args]] = ran;
  expect(t.place).toEqual({ path: join(root, ".herdr/worktrees/api/ticket/t1-add-limits"), branch: "ticket/t1-add-limits", base: git(repo, "rev-parse", "main") });
  expect([name, args.name, args.folder, args.focus, args.machine]).toEqual(["space.new", "Add limits", t.place.path, false, ""]);
  expect(args.task).toContain("write the spec and the plan");
  expect(JSON.parse(args.argv.at(-1).split("=")[1])[0]).toBe(join(repo, ".git/worktrees/t1-add-limits"));
  expect(git(t.place.path, "status", "--porcelain")).toBe(""); // the note's folder isn't work
  await startAgent(t); // one is running
  expect(ran.length).toBe(1);
  panes = []; await startAgent(t); // it stopped: the same worktree
  expect([ran.length, ran[1][1].folder, (await now()).odd.length]).toEqual([2, t.place.path, 0]);
});

test("a ticket whose worktree can't be made says why, and starts nothing", async () => {
  git(repo, "branch", "ticket/t1-add-limits");
  await expect(startAgent(await make())).rejects.toThrow(/already exists/);
  expect([ran.length, (await now()).place]).toEqual([0, null]);
});

test("the plan it hands in waits for you, and it hears what's next only once it's idle, once", async () => {
  await startAgent(await make());
  const w = worker(), path = (await now()).place.path;
  note(await now(), PLAN);
  expect((await looks(w, 1)).stage).toBe("spec"); // it may still be writing it
  expect(await looks(w, 1)).toMatchObject({ stage: "plan", spec: { what: "Each client is limited." } });
  expect(existsSync(join(path, ".ticket/ready.json"))).toBe(false);
  await addEvent("T1", { type: "started", plan: (await now()).hold });
  await looks(w); expect(sent.length).toBe(0); // it's still working
  idle(); await looks(w, 3);
  expect(sent.length).toBe(1);
  expect(sent[0].slice(0, 2)).toEqual(["send", "t9"]); // never --force: hc itself refuses one that shows a prompt
  expect(sent[0][2]).toContain("step 1, Count");
  await looks(worker()); expect(sent.length).toBe(1); // Herdr was restarted: it isn't told again
});

test("an agent showing its first dialog is running and asks for you, though it reports no status; a shell left behind isn't one", async () => {
  await startAgent(await make());
  const t = await now(), pane = (key, more) => ({ pane: "p1", terminal: "t9", status: null, cwd: t.place.path, program: { key }, ...more }), records = {};
  stand.herdr.terminals = () => [{ address: "t9", records }];
  panes = [pane("codex")]; expect([agentOf(t)?.terminal, asksYou(t)]).toEqual(["t9", false]); // just starting
  records["startup/trust"] = { app: "codex", state: "blocked" }; expect(asksYou(t)).toBe(true);
  await worker().look(); expect(values["tickets.yours"]).toBe(1);
  const { branch, path } = (await now()).place; expect(values["tickets.on"]).toEqual({ [branch]: "T1", [path]: "T1" });
  panes = [pane("codex", { status: "working" })]; expect(asksYou(t)).toBe(false); // the answered dialog's record may stay
  panes = [pane("pi", { status: "blocked" })]; expect(asksYou(t)).toBe(true);
  panes = [pane("shell")]; expect([agentOf(t), asksYou(t)]).toEqual([null, false]);
});

test("the button counts what waits for you, and an agent that stopped before it was done", async () => {
  await startAgent(await make());
  const w = worker(), counted = async () => { await w.look(); return values["tickets.yours"]; };
  expect(await counted()).toBe(0);
  panes = []; expect(await counted()).toBe(0); // it may still be opening
  const file = join(root, "app/data/tickets/T1.json"), doc = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...doc, events: doc.events.map((e) => ({ ...e, at: e.at - 60_000 })) }));
  expect(await counted()).toBe(1);
});

test("an agent that says it's done hears what's next as an idle one does; one that shows a prompt doesn't", async () => {
  await startAgent(await make());
  const w = worker(); note(await now(), PLAN); await addEvent("T1", { type: "started", plan: (await looks(w)).hold });
  panes = [{ ...panes[0], status: "blocked" }]; await looks(w); expect(sent.length).toBe(0);
  panes = [{ ...panes[0], status: "done" }]; await looks(w); expect(sent.length).toBe(1); // omp
});

test("while a message waits for you to finish typing to one agent, the other tickets go on", async () => {
  await started();
  await startAgent(await make({ title: "Search" }));
  const first = (await readTickets()).find((t) => t.id === "T1"), second = (await readTickets()).find((t) => t.id === "T2"), w = worker();
  panes = [first, second].map((t, i) => ({ pane: `p${i}`, terminal: `t${i}`, status: "idle", cwd: t.place.path }));
  commit(first, "a.js"); note(first, { step: "built", n: 1 });
  stand.herdr.hc = () => new Promise(() => {}); // you're typing to it
  w.look(); await Bun.sleep(700); w.look(); await Bun.sleep(700);
  note(second, PLAN);
  w.look(); await Bun.sleep(700); w.look(); await Bun.sleep(700);
  expect((await readTickets()).find((t) => t.id === "T2").stage).toBe("plan");
});

test("what it couldn't be told is said later", async () => {
  code = 1;
  const { w } = await started();
  expect(sent.length).toBe(1);
  code = 0; await looks(w, 3);
  expect(sent.length).toBe(2);
});

test("built means what Git says: the commit, its files and their risk, whatever the note claims", async () => {
  const { w, t } = await started(), head = commit(t, "src/auth/limit.js", "a\nb\n");
  note(t, { step: "built", n: 1, said: "Counted.", head: "fake", risk: null });
  expect((await looks(w)).parts[0]).toMatchObject({ stage: "verify", head, said: "Counted.", diff: [2, 0, 1], paths: ["src/auth/limit.js"], risk: "it changes signing in" });
});

test("a note that doesn't hold up is refused, and the agent told why", async () => {
  const { w, t } = await started(), told = () => sent.at(-1)[2];
  const tries = async (said) => { note(t, said); const { parts } = await looks(w, 3); expect(parts[0].stage).toBe("build"); return told(); };
  writeFileSync(join(t.place.path, "left.js"), "x");
  expect(await tries({ step: "built", n: 1 })).toContain("1 file isn't committed.");
  rmSync(join(t.place.path, "left.js"));
  expect(await tries({ step: "built", n: 1 })).toContain("It has checks, so it needs a commit to try them on.");
  expect(await tries("{ oh")).toContain("isn't JSON");
  git(t.place.path, "checkout", "-q", "-b", "other");
  expect(await tries({ step: "built", n: 1 })).toContain("on the branch ticket/t1-add-limits");
  git(t.place.path, "checkout", "-q", "ticket/t1-add-limits");
  const n = sent.length; await looks(w, 4); expect(sent.length).toBe(n); // each reason once
});

test("a commit that was checked can't be rewritten away", async () => {
  const { w, t } = await started(), first = commit(t, "a.js");
  note(t, { step: "built", n: 1 }); await looks(w);
  git(t.place.path, "reset", "-q", "--hard", "HEAD~1"); commit(t, "b.js");
  note(t, { step: "built", n: 1 }); await looks(w);
  expect((await now()).parts[0].head).toBe(first);
});

test("of two windows, one takes the note and one says what's next", async () => {
  const { t } = await started(), [a, b] = [worker(), worker()];
  commit(t, "a.js"); note(t, { step: "built", n: 1 });
  await Promise.all([a.look(), b.look()]); await Promise.all([a.look(), b.look()]);
  const got = await now();
  expect([got.parts[0].stage, got.odd.length]).toEqual(["verify", 0]);
  expect(sent.map((s) => /step \d/.exec(s[2])[0])).toEqual(["step 1", "step 2"]); // each once
});

test("a .ticket that is a link is left alone, and an agent elsewhere isn't this ticket's", async () => {
  await startAgent(await make());
  const t = await now();
  panes = [{ pane: "p1", terminal: "t9", status: "idle", cwd: `${t.place.path}-2` }];
  expect(agentOf(t)).toBe(null);
  rmSync(join(t.place.path, ".ticket"), { recursive: true }); mkdirSync(join(root, "mine")); symlinkSync(join(root, "mine"), join(t.place.path, ".ticket"));
  await expect(startAgent(t)).rejects.toThrow(/\.ticket folder/);
  expect(existsSync(join(root, "mine/.gitignore"))).toBe(false);
});
