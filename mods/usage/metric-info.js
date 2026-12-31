// What Usage's ⓘ cards say (shared/info-dot.js draws them): each figure's meaning, its sum, the sum with this period's
// figures, and its source. `r` is summarize()'s answer, `o` outputOf()'s. Change a sum in lib.js and its card changes here.
import { short, pct, usd } from "./format.js";
import { FEW } from "./lib.js";

// Every recorded cost is tokens × API price, whoever pays and however: so each card that shows money says what that is
// for both.
const PAID = "At API prices: close to your bill on an API key (agreed discounts aren't in it). On a subscription you don't pay this; it's what the same tokens would have cost.";

export const INFO = {
  sessions: (r) => ({
    title: "Sessions",
    means: "Conversations with an agent that started in this period. A sub-agent's work belongs to its session, so it isn't counted again.",
    formula: "Session logs started in the period",
    now: `${r.tiles.sessions} in ${r.tiles.days} day${r.tiles.days === 1 ? "" : "s"}`,
    notes: ["From the logs omp, Claude Code, Codex, OpenCode and pi keep on this Mac."],
  }),
  cost: (r) => ({
    title: "Cost",
    means: "What the tokens used in this period come to, sub-agents included, as each tool recorded it. A session that began earlier counts for what it used in the period.",
    formula: ["Tokens of each kind × the model's API price", "Per day = cost ÷ days in the period"],
    now: r.tiles.costKnown ? `${usd(r.tiles.cost)} ÷ ${r.tiles.days} = ${usd(r.tiles.cost / r.tiles.days)} a day` : null,
    notes: [PAID, "Claude Code writes its exact total when a session ends, so one still running isn't in yet. Its split into days is worked out from each reply's tokens. Codex records no cost, and OpenCode often none, so those add nothing."],
  }),
  commits: (r) => ({
    title: "Agent commits",
    means: "The commits your agents and their sub-agents made in this period. A git commit that failed, or only amended one, doesn't count.",
    formula: "Per commit = cost ÷ commits, up to each session's last recorded cost",
    now: r.tiles.perCommit == null ? null : `${usd(r.tiles.cost)} ÷ ${Math.round(r.tiles.cost / r.tiles.perCommit)} = ${usd(r.tiles.perCommit)}`,
    notes: ["Output counts the commits in your Git history instead, yours included, so the two differ."],
  }),
  smooth: (r) => ({
    title: "Ran smoothly",
    means: "Sessions that went smoothly: nothing stopped them, and few of their tool calls failed. It says nothing about the quality of the work.",
    formula: ["Smooth = not interrupted, no API error, no compaction, under 10% of tool calls failed", "Share = smooth ÷ sessions"],
    now: r.tiles.smooth == null ? null : `${Math.round(r.tiles.smooth * r.tiles.sessions)} ÷ ${r.tiles.sessions} = ${pct(r.tiles.smooth)}`,
    notes: ["For the work itself, see \"Still there after 7 days of changes\"."],
  }),
  lasted: (r) => ({
    title: "Still there after 7 days of changes",
    means: "Whether what your agents committed is still there once its project has really moved on. Anyone's later work counts, yours and the same agent's too. Days when nobody changed the project don't.",
    formula: ["A piece of work = a session's commits to one repo, with no gap over a day", "Tested = on main, and main's code then changed on 7 more days", "Held up = at least half its lines are still there on the 7th", "Share = held up ÷ tested"],
    now: r.lasted?.rate ? `${r.lasted.held} ÷ ${r.lasted.tested} = ${pct(r.lasted.rate.p)}` : null,
    notes: ["Held up isn't the same as correct: good code gets replaced, and a bug fixed by adding lines doesn't show. Code moved to another file counts as replaced. What happens after the 7th day isn't looked at.",
      "A squash merge counts when it holds exactly what the session's branch changed, with nobody else's commits. If not, the work shows as not found on main. A squash another session made counts as that session's.",
      "From your local Git history. Blank lines, comments, data and generated files don't count."],
  }),
  ci: (r) => ({
    title: "Passed CI first time",
    means: "Whether the first answer CI gave on a pull request your agents opened was a pass. For pull requests opened with gh pr create on github.com, asked with your own gh sign-in.",
    formula: ["A pull request counts once, for the session that opened it (its sub-agents too)", "Its first answer = the first commit, of those GitHub still has, whose checks finished", "Passed = no counted check failed there, and one passed", "Share = passed first time ÷ answered"],
    now: r.ci?.rate ? `${r.ci.passed} ÷ ${r.ci.tested} = ${pct(r.ci.rate.p)}` : null,
    notes: ["A pass means the project's own checks passed, whatever they check. A failure isn't always the agent's: main may be broken already, a check unsteady, or a gate waiting for a label or a review; the names show which.",
      "Any failing check counts; only the required ones where a repo marks some. Drafts count. A check the team merged past (nothing required, failing when merged, never passed) is advice and left out.",
      "It can't see a failure over an hour before the pull request was opened, or one fixed and then rebased away; a pre-push hook makes it high. GitHub keeps checks for about 9 months. Never reads code."],
  }),
  tokens: (r) => ({
    title: "Where the tokens go",
    means: "Every token read and written. An agent reads its whole conversation again at each step, so most of them are cache reads.",
    formula: ["Total = fresh input + cache write + cache read + output", "From cache = cache read ÷ everything read"],
    now: r.tiles.cacheShare == null ? null : `${short(r.mix.tcr)} ÷ ${short(r.mix.tin + r.mix.tcw + r.mix.tcr)} = ${pct(r.tiles.cacheShare)}`,
    notes: ["Fresh input is paid in full, a cache read a small part of that, a cache write 1.25 times it, or 2 times if kept an hour."],
  }),
  models: () => ({
    title: "Model comparison",
    means: "How each tool and model ran on your own work, from pairs with 3 or more runs, the most used first. It doesn't say whose work was better.",
    formula: ["Ran smoothly = smooth ÷ all runs", "Still there later = work that held up ÷ work tested", "Per smooth run = all spend ÷ smooth runs", "Tool loops = median tool calls in a run"],
    notes: ["The dot is the rate; the line through it is the range the true rate likely lies in (95%): few runs, a long line. Overlapping lines may be chance.",
      "Failed runs and sub-agents count in the spend, at API prices. Only runs with a recorded cost are in it: for a pair with none, as Codex's, tokens stand in.",
      "Smooth: not interrupted, no API error, no compaction, under 10% of tool calls failed. A run's model is the one with most tokens."],
  }),
  anatomy: () => ({
    title: "Cost anatomy",
    means: "Why one tool or model costs more than another. Sub-agents count in every column.",
    formula: ["$ / 1M tok = spend ÷ all tokens", "$ / 1K out = spend ÷ tokens written", "Read : write = tokens read ÷ tokens written", "$ / commit = spend ÷ commits, up to each session's last recorded cost"],
    notes: [PAID, "Only sessions with a recorded cost count: Codex has none, so its $ columns stay empty, and OpenCode often has none."],
  }),
  skills: () => ({
    title: "With the skill and without",
    means: "Sessions that used a skill against the same tools' sessions that didn't. A link between the two, not proof the skill did it.",
    formula: ["Commits and cost = median per session", "Cost per commit = spend ÷ commits, up to each session's last recorded cost", "Smooth runs = smooth ÷ sessions"],
    notes: [`Fewer than ${FEW} sessions are dimmed: too few to tell. A session that used several skills counts for each.`,
      "Sub-agents' commits and cost are in their session's. Costs are at API prices; Codex records none, OpenCode often none."],
  }),
  delivery: (r, o) => ({
    title: "What it cost to deliver",
    means: "What your agents' tokens came to, for each piece of work in your Git history over the same days.",
    formula: "Cost ÷ your commits, merged PRs or changed lines",
    now: r.tiles.costKnown && o.commits ? `${usd(r.tiles.cost)} ÷ ${o.commits} commits = ${usd(r.tiles.cost / o.commits)}` : null,
    notes: [PAID, "Commits you made without an agent count too, so a low figure can mean you did more of the work."],
  }),
  parallel: (r) => ({
    title: "Agents at once",
    means: "The most sessions open at the same moment, for each day.",
    formula: ["Peak = the busiest day", "Typical = the median of the days with work"],
    now: `peak ${r.rhythm.peakParallel}, typical ${r.rhythm.typicalParallel}`,
    notes: ["A session counts from its first line to its last, for 8 hours at most, as a resumed one can span days. Sub-agents aren't counted."],
  }),
};
