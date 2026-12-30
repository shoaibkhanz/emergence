// Checks and conflicts on the open PR: what GitHub's checks add up to, what the PR header shows of them, and asking the
// forge for them. Nothing of Herdr's or GPUI's: github.js uses it too. Source of truth: shared/; copies are made by
// scripts/sync-shared.sh and checked in CI. Don't edit a copy.

const HEALTH_MS = 30000; // the open PR's checks are asked for at most this often (askHealth)
// GitHub gives at most 100 to a page, and gh's manual doesn't say whether `pr view` reads the pages after the first.
const PAGE = 100;
const RUN_DONE = { SUCCESS: "passed", SKIPPED: "passed", NEUTRAL: "passed", FAILURE: "failed", CANCELLED: "failed", TIMED_OUT: "failed",
  ACTION_REQUIRED: "failed", STARTUP_FAILURE: "failed", STALE: "failed" };
const RUNNING = new Set(["QUEUED", "IN_PROGRESS", "WAITING", "PENDING", "REQUESTED"]);
const CONTEXT = { SUCCESS: "passed", ERROR: "failed", FAILURE: "failed", PENDING: "running", EXPECTED: "running" };

// One check run or commit status: "passed", "failed", "running", or null for a kind or state not known here.
function one(c) {
  if (c?.__typename === "StatusContext") return CONTEXT[c.state] ?? null;
  if (c?.__typename !== "CheckRun") return null;
  if (c.status === "COMPLETED") return RUN_DONE[c.conclusion] ?? null;
  return RUNNING.has(c.status) ? "running" : null;
}

// gh's statusCheckRollup → "failed" if any failed, else "running" if any is, else "passed"; null for none, for a list
// that may have been cut short, or if any one isn't known.
export function githubChecks(rollup) {
  if (!Array.isArray(rollup) || !rollup.length || rollup.length >= PAGE) return null;
  const states = rollup.map(one);
  if (states.includes(null)) return null;
  return ["failed", "running", "passed"].find((s) => states.includes(s));
}

const CHECKS = { passed: ["check", "done", "Checks passed"], failed: ["x", "blocked", "Checks failed"], running: ["spinner", "working", "Checks running"] };
// What the header shows of health h while its diff shows head `at`: [{ id, icon, tone (a theme colour's name), words }].
// base: the PR's base, as it's drawn. Nothing unless h is that head's.
export function healthItems(h, at, base) {
  if (!h?.oid || h.oid !== at) return [];
  const checks = CHECKS[h.checks];
  return [
    ...(checks ? [{ id: "pr-checks", icon: checks[0], tone: checks[1], words: checks[2] }] : []),
    ...(h.conflicts ? [{ id: "pr-conflicts", icon: "git-merge", tone: "blocked", words: `Conflicts with ${base}` }] : []),
  ];
}

// Asks for PR `entry`'s health (d its diff state) unless it was asked for in the last 30 s (force: Refresh), or the
// window (win) is still asking for one: a PR opened meanwhile is asked for by the next poll. A failed request shows
// nothing. abs: the clock may be set back.
export function askHealth(win, s, entry, d, cx, force) {
  if (typeof entry !== "number" || !d || win.healthBusy || (!force && Math.abs(Date.now() - d.healthAt) < HEALTH_MS)) return;
  win.healthBusy = true;
  d.healthAt = Date.now();
  cx.spawn(async (cx) => {
    try { d.health = await s.api.prHealth(s.id, s.info, entry); } catch { d.health = null; }
    win.healthBusy = false;
    cx.notify();
  });
}
