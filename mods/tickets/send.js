// Posts your verdict on a pull request, as you, in one go: only from something you pressed, and only about the commit you read.
import { forgeOf } from "./aim.js";
import { git } from "./git.js";
import { addEvent } from "./store.js";

const PLACE = /^(.+?):(\d+)(?:-(\d+))?$/;

/** The lines of the new files a diff shows, which are those a comment can be on: { path: [[first, last]] }. */
export function shownLines(diff) {
  const out = {};
  let path = null, old = 0, fresh = 0; // lines left of the block we're in: what they say is never taken for a header
  for (const line of diff.split("\n")) {
    if (old > 0 || fresh > 0) {
      if (line[0] !== "+" && line[0] !== "\\") old--;
      if (line[0] !== "-" && line[0] !== "\\") fresh--;
      continue;
    }
    if (line.startsWith("+++ ")) path = line.startsWith("+++ b/") ? line.slice(6).replace(/\t$/, "") : null;
    const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m) continue;
    [old, fresh] = [Number(m[1] ?? 1), Number(m[3] ?? 1)];
    if (path && fresh) out[path] = [...(out[path] ?? []), [Number(m[2]), Number(m[2]) + fresh - 1]];
  }
  return out;
}

// A line that starts with a slash is a command to GitLab, and to bots on GitHub, run as you. Escaped, it reads the same.
export const quiet = (s) => s.replace(/^(\s*)\//gm, "$1\\/");

/** What's posted: { body, comments: [{ path, line, body }] }. What isn't on a line of the change goes in the body, with its place. */
export function asReview(finds, lines) {
  const placed = finds.map((f) => { const [, path, line] = PLACE.exec(f.at ?? "") ?? [], n = Number(line); return { ...f, path, n, on: Boolean(path && Object.hasOwn(lines, path) && lines[path].some(([a, b]) => n >= a && n <= b)) }; });
  return { body: placed.filter((f) => !f.on).map((f) => `- ${f.at ? `\`${f.at}\`: ` : ""}${quiet(f.what)}`).join("\n"), comments: placed.filter((f) => f.on).map((f) => ({ path: f.path, line: f.n, body: quiet(f.what) })) };
}

/** Sends it. how: "changes" | "approved" | "comment"; finds: what you chose, in your words. */
export async function sendReview(t, how, finds) {
  const { api, id, info, n } = await forgeOf(t), now = (await api.viewPR(id, info, n)).headRefOid;
  if (now !== t.head) throw new Error("There are new commits since this was read. Read it again first.");
  // As the pull request shows it, whatever your own Git settings are.
  const lines = t.ranges.length ? shownLines(await git(t.repo, ["-c", "core.quotePath=false", "diff", "-U3", "--inter-hunk-context=0", "--diff-algorithm=myers", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", ...t.ranges[0]])) : {};
  await addEvent(t.id, { type: "posting", how, head: t.head, finds }); // of two presses or windows, one goes on
  try { await api.submitReview(id, info, n, { head: t.head, how, ...asReview(finds, lines) }); } catch (e) {
    // Turned down, so nothing is there. With no answer at all it may be: then it stays as being posted, and you look.
    if (e.refused) await addEvent(t.id, { type: "unsent", why: e.message });
    throw e.refused ? e : new Error(`${e.message}. It may be there all the same: look at the pull request.`);
  }
  await addEvent(t.id, { type: "sent", how, head: t.head, finds });
}
