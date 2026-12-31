"""Made-up sub-agent transcripts beside the demo's Claude session: subagents.py <session id> <project folder> <worktree>.
Writes under $HOME, so it runs only in the demo's home (world.py does that)."""
import json, os, sys, time, itertools
from datetime import datetime, timezone
sid, proj, wt = sys.argv[1], sys.argv[2], sys.argv[3]
if "emdemo" not in os.path.expanduser("~"): sys.exit("subagents.py writes only in the demo's home")
out = os.path.join(os.path.expanduser("~/.claude/projects"), proj, sid, "subagents"); os.makedirs(out, exist_ok=True)
now = time.time() * 1000; n = itertools.count()
iso = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
def usage(): return {"input_tokens": 2400, "output_tokens": 900, "cache_read_input_tokens": 61000, "cache_creation_input_tokens": 3000}
def asst(at, parts): return {"type": "assistant", "timestamp": iso(at), "cwd": wt, "message": {"id": f"m{next(n)}", "model": "claude-opus-5-5", "usage": usage(), "content": parts}}
def call(at, name, inp): cid = f"toolu_{next(n)}"; return cid, asst(at, [{"type": "tool_use", "id": cid, "name": name, "input": inp}])
def res(at, cid, text, err=False, patch=None): return {"type": "user", "timestamp": iso(at), **({"toolUseResult": {"structuredPatch": patch}} if patch else {}), "message": {"content": [{"type": "tool_result", "tool_use_id": cid, "content": text, "is_error": err}]}}
def patched(name, inp):  # what an edit changed, as Claude Code writes it
    if name not in ("Edit", "Write"): return None
    old, new = inp.get("old_string"), inp.get("new_string", inp.get("content", ""))
    return [{"oldStart": 1, "newStart": 1, "lines": [f"-{x}" for x in (old or "").split("\n") if old] + [f"+{x}" for x in new.rstrip("\n").split("\n")]}]
def numbered(text): return "\n".join(f"{i:>6}\t{x}" for i, x in enumerate(text.rstrip("\n").split("\n"), 1))  # as its Read shows a file
def agent(aid, desc, kind, start, task, steps, result, finished, end_gap=4000):
    lines = [{"type": "user", "timestamp": iso(start), "cwd": wt, "message": {"role": "user", "content": task}}]
    t = start
    for name, inp, text, err, dur in steps:
        t += 9000; cid, a = call(t, name, inp); lines.append(a)
        if text is not None: lines.append(res(t + dur, cid, text, err, patched(name, inp)))
    if result: t += end_gap; lines.append(asst(t, [{"type": "text", "text": result}]))
    p = os.path.join(out, f"agent-{aid}.jsonl")
    with open(p, "w") as f: f.write("\n".join(json.dumps(x) for x in lines) + "\n")
    os.utime(p, (t / 1000, t / 1000))
    json.dump({"agentType": kind, "description": desc, "finished": finished}, open(p[:-6] + ".meta.json", "w"))
F = lambda x: os.path.join(wt, x)
M = 60000
def text_of(name):
    with open(F(name)) as f: return f.read()
CART, FLOW, ADDRESS = (text_of(f"src/{x}.ts") for x in ("cart", "checkout/flow", "checkout/address"))
PAY = '''import { expect, test } from "bun:test";
import { pay } from "../src/checkout/pay";

test("a declined card says so", async () => {
  expect(await pay({ card: "declined" })).toEqual({ ok: false, why: "declined" });
});

test("a timeout can be tried again", async () => {
  expect(await pay({ card: "slow" })).toMatchObject({ ok: false, retry: true });
});
'''
agent("demomap01", "Map the checkout code", "Explore", now - 46 * M, "Find every file that takes part in checkout and say what each one does. Read-only.", [
    ("Glob", {"pattern": "src/**/*.ts"}, "src/cart.ts\nsrc/checkout/flow.ts", False, 120),
    ("Read", {"file_path": F("src/cart.ts")}, numbered(CART), False, 40),
    ("Read", {"file_path": F("src/checkout/flow.ts")}, numbered(FLOW), False, 35),
    ("Grep", {"pattern": "checkout", "path": wt}, "src/checkout/flow.ts", False, 90),
    ("Read", {"file_path": F("README.md")}, "# acme-shop", False, 30)],
    "## Checkout today\n\n- `src/cart.ts` holds the cart, a plain array.\n- `src/checkout/flow.ts` lists the four steps: cart, address, payment, review.\n\nNothing validates the address yet, and the payment step has no tests.", True)
agent("demoaddr02", "Add address validation", "general-purpose", now - 38 * M, "Add validation to the address step: line 1 and a postcode are required. Keep the change small and run the tests.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, numbered(FLOW), False, 40),
    ("Write", {"file_path": F("src/checkout/address.ts"), "content": ADDRESS}, "File created", False, 60),
    ("Bash", {"command": "bun test", "description": "Run the tests"}, "Exit code 1\n1 fail\n  validAddress > rejects a missing postcode\n    expected false, got true", True, 2400),
    ("Edit", {"file_path": F("src/checkout/address.ts"), "old_string": "  return true;", "new_string": "  return validPostcode(postcode.trim());"}, "Updated", False, 50),
    ("Bash", {"command": "bun test", "description": "Run the tests again"}, "4 pass\n0 fail", False, 2100),
    ("Bash", {"command": "git diff --stat", "description": "Show what changed"}, " src/checkout/address.ts | 3 +++", False, 80)],
    "Address validation is in `src/checkout/address.ts`: `validAddress` needs line 1 and a postcode.\n\n- The first test run failed on a missing postcode; fixed.\n- All 4 tests pass.", True)
agent("demopay03", "Write payment step tests", "general-purpose", now - 24 * M, "Write tests for the payment step: a declined card, a timeout, and a successful charge.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, numbered(FLOW), False, 40),
    ("Write", {"file_path": F("tests/payment.test.ts"), "content": PAY}, "File created", False, 55),
    ("Bash", {"command": "bun test tests/payment.test.ts", "description": "Run the payment tests"}, "3 pass\n0 fail", False, 1700)],
    "Added `tests/payment.test.ts` with three cases (declined card, timeout, success). All pass.", True)
agent("demoflow04", "Reorder the checkout steps", "general-purpose", now - 15 * M, "Move the review step before payment and update anything that depends on the order.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, numbered(FLOW), False, 40),
    ("Edit", {"file_path": F("src/checkout/flow.ts"), "old_string": 'export const steps = ["basket", "address", "payment", "review"];', "new_string": 'export const steps = ["basket", "address", "review", "payment"];'}, "Updated", False, 45),
    ("Grep", {"pattern": "steps\\[", "path": wt}, "", False, 70),
    ("Bash", {"command": "bun test", "description": "Run the tests"}, "7 pass\n0 fail", False, 2300)],
    "Review now comes before payment in `src/checkout/flow.ts`. Nothing else indexed the steps; tests pass.", True)
agent("demorev05", "Review the checkout diff", "general-purpose", now - 2 * M, "Review the uncommitted checkout changes for bugs. Read-only; report findings.", [
    ("Bash", {"command": "git diff", "description": "Show the checkout diff"}, "diff --git a/src/checkout/flow.ts ...", False, 90),
    ("Read", {"file_path": F("src/checkout/address.ts")}, numbered(ADDRESS), False, 30),
    ("Read", {"file_path": F("tests/payment.test.ts")}, numbered(PAY), False, 30),
    ("Bash", {"command": "bun test", "description": "Run the test suite"}, None, False, 0)],
    None, False)
# A crowd, to judge a long session by: smaller checks, most finished, three with a failed step, three still at it.
CHECKS = ["Check the basket's empty state", "Find unused exports", "Compare address forms", "Read the payment provider's errors", "Time the test suite", "List the feature flags",
          "Check the tab order", "Look for hard-coded prices", "Check the currency format", "Find duplicate types", "Check the retry limits", "Read the last three bug reports",
          "Check the order emails", "Try the checkout on a slow network", "Find where steps are named", "Check the colour contrast", "Look for missing translations",
          "Check the session's expiry", "Find tests that never fail", "Check the discount rules", "Measure the bundle's size", "Check postcodes outside the UK"]
for i, what in enumerate(CHECKS):
    failed, running = i in (4, 13, 18), i >= len(CHECKS) - 3
    agent(f"democheck{i:02}", what, "Explore" if i % 3 else "general-purpose", now - (9 - (i - 19) * 2 if running else 60 - i * 2.8) * M, f"{what}. Read-only: say what you found, with the file and line.", [
        ("Grep", {"pattern": what.split()[-1], "path": wt}, "src/checkout/flow.ts:3\nsrc/cart.ts:1", False, 110),
        ("Read", {"file_path": F("src/checkout/flow.ts")}, numbered(FLOW), False, 35),
        ("Bash", {"command": "bun test --timeout 5000", "description": "Run the tests"}, None if running else "Exit code 1\n1 fail\n  timed out after 5000ms" if failed else "7 pass\n0 fail", failed, 5000)],
        None if running else f"{what}: " + ("the tests timed out, so this is from reading only." if failed else "nothing to change. `src/checkout/flow.ts:3` is the only place it matters."), not running)
