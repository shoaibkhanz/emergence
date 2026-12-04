# Emergence

**Run many coding agents at once without losing track of them.** Emergence is a [Herdr](https://herdr.dev) layout that
shows which agent needs you, what each one did and what it cost, and lets you question and review their work without
leaving Herdr.

![Many agents. One clear picture. Emergence in Herdr, over an engraved map whose dotted trail leads to the Inbox, with its top row of icons named: Files, Git, Agents, Side chats, Excalidraw, Library, Usage, Shortcuts and Settings](preview.png)

![Twelve parts of Emergence: the Inbox, agent graph, sub-agent steps, Jump, side chats, the Git panel, usage, harness comparison, CPU by agent, Excalidraw, the skills library and settings](docs/images/overview.png)

## Install

Tell your Herdr agent:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout by running its install.sh: https://github.com/shoaibkhanz/emergence

Or run it yourself:

```sh
curl -fsSL https://raw.githubusercontent.com/shoaibkhanz/emergence/main/install.sh | bash
```

It clones to `~/code/emergence` (`EMERGENCE_DIR` moves it), links every mod, its optional theme and its agent skill (into
`~/.claude/skills`), adds the [keys](#keys) and switches to the `emergence` layout (`⌘⇧L` cycles back). Old copies of its mods are moved to
`~/.config/herdr-app/replaced/`. Needs Herdr 0.1.15+, `git`, `python3`; `gh` (or `glab`) for pull requests; Graphviz
(`brew install graphviz`) for agents' Excalidraw drawings. To update later, see [Update](#update-or-remove).

## What it's for

| When | Do this |
|---|---|
| Several agents are running and one is stuck | **⌘⇧I** goes to the [Inbox](#sidebar): every agent waiting on you, newest first |
| A sub-agent says it's done, and you want proof | **⌘⇧A**, then open it: [every step, failure and file it edited](#agents-a) |
| You have a question, but the agent is busy | **⌘⇧S** opens a [side chat](#side-chats-s) that knows its conversation; the agent keeps working |
| An agent's branch or PR is ready | **⌘⇧R** [reviews it](#git-r), with inline comments, beside the agent's terminal |
| You want every agent's branch and worktree in one picture | The [Git log](#git-r) draws them in one tree, uncommitted work included |
| You're choosing a harness, model or skill | **⌘⇧U** compares their [cost, commits and clean runs](#usage-u) on your own work |
| You're juggling tabs, agents and worktrees | **⌘E** [finds any of them](#jump-e) and shows what each agent is on; type "needs you" to see who's waiting |
| Merged worktrees are piling up | **Clean up…** in the [sidebar](#sidebar) ticks them for you to delete |
| Something is using a port | [Ports](#sidebar) shows what started it, which agent if it was one, and can stop it |
| You want to know how a branch stands without opening it | Point at it in the [sidebar](#sidebar): what's not committed or pushed, and whether it would conflict |
| You want the whole window for the work | **⌘B** hides the [sidebar](#sidebar), and the tab bar still says how many agents need you |
| It's easier to draw it | **⌘⇧E** opens a [whiteboard](#excalidraw-e) you and your agents both draw on |

## What you get

Screenshots use made-up data and the optional [Emergence theme](#theme).

### Agents (⌘⇧A)

![Agents panel](docs/images/agents.png)

Every agent as repo → worktree (with its PR) → agent → sub-agents, Claude Code's and omp's in-process ones included.
Blocked in red, working in amber, done in green; **Active | All** at the top right (A): it opens on Active while an
agent works or needs you, else on All. Every card shows its tool calls and cost (⚒ 22 · ≈ $1.44; ≈ is an estimate at
API prices on a subscription), a worktree adds up everything under it, and ✎ counts the files a sub-agent edited.
Finished sub-agents fold into "4 earlier sub-agents"; ← / → or the chevrons fold and unfold any card. **Graph | List**
switches the view. In the list, each Claude Code and omp agent also shows its context: the status bar's meter in small,
and how far it is to compacting (`69%`). Click an agent to jump to it, a PR to review it.

![The Agents list: each agent row shows a small context meter and the percentage to compacting](docs/images/agents-list.png)

<table>
<tr>
<td width="50%"><img src="docs/images/subagent-overview.png" alt="A sub-agent's overview"><br><b>Overview.</b> Its task, result, time, tokens and cost.</td>
<td width="50%"><img src="docs/images/subagent-steps.png" alt="A sub-agent's steps, with a failed test"><br><b>Steps.</b> Every call, with the failure and its output.</td>
</tr>
</table>

![A sub-agent's files: the one it edited, as it is now](docs/images/subagent-files.png)

Click a sub-agent (or ↵) for **what it did**:
- **Overview**: tool calls (and how many failed), how long it ran, tokens and model, cost, the kinds of work it did, its task and its result.
- **Steps**: every tool call on a timeline with how long it took, failures in red. Runs of the same kind fold, and Space opens one to show its command and the start of its output.
- **Files**: what it edited (uncommitted marked) and what it read. The selected file shows beside the list as it is
  now, as in the Git panel's diffs: code highlighted with line numbers, Markdown rendered. ↑/↓ or a click switches file.

It refreshes every 5 s while the sub-agent runs; **Go to agent** (↵) jumps to the agent that started it. Transcripts
are read when you open them and never stored; Claude Code keeps them about 30 days. When an agent ends, its sub-agents
stay under an **· ended** card where it worked, details and all, for Settings' Sub-agent history (1 day, 3 days or
1 week). The graph remembers each agent's session while the Agents panel is open.

### Jump (⌘E)

One key to every tab, agent and worktree, from anywhere in Herdr, even outside the `emergence` layout.

![Jump: recent tabs, then every space with its agents and worktrees](docs/images/jump.png)

- **Go back**: ⌘E ↵ returns to the tab you were last on, and again brings you back. Your last three tabs are at the top.
- **See what's happening**: below them is every space, as the sidebar nests them, with its tabs. Each agent shows what
  it's on and how long it's been in its state: "working 12m", "needs you 3m".
- **Find anything**: type part of a name, branch, agent or what it's on. Type **needs you** to see only the agents
  waiting for you, under their spaces:

  ![Jump filtered to "needs you"](docs/images/jump-needs-you.png)
- **Open a worktree**: worktrees with no space open are listed under their repo, and ↵ opens one. Archived ones show up
  as you type.
- **Start a worktree**: type a branch name that isn't in use, or type "new" to be asked for one.

↑/↓ moves and Esc closes it. Unnamed tabs follow their branch, so they're easy to find.

### Side chats (⌘⇧S)

Ask "why did you choose this?" without interrupting the work. A side chat is a second agent that starts with the
first one's conversation as background. Nothing you type there reaches the original.

![A side chat beside the agent it was started from](docs/images/side.png)

- **⌘⇧S** or the **Side** button goes to the chat of the agent you're on, or starts one. If Side is already showing, it closes the panel.
  **⌘⌥/** always starts a new chat.
- Works with Claude Code, OpenCode, pi and omp (not Codex yet). Claude Code and omp find the exact session; OpenCode
  and pi may have to use the folder's newest.
- It's set up to answer, not edit: Claude Code starts in plan mode, OpenCode uses its plan agent, pi gets only read
  tools, and omp asks before writing.
- Up to six at once. Each one keeps running after you close the panel, until you end it with ✕.

### Git (⌘⇧R)

![The Git panel's Pull requests tab, beside the agent's terminal](docs/images/prs.png)

The Git button opens a panel with three tabs, **Changes**, **Git log** and **Pull requests**. It starts on Pull
requests the first time, then on the tab you last used. ⌘⇧R opens it on Pull requests and ⌘⇧G on Changes; each
switches to its tab, or closes the panel if that tab is already showing. The Git log has no key of its own.

**Changes** shows what a worktree hasn't committed: the focused terminal's worktree, or another from the picker at the
top (which also says who's working in each), its changed files, and the picked file's diff with find (⌘F). It's
read-only and works without GitHub or GitLab.

![The Git log: every branch, worktree and tag of the repo in one tree, with a row for each worktree's uncommitted changes](docs/images/git-log.png)

**Git log** draws every branch, remote branch, tag and worktree of that worktree's repo in one tree, newest first:
1,000 commits, then **Load 1,000 more**, up to 10,000. The default branch keeps the first lane, and a merge is a ring.
Each worktree with uncommitted work has a dashed "Uncommitted changes, N files" row on its own commit, with its agent's
state; click it to open Changes there. Labels name branches (a checked-out one with its worktree's icon), remote
branches, tags, open pull requests, the pull request a commit was merged as (GitHub only) and "Not pushed", and a
small robot marks commits an agent co-authored. Filter by **Branch** (worktrees, branches, open pull requests,
remotes and tags), **Author** (or **With an agent**), **Date** and **Path**, or type text or a commit ID and **Go to**;
only the Branch filter keeps the lines. Pick a commit for its message, author and co-authors, the branches that have
it and its changes, with a **Conflicts** view for a merge someone fixed by hand. Copy its ID, open it on
GitHub or GitLab, or compare it with your files; ← and → go to its parent and child. In the panel: under 760 px, one at a
time; above that, the log over the picked commit; from 1,100 px (usually Full size), the picked file in a full-height
column beside the log, with the rest of the commit under it. In its own window (⤢), a list beside the log has the worktrees,
branches, open pull requests, remotes and tags, how far each is behind the default branch, and a mark on a worktree
whose commits would conflict with it. Drag a divider between the columns to resize them; the sizes are kept. It's read-only, works without GitHub or GitLab, and looks for changes every 5 s
while it shows.

On **Pull requests**, the sidebar keeps its two kinds of comparison apart. **Compare two branches**: pick both sides (`branch ▾ vs main ▾`),
your uncommitted changes included when the first is the branch you're on. **Pull requests**: the repo's GitHub PRs
or GitLab merge requests (search, Open · Closed · All), each comparing its own branch with the one it merges into
(`feat/x → main`). Either opens a file tree and unified or side-by-side diffs with inline threads. In the panel: under
760 px, one at a time; from 760 px, the files beside the diff, with the list behind ⌘\\; from 1,040 px, all three.
Side by side needs about 800 px of diff there; narrower (such as the wide Git log's file column at zoom 1.2) stays
unified. Comments carry a tag (Statement · Question · Nit · Minor · Major) that posts as a badge. Find (⌘F) across code and comments, step
through commits with [ ], reply, edit, resolve. Refreshes every 5 s. On GitHub, a PR's header shows whether its checks
passed, failed or are running, and "Conflicts with main" (its base) when it conflicts. Tick a file's **Viewed** box to set it
aside until its changes change; ticks stay on this computer, and the header counts them ("1 of 3 files viewed"). A PR's
row shows the state of the agents working on its branch on this computer (never for a fork's PR). **Show in Git log**
opens the Git log at the PR's head commit, or says the branch isn't on this computer, or is behind the pull request
(fetch it to see the newest commit). **Full size** hides the sidebar and keeps the agent's terminal beside the review.
Press it again, or show the sidebar yourself, to go back, with the sidebar if full size hid it. A review also opens in
its own window.

### Usage (⌘⇧U)

Cost and output across omp, Claude Code, Codex, OpenCode and pi, from their local logs and your git history. Any
period; drag across a chart and every number follows, until you clear the pick (✕ on its chip, top right). **Skills**
shows which of your skills do well across every harness: how often each is used, how its sessions do against the same
harnesses' sessions without it (commits, median cost, clean runs), by harness and model, and by category. Your logs never leave your machine.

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

Only this machine's logs count. Claude Code prunes transcripts after 30 days (`cleanupPeriodDays`); Usage keeps every
session it has read.

### Excalidraw (⌘⇧E)

![A drawing of a checkout, in the side panel](docs/images/excalidraw.png)

A whiteboard in the side panel, drawn natively by Herdr (no browser). Drawings are ordinary `.excalidraw` files, up
to 8 MB (pasted images live inside them); a bigger one says so rather than opening empty. Dark
themes get a black canvas, light themes a white one, with the Agents graph's background and grain underneath.
**All drawings ⌘O** opens the library (previews, search, pin, rename, repos, and a Trash tab that keeps deleted drawings
30 days, with Restore); **Full size** opens the drawing in a big window; **SVG** and **PNG** export it to Downloads as the
canvas shows it (background, pattern and grain, the Excalifont embedded; also `herdr-app do excalidraw.export-svg` /
`export-png`). ⌘C, ⌘X and ⌘V copy and paste shapes, also
to and from excalidraw.com. Drag from the dots on a shape's edges to connect it; hold ⌘ and press an arrow key to
preview connected copies that way (press again for more), then let go or press ↵ to add them; ⌥ and an arrow key moves
to the connected shape. Agents draw on it too, through the `herdr-excalidraw` skill: ask "draw how checkout works in
Excalidraw".

### Library (⌘⇧K)

![Library panel](docs/images/library.png)

Every skill in `~/.agents`, `~/.claude`, `~/.codex`, `~/.config/opencode` and the repo, plus Claude Code plugins, in
one searchable list showing where each lives.

### Sidebar

<img src="docs/images/sidebar.png" alt="The sidebar open, and the window with it hidden: the tab bar has a button to show it, and says 1 needs you" width="650">

While a section has the keyboard, its heading says what the keys do on the selected row: on a worktree, **← delete
→ archive**.

- **Show or hide it all**: ⌘B, or the button in its top row, hides the whole sidebar, so the terminal gets its room.
  Press ⌘B again and it's back at its last width, with the keyboard in Spaces (if Spaces is folded, the keyboard stays
  where it is). Dragging its edge in to under 200 px hides it too. While it's hidden, the tab bar has a button to show
  it, and says "1 needs you" when an agent is stuck. Click that, or press ⌘⇧I, to open the Inbox.
- **Fold a section**: click Spaces, Inbox, Ports or Side chats to fold it down to its heading. Fold Ports while you
  review, say, and Working still shows under it. Folds are remembered, ⌘B doesn't change them, and giving a folded
  section the keyboard opens it. Folding the Inbox always frees its space, even if you've dragged Ports to a set height.
- **Spaces**: every worktree under its repo, with ↑/↓ commits and agent status. A plain icon says whether a row is a repo,
  a worktree or a folder. Agent statuses line up at the end of the rows, and when there isn't much room, the repo and
  branch beside a name give way first. Worktrees with no space open fold into
  **Other worktrees** (→ or ↵ lists them greyed, ↵ opens one); its **Clean up…** opens the bulk delete with the merged ones ticked.
  The bulk delete lists all the worktrees of the repo you open it from, open and archived ones too, and no other repo's.
  On a worktree, ← deletes it (`git worktree remove`; refused with uncommitted changes, any branch kept) and → archives it
  (hidden, still on disk; reopen from ⌘E). Right-click for the same. Both ask first (Cancel selected), then leave
  the keyboard in Spaces. Deleting a clean worktree whose branch has commits nowhere else (not pushed or merged) says
  so in amber; the branch keeps them. If they're on no branch or remote, deleting leaves them behind: it says that, or
  that it couldn't check. ⇧← ticks several worktrees to delete at once. There, Delete skips any with uncommitted
  changes that `git status` shows, a check that failed, or, if detached, commits on no branch or remote, and says how
  many, and why; only the red **Delete all N permanently** (**Delete permanently** for one) can remove those. However
  you delete a worktree, its git-ignored files (such as `.env`) go too, even if it says "clean".
- **Find a space**: point at the Spaces heading for four buttons. **Filter** narrows the list as you type: "tax" finds
  `tax-rounding` and keeps its repo above it, even if that repo is folded. **Show the current space** unfolds what's
  hiding it and scrolls to it. **Expand all** and **Collapse all** open or fold every repo's worktrees. While the filter
  box is open, ←, →, ⇧← and ↵ on **Clean up…** never delete or archive. Right-click and clicking **Clean up…** still
  can, and ← or → just before clicking Filter can still open a dialog. Esc closes the box; ↵ or ↓ goes to the first
  match.
- **See a branch's Git state**: point at a space or worktree in a repo, and a small card opens beside it, so you can
  check its work without opening it. (It isn't shown if there's no room for it beside the sidebar.)
  It shows the branch and "1 to push", or "2 to pull" on the default branch;
  "Not committed: 2 changed, 1 new" or "2 conflicts to fix"; "3 behind main", or "Would conflict with main: 2 files"
  before you try to merge; and what its working agent is on, or the last commit. Red only means a conflict or a possible one;
  only committed work is checked for possible ones. A check, or the read of uncommitted changes, that takes too long is left out. Nothing to
  click: it closes when you leave the row, scroll the list, or after 12 s.

  ![Pointing at a worktree: its branch, 1 to push, 1 changed file, a possible conflict with main, and what its agent is on](docs/images/git-card.png)
- **Inbox**: every agent waiting on you (and how many need an answer, the same number the tab bar shows), newest first, including a blocked sub-agent another agent started (click to
  peek at it); Settle puts one away. ⌘⇧I opens it, even when it's folded or the sidebar is hidden.
- **Ports**: every server listening on this Mac and the agent that started it. One started outside Herdr says by
  what ("Claude app", "Codex in iTerm"); "Claude ended" means the session that started it has ended but the server
  still runs (amber past an hour); a half-strength icon means probably that agent (started in the background, matched
  by folder); a globe means your network can reach it. Click (or ↵) for its card: address, agent, command, uptime, CPU
  and memory, with Open, Go to agent and Stop (asks first, and checks the process still holds the port).
- **Side chats**: each open side chat and its state. Ports and Side chats take no room while they're empty.
- **Show or hide** the Inbox, Ports and Side chats in Settings. With the Inbox hidden, ⌘⇧I goes straight to the first
  agent waiting on you (a hidden sidebar stays hidden); with Ports hidden, nothing checks for servers.
- **Working N**, under Ports: opens the graph on what's working (everything at 0).
- **Sizes**: open, at the width you drag it to (200 to 480 px), or completely hidden (⌘B).
- **Drag the lines** between Spaces, Inbox, Ports and Side chats: a section keeps the size you give it (it scrolls past
  that, with a thin scrollbar); the rest fit their content. Folding a section doesn't lose its size. Settings (⌘⌥,) →
  Dragged sizes off fits them all again.

### Settings (⌘⌥,)

<img src="docs/images/settings.png" alt="Emergence settings" width="400">

Every switch the mods keep, in one dialog, saved as you change it: how far back Agents lists finished sub-agents
(1 day, 3 days or 1 week), what's behind the Agents graph (sparse dots by default; gravity, fading or isometric dots, graph paper, topographic lines, or none), how strongly it shows and how much film grain sits over it, which sidebar sections show (Inbox, Ports, Side chats) and whether they keep the heights you dragged them to, whether every
panel button says its name, whether the status bar shows system stats and the agent's context, side-by-side diffs, the Library's window size, and which harnesses a
side chat (⌘⌥/) opens for.

### Status bar

<table>
<tr>
<td width="33%"><img src="docs/images/system-cpu.png" alt="CPU by agent and process"><br><b>CPU.</b> What each agent is using, then the top processes.</td>
<td width="33%"><img src="docs/images/system-mem.png" alt="Memory by agent and process"><br><b>Memory.</b> The same for memory, with its pressure.</td>
<td width="33%"><img src="docs/images/system-disk.png" alt="Disk space by worktree"><br><b>Disk.</b> The size of every worktree.</td>
</tr>
</table>

CPU, memory, free disk and (on battery) battery, amber or red when high: CPU at 80%, memory under pressure (not just
full: macOS fills it with cache), disk under 10% / 5% free, battery under 20% / 10%. Click one for **System**: what
each agent and the top processes use (click an agent to go to it; a port chip opens that port's card), and on Disk
the size of every worktree of the repos you have open.

Before them, the focused agent's context (Claude Code, omp, Codex, pi). It shows the model as of the last reply
(`Opus 5.5`, from 1,100 px with effort: `Opus 5.5 · high`), else the agent's name. Then a dot meter of the model's
window, with a line where it compacts, and `182k / ~367k`: the tokens of the last request against that point (`of 1M`,
the window, on a wide bar). Claude Code's point is an estimate (`~`). Amber from 80% of the point, red from 95% (amber
only, for an estimate). Click it for the details: the tokens used, large, over a thin bar of the window, a tick where it
compacts, and which setting in which file put it there.

![The right end of the status bar: the model, the context meter with its compaction line, and 254k / ~367k, then CPU, memory and disk](docs/images/status-context.png)

![The context popup: 254k tokens used of about 367k before it compacts, the window bar with its tick, and the setting that put it there](docs/images/context.png)

### Theme

Emergence uses whatever theme you've chosen. Its own, **Emergence** (black, with amber for what needs attention), is
optional: choose it in Herdr's settings, or run `herdr-app do app.theme --name emergence`.

## Keys

Added without replacing yours; all but ⌘E only in the `emergence` layout. ⌘⇧/ (or the tab bar's keyboard button)
lists them all. The keyboard stays where you put it until you move it: closing something gives it back to where it
was (Jump, the keys list, a worktree dialog or menu to Spaces, the Inbox or the panel you opened it from; a panel's
window or popup to the panel), and ctrl-h / ctrl-l move it between the terminal and the side panel.

| Key | Where | What |
|---|---|---|
| ⌘E | everywhere | Jump |
| ⌘⇧/ | layout | every Emergence key (⌘/ is Herdr's) |
| ⌘⌥, | layout | Emergence settings |
| ⌘⇧F · ⌘⇧G · ⌘⇧A · ⌘⇧E · ⌘⇧R · ⌘⇧K · ⌘⇧U · ⌘⇧S | layout | the side panel's tabs, open or close: Files · Git's Changes · Agents · Excalidraw · Git · Library · Usage · Side (⌘⇧R opens Git on Pull requests and ⌘⇧G on Changes, or switches to that tab; ⌘⇧S opens it on the chat with the agent you're on, starting one if it has none; ⌘⌥/ always starts another) |
| ⌘⇧I | layout | keyboard into the Inbox, shown and unfolded first if need be |
| ⌘⇧O | layout | worktrees of this repo |
| ⌘B | layout | hide the sidebar, or show it with the keyboard in Spaces (unless Spaces is folded) |
| ↑ ↓ (or j k) · ↵ | sidebar | move · open (h l fold in Spaces) |
| ← → | Spaces | repo: fold · worktree: delete / archive (neither while its filter box is open) |
| ↵ ↓ · Esc | Spaces' filter box | to the first match · close it |
| ctrl-j · ctrl-k · ctrl-l | sidebar | down (Spaces → Inbox → Ports → Side chats) · up · back to the terminal (also Esc) |
| ↵ · ← | Ports | the port's card · stop it (asks first) |
| ↑ ↓ · ← → · A · ↵ | Agents | select · fold / unfold · Active or All · open (a sub-agent: its details) |
| ← → · ↑ ↓ · Space · ↵ | sub-agent details | tabs · move · open a step · go to its agent |
| ↑ ↓ · ← → · ↵ · Esc | panels | list · tabs · open · step back, then back to the terminal |
| ⌘F · [ ] · ⌘\\ | Git: Pull requests | find · previous / next commit · hide / show the pull requests |
| ↑ ↓ · ← → · ↵ · / or ⌘F | Git: Git log | move · parent / child · open · search |
| ctrl-h · ctrl-l | side panel · terminal | to the terminal · into the side panel |
| ctrl-h/j/k/l | terminals | between panes ([optional](#optional-ctrl-hjkl-between-panes)) |

Not ⌘⇧J (Homerow's scroll mode); not ⌘⇧B (Blueprint).

## What it runs

Emergence reads your session logs on your machine. Its mods use the network to look up and review pull requests (`gh`
or `glab`) and to check for updates (`git fetch`). A side chat is another agent, so it sends the conversation to its
model provider, and agents use the network as they normally do.

- **Agents**: `git rev-parse` per agent folder; `gh pr list` (or `glab mr list`) per repo each minute;
  `mods/agent-graph/subagents.py` (with an adapter per harness in `adapters/`) reads Claude Code's and omp's session logs for sub-agents, tool calls and cost
  (file paths, short labels and counts only, cached in Herdr's `data/agent-graph/`), and a sub-agent's whole
  transcript only while its details are open (never cached). While the list shows, the status bar's `context.py`
  reads each agent's context from those sessions, at most every 10 s (numbers and the model's name only).
- **Git**: Pull requests runs `git` and `gh` (or `glab`, by the repo's remote) in the focused repo; comments go through
  that forge's API. Each load of the PR list also runs `git worktree list` and `for-each-ref` (for agents on PRs and
  Show in Git log), and the open PR's checks are a `gh pr view` at most every 30 s. Changes runs only `git rev-parse` (in the focused terminal's folder), and `git status`, `git diff`
  and `git worktree list` (in the worktree it shows), none of which asks Git to change anything. Git log runs
  `git worktree list`, `rev-parse`, `status`, `remote`, `log`, `rev-list`, `for-each-ref`, `symbolic-ref`, `show`, `diff`
  and `hash-object` in that worktree's repo, and `gh` (or `glab`) for merged and open pull requests. Its window also
  runs `merge-tree` for the conflict marks. That can add unused objects to `.git`, so a pair of commits is
  checked once (it remembers the last 200 pairs).
- **Side chats**: `mods/side/side.py` finds the agent's session and starts a second agent from it, in a terminal
  `host.py` keeps ready. For Claude Code, pi and omp it writes the conversation to Herdr's `data/side/chats/` (the last
  20 are kept); for OpenCode it forks the session with `opencode api`.
- **Library**: lists the skill folders above and `~/.claude/plugins/installed_plugins.json`.
- **Usage**: `mods/usage/scan.py` reads session logs (counts, models, timestamps, and the `git commit` calls agents
  ran; never prompts), cached in Herdr's `data/usage/`; `output.py` runs `git log` (diffing each commit once), `gh`/`glab` and `git worktree list`.
- **Spaces**: `git rev-parse`, `symbolic-ref`, `status`, `rev-list`, `worktree list`, `for-each-ref`; delete and archive
  run `git symbolic-ref`, `status` and `rev-list` before they ask, and delete runs `git worktree remove`. The Git card also runs
  `git status`, `log`, `hash-object` and `merge-tree` for the row you point at. `merge-tree` can add unused objects to `.git`, so a finished
  check isn't repeated for the same pair of commits while the sidebar's loaded (it remembers the last 200 pairs in each
  repo on each machine, for at most 50 of those repos). A conflict takes two runs.
- **Tab bar**: an hourly `git fetch` of `main` into your clone, for the [Update](#update-or-remove) chip.
- **Excalidraw**: reads and writes drawings in `~/.config/herdr-app/data/excalidraw`; the agent skill runs `dot`.
- **Inbox**: nothing outside Herdr.
- **Status bar**: `ps`, `vm_stat`, `sysctl` every 5 s; `df` and `pmset` each minute. Context: `context.py` every 5 s
  and when focus moves, reading at most the last 4 MB of the focused agent's session, two keys of
  `~/.claude/settings.json`, Claude Code's model catalog cache, and omp's `config.yml` and `models.db` (numbers and the
  model's name only). System, while open: the same, plus
  `lsof` once and, on Disk, `git worktree list` and `du -sk` per worktree (kept 5 minutes).
- **Ports**: `lsof` and `ps` every 5 s while the sidebar is open, `git rev-parse --show-toplevel` once per agent
  folder; the card runs `ps` on its one process, and Stop runs `lsof` on it, then `kill` (SIGTERM).

## Update or remove

**Update**: when `main` has new commits, an **Update** chip appears in the tab bar (it checks at start and then
hourly). Click it: it pulls, relinks new mods and keys, and reloads the layout. It only appears for a clone on `main`
with no commits of its own; otherwise pull yourself and rerun the install command above.

**Remove**: `herdr-app do layout.switch --name main`, delete the links
(`find ~/.config/herdr-app/mods ~/.config/herdr-app/layouts ~/.config/herdr-app/themes ~/.claude/skills -maxdepth 1 -lname "$HOME/code/emergence/*" -delete`,
with your `EMERGENCE_DIR` if you moved it), then remove the `tabs-plus.*`, `side.chat`, `mod.open:jump`,
`mod.open:emergence-keys`, `mod.open:emergence-settings`, `mod:spaces-plus`, `mod:inbox`, `mod:ports` and
`mod:side-chats` entries from `~/.config/herdr-app/keys.json` and `omp` from `programs.json`, and delete the clone.
Drawings stay in `~/.config/herdr-app/data/excalidraw`, and side chats' conversation copies in
`~/.config/herdr-app/data/side`.

## Optional: ctrl-h/j/k/l between panes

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

## Develop

| Path | What |
|---|---|
| `mods/agent-graph`, `pr-review` (Git), `skills`, `usage`, `excalidraw` | the side panels |
| `mods/side`, `side-chats` | side chats beside an agent, and their rows in the sidebar |
| `mods/inbox`, `spaces-plus`, `ports`, `emergence-brand` | the sidebar, and its top row |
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
| `themes/emergence.json` | the optional theme |
| `dev/demo` | the made-up world the screenshots are taken in (`demo.sh`, then `images.sh` cuts them) |
| `scripts/preview.sh` | try a pull request in the Herdr running here: `on` from its worktree, `off` to go back (see below) |
| `RECIPE.md` | how to rebuild it |
| `docs/implementation-notes.md` | the details `RECIPE.md` links to, kept apart so it stays under the gallery's 64 KB |

`spaces-plus`, `tabs-plus`, `status-plus` and the layout are copies of Herdr 0.1.15's own, and `emergence-brand` is the
top row of its `workspace-chrome`. Code that several mods share is in `shared/`: change it there, then run
`scripts/sync-shared.sh`.

To try a branch or pull request in your own Herdr, make a worktree of it in your clone. **If it has no
`scripts/preview.test.sh`, its `preview.sh` is an older one: don't run it.** Update that branch from one that has the
file first. A preview runs the branch's code, so only use code you trust. Then run `scripts/preview.sh on` there. It
changes links in Herdr's home, and keeps backups (and a layout copy, if it changes the layout link), but never switches
a checkout. When you've finished, run `scripts/preview.sh off` there, **before you switch that worktree's branch, or
delete the worktree or the clone**, and before you merge, update or run `install.sh`.

- If the worktree is gone or on another branch, run `off` from another checkout of the same clone that has
  `scripts/preview.test.sh`. If there isn't one, make a worktree of the previewed branch again (`git worktree add`).
  Never use an older script while a preview is on: its `off` can delete the theme link.
- There's one preview at a time. Use one Herdr home at a time for each clone.
- Close every overlay and floating window first. For `on`, Herdr must also be on `emergence`, with no errors. If one
  won't close, quit Herdr, then run `off`.
- "Partly on" lists what it can't show from the worktree. It isn't an error.
- If `off` says "not put back", it normally left what it names alone, says why, and kept its record. "Previewing a
  worktree" in [`docs/implementation-notes.md`](docs/implementation-notes.md#previewing-a-worktree) covers the common
  cases.
- If the preview replaced your layout link, layout changes you make during it are lost when you turn it off.
- Each `on` can replace the backups in `backups/preview`, in Herdr's home. If the clone was deleted during a preview,
  they may be the only copy of its layout, so copy that folder somewhere else before the next `on`, even if `off`
  worked.

```sh
herdr-app check ~/.config/herdr-app/mods/<name>   # load and render once
(cd mods && bun test)                              # every mod; also python3 mods/usage/test_scan.py,
                                                  # python3 mods/agent-graph/test_subagents.py, python3 mods/side/test_side.py,
                                                  # python3 skills/herdr-excalidraw/test_dot2excalidraw.py
bash install.test.sh                              # the installer and updater, in throwaway homes
ln -s ../../scripts/pre-push .git/hooks/pre-push  # once: tests and herdr-app check on every mod before a push
scripts/verify.sh                                 # all of the above in one go, plus subagents.py's answers vs main's
scripts/verify-live.sh                            # in the Herdr running here: every dialog hands the keyboard back,
                                                  # and draws as the baseline for this window size
                                                  # (--record once per size, on main; reloads the layout)
bash scripts/verify-live.test.sh                  # the live check's image sets, with a stub Herdr (needs ImageMagick)
bash scripts/preview.test.sh                      # preview.sh, in throwaway homes: a few minutes, and verify.sh doesn't run it
                                                  # (CI does, when the script, its test or its workflow changes)
```

Before merging a refactor: on `main`, `scripts/verify.sh --record-golden` and `scripts/verify-live.sh --record`; then on
the branch (its checkout linked, for the live one), both again without the flag. Baselines stay in `.git/verify/`.

Every push to `main` reaches people through the Update chip, so CI (`.github/workflows/check.yml`) runs all of the above
on each push, except `herdr-app check`, `preview.test.sh`, the live check and its tests, and the sub-agent comparison
with `main`, and `main` is never force-pushed (clones could no longer fast-forward).

Edits need a reload: switch to `main`, then back to `emergence`. Read [`docs/platform-notes.md`](docs/platform-notes.md)
first.

MIT ([`LICENSE`](LICENSE)). Icons: [Lucide](https://lucide.dev) (ISC; MIT for those from Feather); omp's icon is its own (MIT). The Excalidraw mod is coyaSONG's
(MIT), copied from [herdr-orca](https://github.com/VladTemp27/herdr-orca); it bundles Excalidraw (MIT) and Excalifont
(OFL): see [`mods/excalidraw/SOURCE.md`](mods/excalidraw/SOURCE.md).
