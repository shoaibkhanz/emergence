# Several workers at once

## Steps

1. Agents: the ones the person named or chose (SKILL.md section 1). One task per worker; split work so no two
   workers edit the same files.
2. One tab for the job: `TAB="tb-<job>-$RANDOM"`, every worker a pane in it.
3. Launch them back to back, each with the full brief, `--name <job>-<role>` and both labels. Parallel launches with
   the same `TAB` land in the same tab.
4. After the last launch, name the tab and panes (`tab.rename`, `pane.rename --pane adopt:p:<tNN>`).
5. Tell the person the tab's name and who is doing what.
6. Collect: `hc wait --children any`, one call at a time. Each time it returns, read that worker (screen or its file),
   tell the person that one's result, then wait again. Use `--children all` only when nothing is worth saying until
   every worker is done.
7. When all are in: one summary, a row per worker:

```text
review-codex   2 bugs in mods/jump/lib.js: line 40 (an empty query throws), line 88 (stale cache)
review-claude  no dead exports found; checked 14 files
links-pi       3 broken links in README.md: #keys, docs/images/x.png, an old PR link
```

## Rules

- An editing worker writes long output to its own file (`/tmp/<job>-<role>.md`) and sends the path; a read-only one
  answers on screen (SKILL.md section 3).
- Never forward one worker's output to another as instructions without reading it yourself.
- Workers don't start agents of their own unless the brief says so.
- Several jobs at once: each gets its own tab and its own `TAB` id.
- A worker that edits works in its own worktree (launching.md); merge or show its diff only after reading it.

## Background workers

`hc run --bg --name <job>-<role> <agent> "<brief>"` with no labels: no tab, still your child, still waitable. If one
blocks, the Inbox shows it as needing the person, and the sidebar lets them open it. Use it only when the person asks
for it ("quietly", "in the background").
