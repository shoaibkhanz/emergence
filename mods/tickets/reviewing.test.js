import { expect, test } from "bun:test";
import { after, isOver, refuses, replay, toRead } from "./lib.js";

const born = { type: "created", id: "T1", kind: "review", title: "Pull request 4", repo: "/r", from: "main", asked: "x", h: "pi", rev: "omp", pull: "https://github.com/a/b/pull/4", named: false };
const run = (...es) => replay([born, ...es].map((e, i) => ({ at: i, ...e })));
const aimed = { type: "aimed", head: "h1", base: "b1", title: "Round tax once", by: "sam" };
const found = { type: "found", head: "h1", problems: [{ what: "Rounds twice", at: "a.js:3", tag: "Major" }, { what: "A name" }], about: "It rounds the basket.", says: [{ what: "One rounding", ok: false }] };
const judged = { type: "judged", head: "h1", answers: [{ n: 1, agree: true }, { n: 2, agree: false, why: "It's the usual name" }] };

test("it's read, a second agent tries to prove each finding wrong, and then it's yours", () => {
  const t = run(aimed); expect([t.stage, t.title, t.ranges, toRead(t)]).toEqual(["review", "Round tax once", [["b1", "h1"]], { n: null, on: "h1", as: "read" }]); expect(toRead(run())).toBe(null);
  const seen = run(aimed, found); expect([seen.stage, toRead(seen).as, seen.finds[1].tag]).toEqual(["verify", "doubt", "Minor"]);
  const mine = run(aimed, found, judged); expect([mine.stage, mine.finds.map((f) => f.how), toRead(mine), mine.odd]).toEqual(["approve", ["agreed", "no"], null, []]);
  expect(run(aimed, { ...found, problems: [] }).stage).toBe("approve"); // nothing to judge
});
test("what you send ends it, or waits for the fixes and then reads it again", () => {
  const sent = run(aimed, found, judged, { type: "sent", how: "changes", head: "h1", finds: [{ what: "Rounds twice" }] }); expect([sent.stage, isOver(sent)]).toEqual(["fixes", false]);
  const again = after(sent, { type: "again", at: 9 }); expect([again.stage, again.round, again.head, again.sent.length]).toEqual(["review", 2, null, 1]);
  const yes = run(aimed, found, judged, { type: "sent", how: "approved", head: "h1", finds: [] }); expect([isOver(yes), yes.ended.says]).toEqual([true, "You approved it"]); expect(refuses(yes, { type: "again" })).toBe("The review is finished.");
});
test("no answer comes to you, and again asks the same agent", () => {
  const lost = run(aimed, found, { type: "unread", head: "h1", why: "No tokens" }); expect([lost.stage, lost.from, after(lost, { type: "again", at: 9 }).stage]).toEqual(["approve", "verify", "verify"]);
  const none = run({ type: "unread", why: "gh isn't signed in" }); expect([none.stage, after(none, { type: "again", at: 9 })]).toEqual(["approve", expect.objectContaining({ stage: "review", round: 1, head: null })]);
});
test("what can't happen is refused, and a build ticket's events aren't a review's", () => {
  const t = run(aimed, found);
  for (const e of [{ ...judged, head: "h0" }, { ...judged, answers: [{ n: 7, agree: true }] }, { ...judged, answers: [{ n: 1, agree: "yes" }] }, { type: "sent", how: "approved", head: "h1", finds: [] }, { type: "merged", commit: "x" }, { type: "handin", n: 1 }]) expect(refuses(t, e)).not.toBe(null);
  const mine = run(aimed, found, judged); for (const e of [{ type: "sent", how: "changes", head: "h1", finds: [] }, { type: "sent", how: "merge", head: "h1", finds: [] }, { type: "sent", how: "approved", head: "h2", finds: [] }]) expect(refuses(mine, e)).not.toBe(null);
  expect(refuses(replay([{ ...born, pull: null, at: 0 }, { ...aimed, at: 1 }, { ...found, problems: [], at: 2 }]), { type: "sent", how: "approved", head: "h1", finds: [] })).toBe("There's nobody to send it to.");
});

test("it's written down before it's posted, so it goes once; turned down, it can go again", () => {
  const mine = run(aimed, found, judged), going = after(mine, { type: "posting", how: "changes", head: "h1", at: 9 }); expect(refuses(going, { type: "posting", how: "changes", head: "h1" })).toContain("being posted already");
  expect(refuses(mine, { type: "posting", how: "changes", head: "h0" })).not.toBe(null); expect(refuses(after(going, { type: "unsent", why: "HTTP 422", at: 10 }), { type: "posting", how: "comment", head: "h1" })).toBe(null);
});
