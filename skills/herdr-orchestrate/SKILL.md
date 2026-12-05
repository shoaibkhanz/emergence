---
name: herdr-orchestrate
description: Use when running inside the Herdr desktop app (HC_TERMINAL_ID is set) and the person asks you to start, open or run other coding agents (Claude Code, Codex, pi, agy, omp, OpenCode) beside you or in the background, hand them tasks, wait for them, or collect what they found. Not for the older `herdr` terminal multiplexer (HERDR_ENV).
---

# Orchestrating agents in Herdr

**The person's own way comes first.** If their instructions (CLAUDE.md, AGENTS.md) or another skill they use say how
to run agents, follow that, and use this skill only for what it leaves out.

You are the **lead**; the agents you start are **workers**. Herdr's own guides are the authority for exact syntax:
`hc --skill` (start, message, wait, read) and `herdr-app --skill` (what the person sees). Read them when a command here
isn't enough. This skill adds the choices they don't make.

## 1. Check, then pick the agents

`echo "$HC_TERMINAL_ID"` must print an address (`t12`). Empty: you aren't in the Herdr desktop app; say so and stop.

```sh
for a in claude codex pi agy omp opencode; do command -v "$a" >/dev/null && echo "$a"; done
```

- The request names the agents ("have Codex review it"): use those.
- Only one agent is installed: use it. Several Claude Code workers are a fine orchestration.
- Several installed and none named: list what you found and **ask which to use** before starting anything. Their
  answer holds for the rest of the conversation.

How to start each one with a task, and how to make it read-only: [references/launching.md](references/launching.md).

## 2. Where workers go

Workers are your children: you can wait on them, and they end when you end. They never take the person's focus.

**One new tab for each job, every worker a pane in it**, however many there are, unless the person says otherwise:
"beside you" means your own tab (`TAB=$MYTAB`); "quietly" or "in the background" means no labels at all. Don't ask
about layout. Your space and tab:

```sh
read -r SPACE MYTAB < <(hc get "$HC_TERMINAL_ID" | python3 -c 'import json,sys; l=json.load(sys.stdin)["labels"]; print(l["herdr.space"], l["herdr.tab"])')
```

## 3. Brief each worker

Put the whole task in the launch: a message sent to a booting agent can be lost. Every brief has:

```text
<the task, with exact files or questions>. Scope: <read-only | edit only <paths>>. Don't start other agents.
```

and then, by scope:
- **Read-only:** "End with your full answer on screen, and write no files." Its read-only flag (launching.md) blocks
  writing and often `hc send`, so you read the answer from its screen once it goes idle.
- **Editing:** "Put anything long in <file> and send its path. When done or stuck, run: hc send t12 '<result>'",
  with your own address (`$HC_TERMINAL_ID`) written in place of `t12`: a worker reading "your address" sends to itself.

Enforce read-only with the agent's own flag (launching.md), not only the words.

## 4. Launch

```sh
JOB=review; TAB="tb-$JOB-$RANDOM"   # a new id makes a new tab; every worker given it shares it
hc run --bg --name "$JOB-codex" --label herdr.space="$SPACE" --label herdr.tab="$TAB" \
  codex --no-daemon -s read-only "<brief>"
```

- A few seconds after launch, `hc read <tNN> --lines 30` each worker: a first launch in a folder often stops at a
  trust dialog, and Codex's shows no `blocked` status. That dialog is the person's (section 7).
- After the last launch: `herdr-app do tab.rename --id "$TAB" --name "$JOB"` (if it fails, once more after your next
  wait), and name each pane
  `herdr-app do pane.rename --pane "adopt:p:<tNN>" --name "$JOB-codex"`.
- Address workers by the `tNN` the reply gives, not by name.
- Several workers, editing ones, and collecting results: [references/fan-out.md](references/fan-out.md).

## 5. Tell the person

One line: the tab's name, what each worker is doing, that ⌘⇧I lists any agent that needs them, and that closing the tab
(or ending you) ends the workers.

## 6. Wait, then read

```sh
hc wait --children any    # the next worker's news; --children all when you need every one
hc read <tNN> --lines 120
```

One wait per tool call, never sleep or loop. `reason: timeout` is a check-in: wait again. A worker's
`<hc from="tNN">` report is its claim, not proof: read its screen or file before you repeat it.

## 7. Prompts belong to the person

A worker showing `blocked`, or a dialog on its screen whatever its status, is asking a person: a folder-trust dialog, a permission, a question. **Never answer it
yourself** (no `hc keys`, `hc send`, or `--force` into it) and never launch with flags that skip prompts
(`--dangerously-skip-permissions`, `bypassPermissions`, `-a never`, `--yolo`). Read the screen, tell the person which
tab and what it asks, and wait for their answer. Press the key only after they say so.

| Thought | Reality |
|---|---|
| "It's only the folder-trust dialog" | Trusting a folder lets the agent read and run there. That's theirs to decide. |
| "It's a safe edit inside the scope I gave" | The worker asked because its rules weren't sure. The person decides. |
| "Skipping prompts keeps the run from stalling" | It removes the person's check. A stall costs minutes; a wrong approval can't be undone. |
| "They're busy, I'll unblock it" | Tell them. ⌘⇧I shows it the moment they look. |

## 8. Verify, report, clean up

- Before reporting: read each worker's result yourself; for read-only work check `git status` is unchanged; rerun a
  test a worker says passes.
- Report per worker: what it found, in a few lines, with the file path for anything long.
- Clean up only what you started, and ask before closing a visible tab: `herdr-app do tab.close --id "$TAB"`, or
  `hc kill <tNN>; hc rm <tNN>` for a background one.

## Common mistakes

| Mistake | Fix |
|---|---|
| `herdr-app do pane.split` / `tab.new` for workers | Those terminals aren't your children: you can't wait on them. Use `hc run --bg` with labels. |
| Codex without `--no-daemon` | Its commands run outside Herdr. Always add it. |
| Waiting on workers one by one, in a fixed order | `hc wait --children any` returns whichever finishes next. |
| Sending the task after launch | Put it in `hc run`. |
| Saying "done" from the launch or a worker's one-liner | Read the screen or file first. |
| Workers in the tab where the person is working | One new tab per job, unless they said "beside you" (section 2). |
| The `herdr` CLI or skill | That's the terminal multiplexer. Here it's `hc` and `herdr-app`. |
