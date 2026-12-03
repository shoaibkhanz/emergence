// The open PR's header at each width, through the real init() and render() (tabs-setup.js says how), with checks,
// conflicts, the Viewed tally, comments, commits, a long title and a long login. Nothing lays it out here, so each
// width is guessed from what's drawn: 0.6 em a character at its text size, plus padding, gaps and icons.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { all, calls, inside, val, words } from "../sidebar-setup.js";
import * as ch from "./changes-setup.js";
import * as live from "./tabs-setup.js";

beforeEach(ch.begin);
afterEach(ch.end);

const TITLE = "Round tax once, on the basket, not on each line, so the totals match the receipt";
const PR = { ...live.pr(7, TITLE), author: { login: "samantha-reyes-okonkwo" } };
const commit = (n) => ({ oid: String(n).repeat(7), messageHeadline: `Step ${n}`, authors: [], committedDate: "2026-12-01T10:00:00Z" });
const GH = { "pr list": [PR], "pr view 7": PR, "pr view 7 --json commits": { commits: [1, 2, 3].map(commit) },
  "pr view 7 --json headRefOid": { headRefOid: "head", mergeable: "CONFLICTING", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] } };
const HEALTH = ["Checks failed", "Conflicts with main"];
const LINE = ["Compare branches", "Show in Git log", "2 files", "0 of 2 files viewed", "0 comments", "3 commits"];

function wide(el, size = 13) {
  if (typeof el === "string") return Math.ceil(el.length * size * 0.6);
  const own = val(el, "w") ?? val(el, "size");
  if (own != null) return own;
  const at = val(el, "text_size") ?? size, parts = inside(el).map((c) => wide(c, at));
  const pad = 2 * (val(el, "px") ?? 0) + (val(el, "pl") ?? 0) + (val(el, "pr") ?? 0);
  if (el.calls[0][0] !== "h_flex") return pad + Math.max(0, ...parts);
  return pad + parts.reduce((a, b) => a + b, 0) + (val(el, "gap_x") ?? val(el, "gap") ?? 0) * Math.max(0, parts.length - 1);
}
const name = (el) => val(el, "id") ?? words(el).join(" ");
const shrinks = (el) => !calls(el, "flex_none").length;

// The header, given room px: its column's room beside the list toggle (and anything else beside it), its top line, and
// its second line with the group that wraps and the room that group has.
function header(room) {
  const drawn = live.draw(), head = all(drawn).find((e) => inside(e).some((c) => val(c, "id") === "rail-toggle"));
  const column = inside(head).find((c) => c.calls[0][0] === "v_flex"), beside = inside(head).filter((c) => c !== column);
  const col = room - val(head, "pl") - val(head, "pr") - beside.reduce((n, c) => n + wide(c) + val(head, "gap"), 0);
  const [top, second] = inside(column), parts = inside(second), group = parts.find((c) => calls(c, "flex_wrap").length);
  const sub = parts.find((c) => words(c).join("") === "feat/7 → main"), fixed = parts.filter((c) => c !== group && c !== sub);
  const groupRoom = col - fixed.reduce((n, c) => n + wide(c), 0) - val(second, "gap") * (parts.length - 1);
  return { drawn, head, col, top, fixed, group, groupRoom };
}

// Panel widths with the list open (the header's room is 281 px less), and the smallest window, 640 px.
const CASES = [["a panel", 1400, true, true], ["a panel", 1100, true, true], ["a panel", 924, true, true], ["a panel", 921, true, true],
  ["a window", 640, false, false]];

describe("the PR header", () => {
  test.each(CASES)("at %s of %i, the top line keeps its words: %p, the second line: %p, and no text has less room than its words", async (kind, width, healthWords, lineWords) => {
    await live.go(kind === "a panel" ? { gh: GH, width } : { gh: GH, window: true, saved: { "pr-review.wsize": [width, 800] } });
    await live.press("rail-1");
    const { drawn, head, col, top, fixed, group, groupRoom } = header(width - 281);
    const said = words(head), tips = all(drawn).flatMap((e) => calls(e, "tooltip").map(([, tip]) => tip));
    expect([HEALTH.map((w) => said.includes(w)), HEALTH.map((w) => tips.includes(w))]).toEqual([HEALTH.map(() => healthWords), HEALTH.map(() => !healthWords)]);
    expect(LINE.map((w) => said.includes(w))).toEqual(LINE.map(() => lineWords));
    // The top line: only the title shrinks, and it keeps 100 px.
    const rest = inside(top).filter((c) => words(c).join("") !== TITLE);
    expect(rest.map(name)).toEqual(["#7", "Open", "pr-checks", "pr-conflicts"]);
    expect(rest.filter(shrinks).map(name)).toEqual([]);
    expect(rest.reduce((n, c) => n + wide(c) + val(top, "gap"), 0)).toBeLessThanOrEqual(col - 100);
    // The second line: the author, then the buttons and the counts, each whole within the room beside the author.
    expect([fixed.filter(shrinks).map(name), inside(group).map(name)]).toEqual([[], ["pr-compare", "pr-log", "+120 −0", "files-toggle", "files-viewed", "talk-toggle", "commits-toggle"]]);
    expect(inside(group).filter(shrinks).map(name)).toEqual([]);
    expect(inside(group).filter((c) => wide(c) > groupRoom).map(name)).toEqual([]);
  });

  test("a narrow panel's PR page has every word", async () => {
    await live.go({ gh: GH, width: 700 });
    await live.press("rail-1");
    expect([...HEALTH, "2 files changed", ...LINE.slice(3)].filter((w) => !live.says().includes(w))).toEqual([]);
  });
});
