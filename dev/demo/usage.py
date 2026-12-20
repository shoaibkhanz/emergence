"""Made-up Usage data for the README screenshots (the README promises made-up data): a year of sessions across the
five harnesses, their git output and what became of their work, in scan.py's, output.py's, outcomes.py's and ci.py's shapes. Seeded, so reruns match."""
import json
import math
import random
import sys
import time

random.seed(7)
NOW = int(time.time() * 1000)
DAY = 86400000
PROJECTS = [("/w/acme-shop", "acme-shop", 0.5), ("/w/payments-api", "payments-api", 0.3), ("/w/docs-site", "docs-site", 0.15),
            ("/tmp/scratch", "temporary folder", 0.05)]
# harness: (models with weights, cost per 1M tokens or None, daily rate)
HARNESS = {
    "claude": ([("claude-opus-5-5", 0.75), ("claude-sonnet-5-5", 0.25)], 0.8, 2.2),
    "omp": ([("claude-opus-5", 0.6), ("gpt-5.6", 0.4)], 0.55, 1.6),
    "codex": ([("gpt-5.3-codex", 1.0)], None, 1.1),
    "opencode": ([("claude-sonnet-4-5", 0.7), ("glm-4.6", 0.3)], 0.3, 0.7),
    "pi": ([("claude-opus-4-8", 1.0)], 0.6, 0.5),
}
# kind -> tool mix (edit, read, bash, web, agent, other) as kindOf reads it
KINDS = {
    "build": (6, 3, 2, 0, 0, 1), "investigate": (0, 8, 2, 0, 0, 1), "debug": (0, 2, 8, 0, 0, 1),
    "research": (0, 5, 0, 5, 0, 0), "orchestrate": (2, 3, 2, 0, 4, 1), "chat": (0, 0, 0, 0, 0, 0),
}
KIND_W = {"build": 0.36, "investigate": 0.16, "debug": 0.24, "research": 0.07, "orchestrate": 0.12, "chat": 0.05}
# how often a pair's run in a kind goes cleanly: a base per harness, nudged per kind so the radars have shape
CLEAN = {"claude": 0.78, "omp": 0.66, "codex": 0.72, "opencode": 0.7, "pi": 0.62}
NUDGE = {
    "claude": {"build": 0.12, "orchestrate": -0.25, "research": 0.05},
    "omp": {"investigate": 0.2, "build": -0.08, "orchestrate": 0.05},
    "codex": {"debug": 0.12, "build": -0.1},
    "opencode": {"build": 0.1, "investigate": -0.15},
    "pi": {"research": 0.2, "debug": -0.2},
}
SKILLS = [("brainstorming", 0.18), ("writing-plans", 0.15), ("test-driven-development", 0.12), ("systematic-debugging", 0.1),
          ("code-review", 0.1), ("frontend-design", 0.06), ("writing-docs", 0.05)]


def pick(pairs):
    r, acc = random.random() * sum(w for _, w in pairs), 0
    for v, w in pairs:
        acc += w
        if r <= acc:
            return v
    return pairs[-1][0]


sessions, n = [], 0
for d in range(365, -1, -1):
    day0 = NOW - d * DAY
    ramp = 0.35 + 0.65 * (1 - d / 365)           # busier lately
    weekday = time.localtime(day0 / 1000).tm_wday
    for h, (models, per_m, rate) in HARNESS.items():
        lam = rate * ramp * (0.35 if weekday >= 5 else 1) * (1 + 0.3 * math.sin(d / 9))
        for _ in range(sum(random.random() < lam / 4 for _ in range(4))):
            n += 1
            kind = pick(list(KIND_W.items()))
            start = day0 - random.randint(0, 14) * 3600000 - random.randint(0, 59) * 60000
            dur = random.randint(6, 120) * 60000
            tok = random.randint(2, 60) * 1_000_000
            ok = random.random() < min(0.97, CLEAN[h] + NUDGE[h].get(kind, 0))
            e, rd, b, w, a, o = KINDS[kind]
            calls = random.randint(8, 60)
            tc = dict(zip(("edit", "read", "bash", "web", "agent", "other"), [round(x * calls / 12) for x in (e, rd, b, w, a, o)]))
            if kind == "chat":
                tc = dict.fromkeys(tc, 0)
            tools = sum(tc.values())
            repo, where, _ = pick([((p, w2, 0), wt) for p, w2, wt in PROJECTS])
            skills = {pick(SKILLS): 1} if random.random() < 0.4 else {}
            commits = 0 if kind in ("chat", "investigate", "research") else max(0, int(random.gauss(4 if ok else 1, 2)))
            tcr, tcw, tout = int(tok * 0.9), int(tok * 0.04), int(tok * 0.01)
            sessions.append({
                "h": h, "id": f"demo{n}", "start": start, "end": start + dur, "repo": None if where == "temporary folder" else repo,
                "where": where, "sub": False, "models": {pick(models): tok}, "effort": random.choice(["high", "xhigh", "medium"]),
                "tok": tok, "tin": tok - tcr - tcw - tout, "tout": tout, "tcr": tcr, "tcw": tcw,
                "cost": None if per_m is None else round(tok / 1e6 * per_m * random.uniform(0.7, 1.3), 4),
                "req": random.randint(5, 80), "tools": tools, "toolErr": 0 if ok else max(1, tools // 6) if random.random() < 0.5 else 0,
                "tc": tc, "aborts": 0 if ok else int(random.random() < 0.5), "apiErr": 0, "compactions": 0 if ok else int(random.random() < 0.6),
                "commits": None if per_m is None and random.random() < 0 else commits, "skills": skills,
            })
            if not ok and not (sessions[-1]["toolErr"] or sessions[-1]["aborts"] or sessions[-1]["compactions"]):
                sessions[-1]["aborts"] = 1

commits = []
for s in sessions:
    for _ in range(s["commits"] or 0):
        if s["repo"]:
            commits.append({"t": s["start"] + random.randint(5, 120) * 60000, "repo": s["repo"], "add": random.randint(5, 400), "del": random.randint(0, 150)})
prs, k = [], 0
for d in range(300, 0, -2):
    k += 1
    created = NOW - d * DAY + random.randint(0, 20) * 3600000
    merged = created + random.randint(1, 72) * 3600000 if d > 3 else None
    prs.append({"repo": random.choice(PROJECTS[:3])[0], "n": 100 + k, "created": created, "merged": merged,
                "add": random.randint(20, 900), "del": random.randint(0, 300), "state": "merged" if merged else "open"})
out = {"commits": commits, "prs": prs, "worktrees": [{"repo": "/w/acme-shop", "n": 5}, {"repo": "/w/payments-api", "n": 2}, {"repo": "/w/docs-site", "n": 2}]}
json.dump({"scanned_at": NOW, "sessions": sessions}, open(sys.argv[1], "w"))
json.dump(out, open(sys.argv[2], "w"))

# What became of each session's commits: newer ones still wait, and how often they last differs a little by harness.
LASTS, rnd, pieces = {"claude": 0.9, "omp": 0.82, "codex": 0.85, "opencode": 0.7, "pi": 0.8}, random.Random(11), []
for s in (s for s in sessions if s["repo"] and s["commits"]):
    age, p = (NOW - s["start"]) / DAY, {"h": s["h"], "id": s["id"], "repo": s["repo"], "t": s["end"], "n": s["commits"]}
    if rnd.random() < 0.12:
        p["group"] = rnd.choice(["unknown", "unknown", "not_on_main" if age > 14 else "recent", "no_lines"])
    elif age < rnd.randint(8, 16):
        p.update(group="waiting", days=min(6, int(age * 0.6)), lines=rnd.randint(5, 400))
    else:
        lines, held, hub = rnd.randint(10, 600), rnd.random() < LASTS[s["h"]], rnd.random() < 0.6
        kept = round(lines * (rnd.uniform(0.75, 1) if held else rnd.uniform(0, 0.45)))
        again = lines if hub or not held else lines // 4
        p.update(group="replaced" if not held else "stayed" if hub else "alone", lines=lines, kept=kept, again=[again, min(again, kept)],
                 near=[round(min(again, kept) / again, 4), round(rnd.uniform(0.7, 1), 4)] if again and rnd.random() < 0.8 else None)
    pieces.append(p)
json.dump({"pieces": pieces}, open(sys.argv[3], "w"))

# The pull requests sessions opened and CI's first answer on each (ci.py's shape): most pass, a test or lint fails now and then.
FIRST, rnd, prs = {"claude": 0.9, "omp": 0.84, "codex": 0.86, "opencode": 0.74, "pi": 0.8}, random.Random(13), []
for s in (s for s in sessions if s["repo"] and s["commits"] and not s["sub"]):
    if rnd.random() > 0.4:
        continue
    age = (NOW - s["start"]) / DAY
    ci = ("old" if age > 250 else "waiting" if age < 0.5 else "none" if rnd.random() < 0.06
          else "passed" if rnd.random() < FIRST[s["h"]] else "failed")
    failed = sorted(set(rnd.choices(["test", "lint", "typecheck", "build", "e2e"], [5, 3, 2, 1, 1], k=rnd.choice([1, 1, 2])))) if ci == "failed" else []
    prs.append({"h": s["h"], "id": s["id"], "url": f"https://github.com/acme/{s['repo'].rsplit('/', 1)[-1]}/pull/{len(prs) + 1}", "ci": ci, "failed": failed})
json.dump({"prs": prs, "error": None}, open(sys.argv[4], "w"))
print(len(sessions), "sessions,", len(commits), "commits,", len(prs), "PRs")
