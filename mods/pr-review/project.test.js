// Every command after a repo's first lookup names the host and project that lookup loaded, so what shows and where a
// write goes can't come apart when the folder's project changes. The real view, github.js and gitlab.js, over stand-ins
// for Herdr, gh and glab. Each tool has two hosts with the same two projects on each (and GitLab's same two numbers),
// and acts on the folder's project unless a command names one, as its own help says. No real program is started.
import { test, expect, beforeAll, beforeEach, afterAll, spyOn } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const base = await import("gpui-base"), kit = await import("gpui-kit");
const { default: PrReview } = await import("./main.js");
const FORGE = { github: await import("./github.js"), gitlab: await import("./gitlab.js") };
const { SAFE } = await import("./ui.js");
// A Git command's own arguments: Pull requests' start with the options for every command (SAFE).
const noSafe = (args) => args.slice(SAFE.every((a, i) => args[i] === a) ? SAFE.length : 0);

// ---- two hosts, two projects ----

const HOSTS = { github: ["github.com", "ghe.example.com"], gitlab: ["gitlab.com", "gitlab.example.com"] };
const PATHS = { github: ["own/it", "new/it"], gitlab: ["grp/sub/it", "new/it"] };
// The hth host's pth project. GitLab's numbers are 11 and 12 on both hosts, the other way round on the second.
const site = (forge, h, p) => ({ forge, host: HOSTS[forge][h], path: PATHS[forge][p], key: `${HOSTS[forge][h]}/${PATHS[forge][p]}`, id: 11 + ((h + p) % 2), tag: `${h}${p}` });
const SITES = Object.fromEntries(Object.keys(HOSTS).map((forge) => [forge, [0, 1].flatMap((h) => [0, 1].map((p) => site(forge, h, p)))]));
const KEYS = Object.values(SITES).flat().map((s) => s.key);
const on = (forge, host, is) => (world.sites?.[forge] ?? SITES[forge]).find((s) => s.host === host && is(s)); // world.sites: projects that have moved
const CHANGES = { "its project": 1, "its host": 2, "its host and its project": 3 }; // which of SITES the folder changes to, from the first
// What a lookup gives the panel for a project.
const INFO = (s) => ({ nwo: s.path, url: `https://${s.host}/${s.path}`, ...(s.forge === "gitlab" && { id: s.id }), defaultBranch: "main" });

// folders: the project each is on now. calls: what every gh and glab command reached. flip: the folder changes just
// before the at-th of them starts. hold: lookups wait here for the test. refuse: this many lookups fail. bad: changes
// a lookup's answer. bump: how often every head has moved. text: everything drawn so far.
let world;
const WHEN = "2026-12-01T09:00:00Z";
const head = (n) => `head${world.bump}-${n}`;
const diffOf = (s, n) => `diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,4 @@\n one\n+two ${s.key} ${n}\n+three\n four\n`;
const fileOf = (s) => `one\ntwo\nthree\nfour\nfive ${s.key}\n`;
const answered = (x) => ({ code: 0, stdout: typeof x === "string" ? x : JSON.stringify(x), stderr: "" });
const refusal = (stderr) => ({ code: 1, stdout: "", stderr });
const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const nodes = (list) => ({ nodes: list });

const pull = (s, n) => ({ number: n, title: `${s.key} #${n}`, state: "OPEN", isDraft: false, author: { login: "ann" }, additions: 2, deletions: 0, updatedAt: `2026-12-01T0${9 - n}:00:00Z`,
  headRefName: "topic", baseRefName: "main", headRefOid: head(n) });
const ghNote = (s, id) => ({ id: `c${id}`, databaseId: id, body: `${s.key} comment ${id}`, author: { login: "ann" }, createdAt: WHEN, viewerCanDelete: true, viewerCanUpdate: true });
// Threads 1 to 3: the second is resolved, and the third was written on an older commit, so it's compared with the head.
const ghThreads = (s, n) => ({ data: { repository: { pullRequest: { headRefOid: head(n), body: `${s.key} description`, createdAt: WHEN, author: { login: "ann" },
  comments: nodes([ghNote(s, n * 100 + 5)]), reviews: nodes([]),
  reviewThreads: nodes([1, 2, 3].map((i) => ({ id: `T${s.tag}-${n}-${i}`, isResolved: i === 2, isOutdated: i === 3, path: "x.js", line: i === 3 ? null : i + 1, startLine: null, originalLine: i + 1,
    originalStartLine: null, diffSide: "RIGHT", comments: nodes([{ ...ghNote(s, n * 100 + i), diffHunk: "@@ -1,2 +1,4 @@\n one\n+two", originalCommit: { oid: i === 3 ? "old1" : head(n) } }]) }))) } } } });

// What a gh command reaches, whether it named its host and its project itself (null: it has no project to name), and its answer.
function gh(args, here) {
  if (args[0] === "repo") return { ...here, lookup: true, answer: here && { nameWithOwner: here.path, url: `https://${here.host}/${here.path}`, defaultBranchRef: { name: "main" } } };
  if (args[0] === "pr") {
    const r = flag(args, "-R")?.split("/") ?? [], n = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--limit"));
    const host = r.length === 3 ? r[0] : here?.host, path = r.length > 1 ? r.slice(-2).join("/") : here?.path, s = on("github", host, (x) => x.path === path);
    const answer = s && (args[1] === "list" ? [7, 8].map((i) => pull(s, i)) : args[1] === "diff" ? diffOf(s, n)
      : args.includes("commits") ? { commits: [{ oid: "c1", messageHeadline: `${s.key} c1`, authors: [{ login: "ann" }], committedDate: WHEN }] } : pull(s, n));
    return { host, path, named: [r.length === 3, r.length > 1], answer };
  }
  const named = flag(args, "--hostname"), host = named ?? HOSTS.github[0], end = args.find((a) => /^(repos\/|graphql$)/.test(a)), write = args.includes("-X");
  const field = (k) => args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
  if (end === "graphql" && field("id")) { // a thread belongs to its host: it's all that can be named
    const s = SITES.github.find((x) => x.tag === field("id").slice(1, 3));
    return { host, path: s.host === host ? s.path : "no such thread", named: [Boolean(named), null], write: true, answer: s.host === host ? {} : null };
  }
  const [, given, rest] = /^repos\/([^/]+\/[^/]+)\/(.*)$/.exec(end) ?? [null, `${field("owner")}/${field("name")}`, "threads"];
  const path = given === "{owner}/{repo}" ? here?.path : given, s = on("github", host, (x) => x.path === path);
  const answer = s && (args.includes("GET") ? [] : write ? {} : rest === "threads" ? ghThreads(s, Number(field("number"))) : rest.startsWith("commits/") ? diffOf(s, "c1")
    : rest.startsWith("compare/") ? { status: "ahead", files: [] } : fileOf(s));
  return { host, path, named: [Boolean(named), given !== "{owner}/{repo}"], write, answer };
}

// Who's signed in to glab differs by host, and wrote every comment there: only they can edit or delete one.
const who = (host) => (host === HOSTS.gitlab[0] ? "ann" : "bob");
const mrOf = (s, n) => ({ iid: n, title: `${s.key} !${n}`, state: "opened", author: { username: who(s.host) }, created_at: WHEN, updated_at: `2026-12-01T0${9 - n}:00:00Z`, description: `${s.key} description`,
  source_branch: "topic", target_branch: "main", diff_refs: { head_sha: head(n) } });
const glNote = (s, id, more) => ({ id, body: `${s.key} comment ${id}`, author: { username: who(s.host) }, created_at: WHEN, ...more });
const READS = [
  [/^merge_requests\?/, (s) => [7, 8].map((n) => mrOf(s, n))],
  [/^merge_requests\/(\d+)$/, mrOf],
  [/^merge_requests\/(\d+)\/raw_diffs$/, diffOf],
  [/^merge_requests\/\d+\/commits$/, (s) => [{ id: "c1", title: `${s.key} c1`, author_name: "ann", committed_date: WHEN }]],
  [/^merge_requests\/(\d+)\/discussions$/, (s, n) => [{ id: `d${n}-N`, notes: [glNote(s, n * 100 + 5)] },
    ...[1, 2].map((i) => ({ id: `d${n}-T${i}`, notes: [glNote(s, n * 100 + i, { type: "DiffNote", resolved: i === 2, position: { head_sha: head(n), new_path: "x.js", new_line: i + 1 } })] }))]],
  [/^merge_requests\/(\d+)\/versions$/, (_s, n) => [{ head_commit_sha: head(n), base_commit_sha: "base", start_commit_sha: "base" }]],
  [/^repository\/commits\//, (s) => [{ old_path: "x.js", new_path: "x.js", diff: `@@ -1,2 +1,3 @@\n one\n+c1 ${s.key}\n four\n` }]],
  [/^repository\/files\//, fileOf],
];
// The same for glab.
function glab(args, here) {
  if (args[0] === "repo") return { ...here, lookup: true, answer: here && { id: here.id, path_with_namespace: here.path, web_url: `https://${here.host}/${here.path}`, default_branch: "main" } };
  if (args[0] === "mr") {
    const r = flag(args, "-R"), [, rh, rp] = /^https?:\/\/([^/]+)\/(.+)$/.exec(r ?? "") ?? [], host = rh ?? here?.host, path = rp ?? r ?? here?.path, s = on("gitlab", host, (x) => x.path === path);
    return { host, path, named: [Boolean(rh), Boolean(r)], answer: s && diffOf(s, Number(args[2])) };
  }
  const named = flag(args, "--hostname"), host = named ?? here?.host, end = args.find((a) => /^(projects\/|user$)/.test(a)), write = args.includes("-X");
  if (end === "user") return { host, path: null, named: [Boolean(named), null], answer: host && { username: who(host) } };
  const [, pid, rest] = /^projects\/([^/]+)\/(.*)$/.exec(end), s = on("gitlab", host, (x) => x.id === (pid === ":id" ? here?.id : Number(pid)));
  const read = READS.find(([is]) => is.test(rest)), found = s && !write && read[1](s, Number(rest.match(read[0])[1]));
  const answer = !s ? null : write ? {} : args.includes("ndjson") ? [found].flat().map((x) => JSON.stringify(x)).join("\n") : found;
  return { host, path: s?.path ?? "no such project", named: [Boolean(named), pid !== ":id"], write, answer };
}

function git(args, dir, here) {
  if (!here) return refusal("not a git repository");
  const ask = noSafe(args).join(" ");
  return answered(ask === "rev-parse --show-toplevel" ? `${dir}\n` : ask === "branch --show-current" ? "topic\n" : ask === "remote get-url origin" ? `https://${here.host}/${here.path}.git\n` : "");
}

async function exec(cmd, args, how) {
  if (cmd === "git") return git(args, how.cwd, world.folders.get(how.cwd));
  if (cmd === "sh") return answered(`${"a".repeat(40)}  -`); // a range's line code, for GitLab
  if (world.seen++ === world.flip?.at) world.folders.set(how.cwd, world.flip.to);
  const here = world.folders.get(how.cwd), mine = here?.forge === (cmd === "gh" ? "github" : "gitlab") ? here : null;
  if (args[0] === "repo" && (!mine || world.refuse-- > 0)) return refusal("this folder isn't one of mine");
  const reached = (cmd === "gh" ? gh : glab)(args, mine), call = { ...reached, tool: cmd, args, timeout: how.timeout, text: `${cmd} ${args.join(" ")}`.replace(/\s+/g, " ") };
  world.calls.push(call);
  if (call.lookup && world.hold) await new Promise((ok) => world.hold.push(ok));
  if (call.lookup) world.lookups.push(mine);
  return call.answer == null ? refusal("Not Found") : answered(call.lookup && world.bad ? world.bad(call.answer) : call.answer);
}

// ---- Herdr ----

let view, queue, timers, afters, hands, said, keys, thrown, hidden, folder, notes, shared;
const element = () => {
  let id;
  const same = () => el;
  const el = new Proxy(same, { get: (_t, k) => {
    if (k === "id") return (x) => { id = x; return el; };
    if (k === "child") return (x) => { if (typeof x === "string") said.push(x); return el; };
    if (k === "when") return (yes, then) => (yes ? then(el) : el);
    if (k.startsWith("on_")) return (...a) => { hands[id] = { ...hands[id], [k]: a.at(-1) }; return el; };
    return same;
  } });
  return el;
};
// A text box: type() only sets its text, as someone typing in a comment does here; change() also tells the view (search).
function textBox({ placeholder, value: text = "" } = {}) {
  const hears = {};
  return { on: (event, fn) => { hears[event] = fn; }, value: () => text, set_value: (next) => { text = next; }, focus: () => { keys = placeholder; hears.focus?.(); }, release() {},
    type: (next) => { text = next; }, change: (next) => { text = next; hears.change({}, cx); } };
}
const cx = { notify() {}, stop_propagation() {}, spawn: (f) => { queue.push(() => f(cx)); }, sleep: () => Promise.resolve(),
  focus_handle: () => ({ focus: () => { keys = "view"; }, is_focused: () => keys === "view" }),
  timer: { every: (ms, fn) => timers.push({ ms, fn }), after: (_ms, fn) => afters.push(fn) } };
const tick = () => new Promise((ok) => setImmediate(ok));
// Starts every body waiting, until none is left. A lookup that's held stays waiting.
async function settle() {
  for (let i = 0; i < 80; i++) {
    await tick();
    const bodies = queue.splice(0);
    if (!bodies.length) return;
    bodies.forEach((body) => Promise.resolve(body()).catch((e) => thrown.push(e?.message ?? String(e))));
  }
  throw new Error("it never settled");
}

let spies = [], hadWindow, hadHerdr;
beforeAll(() => {
  hadHerdr = stand.herdr;
  hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  globalThis.window = { viewport_size: () => ({ width: 1600, height: 1000 }) };
  spies = [...["v_flex", "h_flex"].map((name) => spyOn(base, name)), ...["div", "svg"].map((name) => spyOn(kit, name)), spyOn(base.Textarea, "new"), spyOn(base.Input, "new")];
  spies.forEach((spy) => spy.mockImplementation(element));
  for (const kind of [base.InputState, base.TextareaState]) spies.push(spyOn(kind, "new").mockImplementation(textBox));
  spies.push(spyOn(base.TextView, "markdown").mockImplementation((_id, text) => { said.push(text); return element(); })); // a comment's words
});
afterAll(() => {
  spies.forEach((spy) => spy.mockRestore());
  stand.herdr = hadHerdr;
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow);
  else delete globalThis.window;
});

let serial = 0;
function reset() {
  spies.forEach((spy) => spy.mockClear());
  world = { folders: new Map(), calls: [], lookups: [], seen: 0, flip: null, hold: null, refuse: 0, bad: null, bump: 0, text: new Set() };
  [queue, timers, afters, thrown, notes, hidden, keys, shared] = [[], [], [], [], [], false, "terminal", {}];
  stand.herdr = { props: () => ({ panel: true }), theme: () => colors, settings: () => ({ zoom: 1 }), shared: (k) => shared[k], setShared: (k, v) => { shared[k] = v; },
    panes: () => [], spaces: () => [], run() {}, nextCommand: () => new Promise(() => {}), focused: () => ({ cwd: folder, space: "s" }), openOverlay: () => "w1", closeOverlay() {},
    layout: () => ({ id: "panel", hidden, children: [{ id: "panel-body", active: "prs" }] }), notify: (m) => { notes.push(m); },
    agents: () => [], window: () => ({ visible: true }), watchFolder: () => Object.assign(new Promise(() => {}), { cancel() {} }), exec };
}
beforeEach(reset);

// A new copy of the view: the panel, or the window.
function copy(props = { panel: true }) {
  stand.herdr.props = () => props;
  view = new PrReview();
  view.init({}, cx);
  Object.assign(view, { width: 1400, talkScroll: { scroll_to_item() {} } });
}
// A folder nothing else has used (gitlab.js remembers who's signed in), on a project, with a new panel to show it.
function panel(start) {
  folder = `/w/${serial++}`;
  world.folders.set(folder, start);
  copy();
}

// ---- someone using it ----

// Draws the changes and the Conversation, so hands has every button; all that's drawn is kept in world.text.
function draw() {
  [hands, said] = [{}, []];
  const d = view.cur?.diffs?.get(view.cur.entry), pane = d?.pane;
  view.render(cx);
  if (d?.talk) { d.pane = "talk"; view.render(cx); d.pane = pane; }
  said.forEach((x) => world.text.add(x));
}
const click = (id) => { draw(); if (!hands[id]?.on_click) throw new Error(`no ${id} to click, among ${Object.keys(hands).join(" ")}`); hands[id].on_click({}, cx); };
const row = (i, shift = false) => { draw(); hands[`r-0-${i}`].on_mouse_down({ modifiers: { shift } }, cx); hands["pr-review"].on_mouse_up({}, cx); };
const go = async () => { draw(); await settle(); };
const pick = async (i) => { click(`rail-${i}`); await settle(); }; // the list's ith PR
const thread = (i) => view.cur.diffs.get(view.cur.entry).threads[i - 1].id;
const link = async (number) => { shared["pr-review.open"] = { repo: folder, machine: null, number, at: Date.now() + serial++ }; draw(); await settle(); };
const half = () => { row(2); row(3, true); view.composer.type("on these lines"); view.talkBox.type("on all of it"); };
const press = async (...ids) => { for (const id of ids) click(id); await settle(); };
const draft = (open, words) => { click(open); view.draft.state.type(words); };
// The seven writes, each on the PR that's open: a comment on lines 2 to 3, one on the PR, a reply, an edit, a delete, a
// resolve and an unresolve.
const WRITES = {
  line: () => { row(2); row(3, true); view.composer.type("on these lines"); return press("compose-post"); },
  talk: () => { view.talkBox.type("on all of it"); return press("talk-post"); },
  reply: () => { draft(`reply-${thread(1)}`, "a reply"); return press(`reply-send-${thread(1)}`); },
  edit: () => { draft("edit-701", "edited"); return press("edit-save-701"); },
  delete: () => press("del-705", "del-yes-705"),
  resolve: () => press(`res-${thread(1)}`),
  unresolve: () => press(`thr-${thread(2)}`, `res-${thread(2)}`),
};
const writeAll = async () => { for (const write of Object.values(WRITES)) await write(); };
// Everything else the panel does that reads: in order, so each read is the first of its kind after the step before.
const STEPS = {
  "its folder shows": go,
  "PR 8 is opened": () => pick(2),
  "a link opens the next PR, 7": () => link(7),
  ...WRITES,
  "Refresh": () => press("pr-refresh"),
  "the 5 s poll, with a newer head": async () => { world.bump++; timers.filter((t) => t.ms === 5000).forEach((t) => t.fn(cx)); await settle(); },
  "a search": async () => { view.search.change("fix"); afters.splice(0).forEach((fn) => fn(cx)); await settle(); },
  "Closed": () => press("st-closed"),
  "the panel is hidden and shown": async () => { hidden = true; draw(); hidden = false; await go(); },
  "hidden lines are shown": () => press("tail-0"),
  "a commit is picked": () => press("commits-toggle", "commit-c1"),
};

// ---- what must hold ----

const after = (calls) => calls.filter((c) => !c.lookup);
// Everything that didn't come from, or go to, the loaded project: commands, then what was drawn.
function wrong(loaded, calls = world.calls) {
  return [
    ...after(calls).filter((c) => c.host !== loaded.host || (c.path ?? loaded.path) !== loaded.path).map((c) => `reached ${c.host}/${c.path}: ${c.text.slice(0, 150)}`),
    ...after(calls).filter((c) => c.named.includes(false)).map((c) => `left ${c.tool} to choose: ${c.text.slice(0, 150)}`),
    ...[...world.text].filter((x) => KEYS.some((k) => k !== loaded.key && x.includes(k))).map((x) => `showed ${x}`),
  ];
}
// Each kind of command and how often it ran, with the loaded project's names taken out.
function tally(loaded, calls = world.calls) {
  const kinds = {};
  for (const c of after(calls)) {
    const kind = c.text.replace(/query=(\w+)\(.*?(?= -f (owner|id)=)/, "query=$1").replace(/--json number\S+/, "--json FIELDS").replace(/ position=.*/, " position=…").replace(/ --jq .*/, " --jq …")
      .replaceAll(loaded.path, "PROJECT").replace(`owner=${loaded.path.split("/")[0]} -f name=it`, "PROJECT").replaceAll(`projects/${loaded.id}/`, "PROJECT/").replaceAll(loaded.host, "HOST").replace(/T\d\d-/, "T-");
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  return kinds;
}
// In one panel's session below: the texts drawn that name their project (titles, lines of code, comments, commits), and
// the commands run. A read that's dropped, or refused and hidden, changes these.
const SHOWN = { github: 16, gitlab: 14 }, COUNT = { github: 45, gitlab: 54 }; // GitHub: 3 checks asks too, PR 8 opened, PR 7 by link, and PR 7 again on Refresh
const sent = (calls = world.calls) => calls.filter((c) => c.write).length;
const shows = (s) => [...world.text].filter((x) => x.includes(s.key)).length;

// One panel, through every step. Gives what went wrong, and what it ran.
async function session(forge, flip) {
  reset();
  panel(SITES[forge][0]);
  world.flip = flip;
  try { for (const step of Object.values(STEPS)) await step(); } catch (e) { thrown.push(e.message); }
  draw();
  const [loaded] = world.lookups;
  return { loaded, wrong: [...wrong(loaded), ...thrown.map((e) => `threw ${e}`)], tally: tally(loaded), sent: sent(), shows: shows(loaded) };
}

for (const forge of Object.keys(SITES)) {
  test(`${forge}: the folder's project never changes: every step's commands name the loaded host and project`, async () => {
    const got = await session(forge);
    expect({ wrong: got.wrong, sent: got.sent, loaded: got.loaded.key, shown: got.shows, commands: world.calls.length })
      .toEqual({ wrong: [], sent: 7, loaded: SITES[forge][0].key, shown: SHOWN[forge], commands: COUNT[forge] });
  });

  for (const [what, to] of Object.entries(CHANGES)) test(`${forge}: the folder changes ${what} just before each command in turn: every command, and everything drawn, is still the loaded project's`, async () => {
    const usual = await session(forge), count = world.calls.length, bad = [];
    for (let at = 0; at <= count; at++) {
      const got = await session(forge, { at, to: SITES[forge][to] });
      const other = Object.keys({ ...usual.tally, ...got.tally }).filter((kind) => usual.tally[kind] !== got.tally[kind]).map((kind) => `ran ${got.tally[kind] ?? 0} of ${kind}, not ${usual.tally[kind] ?? 0}`);
      if (got.sent !== 7 || got.shows !== usual.shows) other.push(`sent ${got.sent} writes, and drew ${got.shows} of its texts, not ${usual.shows}`);
      if (got.wrong.length || other.length) bad.push(`changed before command ${at} (${world.calls[at]?.text.slice(0, 50)}): ${[...got.wrong, ...other].slice(0, 3).join("; ")}`);
    }
    expect([bad.slice(0, 5), bad.length, count]).toEqual([[], 0, COUNT[forge]]);
  });
}

// ---- two lookups that overlap a change ----

for (const [from, to] of [[SITES.github[0], SITES.github[3]], [SITES.gitlab[0], SITES.gitlab[3]], [SITES.github[0], SITES.gitlab[0]], [SITES.gitlab[0], SITES.github[0]]]) for (const first of [0, 1]) {
  test(`a slow lookup of ${from.key}, the folder changes to ${to.key}, and Refresh's lookup ${first ? "ends first" : "ends last"}: everything is the first answer's`, async () => {
    world.hold = [];
    panel(from);
    await go(); // its lookup waits
    world.folders.set(folder, to);
    view.refresh(cx);
    await settle(); // and so does Refresh's
    for (const lookup of first ? world.hold.toReversed() : world.hold) { lookup(); await settle(); }
    await pick(1);
    await writeAll();
    draw();
    const winner = first ? to : from;
    expect({ loaded: world.lookups.map((s) => s.key), wrong: wrong(winner), sent: sent(), shown: shows(winner) > 4, thrown })
      .toEqual({ loaded: first ? [to.key, from.key] : [from.key, to.key], wrong: [], sent: 7, shown: true, thrown: [] });
  });
}

test("a lookup fails, the folder's project changes, and Try again works: everything is the project Try again loaded", async () => {
  world.refuse = 1;
  panel(SITES.github[0]);
  await go();
  world.folders.set(folder, SITES.github[3]);
  await press("pr-retry");
  await pick(1);
  await writeAll();
  expect({ wrong: wrong(SITES.github[3]), sent: sent(), thrown }).toEqual({ wrong: [], sent: 7, thrown: [] });
});

for (const forge of Object.keys(SITES)) test(`${forge}: Open in window once the folder's project has changed: the window loads, shows and writes to the new one, and the panel stays on the old one`, async () => {
  const [old, , , now] = SITES[forge];
  panel(old);
  await go();
  await pick(1);
  const side = view, from = world.calls.length;
  world.folders.set(folder, now);
  click("pr-expand");
  world.text = new Set();
  copy({ placed: true, overlay: "w1" });
  await go();
  await WRITES.talk();
  draw();
  const win = { at: view.cur?.entry, wrong: wrong(now, world.calls.slice(from)), sent: sent(world.calls.slice(from)), shown: shows(now) > 5 }, then = world.calls.length;
  world.text = new Set();
  view = side;
  stand.herdr.props = () => ({ panel: true });
  await WRITES.talk();
  draw();
  expect({ win, wrong: wrong(old, world.calls.slice(then)), sent: sent(world.calls.slice(then)), shown: shows(old) > 5, thrown })
    .toEqual({ win: { at: 7, wrong: [], sent: 1, shown: true }, wrong: [], sent: 1, shown: true, thrown: [] });
});

// ---- a write keeps what it was pressed with ----

for (const [name, write] of Object.entries(WRITES)) test(`${name}, pressed, then its repo is given another project before its body starts: it goes where it was pressed`, async () => {
  panel(SITES.gitlab[0]);
  await go();
  await pick(1);
  const from = world.calls.length;
  const pressed = write(); // its body waits
  Object.assign(view.cur, { info: INFO(SITES.github[3]), api: FORGE.github });
  await pressed;
  const writes = world.calls.slice(from).filter((c) => c.write);
  expect({ wrong: wrong(SITES.gitlab[0], writes), sent: writes.length }).toEqual({ wrong: [], sent: 1 });
});

// ---- a host or project that can't be named: nothing starts ----

const REFUSED = { github: "Nothing was read or sent: PR review needs an address like https://host/owner/name, with no port or subfolder. This repository's is ",
  gitlab: "Nothing was read or sent: PR review needs a numbered GitLab project at an address like https://host/group/project, with no port or subfolder. This one is number " };
// A field of what the lookup gave, and values no command may be built from.
const HOSTILE = {
  nwo: [undefined, null, 7, "", "it", "/it", "own/", "own//it", "-R/it", "own/-it", "../it", "own/..", "own/.", "own/it?x", "own/it#x", "own/%69t", "own:it/it", "own@it/it", "own /it", "own/it\n", "own/i\tt", "{owner}/{repo}", ":fullpath/it"],
  url: [undefined, null, 7, "", "own/it", "github.com/own/it", "ssh://git@HOST/PATH", "https://HOST:8443/PATH", "https://ann@HOST/PATH", "https://HOST/sub/PATH", "https://HOST/PATH/", "https://HOST/PATH?x", "https://HOST/PATH#x",
    "https://-HOST/PATH", "https://HOST./PATH", "https://a..b/PATH", "https://[::1]/PATH", "https://HO ST/PATH", "https://HOST\n/PATH", "https:///PATH", "https://other/new/it"],
  id: [undefined, null, "11", ":id", 0, -11, 1.5, NaN, Infinity, "11/../12", {}],
};
const GITHUB_ONLY = ["own/it/x"], OF = { github: ["nwo", "url"], gitlab: ["nwo", "url", "id"] };
// Hosts and paths that are fine as they are.
const PLAIN = { github: [["10.0.0.5", "Own_1/a.b-c"], ["GHE.Example.com", "own/.github"]], gitlab: [["10.0.0.5", "a.b/c_d"], ["GitLab.Example.com", "grp/sub/deeper/it-2"]] };
const ID = { repo: "/w/forge", machine: null };
const LINE = { body: "b", commit_id: "head0-7", path: "x.js", line: 3, side: "RIGHT", start_line: 2, start_side: "RIGHT", old_path: "x.js", anchor: { start: { old: null, new: 2, pos: [2, 2] }, end: { old: null, new: 3, pos: [2, 3] } } };
// Every export but the lookup, with what main.js passes it after the folder and the lookup's answer.
const USES = { listPRs: ["closed", "fix it"], viewPR: [7], prHealth: [7], prDiff: [7], prCommits: [7], commitDiff: ["c1"], compare: ["old1", "head0-7"], fileAt: ["src/a b.js", "to/pic"], threads: [7],
  postComment: [7, "hello"], createComment: [7, LINE], reply: [7, 701, "hello", "d7-T1"], editComment: [701, "hello", "issues", 7], deleteComment: [701, "pulls", 7], mergedPRs: [],
  submitReview: [7, { head: "head0-7", how: "approved", body: "hello", comments: [{ path: "x.js", line: 3, body: "b" }] }], openPR: [{ branch: "feat/a b", base: "main", title: "T", body: "hello" }] };
// Calls one, for the folder `id`. A thread's id is its own project's (tag) on GitHub.
const use = (forge, name, info, tag = "00", id = ID) => (name.endsWith("Thread") ? FORGE[forge][name](id, forge === "github" ? `T${tag}-7-1` : "d7-T1", info, 7) : FORGE[forge][name](id, info, ...USES[name]));
// commitUrl and prUrl start nothing (find-forge.test.js), and nor do GitLab's mergedPRs, which is always empty, and prHealth, which asks for nothing.
const exportsOf = (forge) => Object.keys(FORGE[forge]).filter((name) => !["repoInfo", "commitUrl", "prUrl"].includes(name) && !(forge === "gitlab" && ["compare", "mergedPRs", "prHealth"].includes(name)));
const tried = async (run) => { try { await run(); return "ran"; } catch (e) { return e?.message; } };

for (const forge of Object.keys(SITES)) {
  const good = INFO(SITES[forge][0]), bads = (field) => [...HOSTILE[field], ...(field === "nwo" && forge === "github" ? GITHUB_ONLY : [])]
    .map((v) => (typeof v === "string" ? v.replace("HOST", SITES[forge][0].host).replace("PATH", SITES[forge][0].path) : v));

  test(`${forge}: every export but the lookup names the loaded host and project, whatever its folder is on`, async () => {
    const names = exportsOf(forge), hostOnly = [];
    expect(names.toSorted()).toEqual([...Object.keys(USES), "resolveThread", "unresolveThread"].filter((name) => forge === "github" || !["compare", "mergedPRs", "prHealth"].includes(name)).toSorted());
    for (const loaded of [SITES[forge][0], SITES[forge][2]]) for (const here of [SITES[forge][3 - SITES[forge].indexOf(loaded)], SITES[forge === "github" ? "gitlab" : "github"][0], undefined]) {
      world.folders.set(ID.repo, here);
      for (const name of names) {
        const from = world.calls.length, result = await tried(() => use(forge, name, INFO(loaded), loaded.tag)), calls = world.calls.slice(from);
        expect([name, result, wrong(loaded, calls), calls.length > 0]).toEqual([name, "ran", [], true]);
        hostOnly.push(...calls.filter((c) => c.named[1] === null).map(() => name));
      }
    }
    expect([...new Set(hostOnly)]).toEqual(forge === "github" ? ["resolveThread", "unresolveThread"] : ["threads"]);
  });

  test(`${forge}: a missing, odd or hostile value in any field the lookup gave: every export is refused before a command starts, with one message`, async () => {
    world.folders.set(ID.repo, SITES[forge][0]);
    // An odd path is tried twice: by itself, and with an address that agrees with it, so only the path's own check can refuse it.
    const agreeing = bads("nwo").filter((value) => typeof value === "string").map((value) => ({ ...good, nwo: value, url: `https://${SITES[forge][0].host}/${value}` }));
    const infos = [undefined, null, "own/it", {}, ...OF[forge].flatMap((field) => bads(field).map((value) => ({ ...good, [field]: value }))), ...agreeing], got = [];
    for (const info of infos) for (const name of exportsOf(forge)) {
      const said = await tried(() => use(forge, name, info));
      if (!said?.startsWith(REFUSED[forge]) || world.seen) got.push(`${name} with ${JSON.stringify(info)}: ${said}, and ${world.seen} commands started`);
    }
    expect([got.slice(0, 5), got.length, infos.length > 60]).toEqual([[], 0, true]);
  });

  test(`${forge}: an address with http, a numbered or capital host, dots, "_" or nested groups is named just as it is on GitHub, and on GitLab only its host and number reach the command`, async () => {
    const got = [];
    for (const [host, path] of PLAIN[forge]) {
      const info = { nwo: path, url: `http://${host}/${path}`, id: 5 };
      for (const name of ["prDiff", "commitDiff"]) await tried(() => use(forge, name, info));
      got.push(world.calls.slice(-2).map((c) => flag(c.args, "-R") ?? [flag(c.args, "--hostname"), c.args.at(-1).split("/commits/")[0].split("/repository")[0].split("/merge_requests")[0]]));
    }
    expect(got).toEqual(PLAIN[forge].map(([host, path]) => (forge === "github" ? [`${host}/${path}`, [host, `repos/${path}`]] : [[host, "projects/5"], [host, "projects/5"]])));
  });

  for (const [field, value] of OF[forge].map((f) => [f, bads(f).find((v) => typeof v === "string" && v)])) {
    test(`${forge}: the lookup gives ${field} as ${JSON.stringify(value)}: the list and a linked PR show why, nothing's read, and the text of all seven writes stays, with one message each`, async () => {
      panel(SITES[forge][0]);
      await go();
      await pick(1);
      half();
      view.cur.info = { ...view.cur.info, [field]: value };
      const from = world.calls.length;
      draft(`reply-${thread(1)}`, "a reply");
      await press("compose-post", "talk-post", `reply-send-${thread(1)}`);
      const kept = [view.composer.value(), view.talkBox.value(), view.draft?.state.value()];
      draft("edit-701", "edited");
      await press("edit-save-701");
      kept.push(view.draft?.state.value());
      for (const ids of [["del-705", "del-yes-705"], [`res-${thread(1)}`], [`thr-${thread(2)}`, `res-${thread(2)}`]]) await press(...ids);
      expect({ kept, started: world.calls.length - from, notes: notes.map((m) => [m.title.split(" on ")[0], m.body.startsWith(REFUSED[forge])]).toSorted(), thrown }) // GitLab's line comment is refused a step later
        .toEqual({ kept: ["on these lines", "on all of it", "a reply", "edited"], started: 0, notes: ["Comment", "Comment", "Delete", "Edit", "Reply", "Resolve", "Unresolve"].map((kind) => [kind, true]), thrown: [] });

      reset();
      world.bad = (answer) => ({ ...answer, [{ nwo: forge === "github" ? "nameWithOwner" : "path_with_namespace", url: forge === "github" ? "url" : "web_url", id: "id" }[field]]: value });
      panel(SITES[forge][0]);
      await go();
      await link(7);
      draw();
      const why = said.filter((x) => x.includes(REFUSED[forge])); // under the list (prsError), and where the PR's changes would be (the diff's error)
      expect({ loaded: Boolean(view.cur.info), at: view.cur.entry, started: after(world.calls).length, thrown, shown: why.length,
        underList: view.cur.prsError?.startsWith(REFUSED[forge]), inChanges: view.cur.diffs.get(7)?.error?.startsWith(REFUSED[forge]) })
        .toEqual({ loaded: true, at: 7, started: 0, thrown: [], shown: 2, underList: true, inChanges: true });
    });
  }
}

// ---- ordinary projects: the commands, exactly ----

const POSITION = JSON.stringify({ base_sha: "base", start_sha: "base", head_sha: "head0-7", position_type: "text", new_path: "x.js", old_path: "x.js", new_line: 3,
  line_range: { start: { line_code: `${"a".repeat(40)}_2_2`, type: "new", old_line: null, new_line: 2 }, end: { line_code: `${"a".repeat(40)}_2_3`, type: "new", old_line: null, new_line: 3 } } });
const PR_FIELDS = "number,title,state,isDraft,author,additions,deletions,updatedAt,headRefName,baseRefName,headRefOid,isCrossRepository";
const body = ["-f", "body=hello"];
// What each export runs, for a project at host H. R: gh's -R. P: GitLab's projects/<number>. U: its address.
const RUNS = {
  github: (H, R, tag, P = "repos/own/it", api = ["api", "--hostname", H]) => ({
    listPRs: [["pr", "list", "-R", R, "--state", "closed", "--limit", "100", "--search", "fix it", "--json", PR_FIELDS]],
    mergedPRs: [["pr", "list", "-R", R, "--state", "merged", "--limit", "100", "--json", "number,title,mergeCommit"]],
    viewPR: [["pr", "view", "-R", R, "7", "--json", PR_FIELDS]],
    prHealth: [["pr", "view", "-R", R, "7", "--json", "headRefOid,mergeable,statusCheckRollup"]],
    prDiff: [["pr", "diff", "-R", R, "7"]],
    prCommits: [["pr", "view", "-R", R, "7", "--json", "commits"]],
    commitDiff: [[...api, "-H", "Accept: application/vnd.github.diff", `${P}/commits/c1`]],
    compare: [[...api, `${P}/compare/old1...head0-7`, "--jq", "{status, files: [.files[]? | {path: .filename, oldPath: (.previous_filename // .filename), patch}]}"]],
    fileAt: [[...api, "-H", "Accept: application/vnd.github.raw", `${P}/contents/src/a%20b.js?ref=to%2Fpic`]],
    threads: [[...api, "graphql", "-f", expect.stringMatching(/^query=query\(\$owner/), "-f", "owner=own", "-f", "name=it", "-F", "number=7"]],
    postComment: [[...api, "-X", "POST", `${P}/issues/7/comments`, ...body]],
    createComment: [[...api, "-X", "POST", `${P}/pulls/7/comments`, "-f", "body=b", "-f", "commit_id=head0-7", "-f", "path=x.js", "-F", "line=3", "-f", "side=RIGHT", "-F", "start_line=2", "-f", "start_side=RIGHT"]],
    submitReview: [[...api, "-X", "POST", `${P}/pulls/7/reviews`, "-f", "commit_id=head0-7", "-f", "event=APPROVE", ...body, "-f", "comments[][path]=x.js", "-F", "comments[][line]=3", "-f", "comments[][side]=RIGHT", "-f", "comments[][body]=b"]],
    openPR: [[...api, "-X", "GET", `${P}/pulls`, "-f", "head=own:feat/a b", "-f", "base=main", "-f", "state=open"], [...api, "-X", "POST", `${P}/pulls`, "-f", "head=feat/a b", "-f", "base=main", "-f", "title=T", ...body]],
    reply: [[...api, "-X", "POST", `${P}/pulls/7/comments/701/replies`, ...body]],
    editComment: [[...api, "-X", "PATCH", `${P}/issues/comments/701`, ...body]],
    deleteComment: [[...api, "-X", "DELETE", `${P}/pulls/comments/701`]],
    resolveThread: [[...api, "graphql", "-f", expect.stringMatching(/^query=mutation\(\$id:ID!\)\{resolveReviewThread/), "-f", `id=T${tag}-7-1`]],
    unresolveThread: [[...api, "graphql", "-f", expect.stringMatching(/^query=mutation\(\$id:ID!\)\{unresolveReviewThread/), "-f", `id=T${tag}-7-1`]],
  }),
  gitlab: (H, _U, _tag, P = "projects/11", api = ["api", "--hostname", H], pages = ["--paginate", "--output", "ndjson"], MR = `${P}/merge_requests/7`) => ({
    listPRs: ["closed", "merged"].map((state) => [...api, `${P}/merge_requests?state=${state}&per_page=100&order_by=updated_at&search=fix%20it`]),
    viewPR: [[...api, ...pages, MR]],
    prDiff: [[...api, `${MR}/raw_diffs`]],
    prCommits: [[...api, ...pages, `${MR}/commits`]],
    commitDiff: [[...api, ...pages, `${P}/repository/commits/c1/diff`]],
    fileAt: [[...api, `${P}/repository/files/src%2Fa%20b.js/raw?ref=to%2Fpic`]],
    threads: [[...api, ...pages, `${MR}/discussions`], [...api, ...pages, MR], [...api, ...pages, "user"]],
    postComment: [[...api, "-X", "POST", ...body, `${MR}/notes`]],
    createComment: [[...api, ...pages, `${MR}/versions`], [...api, "-X", "POST", "-f", "body=b", "-F", `position=${POSITION}`, `${MR}/discussions`]],
    submitReview: [[...api, "-X", "POST", "-f", "body=- `x.js:3`: b\nhello", `${MR}/notes`], [...api, "-X", "POST", "-f", "sha=head0-7", `${MR}/approve`]],
    openPR: [[...api, `${P}/merge_requests?state=opened&source_branch=feat%2Fa%20b&target_branch=main`], [...api, "-X", "POST", "-f", "source_branch=feat/a b", "-f", "target_branch=main", "-f", "title=T", "-f", "description=hello", `${P}/merge_requests`]],
    reply: [[...api, "-X", "POST", ...body, `${MR}/discussions/d7-T1/notes`]],
    editComment: [[...api, "-X", "PUT", ...body, `${MR}/notes/701`]],
    deleteComment: [[...api, "-X", "DELETE", `${MR}/notes/701`]],
    resolveThread: [[...api, "-X", "PUT", "-F", "resolved=true", `${MR}/discussions/d7-T1`]],
    unresolveThread: [[...api, "-X", "PUT", "-F", "resolved=false", `${MR}/discussions/d7-T1`]],
  }),
};
for (const [forge, s] of [["github", SITES.github[0]], ["github", SITES.github[2]], ["gitlab", SITES.gitlab[0]]]) test(`an ordinary project on ${s.host}: the lookup, then exactly these commands`, async () => {
  const dir = `/w/usual-${s.host}`, id = { repo: dir, machine: null };
  world.folders.set(dir, s);
  const info = await FORGE[forge].repoInfo(id), want = RUNS[forge](s.host, forge === "github" ? `${s.host}/own/it` : `https://${s.host}/grp/sub/it`, s.tag), got = {};
  expect([info, world.calls.map((c) => c.args)]).toEqual([INFO(s), [forge === "github" ? ["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"] : ["repo", "view", "-F", "json"]]]);
  for (const name of exportsOf(forge)) {
    const from = world.calls.length;
    await use(forge, name, info, s.tag, id);
    got[name] = world.calls.slice(from).map((c) => c.args);
  }
  expect(got).toEqual(want);
});

test("gitlab: who's signed in is asked once for each machine, folder and host, so one host's answer is never used for another", async () => {
  const id = { repo: "/w/me", machine: null }, mine = async (s) => (await FORGE.gitlab.threads(id, INFO(s), 7)).talk.at(-1).viewerCanUpdate;
  const got = [await mine(SITES.gitlab[0]), await mine(SITES.gitlab[2]), await mine(SITES.gitlab[0]), await mine(SITES.gitlab[2])];
  const asked = world.calls.filter((c) => c.args.includes("user")).map((c) => c.host);
  expect([got, asked, await FORGE.gitlab.threads({ repo: "/w/me", machine: "box" }, INFO(SITES.gitlab[0]), 7).then(() => world.calls.filter((c) => c.args.includes("user")).length)])
    .toEqual([[true, true, true, true], HOSTS.gitlab, 3]);
});

// ---- GitLab: the project moves, and another takes its address ----

test("gitlab: the project moves and another takes its old address: the diff and a comment reach the loaded host and number, and the diff still has 120 s", async () => {
  const [it, other] = SITES.gitlab, id = { repo: "/w/moved", machine: null };
  world.folders.set(id.repo, it);
  const info = await FORGE.gitlab.repoInfo(id);
  world.sites = { gitlab: [{ ...it, path: other.path, key: other.key }, { ...other, path: it.path, key: it.key }, ...SITES.gitlab.slice(2)] }; // 11 is at new/it now, and 12 at grp/sub/it
  const diff = await FORGE.gitlab.prDiff(id, info, 7);
  await FORGE.gitlab.postComment(id, info, 7, "hello");
  const number = (c) => on("gitlab", c.host, (s) => s.path === c.path)?.id, [read, write] = after(world.calls);
  expect({ read: [read.host, number(read), read.timeout], write: [write.host, number(write), write.write], diff: diff.includes(`${other.key} 7`) })
    .toEqual({ read: [it.host, 11, 120000], write: [it.host, 11, true], diff: true });
});

test("gitlab: an address with a port or a subfolder: it says what PR review needs first, then the address, and starts nothing", async () => {
  const urls = ["https://gitlab.example.com:8443/grp/sub/it", "https://gitlab.example.com/gitlab/grp/sub/it"], got = [];
  for (const url of urls) got.push(await tried(() => FORGE.gitlab.prDiff(ID, { nwo: "grp/sub/it", url, id: 11 }, 7)));
  expect([got, world.seen]).toEqual([urls.map((url) => `${REFUSED.gitlab}11 at ${url}.`), 0]);
});

test("github: an address with a port or a subfolder: it says what PR review needs first, then the address, and starts nothing", async () => {
  const urls = ["https://ghe.example.com:8443/own/it", "https://ghe.example.com/ghe/own/it"], got = [];
  for (const url of urls) got.push(await tried(() => FORGE.github.prDiff(ID, { nwo: "own/it", url }, 7)));
  expect([got, world.seen]).toEqual([urls.map((url) => `${REFUSED.github}${url}.`), 0]);
});

// A host with no dot is a host too (a name on a local network): a port on it is refused just the same, by every export.
for (const forge of Object.keys(SITES)) test(`${forge}: a host without a dot, with a port: every export is refused before a command starts`, async () => {
  const got = [];
  for (const [host, path] of [["gitlab", "g/p"], ["localhost", "g/p"]]) {
    const info = { nwo: path, url: `https://${host}:${forge === "github" ? 8443 : 3000}/${path}`, ...(forge === "gitlab" && { id: 11 }) };
    for (const name of exportsOf(forge)) {
      const said = await tried(() => use(forge, name, info));
      if (!said?.startsWith(REFUSED[forge]) || world.seen) got.push(`${name} at ${info.url}: ${said}, and ${world.seen} commands started`);
    }
  }
  expect(got).toEqual([]);
});

// ---- a link's number: only a whole number of 1 or more opens a PR ----

// What a link carries besides its folder: none of these may open a PR, or go into a command.
const ODD_LINKS = [..."7|https://github.com/own/it/pull/7|7/../8|-R".split("|"), 0, -1, 1.5, NaN, Infinity, null].map((number) => ({ number })).concat([{}]);
const sendTo = (repo, fields) => { shared["pr-review.open"] = { repo, machine: null, ...fields, at: Date.now() + serial++ }; };
const listing = (c) => c.lookup || /^gh pr list |\/merge_requests\?state=/.test(c.text);
const label = (fields) => ("number" in fields ? (typeof fields.number === "string" ? JSON.stringify(fields.number) : String(fields.number)) : "missing");

for (const forge of Object.keys(SITES)) test(`${forge}: a link whose number isn't a whole number of 1 or more opens no PR and starts no command with it: its repo still shows, the panel still clears it, and half-written text stays`, async () => {
  const got = [];
  for (const fields of ODD_LINKS) {
    reset(); // its own folder, with PR 8 open and comments half-written
    panel(SITES[forge][0]);
    await go();
    await pick(2);
    half();
    let from = world.calls.length;
    sendTo(folder, fields);
    await go();
    const here = { at: view.cur.entry, kept: [view.composer.value(), view.talkBox.value()], started: world.calls.length - from, cleared: shared["pr-review.open"] };
    const panelView = view, parked = () => { const p = [...panelView.repos.values()].find((s) => s.id.repo === folder)?.parked; return [p?.composer, p?.talk]; };
    const there = `/w/${serial++}`; // another folder: the panel moves to it, and only its lookup and list run
    world.folders.set(there, SITES[forge][1]);
    from = world.calls.length;
    sendTo(there, fields);
    await go();
    const moved = { shows: view.cur.id.repo === there, at: view.cur.entry, started: world.calls.slice(from).filter((c) => !listing(c)).length, cleared: shared["pr-review.open"], parked: parked() };
    copy({ placed: true, overlay: "w1" }); // the window, which reads a link where the panel does
    from = world.calls.length;
    sendTo(folder, fields);
    await go();
    const win = { shows: view.cur?.id.repo === folder, at: view.cur?.entry, started: world.calls.slice(from).filter((c) => !listing(c)).length, parked: parked() };
    got.push({ link: label(fields), here, moved, win, notes: notes.length, thrown });
  }
  reset(); // and a whole number still opens its PR
  panel(SITES[forge][0]);
  await go();
  await link(7);
  expect([got, view.cur.entry]).toEqual([ODD_LINKS.map((fields) => ({ link: label(fields), here: { at: 8, kept: ["on these lines", "on all of it"], started: 0, cleared: null },
    moved: { shows: true, at: null, started: 0, cleared: null, parked: ["on these lines", "on all of it"] }, win: { shows: true, at: null, started: 0, parked: ["on these lines", "on all of it"] }, notes: 0, thrown: [] })), 7]);
});

// Open in window's link (stay) is checked the same way: in the window, which reads it, and in the panel.
for (const forge of Object.keys(SITES)) test(`${forge}: a stay link whose number isn't a whole number of 1 or more opens no PR and starts no command with it`, async () => {
  const got = [];
  for (const fields of ODD_LINKS) {
    reset();
    panel(SITES[forge][0]);
    await go();
    await pick(2);
    half();
    let from = world.calls.length;
    sendTo(folder, { stay: true, ...fields });
    await go();
    const here = { at: view.cur.entry, kept: [view.composer.value(), view.talkBox.value()], started: world.calls.length - from };
    copy({ placed: true, overlay: "w1" });
    from = world.calls.length;
    sendTo(folder, { stay: true, ...fields });
    await go();
    const win = { shows: view.cur?.id.repo === folder, at: view.cur?.entry, started: world.calls.slice(from).filter((c) => !listing(c)).length };
    got.push({ link: label(fields), here, win });
  }
  expect(got).toEqual(ODD_LINKS.map((fields) => ({ link: label(fields), here: { at: 8, kept: ["on these lines", "on all of it"], started: 0 }, win: { shows: true, at: null, started: 0 } })));
});
