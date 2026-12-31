#!/usr/bin/env python3
"""The demo's own copy of Emergence, changed only so a screenshot can be set up: patch.py <clone> <app home>. Usage reads
made-up sessions, Usage's tab, Jump's words, the Agents view, its open rows and the opened step come from shared values the driver sets, and the driver
sits in the layout. Never run on a real clone."""
import json
import sys

clone, app = sys.argv[1:]
if "emdemo" not in clone or "emdemo" not in app:
    sys.exit("patch.py changes only the demo's clone")


def sub(name, a, b):
    path = f"{clone}/mods/{name}"
    with open(path) as f:
        s = f.read()
    if s.count(a) != 1:
        sys.exit(f"{name} has changed: {a[:70]!r} is there {s.count(a)} times")
    with open(path, "w") as f:
        f.write(s.replace(a, b))


cat = 'await exec("cat", [`${appHome()}/data/usage/demo-%s.json`])'
sub("usage/main.js", 'await exec("python3", [`${appHome()}/mods/usage/scan.py`, ...(light ? ["--quick"] : [])], { timeout: 600000 })', cat % "sessions")
sub("usage/main.js", 'await exec("python3", [`${appHome()}/mods/usage/output.py`, String(addDays(Date.now(), -365)), ...repos], { timeout: 180000 })', cat % "output")
sub("usage/main.js", 'await exec("python3", [`${appHome()}/mods/usage/outcomes.py`], { timeout: 600000 })', cat % "outcomes")
sub("usage/main.js", 'await exec("python3", [`${appHome()}/mods/usage/ci.py`], { timeout: 600000 })', cat % "ci")
sub("usage/main.js", "  render(cx) {\n", '  render(cx) {\n    if (shared("demo.usage")) { this.tab = shared("demo.usage"); this.range = 90; }\n')
box = '    this.input = InputState.new({ placeholder: "An agent, branch, commit or drawing" });\n'
sub("jump/main.js", box, box + '    if (shared("demo.jump")) this.input.set_value(shared("demo.jump"));\n')
detail = "    if (this.detail) return this.detail.render(cx);\n"
sub("agent-graph/main.js", "    const tree = fold(whole, ", '    if (shared("demo.unfold")) this.folds = Object.fromEntries(foldables(whole).map((id) => [id, false]));\n    const tree = fold(whole, ')
sub("agent-graph/main.js", detail, detail + '    if (shared("demo.view")) this.pick = shared("demo.view");\n    if (shared("demo.open") && this.kin && this.demoOpen !== shared("demo.open") + shared("demo.tab")) { this.demoOpen = shared("demo.open") + shared("demo.tab"); cx.timer.after(1, (cx) => { const n = [...this.kin.values()].flat().find((k) => k.id.endsWith(shared("demo.open"))); if (n) this.openDock(n, cx, shared("demo.tab")); cx.notify(); }); }\n')
sub("agent-graph/detail.js", "if (out?.detail) { this.d = out.detail;", '''if (out?.detail && shared("demo.step") && !this.demoed) {
          const f = (out.detail.steps ?? []).find((x) => x.ok === false);
          if (f) { this.demoed = true; this.d = out.detail; this.sel = { ...this.sel, steps: f.call }; }
        }
        if (out?.detail) { this.d = out.detail;''')
with open(f"{clone}/mods/agent-graph/detail.js") as f:
    line = next(x for x in f if x.rstrip().endswith('from "herdr";'))
if " shared" not in line:
    sub("agent-graph/detail.js", line, line.replace(" } from", ", shared } from"))


def find(n, i):
    return n if n.get("id") == i else next((r for c in n.get("children", []) if (r := find(c, i))), None)


path = f"{clone}/layouts/emergence.json"
with open(path) as f:
    layout = json.load(f)
find(layout, "work")["children"].append({"id": "demo-driver", "type": "block", "content": {"mod": "demo-driver"}, "size": {"px": 0}})
with open(path, "w") as f:
    json.dump(layout, f, indent=2)

# An ⓘ's card, open without a press: ["shared", "demo.info", "<its id>"].
for mod in ("status-plus", "port-card", "usage", "agent-graph"):
    sub(f"{mod}/info-dot.js", 'from "gpui-base";\n', 'from "gpui-base";\nimport { shared } from "herdr";\n')
    sub(f"{mod}/info-dot.js", ".open(open)", '.open(open || shared("demo.info") === id)')
