"""The demo's main conversation, for the status bar's cards: session.py <session id> <project folder> <worktree>. It was
compacted once, ran some commands again and again, and fixed a failing test. Writes under $HOME (world.py runs it)."""
import json, os, sys, time
from datetime import datetime, timezone
sid, proj, wt = sys.argv[1:4]
start = time.time() - 70 * 60
lines, calls = [], 0
ADDRESS = os.path.join(wt, "src/checkout/address.ts")


def add(minute, kind, message=None, **more):
    at = datetime.fromtimestamp(start + minute * 60, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    lines.append({"type": kind, "cwd": wt, "sessionId": sid, "uuid": f"u{len(lines)}", "timestamp": at, **({"message": message} if message else {}), **more})


def step(minute, tokens, name, inp, output, ok=True, text=None):
    """One request whose prompt held `tokens`, the call it made and what came back."""
    global calls
    calls += 1
    said = [{"type": "text", "text": text}] if text else []
    add(minute, "assistant", {"id": f"main{calls}", "model": "claude-opus-5-5", "content": said + [{"type": "tool_use", "id": f"toolu_main{calls}", "name": name, "input": inp}],
                              "usage": {"input_tokens": 1200, "output_tokens": 1400, "cache_read_input_tokens": tokens - 10200, "cache_creation_input_tokens": 9000}}, effort="high")
    add(minute + 0.2, "user", {"role": "user", "content": [{"type": "tool_result", "tool_use_id": f"toolu_main{calls}", "content": output, "is_error": not ok}]})


def words(line, size):
    return (line + "\n") * (size // (len(line) + 1))


read = lambda name: {"file_path": os.path.join(wt, name)}
run = lambda command, why: {"command": command, "description": why}
PASS = words("(pass) checkout > keeps the basket when a step is repeated [0.41ms]", 30000)
add(0, "user", {"role": "user", "content": "Add address validation to checkout, move review before payment, and test the payment step."})
step(1, 48000, "Read", read("src/cart.ts"), words("export const cart: Item[] = load() ?? [];", 9000))
step(3, 90000, "Bash", run("git log --stat", "See the recent changes"), words(" src/checkout/flow.ts | 12 ++++++------", 60000))
add(18, "system", subtype="compact_boundary", content="Conversation compacted", compactMetadata={"trigger": "auto", "preTokens": 392000})
add(18.1, "user", {"role": "user", "content": "This session is being continued. The checkout is mapped; address validation and the payment tests are next. " * 40}, isCompactSummary=True)
step(19, 52000, "Read", read("src/checkout/flow.ts"), words("export const steps = [\"basket\", \"address\", \"review\", \"payment\"];", 26000), text="The checkout is mapped. Address validation is next.")
step(24, 66000, "Bash", run("bun test", "Run the tests"), "Exit code 1\n1 fail\n  validAddress > rejects a missing postcode\n    expected false, got true\n" + PASS, ok=False)
step(26, 88000, "Edit", {**read("src/checkout/address.ts"), "old_string": "return Boolean(a.line1);", "new_string": "return Boolean(a.line1 && a.postcode);"}, "The file has been updated.")
step(27, 90000, "Bash", run("bun test", "Run the tests again"), PASS + "7 pass\n0 fail\nRan 7 tests across 3 files.")
for n in range(4):
    step(30 + n * 6, 112000 + n * 22000, "Bash", run("git diff", "Look at the changes"), words("+  if (step === \"address\" && !validAddress(order.address)) return \"address\";", 26000))
add(52, "user", {"role": "user", "content": "Check the postcode before payment, not when it's typed: saved addresses skip the form."})
step(53, 205000, "Grep", {"pattern": "postcode", "path": wt}, words("src/checkout/address.ts:4:  postcode: string;", 14000))
step(58, 226000, "Bash", run("bun test", "Run the tests"), PASS + "7 pass\n0 fail\nRan 7 tests across 3 files.")
step(66, 254200, "Read", read("tests/payment.test.ts"), words("test(\"a declined card says so\", async () => {", 5000), text="Everything passes. The last review is still running.")
path = os.path.join(os.path.expanduser("~/.claude/projects"), proj, f"{sid}.jsonl")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w") as f:
    f.write("\n".join(map(json.dumps, lines)) + "\n")
