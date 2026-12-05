# When something goes wrong

| What you see | What it means | Do |
|---|---|---|
| No status, or idle, and no progress | Often a trust dialog: Codex's shows no `blocked` | `hc read <tNN> --lines 30`. A dialog is the person's (SKILL.md section 7). The agent at its input with no task on screen: `hc send <tNN> "<same brief>"`, once. |
| Status `blocked` | A person is needed: trust, permission or a question | Read the screen, tell the person the tab and the question, wait for their answer. `send` refuses while blocked; never `--force` it. |
| Status `error` | The agent hit an error | Read why. Fix the brief or flags and send, or kill it and start again; tell the person if it repeats. |
| `reason: timeout` from a wait | A check-in, nothing failed | Wait again in a new tool call. After a few with no change, `hc read` to see progress and tell the person it's still going. |
| `reason: message` from a wait | A worker sent you something | End the tool call; the message arrives as your next input. |
| A toast, and the worker is gone within seconds | The program exited at launch (bad flag, not logged in) | `hc read <tNN>` for its last lines; fix and launch once more, or tell the person. |
| Idle, but no report came | It finished without `hc send` | `hc read <tNN> --lines 120`: the answer is usually on screen. |
| Stuck in a loop | | `hc interrupt <tNN>` stops its turn, not the process; then send a narrower instruction. |
| Workers vanished when you finished | Children end when their lead ends | Start them with `--outlive-parent` only when the person wants them to keep running after you. |

## Cleaning up

- Only what you started. `hc ls` lists the person's other work too.
- Visible tab: ask, then `herdr-app do tab.close --id <tab>` (ends every worker in it).
- Background worker: `hc kill <tNN>`, then `hc rm <tNN>` once you have its result.
- Never `hc server stop` or restart: it ends every terminal the person has.
