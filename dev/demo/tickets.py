#!/usr/bin/env python3
"""The demo's made-up tickets, one at each kind of moment: tickets.py <demo folder>. The same files mods/tickets/store.js
writes: what happened, in order, and never a stage."""
import json
import os
import sys
import time

ROOT = os.path.realpath(sys.argv[1])
CODE, OUT = os.path.join(ROOT, "home", "code"), os.path.join(ROOT, "home", ".config", "herdr-app", "data", "tickets")
if "emdemo" not in ROOT:
    sys.exit("tickets.py writes only in the demo's folder")
T, APP = "bun test", "bunx playwright test"


def part(name, asked, want=None, **more):
    return {"name": name, "asked": asked, "want": [{"what": "Every test passes", "cmd": T}] if want is None else want, **more}


def plan(*parts):
    return {"type": "plan", "want": [{"what": "It works in the app, from start to finish", "cmd": APP, "app": True}, {"what": "Every test passes on the finished branch", "cmd": T}], "parts": list(parts)}


def built(n, head, diff, paths):
    return {"type": "handin", "n": n, "head": head, "out": "The change is in, with a test.", "diff": diff, "paths": paths}


def tried(n, head, got="passed", cmd=T, out="13 pass\n0 fail"):
    return {"type": "tried", "n": n, "on": head, "got": got, "cmd": cmd, "out": out}


def fine(n, head):
    return {"type": "reviewed", "n": n, "head": head, "problems": []}


START = {"type": "started"}


def ticket(number, title, repo, branch, h, rev, ago, *events):
    """ago: how many minutes ago the last thing happened; the rest are four minutes apart before it."""
    born = {"type": "created", "id": f"T{number}", "title": title, "repo": os.path.join(CODE, repo), "from": branch, "asked": f"{title}.", "h": h, "rev": rev}
    now, all_ = time.time() * 1000, [born, *events]
    dated = [{**e, "at": int(now - (ago + 4 * (len(all_) - 1 - i)) * 60000)} for i, e in enumerate(all_)]
    read = next((e["at"] for e in dated if e["type"] == "plan"), None)
    dated = [{**e, "plan": read} if e["type"] == "started" else e for e in dated]  # the plan that was read
    with open(os.path.join(OUT, f"T{number}.json"), "w", encoding="utf-8") as f:
        json.dump({"v": 1, "events": dated}, f, indent=1)


os.makedirs(OUT, exist_ok=True)
ticket(1, "Email the receipt again", "acme-shop", "main", "codex", "claude", 6, {"type": "spec", "what": "A shopper can have their receipt sent again.", "out": ["Changing the email address"]},
       plan(part("Add “Send it again” to the order page", "One button, with a limit of three an hour.")), START,
       built(1, "c41d9e2", [31, 4, 3], ["src/receipt.ts"]), tried(1, "c41d9e2"), fine(1, "c41d9e2"), tried(None, "c41d9e2", cmd=APP, out="1 passed"), tried(None, "c41d9e2"))
RATE = os.path.join(CODE, "payments-api-rate-limit")  # one of demo.sh's worktrees, with an agent at work
ticket(2, "Add rate limits", "payments-api", "main", "claude", "codex", 3, {"type": "opened", "path": RATE, "branch": "feat/rate-limit", "base": "main"}, {"type": "spec", "what": "One client can't slow the API down for everyone else.", "out": ["Limits for each plan"]},
       plan(part("Count requests for each client", "A counter that forgets after a minute."), part("Return 429 with Retry-After", "Say how long to wait.", after=[1]),
            part("Decide what card network webhooks get", "They can't be asked to wait.", after=[1]), part("Write down the limits", "In the API's reference.", after=[2]),
            part("Take one payment when a request is sent again", "A retry never charges twice.", risk="It changes how people pay")), START,
       built(1, "a10f3c7", [44, 0, 2], ["src/limit.ts"]), tried(1, "a10f3c7"), fine(1, "a10f3c7"), built(2, "b22e8d1", [15, 0, 1], ["src/limit.ts"]), tried(2, "b22e8d1", "failed", out="12 pass\n1 fail"),
       built(3, "c93a1b4", [9, 2, 1], ["src/webhooks.ts"]), built(2, "d07c5e9", [18, 1, 2], ["src/limit.ts"]), tried(2, "d07c5e9"), fine(2, "d07c5e9"), tried(3, "c93a1b4"),
       built(5, "e5b2f60", [27, 6, 2], ["src/pay.ts"]), tried(5, "e5b2f60"), fine(5, "e5b2f60"),
       {"type": "added", "by": 3, "parts": [part("Check a webhook's signature first", "An unsigned one is refused before it's counted.", [{"what": "An unsigned webhook is refused", "cmd": "bun test webhooks --rerun-each 3"}])]})
ticket(3, "Product search", "acme-shop", "main", "pi", "claude", 15, {"type": "spec", "what": "A shopper finds a product by typing part of its name.", "out": ["Search in other languages"]},
       plan(part("An index of products", "Rebuilt when a product changes."), part("A search box that suggests as you type", "Five suggestions at most.", after=[1]), part("A results page with filters", "By price and by size.", after=[2])))
CART = os.path.join(CODE, "acme-shop-checkout")  # another, whose agent has sub-agents
ticket(4, "Save for later", "acme-shop", "main", "claude", "codex", 4, {"type": "opened", "path": CART, "branch": "feat/checkout", "base": "main"}, {"type": "spec", "what": "A shopper can keep an item without buying it now."},
       plan(part("Keep saved items apart from the basket", "They aren't counted in its total."), part("Add “Save for later” to the basket", "Beside Remove.", after=[1])), START,
       built(1, "f1a77c3", [52, 8, 4], ["src/saved.ts"]), tried(1, "f1a77c3", "failed", out="11 pass\n2 fail"))
ticket(5, "Fix the refund email", "payments-api", "main", "claude", "codex", 2, {"type": "spec", "what": "The email says when the money arrives."},
       plan(part("Change the sentence in the email", "Say “within 5 working days”.")))
ticket(6, "Export refunds", "payments-api", "main", "codex", "claude", 1)
ticket(11, "Show the delivery date", "acme-shop", "main", "claude", "codex", 90, {"type": "spec", "what": "A shopper sees when an order arrives."}, plan(part("Read the carrier's date", "Shown on the order page.")), START,
       built(1, "5d20b71", [22, 3, 2], ["src/delivery.ts"]), tried(1, "5d20b71"), fine(1, "5d20b71"), tried(None, "5d20b71", cmd=APP), tried(None, "5d20b71"), {"type": "approved", "n": None, "head": "5d20b71"}, {"type": "merged", "commit": "8ac41f0"})
