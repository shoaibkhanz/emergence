import { setDefaultTimeout, test, expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { READ } from "./git-read.js";
import { fingerprint } from "./log-read.js";
import { allowed, asks, gitFolder, subcommand } from "./log-setup.js";

// Whose worktree it is: fingerprint reads one only if its common Git folder is the log's own, in the same text.

setDefaultTimeout(60000); // real Git is slow on a busy machine
const { ROOT, calls, gitIn, make, newRepo, run } = gitFolder("log-whose-");
const still = async () => {}; // a pause that doesn't wait
const TOP = "true\n.git\n\n", REPO = "/r/.git\n"; // a stand-in's answers at the top of an ordinary repo
const NFD = `cafe${String.fromCharCode(0x301)}`, NFC = NFD.normalize("NFC"); // one name in two Unicode forms, which a Mac takes for one folder
const stateOf = async (git, path) => JSON.parse(await fingerprint(git, [{ path }], still))[1];
const unknown = (path) => [path, null, null, null];
const ranStatus = (since) => calls.slice(since).some((args) => subcommand(args)[0] === "status");
// `status` alone, as fingerprint ran it before either check: what a worktree would be taken for without them.
const statusOnly = (dir) => gitIn(dir, (args, answer) => {
  const stdout = asks(args, "--show-prefix") ? TOP : asks(args, "--git-common-dir") ? REPO : null;
  return stdout ? { code: 0, stdout, stderr: "" } : answer();
});
const withBareOption = (dir) => gitIn(dir, (args) => run(dir, [...READ, "-c", "safe.bareRepository=explicit", ...args])); // as PR 2's READ will be
const add = (from, path, ...options) => { // a worktree with a commit and a new file of its own
  make(from, ["worktree", "add", "-q", ...(options.length ? options : ["--detach"]), path]);
  make(path, ["commit", "-q", "--allow-empty", "-m", "w"]);
  writeFileSync(join(path, "new"), "x");
  return path;
};

// The only program here: it writes a line in the tests' folder, and passes its input through.
const marker = join(ROOT, "ran");
const config = `[core]\n\trepositoryformatversion = 0\n\tbare = false\n[filter "x"]\n\tclean = "echo ran >> '${marker}'; cat"\n`;
const ran = () => { const did = existsSync(marker); rmSync(marker, { force: true }); return did; };
let seed = null; // a repo with one file that the filter is for
function seedFiles(to, names) {
  if (!seed) {
    seed = newRepo("seed");
    writeFileSync(join(seed.dir, "f.t"), "1\n"); writeFileSync(join(seed.dir, ".gitattributes"), "*.t filter=x\n");
    seed.g("add", "."); seed.commit("seed");
  }
  mkdirSync(to, { recursive: true });
  for (const name of names) cpSync(join(seed.dir, [".gitattributes", "f.t"].includes(name) ? "" : ".git", name), join(to, name), { recursive: true });
  if (names.includes("f.t")) writeFileSync(join(to, "f.t"), "2\n"); // changed, so `status` needs the filter
}
// With READ and with PR 2's option: the worktree is unknown, `status` never runs, and nor does the program.
async function neverRead(log, path) {
  for (const git of [gitIn(log), withBareOption(log)]) {
    const since = calls.length;
    expect([await stateOf(git, path), ranStatus(since), ran()]).toEqual([unknown(path), false, false]);
  }
}

test("fingerprint: a worktree whose .git is gone, and whose own files are a Git folder, is unknown and its program never runs", async () => {
  const { dir, g, commit } = newRepo("lost");
  const source = newRepo("lost-source"); source.commit("inside");
  commit("one");
  g("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${source.dir}`, "inside"); commit("two");
  const inside = join(dir, "inside");
  const places = [[dir, (n) => join(ROOT, `lost-beside${n}`)], [inside, (n) => join(dir, ".git/modules/inside", `live${n}`)]]; // PR 2's option doesn't cover the second
  let n = 0;
  for (const [log, at] of places) {
    for (const gone of ["removed", "an empty folder"]) {
      const path = add(log, at(n++));
      seedFiles(path, ["HEAD", "objects", "refs", "index", "f.t", ".gitattributes"]);
      writeFileSync(join(path, "config"), config.replace("bare = false\n", "bare = false\n\tworktree = .\n"));
      rmSync(join(path, ".git"));
      if (gone !== "removed") mkdirSync(join(path, ".git"));
      await neverRead(log, path);
      expect([gone, (await stateOf(statusOnly(log), path))[1], ran()]).toEqual([gone, seed.g("rev-parse", "HEAD"), true]); // so this can fail
    }
  }
});

test("fingerprint: a worktree that leads to another repo is unknown, however it leads there", async () => {
  const own = newRepo("mine"); own.commit("mine");
  let n = 0;
  const other = () => { const repo = newRepo(`theirs${n++}`); return { ...repo, head: repo.commit("theirs") }; };
  const rows = {
    ".git names another repo": () => { const o = other(), path = add(own.dir, join(ROOT, `led${n}`)); writeFileSync(join(path, ".git"), `gitdir: ${o.dir}/.git\n`); return [own.dir, path, o.head]; },
    ".git links to another repo's": () => { const o = other(), path = add(own.dir, join(ROOT, `led${n}`)); rmSync(join(path, ".git")); symlinkSync(join(o.dir, ".git"), join(path, ".git")); return [own.dir, path, o.head]; },
  };
  // Git drops newlines and carriage returns from the end of the path in a .git file, and of the one in commondir.
  for (const [name, end] of [["a newline", "\n"], ["CR", "\r"], ["CR LF", "\r\n"]]) {
    rows[`its Git folder's path ends in ${name}, and another repo is at the shorter path`] = () => {
      const o = other(), store = join(ROOT, `store${n}.git`), path = join(ROOT, `led${n}`), log = join(ROOT, `led${n}-log`);
      mkdirSync(path); make(path, ["init", "-q", "-b", "main", `--separate-git-dir=${store}${end}`]); // Git writes this .git itself
      make(`${store}${end}`, ["worktree", "add", "-q", "--orphan", "-b", "log", log]); make(log, ["commit", "-q", "--allow-empty", "-m", "mine"]);
      cpSync(join(o.dir, ".git"), store, { recursive: true });
      return [log, path, o.head];
    };
  }
  for (const end of ["\n", "\r\n"]) {
    rows[`a linked worktree's commondir names another repo, ending in ${JSON.stringify(end)}`] = () => {
      const o = other(), path = join(ROOT, `led${n}`);
      o.g("branch", `b${n}`); add(own.dir, path, "-b", `b${n}`);
      writeFileSync(join(own.dir, ".git/worktrees", `led${n}`, "commondir"), `${o.dir}/.git${end}`);
      return [own.dir, path, o.head];
    };
    rows[`a main .git's commondir names another repo, ending in ${JSON.stringify(end)}`] = () => {
      const o = other(), mine = newRepo(`led${n}`); mine.commit("its own");
      writeFileSync(join(mine.dir, ".git/commondir"), `${o.dir}/.git${end}`);
      return [own.dir, mine.dir, o.head];
    };
  }
  rows["a submodule called \"sub\\r\", whose .git Git reads as the one called \"sub\""] = () => {
    const o = other(), holds = newRepo(`led${n}`), clone = join(ROOT, `led${n}-clone`);
    writeFileSync(join(holds.dir, ".gitmodules"), ["sub", "sub\r"].map((name, i) => `[submodule "${name}"]\n\tpath = ${"ab"[i]}\n\turl = file://${o.dir}\n`).join(""));
    holds.g("add", ".gitmodules");
    for (const path of ["a", "b"]) holds.g("update-index", "--add", "--cacheinfo", `160000,${o.head},${path}`);
    holds.commit("holds both");
    holds.g("-c", "protocol.file.allow=always", "clone", "-q", "--recurse-submodules", `file://${holds.dir}`, clone);
    expect(readFileSync(join(clone, "b/.git"), "utf8")).toBe("gitdir: ../.git/modules/sub\r\n");
    return [clone, join(clone, "b"), o.head];
  };
  for (const [name, lead] of Object.entries(rows)) {
    const [log, path, theirs] = lead();
    const since = calls.length;
    expect([name, await stateOf(gitIn(log), path), ranStatus(since)]).toEqual([name, unknown(path), false]);
    expect([name, (await stateOf(statusOnly(log), path))[1]]).toEqual([name, theirs]); // without the check, it's taken for the other repo
  }
});

test("fingerprint: a Git folder that only leads to the log's own is unknown, so asking Git again inside it could not be trusted", async () => {
  const own = newRepo("chain"); own.commit("mine");
  let n = 0;
  // The worktree's .git names `x`, whose commondir names `y`: the program is in y's config.
  const led = (y) => {
    const path = add(own.dir, join(ROOT, `chain-wt${n}`)), x = join(ROOT, `chain-x${n++}`);
    seedFiles(x, ["HEAD", "index"]); writeFileSync(join(x, "commondir"), `${y}\n`);
    seedFiles(y, ["objects", "refs"]); writeFileSync(join(y, "config"), config);
    seedFiles(path, ["f.t", ".gitattributes"]); writeFileSync(join(path, ".git"), `gitdir: ${x}\n`);
    return path;
  };
  // y has no HEAD, so Git run inside it goes up to the log's own .git.
  for (const y of [join(own.dir, "no-head"), join(own.dir, ".git/no-head")]) {
    const path = led(y);
    await neverRead(own.dir, path);
    expect([y, run(y, [...READ, "rev-parse", "--path-format=absolute", "--git-common-dir"]).stdout]).toEqual([y, `${own.dir}/.git\n`]);
    expect([y, (await stateOf(statusOnly(own.dir), path))[1], ran()]).toEqual([y, seed.g("rev-parse", "HEAD"), true]); // so this can fail
  }
  // y is a Git folder whose own commondir names the log's .git: inside it, Git gives the log's answer, with "." for its Git folder.
  for (const y of [join(ROOT, "chain-y"), join(ROOT, "chain-hold/.git/modules/y")]) { // PR 2's option doesn't cover the second
    const path = led(y);
    seedFiles(y, ["HEAD"]); writeFileSync(join(y, "commondir"), `${own.dir}/.git\n`);
    await neverRead(own.dir, path);
    expect([y, run(y, [...READ, "rev-parse", "--git-dir", "--path-format=absolute", "--git-common-dir"]).stdout]).toEqual([y, `.\n${own.dir}/.git\n`]);
    expect([y, (await stateOf(statusOnly(own.dir), path))[1], ran()]).toEqual([y, seed.g("rev-parse", "HEAD"), true]); // so this can fail
  }
});

// Each spelling of `path` that leads to the same folder on this file system.
const spellings = (path) => [path, `${path}/`, `/System/Volumes/Data${path}`, path.replace(ROOT, ROOT.toUpperCase()), path.normalize("NFC"), path.normalize("NFD")]
  .filter((spelt, i, all) => all.indexOf(spelt) === i && existsSync(spelt) && statSync(spelt).ino === statSync(path).ino);
const listed = (dir) => make(dir, ["worktree", "list", "--porcelain", "-z"]).split("\0").filter((line) => line.startsWith("worktree ")).map((line) => line.slice(9));

test("fingerprint: a working worktree is read as before from every worktree of its own repo, however its path is written", async () => {
  const { dir, g, commit } = newRepo("same");
  const source = newRepo("same-source"); source.commit("inside");
  commit("one");
  g("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", `file://${source.dir}`, "inside"); commit("two");
  const inside = join(dir, "inside"), link = join(ROOT, "same-link"), bare = join(ROOT, "same-bare.git"), sep = join(ROOT, "same-sep");
  symlinkSync(dir, link);
  make(dir, ["clone", "-q", "--bare", dir, bare]);
  mkdirSync(sep); make(sep, ["init", "-q", "-b", "main", `--separate-git-dir=${join(ROOT, "same-sep.git")}`]); make(sep, ["commit", "-q", "--allow-empty", "-m", "s"]);
  const repos = { // every folder the log can be opened in, and every way to write each worktree's path
    ordinary: [dir, add(dir, join(ROOT, "same-linked")), add(dir, join(ROOT, `same-${NFD}`)), add(dir, join(link, "trees-in-link"))],
    submodule: [inside, add(inside, join(ROOT, "same-sub-linked")), add(inside, join(dir, ".git/modules/inside/live"))],
    bare: [add(bare, join(ROOT, "same-bare-one")), add(bare, join(bare, "two"))],
    separate: [sep, add(sep, join(ROOT, "same-sep-linked"))],
  };
  // Git before 2.48 has no --relative-paths, and before 2.45 no reftable: those rows are left out there.
  if (run(dir, ["worktree", "add", "-q", "--detach", "--relative-paths", join(ROOT, "same-relative")]).code === 0) repos.ordinary.push(join(ROOT, "same-relative"));
  for (const [name, option] of [["sha256", "--object-format=sha256"], ["reftable", "--ref-format=reftable"]]) {
    const top = join(ROOT, `same-${name}`);
    if (run(dir, ["init", "-q", "-b", "main", option, top]).code !== 0) continue;
    make(top, ["commit", "-q", "--allow-empty", "-m", name]);
    repos[name] = [top, add(top, `${top}-linked`)];
  }
  const rows = [];
  for (const [name, places] of Object.entries(repos)) {
    for (const log of places) {
      // Git's answer for a path doesn't depend on where it's asked from, so one place reads every spelling.
      for (const path of log === places[0] ? places.flatMap(spellings) : places) {
        const [now, before] = [await stateOf(gitIn(log), path), await stateOf(statusOnly(log), path)];
        if (JSON.stringify(now) !== JSON.stringify(before) || typeof now[3] !== "number") rows.push([name, log, now, before]);
      }
    }
  }
  expect(rows).toEqual([]);
  expect(spellings(dir).length).toBeGreaterThan(process.platform === "darwin" ? 2 : 1); // on a Mac: through /System/Volumes/Data, and in capitals
  // A submodule is a repo of its own: neither lists the other's worktrees, so neither is asked for them.
  const [mine, its] = [listed(dir), listed(inside)];
  expect([mine.filter((path) => its.includes(path)), mine.includes(inside), its.includes(dir)]).toEqual([[], false, false]);
  expect(await stateOf(gitIn(dir), inside)).toEqual(unknown(inside));
  expect(await stateOf(gitIn(inside), dir)).toEqual(unknown(dir));
}, 180000); // every worktree, written every way, from every other one

// Known limit: Git prints each worktree's common Git folder as that worktree's own files spell it.
test("fingerprint: after its repo's folder is renamed only in letter case or Unicode form, an older worktree is unknown until it's renamed back", async () => {
  for (const [from, to] of [["renamed", "Renamed"], [`rename-${NFC}`, `rename-${NFD}`]]) {
    const { dir: was, commit } = newRepo(from); commit("one");
    const older = add(was, join(ROOT, `${from}-older`)), now = join(ROOT, to);
    const folds = existsSync(now); // this file system takes both spellings for one folder. If it doesn't, the older worktree is simply broken.
    renameSync(was, join(ROOT, "renaming")); renameSync(join(ROOT, "renaming"), now);
    const newer = add(now, join(ROOT, `${from}-newer`));
    const known = async (log) => Promise.all([now, older, newer].map(async (path) => (await stateOf(gitIn(log), path))[1] !== null));
    expect([to, "main", await known(now)]).toEqual([to, "main", [true, false, true]]);
    expect([to, "newer", await known(newer)]).toEqual([to, "newer", [true, false, true]]);
    if (!folds) continue;
    expect([to, "older", await known(older)]).toEqual([to, "older", [false, true, false]]);
    expect(run(older, ["status", "--porcelain"]).code).toBe(0); // it works: only the spelling differs
    renameSync(now, join(ROOT, "renaming")); renameSync(join(ROOT, "renaming"), was);
    expect([to, "back", await known(was)]).toEqual([to, "back", [true, true, false]]); // and now the one made meanwhile is unknown
  }
});

const STATUS = { code: 0, stdout: `# branch.oid ${"a".repeat(40)}\0# branch.head main\0? new\0`, stderr: "" };
const ok = (stdout) => ({ code: 0, stdout, stderr: "" });
// A stand-in Git. `own()` answers for the log's own common Git folder, and `theirs(path)` for a worktree's. `asked` is every command, in order.
function standIn(own, theirs = () => ok(REPO)) {
  const asked = [];
  const git = async (args) => {
    const at = args.indexOf("-C"), [first, second] = subcommand(args);
    const name = asks(args, "--show-prefix") ? "place" : asks(args, "--git-common-dir") ? "repo" : first === "status" ? first : `${first} ${second}`;
    asked.push(at < 0 ? name : `${name} ${args[at + 1]}`);
    if (name === "place") return ok(TOP);
    if (name === "repo") return at < 0 ? own() : theirs(args[at + 1]);
    return name === "status" ? STATUS : ok(first === "for-each-ref" ? "a refs/heads/a \n" : "false\n");
  };
  return { asked, git, read: async (paths) => JSON.parse(await fingerprint(git, paths.map((path) => ({ path })), still)).slice(1) };
}
const state = (path) => [path, "a".repeat(40), "main", 1];
// Not a common Git folder: nothing, a failure, a warning, or text that isn't one whole absolute path and a newline.
const odd = [
  undefined, null, 5, "", {}, ok(undefined), ok(null), ok(5), ok(""), ok("\n"), ok(".git\n"), ok("r/.git\n"), ok(REPO.trimEnd()), ok(` ${REPO}`), ok(`\n${REPO}`),
  ok("--path-format=absolute\n.git\n"), // Git before 2.31 prints an option it doesn't know
  { ...ok(REPO), code: 128 }, { ...ok(REPO), code: 1 }, { ...ok(REPO), code: undefined }, { ...ok(REPO), stderr: "warning: x\n" }, { ...ok(REPO), stderr: undefined }, { code: 128, stdout: "", stderr: "fatal: not a git repository\n" },
];

test("fingerprint: if the log's own common Git folder isn't known, every worktree is unknown and none is read", async () => {
  const answers = [...odd.map((answer) => () => answer), () => { throw new Error("closed"); }, () => new Promise((_, fail) => fail(new Error("late")))];
  for (const [i, own] of answers.entries()) {
    for (const theirs of [() => ok(REPO), own]) { // the same odd answer from a worktree is not a match
      const { asked, read } = standIn(own, theirs);
      expect([i, await read(["/a", "/b"])]).toEqual([i, [unknown("/a"), unknown("/b")]]);
      expect([i, asked.toSorted()]).toEqual([i, ["for-each-ref --format=%(objectname) %(refname) %(symref)", "repo", "rev-parse --is-shallow-repository"]]);
    }
  }
  const refs = standIn(() => { throw new Error("closed"); });
  expect(JSON.parse(await fingerprint(refs.git, [], still))).toEqual([[["a refs/heads/a "], ["false"]]]); // the refs and the shallow check are still read
});

test("fingerprint: a worktree is read only if its common Git folder is exactly the log's own, and both checks come before status", async () => {
  const whole = standIn(() => ok(REPO));
  expect(await whole.read(["/a", "/b", "/c", "/d", "/e"])).toEqual(["/a", "/b", "/c", "/d", "/e"].map(state));
  expect(whole.asked.indexOf("repo")).toBeLessThan(whole.asked.findIndex((name) => name.startsWith("place")));
  for (const path of ["/a", "/b", "/c", "/d", "/e"]) expect(whole.asked.filter((name) => name.endsWith(path))).toEqual([`place ${path}`, `repo ${path}`, `status ${path}`]);
  expect(whole.asked.length).toBe(3 + 3 * 5); // one more than before for the log, and one more for each worktree: nothing else is ever asked

  const near = [`${REPO}\n`, REPO.replace("\n", "\r\n"), REPO.replace("\n", "/\n"), REPO.toUpperCase(), REPO.replace("/r/", "/r/../r/"), `${REPO.trimEnd()}/worktrees/w\n`, "/r\n", "/\n"].map(ok);
  const differs = [...odd.map((answer) => [ok(REPO), answer]), ...near.flatMap((answer) => [[ok(REPO), answer], [answer, ok(REPO)]]), [ok(`/${NFC}/.git\n`), ok(`/${NFD}/.git\n`)]];
  for (const [own, theirs] of differs) {
    const { asked, read } = standIn(() => own, (path) => (path === "/odd" ? theirs : own));
    expect([theirs, await read(["/a", "/odd", "/b"])]).toEqual([theirs, [state("/a"), unknown("/odd"), state("/b")]]);
    expect([theirs, asked.filter((name) => name.endsWith("/odd"))]).toEqual([theirs, ["place /odd", "repo /odd"]]); // and no status
  }
  for (const fail of [() => { throw new Error("closed"); }, () => new Promise((_, no) => no(new Error("late")))]) {
    const { asked, read } = standIn(() => ok(REPO), (path) => (path === "/odd" ? fail() : ok(REPO)));
    expect(await read(["/a", "/odd", "/b"])).toEqual([state("/a"), unknown("/odd"), state("/b")]);
    expect(asked).not.toContain("status /odd");
  }
});

test("fingerprint: a worktree whose repo is never answered doesn't hold up the others", async () => {
  let answer = null;
  const paths = ["/a", "/slow", "/b", "/c", "/d", "/e", "/f"];
  const { asked, read } = standIn(() => ok(REPO), (path) => (path === "/slow" ? new Promise((done) => { answer = done; }) : ok(REPO)));
  const reading = read(paths);
  for (let i = 0; i < 50 && asked.filter((name) => name.startsWith("status")).length < 6; i++) await Bun.sleep(1);
  expect(asked.filter((name) => name.startsWith("status")).toSorted()).toEqual(paths.filter((path) => path !== "/slow").map((path) => `status ${path}`));
  answer(ok(REPO));
  expect(await reading).toEqual(paths.map(state)); // in the order they were given
  expect(asked.slice(-1)).toEqual(["status /slow"]);
});

test("read-only: the check of whose worktree it is, is allowed only whole", () => {
  const whole = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
  for (const before of [[], ["-C", "/w"], ["--no-replace-objects"], ["--no-replace-objects", "-C", "/w"]]) expect(allowed([...before, ...whole])).toBe(true);
  const wrong = [
    ["rev-parse", "--git-common-dir"], ["rev-parse", "--path-format=absolute"], ["rev-parse", "--git-common-dir", "--path-format=absolute"],
    ["rev-parse", "--path-format=relative", "--git-common-dir"], ["rev-parse", "--path-format=absolute", "--git-dir"], ["rev-parse", "--path-format=absolute", "--show-toplevel"],
    ["rev-parse", "--git-dir", "--path-format=absolute", "--git-common-dir"], // asked inside a folder that a worktree names, this isn't safe
    [...whole, "--git-dir"], [...whole, "--verify"], [...whole, "HEAD"], [...whole, "--"], ["--git-dir=/x", ...whole], ["--work-tree=/x", ...whole], ["-c", "a.b=c", ...whole],
    ["status", "--path-format=absolute"], ["log", "--git-common-dir"], ["-C", "/w", "rev-parse", "--is-shallow-repository"],
  ];
  for (const args of wrong) expect([args, allowed(args)]).toEqual([args, false]);
});

test("read-only: every Git command these tests ran only reads", () => {
  expect(calls.filter((args) => !allowed(args))).toEqual([]);
  expect([...new Set(calls.map((args) => subcommand(args)[0]))].sort()).toEqual(["for-each-ref", "rev-parse", "status"]);
});
