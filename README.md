# Emergence

**Run many coding agents at once without losing track of them.** Emergence is a [Herdr](https://herdr.dev) layout that
shows which agent needs you, what each one did and what it cost, and lets you question and review their work without
leaving Herdr.

![Every agent and its sub-agents, with their status, tool calls and cost](docs/images/agents.png)

## Install

Tell your Herdr agent:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout by running its install.sh: https://github.com/shoaibkhanz/emergence

Or run it yourself:

```sh
curl -fsSL https://raw.githubusercontent.com/shoaibkhanz/emergence/main/install.sh | bash
```

It clones to `~/code/emergence` (`EMERGENCE_DIR` moves it), links every mod and its agent skill (into
`~/.claude/skills`), adds the [keys](#keys) and switches to the `emergence` layout (`⌘⇧L` cycles back). Old copies of its mods are moved to
`~/.config/herdr-app/replaced/`. Needs Herdr 0.1.15+, `git`, `python3`; `gh` (or `glab`) for pull requests; Graphviz
(`brew install graphviz`) for agents' Excalidraw drawings. To update later, see [Update](#update-or-remove).

## What it's for

| When | Do this |
|---|---|
| Several agents are running and one is stuck | **⌘⇧I** goes to the [Inbox](#sidebar): every agent waiting on you, newest first |
| A sub-agent says it's done, and you want proof | **⌘⇧A**, then open it: [every step, failure and file it edited](#agents-a) |
| You have a question, but the agent is busy | **⌘⇧S** opens a [side chat](#side-chats-s) that knows its conversation; the agent keeps working |
| An agent's branch or PR is ready | **⌘⇧R** [reviews it](#prs-r), with inline comments, beside the agent's terminal |
| You're choosing a harness, model or skill | **⌘⇧U** compares their [cost, commits and clean runs](#usage-u) on your own work |
| Worktrees are piling up | **⌘E** [jumps](#jump-e) to any of them; **Clean up…** in the [sidebar](#sidebar) ticks the merged ones to delete |
| Something is using a port | [Ports](#sidebar) shows what started it, which agent if it was one, and can stop it |
| It's easier to draw it | **⌘⇧E** opens a [whiteboard](#excalidraw-e) you and your agents both draw on |

## What you get

Screenshots use made-up data.

### Agents (⌘⇧A)

Every agent as repo → worktree (with its PR) → agent → sub-agents, including the ones Claude Code and omp run
in-process. Blocked is red, working amber, done green. Cards show tool calls and cost (≈ is an estimate at API prices),
and each worktree adds up everything under it. Click an agent to jump to it, or a PR to review it. Switch between
**Graph** and **List**, or **Active** and **All**.

![A sub-agent's details: overview and steps](docs/images/subagent-details.png)

Open a sub-agent to see **what it did**:
- **Overview**: its task and result, time, tokens, model and cost, and how many tool calls failed.
- **Steps**: every tool call on a timeline, failures in red. Space shows a step's command and the start of its output.
- **Files**: what it read and edited. Each opens beside the list as it is now: code highlighted, Markdown rendered.

Details refresh while it runs. After its agent ends, they stay for 1 day, 3 days or 1 week (your choice in Settings),
for sessions seen while the Agents panel was open and while their transcripts last (Claude Code keeps about 30 days).

### Side chats (⌘⇧S)

Ask "why did you choose this?" without interrupting the work. A side chat is a second agent that starts with the
first one's conversation as background. Nothing you type there reaches the original.

- **⌘⇧S** goes to the chat of the agent you're on, or starts one. If Side is already showing, it closes the panel.
  **⌘⌥/** always starts a new chat.
- Works with Claude Code, OpenCode, pi and omp (not Codex yet). Claude Code and omp find the exact session; OpenCode
  and pi may have to use the folder's newest.
- It's set up to answer, not edit: Claude Code starts in plan mode, OpenCode uses its plan agent, pi gets only read
  tools, and omp asks before writing.
- Up to six at once. Each one keeps running after you close the panel, until you end it with ✕.

### PRs (⌘⇧R)

![PRs window](docs/images/prs.png)

Review GitHub pull requests and GitLab merge requests, or compare any two branches, including your uncommitted changes.
Diffs are unified or side by side. Comment, reply and resolve inline, tagging comments Statement, Question, Nit, Minor
or Major. Search code and comments with ⌘F, and step through commits with [ ]. Full size keeps the agent's terminal
beside the review.

### Usage (⌘⇧U)

Cost and output across omp, Claude Code, Codex, OpenCode and pi, from this machine's logs and your git history. Drag
across a chart and every number follows. Your logs never leave your machine. Claude Code deletes transcripts after 30
days (`cleanupPeriodDays`), but Usage keeps what it has already read.

<details>
<summary><b>See all six views</b>: Overview, Compare, Harnesses, Output, Rhythm and Skills</summary>

<table>
<tr>
<td width="50%"><img src="docs/images/usage-overview.png" alt="Usage overview"><br><b>Overview.</b> Sessions, cost, agent
commits and clean runs against the period before; the period day by day; where the spend went, by project.</td>
<td width="50%"><img src="docs/images/usage-compare.png" alt="Usage compare"><br><b>Compare.</b> What each harness and
model is best at, by kind of work; above it, clean-run rate, cost per clean run and commits per pair.</td>
</tr>
<tr>
<td><img src="docs/images/usage-harnesses.png" alt="Usage harnesses"><br><b>Harnesses.</b> Tokens, models and effort
per harness over time.</td>
<td><img src="docs/images/usage-output.png" alt="Usage output"><br><b>Output.</b> Commits, lines, PRs, worktrees, and
their cost.</td>
</tr>
<tr>
<td><img src="docs/images/usage-rhythm.png" alt="Usage rhythm"><br><b>Rhythm.</b> When you work, agents at once, run
lengths.</td>
<td><img src="docs/images/usage-skills.png" alt="Usage skills"><br><b>Skills.</b> Each skill against the same
harnesses' sessions without it: commits, cost per commit, median cost, clean runs; by harness and model.</td>
</tr>
</table>

</details>

### Sidebar

<img src="docs/images/sidebar.png" alt="The sidebar at its three sizes" width="400">

- **Spaces**: every worktree under its repo, with ↑/↓ commits and agent status. ← deletes a worktree and → archives
  it (hidden, still on disk); both ask first. Delete keeps the branch, refuses if there are uncommitted changes, and
  warns if the branch has commits nowhere else. ⇧← ticks several. Worktrees with no space open fold into **Other
  worktrees**, where **Clean up…** ticks the merged ones for you.
- **Inbox**: every agent waiting on you, including blocked sub-agents that other agents started. Settle puts one away.
- **Ports**: every server listening on this Mac and what started it. A half-strength icon means probably that agent,
  "Claude ended" means the server outlived its session, and a globe means your network can reach it. Click one to
  open it, go to its agent or stop it (asks first).
- **Working N** opens the graph on what's working. ⌘B and ⌘⌥B resize the sidebar; drag the lines to resize sections.

### Excalidraw (⌘⇧E)

A whiteboard drawn natively by Herdr, with no browser. Ask an agent to "draw how checkout works in Excalidraw" and edit
the result yourself. Drawings are ordinary `.excalidraw` files (up to 8 MB), and shapes copy to and from excalidraw.com.
Drag from a shape's dots to connect it, or hold ⌘ and press an arrow key to add connected copies. **All drawings** (⌘O)
has previews, search and a 30-day Trash. **SVG** and **PNG** export to Downloads.

### Jump (⌘E)

Your last three tabs, then every space and worktree. ⌘E ↵ flips between your last two tabs. Type to filter, type a new
branch name to make a worktree, or type "new" to be asked for one.

### And the rest

- **Library (⌘⇧K)**: every skill in `~/.agents`, `~/.claude`, `~/.codex`, `~/.config/opencode` and the repo, plus
  Claude Code plugins, in one searchable list ([screenshot](docs/images/library.png)).
- **Status bar**: CPU, memory, disk and battery, amber or red when they need attention. Click one to see what each
  agent uses, or how much disk each worktree takes.
- **Settings (⌘⌥,)**: every Emergence switch in one dialog ([screenshot](docs/images/settings.png)).

## Keys

**⌘⇧/** lists them all. They're added without replacing yours, and all but ⌘E work only in the `emergence` layout.
Closing something gives the keyboard back to where it was.

<details>
<summary>Every key</summary>

ctrl-h / ctrl-l move the keyboard between the terminal and the side panel. Jump, the keys list, worktree dialogs and
menus give it back to Spaces, the Inbox or the panel you opened them from; a panel's window or popup gives it back to
the panel.

| Key | Where | What |
|---|---|---|
| ⌘E | everywhere | Jump |
| ⌘⇧/ | layout | every Emergence key (⌘/ is Herdr's) |
| ⌘⌥, | layout | Emergence settings |
| ⌘⇧F · ⌘⇧G · ⌘⇧A · ⌘⇧E · ⌘⇧R · ⌘⇧K · ⌘⇧U · ⌘⇧S | layout | the side panel's tabs, open or close: Files · Changes · Agents · Excalidraw · PRs · Library · Usage · Side (⌘⇧S opens it on the chat with the agent you're on, starting one if it has none; ⌘⌥/ always starts another) |
| ⌘⇧I | layout | keyboard into the Inbox |
| ⌘⇧O | layout | worktrees of this repo |
| ⌘B · ⌘⌥B | layout | sidebar open/fold · one size thinner |
| ↑ ↓ (or j k) · ↵ | sidebar | move · open (h l fold in Spaces) |
| ← → | Spaces | repo: fold · worktree: delete / archive |
| ctrl-j · ctrl-k · ctrl-l | sidebar | down (Spaces → Inbox → Ports → Side chats) · up · back to the terminal (also Esc) |
| ↵ · ← | Ports | the port's card · stop it (asks first) |
| ↑ ↓ · ← → · A · ↵ | Agents | select · fold / unfold · Active or All · open (a sub-agent: its details) |
| ← → · ↑ ↓ · Space · ↵ | sub-agent details | tabs · move · open a step · go to its agent |
| ↑ ↓ · ← → · ↵ · Esc | panels | list · tabs · open · step back, then back to the terminal |
| ⌘F · [ ] · ⌘\\ | PRs | find · previous / next commit · hide / show the pull requests |
| ctrl-h · ctrl-l | side panel · terminal | to the terminal · into the side panel |
| ctrl-h/j/k/l | terminals | between panes ([optional](#optional-ctrl-hjkl-between-panes)) |

Not ⌘⇧J (Homerow's scroll mode); not ⌘⇧B (Blueprint).

</details>

## What it runs

Emergence reads your session logs on your machine. Its mods use the network to look up and review pull requests (`gh`
or `glab`) and to check for updates (`git fetch`). A side chat is another agent, so it sends the conversation to its
model provider, and agents use the network as they normally do.

<details>
<summary>Every command, by panel</summary>

- **Agents**: `git rev-parse` per agent folder; `gh pr list` (or `glab mr list`) per repo each minute;
  `mods/agent-graph/subagents.py` (with an adapter per harness in `adapters/`) reads Claude Code's and omp's session logs for sub-agents, tool calls and cost
  (file paths, short labels and counts only, cached in Herdr's `data/agent-graph/`), and a sub-agent's whole
  transcript only while its details are open (never cached).
- **PRs**: `git` and `gh` (or `glab`, by the repo's remote) in the focused repo; comments go through that forge's API.
- **Side chats**: `mods/side/side.py` finds the agent's session and starts a second agent from it, in a terminal
  `host.py` keeps ready. For Claude Code, pi and omp it writes the conversation to Herdr's `data/side/chats/` (the last
  20 are kept); for OpenCode it forks the session with `opencode api`.
- **Library**: lists the skill folders above and `~/.claude/plugins/installed_plugins.json`.
- **Usage**: `mods/usage/scan.py` reads session logs (counts, models, timestamps, and the `git commit` calls agents
  ran; never prompts), cached in Herdr's `data/usage/`; `output.py` runs `git log` (diffing each commit once), `gh`/`glab` and `git worktree list`.
- **Spaces**: `git rev-parse`, `rev-list`, `worktree list`, `for-each-ref`; delete runs `git worktree remove`.
- **Tab bar**: an hourly `git fetch` of `main` into your clone, for the [Update](#update-or-remove) chip.
- **Excalidraw**: reads and writes drawings in `~/.config/herdr-app/data/excalidraw`; the agent skill runs `dot`.
- **Inbox**: nothing outside Herdr.
- **Status bar**: `ps`, `vm_stat`, `sysctl` every 5 s; `df` and `pmset` each minute. System, while open: the same, plus
  `lsof` once and, on Disk, `git worktree list` and `du -sk` per worktree (kept 5 minutes).
- **Ports**: `lsof` and `ps` every 5 s while the sidebar is open, `git rev-parse --show-toplevel` once per agent
  folder; the card runs `ps` on its one process, and Stop runs `lsof` on it, then `kill` (SIGTERM).

</details>

## Update or remove

**Update**: when `main` has new commits, an **Update** chip appears in the tab bar (it checks at start and then
hourly). Click it: it pulls, relinks new mods and keys, and reloads the layout. It only appears for a clone on `main`
with no commits of its own; otherwise pull yourself and rerun the install command above.

**Remove**: `herdr-app do layout.switch --name main`, delete the links
(`find ~/.config/herdr-app/mods ~/.config/herdr-app/layouts ~/.claude/skills -maxdepth 1 -lname "$HOME/code/emergence/*" -delete`,
with your `EMERGENCE_DIR` if you moved it), then remove the `tabs-plus.*`, `side.chat`, `mod.open:jump`,
`mod.open:emergence-keys`, `mod.open:emergence-settings`, `mod:spaces-plus`, `mod:inbox`, `mod:ports` and
`mod:side-chats` entries from `~/.config/herdr-app/keys.json` and `omp` from `programs.json`, and delete the clone.
Drawings stay in `~/.config/herdr-app/data/excalidraw`, and side chats' conversation copies in
`~/.config/herdr-app/data/side`.

## Optional: ctrl-h/j/k/l between panes

<details>
<summary>Move between panes, (n)vim splits included</summary>

`nav-keys` moves between panes, handing the key to (n)vim where it runs. Bind it (the keys then stop reaching your
shell):

```json
"terminal": { "ctrl-h": "nav-keys.left", "ctrl-j": "nav-keys.down", "ctrl-k": "nav-keys.up", "ctrl-l": "nav-keys.right" }
```

To also leave (n)vim at a split edge, add [herdr-nav-plus](https://github.com/shoaibkhanz/herdr-nav-plus)'s editor
map (`editor/vim.vim` for Vim):

```sh
mkdir -p ~/.config/nvim/after/plugin
curl -fsSL https://raw.githubusercontent.com/shoaibkhanz/herdr-nav-plus/main/editor/nvim.lua \
  -o ~/.config/nvim/after/plugin/herdr_nav.lua
```

</details>

## Develop

Read [`docs/platform-notes.md`](docs/platform-notes.md) first. [`RECIPE.md`](RECIPE.md) describes how every part works.

<details>
<summary>Code map, tests and how changes reach people</summary>

| Path | What |
|---|---|
| `mods/agent-graph`, `pr-review`, `skills`, `usage`, `excalidraw` | the side panels |
| `mods/side`, `side-chats` | side chats beside an agent, and their rows in the sidebar |
| `mods/inbox`, `spaces-plus`, `ports` | the sidebar |
| `mods/port-card` | a port's card |
| `mods/status-plus` | the status bar and its System popup |
| `mods/tabs-plus` | tab bar, panel buttons, tab names, updates |
| `mods/jump` | ⌘E |
| `mods/emergence-keys` | ⌘⇧/ |
| `mods/emergence-settings` | ⌘⌥, |
| `mods/confirm-safe`, `row-menu`, `worktree-sweep` | Cancel-first confirm; right-click menu; bulk worktree delete |
| `mods/nav-keys` | ctrl-h/j/k/l |
| `skills/herdr-excalidraw` | the agent skill for drawing on Excalidraw |
| `layouts/emergence.json` | the layout |
| `RECIPE.md` | how to rebuild it |

`spaces-plus`, `tabs-plus`, `status-plus` and the layout are copies of Herdr 0.1.15's own.

```sh
herdr-app check ~/.config/herdr-app/mods/<name>   # load and render once
(cd mods && bun test)                              # every mod; also python3 mods/usage/test_scan.py,
                                                  # python3 mods/agent-graph/test_subagents.py, python3 mods/side/test_side.py,
                                                  # python3 skills/herdr-excalidraw/test_dot2excalidraw.py
bash install.test.sh                              # the installer and updater, in throwaway homes
ln -s ../../scripts/pre-push .git/hooks/pre-push  # once: tests and herdr-app check on every mod before a push
scripts/verify.sh                                 # all of the above in one go, plus subagents.py's answers vs main's
scripts/verify-live.sh                            # in the Herdr running here: every dialog hands the keyboard back,
                                                  # and draws as the baseline (--record once on main; reloads the layout)
```

Before merging a refactor: on `main`, `scripts/verify.sh --record-golden` and `scripts/verify-live.sh --record`; then on
the branch (its checkout linked, for the live one), both again without the flag. Baselines stay in `.git/verify/`.

Every push to `main` reaches people through the Update chip, so CI (`.github/workflows/check.yml`) runs all of the
above but `herdr-app check` on each push, and `main` is never force-pushed (clones could no longer fast-forward).

Edits need a reload: switch to `main`, then back to `emergence`. Read [`docs/platform-notes.md`](docs/platform-notes.md)
first.

</details>

MIT ([`LICENSE`](LICENSE)). Icons: [Lucide](https://lucide.dev) (ISC); omp's icon is its own (MIT). The Excalidraw mod is coyaSONG's
(MIT), copied from [herdr-orca](https://github.com/VladTemp27/herdr-orca); it bundles Excalidraw (MIT) and Excalifont
(OFL): see [`mods/excalidraw/SOURCE.md`](mods/excalidraw/SOURCE.md).
