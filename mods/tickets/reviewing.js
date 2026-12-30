// A ticket that reviews: a pull request, a branch, or part of the code. It leaves what it found and your verdict, and never
// changes any code. The order is the other way round from one that builds: Review finds, then Verify has a second agent try
// to prove each finding wrong, and then it's yours. Its rules and what they do, for lib.js.
export const TAGS = ["Major", "Minor", "Nit"];
const VERDICTS = ["changes", "approved", "comment"];

const text = (s) => typeof s === "string" && s.trim() !== "";
const maybe = (s) => s == null || text(s);
const list = (xs, ok) => Array.isArray(xs) && xs.every(ok);
const none = { from: null, why: null };

/** What it found that the second agent didn't talk down. */
export const standingFinds = (t) => t.finds.filter((f) => f.how !== "no");

export const RULES = {
  // Emergence found the commit it's about, and the one before the change.
  aimed: (t, e) => (t.stage !== "review" || t.head ? "It's being read already." : text(e.head) && maybe(e.base) ? null : "That isn't a commit."),
  found: (t, e) => (t.stage !== "review" || !t.head ? "Nothing is being read here." : e.head !== t.head ? "That review is of another commit."
    : list(e.problems, (p) => text(p?.what) && maybe(p.at) && (p.tag == null || TAGS.includes(p.tag))) && maybe(e.about) && maybe(e.read) && (e.says == null || list(e.says, (s) => text(s?.what) && maybe(s.how))) ? null : "A review has to list what it found, or say there's nothing."),
  judged: (t, e) => (t.stage !== "verify" ? "There's nothing to judge." : e.head !== t.head ? "That's about another commit." : list(e.answers, (a) => t.finds.some((f) => f.n === a?.n) && typeof a.agree === "boolean" && maybe(a.why)) ? null : "It has to answer for what was found."),
  unread: (t, e) => (!["review", "verify"].includes(t.stage) ? "Nothing is being read here." : text(e.why) ? null : "It has to say why."),
  // The change as it is now is read again.
  again: (t) => (["approve", "fixes"].includes(t.stage) ? null : "It's being read already."),
  sent: (t, e) => (t.stage !== "approve" ? "It isn't waiting for you." : !t.pull ? "There's nobody to send it to." : e.head !== t.head ? "It has changed since you looked."
    : VERDICTS.includes(e.how) && list(e.finds, (f) => text(f?.what)) && (e.how !== "changes" || e.finds.length) ? null : "Say what should change."),
  posting: (t, e) => (t.stage !== "approve" ? "It isn't waiting for you." : t.posting ? "It was being posted already. Look at the pull request before you send it again." : e.head !== t.head ? "It has changed since you looked." : VERDICTS.includes(e.how) ? null : "Say what to send."),
  // Nothing was posted after all, so it can be sent again.
  unsent: (t, e) => (t.posting && text(e.why) ? null : "Nothing is being posted."),
  became: (t, e) => (t.stage === "approve" && text(e.id) ? null : "It isn't waiting for you."),
  closed: (t) => (t.stage === "approve" || t.stage === "fixes" ? null : "It isn't waiting for you."),
  stopped: () => null,
};

const at = (stage, e, more) => (t) => ({ ...t, ...none, ...more, stage, since: e.at });
const SAYS = { approved: "You approved it", comment: "You commented on it" };
export const HAPPENS = {
  aimed: (t, e) => ({ ...t, head: e.head, base: e.base ?? null, ranges: e.base && e.base !== e.head ? [[e.base, e.head]] : [], title: t.named ? t.title : e.title ?? t.title, by: e.by ?? null, body: e.body ?? null, ci: e.ci ?? null }),
  found: (t, e) => at(e.problems.length ? "verify" : "approve", e, { finds: e.problems.map((p, i) => ({ n: i + 1, what: p.what, at: p.at ?? null, tag: p.tag ?? "Minor", how: null })), about: e.about ?? null, says: e.says ?? [], read: e.read ?? null })(t),
  judged: (t, e) => at("approve", e, { finds: t.finds.map((f) => { const a = e.answers.find((x) => x.n === f.n); return a ? { ...f, how: a.agree ? "agreed" : "no", because: a.why ?? null } : f; }) })(t),
  unread: (t, e) => ({ ...t, stage: "approve", since: e.at, from: t.stage, why: e.why }),
  again: (t, e) => (t.from === "verify" ? at("verify", e)(t) : at("review", e, { head: null, finds: [], says: [], about: null, read: null, posting: null, round: t.from ? t.round : t.round + 1 })(t)),
  // posting: written down before anything is posted, so it can't be posted twice (send.js).
  posting: (t, e) => ({ ...t, posting: { at: e.at, how: e.how, finds: e.finds ?? [] } }),
  sent: (t, e) => at(e.how === "changes" ? "fixes" : t.stage, e, { posting: null, sent: e.finds, ended: e.how === "changes" ? null : { at: e.at, says: SAYS[e.how] } })(t),
  unsent: (t) => ({ ...t, posting: null }),
  became: (t, e) => ({ ...t, ended: { at: e.at, says: `It became ${e.id}` } }),
  closed: (t, e) => ({ ...t, ended: { at: e.at, says: "You closed it" } }),
  stopped: (t, e) => ({ ...t, stopped: e.at }),
};
export const born = (e) => ({ pull: e.pull ?? null, stage: "review", since: e.at, base: null, ranges: [], by: null, body: null, ci: null, finds: [], about: null, says: [], read: null, sent: [], posting: null, started: true });
