// Starting an agent and taking its notes, over real Git in the test's own repository. Herdr is a stand-in: `ran` is what
// it was asked to open, `sent` what an agent was told.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
setDefaultTimeout(60_000); // real Git, slow when every suite runs at once; one cut off would go on into the next
const { addEvent, createTicket, readTickets } = await import("./store.js");
const { agentOf, asksYou, idleNow, startAgent, Worker } = await import("./worker.js");

const T = "bun test", APP = "sh app.sh";
const PLAN = { step: "plan", what: "Each client is limited.", parts: [{ name: "Count", asked: "Count", want: [{ what: "Tests pass", cmd: T }] }, { name: "Tidy", asked: "Tidy" }], want: [{ what: "In the app", cmd: APP, app: true }] };
let root, repo, env, ran, sent, typed, panes, code, values;
const next = (path) => readFileSync(join(path, ".ticket/next.md"), "utf8"); // one short line is typed: the text is there
const sh = (cwd, ...args) => { const r = Bun.spawnSync(args, { cwd, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const git = (cwd, ...args) => sh(cwd, "git", "-c", "user.name=t", "-c", "user.email=t@t", ...args);
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "worker-"))); repo = join(root, "api");
  env = { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; // never the hook's GIT_DIR
  mkdirSync(repo); git(repo, "init", "-q", "-b", "main"); git(repo, "commit", "-q", "--allow-empty", "-m", "a");
  ran = []; sent = []; typed = []; panes = []; code = 0; values = {};
  // Never this Mac's own agents: a review is read by a stand-in that says what the file `answer` says.
  mkdirSync(join(root, "bin")); for (const h of ["claude", "codex", "pi", "omp"]) writeFileSync(join(root, "bin", h), `#!/bin/sh\necho "${h} $*" >> ${root}/agents; cp review.md ${root}/asked.md; cat ${root}/answer 2>/dev/null || echo '{"problems": []}'\n`, { mode: 0o755 });
  mkdirSync(join(root, "app/mods/tickets"), { recursive: true }); for (const f of ["job.py", "run_check.py", "run_review.py"]) copyFileSync(join(import.meta.dir, f), join(root, "app/mods/tickets", f));
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  stand.herdr = { appHome: () => join(root, "app"), home: () => root, settings: () => ({}), checking: () => false, panes: () => panes, shared: (k) => values[k], setShared: (k, v) => { values[k] = v; }, readTextFile: async (p) => read(p),
    writeTextFile: async (p, text, expected) => { if (read(p) !== expected) throw new Error("The file changed outside Herdr."); writeFileSync(p, text); },
    run: (name, args) => { typed.push(args.task); ran.push([name, { ...args, task: next(args.folder) }]); panes = [{ pane: "p1", terminal: "t9", status: "working", cwd: args.folder }]; },
    hc: async (args) => { typed.push(args); sent.push([...args.slice(0, 2), next(panes.find((p) => p.terminal === args[1]).cwd)]); return { code, stdout: "", stderr: "" }; },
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
// As if its agent was opened `ms` ago.
const earlier = (ms = 60_000, id = "T1") => { const file = join(root, `app/data/tickets/${id}.json`), doc = JSON.parse(readFileSync(file, "utf8")); writeFileSync(file, JSON.stringify({ ...doc, events: doc.events.map((e) => (e.type === "opened" ? { ...e, at: e.at - ms } : e)) })); };
const rootsOf = (argv) => JSON.parse(argv.at(-1).split("=").slice(1).join("="));
const FREE = { ...PLAN, parts: [{ name: "Count", asked: "Count" }, PLAN.parts[1]] }; // its first sub-ticket has no checks to wait for
const started = async (plan = PLAN) => { await startAgent(await make()); const w = worker(); note(await now(), plan); const t = await looks(w); idle(); await addEvent("T1", { type: "started", plan: t.hold }); await w.look(); return { w, t: await now() }; };

test("starting gives it a branch and worktree of its own, a space you can watch, and its first task", async () => {
  await startAgent(await make());
  const t = await now(), [[name, args]] = ran;
  expect(t.place).toEqual({ path: join(root, ".herdr/worktrees/api/ticket/t1-add-limits"), branch: "ticket/t1-add-limits", base: git(repo, "rev-parse", "main") });
  expect([name, args.name, args.folder, args.focus, args.machine]).toEqual(["space.new", "Add limits", t.place.path, false, ""]);
  expect(args.task).toContain("write the spec and the plan"); expect(typed).toEqual(["T1: Add limits. Read .ticket/next.md and do what it says."]);
  expect(git(t.place.path, "status", "--porcelain")).toBe(""); // the note's folder isn't work
  await startAgent(t); // one is running
  expect(ran.length).toBe(1);
  panes = []; earlier(); await startAgent(t); // it stopped: the same worktree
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
  expect(typed.at(-1)).toEqual(["send", "t9", "T1: Add limits. Read .ticket/next.md and do what it says."]); // never --force: hc itself refuses one that shows a prompt
  expect(sent[0][2]).toContain("sub-ticket 1, Count");
  await looks(worker()); expect(sent.length).toBe(1); // Herdr was restarted: it isn't told again
});

test("an agent showing its first dialog is running and asks for you, though it reports no status; a shell left behind isn't one", async () => {
  await startAgent(await make());
  const t = await now(), pane = (key, more) => ({ pane: "p1", terminal: "t9", status: null, cwd: t.place.path, program: { key }, ...more }), records = {};
  stand.herdr.terminals = () => [{ address: "t9", records }];
  panes = [pane("codex")]; expect([agentOf(t)?.terminal, asksYou(t)]).toEqual(["t9", false]); // just starting
  records["startup/trust"] = { app: "codex", state: "blocked" }; expect(asksYou(t)).toBe(true);
  await worker().look(); expect(values["tickets.yours"]).toBe(1);
  expect(values["tickets.on"]).toEqual({ [t.place.path]: "T1" });
  panes = [pane("codex", { status: "working" })]; expect(asksYou(t)).toBe(false); // the answered dialog's record may stay
  panes = [pane("pi", { status: "blocked" })]; expect(asksYou(t)).toBe(true);
  panes = [pane("shell")]; expect([agentOf(t), asksYou(t)]).toEqual([null, false]);
});

test("the button counts what waits for you, and an agent that stopped before it was done", async () => {
  await startAgent(await make());
  const w = worker(), counted = async () => { await w.look(); return values["tickets.yours"]; };
  expect(await counted()).toBe(0);
  panes = []; expect(await counted()).toBe(0); // it may still be opening
  earlier();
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
  let typing; const asked = new Promise((r) => { typing = r; }); stand.herdr.hc = () => { typing(); return new Promise(() => {}); }; // you're typing to it
  const until = async (met) => { while (!await met()) { w.look(); await Bun.sleep(50); } };
  let waits = false; asked.then(() => { waits = true; });
  await until(() => waits);
  note(second, PLAN);
  await until(async () => (await readTickets()).find((t) => t.id === "T2").stage === "plan"); // else the test runs out of time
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
  const { t } = await started(FREE), [a, b] = [worker(), worker()];
  commit(t, "a.js"); note(t, { step: "built", n: 1 });
  await Promise.all([a.look(), b.look()]); await Promise.all([a.look(), b.look()]);
  const got = await now();
  expect([["review", "done"].includes(got.parts[0].stage), got.odd.length]).toEqual([true, 0]);
  expect(sent.map((s) => /sub-ticket \d/.exec(s[2])[0])).toEqual(["sub-ticket 1", "sub-ticket 2"]); // each once
});

test("a .ticket that is a link is left alone, and an agent elsewhere isn't this ticket's", async () => {
  await startAgent(await make());
  const t = await now();
  panes = [{ pane: "p1", terminal: "t9", status: "idle", cwd: `${t.place.path}-2` }];
  expect(agentOf(t)).toBe(null);
  rmSync(join(t.place.path, ".ticket"), { recursive: true }); mkdirSync(join(root, "mine")); symlinkSync(join(root, "mine"), join(t.place.path, ".ticket"));
  earlier(); await expect(startAgent(t)).rejects.toThrow(/\.ticket folder/);
  expect(existsSync(join(root, "mine/.gitignore"))).toBe(false);
});

test("Codex may write what a commit needs, and nothing that tells Git where to look or what to run", async () => {
  const { t } = await started(), own = join(repo, ".git/worktrees/t1-add-limits"), roots = rootsOf(ran[0][1].argv);
  expect(roots).not.toContain(own);
  const box = (script) => Bun.spawnSync(["sandbox-exec", "-p", `(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "/dev") ${[t.place.path, ...roots].map((r) => `(subpath ${JSON.stringify(r)})`).join(" ")})`, "sh", "-c", script], { cwd: t.place.path, env }).exitCode;
  if (process.platform === "darwin") {
    const g = "git -c user.name=t -c user.email=t@t";
    expect(box(`echo x > n.js && git add . && ${g} commit -q -m x && ${g} commit -q --amend -m y`)).toBe(0);
    expect(git(t.place.path, "log", "-1", "--format=%s")).toBe("y");
    for (const f of [`${own}/commondir`, `${own}/config.worktree`, `${own}/gitdir`, `${repo}/.git/config`, `${repo}/.git/hooks/post-commit`, `${repo}/.git/refs/heads/other`]) expect([f, box(`echo x >> "${f}"`) === 0]).toEqual([f, false]);
  }
  const fake = join(t.place.path, "fake"); // whoever changed commondir, the next start doesn't follow it
  for (const d of ["refs/heads", "objects"]) mkdirSync(join(fake, d), { recursive: true });
  writeFileSync(join(fake, "config"), "[core]\n\trepositoryformatversion = 0\n"); writeFileSync(join(own, "commondir"), fake);
  expect(git(t.place.path, "rev-parse", "--git-common-dir")).toBe(fake);
  panes = []; earlier(); await startAgent(await now());
  expect(ran.map(([, args]) => rootsOf(args.argv))).toEqual([roots, roots]);
});

test("links an agent leaves in .ticket reach nothing of yours", async () => {
  const { w, t } = await started(), mine = join(root, "zshrc"), other = join(root, "other"), at = (f) => join(t.place.path, ".ticket", f);
  writeFileSync(mine, "my settings"); mkdirSync(other); writeFileSync(join(other, "ready.json"), "yours");
  rmSync(at(".gitignore")); symlinkSync(mine, at(".gitignore")); rmSync(at("ready.json.taken"), { force: true }); symlinkSync(other, at("ready.json.taken"));
  note(t, { step: "more", by: 1, parts: [{ name: "Docs", asked: "Docs" }] }); expect((await looks(w)).parts.length).toBe(3);
  panes = []; earlier(); await startAgent(await now());
  expect([readFileSync(mine, "utf8"), readFileSync(join(other, "ready.json"), "utf8")]).toEqual(["my settings", "yours"]);
});

test("an agent that hands in more work hears to go on with its sub-ticket, once", async () => {
  const { w, t } = await started();
  note(t, { step: "more", by: 1, parts: [{ name: "Docs", asked: "Docs" }] }); await looks(w, 5);
  expect(sent.map((s) => /sub-ticket \d/.exec(s[2])[0])).toEqual(["sub-ticket 1", "sub-ticket 1"]);
  await looks(worker(), 3); expect(sent.length).toBe(2); // Herdr was restarted
});

test("a window that read the tickets a moment earlier doesn't send the agent back to the last sub-ticket", async () => {
  const { t } = await started(FREE), said = { step: "built", n: 1 }, [a, b] = [worker(), worker()];
  commit(t, "a.js"); note(t, said); a.seen = b.seen = { T1: JSON.stringify(said) };
  const exec = stand.herdr.exec; let go, moves = 0; const wait = new Promise((r) => { go = r; });
  stand.herdr.exec = async (cmd, args) => { if (JSON.stringify([cmd, args]).includes("ready.json") && ++moves === 2) await wait; return exec(cmd, args); };
  const [one, two] = [a.look(), b.look()]; await one; go(); await two;
  expect(sent.map((s) => /sub-ticket \d/.exec(s[2])[0])).toEqual(["sub-ticket 1", "sub-ticket 2"]);
});

test("Start starts one agent: not another while it's opening, nor from a second press or window", async () => {
  stand.herdr.run = (...a) => { ran.push(a); }; // its terminal isn't there yet
  const t = await make(); await Promise.all([startAgent(t), startAgent(t)]);
  expect([ran.length, idleNow(await now())]).toEqual([1, false]);
  await startAgent(t); expect(ran.length).toBe(1);
  earlier(); expect(idleNow(await now())).toBe(true); // it never came
});

test("a hook that fails after the worktree is made doesn't stop the ticket for good; someone's branch does", async () => {
  writeFileSync(join(repo, ".git/hooks/post-checkout"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await startAgent(await make());
  expect([ran.length, (await now()).place.base]).toEqual([1, git(repo, "rev-parse", "main")]);
});

test("nothing in a plan is typed as a key into the agent's terminal", async () => {
  await startAgent(await make()); const w = worker();
  note(await now(), { ...PLAN, parts: [{ ...PLAN.parts[0], asked: "Count\x1b[201~\x1b[Z\r\x9b" }] }); await addEvent("T1", { type: "started", plan: (await looks(w)).hold }); idle(); await w.look();
  expect(sent[0][2]).toContain("Count"); expect(sent[0][2]).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
});

test("removed tests come to you, whatever .gitattributes says", async () => {
  git(repo, "checkout", "-q", "main"); writeFileSync(join(repo, "a.test.js"), "1\n2\n3\n"); git(repo, "add", "."); git(repo, "commit", "-q", "-m", "tests");
  const { w, t } = await started();
  writeFileSync(join(t.place.path, ".gitattributes"), "*.test.js binary\n"); commit(t, "a.test.js", "1\n"); note(t, { step: "built", n: 1 });
  expect((await looks(w)).parts[0]).toMatchObject({ stage: "verify", risk: "it removes tests" });
});

test("an agent that stopped with its turn unfinished waits for you: it asked in plain words", async () => {
  const clock = Date.now; let at = clock(); Date.now = () => at;
  try {
    await startAgent(await make()); const w = worker(); idle(); await looks(w);
    expect(values["tickets.yours"]).toBe(0); // it may be about to go on
    at += 20_000; await looks(w); expect([values["tickets.yours"], asksYou(await now())]).toEqual([1, true]);
    panes = panes.map((p) => ({ ...p, status: "working" })); await looks(w); expect([values["tickets.yours"], asksYou(await now())]).toEqual([0, false]);
  } finally { Date.now = clock; }
});

test("a note too big to read is answered", async () => {
  const { w, t } = await started(), read = stand.herdr.readTextFile;
  stand.herdr.readTextFile = async (p) => { const text = await read(p); if (text?.length > 1e6) throw new Error("too large"); return text; };
  note(t, "x".repeat(1_100_000)); await looks(w, 3);
  expect(sent.at(-1)[2]).toContain("too long");
});

const checked = async (w, met) => { for (let i = 0; i < 100; i++) { const t = await looks(w, 1); if (met(t)) return t; await Bun.sleep(30); } throw new Error("it never came"); };
test("the checks you approved run on the commit that was handed in, and the next sub-ticket waits for them", async () => {
  const { w, t } = await started(); commit(t, "a.test.js", 'import { test } from "bun:test"; test("a", () => {});\n'); note(t, { step: "built", n: 1 });
  const at = await checked(w, (x) => x.parts[0].stage !== "build"); expect([at.parts[0].stage, at.parts[1].stage, sent.length]).toEqual(["verify", "todo", 1]);
  const after = await checked(w, (x) => x.parts[0].stage !== "verify"); expect(after.parts[0]).toMatchObject({ want: [{ cmd: T, got: "passed", on: t.head ?? after.head }] });
  expect(after.events.filter((e) => e.type === "tried").length).toBe(1);
});
test("a check that fails goes back to the agent with what it printed", async () => {
  const { w, t } = await started(); commit(t, "a.test.js", 'import { test } from "bun:test"; test("limits", () => { throw new Error("no limit"); });\n'); note(t, { step: "built", n: 1 });
  const after = await checked(w, (x) => x.parts[0].round === 2); expect(after.parts[0]).toMatchObject({ stage: "build", why: "1 check failed" });
  await looks(w); expect(sent.at(-1)[2]).toContain("`bun test` failed."); expect(sent.at(-1)[2]).toContain("no limit");
});

test("a runner that can't start brings the sub-ticket to you", async () => {
  const runner = join(root, "app/mods/tickets/run_check.py"), { w, t } = await started();
  writeFileSync(runner, "import sys\nsys.exit('No room left')"); commit(t, "a.test.js", "x"); note(t, { step: "built", n: 1 });
  const at = await checked(w, (x) => x.parts[0].stage === "approve"); expect(at.parts[0].want[0]).toMatchObject({ got: "untried", why: "It couldn't be started. No room left" });
});
test("a result is kept until it's written down, and one window's old copy of the ticket starts nothing again", async () => {
  const { w, t } = await started(), ran = join(root, "app/data/tickets/T1.ran"); commit(t, "a.test.js", "x"); note(t, { step: "built", n: 1 });
  const old = await checked(w, (x) => x.parts[0].stage === "verify"); await w.job(old, "check"); for (let i = 0; i < 100 && !existsSync(ran); i++) await Bun.sleep(30);
  await worker().job(old, "check"); expect((await now()).parts[0].want[0].got).toBe("failed"); expect(existsSync(ran)).toBe(false); // a broken test file
  await worker().job(old, "check"); await Bun.sleep(400); expect(existsSync(ran)).toBe(false); expect((await now()).events.filter((e) => e.type === "tried").length).toBe(1);
});

test("its agent is started with the model and effort picked for building", async () => {
  await startAgent(await make({ h: "pi", how: { build: { model: "a/deep", effort: "low" }, review: { model: "b/other", effort: null } } }));
  expect(ran.find(([name]) => name === "space.new")[1].argv).toEqual(["pi", "--model", "a/deep", "--thinking", "low"]);
});

const OK = 'import { test } from "bun:test"; test("a", () => {});\n';
test("what passed is read by the other agent, which is told what was asked for and not what the builder says of it", async () => {
  const { w, t } = await started(); commit(t, "a.test.js", OK); note(t, { step: "built", n: 1, said: "I was brilliant" });
  const after = await checked(w, (x) => x.parts[0].stage === "done"); expect(after.parts[0]).toMatchObject({ problems: [], ranges: [[t.place.base, after.parts[0].head]] });
  expect(readFileSync(join(root, "agents"), "utf8")).toMatch(/^claude -p --tools Read,Grep,Glob .*review\.md/); const asked = readFileSync(join(root, "asked.md"), "utf8");
  expect(asked).toContain("> Limit each client."); expect(asked).toContain("passed (`bun test`)"); expect(asked).not.toContain("brilliant");
});
test("a problem it finds goes back to the builder; no answer comes to you, and you can ask for it again", async () => {
  const { w, t } = await started({ ...PLAN, parts: [PLAN.parts[0]] }); writeFileSync(join(root, "answer"), '{"problems": [{"at": "a.js:3", "what": "Off by one"}], "notes": ["A long name"]}');
  commit(t, "a.test.js", OK); note(t, { step: "built", n: 1 }); const back = await checked(w, (x) => x.parts[0].problems?.length);
  expect(back.parts[0]).toMatchObject({ round: 2, from: "review", notes: ["A long name"] });
  await checked(w, (x) => x.parts[0].stage === "build"); await looks(w); expect(sent.at(-1)[2]).toContain("- a.js:3: Off by one");
  writeFileSync(join(root, "answer"), "Out of tokens."); commit(t, "c.js", "3"); note(t, { step: "built", n: 1 });
  const lost = await checked(w, (x) => x.parts[0].stage === "approve"); expect(lost.parts[0]).toMatchObject({ from: "review", why: "It ended with no answer: Out of tokens." });
  writeFileSync(join(root, "answer"), '{"problems": []}'); await addEvent("T1", { type: "again", n: 1 }); expect((await checked(w, (x) => x.parts[0].stage === "done")).parts[0].problems).toEqual([]);
});

test("it starts from the branch you chose, whatever the repository's own folder is on", async () => {
  const main = sh(repo, "git", "rev-parse", "main"); git(repo, "checkout", "-q", "-b", "elsewhere"); git(repo, "commit", "-q", "--allow-empty", "-m", "not this");
  await startAgent(await make()); expect((await now()).place.base).toBe(main);
});
test("a ticket that reviews: read by one agent, doubted by the other, then yours; no worktree, no terminal", async () => {
  git(repo, "checkout", "-q", "-b", "feat/x"); writeFileSync(join(repo, "a.js"), "1\n"); git(repo, "add", "."); git(repo, "commit", "-q", "-m", "x");
  writeFileSync(join(root, "answer"), '{"problems": [{"what": "Off by one", "at": "a.js:1", "tag": "Major"}], "about": "Adds a.js", "answers": [{"n": 1, "agree": false, "why": "It is meant to be 1"}]}');
  await createTicket({ title: "Look at x", repo, from: "feat/x", asked: "Is it right?", h: "pi", rev: "omp", kind: "review" }); const w = worker(), t = await checked(w, (x) => x.stage === "approve");
  expect(t).toMatchObject({ about: "Adds a.js", finds: [{ what: "Off by one", how: "no", because: "It is meant to be 1" }], place: null, odd: [] }); expect(ran).toEqual([]); expect(sent).toEqual([]);
  expect(readFileSync(join(root, "agents"), "utf8").split("\n").map((l) => l.split(" ")[0])).toEqual(["pi", "omp", ""]); expect(readFileSync(join(root, "asked.md"), "utf8")).toContain("1. (Major) a.js:1: Off by one");
});
test("a review that can't begin comes to you, saying why", async () => {
  await createTicket({ title: "x", repo, from: "gone", asked: "x", h: "pi", rev: "omp", kind: "review" }); const t = await looks(worker(), 1); expect([t.stage, t.from]).toEqual(["approve", "review"]); expect(t.why).toBeTruthy();
});
test("what it's told is never written through a link its agent left there", async () => {
  await startAgent(await make()); const { path } = (await now()).place, mine = join(root, "mine"); writeFileSync(mine, "keep"); rmSync(join(path, ".ticket/next.md")); symlinkSync(mine, join(path, ".ticket/next.md"));
  const w = worker(); note(await now(), PLAN); await looks(w); idle(); await addEvent("T1", { type: "started", plan: (await now()).hold }); await looks(w); expect(sent.at(-1)[2]).toContain("sub-ticket 1, Count"); expect(readFileSync(mine, "utf8")).toBe("keep");
});
