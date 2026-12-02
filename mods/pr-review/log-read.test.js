import { setDefaultTimeout, test, expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CO_AUTHORS, LINE_PARENTS, LINE_ROWS, parseLog } from "./log-lib.js";
import { COMMITS, logArgs, newestOnly, readLog } from "./log-read.js";
import { allowed, asks, gitFolder, subcommand, watchText } from "./log-setup.js";

setDefaultTimeout(30000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, make, manyCommits, newRepo, run } = gitFolder("log-read-");

const none = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const still = async () => {}; // a pause that doesn't wait
const read = (dir, filter = {}, limit = 1000, change) => readLog(gitIn(dir, change), { ...none, ...filter }, limit, still);
const subjects = ({ rows }) => rows.map(({ subject }) => subject);

// ---- logArgs ----

test("logArgs: every ref by default, and one commit more than the limit to know if there are more", () => {
  const { args, lines } = logArgs(none, 1000);
  expect(args).toEqual(expect.arrayContaining(["log", "-z", "--topo-order", "--decorate=full", "--branches", "--remotes", "--tags", "HEAD", "--max-count=1001"]));
  expect(args).toEqual(expect.arrayContaining(["--no-show-signature", "--encoding=UTF-8", "--literal-pathspecs", "--end-of-options"]));
  expect(lines).toBe(true);
});
test("logArgs: typed text can't become an option, and only the Branch filter keeps the lines", () => {
  const { args, lines } = logArgs({ ...none, text: "--all -n1", author: "-x", path: "-n" }, 10);
  expect(args).toContain("--grep=--all -n1");
  expect(args).toContain("--fixed-strings");
  expect(args).toContain("--author=-x");
  expect(args.slice(args.indexOf("--") + 1)).toEqual(["-n"]);
  expect(lines).toBe(false);
  expect(logArgs({ ...none, refs: ["refs/heads/a"] }, 10)).toMatchObject({ lines: true });
  expect(logArgs({ ...none, refs: ["refs/heads/a"] }, 10).args).not.toContain("--branches");
});

test("logArgs: each filter alone drops the lines, blank ones don't count, and a line break becomes a space", () => {
  for (const filter of [{ author: "Ana" }, { agent: true }, { since: "7 days ago" }, { path: "src" }, { text: "fix" }]) {
    expect(logArgs({ ...none, ...filter }, 10).lines).toBe(false);
  }
  expect(logArgs({ ...none, author: "", since: "", path: "", text: " \n " }, 10)).toEqual(logArgs(none, 10));
  const { args } = logArgs({ ...none, text: "a\nb\r\n\0c", author: "d\ne", since: "1 day\nago" }, 10);
  expect(args).toEqual(expect.arrayContaining(["--grep=a b c", "--author=d e", "--since-as-filter=1 day ago", "--regexp-ignore-case"]));
  expect(args.at(-1)).toBe("--");
});

test("logArgs: a branch is a full ref name or commit ID after --end-of-options, and anything else is refused", () => {
  const oid = "a".repeat(40);
  for (const ref of ["refs/heads/a", "refs/heads/-x", "refs/heads/feat/é@x", "refs/remotes/origin/a.b", "refs/tags/v1", oid]) {
    const { args } = logArgs({ ...none, refs: [ref] }, 10);
    expect(args.slice(args.indexOf("--end-of-options"))).toEqual(["--end-of-options", ref, "--"]);
  }
  const bad = [
    "", "main", "HEAD", "--all", "--output=x", "-n1", "^refs/heads/a", "refs/heads/a..refs/heads/b", "refs/heads/a...refs/heads/b", "refs/heads/a^!",
    "refs/heads/a~1", "refs/heads/a:file", "refs/heads/a@{1}", "refs/heads/*", "refs/heads/?", "refs/heads/[a]", "refs/heads/a b", "refs/heads/a\n",
    "refs/heads/a\0", "refs/heads//a", "refs/heads/a\\b", "refs/", "abc123", "a".repeat(41), `${oid}\n`, null, undefined, 5,
  ];
  for (const ref of bad) expect(() => logArgs({ ...none, refs: ["refs/heads/a", ref] }, 10)).toThrow("isn't a branch or tag");
  for (const limit of [0, -1, 1.5, NaN, Infinity, "10", null, undefined]) expect(() => logArgs(none, limit)).toThrow(RangeError);
});

test("a typed filter of 10,000 characters is read, and 10,001 is refused before any Git command", async () => {
  const TOO_LONG = "That filter is too long";
  for (const name of ["author", "since", "path", "text"]) {
    const sent = [];
    const stand = async (args) => { sent.push(args); return { code: 128, stdout: "", stderr: "stand-in" }; };
    const filter = (size) => ({ ...none, [name]: "a".repeat(size) });
    expect(() => logArgs(filter(10000), 10)).not.toThrow();
    await expect(readLog(stand, filter(10000), 10, still)).rejects.not.toThrow(TOO_LONG); // it got as far as asking Git
    expect(sent.length).toBeGreaterThan(0);
    sent.length = 0;
    expect(() => logArgs(filter(10001), 10)).toThrow(TOO_LONG);
    await expect(readLog(stand, filter(10001), 10, still)).rejects.toThrow(TOO_LONG);
    await expect(readLog(stand, filter(500000), 10, still)).rejects.toThrow(TOO_LONG);
    expect(sent).toEqual([]);
  }
  expect(() => logArgs({ ...none, author: null, since: null, path: null, text: null }, 10)).not.toThrow();
  expect(() => logArgs({ ...none, author: "Ana", since: "7 days ago", path: "src", text: "fix" }, 10)).not.toThrow();
  // Only text: anything else could pass the length check and reach Git.
  for (const name of ["author", "since", "path", "text"]) {
    for (const value of [5, ["a".repeat(20000)], new String("a"), { length: 1, replace: () => "--all" }, true]) {
      const sent = [];
      await expect(readLog(async (args) => { sent.push(args); return { code: 0, stdout: "", stderr: "" }; }, { ...none, [name]: value }, 10, still)).rejects.toThrow("A filter must be text");
      expect([name, value, sent]).toEqual([name, value, []]);
    }
  }
});

// ---- readLog: what it reads ----

test("readLog: text, author and path are found as they're written, and none of them can be an option or a pattern", async () => {
  const { dir, g, commit } = newRepo("typed");
  commit("Fix a.b", "Ana (x) [bot]");
  commit("fix aXb --all", "Ben");
  writeFileSync(join(dir, "-n"), "x"); writeFileSync(join(dir, "*.js"), "x"); writeFileSync(join(dir, "a.js"), "x");
  g("add", "--", "-n"); commit("add -n");
  g("--literal-pathspecs", "add", "--", "*.js"); commit("add a star");
  g("add", "a.js"); commit("add a.js");
  expect(subjects(await read(dir, { text: "A.B" }))).toEqual(["Fix a.b"]);
  expect(subjects(await read(dir, { text: "--all" }))).toEqual(["fix aXb --all"]);
  expect(subjects(await read(dir, { author: "Ana (x) [bot]" }))).toEqual(["Fix a.b"]);
  expect(subjects(await read(dir, { author: "Ben", text: "FIX" }))).toEqual(["fix aXb --all"]);
  expect(subjects(await read(dir, { path: "-n" }))).toEqual(["add -n"]);
  expect(subjects(await read(dir, { path: "*.js" }))).toEqual(["add a star"]); // not a.js
  for (const path of [":/", ":(glob)**", ":!a.js"]) expect(subjects(await read(dir, { path }))).toEqual([]);

  const file = join(ROOT, "written");
  for (const name of ["author", "since", "path", "text"]) await read(dir, { [name]: `--output=${file}` }).catch(() => {});
  await expect(read(dir, { refs: [`--output=${file}`] })).rejects.toThrow("isn't a branch or tag");
  expect(existsSync(file)).toBe(false);
  g("config", "grep.patternType", "perl");
  writeFileSync(join(dir, ".mailmap"), "Someone Else <t@example.com>\n");
  expect(subjects(await read(dir, { author: "Ben", text: "a" }))).toEqual(["fix aXb --all"]); // the name it's shown with
  expect(subjects(await read(dir, { author: "bEN" }))).toEqual(["fix aXb --all"]); // the same as with text
  g("config", "log.follow", "true");
  g("mv", "a.js", "b.js"); commit("rename a.js");
  expect(subjects(await read(dir, { path: "b.js" }))).toEqual(["rename a.js"]); // not the old name's commits too
});

test("readLog: a person's Git settings, and a file called HEAD, don't change what's read", async () => {
  const { dir, g } = newRepo("settings");
  make(dir, ["commit", "-q", "--allow-empty", "-m", "café 🎉"], { author: "Zoë" });
  // A signed commit, and a program to check it that always says the same. Git prints that with log.showSignature on.
  const signed = run(dir, ["cat-file", "commit", "HEAD"]).stdout.replace("\n\n", "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n");
  g("update-ref", "refs/heads/main", make(dir, ["hash-object", "-t", "commit", "-w", "--stdin"], { input: signed }));
  writeFileSync(join(ROOT, "check"), "#!/bin/sh\necho 'checked the signature' >&2\nexit 1\n", { mode: 0o755 });
  g("config", "gpg.program", join(ROOT, "check"));
  const plain = await read(dir);
  expect(plain.rows).toMatchObject([{ subject: "café 🎉", author: "Zoë", refs: [{ kind: "branch", name: "main" }] }]);
  writeFileSync(join(dir, "HEAD"), "x");
  const settings = { "log.showSignature": "true", "log.decorate": "no", "log.date": "relative", "log.abbrevCommit": "true", "format.pretty": "oneline", "color.ui": "always" };
  for (const [name, value] of Object.entries(settings)) g("config", name, value);
  expect(g("log", "-1")).toContain("checked the signature"); // so the setting does something here
  for (const encoding of ["ISO-8859-1", "UTF-16"]) {
    g("config", "i18n.logOutputEncoding", encoding);
    expect(await read(dir)).toEqual(plain);
  }
});

test("readLog: 1,001 commits with a limit of 1,000 say there are more, and 1,000 don't", async () => {
  const { dir, g } = newRepo("thousand");
  manyCommits(dir, 1001);
  const more = await read(dir);
  expect([more.rows.length, more.lanes.length, more.more, more.plain, more.stopped]).toEqual([1000, 1000, true, null, false]);
  expect([more.rows[0].subject, more.mainTip]).toEqual(["n1000", more.rows[0].oid]);
  g("update-ref", "refs/heads/main", "HEAD~1");
  expect(await read(dir)).toMatchObject({ rows: { length: 1000 }, more: false });
});

test("readLog: every branch, remote and tag; a Branch filter reads only its own, with lines", async () => {
  const { dir, g, commit } = newRepo("refs");
  const root = commit("root");
  for (const name of ["side", "tagged", "away"]) { g("switch", "-q", "-c", name, root); commit(name); }
  g("tag", "-a", "-m", "t", "v1", "tagged"); g("update-ref", "refs/remotes/origin/away", "away");
  g("switch", "-q", "main"); g("branch", "-q", "-D", "tagged", "away");
  expect(subjects(await read(dir)).sort()).toEqual(["away", "root", "side", "tagged"]);
  for (const [ref, subject] of [["refs/heads/side", "side"], ["refs/tags/v1", "tagged"], ["refs/remotes/origin/away", "away"]]) {
    const { rows, lanes } = await read(dir, { refs: [ref] });
    expect(rows.map((row) => row.subject)).toEqual([subject, "root"]);
    expect(lanes.map(({ pieces }) => pieces.length)).toEqual([1, 1]);
  }
  const side = g("rev-parse", "side"); // a detached worktree has no branch to filter by
  expect(subjects(await read(dir, { refs: [side] }))).toEqual(["side", "root"]);
  expect(subjects(await read(dir, { refs: [side, "refs/tags/v1"] })).sort()).toEqual(["root", "side", "tagged"]);
  await expect(read(dir, { refs: ["1".repeat(40)] })).rejects.toThrow("bad object");
});

test("readLog: a branch in the filter that has gone is an error, never every branch or a ref with a similar name", async () => {
  const { dir, g, commit } = newRepo("gone");
  const oid = commit("one");
  g("update-ref", "refs/heads/refs/heads/gone", oid); // Git would use this for refs/heads/gone
  g("update-ref", "refs/heads/gone/deeper", oid);
  for (const refs of [["refs/heads/gone"], ["refs/heads/main", "refs/heads/gone"], [`refs/heads/x-0-g${oid.slice(0, 8)}`]]) {
    await expect(read(dir, { refs })).rejects.toThrow("isn't in this repo any more");
  }
  g("tag", "blob", make(dir, ["hash-object", "-w", "--stdin"], { input: "x" }));
  expect((await read(dir, { refs: ["refs/tags/blob"] })).rows).toEqual([]);
});

test("readLog: an empty repo, an unborn HEAD beside other branches, and a detached HEAD", async () => {
  const { dir, g, commit } = newRepo("empty");
  expect(await read(dir)).toEqual({ rows: [], lanes: [], plain: null, more: false, stopped: false, unpushed: new Set(), mainTip: null, base: null });
  const one = commit("one");
  g("remote", "add", "origin", "/nowhere"); g("update-ref", "refs/remotes/origin/main", one);
  const two = commit("two");
  g("switch", "-q", "--orphan", "new");
  const orphan = await read(dir); // toMatchObject takes any set for `unpushed`, so it's compared with toEqual
  expect([orphan.rows.map(({ oid }) => oid), orphan.unpushed, orphan.mainTip]).toEqual([[two, one], new Set([two]), one]);
  expect(orphan.base).toEqual({ ref: "refs/remotes/origin/main", name: "main", oid: one }); // the default branch, for a window's list

  g("switch", "-q", "--detach", "main");
  const three = commit("three");
  const detached = await read(dir);
  expect([detached.rows.length, detached.rows[0].oid, detached.rows[0].refs]).toEqual([3, three, [{ kind: "head", name: "HEAD" }]]);
  expect(detached.unpushed).toEqual(new Set([two, three]));
});

test("readLog: a damaged repo, or a folder that isn't one, is an error and not an empty list", async () => {
  mkdirSync(join(ROOT, "not-a-repo"));
  await expect(read(join(ROOT, "not-a-repo"))).rejects.toThrow("not a git repository");
  for (const [name, text] of [["garbage", "garbage\n"], ["blank", ""], ["missing", `${"1".repeat(40)}\n`]]) {
    const { dir } = newRepo(name);
    writeFileSync(join(dir, ".git/refs/heads/main"), text); // the branch HEAD is on
    await expect(read(dir)).rejects.toThrow("bad object");
  }
  const { dir, commit } = newRepo("no-parent");
  const first = commit("one"); commit("two");
  rmSync(join(dir, ".git/objects", first.slice(0, 2), first.slice(2)));
  await expect(read(dir)).rejects.toThrow(); // Git prints "two" first, and only then fails
  const failed = (code) => (args, answer) => (asks(args, "rev-parse", "HEAD") ? { code, stdout: "", stderr: "" } : answer());
  for (const code of [128, -1]) await expect(read(dir, {}, 10, failed(code))).rejects.toThrow(`code ${code}`);
});

// ---- readLog: only complete output counts ----

const LIMIT = 8388608; // what Herdr keeps of a program's output, in bytes
const onLog = (make) => (args, answer) => (asks(args, "log") ? make(answer()) : answer());
const record = (subject) => `${["b".repeat(40), "", "A", "", "", "", "", subject].join("\0")}\0`;

test("readLog: output that was cut off, or could have been, is an error and gives no rows", async () => {
  const { dir, commit } = newRepo("cut");
  commit("one"); commit("two");
  const answers = (stdout) => onLog((real) => ({ ...real, stdout: typeof stdout === "function" ? stdout(real.stdout) : stdout }));
  // A whole last commit that ends right at the limit looks complete in every other way.
  const exact = record("x".repeat(LIMIT - record("").length));
  const wide = record("€".repeat(Math.ceil((LIMIT - record("").length) / 3))); // the same size in bytes, a third of the length
  expect([exact.length, Buffer.byteLength(wide) >= LIMIT]).toEqual([LIMIT, true]);
  for (const stdout of [exact, wide, record("x".repeat(Math.ceil(LIMIT / 3)))]) await expect(read(dir, {}, 10, answers(stdout))).rejects.toThrow("too much");
  const most = Math.ceil(LIMIT / 3) - 1 - record("").length; // the longest output that can't have been cut
  expect((await read(dir, {}, 10, answers(record("x".repeat(most))))).rows.length).toBe(1);
  await expect(read(dir, {}, 10, answers(record("x".repeat(most + 1))))).rejects.toThrow("too much");

  const broken = [(out) => out.slice(0, -1), (out) => `${out}x`, (out) => `${out}\0`, (out) => out.slice(0, out.indexOf("\0") + 1), () => "x", () => "\0", (out) => out.replace(/^./, "g")];
  for (const stdout of broken) await expect(read(dir, {}, 10, answers(stdout))).rejects.toThrow("didn't make sense");
  for (const code of [1, 128, 129, -1]) await expect(read(dir, {}, 10, onLog((real) => ({ ...real, code })))).rejects.toThrow(`code ${code}`);
  await expect(read(dir, {}, 10, onLog(() => { throw new Error("timed out"); }))).rejects.toThrow("timed out");
  const said = onLog(() => ({ code: 128, stdout: "", stderr: "warning: something else\nfatal: the reason\nhint: try this\n" }));
  await expect(read(dir, {}, 10, said)).rejects.toThrow(/^fatal: the reason$/);
});

test("readLog: pauses between reading the log and drawing it, and says why it drew no lines", async () => {
  const { dir, commit } = newRepo("limits");
  commit("one");
  const row = (i, parents) => `${[String(i).padStart(40, "0"), parents, "A", "", "", "", "", ""].join("\0")}\0`;
  const answer = (count, parents = () => "") => onLog((real) => ({ ...real, stdout: Array.from({ length: count }, (_, i) => row(i, parents(i))).join("") }));
  const ids = (count) => Array.from({ length: count }, (_, i) => `${i}`.padStart(40, "f")).join(" ");
  const plain = async (change, filter) => { const r = await read(dir, filter, 6000, change); return [r.plain, r.rows.length, r.lanes.some(({ pieces }) => pieces.length)]; };
  expect(await plain(answer(LINE_ROWS))).toEqual([null, LINE_ROWS, false]);
  expect(await plain(answer(LINE_ROWS + 1))).toEqual(["rows", LINE_ROWS + 1, false]);
  expect(await plain(answer(2, (i) => (i ? "" : ids(LINE_PARENTS))))).toEqual([null, 2, true]);
  expect(await plain(answer(2, (i) => ids(i ? 1 : LINE_PARENTS)))).toEqual(["parents", 2, false]);
  expect(await plain(answer(LINE_ROWS + 1), { text: "x" })).toEqual([null, LINE_ROWS + 1, false]); // a filter isn't a limit

  const order = [];
  const git = gitIn(dir, (args, real) => { order.push(subcommand(args)[0]); return real(); });
  const waiting = [];
  const reading = readLog(git, none, 10, () => new Promise((done) => { order.push("pause"); waiting.push(done); })).then(() => order.push("done"));
  for (const i of [0, 1, 2]) { // before counting the NULs, before using the answer, and before drawing it
    while (waiting.length === i) await Bun.sleep(1);
    expect([order.indexOf("log") < order.indexOf("pause"), order.at(-1), order.includes("symbolic-ref")]).toEqual([true, "pause", i === 2]);
    waiting[i]();
  }
  await reading;
  expect(order.at(-1)).toBe("done");
});

// ---- No turn runs too long: how much work is done, not how long it takes ----

const commitWith = (coAuthors, i = 1) => `${[String(i).padStart(40, "0"), "", "A", "", "", "", coAuthors, ""].join("\0")}\0`;
const repeat = (unit, length) => unit.repeat(Math.floor(length / unit.length));

test("parseLog: past CO_AUTHORS co-author values in the whole log, it stops at once and says that commit's agents are unknown", async () => {
  const values = (count, last) => `${"x\x1d".repeat(count - 1)}${last}`;
  const most = commitWith(values(CO_AUTHORS - 2, "Claude"), 1) + commitWith("", 2).repeat(5) + commitWith("Codex", 3) + commitWith("Gemini", 4) + commitWith("", 5);
  expect(parseLog(most).map(({ agents }) => agents)).toEqual([["Claude"], [], [], [], [], [], ["Codex"], ["Gemini"], []]); // "" is no value
  const over = parseLog(most + commitWith("Devin", 6) + commitWith("Amp", 7));
  expect([over.length, over.at(-1).oid, over.at(-1).agents]).toEqual([10, "6".padStart(40, "0"), null]);

  const inputs = [commitWith("\x1d".repeat(2700000)), repeat(commitWith("\x1d".repeat(64)), 2700000), repeat(commitWith("pi\x1d".repeat(1000)), 2700000)];
  for (const out of inputs) {
    let made = 0;
    const commits = await watchText((name, text, arg, result) => { if (name === "split" && arg === "\x1d") made += result.length; }, () => parseLog(out));
    expect([made, commits.at(-1).agents, commits.slice(0, -1).every(({ agents }) => agents !== null)]).toEqual([CO_AUTHORS + 1, null, true]);
  }
  for (const out of [commitWith(repeat("<", 2700000)), commitWith(repeat("a ", 2700000)), commitWith(`Claude ${repeat("a ", 2700000)}`)]) {
    const made = [];
    await watchText((name, text, arg, result) => { if (name === "split" && (arg === "<" || arg instanceof RegExp)) made.push(result.length); }, () => parseLog(out));
    expect(made).toEqual([1]); // at "<", and never at each space
  }
});

test("readLog: too many co-authors is an error, from a real commit too, and never shows only some of the agents", async () => {
  const { dir, g, commit } = newRepo("co-authors");
  commit("one\n\nCo-authored-by: Codex <x@example.com>");
  const tree = g("rev-parse", "HEAD^{tree}");
  for (const [count, agents] of [[CO_AUTHORS - 1, [["Claude"], ["Codex"]]], [CO_AUTHORS, null]]) {
    const text = `tree ${tree}\nparent ${g("rev-parse", "main")}\nauthor T <t@x> 1 +0000\ncommitter T <t@x> 1 +0000\n\nmany\n\nCo-authored-by: Claude${"\x1d".repeat(count - 1)}\n`;
    g("update-ref", "refs/heads/many", make(dir, ["hash-object", "-t", "commit", "-w", "--stdin"], { input: text }));
    for (const agent of [false, true]) {
      const reading = read(dir, { agent });
      if (agents) expect((await reading).rows.map((row) => row.agents)).toEqual(agents);
      else await expect(reading).rejects.toThrow(/^This log has too many co-authors to show\.$/);
    }
  }
});

test("readLog: parses, counts the NULs and draws in separate turns, and stops counting at one too many", async () => {
  const { dir } = newRepo("turns");
  manyCommits(dir, 5, (i) => `n${i}`);
  const events = [];
  const add = (event) => { if (events.at(-1) !== event || event === "pause") events.push(event); };
  const seen = (name, text, arg) => { if (arg === "\0") add(name === "split" ? "parse" : "count"); };
  const steps = async (filter, limit) => {
    events.length = 0;
    await watchText(seen, () => readLog(gitIn(dir, (args, answer) => { if (asks(args, "log")) add("git"); return answer(); }), { ...none, ...filter }, limit, async () => add("pause")));
    return events.join(" ");
  };
  expect(await steps({}, 10)).toBe("git parse pause count pause pause"); // the last pause is before lanes()
  expect(await steps({ agent: true }, 2)).toBe("git parse pause count pause pause ".repeat(3).trim()); // one between its reads

  const extra = onLog((real) => ({ ...real, stdout: `${record("x")}${"\0".repeat(1000000)}` }));
  let counted = 0;
  const counting = (name, text, arg, at) => { if (name === "indexOf" && arg === "\0" && at >= 0) counted++; };
  await watchText(counting, () => expect(read(dir, {}, 10, extra)).rejects.toThrow("didn't make sense"));
  expect(counted).toBeLessThanOrEqual(10); // one commit's 8, and then one or two more
});

test("logArgs and readLog: at most 10,000 commits, and one more to know if there are more", async () => {
  expect(COMMITS).toBe(10001);
  expect(logArgs(none, 10000).args).toContain("--max-count=10001");
  const before = calls.length;
  for (const limit of [10001, 20000]) {
    expect(() => logArgs(none, limit)).toThrow(RangeError);
    for (const agent of [false, true]) await expect(read(ROOT, { agent }, limit)).rejects.toThrow(RangeError);
  }
  expect(calls.length).toBe(before);
  const { dir } = newRepo("ten-thousand");
  manyCommits(dir, 10001);
  const { rows, more, plain } = await read(dir, {}, 10000);
  expect([rows.length, more, plain]).toEqual([10000, true, "rows"]);
});

// ---- readLog: what could be a guess ----

test("unpushed: only commits on no remote, and empty with no remote or no remote branch", async () => {
  const { dir, g, commit } = newRepo("pushed");
  const one = commit("one");
  g("update-ref", "refs/remotes/origin/main", one);
  const two = commit("two");
  g("switch", "-q", "-c", "side", one);
  const side = commit("side");
  expect((await read(dir)).unpushed).toEqual(new Set()); // remote branches, but no remote
  g("remote", "add", "origin", "/nowhere");
  expect((await read(dir)).unpushed).toEqual(new Set([two, side]));
  g("update-ref", "refs/remotes/me/fork/side", side);
  expect((await read(dir)).unpushed).toEqual(new Set([two]));
  const { dir: alone, g: g2, commit: commit2 } = newRepo("never-fetched");
  commit2("one"); g2("remote", "add", "origin", "/nowhere"); // a bare clone's remote has no branches here either
  expect((await read(alone)).unpushed).toEqual(new Set());
});

test("unpushed: a read that fails, is cut off or is changed by a push, fetch or removed remote says nothing", async () => {
  const { dir, g, commit } = newRepo("unsure");
  const one = commit("one"); const two = commit("two");
  const reset = () => { g("remote", "add", "origin", "/nowhere"); g("update-ref", "refs/remotes/origin/main", one); };
  reset();
  const on = (word, change) => (args, answer) => (asks(args, word) ? change(answer()) : answer());
  expect((await read(dir)).unpushed).toEqual(new Set([two]));
  const bad = [
    (r) => ({ ...r, code: 128 }), (r) => ({ ...r, code: -1 }), () => { throw new Error("late"); }, (r) => ({ ...r, stdout: r.stdout.slice(0, -1) }),
    (r) => ({ ...r, stdout: r.stdout.slice(0, -8) }), (r) => ({ ...r, stdout: `${r.stdout}abc\n` }), (r) => ({ ...r, stdout: `${two}\n`.repeat(Math.ceil(LIMIT / 3 / 41)) }),
  ];
  for (const change of bad) {
    const { rows, unpushed } = await read(dir, {}, 10, on("rev-list", change));
    expect([rows.length, unpushed]).toEqual([2, new Set()]);
  }
  for (const word of ["remote", "refs/remotes"]) {
    for (const change of bad.slice(0, 3)) expect((await read(dir, {}, 10, on(word, change))).unpushed).toEqual(new Set());
  }
  // Something else changes the remote branches just before, or just after, the read of what isn't on them.
  const during = [() => g("update-ref", "refs/remotes/origin/x", two), () => g("update-ref", "refs/remotes/origin/main", two), () => g("remote", "remove", "origin")];
  for (const change of during) {
    for (const first of [true, false]) {
      const racing = (args, answer) => { if (!asks(args, "rev-list")) return answer(); if (first) change(); const r = answer(); if (!first) change(); return r; };
      expect((await read(dir, {}, 10, racing)).unpushed).toEqual(new Set());
      if (!run(dir, ["remote"]).stdout) reset();
      g("update-ref", "-d", "refs/remotes/origin/x"); g("update-ref", "refs/remotes/origin/main", one);
    }
  }
});

test("mainTip: null when the default branch moved on after the log was read, or isn't known", async () => {
  const { dir, g, commit } = newRepo("moved");
  const one = commit("one");
  expect((await read(dir)).mainTip).toBe(one);
  const moving = (args, answer) => { const r = answer(); if (asks(args, "log")) commit("later"); return r; };
  expect(await read(dir, {}, 10, moving)).toMatchObject({ rows: [{ oid: one }], mainTip: null });
  expect((await read(dir, {}, 10, (args, answer) => { if (asks(args, "symbolic-ref")) throw null; return answer(); })).mainTip).toBe(null);
  g("branch", "-q", "-m", "main", "other");
  expect((await read(dir)).mainTip).toBe(null);
});

test("newestOnly: an older read's answer or error is dropped, whatever order they come back in", async () => {
  const newest = newestOnly();
  const held = () => { let done, fail; const promise = new Promise((y, n) => { done = y; fail = n; }); return { promise, done, fail }; };
  const [a, b, d] = [held(), held(), held()];
  const results = [newest(() => a.promise), newest(() => b.promise), newest(() => d.promise)];
  d.done("new"); a.done("old"); b.fail(null);
  expect(await Promise.all(results)).toEqual([null, null, "new"]);
  await expect(newest(async () => { throw new Error("newest"); })).rejects.toThrow("newest");
  const another = newestOnly(); // each log on screen has its own numbers
  const slow = held();
  const waiting = newest(() => slow.promise);
  expect(await another(async () => "other")).toBe("other");
  slow.done("mine");
  expect(await waiting).toBe("mine");
});

// ---- The agent filter ----

test("the agent filter: only commits whose co-author line names an agent, in steps that each read the whole list", async () => {
  const { dir } = newRepo("agents");
  const named = new Set([0, 3, 2998, 2999]);
  manyCommits(dir, 3000, (i) => (named.has(i) ? `n${i}\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>` : `n${i} by Claude`));
  const counts = [];
  const counting = (args, answer) => { if (asks(args, "log")) counts.push(args.find((arg) => arg.startsWith("--max-count="))); return answer(); };
  const all = await read(dir, { agent: true }, 1000, counting);
  expect(subjects(all)).toEqual(["n2999", "n2998", "n3", "n0"]);
  expect(all).toMatchObject({ more: false, stopped: false, plain: null });
  expect(all.lanes.every(({ pieces }) => pieces.length === 0)).toBe(true);
  expect(counts).toEqual(["--max-count=1001", "--max-count=2001", "--max-count=3001"]);
  expect(calls.flat().some((arg) => String(arg).startsWith("--skip"))).toBe(false); // a page can't be added to older rows
  expect(await read(dir, { agent: true }, 1)).toMatchObject({ rows: [{ subject: "n2999" }], more: true, stopped: false });
  const cut = onLog((real) => ({ ...real, stdout: real.stdout.length > 300000 ? record("x".repeat(LIMIT)) : real.stdout }));
  await expect(read(dir, { agent: true }, 1000, cut)).rejects.toThrow("too much");
});

test("the agent filter: stops at 10,000 commits and says so, but not when that's all of them", async () => {
  const { dir, g } = newRepo("many-agents");
  manyCommits(dir, 10001, (i) => (i < 2 ? `n${i}\n\nCo-authored-by: Codex <x@example.com>` : `n${i}`));
  expect(await read(dir, { agent: true }, 4000)).toMatchObject({ rows: [{ subject: "n1" }], more: false, stopped: true });
  g("update-ref", "refs/heads/main", "HEAD~1");
  expect(await read(dir, { agent: true }, 10000)).toMatchObject({ rows: [{ subject: "n1" }, { subject: "n0" }], more: false, stopped: false });
});

// ---- Read-only ----

test("read-only: every Git command in these files, and every one these tests ran, only reads", () => {
  const written = ["git-read.js", "log-lib.js", "log-read.js"].flatMap((file) => {
    const code = readFileSync(join(import.meta.dir, file), "utf8").replace(/^\s*\/\/.*$/gm, "");
    const literal = [...code.matchAll(/\b(?:git\(|ask(?:Lines)?\(git, )\[([^\]]*)\]/g)].map(([, list]) => list.split(",").map((arg) => arg.trim().replace(/^["'`]|["'`]$/g, "")));
    // Any other call must be one of these two. Their arguments come from a call counted above, or from logArgs.
    const other = [...code.matchAll(/\b(?:git\(|ask(?:Lines)?\(git, )(?!\[)([^)]*)\)/g)].map(([, args]) => args);
    expect(other.filter((args) => !["args", "git, args"].includes(args))).toEqual([]);
    return literal.filter((args) => args.join() !== "--no-replace-objects,...args"); // asStored, which adds it to the others
  });
  expect(written.length).toBeGreaterThan(10);
  expect(subcommand(logArgs(none, 10).args)[0]).toBe("log");
  for (const args of [...written, ...calls]) if (!allowed(args)) throw new Error(`not read-only: ${JSON.stringify(args)}`);
  expect([...new Set(calls.map((args) => subcommand(args)[0]))].sort()).toEqual(["for-each-ref", "log", "remote", "rev-list", "rev-parse", "symbolic-ref"]);
  const wrong = [
    ["commit"], ["log", "--output=x"], ["log", "--textconv"], ["diff", "--output", "x", "--"], ["-C", "log", "push"], ["-c", "a=b", "fetch"], ["-c", "a=b", "log"],
    ["-C", "x", "log"], ["--paginate", "log"], ["--git-dir=x", "log"], ["remote", "add"], ["worktree", "prune"], ["symbolic-ref", "-q", "HEAD", "refs/heads/x"],
    ["symbolic-ref", "-d", "HEAD"], ["status", "--renames"], ["rev-parse", "--symbolic"], ["for-each-ref", "--shell"], ["rev-list", "--objects"], ["-C"], [],
  ];
  for (const args of wrong) expect([args, allowed(args)]).toEqual([args, false]);
});
