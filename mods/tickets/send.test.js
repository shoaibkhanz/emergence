// What is posted, and where: over real Git, with a stand-in for gh that keeps every command it was given.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stand } from "../stand-ins.js";
const { asReview, sendReview, shownLines } = await import("./send.js");
const { addEvent, createTicket, readTicket } = await import("./store.js");

let root, repo, env, base, head, newest, posts, fail;
const sh = (...args) => { const r = Bun.spawnSync(args, { cwd: repo, env }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const commit = (text) => { writeFileSync(join(repo, "a.js"), text); sh("git", "add", "."); sh("git", "commit", "-q", "-m", "x"); return sh("git", "rev-parse", "HEAD"); };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "send-"))); repo = join(root, "api"); mkdirSync(repo); env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" }; posts = []; fail = null;
  writeFileSync(join(root, ".gitconfig"), "[user]\n\tname = t\n\temail = t@t\n[diff]\n\tnoprefix = true\n\tcontext = 40\n"); sh("git", "init", "-q", "-b", "main"); base = commit("1\n2\n3\n4\n5\n6\n7\n8\n9\n"); head = newest = commit("1\n2\n3\n4\nfive\n6\n7\n8\n9\n");
  const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null), ok = (x) => ({ code: 0, stdout: JSON.stringify(x), stderr: "" });
  const gh = (args) => { if (args[0] === "repo") return ok({ nameWithOwner: "acme/api", url: "https://github.example/acme/api", defaultBranchRef: { name: "main" } }); if (args[0] === "pr") return ok({ number: 4, headRefOid: newest }); posts.push(args); return fail ?? ok({ id: 1 }); };
  stand.herdr = { appHome: () => join(root, "app"), checking: () => false, readTextFile: async (p) => read(p), writeTextFile: async (p, text, was) => { if (read(p) !== was) throw new Error("changed"); writeFileSync(p, text); },
    exec: async (cmd, args) => { if (cmd === "gh") return gh(args); const r = Bun.spawnSync([cmd, ...args], { env }); return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }; } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const ready = async (pull = "https://github.example/acme/api/pull/4") => {
  const { id } = await createTicket({ kind: "review", title: "x", repo, from: "main", asked: "x", h: "pi", rev: "omp", pull }); await addEvent(id, { type: "aimed", head, base });
  await addEvent(id, { type: "found", head, problems: [{ what: "Wrong", at: "a.js:5", tag: "Major" }] }); return addEvent(id, { type: "judged", head, answers: [{ n: 1, agree: true }] });
};
const finds = [{ what: "Wrong; `rm`", at: "a.js:5" }, { what: "Missing", at: "b.js:2" }, { what: "No test" }];

test("one review, on that pull request and commit: on the line where it can be, the rest in words", async () => {
  await sendReview(await ready(), "changes", finds); expect(posts).toHaveLength(1);
  expect(posts[0]).toEqual(["api", "--hostname", "github.example", "-X", "POST", "repos/acme/api/pulls/4/reviews", "-f", `commit_id=${head}`, "-f", "event=REQUEST_CHANGES", "-f", "body=- `b.js:2`: Missing\n- No test",
    "-f", "comments[][path]=a.js", "-F", "comments[][line]=5", "-f", "comments[][side]=RIGHT", "-f", "comments[][body]=Wrong; `rm`"]);
  const t = await readTicket("T1"); expect([t.stage, t.sent.length, t.odd]).toEqual(["fixes", 3, []]);
});
test("new commits, or another repository's pull request: nothing is posted", async () => {
  const t = await ready(); newest = "f".repeat(40); await expect(sendReview(t, "approved", [])).rejects.toThrow("new commits"); expect(posts).toEqual([]); expect((await readTicket("T1")).posting).toBe(null);
  await expect(sendReview(await ready("https://github.example/evil/api/pull/4"), "approved", [])).rejects.toThrow("evil/api"); expect(posts).toEqual([]);
});
test("two presses post once; turned down, you can try again; with no answer, you're told to look", async () => {
  const t = await ready(), both = await Promise.allSettled([sendReview(t, "comment", finds), sendReview(t, "comment", finds)]); expect(posts).toHaveLength(1); expect(both.filter((r) => r.status === "rejected")).toHaveLength(1);
  fail = { code: 1, stdout: JSON.stringify({ message: "Unprocessable Entity", errors: ["Can not approve your own pull request"] }), stderr: "gh: Unprocessable Entity (HTTP 422)" }; const own = await ready(); await expect(sendReview(own, "approved", [])).rejects.toThrow("your own pull request"); expect((await readTicket(own.id)).posting).toBe(null);
  fail = { code: 1, stdout: "", stderr: "connection reset" }; await expect(sendReview(own, "approved", [])).rejects.toThrow("look at the pull request"); fail = null; await expect(sendReview(own, "approved", [])).rejects.toThrow("being posted already");
});
test("which lines a change shows, and an approval with nothing to say", () => {
  expect(shownLines("--- a/x y.js\t\n+++ b/x y.js\t\n@@ -1,2 +1,3 @@\n+++ b/evil\n 1\n 2\n@@ -9 +10 @@ f\n--- old\n+new\n\\ No newline at end of file\n--- a/gone\n+++ /dev/null\n@@ -1 +0,0 @@")).toEqual({ "x y.js": [[1, 3], [10, 10]] });
  expect(asReview([], {})).toEqual({ body: "", comments: [] }); expect(asReview([{ what: "w", at: "__proto__:1" }], {}).comments).toEqual([]);
});
test("a line that starts with a slash isn't a command where it's posted", () => {
  const evil = [{ what: "Never reached.\n\n/merge\n  /assign @x", at: "a.js:5" }, { what: "/close" }], { body, comments } = asReview(evil, { "a.js": [[1, 9]] });
  expect(comments[0].body).toBe("Never reached.\n\n\\/merge\n  \\/assign @x"); expect(body).toBe("- \\/close");
});
test("a comment goes on a line only where the pull request shows it, whatever your Git shows you", async () => {
  const many = (x) => Array.from({ length: 60 }, (_, i) => (i === 29 ? x : `${i}`)).join("\n"); base = commit(many("a")); head = newest = commit(many("b"));
  await sendReview(await ready(), "comment", [{ what: "Far", at: "a.js:5" }, { what: "Near", at: "a.js:30" }]); expect(posts[0].filter((a) => String(a).startsWith("comments[][line]"))).toEqual(["comments[][line]=30"]); expect(posts[0]).toContain("body=- `a.js:5`: Far");
});
