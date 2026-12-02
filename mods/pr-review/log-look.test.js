import { test, expect } from "bun:test";
import { lanes, overLimit } from "./log-lib.js";
import { fingerprint, look, readLog } from "./log-read.js";
import { allowed, asks, subcommand } from "./log-setup.js";

// look() with stand-in Git: what it makes of each answer, and how many commands it runs at once.

const LIMIT = 8388608; // what Herdr keeps of a program's output, in bytes
const ID = (c) => c.repeat(40);
const TOP = "true\n.git\n\n", REPO = "/r/.git\n"; // a stand-in's answers at the top of an ordinary repo
const ok = (stdout) => ({ code: 0, stdout, stderr: "" });
const still = async () => {}; // a pause that doesn't wait
const record = (path, ...fields) => `worktree ${path}\0${fields.map((field) => `${field}\0`).join("")}\0`;
const listed = (path, head = ID("b"), branch = "refs/heads/listed") => record(path, `HEAD ${head}`, `branch ${branch}`);
const status = (oid = ID("a"), branch = "main", rest = "") => `# branch.oid ${oid}\0# branch.head ${branch}\0${rest}`;
const known = (path, files = 0, head = ID("a"), ref = "refs/heads/main") => ({ path, ref, head, files });
const unknown = (path) => ({ path, ref: null, head: null, files: null });

// Each read's name, and the folder it's for: "place /w", "repo /w", "status /w", or "list", "refs", "shallow", "repo".
function nameOf(args) {
  const [first] = subcommand(args), at = args.indexOf("-C");
  const name = asks(args, "--show-prefix") ? "place" : asks(args, "--git-common-dir") ? "repo" : asks(args, "--is-shallow-repository") ? "shallow"
    : first === "worktree" ? "list" : first === "for-each-ref" ? "refs" : first;
  return at < 0 ? name : `${name} ${args[at + 1]}`;
}
// A stand-in Git. Each answer is a value, or a function of the folder. `wait(name)` can hold a read. Every read must be
// one the read-only check allows, and has a turn of its own, so reads can overlap: `most` is how many did at once.
function standIn(answers = {}) {
  const all = { list: ok(listed("/r")), refs: ok("a refs/heads/a \n"), shallow: ok("false\n"), repo: ok(REPO), place: ok(TOP), status: ok(status()), ...answers };
  const seen = { asked: [], now: 0, most: 0 };
  const git = async (args) => {
    if (!allowed(args) || args[0] !== "--no-replace-objects") throw new Error(`not read-only: ${JSON.stringify(args)}`);
    const name = nameOf(args), space = name.indexOf(" ");
    const [kind, path] = space < 0 ? [name, undefined] : [name.slice(0, space), name.slice(space + 1)];
    if (!Object.hasOwn(all, kind)) throw new Error(`an unknown read: ${name}`);
    seen.asked.push(name);
    seen.most = Math.max(seen.most, ++seen.now);
    try {
      await (answers.wait?.(name) ?? Bun.sleep(1));
      const answer = all[kind];
      return typeof answer === "function" ? answer(path) : answer;
    } finally { seen.now--; }
  };
  return { git, seen, look: () => look(git, still) };
}

test("look: lists the worktrees from Git's own list, read only through their own folders, in the list's order", async () => {
  const list = [listed("/r"), record("/bare", "bare"), listed("/w 1"), record("/gone", `HEAD ${ID("c")}`, "detached", "prunable gitdir file points to non-existent location"), listed("/w\n2")].join("");
  const stand = standIn({ list: ok(list), status: (path) => ok(status(ID(path.length % 2 ? "d" : "e"), `b${path.length}`, "? x\0".repeat(path.length))) });
  const { worktrees, print } = await stand.look();
  expect(worktrees).toEqual([known("/r", 2, ID("e"), "refs/heads/b2"), known("/w 1", 4, ID("e"), "refs/heads/b4"), known("/w\n2", 4, ID("e"), "refs/heads/b4")]);
  expect(stand.seen.asked.slice(0, 1)).toEqual(["list"]); // first, and alone
  expect(stand.seen.asked.filter((name) => / \/(bare|gone)$/.test(name))).toEqual([]); // bare and prunable ones are left out, and never read
  // print is fingerprint's text for the same worktrees
  expect(print).toBe(await fingerprint(stand.git, worktrees.map(({ path }) => ({ path })), still));
});

test("look: a known worktree's branch and HEAD come from its own status, never from the list", async () => {
  const cases = [
    [status(), known("/w")],
    [status("(initial)", "new", "? a\0? b\0"), known("/w", 2, null, "refs/heads/new")], // no commit yet
    [status(ID("a"), "(detached)"), known("/w", 0, ID("a"), null)],
    [status(ID("f"), "feat/x y"), known("/w", 0, ID("f"), "refs/heads/feat/x y")],
    [status(ID("a"), "(unknown)"), known("/w", 0, ID("a"), null)], // HEAD isn't a branch Git could name
    [status(ID("a"), "(null)"), known("/w", 0, ID("a"), null)], // HEAD is a ref outside refs/heads
    [status("a".repeat(64), "main", "1 .M N... 100644 100644 100644 x x a\0u UU N... 1 1 1 1 x x x b\0? c\0"), known("/w", 3, "a".repeat(64))],
  ];
  for (const [text, expected] of cases) {
    const { worktrees } = await standIn({ list: ok(listed("/w", ID("b"), "refs/heads/listed")), status: ok(text) }).look();
    expect([text, worktrees]).toEqual([text, [expected]]);
  }
});

test("look: a worktree that fails any check is all nulls, with nothing from the list, and its status is never asked for", async () => {
  const fails = {
    "another repo": { repo: (path) => ok(path ? "/other/.git\n" : REPO) },
    "not its top": { place: ok("true\n.git\nsub/\n") },
    "a rejected check": { place: () => { throw null; } },
    "a check's warning": { repo: (path) => ({ ...ok(REPO), stderr: path ? "warning: x\n" : "" }) },
    "the log's own repo unknown": { repo: (path) => (path ? ok(REPO) : { code: 128, stdout: "", stderr: "fatal: x\n" }) },
  };
  for (const [name, answers] of Object.entries(fails)) {
    const stand = standIn({ list: ok(record("/w", `HEAD ${ID("b")}`, "detached") + listed("/v")), ...answers });
    expect([name, (await stand.look()).worktrees[0]]).toEqual([name, unknown("/w")]);
    expect([name, stand.seen.asked.includes("status /w")]).toEqual([name, false]);
  }
});

test("look: a status counts only with its branch.oid row, a full ID, no warning, exit 0 and its last NUL; else the worktree is all nulls", async () => {
  const unsure = [
    ok(""), ok("\0"), ok("# branch.head main\0? new\0"), ok("? new\0"), ok(`#branch.oid ${ID("a")}\0`), ok(status().slice(0, 30)), // no whole branch.oid row
    ok(status("a")), ok(status(ID("A"))), ok(status(`${ID("a")} x`)), // not a full ID
    { ...ok(status()), stderr: "warning: could not open directory 'x/': Permission denied\n" }, { ...ok(status()), code: 128 }, { ...ok(status()), code: 1 },
    { ...ok(status()), code: undefined }, { ...ok(status()), stderr: undefined }, ok(`${status()}? new`), // no NUL at its end
    ok(status(ID("a"), "main", `? ${"x".repeat(100)}\0`.repeat(30000))), // cut off: as long as Herdr keeps
    ok(undefined), ok(null), ok(5), ok(["# branch.oid x\0"]), null, undefined, 5, {}, "",
  ];
  for (const answer of unsure) {
    const { worktrees } = await standIn({ status: answer }).look();
    expect([answer, worktrees]).toEqual([answer, [unknown("/r")]]);
  }
  const failing = async () => { throw null; };
  expect((await standIn({ status: failing }).look()).worktrees).toEqual([unknown("/r")]);
  // A bug in the parsing is never hidden as unknown.
  await expect(standIn({ status: ok(`${status()}# branch.ab nonsense\0`) }).look()).rejects.toThrow(TypeError);
});

test("look: an empty or relative listed path, or one listed twice, is unknown and never read", async () => {
  const list = [listed("/r"), listed(""), listed("relative"), listed("."), listed("/twice"), listed("/twice", ID("c")), listed("/r2")].join("");
  const stand = standIn({ list: ok(list) });
  expect((await stand.look()).worktrees).toEqual([known("/r"), unknown(""), unknown("relative"), unknown("."), unknown("/twice"), known("/r2")]);
  expect(stand.seen.asked.filter((name) => /^(place|repo|status) (?!\/r2?$)/.test(name))).toEqual([]);
});

test("look: with no worktree to read, it doesn't ask for the log's common Git folder", async () => {
  for (const list of [record("/bare", "bare"), record("/gone", `HEAD ${ID("b")}`, "detached", "prunable x"), listed("x"), listed("") + listed("")]) {
    const stand = standIn({ list: ok(list) });
    await stand.look();
    expect(stand.seen.asked.toSorted()).toEqual(["list", "refs", "shallow"]);
  }
});

test("look: the list is split on NUL only, so nothing in a path or a lock reason makes a field or a record", async () => {
  const odd = [
    "/a\nbare", `/a\nHEAD ${ID("c")}\nbranch refs/heads/x`, "/a\nworktree /b", "/a\n\nworktree /b\n", "/-n", "/café", "/café", "/a b", "/a�b", "/ a ", "/\\x",
  ];
  const list = odd.map((path) => record(path, `HEAD ${ID("b")}`, "detached", "locked reason\nworktree /c\nbare")).join("");
  const stand = standIn({ list: ok(list) });
  expect((await stand.look()).worktrees).toEqual(odd.map((path) => known(path)));
  expect(stand.seen.asked.filter((name) => name.startsWith("status ")).toSorted()).toEqual(odd.map((path) => `status ${path}`).toSorted());
});

test("look: a record with neither branch nor detached, or with locked, is real; any other shape rejects the whole list", async () => {
  const fine = [record("/w", `HEAD ${ID("0")}`), record("/w", `HEAD ${ID("b")}`, "locked"), record("/w", `HEAD ${ID("b")}`, "branch refs/heads/x", "locked a\nb", "prunable y"), record("/w", `HEAD ${"b".repeat(64)}`, "future-field x")];
  for (const list of fine) expect([list, (await standIn({ list: ok(list) }).look()).worktrees.length]).toEqual([list, list.includes("prunable") ? 0 : 1]);
  const broken = [
    "", "\0", "\0\0", "worktree /w\0\0", `worktree /w\0HEAD ${ID("b")}\0`, `worktree /w\0HEAD ${ID("b")}`, // no record, or cut short
    record("/w"), record("/w", `HEAD ${ID("b").slice(1)}`), record("/w", `HEAD ${ID("B")}`), record("/w", "HEAD"), record("/w", "branch refs/heads/x"), record("/w", "detached"),
    record("/w", `HEAD ${ID("b")}`, `worktree /v`), `${record("/w", `HEAD ${ID("b")}`)}\0`, `\0${record("/w", `HEAD ${ID("b")}`)}`, `worktree /w\0\0HEAD ${ID("b")}\0\0`,
    record("w", "bare") + "x", `worktre /w\0HEAD ${ID("b")}\0\0`, `${record("/w", `HEAD ${ID("b")}`)}worktree /v\0bare\0`,
  ];
  for (const list of broken) {
    const stand = standIn({ list: ok(list) });
    await expect(stand.look()).rejects.toThrow(/^Git's list of worktrees/);
    expect([list, stand.seen.asked]).toEqual([list, ["list"]]);
  }
});

test("look: a list that was cut off, failed, or came from an older Git rejects, before anything else is read", async () => {
  const exact = (length) => record(`/${"x".repeat(length - record("/", "bare").length)}`, "bare"); // `length` characters in all
  expect([exact(Math.ceil(LIMIT / 3)).length * 3 >= LIMIT, exact(Math.ceil(LIMIT / 3) - 1).length * 3 < LIMIT]).toEqual([true, true]);
  expect((await standIn({ list: ok(exact(Math.ceil(LIMIT / 3) - 1)) }).look()).worktrees).toEqual([]); // the longest that can't have been cut
  const old = { code: 129, stdout: "", stderr: "error: unknown switch `z'\nusage: git worktree add [<options>] <path> [<commit-ish>]\n" };
  const answers = [
    [ok(exact(Math.ceil(LIMIT / 3))), "That's too much for Git to list at once"], [ok("x".repeat(LIMIT)), "That's too much for Git to list at once"],
    [old, "error: unknown switch `z'"], [{ code: 128, stdout: "", stderr: "fatal: not a git repository\n" }, "fatal: not a git repository"], [{ ...ok(listed("/r")), code: 1 }, "code 1"],
  ];
  for (const [answer, message] of answers) {
    const stand = standIn({ list: answer });
    await expect(stand.look()).rejects.toThrow(message);
    expect(stand.seen.asked).toEqual(["list"]);
  }
  for (const answer of [null, undefined, ok(undefined), ok(5), { code: 0 }]) await expect(standIn({ list: answer }).look()).rejects.toThrow();
  await expect(standIn({ list: () => { throw null; } }).look()).rejects.toBeNull();
  await expect(standIn({ refs: () => { throw null; } }).look()).rejects.toBeNull();
  await expect(standIn({ shallow: { code: 128, stdout: "", stderr: "fatal: x\n" } }).look()).rejects.toThrow("fatal: x");
});

const many = (count) => [record("/bare", "bare"), ...Array.from({ length: count }, (_, i) => listed(`/w${i}`))].join("");

test("look: at most four commands at once, the list alone first, and the refs before any worktree", async () => {
  for (const [count, most] of [[0, 2], [1, 3], [3, 3], [4, 4], [5, 4], [61, 4]]) {
    const stand = standIn({ list: ok(many(count)) });
    const { worktrees } = await stand.look();
    expect([count, stand.seen.most, worktrees.length, stand.seen.asked.length]).toEqual([count, most, count, 3 + (count ? 1 : 0) + 3 * count]);
    const first = stand.seen.asked.findIndex((name) => name.includes(" /w"));
    expect(stand.seen.asked.slice(1, count ? 4 : 3).toSorted()).toEqual(count ? ["refs", "repo", "shallow"] : ["refs", "shallow"]);
    if (count) expect(first).toBe(4);
  }
});

test("look: when it rejects, no command it started is still running, and no other worktree starts", async () => {
  const failures = {
    "the refs": { refs: () => { throw new Error("refs"); } },
    "a pause": { pause: async () => { throw new Error("closed"); } },
    "a status Git can't parse": { status: (path) => ok(path === "/w1" ? `${status()}# branch.ab x\0` : status()) },
  };
  for (const [name, { pause = still, ...answers }] of Object.entries(failures)) {
    const stand = standIn({ list: ok(many(61)), ...answers });
    const error = await look(stand.git, pause).catch((e) => e);
    expect([name, error instanceof Error, stand.seen.now]).toEqual([name, true, 0]);
    expect([name, stand.seen.asked.filter((each) => each.startsWith("status ")).length <= 8]).toEqual([name, true]); // those already started, of 61
  }
});

test("look: a held read keeps only its own place; the others go on, and look waits for it", async () => {
  let release;
  const held = new Promise((done) => { release = done; });
  const stand = standIn({ list: ok(many(8)), wait: (name) => (name === "status /w2" ? held : Bun.sleep(1)) });
  let result = null;
  const reading = stand.look().then((answer) => { result = answer; });
  for (let i = 0; i < 100 && stand.seen.asked.filter((name) => name.startsWith("status ")).length < 8; i++) await Bun.sleep(1);
  expect([stand.seen.asked.filter((name) => name.startsWith("status ")).length, result]).toEqual([8, null]);
  release();
  await reading;
  expect(result.worktrees).toEqual(Array.from({ length: 8 }, (_, i) => known(`/w${i}`)));
});

// ---- Random cases (3,000 in all), from a fixed seed so a failure can be repeated ----

function random(seed) { // mulberry32
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (items) => items[Math.floor(next() * items.length)];
  return { next, pick, count: (most) => Math.floor(next() * (most + 1)) };
}
const fast = { wait: () => Promise.resolve() }; // no sleep: thousands of reads
const PIECES = ["a", "-", " ", "\n", "\n\n", "worktree /x", "HEAD ", ID("c"), "bare", "branch refs/heads/x", "detached", "locked", "prunable y", " ", "�", "é", "é"];

test("random: a list of any worktrees gives exactly their paths, and a list cut anywhere rejects unless it was cut between two records", async () => {
  const r = random(1);
  for (let i = 0; i < 1000; i++) {
    const records = Array.from({ length: 1 + r.count(4) }, () => {
      const path = `/${Array.from({ length: r.count(4) }, () => r.pick(PIECES)).join("")}`;
      const kind = r.pick(["bare", "branch", "detached", "neither", "prunable"]);
      const fields = kind === "bare" ? ["bare"] : [`HEAD ${r.pick([ID("b"), ID("0"), "d".repeat(64)])}`, ...({ branch: ["branch refs/heads/x\ny"], detached: ["detached"], neither: [], prunable: ["detached"] }[kind])];
      if (r.next() < 0.3) fields.push(r.pick(["locked", `locked ${r.pick(PIECES)}${r.pick(PIECES)}`]));
      if (kind === "prunable") fields.push(`prunable ${r.pick(PIECES)}`);
      return { path, read: kind !== "bare" && kind !== "prunable", text: record(path, ...fields) };
    });
    const list = records.map(({ text }) => text).join("");
    const paths = [...new Set(records.filter(({ read }) => read).map(({ path }) => path))];
    const { worktrees } = await standIn({ ...fast, list: ok(list) }).look();
    expect([list, worktrees.map(({ path }) => path)]).toEqual([list, paths]);
    const cut = r.count(list.length - 1);
    const ends = records.map((_, k) => records.slice(0, k + 1).map(({ text }) => text).join("").length);
    const answer = await standIn({ ...fast, list: ok(list.slice(0, cut)) }).look().then(({ worktrees: some }) => some.length, () => "rejected");
    expect([list, cut, answer === "rejected" || ends.includes(cut)]).toEqual([list, cut, true]);
  }
});

test("random: a status is known only when it's whole and has a branch.oid row, and then everything comes from it", async () => {
  const r = random(2);
  for (let i = 0; i < 1000; i++) {
    const oid = r.pick([ID("a"), "e".repeat(64), "(initial)", "a", ID("A"), ""]);
    const branch = r.pick(["main", "feat/x", "(detached)", "(unknown)", "(null)", "a b"]);
    const rows = Array.from({ length: r.count(4) }, () => r.pick(["? new", "1 .M N... 100644 100644 100644 x x a", "u UU N... 1 1 1 1 x x x b", "# stash 2", "! ignored"]));
    const head = r.next() < 0.9 ? `# branch.oid ${oid}\0` : "";
    const text = `${head}# branch.head ${branch}\0${rows.map((row) => `${row}\0`).join("")}`.slice(0, r.next() < 0.9 ? undefined : -1);
    const answer = { code: r.pick([0, 0, 0, 1, 128]), stdout: text, stderr: r.pick(["", "", "", "warning: x\n"]) };
    const sure = head !== "" && (oid === "(initial)" || /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(oid)) && text.endsWith("\0") && answer.code === 0 && answer.stderr === "";
    const expected = sure ? {
      path: "/r", ref: ["(detached)", "(unknown)", "(null)"].includes(branch) ? null : `refs/heads/${branch}`, head: oid === "(initial)" ? null : oid,
      files: rows.filter((row) => /^[?1u] /.test(row)).length,
    } : unknown("/r");
    const { worktrees } = await standIn({ ...fast, status: answer }).look();
    expect([answer, worktrees]).toEqual([answer, [expected]]);
  }
});

// A stand-in Git for readLog: `out` is the log, and there's no remote or default branch.
const logGit = (out) => async (args) => {
  const [first] = subcommand(args);
  if (first === "log") return ok(out);
  if (first === "rev-parse") return args.includes("HEAD") ? ok(`${ID("a")}\n`) : args.includes("--is-shallow-repository") ? ok("false\n") : { code: 1, stdout: "", stderr: "" };
  return ["remote", "for-each-ref", "rev-list"].includes(first) ? ok("") : { code: 1, stdout: "", stderr: "" };
};
const none = { refs: [], author: null, agent: false, since: null, path: null, text: "" };

test("random: readLog's uncommitted rows follow [Q4], and the lines and limits are worked out from the final rows", async () => {
  const r = random(3);
  const id = (i) => String(i).padStart(40, "0");
  for (let i = 0; i < 1000; i++) {
    const count = r.count(8);
    const commits = Array.from({ length: count }, (_, k) => ({ oid: id(k + 1), parents: Array.from({ length: r.count(2) }, () => id(k + 2 + r.count(count))) }));
    const out = commits.map(({ oid, parents }) => `${[oid, parents.join(" "), "A", "", "", "", "", ""].join("\0")}\0`).join("");
    const worktrees = Array.from({ length: r.count(5) }, (_, k) => {
      const files = r.pick([null, 0, 1, 3]);
      return { path: `/w${k}`, ref: null, head: files === null ? null : r.pick([null, id(1 + r.count(count + 2))]), files };
    });
    const filter = { ...none, ...r.pick([{}, {}, { refs: [id(1)] }, { text: "x" }, { agent: true }]) };
    const limit = 1 + r.count(count + 1);
    const result = await readLog(logGit(out), filter, limit, still, worktrees);
    // What [Q4] says, worked out here on its own.
    const shown = filter.agent ? [] : commits.slice(0, limit).map(({ oid }) => oid); // none has an agent as co-author
    const lines = !filter.text && !filter.agent;
    const changed = worktrees.filter(({ files }) => files).filter(({ head }) => lines && (!filter.refs.length || shown.includes(head)));
    const wip = ({ path, head, files }) => ({ uncommitted: true, oid: `wip:${path}`, parents: head ? [head] : [], path, files });
    const expected = [...changed.filter(({ head }) => !shown.includes(head)).map(wip), ...shown.flatMap((oid) => [...changed.filter(({ head }) => head === oid).map(wip), oid])];
    const rows = result.rows.map((row) => (row.uncommitted ? row : row.oid));
    expect([out, worktrees, filter, limit, rows]).toEqual([out, worktrees, filter, limit, expected]);
    const plain = lines ? overLimit(result.rows) : null;
    expect([result.plain, result.lanes]).toEqual([plain, lanes(result.rows, null, { lines: lines && plain === null })]);
  }
});

test("read-only: the list of worktrees is allowed exactly as look asks for it, and in no other form", () => {
  const whole = ["worktree", "list", "--porcelain", "-z"];
  for (const before of [[], ["--no-replace-objects"]]) expect(allowed([...before, ...whole])).toBe(true);
  const wrong = [
    ["worktree", "list"], ["worktree", "list", "--porcelain"], ["worktree", "list", "-z", "--porcelain"], ["worktree", "list", "-z"], [...whole, "-v"], [...whole, "--expire=now"],
    [...whole, "--"], [...whole, "x"], ["worktree", "prune"], ["worktree", "prune", "-n"], ["worktree", "repair"], ["worktree", "add", "x"], ["worktree", "lock", "x"],
    ["worktree", "remove", "x"], ["worktree", "move", "x", "y"], ["worktree", "unlock", "x"], ["-C", "/w", ...whole], ["--no-replace-objects", "-C", "/w", ...whole],
    ["-c", "a.b=c", ...whole], ["--git-dir=/x", ...whole], ["--work-tree=/x", ...whole], ["--literal-pathspecs", ...whole], ["worktree"], ["list", "--porcelain", "-z"],
  ];
  for (const args of wrong) expect([args, allowed(args)]).toEqual([args, false]);
});
