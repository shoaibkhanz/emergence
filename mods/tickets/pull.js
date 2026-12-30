// Takes an approved ticket on to its repository's server, when it has one: its branch is sent there, and a pull request
// opened, as you, only from something you pressed. You merge it there, and the ticket sees that by itself.
import { nameOfPull } from "./board.js";
import { failures } from "./lib.js";
import { findForge } from "./find-forge.js";
import { git, holds } from "./git.js";
import { SAFE } from "./git-read.js";
import { linkIn, pullIn } from "./link.js";
import { forgeOf } from "./aim.js";
import { approvedNow, standing, toMerge } from "./merge.js";
import { quiet } from "./send.js";
import { addEvent } from "./store.js";
import { remoteWeb } from "./web-url.js";
import { exec, setShared, shared } from "herdr";

const LONG = 600_000; // ms: Herdr's most. The repository's own pre-push hook runs, tests and all.
export const ASK_EVERY = 60_000; // ms between asking a server about a pull request
const ASK_AGAIN = 10_000; // ms, when it didn't know yet whether it conflicts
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
  if (there) return { ...open, why: `${name} was ${there.state !== "MERGED" ? "closed without being merged" : there.into === f.server.base ? "merged without the newest work" : `merged into ${there.into}, not ${f.server.base}`}`, label: "Open another…" };
  return { ...open, why: `It passed its checks. It goes in through a pull request, because this repository has a remote (${remote})` };
}

/** Learns where the branch it goes into is on the server now. */
export const fetchBase = (t, { remote, base }) => git(t.repo, ["fetch", "--quiet", "--no-tags", remote, `refs/heads/${base}`], SAFE, { timeout: LONG });

// A remote's address as "host/owner/name", or null when it isn't one on the web. An ssh name of yours stands for a real host.
async function placeOf(url) {
  const [, before, host] = /^(ssh:\/\/(?:[^@/]*@)?|(?:[^@/:]+@)?)(?!-)([\w.-]+)(?=:)/.exec(url) ?? [];
  const r = host && await exec("ssh", ["-G", host]).catch(() => null), real = r?.code === 0 ? /^hostname (\S+)$/m.exec(r.stdout)?.[1] : null;
  return remoteWeb(real ? `${before}${real}${url.slice(before.length + host.length)}` : url)?.url.slice(8).toLowerCase() ?? null;
}

// Where its branch and its pull request go: both to the one repository, or nothing is sent.
async function target(t, { remote, base }) {
  const { branch, path } = t.place, id = { repo: t.repo, machine: null };
  if (branch === base) throw new Error(`Its branch has the name of the one it goes into on ${remote}, ${base}. Rename it first.`);
  const { api, info } = await findForge(id, (x, args) => git(x.repo, args));
  if (!api.prUrl(info, 1)) throw new Error(`${info.url} isn't an address Emergence can open a pull request at.`);
  const url = (await git(path, ["remote", "get-url", "--push", remote])).trim(), there = await placeOf(url), here = info.url.replace(/^https:\/\//, "").toLowerCase();
  if (there !== here) throw new Error(`Nothing was sent. ${t.start} follows ${there ?? url.replace(/\/\/[^/@]*@/, "//")}, but its pull requests would go to ${here}. Emergence can't open one from a fork yet. If that's only an old address, change it with git remote set-url ${remote}.`);
  return { api, info, id, url };
}

// Sends the checked commit to the ticket's own branch there. A branch that isn't the ticket's is never moved, and none by force.
async function push(t, remote, url) {
  const { branch, path } = t.place, ref = `refs/heads/${branch}`, tip = (await git(path, ["ls-remote", url, ref], SAFE, { timeout: LONG })).split("\t")[0];
  const theirs = new Error(`${branch} has commits on ${remote} that aren't this ticket's, so nothing was sent.`);
  if (tip && !t.events.some((e) => e.head === tip)) throw theirs;
  try { await git(path, ["push", "--quiet", "--no-follow-tags", "--no-recurse-submodules", remote, `${t.head}:${ref}`], SAFE, { timeout: LONG }); } catch (e) { throw /! \[rejected\]/.test(e.message) ? theirs : e; }
}

/** Sends its branch and opens the pull request, or finds the one that's open: pressing twice makes one. words: what it says;
 *  null: you had no last look, so the work only goes to the one that's open. */
export async function openPull(t, f, words) {
  await approvedNow(t);
  const { remote, base } = f.server, { api, info, id, url } = await target(t, f.server), old = t.pull && (await askPull(t, f)).state;
  if (words === null && old !== "OPEN") throw new Error(`${nameOfPull(t)} was ${old === "MERGED" ? "merged" : "closed"} meanwhile, so nothing was sent.`);
  await push(t, remote, url);
  if (old === "OPEN") return addEvent(t.id, { type: "proposed", url: t.pull, head: t.head });
  let n;
  try { n = await api.openPR(id, info, { branch: t.place.branch, base, title: t.title, body: quiet(words) }); } catch (e) { throw new Error(`The branch was sent, but no pull request came back: ${e.message}. Pressing again won't make a second one.`); }
  return addEvent(t.id, { type: "proposed", url: api.prUrl(info, n), head: t.head });
}

/** How its pull request is now: { state: "OPEN" | "MERGED" | "CLOSED", into (the branch it goes into), all (merged: with all of the ticket's work), newest (its head is the ticket's), checks, conflicts }. */
export async function askPull(t, f) {
  const { api, id, info, n, ref } = await forgeOf(t), [pr, health] = await Promise.all([api.viewPR(id, info, n), api.prHealth(id, info, n)]), head = pr.headRefOid, merged = pr.state === "MERGED";
  // Its server may have added a commit to it (the latest main), which isn't here yet.
  if (merged && head !== t.head) await git(t.repo, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", f.server.remote, ref], SAFE, { timeout: LONG });
  return { state: pr.state, into: pr.baseRefName, all: merged && (head === t.head || await holds(t.repo, t.head, head)), newest: head === t.head, checks: health.oid === t.head ? health.checks : null, conflicts: health.conflicts };
}
/** It went in there, all of it, into the branch it was for. */
export const wentIn = (there, f) => there?.state === "MERGED" && there.all && there.into === f.server.base;

const keyOf = (t) => `${t.pull} ${t.pushed} ${t.head}`, KEPT = "tickets.pulls"; // shared: ticket -> { key, at, said, known (the last answer that wasn't an error) }
const lastOf = (t) => { const last = shared(KEPT)?.[t.id]; return last?.key === keyOf(t) ? last : null; };
/** How its pull request was when last asked, or null: what the board and the panel's button go by. */
export const pullSaid = (t) => (t.pull ? lastOf(t)?.known ?? null : null);
/** Asked again at the next look, however short ago it was. */
export const forgetPull = (t) => setShared(KEPT, { ...shared(KEPT), [t.id]: null });
// Asked for once a minute, for the board and the worker together, or at once when something new was sent. One that can't be asked says why.
async function askNow(t, f) {
  const last = lastOf(t);
  if (last && Math.abs(Date.now() - last.at) < ASK_EVERY) return last.said;
  const r = await askPull(t, f).catch((e) => ({ error: e.message })), unsure = r.state === "OPEN" && r.conflicts === null; // until it knows, the last answer holds
  const said = r.error ? r : { ...r, conflicts: Boolean(f.clash || (unsure ? last?.known?.conflicts : r.conflicts)) };
  setShared(KEPT, { ...shared(KEPT), [t.id]: { key: keyOf(t), at: Date.now() - (unsure ? ASK_EVERY - ASK_AGAIN : 0), said, known: said.error ? last?.known ?? null : said } });
  return said;
}
/** Where an approved ticket stands: merge.js's standing(), with how its pull request is. One that's in already, there or
 *  merged by hand, is written down as merged. */
export async function whereNow(t) {
  const f = await standing(t);
  if (f.there && t.stage === "merge") { await addEvent(t.id, { type: "merged", commit: f.tip }); return { ...f, pull: null }; }
  const there = t.pull && f.server ? await askNow(t, f) : null;
  // Sent, but not written down: the board was closed meanwhile, or somebody pushed it by hand.
  if (there?.state === "OPEN" && there.newest && t.pushed !== t.head && t.stage === "merge") await addEvent(t.id, { type: "proposed", url: t.pull, head: t.head });
  if (wentIn(there, f) && t.stage === "merge") await addEvent(t.id, { type: "merged", commit: t.head, there: true });
  return { ...f, pull: there };
}
