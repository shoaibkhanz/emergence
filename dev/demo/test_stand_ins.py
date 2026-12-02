#!/usr/bin/env python3
"""The demo's gh and glab stand-ins answer the commands PR review sends. Run: python3 dev/demo/test_stand_ins.py
Optional: gh.py and glab.py paths, to try other copies. Exits 0 when all pass, 1 otherwise. Real Git runs in a throwaway
repo under a temporary HOME and config."""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
GH = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "gh.py")
GLAB = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "glab.py")
fails = 0


def check(label, ok, extra=""):
    global fails
    fails += not ok
    print(f"{'ok  ' if ok else 'FAIL'}  {label}{'' if ok else ': ' + str(extra)[:200]}")


def run(script, args, cwd, env):
    return subprocess.run([sys.executable, "-I", script, *args], capture_output=True, text=True, cwd=cwd, env=env, timeout=30)


with tempfile.TemporaryDirectory() as tmp:
    env = {"HOME": tmp, "PATH": "/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.path.join(tmp, "gitconfig")}
    with open(env["GIT_CONFIG_GLOBAL"], "w") as f:
        f.write("[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n[user]\n\tname = t\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n")
    repo = os.path.join(tmp, "acme-shop")
    os.mkdir(repo)
    for a in (["init", "-q"], ["remote", "add", "origin", os.path.join(tmp, "origins", "acme-shop.git")], ["commit", "-q", "--allow-empty", "-m", "first"],
              ["branch", "feat/checkout"], ["branch", "fix/tax-rounding"], ["switch", "-q", "-c", "feat/basket"],
              ["commit", "-q", "--allow-empty", "-m", "basket"], ["switch", "-q", "main"], ["merge", "-q", "--no-ff", "-m", "Merge", "feat/basket"]):
        subprocess.run(["git", *a], cwd=repo, env=env, check=True, capture_output=True)
    oid = lambda ref: subprocess.run(["git", "rev-parse", ref], cwd=repo, env=env, check=True, capture_output=True, text=True).stdout.strip()
    basket_merge = oid("main")
    for a in (["switch", "-q", "-c", "feat/coupons"], ["commit", "-q", "--allow-empty", "-m", "coupons"], ["switch", "-q", "main"],
              ["merge", "-q", "--no-ff", "-m", "Merge coupons", "feat/coupons"]):  # a later merge, which isn't PR 39's
        subprocess.run(["git", *a], cwd=repo, env=env, check=True, capture_output=True)

    r = run(GH, ["repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"], repo, env)
    info = json.loads(r.stdout) if r.returncode == 0 else {}
    check("repo view answers", r.returncode == 0, r.stderr)
    check("repo view url is https://host/owner/name", bool(re.fullmatch(r"https://[a-z0-9.-]+/acme/acme-shop", info.get("url", ""))), info)
    check("repo view names the project", info.get("nameWithOwner") == "acme/acme-shop", info)

    host_repo = ["-R", "github.example/acme/acme-shop"]
    r = run(GH, ["pr", "list", *host_repo, "--state", "open", "--json", "number"], repo, env)
    check("pr list -R reads --state after it", r.returncode == 0 and [p["number"] for p in json.loads(r.stdout)] == [42, 41], r.stderr or r.stdout)
    r = run(GH, ["pr", "list", *host_repo, "--state", "open", "--json", "number,headRefOid"], repo, env)
    heads = {p["number"]: p["headRefOid"] for p in json.loads(r.stdout)} if r.returncode == 0 else {}
    check("each open PR's head is its branch's commit", heads == {42: oid("feat/checkout"), 41: oid("fix/tax-rounding")}, heads)
    r = run(GH, ["pr", "list", *host_repo, "--state", "merged", "--limit", "100", "--json", "number,title,mergeCommit"], repo, env)
    merged = json.loads(r.stdout) if r.returncode == 0 else []
    check("the merged PR names its own branch's merge on main, not a later one", [(p["number"], p.get("mergeCommit", {}).get("oid")) for p in merged] == [(39, basket_merge)], merged)
    r = run(GH, ["pr", "view", "42", *host_repo, "--json", "number"], repo, env)
    check("pr view 42 -R", r.returncode == 0 and json.loads(r.stdout)["number"] == 42, r.stderr or r.stdout)
    r = run(GH, ["pr", "view", "42", *host_repo, "--json", "commits"], repo, env)
    check("pr view commits -R", r.returncode == 0 and "commits" in json.loads(r.stdout), r.stderr or r.stdout)
    health = {}
    for n in ("42", "41"):
        r = run(GH, ["pr", "view", *host_repo, n, "--json", "headRefOid,mergeable,statusCheckRollup"], repo, env)
        health[n] = json.loads(r.stdout) if r.returncode == 0 else r.stderr
    check("pr view checks: 42's passed; 41's failed, and it conflicts", [(h.get("mergeable"), [c.get("conclusion") for c in h.get("statusCheckRollup", [])], bool(h.get("headRefOid")))
          for h in health.values() if isinstance(h, dict)] == [("MERGEABLE", ["SUCCESS"], True), ("CONFLICTING", ["FAILURE"], True)], health)
    r = run(GH, ["api", "--hostname", "github.example", "graphql", "-f", "query=x"], repo, env)
    check("api --hostname graphql", r.returncode == 0 and "reviewThreads" in r.stdout, r.stderr or r.stdout)
    r = run(GH, ["api", "--hostname", "github.example", "repos/acme/acme-shop/contents/x?ref=main"], repo, env)
    check("api --hostname contents reaches git, not 'not in the demo'", "not in the demo" not in r.stderr, r.stderr)
    r = run(GH, ["issue", "list"], repo, env)
    check("anything else is refused", r.returncode == 1 and "not in the demo" in r.stderr, r.stderr)

    for args in (["repo", "view", "-F", "json"], ["api", "--hostname", "gitlab.example", "projects/1"], []):
        r = run(GLAB, args, repo, env)
        check(f"glab {' '.join(args)!r} refuses", r.returncode == 1 and r.stdout == "" and "not a GitLab project" in r.stderr, (r.returncode, r.stdout, r.stderr))

with open(os.path.join(HERE, "world.py"), encoding="utf-8") as f:
    world = f.read()
check("world.py installs glab beside gh", '"glab"' in world and "glab.py" in world)
check("world.py gives the shells a made-up prompt", ".zshrc" in world and "PS1" in world)
check("world.py's Git never starts background maintenance", "maintenance.auto=false" in world and "gc.auto=0" in world)
check("world.py gives the Git log a merge fixed by hand, tags and an agent's commit",
      '"merge", "-q", "--no-ff", "feat/basket"' in world and '"tag", "-a"' in world and "Co-authored-by: Claude" in world)
check("world.py has a repo with no remote", '"notes": notes' in world)
sys.exit(1 if fails else 0)
