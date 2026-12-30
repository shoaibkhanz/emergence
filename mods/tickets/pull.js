// Takes an approved ticket on to its repository's server, when it has one: its branch is sent there, and a pull request
// opened, as you, only from something you pressed. You merge it there, and the ticket sees that by itself.
import { nameOfPull } from "./board.js";
import { failures } from "./lib.js";
import { findForge } from "./find-forge.js";
import { git } from "./git.js";
import { SAFE } from "./git-read.js";
import { linkIn, pullIn } from "./link.js";
import { forgeOf } from "./aim.js";
import { approvedNow, toMerge } from "./merge.js";
import { quiet } from "./send.js";
import { addEvent } from "./store.js";
import { remoteWeb } from "./web-url.js";

const LONG = 600_000; // ms: Herdr's most. The repository's own pre-push hook runs, tests and all.
const CI = { passed: "Its checks passed there", failed: "Its checks failed there", running: "Its checks are still running there" };

/** What it says until you change it: what was wanted, the ticket it came from, and what Emergence tried. No commands and no
 *  output, as those can have this Mac's folders in them. */
export function pullWords(t) {
  const link = linkIn(t.asked), list = (name, lines) => (lines.length ? [`${name}\n${lines.map((l) => `- ${l}`).join("\n")}`] : []);
  return [t.spec?.what, link && `Ticket: [${link.name}](${link.url})`, ...list("Checked before this was opened:", t.want.map((c) => `${c.what}: ${c.got === "passed" && c.on === t.head ? "passed" : "not checked"}`)), ...list("Left out:", t.spec?.out ?? [])].filter(Boolean).join("\n\n");
}

/** As merge.js's toMerge, for a repository with a server. act: "open" (a last look comes first) | "send" | "fix". there: what askPull found, or null. */
export function toPull(t, f, there) {
  const main = t.start, name = t.pull && nameOfPull(t), sent = t.pushed === t.head, fix = { act: "fix", label: "Send back to fix it" };
  if (t.stage === "verify" || failures(t) || !f) return toMerge(t, f);
  if (t.pull && !there) return { why: `${name} is open. Asking how it is…` };
  if (there?.error) return { why: `Couldn't ask about ${name}: ${there.error}` };
  if (there?.state === "OPEN" && sent) return there.conflicts || f.clash ? { why: `${name} conflicts with ${main}`, ...fix } : { why: [`${name} is open`, CI[there.checks]].filter(Boolean).join(". ") };
  if (f.clash) return toMerge(t, f);
  if (there?.state === "OPEN") return { ready: true, why: `${name} doesn't have the newest work yet`, act: "send", label: "Send the new commits" };
  const { remote } = f.server, open = { ready: true, act: "open", label: "Open a pull request…" };
  if (f.server.tip === null) return { why: `${main} isn't on ${remote} yet, so there's nothing to open a pull request into. Push it first` };
  if (there) return { ...open, why: `${name} was ${there.state === "MERGED" ? "merged before the newest work was sent" : "closed without being merged"}`, label: "Open another…" };
  return { ...open, why: `It passed its checks. It goes in through a pull request, because this repository has a remote (${remote})` };
}

/** Learns where the branch it goes into is on the server now. */
export const fetchBase = (t, { remote, base }) => git(t.repo, ["fetch", "--quiet", "--no-tags", remote, `refs/heads/${base}`], SAFE, { timeout: LONG });

/** Sends its branch, never by force, and opens the pull request, or finds the one that's open: pressing twice makes one. */
export async function openPull(t, f, words) {
  await approvedNow(t);
  const { remote, base } = f.server, { branch, path } = t.place, id = { repo: t.repo, machine: null };
  const { api, info } = await findForge(id, (x, args) => git(x.repo, args)), web = remoteWeb(await git(t.repo, ["remote", "get-url", "--push", remote]));
  if (web && web.nwo.toLowerCase() !== info.nwo.toLowerCase()) throw new Error(`${t.start} follows ${web.nwo}, but pull requests go to ${info.nwo}. Emergence can't open one from a fork yet.`);
  if (!api.prUrl(info, 1)) throw new Error(`${info.url} isn't an address Emergence can open a pull request at.`);
  try { await git(path, ["push", "--quiet", "--no-follow-tags", "--no-recurse-submodules", remote, `${t.head}:refs/heads/${branch}`], SAFE, { timeout: LONG }); } catch (e) {
    throw /\[rejected\]/.test(e.message) ? new Error(`${branch} has commits on ${remote} that aren't in this ticket, so nothing was sent.`) : e;
  }
  let n;
  try { n = await api.openPR(id, info, { branch, base, title: t.title, body: quiet(words) }); } catch (e) { throw new Error(`The branch was sent, but no pull request came back: ${e.message}. Pressing again won't make a second one.`); }
  return addEvent(t.id, { type: "proposed", url: api.prUrl(info, n), head: t.head });
}

/** How its pull request is now: { state: "OPEN" | "MERGED" | "CLOSED", checks, conflicts }. */
export async function askPull(t) {
  const { api, id, info, n } = await forgeOf(t), [pr, health] = await Promise.all([api.viewPR(id, info, n), api.prHealth(id, info, n)]);
  return { state: pr.state, checks: health.oid === t.head ? health.checks : null, conflicts: health.conflicts };
}
