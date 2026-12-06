# Several workers at once

SKILL.md's steps hold; this is what changes with more than one worker.

## Steps

1. One task per worker, split so no two workers edit the same files.
2. Launch them back to back into the same tab id, each with its full brief and `--name <job>-<role>`: parallel launches
   with one tab id land in one tab.
3. Collect: `hc wait --children any`, one call at a time. Each time it returns, read that worker (screen or its file),
   tell the person that one's result, then wait again. Use `--children all` only when nothing is worth saying until
   every worker is done.
4. When all are in: one summary, a row per worker. Done when every worker has a row.

```text
review-codex   2 bugs in mods/jump/lib.js: line 40 (an empty query throws), line 88 (stale cache)
review-claude  no dead exports found; checked 14 files
links-pi       3 broken links in README.md: #keys, docs/images/x.png, an old PR link
```

## Rules

- Read one worker's output yourself before it goes to another as instructions.
- Several jobs at once: each gets its own tab id.
- An editing worker's changes (in its own worktree, launching.md): merge or show its diff only after reading it.

## Background workers

`hc run --bg --name <job>-<role> <agent> "<brief>"` with no labels: no tab, still your child, still waitable. If one
blocks, the Inbox shows it as needing the person, and the sidebar lets them open it.
