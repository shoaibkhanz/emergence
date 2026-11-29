// The hover text for a space or worktree: at most three short lines about its Git state, and the reads behind them.
// No Herdr import. Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
import { parseStatus, defaultBase, conflictsWith } from "./git-read.js";

const MAX_TEXT = 72;
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// Whole characters: a flag, a letter with marks, a skin tone, a keycap or a joined emoji (family) is one. No Intl: Herdr's runtime may lack it.
const chars = (s) => s.match(/\p{RI}\p{RI}|.[\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u{200D}.[\p{M}\p{Emoji_Modifier}]*)*/gsu) ?? [];
const clip = (s) => {
  const t = s.replace(/\s+/g, " ").trim(), all = chars(t);
  return all.length <= MAX_TEXT ? t : all.slice(0, MAX_TEXT - 1).join("") + "…";
};

function age(ms) {
  const m = Math.floor(ms / 60e3);
  if (m < 1) return "just now"; // a commit dated in the future too
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}

function branchLine(f) {
  const parts = [f.branch ?? "detached"];
  if (f.push > 0) parts.push(`${f.push} to push`);
  if (f.isBase) {
    if (f.pull > 0) parts.push(`${f.pull} to pull`);
    else if (f.pull === 0 && f.push === 0) parts.push("up to date"); // never claimed without an upstream
  } else if (f.base && f.behind > 0) parts.push(`${f.behind} behind ${f.base}`);
  return parts.join(", ");
}

function changesLine(f) {
  const { conflicts, changed, fresh } = f.status;
  const parts = [conflicts && plural(conflicts, "conflict"), changed && `${changed} changed`, fresh && `${fresh} new`].filter(Boolean);
  if (f.conflict && f.base) parts.push(`would conflict with ${f.base}${f.conflict.files ? `: ${plural(f.conflict.files, "file")}` : ""}`);
  if (!parts.length) return "No uncommitted changes";
  const text = parts.join(", ");
  return text[0].toUpperCase() + text.slice(1);
}

export function hoverLines(facts, now) {
  const lines = [branchLine(facts)];
  if (facts.status) lines.push(changesLine(facts)); // a status that was too slow leaves the line out, never a "Loading"
  if (facts.agent) lines.push(`${facts.agent.name} is working: ${clip(facts.agent.task)}`);
  else if (facts.last) lines.push(`Last commit ${age(now - facts.last.at)}: ${clip(facts.last.subject)}`);
  return lines;
}

// Answers in time, or null: a lost race, a failed read and a rejected one all leave only this fact out.
const orNull = (p, late) => Promise.race([p.then((r) => (r.code === 0 ? r : null), () => null), late]);

async function branchOf(git) {
  const r = await git(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (r.code === 1) return null; // detached
  if (r.code !== 0) throw new Error(`git symbolic-ref exited ${r.code}`);
  return r.stdout.trim();
}

const safely = async (read, fallback = null) => { try { return await read(); } catch { return fallback; } };
const count = async (git, args) => safely(async () => {
  const r = await git(args);
  return r.code === 0 ? Number.parseInt(r.stdout, 10) : null;
});

async function headOf(git) {
  const r = await safely(() => git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]));
  return r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

async function pushPull(git) {
  const r = await safely(() => git(["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]));
  const m = r?.code === 0 ? /^(\d+)\s+(\d+)/.exec(r.stdout) : null;
  return { push: m ? Number(m[1]) : null, pull: m ? Number(m[2]) : null };
}

async function lastCommit(git) {
  const r = await safely(() => git(["log", "-1", "--format=%ct %s"]));
  const m = r?.code === 0 ? /^(\d+) ?([\s\S]*)/.exec(r.stdout.trim()) : null;
  return m ? { at: Number(m[1]) * 1000, subject: m[2] } : null;
}

// Facts for hoverLines. Line 1's reads never wait for status; `sleep(ms)` (Herdr has no setTimeout) ends the wait for status
// and the conflict check after `timeout`, but the check carries on so the next hover finds it ready. Rejects only when the
// branch can't be read, so the caller keeps its old text. `git` gets bare arguments: the caller adds READ.
export async function readHover(git, { cache, timeout = 400, sleep }) {
  const late = sleep(timeout).then(() => null, () => null);
  const status = orNull(git(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]), late);
  const [branch, head, upstream, last, base] = await Promise.all([branchOf(git), headOf(git), pushPull(git), lastCommit(git), defaultBase(git)]);
  const isBase = !!base && branch === base.name;
  const behind = base && head && !isBase ? await count(git, ["rev-list", "--count", `${head}..${base.oid}`]) ?? 0 : 0;
  const check = base && head && !isBase && behind > 0 ? Promise.race([conflictsWith(git, base.oid, head, cache), late]) : null;
  const [parsed, conflict] = await Promise.all([status, check]);
  return { branch, base: base?.name ?? null, isBase, ...upstream, behind, status: parsed && parseStatus(parsed.stdout), conflict, agent: null, last };
}
