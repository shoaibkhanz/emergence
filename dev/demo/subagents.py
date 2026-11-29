"""Made-up sub-agent transcripts beside the demo's Claude session: subagents.py <session id> <project folder> <worktree>.
Writes under $HOME, so run it only in the demo's home (world.py does)."""
import json, os, sys, time, itertools
from datetime import datetime, timezone
sid, proj, wt = sys.argv[1], sys.argv[2], sys.argv[3]
out = os.path.join(os.path.expanduser("~/.claude/projects"), proj, sid, "subagents"); os.makedirs(out, exist_ok=True)
now = time.time() * 1000; n = itertools.count()
iso = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
def usage(): return {"input_tokens": 2400, "output_tokens": 900, "cache_read_input_tokens": 61000, "cache_creation_input_tokens": 3000}
def asst(at, parts): return {"type": "assistant", "timestamp": iso(at), "cwd": wt, "message": {"id": f"m{next(n)}", "model": "claude-opus-5-5", "usage": usage(), "content": parts}}
def call(at, name, inp): cid = f"toolu_{next(n)}"; return cid, asst(at, [{"type": "tool_use", "id": cid, "name": name, "input": inp}])
def res(at, cid, text, err=False): return {"type": "user", "timestamp": iso(at), "message": {"content": [{"type": "tool_result", "tool_use_id": cid, "content": text, "is_error": err}]}}
def agent(aid, desc, kind, start, task, steps, result, finished, end_gap=4000):
    lines = [{"type": "user", "timestamp": iso(start), "cwd": wt, "message": {"role": "user", "content": task}}]
    t = start
    for name, inp, text, err, dur in steps:
        t += 9000; cid, a = call(t, name, inp); lines.append(a)
        if text is not None: lines.append(res(t + dur, cid, text, err))
    if result: t += end_gap; lines.append(asst(t, [{"type": "text", "text": result}]))
    p = os.path.join(out, f"agent-{aid}.jsonl")
    with open(p, "w") as f: f.write("\n".join(json.dumps(x) for x in lines) + "\n")
    os.utime(p, (t / 1000, t / 1000))
    json.dump({"agentType": kind, "description": desc, "finished": finished}, open(p[:-6] + ".meta.json", "w"))
F = lambda x: os.path.join(wt, x)
M = 60000
agent("demomap01", "Map the checkout code", "Explore", now - 46 * M, "Find every file that takes part in checkout and say what each one does. Read-only.", [
    ("Glob", {"pattern": "src/**/*.ts"}, "src/cart.ts\nsrc/checkout/flow.ts", False, 120),
    ("Read", {"file_path": F("src/cart.ts")}, "export const cart = [];", False, 40),
    ("Read", {"file_path": F("src/checkout/flow.ts")}, "export const steps = [...]", False, 35),
    ("Grep", {"pattern": "checkout", "path": wt}, "src/checkout/flow.ts", False, 90),
    ("Read", {"file_path": F("README.md")}, "# acme-shop", False, 30)],
    "## Checkout today\n\n- `src/cart.ts` holds the cart, a plain array.\n- `src/checkout/flow.ts` lists the four steps: cart, address, payment, review.\n\nNothing validates the address yet, and the payment step has no tests.", True)
agent("demoaddr02", "Add address validation", "general-purpose", now - 38 * M, "Add validation to the address step: line 1 and a postcode are required. Keep the change small and run the tests.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, "export const steps = [...]", False, 40),
    ("Write", {"file_path": F("src/checkout/address.ts"), "content": "x"}, "File created", False, 60),
    ("Bash", {"command": "bun test", "description": "Run the tests"}, "Exit code 1\n1 fail\n  validAddress > rejects a missing postcode\n    expected false, got true", True, 2400),
    ("Edit", {"file_path": F("src/checkout/address.ts"), "old_string": "a", "new_string": "b"}, "Updated", False, 50),
    ("Bash", {"command": "bun test", "description": "Run the tests again"}, "4 pass\n0 fail", False, 2100),
    ("Bash", {"command": "git diff --stat", "description": "Show what changed"}, " src/checkout/address.ts | 3 +++", False, 80)],
    "Address validation is in `src/checkout/address.ts`: `validAddress` needs line 1 and a postcode.\n\n- The first test run failed on a missing postcode; fixed.\n- All 4 tests pass.", True)
agent("demopay03", "Write payment step tests", "general-purpose", now - 24 * M, "Write tests for the payment step: a declined card, a timeout, and a successful charge.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, "export const steps = [...]", False, 40),
    ("Write", {"file_path": F("tests/payment.test.ts"), "content": "x"}, "File created", False, 55),
    ("Bash", {"command": "bun test tests/payment.test.ts", "description": "Run the payment tests"}, "3 pass\n0 fail", False, 1700)],
    "Added `tests/payment.test.ts` with three cases (declined card, timeout, success). All pass.", True)
agent("demoflow04", "Reorder the checkout steps", "general-purpose", now - 15 * M, "Move the review step before payment and update anything that depends on the order.", [
    ("Read", {"file_path": F("src/checkout/flow.ts")}, "export const steps = [...]", False, 40),
    ("Edit", {"file_path": F("src/checkout/flow.ts"), "old_string": "a", "new_string": "b"}, "Updated", False, 45),
    ("Grep", {"pattern": "steps\\[", "path": wt}, "", False, 70),
    ("Bash", {"command": "bun test", "description": "Run the tests"}, "7 pass\n0 fail", False, 2300)],
    "Review now comes before payment in `src/checkout/flow.ts`. Nothing else indexed the steps; tests pass.", True)
agent("demorev05", "Review the checkout diff", "general-purpose", now - 2 * M, "Review the uncommitted checkout changes for bugs. Read-only; report findings.", [
    ("Bash", {"command": "git diff", "description": "Show the checkout diff"}, "diff --git a/src/checkout/flow.ts ...", False, 90),
    ("Read", {"file_path": F("src/checkout/address.ts")}, "export function validAddress ...", False, 30),
    ("Read", {"file_path": F("tests/payment.test.ts")}, "test(...)", False, 30),
    ("Bash", {"command": "bun test", "description": "Run the test suite"}, None, False, 0)],
    None, False)
