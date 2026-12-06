# Starting each agent

Every row starts an interactive session with its first task, so the worker stays watchable and can take another turn
(a print or one-shot mode such as `-p` or `exec` ends after one answer). Put these after
`hc run --bg --name … --label …`. Check flags with the agent's `--help` if a launch exits at once (Herdr shows a toast
with its last lines).

| Agent | Start with a task | Read-only | Notes |
|---|---|---|---|
| Claude Code | `claude "<brief>"` | `--permission-mode plan` | Plan mode steers it to write a plan file and end with ExitPlanMode, an approval prompt for the person. Add to a read-only brief: "Don't write a plan or call ExitPlanMode." |
| Codex | `codex --no-daemon "<brief>"` | `-s read-only` | `--no-daemon` always: without it Codex's commands run outside Herdr. |
| pi | `pi "<brief>"` | `--tools read,grep,find,ls` | Without `--tools`, pi has bash, edit and write. |
| agy (Antigravity) | `agy -i "<brief>"` | `--mode plan` | `-i` keeps it interactive after the first prompt. |
| omp | `omp "<brief>"` | none confirmed | `--tools` limits its tools, but `omp --help` doesn't name them. Say read-only in the brief and check `git status` after. |
| OpenCode | `opencode --prompt "<brief>"` | none found | Say read-only in the brief and check `git status` after. |

## Editing workers

A worker that edits gets its own checkout, never yours or another worker's: `git worktree add <path> -b <branch>` (Herdr's
default place is `~/.herdr/worktrees/<repo>/<branch>`), then `--cwd <path>` on `hc run`. Name the files it may touch in
the brief. Starting an editing worker needs the person's go-ahead first.
