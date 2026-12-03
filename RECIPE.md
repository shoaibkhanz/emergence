# Emergence

A layout for running many coding agents at once. The tab bar gains six side panels: every agent as a graph
(repo → worktree with its PR → agent → sub-agents), an Excalidraw whiteboard, a pull request reviewer, a library of
skills and Claude Code plugins, usage analytics across omp, Claude Code, Codex, OpenCode and pi, and side chats. In the sidebar, an inbox holds a card for each
agent waiting on you and folds working ones away. For herdr-app 0.1.15.

![Emergence](preview.png)

Add it with this repo's `install.sh`, not by copying (a copy never updates): it links the mods to a git clone, which
the tab bar's Update chip keeps current.

## What you see

Left to right, no title bar. Tone and space separate things, not lines: no dividers between sidebar sections, under the
tab bar or over the status bar. The panes and the side panel are cards (radius 12, 1px `border`; the selected pane's is
`input`, the others veiled 0.2). Text is 11, 12 or 13px. `themes/emergence.json` (black, amber) is optional: the layout
sets no theme. In the sidebar:

- **Sidebar** (`chrome`; open or hidden, 268px until it's resized, 200–480):
  - The top row (46px, `emergence-brand`: Herdr's own button only narrows the sidebar): Herdr's logo and name, search,
    and a button that hides the sidebar. On a Mac, its left 76px is clear for the window buttons (14 in full screen).
  - **Spaces** (`spaces-plus`), sized by the inbox (`fitSpaces`) to the height Spaces publishes in
    `shared("spaces.want")`: 31px header, 28px a row, 14px below, plus 36px for an open filter box (its results don't
    change it) and 26px a machine header once there are several. It gives way while the inbox below lacks room for
    its content, but not below half the height the two share, never under 60px and never leaving the inbox under
    90px (folded: 31 and 41); before the inbox has measured, 285px at most. Rows past that scroll.
    - A row: 8px at each end and between parts, a 12px chevron slot (empty without one), a 14px `dim` icon
      (`folder-git-2` a repo, `git-branch` a worktree, else `folder`), the name (150px at most), a note, ↑/↓, "N
      worktrees" if folded, and a 14px status column: a 7px `blocked` dot, the still spinner (`working`), a check
      (`done`) or nothing. A repo's worktrees are 20px further in. The note (`branchNote`: the repo and branch, only
      where they say something new; never main or master) goes first, when it has under 40px, then the name shrinks; the
      count shows whole or not at all; ↑/↓ and the status never shrink. `space.colors` isn't drawn, but is still
      saved for Herdr's picker.
    - Under a repo's first main space: its other spaces' worktrees, then "Other worktrees N", which opens to the rest,
      greyed, and Clean up…. An open worktree is matched by path or branch (git prints `/tmp` where rev-parse prints
      `/private/tmp`). A chevron folds a repo (`localStorage` `spaces.folded`).
    - **Tools** (`tools.js`, methods added to the view): with the pointer on the header or the filter box open, four
      26px buttons replace the key hint. Filter opens and closes a 30px box. It lists the rows whose name (a worktree
      with no space: its label) has the text, any case, under their repo, or "No spaces match."; it looks past repo and
      machine folds and changes none. Show the current space unfolds only what hides it. Expand all and Collapse all
      change only repos' folds. All but Collapse all open a folded Spaces; Show and Collapse all close the box.
    - **The Git card** (`hover.js`, `card.js`; its words and reads: `git-hover.js`, `shared/git-read.js`): 400ms after
      the pointer reaches a space or worktree in a repo, and once its facts are in, a 300px card opens 24px to its right,
      past the sidebar's edge, if that leaves 8px of the window. At most four lines, in order: the branch, with "1 to
      push" or else, on the default branch, "2 to pull"; "2 conflicts to fix", "Not committed: 2 changed, 1 new" or
      "Nothing to commit or push" ("Nothing to commit" with commits to push, or if that isn't known); "Would conflict
      with main: 2 files" (not with conflicts to fix), else "3 behind main"; a working agent's task, else the last
      commit and its age. Unknown facts are left out, never "Loading". `blocked` only for a conflict or a possible one.
      No buttons, shortcuts or keyboard. It closes when the pointer leaves the row, or after 12s, never relying on a
      departure being reported. An error checking if it may show ends the hover (in a draw, it leaves out the card).
      At most one read runs here, and one elsewhere. A command gets 5s, except `merge-tree`. Conflicts are checked once
      per pair of commits (unless Git couldn't finish), as that can add objects to `.git`, with a cache per repo per machine: [rules](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-git-card).
  - **Shared by the sections.** Each list scrolls behind a thin bar, shown when the theme says (no `mode`): Herdr's
    `Scrollbar` (no width to set) in a 5px strip that shows about 2px of it and still drags. While a list has the
    keyboard, its header says what the keys do on its row (Spaces `lib.js` `hintOf`, in `key()`'s order). Emergence
    settings hide Inbox, Ports and Side chats (shared `sidebar.off`): Ports then stops polling, and the Inbox draws nothing but still sizes the column
    (`inboxOff`, its block's `min` is 0). Spaces' ctrl-j and Ports' ctrl-k both ask for `inbox.focus`, so each section
    writes `sidebar.keys` when it has the keyboard, and a hidden Inbox passes it on the way it was going (`pastInbox`);
    ⌘⇧I then goes to the next agent. Empty Ports and Side chats take no room, and keep a dragged size for when they have rows.
  - **Folds.** Clicking a section's name (`shared/fold-title.js`) folds it to its header, or opens it: shared
    `sidebar.folds`, `{spaces?, inbox?, ports?, "side-chats"?: true}`, only through `shared/fold.js`, never the old
    `sidebar.folded`. A folded section stays loaded, and draws and asks for its header alone (Spaces 31px, the others
    41; Ports also keeps Working), or its block's `min` if that's more. Its dragged size (shared `sidebar.sized`) waits,
    as Ports' does while the Inbox is folded, so folding the Inbox always frees its space. With no header (no ports or
    an error, no side chats, the Inbox off), the saved fold waits. Folding gives back a keyboard that was there. Every
    way a section takes the keyboard opens it first (`takeKeys`); folded with the keyboard, a row key only opens it.
    Just after folds change, no size is saved as a drag, and a refused ask isn't repeated: [why](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#sidebar-sizes-and-folds).
  - **Inbox** (`inbox`), the rest of the height. Its header is "Inbox N" (12px, `dim`), "N need you" (`blocked`) when any do (`shared/waiting.js` `needYou`, as the tab bar does), and on the right, as plain text,
    the binding of `tabs-plus.attention` (⌘⇧I).
    - Each row is 2 lines on an 8px-radius row: the program mark (14px), the branch (else the folder) in 13px
      `foreground`, and the age or "Needs you" (`blocked`); under it the task (12px `muted`), indented to the text.
    - At the foot, once anything is settled, a "Settled N" shelf.
    - With nothing waiting: a circle-check and "All caught up".
  - **Ports** (`ports`), right under the inbox's cards: "Ports N" header (41px, as the inbox's) and its rows (30px),
    or only Working when there are none (an error takes one 32px line); the slack below; then "Working N ›" (32px, spinner glyph, still), the sidebar's last
    row. The inbox sizes the block (`splitColumn`, with Spaces): what Ports publishes in `shared("ports.want")` (header,
    up to 5 rows, Working; never from a measured size) plus the room under the inbox's cards. Sidebar hidden: no polling.
    - A row: what it is (a 14px `muted` Lucide icon from `kindOf`: app-window web, database, bug debugger, container
      Docker, plug other), `:port` in 13px, the process name (12px `muted`), and on the right a `dim`
      globe when your network can reach it, then who: the owner's program mark (12px; half strength when only
      probable) and its branch (else folder) in Geist 12px `dim`. A server no Herdr terminal owns says who started
      it, never "no agent" (`lib.js` `startedBy` / `byLine`, from its parent chain): an agent CLI on it and the app at
      its top ("Codex in iTerm", "Claude app"; Herdr is never the app), or "Claude ended" (the card: "Started by a Claude session that has ended") when its parent is gone and
      it runs in a Claude scratchpad, else its folder; then "· age", the age in `working` past an hour. An app or agent
      CLI on the chain stops the folder guess too.
      Hover swaps the owner for an Open chip (web servers only).
    - The card (`port-card`, a 560px dialog, 308 high, 338 for an orphan): who started the server, its address (with
      copy) and command, its folder, running time and other ports, then Go to agent / terminal, Stop and Open. Its words
      are decided in `ports/lib.js`; the card only draws. Stop's question states the deciding fact, never a verdict:
      [what it draws](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-port-card).
  - The footer (69px, `workspace-chrome {footer: true}`).
- **Tab bar** (42px, `tabs-plus`, Herdr's tab bar): while the sidebar is hidden, a button to show it (its tooltip names
  the key) and, when any agent is blocked, a `blocked` dot and "1 needs you" / "2 need you" (runs
  `tabs-plus.attention`); the space's tabs (settled ones hidden unless shown), `+`, then
  buttons for Files, Changes, Agents, Git, Library and Usage. When the Emergence clone is behind GitHub's `main`, an
  "Update" chip (`accent` dot and text; "Update failed" in `blocked`) follows; clicking it pulls and reruns
  `install.sh`.
- **Main**: the active tab's panes.
- **Side panel** (368px, 280–4000, hidden until a button opens it; each panel keeps its own width: Agents 620, Git
  860, Library 440, Usage 760): a stack of Files, Changes, `agent-graph`, `pr-review`, `skills`, `usage`, each with
  `{panel: true}`, in a 10px-radius bordered card.
- **Status bar** (28px, `status-plus`, Herdr's `workspace-status` plus this Mac's numbers): left as Herdr's; on the
  right, before the commands hint, CPU (`–` until two samples, then the mean of the last two, 10 s), memory used/total
  (GB), disk free (home volume) and battery (only on battery), each a 13px Lucide icon and 11.8px text, `muted`,
  `working` or `blocked` by level (CPU ≥ 80%; memory pressure warn / critical; disk free < 10% / 5%; battery < 20% /
  10%). Narrow bars drop battery (< 1100px), disk (< 900px), then the memory total (< 760px). A dim "This Mac" leads
  them when the space is on another machine. First, the focused agent's context (Claude Code, omp; `status.context`):
  its name (`dim`), 2 rows × 16 columns of 3px dots (gap 2) for the model's window, cut by a 1px `foreground` line at
  column 16 × point / window (1–15; before it lit by used / point, after it at half opacity), `used / point` and
  from 1100px `of <window>` (`dim`), from `context.py` every 5 s and on a focus change (kept while a panel has focus), amber from 80%, red from 95%;
  Claude's point is an estimate (`~`, amber at most); `–`, dim, says why. See the implementation notes.
  - Click one: **System**, status-plus as a centred 560px dialog (`props: { popup: true, tab }`), with
    CPU, Memory and Disk tabs: each agent's share (click goes to it) and the top processes, or every worktree's size
    (`du -sk`, one at a time, 30 s each, kept 5 minutes in `shared("system.du")`): [details](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-system-popup).
- A 0px `nav-keys` block in the work column.

Colours are theme tokens throughout. The data colours are fixed:
- Harnesses use Okabe–Ito: omp `#56b4e9`, Claude Code `#e69f00`, Codex `#009e73`, OpenCode `#cc79a7`, pi `#f0e442`.
- Effort runs blue→red: low `#3b82f6`, medium `#10b981`, high `#eab308`, xhigh `#f97316`, max `#dc2626`, not recorded
  `#4b5563`.
- Token kinds use Set2: fresh input `#8da0cb`, cache write `#fc8d62`, cache read `#66c2a5`, output `#e78ac3`.

Type is Geist, Herdr's interface font: no mod sets one, as none of Herdr's does. Monospace only for code:
PR review's diff lines and hunk headers, and the Library's code view; everything around them (branches, PR numbers,
file paths, commit hashes, counts) is Geist. Sizes: title 15/600, body 13, a name 13/500, secondary 12
`muted`, labels and section headers 11.5 `dim`, hints and chips 11 `dim`, buttons 12/500. Our icons are drawn at 1.5 on a 24-unit
grid (`mods/icons.test.js`), but for the window buttons, PR review's spinner and Excalidraw's tools.

Dialogs (Emergence's own: confirm-safe, the port card, System, the keys list, settings and Delete worktrees; Jump and
the Library are palettes with their search field as the header) share one frame: `popover`, radius 10, 24px padding,
16px gaps, a 22px title row (15px semibold title, Herdr's "Esc" chip: 11px `dim`, `hover` background, closes on click),
sections headed 11.5px `dim` with their columns named at the same widths as the rows'. Buttons are 32px, 12/500, and
exactly one is filled: the one Enter presses (`solid`; a destructive one `blocked` at 18%), with ↵; ←/→/Tab move the
fill; the others are `raised` with an `input` border, Stop and Delete in `blocked` text. A destructive third choice
(confirm-safe's `extra`) stands apart at the far left in `blocked` text, ← from Cancel, never selected first, with a
`blocked` line under the box saying what it loses. A question or status sits left of the buttons (12 `muted`, two lines
at most; in Delete worktrees above them, at least two lines, `blocked` for a risk, and its buttons wrap), so asking
never changes a dialog's height. A boxed subject is `surface` with a `border`. Widths: 440 (a question), 560 (a
card), 680 (a list or palette). Movable windows (`kind: "window"` with a `key`: drag one anywhere and it opens there next time; each
closes itself on Esc, since Herdr only does that for dialogs), centred the first time, as tall as their content if known
up front, else a fixed height (or a share of the window, as the keys list's 0.9) whose lists scroll inside.
Grouped rows (settings, the keys list) sit in one card per section: `surface`, a 1px `border`, radius 6, the header
6px above it, 18px between sections; rows divided by 1px `border` hairlines (settings: 36px, or 52px with a one-line
12 `muted` about, its whole text on hover) or a `p(4)` card of 28px rows (keys). The keyboard's row has the `hover`
fill, never a ring, and starts on the first row. A switch is `accent` when on, `raised` with an `input` border when off;
a choice is segments in a `raised` track, the chosen one `background`. Keys are 11px chips: `raised`, `input` border,
`foreground`. A list that scrolls keeps an 18px 12 `muted` footer of its keys. `shared/dialog.js` holds the frame
every dialog draws alike: `DIALOG` (pad, gap, title, radius, button), the Esc chip (`escChip(t)` on the dialog's
handle, a click dismisses) and `dialogButton` (filled, destructive, plain), synced into each dialog mod.

## How it behaves

- **Agent states.** Inbox rows: "Needs you" or the age, as above; nothing animates. Graph: the same colours on a
  still dot. A done card turns idle once you look and stays a card until settled.
- **Inbox.**
  - Clicking a card focuses its agent (`agent.focus`).
  - Hovering swaps the age for **Settle** (`tab.settle`). Settled tabs go to the shelf; Herdr brings one back when its
    agent needs you. Clicking a shelf row shows the tab.
  - Sub-agents (started with `hc run --bg`) have no tab, so `agents()` misses them: the inbox adds them from
    `terminals()` (`shared/waiting.js` `subAgents`: live, with a parent, an agent program or a status report). A blocked one gets a
    "Needs you" card that peeks at it (`terminal.peek`); working ones count in "Working N".
  - "Working N" (drawn by `ports`, so it stays the last row) is always there (N may be 0) and opens the Agents panel.
    The panel's header has an Active | All switch with each view's count (Active: all but the idle; All: every
    agent), ← / → while it has the keyboard. However it's opened (Working N, ⌘⇧A, the tab bar) it opens on Active when
    an agent works or needs you, else on All (`agent-graph/lib.js` `openOnActive`), and nothing is remembered. On All, a
    6px dot by the Active count, with the count, takes `t.blocked` when an agent needs you, else `t.working` while one
    works (`activeNudge`); not once you've switched while agents were active, until all is quiet. The graph draws working agents in `t.working` (border and tint)
    as it draws blocked ones in `t.blocked`; a working agent's dot breathes (`.loop("opacity", { from: 0.4, to: 1,
    period: 1600 })`) and Working's spinner turns (`svg(spinner).spin(900)`), the only motion. Both are Herdr's native
    motion, never a timer (AGENTS.md: a timer redraws the whole window), and only while drawn and something works.
  - The graph rings where you are, which `buildTree` (`agent-graph/lib.js`) marks `here`: while Inbox or Spaces has the
    keyboard, its cursor (shared `inbox.cursor` / `spaces.cursor`, null otherwise): an Inbox card marks its agent, a
    space the worktrees its agents work in, an unopened worktree row its own. Otherwise the focused terminal's agent.
    Active only still draws what the sidebar cursor marks, so its ring always has a card.
  - The sidebar's sections keep their own copies of one set of sizes (header 41, row 30, empty line 32, 14 under a
    list; Spaces: header 31, row 28); `mods/sidebar.test.js` fails when the copies disagree. Inbox's height is `inbox/lib.js` `inboxHeight`.
  - The inbox order drives ⌘] / ⌘[ (`setAgentOrder`).
- **Ports.**
  - Every 5 s: `lsof -nP -iTCP -sTCP:LISTEN -Fpcn`, `ps -axo pid=,ppid=,etime=,comm=`, the listeners' folders
    (`lsof -a -d cwd`), and once per agent folder its git top-level. `lib.js` decides the rest (`lib.test.js`).
  - Owner: the first of this computer's terminals on the process's parent chain (shell or agent pid from
    `terminals()`); else, for a process whose parent is gone, the agent whose worktree holds its folder (deepest
    root, then the most recent) or whose Claude Code scratchpad it runs in: "probable". A root of `~` or `/` claims
    nothing. Docker Desktop and OrbStack listeners are "docker" (no Stop: that would stop Docker).
  - Hidden: an agent's own port (the agent itself listening), and a parentless process outside home and the
    temp folders, or an agent binary. One row per server: IPv4 and IPv6 sockets merge, a worker sharing its
    supervisor's port folds into the supervisor (`uvicorn --reload`).
  - The address is where it listens (`localhost` for every interface or both loopbacks, else `127.0.0.1`, `[::1]` or
    the IP). Ports never sends a request to a port (a login callback could take it as its answer): a table of
    database and debugger ports and names decides there's no Open.
  - Stop lives in the card (a mod command carries no arguments): Cancel selected, then `lsof -a -p <pid> -iTCP:<port>`
    must still show the port (else "already stopped", nothing killed), then `kill`, then a check each second for 10 s:
    "Stopped" (it closes), or "Still running" and a notice.
  - Keyboard: ctrl-j from the inbox (`ports.down`; on to Side chats when there are no ports), ↑ ↓, ↵ the card, ← the card
    asking Stop, ctrl-k to the inbox, ctrl-l / Esc back. The card returns the keyboard here on Esc (`emergence.over`).
- **The sidebar, open or hidden (`tabs-plus`, in this layout only)** ([why](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#showing-and-hiding-the-sidebar)).
  - ⌘B (`tabs-plus.rail`, as the top row's and tab bar's buttons) hides or shows it in one press, wherever the keyboard
    is, and never changes a fold. Hiding saves an open width (shared `sidebar.width`), clears `spaces.cursor` and
    `inbox.cursor`, and runs `layout.hide` on the whole `sidebar` column, never `pane.focus`: Herdr gives a section's
    keyboard to the terminal. Showing writes shared `sidebar.shown` (the time), then `emergence.opened` (Spaces, or
    nothing if it's folded), shows the top row, Spaces and the footer, sets the last open width (else 268) and shows the
    column. The named section takes the keyboard once drawn, unless one of our dialogs is open.
  - Under 200px (an old narrow width, or its edge dragged in; `lib.js` `sidebarState`) `render` hides it, once each
    time, without saving that width. An open sidebar's top row and footer are each shown again if hidden. A layout with no `sidebar` is left alone.
  - Hidden, its sections still run but aren't drawn and get no commands: their 250ms checks don't keep asking for redraws
    (`shared/keyboard.js` `sidebarHidden`), Ports stops polling, and `tabs-plus` sets the ⌘] / ⌘[ order when it changes.
    A list drawn after a new `sidebar.shown` forgets what it missed (`decide`).
  - `tabs-plus.hide` and `tabs-plus.show` each do one half, and never ask to move the keyboard (Git's full size).
- **Sidebar keyboard** (`"focusable": true` in both mod.json files, so `pane.go` reaches them too).
  - Spaces: ↑/↓ move an `accent` 1px ring (it stops at both ends; it stays on its row across refreshes, or moves to
    the nearest row above when its row goes), → unfolds and ← folds the repo under it, ↵ selects the space or opens
    the worktree (`space.new {folder, machine}`). Inbox: ↑/↓, ↵ focuses the agent.
  - **While the filter box is open,** whoever has the keyboard, `key()` ignores ←, →, ⇧←, a held ↵ and any ↵ on Clean
    up…, so no key asks to delete or archive; h only goes to a row's repo, l does nothing. Right-click and a click on
    Clean up… still ask. **This depends only on the box being open:** [why](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-spaces-filter).
    (A ← or → pressed just before Filter is clicked can still open its dialog.) The box stops arrows, ↵ and Esc itself;
    other keys reach `key()`, whose first line returns unless the list has the keyboard. In the box, Esc closes it, and
    ↵ or ↓ goes to the first match: no other key moves the keyboard to the list. Any other way of closing it calls the
    input's `blur()` first. `takeKeys` gives the keyboard to an open box, else the list.
  - On a worktree (greyed, or an open space in a linked worktree; not a main checkout: lib.js `actionTarget`), ←
    deletes and → archives, each after `confirm-safe` (Herdr's confirm with Cancel selected: Enter alone cancels;
    a short title, one sentence, the branch (none or unknown: the folder's name) and its path (shortened in the
    middle) in a box, an amber line when a space closes, and a button named for the action, red for Delete; its
    buttons ignore the rest of a double-click, a click counted above 1). Every close gives the keyboard back to Spaces
    if it was there (the Focus rule below; asked by a click from the terminal, it stays there), and after a
    `space.close` Spaces takes it again 300 ms later (the next space's terminal grabs it).
    Delete: `git symbolic-ref -q HEAD` (its branch), then `git status --porcelain` (dirty: a warning toast pointing
    at →, no dialog), then `space.close` if open and `git worktree remove` (no branch is deleted). Archive:
    shared `spaces.archived` (JSON [machine, path] → the space it closed), skipped by `addWorktrees`; reopening it in
    another space drops it from the archive (`reopened`).
    The archive confirm also offers Delete permanently (red, at its left: ← from Cancel, then ↵), dirty or not:
    `space.close` if open, then `git worktree remove --force` (no branch is deleted; the folder's uncommitted changes
    and untracked files go). Its red line counts them from the same `git status --porcelain` (`lib.js` `forceWarn`).
  - ⇧← anywhere in Spaces (or Delete worktrees… on a worktree's right-click) opens `worktree-sweep`,
    a dialog 70% of the window wide listing every linked worktree of the repos Spaces knows (archived ones too; never
    a main checkout, a bare or a prunable one: `lib.js` `sweepItems`), the cursor's ticked. A 32px row: checkbox,
    branch (13/500; its tooltip adds the path), repo · open · archived (12 `dim`), then its uncommitted changes from
    `git status --porcelain` (a 6px `blocked` dot and "3 changes" in `blocked`, else its commits ("1 on no branch") or
    "clean" `dim`; "couldn't check" counts as changed; changes and commits show together; "…" for a check that hasn't
    ended, as in "1 change · …", and never "clean" before both end). ↑/↓ move, Space or a click ticks, ↵ asks once
    both checks of each ticked one end: the line under the list becomes the question ("Delete 3? Delete skips 1: 1 with
    changes.") and the buttons Back (selected), Delete the other N, and far left in red Delete all N permanently (one:
    Delete permanently; ←/→/Tab; as confirm-safe's, ignore a double-click's rest). Delete skips any with changes, a
    failed check or, detached, commits on no branch or remote (`lib.js` `plan`, `choices`). The plan goes back in
    shared `spaces.sweep` and `spaces-plus.sweep` runs it (the dialog is gone by then): `space.close` for open ones,
    then `git worktree remove` one at a time, `--force` only for a changed one on the red choice, dropping removed ones
    from `spaces.archived`; a notice says what went, what was skipped, what git refused (`sweepReport`). Never a branch.
  - Right-click on a worktree opens `row-menu` (Herdr's `menu` has fixed items): Open (greyed) or Rename and Close
    space (open), then Archive worktree… (→), Delete worktree… (←) and Delete worktrees… (⇧←), which run
    `spaces-plus.ask-archive` / `ask-delete` / `ask-sweep`; the target waits in `menuFor`. Main checkouts keep Herdr's space menu.
  - ctrl-j (Spaces → `inbox.focus`), ctrl-k (Inbox → `spaces-plus.focus`), ctrl-l and Esc (`pane.focus` on
    `focused()`). Not `pane.go`: it releases only a keyboard it gave, not one a mod took itself.
    keys.json binds them in `mod:spaces-plus` / `mod:inbox` (`inbox.focus`, `spaces-plus.focus`, `<mod>.back`):
    a binding runs before `on_key_down`, so a global ctrl-j/k/l (`pane.go:*`) would otherwise take them.
  - The ring clears when the keyboard leaves: a 250ms timer compares `is_focused()` with what was drawn.
- **Keys** (`layout:emergence`: only the emergence layout shows tabs-plus; ⌘E is global). ⌘B as above.
  - ⌘⇧A (Agents), ⌘⇧R (Git: on Pull requests, see below), ⌘⇧K (Library) and ⌘⇧U (Usage) toggle the panels.
  - ⌘⇧/ (`mod.open:emergence-keys`, also a keyboard button after the panel buttons) lists every Emergence key: bound
    ones read live from `keys()`, the ones mods handle themselves as written (`emergence-keys/lib.js`). install.sh's
    SHADOWS lets it replace Herdr's global ⌘⇧/ (`app.help`, still on ⌘/).
  - ⌘⌥, (`mod.open:emergence-settings`, also a sliders button after the keyboard one) opens Emergence settings, a
    560×600 dialog of switches grouped by mod, each written at once to the shared value its mod already reads
    (`emergence-settings/lib.js` `sections`): Sidebar's sections (`sidebar.off`) and "Dragged sizes" (off clears
    `sidebar.sized`, not folds), Git "Side by side
    diffs" (`pr-review.split`), Library "Large skill window" (`skills.big`, clearing `skills.wsize` as the window's
    own toggle does), and Side chats a switch per harness (`side.harnesses`, only flipped supported ones saved; the
    names and the supported list come from side's resident copy in `shared("side.supported")`, since mods can't import
    each other). Not installed or no adapter yet reads "not installed" / "coming", no switch. ↑/↓ move an `accent`
    ring, ↵ or space flips, Esc closes. Herdr's Settings (⌘,) has fixed sections (`frame/` is rewritten each start),
    hence our own. Not on it: view state (panel widths, Usage's range and harness chips, folded repos, the graph's card
    positions: each copy's own `localStorage`, out of other mods' reach) and the Agents panel's Active | All (decided
    at each open).
  - ⌘⇧I (not ⌘⇧J: Homerow's scroll mode, system-wide) puts the keyboard in the Inbox (`inbox.focus`,
    which unfolds it); hidden, `tabs-plus` unfolds it and shows the sidebar with the Inbox named. With the Inbox off, it goes to the first agent
    waiting (`inbox.next`; hidden, `tabs-plus` does it itself with `shared/waiting.js`, and the sidebar stays hidden). ↵ there runs
    `agent.focus` then `pane.focus` on that agent's terminal (pane.focus releases the Inbox's keyboard).
  - ⌘⇧O opens Herdr's Open worktree dialog for the focused pane's repo.
  - ⌘E opens Jump.
  - Opening a panel (its ⌘⇧ key or the tab bar) gives it the keyboard: tabs-plus sets `shared("emergence.opened")` and
    the panel focuses itself (clicking one does too). Side's keyboard is its chat's terminal. Its button
    shows the chat last shown, else the first open, and with none leaves the keyboard where it is. Its key (⌘⇧S) goes
    by the agent you're on (`lib.js` `entry`): that agent's chat (`side.tabs` keeps its terminal as `agent`), else one
    from before that was kept, else a new one, started as ⌘⌥/ does and with its checks; where no chat can start (a
    shell, another machine, a harness off or not supported), as the button. Only the key may start one: tabs-plus sends
    it as the command `side.open`, instead of the signal, to Side's resident copy. The signal also reaches a reload's
    new copy, and a panel's `focus` also answers `emergence.back`, so what they run (`enter`) only shows a chat. One rule set does this for every panel and sidebar list:
    `shared/keyboard.js` (+ `keyboard-lib.js`, tested by `bun test shared`), copied by
    `scripts/sync-shared.sh` into every mod that has a file of that name (side and side-chats share `slots.js` this
    way, Skills and agent-graph `code-view.js`, Herdr's readonly code view in one look; CI fails on a stale copy; never edit a copy). A mod makes
    `holder({ id, panel, focus, held, shown })`, calls `tick(cx)` when it renders and `command(c)` with its
    `nextCommand()`s. Panels are `focusable` (pane.go sends them `focus`: ctrl-l from the terminal); a panel that
    focused itself isn't where pane.go starts, so keys.json `mod:<panel>` binds ctrl-h to `tabs-plus.back`. Inside every panel the same arrows: ↑/↓ walk the list (PRs and their
    files, skills, agents), ←/→ walk the tabs along the top, only while ↑/↓ walk that list and no text field has the
    caret (Pull requests: Open, Closed, All, not while a PR's files are open; Library: Skills, Plugins, with an empty search box;
    Usage: Overview to Rhythm, not in its date fields; Agents: Active, All), ↵ opens, Esc steps back and, with nothing
    left to step out of, gives the keyboard back to the terminal (`tabs-plus.back`; the panel stays open). In a
    window or popup Esc closes it.
- **Tab names.** tabs-plus renames an unnamed tab after its first terminal's branch, or its repo (else folder, `~` at
  home) when the branch is main, master, trunk or develop. Names it gave, kept in `shared("tabs.auto")`, follow
  the branch; one you give (`tab.rename`) stays yours.
- **Jump (`mods/jump`, ⌘E, a 680×640 dialog).**
  - Rows (`lib.js` `jumpRows`, tested), 28px, one line each. Untyped, "Recent" first: the last 3 tabs shown
    (`shared("jump.recent")`: tabs-plus puts each focused tab first, 100 kept), not where you are; the first is picked,
    so ⌘E ↵ goes back. Then "Spaces": every space as the sidebar nests them, from `spaces()` (already in the
    sidebar's order: spaces-plus moves them): a repo's main checkout, its worktree spaces under it, then its checkouts
    no space has open (`git worktree list` per repo, read in parallel, newest commit first; past 2, "N worktrees not
    open" and ↵ shows them; archived ones only while typing). A repo no space is in heads its own worktrees.
  - A space with one tab is one row (↵ selects the tab); with more, a row (↵ `space.select`) and its tabs under it.
    A row: mark (program icon, else folder or branch), name, dim branch, what the agent is on, and its state with how
    long ("working 12m", "needs you 3m"). The header counts spaces ("8 spaces", "2 of 8 spaces" while typing).
  - Typing filters on every word: names and branch, agent, title, state words ("needs you"), the folder counting
    least. Matches keep their parents (dimmed) and a matching space keeps all it holds; groups go by best match (a word
    starting a name first), else sidebar order; nothing reorders inside a group. A single branch-like word no checkout
    has adds "New worktree <name>" (Herdr's worktree dialog, action `new`), when the tab you're on is in a repo. That
    dialog makes a branch it's given at once, so "new" (up to "new worktree") adds "New worktree…" instead, which
    gives none and the dialog asks. Either row is last, and picked only when nothing else matches.
  - The highlight is the row's key (`rowKey`), so worktrees arriving late don't move it; ↑/↓ (`step`) pass the section
    labels. ↵ goes (a worktree opens with `space.new`), Esc leaves.
- **Agents panel.**
  - Cards for repos (15px semibold), worktrees (branch, ahead/behind, a PR chip) and agents (program
    icon, title without harness marks, state).
  - Click an agent to jump to it, a PR chip to open it in Pull requests, a repo to list its worktrees.
  - Drag a card to move it, empty space to pan; R resets the layout.
  - The wheel zooms, a trackpad scroll pans, ⌘-scroll zooms. The − / % / + control sits bottom-right, and the % fits.
  - A narrow panel shows the same tree as a list (indented rows, the same numbers, ▸/▾ to fold).
  - Keys: ↑/↓ select a card (worktrees and history cards too), ←/→ fold / open the selected one, A switches Active |
    All, ↵ focuses an agent (on a worktree or history card: folds it), F fits, R resets.
  - In-process sub-agents (Claude Code's Task/Agent, omp's `task`; Herdr sees only terminals, so these come from their
    logs through `subagents.py`) are cards under their agent, beside `hc run` ones, in both views (Active never drops
    one by itself, and a finished one never keeps its agent there). Running ones stand alone; the
    session's finished ones sit under one history card per agent, "12 earlier sub-agents" with their calls and
    cost, folded by default; opened, their cards newest first. Only those finished within Emergence settings' Sub-agent
    history (1 day, 3 days or 1 week, the default and most; `lib.js`
    `historySince`); the panel says it reads that (shared `agent-graph.historyOffered`), which shows the row. The card: the task's title; its state line
    "Working · <what it's doing now>" (a Bash call's description, omp's intent, else "Edit <file>") or "Finished 4m";
    "✎ N" edited files and its metrics in the dim slot. Hovering lists the files; the list view lists them under its row, worktree-relative, newest first, with a dot on those
    still uncommitted. A click (or ↵) opens its details (`detail.js`, the mod's own dialog: 680 × 0.9): title and state,
    type · "from <agent>" · its worktree, then three tabs (←/→): Overview (its numbers, task and result), Steps (every
    call, failures in red) and Files (edited and read, the picked one beside the list): [what each shows](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#a-sub-agents-details).
    ↑/↓ move, Space opens, ↵ "Go to agent", Esc closes. `subagents.py --detail` (through `subagents.js`, its one client, as the graph's scan is) reads the transcript when it opens and every 5 s
    while it runs, `--step` one call when opened; nothing is cached, and a transcript past Claude Code's ~30 days says
    so. Claude Code and omp alike (each harness's adapter maps its lines and tools to the same events and kinds); a sub-agent on another
    machine still focuses its agent. The large popup closes
    first. Read on each refresh and every 5 s while an agent or sub-agent
    works and the graph shows, in the refresh's task (no timer of its own); redrawn only if it changed.
    This computer only; pi, Codex and OpenCode aren't read yet.
  - Tool calls and cost: every agent and sub-agent card ends its state line with its own "⚒ 66 · ≈ $1.20" (`lib.js`
    `metricLine`); an agent's hover adds "with sub-agents: …". A worktree's chip row shows everything under it,
    cost first ("≈ $14 · ⚒ 900"). "$" is exact: omp's recorded cost, or Claude billed to an API key; "≈" is Claude
    on a subscription priced at API list prices (what Claude Code itself computes; hover: "at API prices
    (subscription)"); a sum with any estimate in it is "≈". A model with no listed price shows tokens ("1.2M tok"),
    and a sum missing some prices ends in "+". Money: "$0.42", "$12", "$1.2k"; tokens "980", "12k", "1.2M".
  - Folding: a chevron on the right edge of any card with something under it (worktree, agent, history card) folds
    its subtree; a folded worktree or agent carries a summary chip on its bottom edge ("3 agents · 5 sub-agents ·
    ≈ $14"; a click opens it), and folding never widens the graph, so folded agents let a 620px panel draw the graph
    instead of the list. Live work starts open, history folded; choices are kept in the mod's localStorage
    (`folds`). The header's fold button collapses every card while any is open, else expands all (history too).
  - Overlap: a file two live writers (agents, running sub-agents) in a worktree both edited in the last 15 min and
    haven't committed puts a ⚠ chip (`t.blocked`) on both cards and the file (+N) on the worktree card's chip row
    (`lib.js` `overlaps`).
  - Behind the graph, film grain (`mods/agent-graph/grain.png`, 512px of light and dark
    specks, tiled at 256px, 10% by default (Settings → Grain, Off to 25%), fixed to the viewport); working and blocked cards are an opaque
    blend (`lib.js` `mix`), so nothing shows through them. Header icon buttons have no box, as in every panel.
- **Git panel** (`pr-review`): tabs Changes, Git log and Pull requests, on Pull requests at first, then the last picked
  (`git.last`). ⌘⇧R (tabs-plus `gitKey`) opens it on Pull requests, switches to it, or closes it if that shows.
  - Changes, read-only and with no forge: the focused pane's worktree or one from its picker, its changed files, and
    the picked one's diff with find. Herdr's Changes (⌘⇧G) still commits, every file. Reads and limits: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-git-panels-changes).
  - Git log, read-only, no key or forge: Changes' worktree's repo, the newest 1,000 commits of every ref and
    worktree (Load more, to 10,000) as a tree (lane 0 the default branch, a merge a ring), a dashed row on each
    dirty worktree's HEAD (opens Changes), labels, and `bot` on agents' commits. Branch (PRs too), Author (With an
    agent), Date, Path, text and Go to; a pick's message, author, co-authors, branches and diffs (a merge's Conflicts).
    A window adds the refs with "N behind" and conflict marks. Looks every 5 s while shown: [how](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-git-log).
- **Pull requests** (the Git panel's).
  - GitHub or GitLab, the likelier by origin first (`forgeOrder`: a `github` host → GitHub), else the other (a GitHub
    Enterprise host or ssh alias needn't say "github"); main.js calls `s.api`. The Agents graph likewise runs
    `glab mr list` for a non-GitHub remote, else `gh`. GitLab's reads, line positions and outdated threads: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#gitlab-in-pull-requests).
  - The focused repo's PRs (Open, Closed, All, search) and, first in the sidebar, the compare: `[head ▾] vs [base ▾]` on
    one line (the head shortens first), over "Includes uncommitted changes" (this branch) or "Committed changes only"
    (a picked branch). Click the row to show it; a side's ▾ opens a picker under the row (local and remote branches,
    `git for-each-ref`, most recent first, filtered as you type, ↵ takes the first; the head's starts with this branch
    and its uncommitted work); a pick shows at once. No compare bar over the diff. ← / → walk Open · Closed · All only
    while ↑ / ↓ walk the PR list, not a PR's files (`lib.js` `tabArrows`). Picks are kept per repo in `shared("pr-review.heads")` / `shared("pr-review.bases")`.
    The diff runs from the sides' merge-base; the default branch from `origin/<base>` when it can, a picked one as named.
  - Changed files form a folder tree with +/− and comment counts; one file's diff shows at a time; ↑/↓ steps files.
  - Unified or side by side (the file header's columns button, shared by every copy; a narrow panel stays unified):
    old left, new right, a deletion run paired line for line with the additions after it (`pairRows` in lib.js), blank (`surface`) where a side has none, a 1px divider between.
  - Long lines scroll sideways (trackpad, shift-wheel, or a 6px bar along the bottom); line numbers and comment cards
    stay put; a Find match past the edge scrolls into view.
  - Select lines by click, shift-click or drag; the comment box docks under the diff with tag chips: Statement
    (green), Question (blue), Nit (purple), Minor (yellow), Major (red). A tag posts as
    `![tag](https://img.shields.io/badge/<tag>-<color>)` on its own line, then the comment.
  - Outdated threads (GitHub's `line: null`) are carried to their line at the head, with an "Outdated · was line N"
    chip: [how](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#pr-threads-and-live-updates).
  - Reply, edit, delete and resolve threads. Esc steps back out. Comment authors are in accent; @mentions (users,
    org/teams, not in code) render as profile links (`mentions` in lib.js).
  - Conversation: "N comments" in the header swaps the changes for the description, comments on the PR itself and
    reviews with a verdict (chip: Approved, Changes requested, Dismissed) or a note, oldest first, with tag chips and
    a box that posts a PR comment (`POST repos/<nwo>/issues/<n>/comments`, ⌘↵); a badge shows as its chip. Your
    comments have Edit (tag chips add, change or drop the badge) and Delete, as on a thread
    (`PATCH`/`DELETE repos/<nwo>/issues/comments/<id>`); it stands in for a thread (`TALK`) in the same draft and busy
    state. ⌘F searches it (author or text; the card tinted, ↵ scrolls to it). It comes with the review threads, in one
    GraphQL query. Commits and Conversation share the header's slot (`d.pane`); Esc closes either.
  - Live: threads, conversation and diff every 5 s while it shows, the PR list every 30 s (the same notes).
  - Checks (GitHub, `health.js`): the open PR's `gh pr view` every 30 s (Refresh: at once), by the state chip at the
    diff's head: check, x or spinner, and "Conflicts with <base>". Viewed (`viewed.js`): a file box and tree tick,
    kept on this computer in shared `pr-review.viewed` (50 PRs) until the file's diff changes; "1 of 3 files viewed"
    in the header. A PR row not from a fork ends with its branch's agents' state. Show in Git log opens the log at
    the head or says "This branch isn't on this computer." or "This branch here is behind the pull request. Fetch
    it to see the newest commit." Limits: the same notes.
  - Find (⌘F, or the file header's search button): All files or This file, diff lines and comments, ↵ / ⇧↵ step,
    Esc closes (the same notes).
  - Commits: "N commits" in the header lists them, oldest first, under "All changes" (`gh pr view --json commits`;
    `git log` for this branch). One opens its own diff (`gh api` with `Accept: application/vnd.github.diff`; `git show`)
    under a bar with Commit i of N, ‹ ›, and All changes; [ / ] step. Comments, their counts and the comment box stay
    on All changes (their lines are the whole PR's); a refresh goes back there.
  - Hidden lines: "N lines", "Rest of the file" and the unfold button show them, as rows that can't be commented on
    (the same notes).
  - Room: the panel-left button by the PR title hides or brings back the PR list; the header's « goes full
    size: an open sidebar hides (`tabs-plus.hide`), the terminal keeps the sidebar's width on the left and the panel takes
    the rest; » puts the panel's width back, and the sidebar (`tabs-plus.show`) only if « hid it and it's still
    hidden; a new `sidebar.shown` ends full size. A press within 500 ms of the last counted is ignored (`layout()` lags
    `run()`). ⤢ opens the same PR in a window.
  - The window opens unkeyed, centred, 94% × 90% of the screen each time, resizes from its right and bottom edges
    (min 640×420) and closes on Esc: [how](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-pr-window).
- **Excalidraw panel.**
  - The whiteboard (`mods/excalidraw`, SOURCE.md): open drawing, tools across the top, zoom and file at the bottom. It
    follows `data/excalidraw/open.json`, which names the drawing it shows (with none named, the last drawing): writing
    another path there opens that one, fitted to view; an outside change to the open file
    reloads it, fitted. Only the panel copy reads or writes the file.
  - Theme: a dark theme draws on black, panels in the theme's colours, every colour through Excalidraw's dark-mode
    filter (`theme.js`: invert 93%, hue-rotate 180°; files keep their own colours); a light theme draws on white in
    Excalidraw's own light panels. A theme switch rebuilds the canvas.
  - Bottom right, a card: **All drawings ⌘O** (also `mod.open:excalidraw`, "Open…") and, in the panel, **Full size**: the
    drawing in an 0.92 × 0.88 window (`open.js` openWindow, key `excalidraw-big`) with the house title row and Esc chip;
    Esc closes it once nothing is selected. Pinch and ⌘-scroll zoom about the pointer; zoom, scroll and the redrawn
    layers change in one step (at most one redraw per 40 ms, the steps in between folded in), so nothing flickers.
  - ⌘C / ⌘X / ⌘V (`clipboard.js`) use Excalidraw's clipboard JSON, so shapes paste to and from excalidraw.com. The
    canvas stops these keys, so Herdr doesn't also act on the agent's prompt. Double-clicking an arrow edits its label.
  - Connecting (`connect.js`): drag from a dot on a box, ellipse or diamond to draw a bound arrow. ⌘+arrow previews
    connected copies (letting go of ⌘, ↵, a click or any other key adds them, Esc drops them; never saved while
    showing). ⌥+arrow goes to the connected shape, ↵ edits its words. This, the clipboard, the background and the library: [details](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#excalidraw-details).
    Fast arrow release and its patch: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#excalidraws-arrow-speed).
  - Under the drawing, the Agents graph's background (`backdrop.js`, its copy, kept equal by a test; `ground.js`),
    from the same Settings rows. Heavy patterns build in a timer step of their own, never in render.
  - The library (`library-view.js`, `library.js`, `store.js`, `preview.js`), a 680 × 640 movable window: This repo |
    Pinned | All | Trash, search, ↵ opens, and pin, rename, repos, duplicate and trash. Trash keeps a drawing 30 days.
    `index.json` is written compare-and-swap. A drawing whose file is in the folder is never trashed. Choose folder…
    never uses `pane.split`.
  - Agents: skill `herdr-excalidraw` (`dot2excalidraw.py`: DOT laid out by Graphviz, every box sized by the panel's text
    metric and fixed, arrows bound, clusters as frames; `--into` adds beside what's drawn, `--open` shows it).
- **Library panel.**
  - Skills and Plugins tabs; open a plugin (an installed Claude Code one) to see the skills it ships.
  - A skill opens in one reusable, frameless window (SKILL.md, references, scripts) that resizes from its right and bottom
    edges, keeping its size; a bigger/smaller toggle snaps it to a preset.
- **Usage panel.**
  - Range: 7d, 30d, 90d, 1y, or Custom: two typed `YYYY-MM-DD` dates, or two calendar clicks, both days
    included.
  - Harness chips filter everything.
  - Rescans the logs when shown, then each minute (about 1.5 s: only changed logs are read); `output.py`
    (git, and gh, whose calls share the agents' GitHub budget) reruns with it at most every 15 min, and on ↻.
  - Tabs:
    - **Overview:** tiles against the period before (only when the history covers it), day by day, the calendar, spend
      by project (adding up to the Cost tile), kinds of work and tokens. **Compare:** success against cost, a model
      table, the cost anatomy and strengths by kind of work, from pairs with 10+ sessions and kinds with 5+ runs:
      [details](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#usages-overview-and-compare-tabs).
    - **Output:** commits, lines, PRs/MRs, worktrees; added/removed bars; top repos; spend per commit, merged PR and
      1K lines; recent PRs.
    - **Harnesses:** tokens by harness as stacked areas, models, effort.
  - Charts: mods get no chart elements (gpui-kit's are Rust-only; no web view), so
    `charts.js` draws them with `PathBuilder` and `window.paint_path`: stacked areas in a vertical gradient of each
    harness's colour, its top line only where the layer is more than a sliver, and radars. The geometry (monotone
    curves that can't overshoot, stacking, radar points) is pure, in `geom.js`, tested by `geom.test.js`.
    - **Skills:** which skills do well. A skill counts when Claude Code calls its Skill tool, or another harness's
      agent reads its `SKILL.md` (a listing in a prompt, a glob or a write doesn't; a plugin prefix is dropped; `scan.py`
      records `skills` per session). Tiles: sessions with a skill, skills used, median cost with and without one,
      categories. A table per skill, or per category (Code review, Planning and design, Testing and debugging, Writing
      and explaining, Browsing, Other: from how a word of the name starts, `lib.js` `categoryOf`): sessions, the share
      that led to a commit, median cost, clean runs. Each is shown against the same harnesses' sessions without it, with
      ▲ / ▼ at a 20% difference; rows under 5 sessions are dimmed. Click a row for its harnesses and models.
      Correlation, not cause; a session using several skills counts for each (`lib.js` `skillsOf`).
    - **Rhythm:** a vertical hour grid (hours down, weekdays across, 11px squares) with a time-of-day split beside it,
      agents at once, run lengths, days of the week.
  - Hovering any bar or square writes its numbers in a line under the chart (Herdr shows no tooltip on a tiny cell).
  - Picking narrows every other number (tiles, cards, harness chip counts, every tab) until cleared. Press a day on the
    calendar (not in Custom, where clicks set the range) or a bar (Tokens by harness, Agents at once, Commits and
    lines) for days; press an hour-grid square, an hour label (that hour every day) or a weekday letter for hours of
    the week. Drag or shift-click spans, cmd-click adds or removes, pressing the whole pick again clears it. The chart
    picked on stays whole with the rest dimmed to 30%; an accent chip right of the tabs names the pick (✕ clears).

## Built from

- **`layouts/emergence.json`**, a clone of `main` 0.1.15 (`titlebar: none`, `traffic_lights: [12, 16]`):
  - root row → `sidebar` column (268px, min 14, max 480; `brand` emergence-brand; `sidebar-lists` column of `spaces` spaces-plus px 75 min 31,
    `inbox` weight 1, `ports` px 32 and `side-chats` px 0, all min 0; `sidebar-footer` workspace-chrome `{footer: true}`)
  - `work` column (`tabs` tabs-plus 42px; `work-body` row of `main` and a `panel` column → `panel-body` stack of
    files, changes, graph, excalidraw, prs, skills, usage, side; `status` status-plus; `nav-keys` 0px `{resident: true}`).
- **`mods/tabs-plus`** (clone of `tabs`):
  - PANELS `[id, label, icon, width]`; remembers each panel's width and per-space choice; hides settled tabs.
  - `nextCommand` handles `graph`, `prs`, `skills`, `usage`, `attention`, `rail`, `hide`, `show`, `back`, `worktrees` and `update`.
  - Tab names (`autoName`, one `git rev-parse --show-toplevel` per folder, again after 30 s if it couldn't run; a rename
    not landed in 10 s is sent again) and `jump.recent`, both from `render`.
  - Updates: only a clone on `main` of this repo; an hourly `git fetch`; the chip's click fetches again, then runs
    `git merge --ff-only`, `install.sh` and, when needed, a layout reload: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#updates).
- **`mods/inbox`**: `agents()`, `terminals()` (parent), `panes()` (cwd, branch), `spaces()` (tabs, settled,
  changed_at), `keys()`, `focused()`, `shared("spaces.want" | "ports.want" | "side-chats.want")`, `setAgentOrder`,
  `run("agent.focus" | "tab.settle" | "tab.select" | "terminal.peek" | "spaces-plus.focus" | "ports.down" |
  "pane.focus")`, and `layout.resize` for the other three sections. Commands `focus`, `next`, `back`.
- **`mods/ports`**: `exec` (`lsof`, `ps`, `git`), `terminals()` (pid, foreground, machine, parent), `agents()`,
  `panes()`, `spaces()`, `openOverlay` (`port-card`), `shared("ports.open")`, `setShared("ports.want")`,
  `run("tabs-plus.graph" | "inbox.focus" | "side-chats.down" | "pane.focus")`. Commands
  `focus`, `down`, `up`, `back`. `lib.js` (`parseLsof`, `parsePs`, `ownerContext`, `owner`, `servers`, `urlFor`, `isWeb`,
  `blockHeight`, `subAgents`, …) is pure and tested.
- **`mods/status-plus`**: Herdr's `workspace-status` (bar.js) and the System popup (popup.js), picked by props in
  main.js. `exec` (`ps`, `vm_stat`, `sysctl`, `df`, `pmset`, `python3 context.py`; the popup also `lsof`, `git worktree list`, `du`),
  `terminals()`, `panes()`, `agents()`, `openOverlay` (itself), `run("agent.focus" | "pane.focus" | "app.palette")`,
  `setShared("ports.open" | "system.du" | "emergence.over")`. `lib.js` (parsers, `cpuSample`, `byAgent`, `segments`,
  `level`, …) is pure and tested; ownership is the parent chain only.
- **`mods/port-card`**: props `{ server, who, ask }` from ports; `exec` (`ps`, `lsof`, `kill`), `open_url`,
  `write_to_clipboard`, `run("agent.focus" | "pane.focus" | "tab.select" | "terminal.peek")`, `notify`,
  `setShared("emergence.over")`. `lib.js` copies ports' `parseLsof` / `holds`.
- **`mods/emergence-brand`**: the sidebar's top row, from Herdr's `workspace-chrome`. `run("mod.open" | "tabs-plus.rail")`.
- **`mods/spaces-plus`**: a clone of `spaces` with line icons, worktree rows (`lib.js`:
  `parseTrack`, `addWorktrees`, `matchSpaces`, `nearest`, tested in `lib.test.js`; `git-read.js` `parseWorktrees`),
  folding, the keyboard, the tools and the Git card. Per main checkout it runs `git worktree list --porcelain` and
  `git for-each-ref --format='%(refname:short) %(upstream:track)' refs/heads`; a machine that stops answering keeps
  its last list. Commands `focus`, `back`, and for its dialogs `archive`, `delete`, `force-delete`, `sweep` and the
  row menu's `ask-*`.
- **`mods/worktree-sweep`**: the bulk delete dialog. Props `{ items, ticked }` from spaces-plus, `exec` (per row,
  `git symbolic-ref`, `status --porcelain` and `rev-list`), `setShared("spaces.sweep" | "emergence.over")`,
  `run("spaces-plus.sweep")`. `lib.js` (`plan`, `tally`, `question`, `choices`, `tick`, `step`) is pure and tested.
- **`mods/excalidraw`**: coyaSONG's Excalidraw mod (MIT) as copied from herdr-orca, bundling `@excalidraw/math`,
  `common` and `element`; our parts are `theme.js` and `handoff.js` (tested in `excalidraw.test.js`), called from lines
  in `main.js` marked `// herdr-mods:`.
- **`mods/agent-graph`**: `lib.js` builds the tree and lays it out. It runs `git rev-parse` per folder (30s cache) and
  `gh pr list` per repo (60s), and draws edges with `PathBuilder` + `window.paint_path`. `subagents.py` (python3
  stdlib, tested by `test_subagents.py`; runs `ps` and `git status`) takes the local claude and omp agents
  (`{address, pid, harness, top}`) and prints their sub-agents and recent edits, with calls, tokens and cost. Where
  each log is, reading, counting, pricing and adding a harness: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#the-sub-agent-reader).
- **`mods/pr-review`**: `main.js` (the panel; Pull requests) draws with `rail-view.js`, `pr-view.js`,
  `comments-view.js` and `diff-view.js` (Changes' diff too); Changes is `changes-view.js`, `changes-read.js` (its Git)
  and `changes-lib.js` (pure); the Git log is `log-*.js`; `github.js` (gh api) and `gitlab.js` (glab api), the same functions and shapes, found by
  `find-forge.js`; `gitlab-map.js` maps GitLab's JSON to them (pure, tested); `lib.js` parses diffs, builds the file
  tree and handles tag bodies.
- **`mods/skills`**: finds skills with `find` and reads `~/.claude/plugins/installed_plugins.json`.
- **`mods/usage`**:
  - `scan.py` (python3 stdlib, `git`, optional `zstd`) turns the harness logs into one cached record per session;
    `output.py` (`git`, and `gh` or `glab`) adds your commits, their line counts, PRs or MRs, and worktrees. Every copy
    shares one scan: [notes](https://github.com/shoaibkhanz/emergence/blob/main/docs/implementation-notes.md#usages-scripts).
  - `lib.js` does the maths: Wilson intervals, quartile levels, cost anatomy, rhythm.
  - `main.js` draws with divs only.
- **`programs.json`**: gives omp its icon (`mods/inbox/omp.svg`, omp's MIT favicon).
- **`keys.json`**: `layout:emergence` ⌘⇧A/E/F/G/I/K/O/R/S/U, ⌘⇧/, ⌘⌥/, ⌘⌥, (settings) and ⌘B; `global` ⌘E
  (`mod.open:jump`). The layout section beats `global`, even with a terminal focused (only a `terminal`
  binding for the key shadows it).
  `install.sh` drops the keys it used to add (`RETIRED`: ⌘⇧G, old ⌘⇧U, ⌘⇧M, and the panel keys in `global`) while
  they still hold its value, but only once that action's new key is theirs or free; then it adds the new ones.
  ⌘⌥B goes at once if it's still exactly ours (`tabs-plus.thinner`), as nothing replaces it.

## Watch out

- Merge `programs.json` into `~/.config/herdr-app/programs.json` too (Herdr's add flow only names `keys.json`),
  or omp shows the generic agent icon.
- **Cross-mod paths.** Usage uses `mods/inbox/omp.svg` and `mods/agent-graph/refresh.svg`/`expand.svg`; Jump uses
  `mods/agent-graph/branch.svg` and reads tabs-plus's `jump.recent`. Several mods, `keys.json` and Inbox's key label use `tabs-plus.*` names.
  Renaming a mod over a clash means renaming these too.
- **Programs and files outside each mod's folder.**
  - `agent-graph`, `pr-review`: run `git` and `gh`, and post to GitHub on comment actions. `agent-graph` also runs
    `python3` on its `subagents.py`, which reads `~/.claude` and `~/.omp` session logs and `~/.claude.json`, and runs
    `ps` and `git status`; only file paths, short labels (a Bash call's description, omp's intent) and counts and
    costs come out, never commands or prompts. It reads a Claude agent's environment (`ps eww`) only to tell whether
    an approved API key bills it: just yes / no leaves, never any part of the key.
  - `skills`: reads the skill folders.
  - `usage`: runs `python3` on its own scripts, which read `~/.omp`, `~/.claude`, `~/.codex`, `~/.local/share/opencode`
    and `~/.pi` session logs and run `git`, `gh` and `glab`. Only counts, models and timestamps are read, never prompt
    text.
- **Focus rule: closing something gives the keyboard back to where it was.** Herdr does this only for a keyboard
  `pane.go` gave; one a mod took itself (⌘B, ⌘⇧I, a panel's key) goes to the terminal when a dialog closes. So:
  - The **keyboard handoff**: every **Dialog** of ours (each dialog, menu and palette: Jump, the keys, settings,
    `confirm-safe`, `row-menu`, the port card, Delete worktrees, System, a sub-agent's details) holds the keyboard
    through `shared/dialog.js`: `holdKeyboard(cx, focus)` in `init` writes shared `emergence.over` `{at, open: true}`
    and focuses it (again at 150 and 600 ms while open: Herdr hands an overlay the keyboard late); `dismiss(went)`
    closes it; Herdr's `close()` hook (which also runs on Esc or a click outside) calls `closed()`, which writes
    `{at, open: false, went}`. **went**: the dialog moved you on (a Jump row, Go to agent, a menu item that opens
    something of its own), so the keyboard stays there. The signal's shape lives in `keyboard-lib.js` (`OVER`,
    `overSignal`) beside `decide()`, which reads it. Spaces, the Inbox and the Agents, Git and Usage panels each use `holder`: had the
    keyboard at the last frame when one opened → focus again 80 ms after it closes, unless `went` or the next one is
    already up (menu, then confirm). A 250 ms timer
    notices a lost keyboard (no blur event). Started from the terminal, nothing takes it.
  - A panel's own window or popup (skill window, PR window, Agents or Usage opened large) sets shared
    `emergence.back` (a timestamp) in its `close()` when it goes for good (not when replaced); the side panel showing
    focuses itself on seeing a new one. Each panel reads the current value in `init`, so only later closes count.
  - Not covered: Herdr's own dialogs (⌘⇧O worktrees, ⌘/ keys, a space's menu, a sub-agent's peek) and any dialog over
    the Library, whose keyboard is in its search box (a handle can't see that, and the box fires no focus or blur):
    those end in the terminal.
- **Gotchas that bit the first build.**
  - `on_size_change` reports zoomed px: divide by `settings().zoom`.
  - A hidden or collapsed column counts as not shown, so `<mod>.<command>` fails there (hidden, its mods still run).
    So `nav-keys` lives in the work column, ⌘B in tabs-plus, and showing the sidebar uses shared values.
  - An invisible window takes every click: host resident mods in a 0px block.
  - `hc keys` presses keys only after ~3 s without a person's keypress (bound keys count), so nav-keys gives Neovim
    its ctrl-h/j/k/l over its socket (`nvim --server … --remote-send`) and keeps `hc keys` for vim.
  - More in `docs/platform-notes.md`.
- **Limits.**
  - Usage's first scan reads every log (about 8 s on a heavy machine, in parallel); later runs read only what changed.
  - Output looks back one year.
  - "Led to a commit" counts your own commits from the run's start to at most 8h + 30min later.
  - The kind of work is a heuristic over tool calls.
  - Codex records no cost.

## Done when

- `herdr-app check` passes for every mod.
- `herdr-app do layout.switch --name emergence` shows Spaces and an Inbox in the sidebar.
- `herdr-app do tabs-plus.graph`, then `.prs`, `.skills` and `.usage`, each open their panel. `bun test mods shared`, `python3 mods/usage/test_scan.py`, `python3
  mods/side/test_side.py` and `python3 mods/agent-graph/test_subagents.py` pass.
- A terminal printing `\033]7501;state=blocked:app=claude\033\\` shows a "Needs you" row. `tabs-plus.rail` then
  hides the sidebar, and the tab bar starts with a button to show it and "1 needs you"; again, and the sidebar is back
  at its width, with the keyboard in Spaces.
- With a repo open as a space and another worktree of it (`git worktree add`), that worktree shows greyed under it;
  opening it as a space turns it into a nested space row, never a second row.
- `python3 mods/usage/scan.py | head -c 50` starts with `{"scanned_at":`.
- Clicking Spaces' name folds it to its header. Pointing at a space in a repo opens its Git card, if there's room.
