# Starting each agent

Every row starts an interactive session with its first task, so it stays watchable and can take another turn. Never use
a print or one-shot mode (`-p`, `--print`, `exec`): a worker must stay steerable. Put these after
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

## Prompts on first launch

- A folder an agent hasn't seen before often shows a trust dialog first: status `blocked` right after launch.
- Codex and Claude Code ask before commands their mode doesn't allow.
- Both are the person's to answer (SKILL.md section 7). Read the screen, tell them, wait.

## Reporting back

A read-only worker can't be relied on to run `hc send` or write a file (pi's read-only tools have no shell; Codex's
sandbox and Claude Code's plan mode may block or prompt), so it answers on screen: when `hc wait --children any`
returns with it idle, `hc read <tNN> --lines 120`. An editing worker runs `hc send <tNN> "<text>"` from its shell, as
its brief says; if it finishes without sending, its answer is still on its screen.
