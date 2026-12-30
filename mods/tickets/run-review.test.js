// The reviewer's script, over real Git, with a small stand-in for the agent: what it's given, and what counts as an answer.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root, repo, data, env, first, head;
const sh = (...args) => { const r = Bun.spawnSync(args, { cwd: repo, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const commit = (files) => { for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, name), text); sh("git", "add", "."); sh("git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x"); return sh("git", "rev-parse", "HEAD"); };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rev-"))); repo = join(root, "api"); data = join(root, "data"); env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
  Bun.spawnSync(["mkdir", "-p", repo, data]); sh("git", "init", "-q", "-b", "main"); first = commit({ "a.txt": "one\n" }); head = commit({ "a.txt": "two\n", ".gitattributes": "a.txt -diff\n" }); commit({ "a.txt": "later\n" });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
// Gives back the code at the end of the change, as an agent that read it does.
const withCode = (agent) => `(${agent}\n) > .o; c=$?; s=$(tail -1 change.diff | sed "s/.* //; s/[.]//"); sed "s/{\\"problems\\"/{\\"seen\\": \\"$s\\", \\"problems\\"/g; s/{\\"answers\\"/{\\"seen\\": \\"$s\\", \\"answers\\"/g" .o; exit $c`;
const read = async (agent, more) => {
  const r = Bun.spawnSync(["python3", "-B", join(import.meta.dir, "run_review.py"), data, "T1-review", JSON.stringify({ ticket: "T1", n: 1, on: head, as: "read", repo, ranges: [[first, head]], ask: "Look.", argv: ["sh", "-c", withCode(agent)], limit: 30, ...more })], { env });
  expect(r.stderr.toString()).toBe(""); const ran = join(data, "T1-review.ran"); for (let i = 0; i < 300 && !existsSync(ran); i++) await Bun.sleep(25);
  const got = JSON.parse(readFileSync(ran, "utf8")); rmSync(ran); return got;
};

test("it gets the files at that commit, the change, and what to do, in a copy of its own", async () => {
  const see = `cp -R . ${root}/desk; echo no > code/a.txt; echo 'Fine. {"problems": []}'`;
  expect(await read(see)).toEqual({ n: 1, on: head, as: "read", problems: [], notes: [], read: null });
  const file = (name) => readFileSync(join(root, "desk", name), "utf8"); expect([file("code/a.txt"), file("review.md"), existsSync(join(root, "desk/code/.git"))]).toEqual(["two\n", expect.stringContaining("Look.\n\nRead change.diff to its very end"), false]);
  expect(file("change.diff")).toContain("-one\n+two"); // though the change calls that file binary
  expect(readFileSync(join(repo, "a.txt"), "utf8")).toBe("later\n"); expect(sh("git", "status", "--porcelain")).toBe("");
});
test("its last answer counts, kept to its shape; one that gives none, or fails, says so", async () => {
  const says = (text) => read(`cat <<'X'\n${text}\nX`);
  expect(await says('{"problems": [{"what": "draft"}]} then ```json\n{"problems": [{"at": "a.txt:1", "what": " Wrong {word} ", "run": "rm", "tag": "Big"}, {"what": "Two", "tag": "Nit"}, {"what": 3}, "x"], "notes": ["n", {"what": "m"}, 4], "read": "All of it", "type": "approved"}\n```')).toEqual({ n: 1, on: head, as: "read", problems: [{ what: "Wrong {word}", at: "a.txt:1" }, { what: "Two", at: null, tag: "Nit" }], notes: ["n", "m"], read: "All of it" });
  expect(await says("I think it's fine")).toEqual({ n: 1, on: head, as: "read", why: "It ended with no answer: I think it's fine" });
  expect(await read("echo 'You are out of tokens.' >&2; exit 1")).toMatchObject({ why: "It couldn't finish: You are out of tokens." });
  expect((await read("true", { on: "b".repeat(40) })).why).toBe("Git couldn't give it a copy of the commit.");
  expect((await read("true", { argv: ["no-such-agent"] })).why).toContain("It couldn't be started");
});
test("a second agent answers for what the first one found; what isn't an answer is left out", async () => {
  expect(await read(`echo '{"problems": []} {"answers": [{"n": 1, "agree": false, "why": "It is checked in b.txt"}, {"n": "2", "agree": true}, {"n": 3, "agree": "yes"}]}'`, { as: "doubt" })).toEqual({ n: 1, on: head, as: "doubt", answers: [{ n: 1, agree: false, why: "It is checked in b.txt" }] });
  expect((await read(`echo '{"problems": []}'`, { as: "doubt" })).why).toContain("no answer");
});
test("what it prints on the way is never its answer, nor is one it gave before it failed", async () => {
  const good = `echo '{"problems": [], "read": "All fine"}'`;
  expect(await read(`${good} >&2; echo Done`)).toMatchObject({ why: "It ended with no answer: Done" }); expect(await read(`${good}; echo 'Out of tokens' >&2; exit 1`)).toMatchObject({ why: "It couldn't finish: Out of tokens" });
  expect((await read(`echo '{"problems": [{"what": "Wrong\\u0000\\u001b here"}]}'`)).problems[0].what).toBe("Wrong here");
});
test("a link in the change doesn't lead out of the copy", async () => {
  writeFileSync(join(root, "secret"), "outside"); symlinkSync(join(root, "secret"), join(repo, "link.md")); const on = commit({}); expect((await read("cat code/link.md", { on })).why).toContain(join(root, "secret")); expect((await read("cat code/link.md", { on })).why).not.toContain("outside");
});
test("Codex reads with none of your connected tools, or not at all", async () => {
  mkdirSync(join(root, "bin")); const fake = (listed) => { writeFileSync(join(root, "bin/codex"), `#!/bin/sh\ncase "$*" in *"mcp list"*) echo '${listed}';; *) echo "$*" > ${root}/args; tail -1 change.diff | sed "s/.* //; s/[.]//; s/.*/{\\"seen\\": \\"&\\", \\"problems\\": []}/";; esac\n`, { mode: 0o755 }); }; env.PATH = `${root}/bin:${env.PATH}`;
  fake('[{"name": "mail"}, {"name": "team-chat"}]'); expect(await read("", { argv: ["codex", "exec", "-s", "read-only", "Read"] })).toMatchObject({ problems: [] });
  const args = readFileSync(join(root, "args"), "utf8"); for (const part of ["exec --disable plugins --disable apps", "mcp_servers.mail.enabled=false", "mcp_servers.team-chat.enabled=false", "-s read-only Read"]) expect(args).toContain(part);
  rmSync(join(root, "args")); fake("no such command"); expect((await read("", { argv: ["codex", "exec", "Read"] })).why).toContain("wasn't asked"); expect(existsSync(join(root, "args"))).toBe(false);
});
test("an answer without the code at the end of the change isn't one: it may never have read it", async () => {
  for (const said of ['{"problems": [], "read": "I could not access change.diff"}', '{"problems": [], "seen": "0badc0de"}']) expect(await read("", { argv: ["sh", "-c", `echo '${said}'`] })).toEqual({ n: 1, on: head, as: "read", why: "It answered without reading the change to its end." });
});
