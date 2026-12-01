# Emergence: implementation notes

Details of how parts of [`RECIPE.md`](../RECIPE.md) are built. They're here because herdr.dev's gallery skips a recipe
over 64 KB. What a part does, what it runs and what it reads stay in the recipe.

## Updates

- Updates: finds the clone with `git -C <appHome>/mods/tabs-plus rev-parse --show-toplevel` (the mod is a link into
  it), only on `main` with this repo as `origin`; at start and every hour, `git fetch` of the public HTTPS URL into
  `origin/main` (an ssh origin would ask for a passphrase); behind with no local commits shows the chip. Its click
  runs one `bash -c`: fetch again, `git merge --ff-only`, `install.sh`, and `layout.switch` main → emergence when
  `mods/` or `layouts/` changed since the last whole update (`refs/emergence/updated`, so a retry after a
  half-done one still reloads) and emergence shows. A pull into the clone isn't a save Herdr sees (the mods are
  links), and switching to the shown layout is a no-op, hence the detour. `install.sh` run by hand does the same
  detour when emergence already shows, and prints how to reload by hand if a switch fails.

## The sub-agent reader

`subagents.py` (python3
stdlib, tested by `test_subagents.py`; `transcripts.py` is the reading every harness shares, `adapters/` a module
for each, gathered in its `HARNESS`: how to scan one, find a sub-agent's transcript, parse a line, turn it into
events, name its tools' kinds, and say a transcript is gone. A new harness is a module and its row in
`adapters/__init__.py`, its lines' marks in `transcripts.py` `KEYS`, and its name in lib.js `READ`, which
`fixtures/harnesses.json` holds to the adapters in both languages' tests) takes the local claude and omp agents (`{address, pid, harness, top}`) and
prints their sub-agents and recent edits: Claude by pid → `~/.claude/sessions/<pid>.json` → `~/.claude/projects/*/
<sessionId>/subagents/agent-<id>.jsonl` + `.meta.json`; omp by tty → `~/.omp/agent/terminal-sessions/<tty>` → the
session's `<session>/<Task>.jsonl` (nested a level down; `__*` skipped). Edited = Edit/Write paths plus the files a
Bash call changed (`bashEditDiff`), omp's edit/write paths; uncommitted from `git --no-optional-locks -c safe.bareRepository=explicit status --porcelain -z` (no index.lock while agents commit; the option: "A repo's committed Git folder" below). Each log
is read from a byte offset kept in `data/agent-graph/subagents-2.json`, with its totals; a first read takes the
whole log, skipping lines that hold nothing it counts (an agent's own transcript: only usage lines before its last
8 MiB), and a finished sub-agent's entry drops the ids it deduplicated by. Metrics: Claude counts `tool_use`
parts by call id and usage once per `message.id` (a message is written once per content block, and may repeat far
down the log; `api-request-blob` lines repeat calls and are skipped), including the advisor's requests in
`usage.iterations`; an agent's own transcript counts only its session's records (a resume copies the earlier
session's in). Cost = tokens at the Claude API list prices in `PRICES` (one table, dated, longest model-id prefix;
cache writes x1.25 for 5 min, x2 for 1 h, `speed: "fast"` x2); `<synthetic>` costs nothing. "api" when the agent's
environment (`ps eww`) holds an ANTHROPIC_API_KEY whose last 20 characters are in `~/.claude.json`
`customApiKeyResponses.approved`, else "estimate". omp: `usage.cost.total` as recorded, `toolCall` parts. Checked
against Claude Code's own `cost-state` on this machine: within about 1% of a $1,092 session (its sub-agents
included); the rest is side requests Claude Code doesn't write to the transcript.

## Usage's scripts

- `scan.py` (python3 stdlib, `git`, optional `zstd`) turns the harness logs into one record per session (tokens by
  kind, cost, effort, tool calls by kind, errors, aborts, commits) and caches them in `data/usage/cache.json`. A
  session's commits are the `git commit` calls its agent and its sub-agents ran, counted from the transcript (so a
  removed worktree keeps them, and another session's commits never count). New or
  changed logs are parsed across processes once there are 32 or more (a first scan: about 8 s for 8 GB of logs, was
  27 s on one).
- `output.py` lists your commits (`git log`, no diffs), diffs only commits it hasn't counted before (`git show
  --numstat`; a commit's counts never change, kept in `data/usage/commits.json` for the year's window), both with
  `-c safe.bareRepository=explicit` ("A repo's committed Git folder" below), then runs
  `gh pr list` or `glab mr list` and `git worktree list`.
- Every copy shares one scan (a copy opened mid-scan waits for it), and the sessions show as soon as `scan.py`
  returns; Output fills in after `output.py`. While nothing is read yet the panel counts the seconds, and past 5 s
  says why ("The first scan reads every session these harnesses have kept…").

## A repo's committed Git folder

A repo can commit ordinary files (`HEAD`, `config`, `objects/`, `refs/`) that also make one of its folders a Git
folder. Git run there uses the author's committed config, so some commands run the author's programs (filters, hooks,
fsmonitor, gpg, a "download"). `-c safe.bareRepository=explicit` makes Git refuse such a folder. It's on Spaces'
ahead/behind and branch reads, Jump's branch dates, `status` and the "commits only here" check before a delete or
archive (Spaces and the bulk delete), the branch that both read before them, the graph's ahead/behind and
`subagents.py`'s `status`, and `output.py`'s `log` and `show`.

The other commands don't have it, because they ran nothing:
- **The committed tests** (`shared/hostile_repo.py`) run the protected commands, and the `rev-parse`,
  `symbolic-ref`, `worktree list`, `config` and `remote` reads beside them, in one layout of such a folder. Its
  author's programs there are only a clean filter and a download. Git itself must refuse each protected command
  there, and each must give its real answer in an ordinary repo. Without the option, each must run a program, except
  Jump's dates, which are never read without it: on a Mac, that sometimes crashes Git. (The branch read runs nothing
  either way.) A test fails if Git ends with a signal, runs out of time, or says that something died of a signal. That
  isn't every crash: one that's only an exit code (such as 137) isn't caught. The tests' Git has its own `HOME`
  config, which also turns off background maintenance (`maintenance.auto` and `gc.auto`): a commit can start it, and
  on a Mac it crashed in a folder that a test had already deleted.
- **Checked separately, by hand:** more layouts, folders and programs, and the commands those tests never run there:
  `worktree remove`, and the reads in Disk, Ports, Skills, tab names and drawings. Also the Git commands that `gh` and
  `glab` start before they connect. **Nothing after they connect was tested,** and in the committed tests they aren't
  installed.

The sidebar's Git card (#46) and PR review (#48) are protected in their own pull requests: none of the three is
enough by itself, and none covers the Git commands Herdr runs itself. **So none of this makes an untrusted folder
safe.**

### What delete and archive say about commits

- **The branch:** before its other checks, Spaces reads it from the folder it will act on (`git symbolic-ref -q
  HEAD`; `headOf` in lib.js). It never uses the row's, which can be old, or come from another folder: a committed Git
  folder whose config acts on the worktree around it names its own. Exit 0 and one `refs/heads/<name>` line is a
  branch. Exit 1 with nothing printed is detached: "It isn't on a branch.", and commits that are on no branch or
  remote get their own warning. Anything else is unknown: nothing is said about a branch, the commits check doesn't
  run, and the dialog says it couldn't check. An open space goes by the branch that was read, else by its folder's
  name, also in errors and notices. A greyed row keeps its label. If two are asked for at once, an older one that
  finishes later doesn't replace a newer one's dialog.
- **A "commits only here" check that fails never counts as 0.** Git must exit with 0 and print only digits, then at
  most one newline (`onlyHereCount` in each mod's lib.js). Anything else, such as a `\r\n` ending, is "Couldn't check
  for commits that are only here.".
- **A branch "stays" only if it was just read and its commits check gave a number.** HEAD can name a branch that
  doesn't exist: after `git switch --orphan`, or when the branch was deleted. Its commits can then be on no branch,
  even if it looks like a worktree with no commits. The check fails there, so the dialog says that it couldn't check,
  and nothing about the branch. Before a check finishes, or if it fails, neither dialog says that a branch stays.
- **The bulk delete** also reads each worktree's branch first, with the same rule (its own `headOf`; a test keeps the
  two the same). The branch in Spaces' list can be old, so only the row's name uses it, and that can differ from the
  branch in its tooltip, which is the one just read. When the branch is unknown, the commits check doesn't run, its
  commits count as not checked, and nothing says that branches stay.
- **A row in the bulk delete** shows its changes, its commits, or both, such as "1 change · 1 on no branch". Its
  commits are "1 not merged" when its branch has them, "1 on no branch" when none has, or "commits not checked". When
  neither check worked, it says only "couldn't check", in red, and its tooltip says "Couldn't check for changes, or
  for commits that are only here." With
  no changes, it says "…" until its commits check ends, and "clean" only if that finds none. With changes (or
  "couldn't check"), it shows them, then "·" and "…" until then, as in "1 change · …": the commits take the place of
  the "…", or the "·" and the "…" both go if there are none. So no row looks finished before both its checks have
  ended. A long name is cut off first, with "…".
- **↵ and Delete… wait** until `status` and the commits check have both ended for every ticked worktree, but never for
  an unticked one. A worktree's three reads run one after another, and Herdr stops each after 30 seconds by default,
  so they always end. A check that fails counts as not checked.
- **The branch can still change before the delete,** or before the commits check: Spaces reads it just before its
  dialog opens, and the bulk delete as its dialog opens. If a worktree is detached and gets a commit after that, either
  dialog can still say that its branch keeps that commit, or that its branch stays.
  A commit made after the commits check isn't counted, so neither dialog warns about it.
- **Delete skips every ticked worktree that its checks find at risk.** That's one with uncommitted changes that
  `git status` shows, or whose `status` failed; one whose commits couldn't be checked (an unknown branch counts); or a
  detached one whose current history has commits on no branch or remote. Commits that its own branch keeps don't
  count. "Could lose work" in the dialog and its notice means only this: **Delete can also remove other work, such as
  git-ignored files, from a worktree that isn't at risk** (Limits, below). One rule in the bulk delete's lib.js
  (`atRisk`) decides this for the plan, the buttons, the question and its colour, so they can't disagree. A check
  that's somehow missing or odd when a button is pressed counts as a risk too. Delete removes only the others, still
  with plain `git worktree remove`, so Git checks for changes again, but not for ignored files.
- **The red button asks Git to remove every ticked worktree.** It uses `--force` only for those with changes or a
  failed `status`, as before: one that's at risk only for its commits goes with a plain remove. It's there whenever
  any ticked one is at risk, also when none has changes. If all are, there's only the red button and Back. Back is
  always selected first. **Git can still refuse:** neither button uses `--force` for a clean worktree, so Git refuses
  one with a submodule. It also refuses a locked one, even from the red button, which never uses `--force` twice.
- **The buttons say** "Delete all N permanently" in red ("Delete permanently" for one), then Back, then "Delete N", or
  "Delete the other N" when Delete skips some. None says "clean" or "safe".
- **The question says how many Delete skips, and why,** starting with what matters most: "Delete 5? Delete skips 4:
  2 with commits on no branch, 2 changed or unchecked, 1 not checked for commits." A part that's 0 is left out, and
  "with changes" takes the place of "changed or unchecked" when no `status` failed. One worktree can be in more than
  one part, so they can add up to more than the number skipped. When all could lose work, it's "Delete 2? All could
  lose work: …", and for one worktree there's a sentence for each reason, such as "It has commits on no branch." Then,
  in every case, it says which have commits that a branch keeps. With none at risk, it's as it was: that the
  folders go, and that their branches stay only when that's known for every ticked worktree (above), in the singular
  for one.
- **The line under the list hasn't changed.** It starts with what matters most too: commits on no branch, changes
  ("changed or unchecked" if any `status` failed), failed commits checks, then commits that a branch keeps. It and
  the line of instructions at the top never say that branches stay, and nor does the notice afterwards, which says
  "Skipped N that could lose work: a, b." (with nothing skipped or refused, it's only its title).
- **The question is red** if any ticked worktree is at risk, by the same rule. Otherwise, it's muted, as the line
  always is.
- **Both are at least two lines tall, and grow if they need to,** so no words are cut off: the list gives up the room.
  The dialog is 70% of the window, so a line is `0.7 × window ÷ zoom − 48` px wide. The question's words have changed
  since they were measured (in macOS's own font at 12 px, not in Geist). Then, with up to 99 worktrees, 125 characters
  fitted two lines in a window 800 px wide at zoom 1.2 (419 px a line), with 8% to spare. Up to its reasons, the
  question is now 114 characters at most, so it should still fit two lines there, but it wasn't measured again. The
  commits that a branch keeps can add a line.
- **The buttons wrap when they don't fit in one row:** the red button stays at the left of the first line, and
  Back and Delete go together at the right of the next. The list gives up that room (40 px) too, so then it moves.
  The red button is never at the right, at any width: the other group's own left margin takes the spare room, and
  nothing else pushes it. The widths weren't estimated again for the new words: "Delete all 12 permanently" has 25
  characters where the old red button had 45 (about 286 px), and "Delete the other 44" has 19 where "Delete 44 clean"
  had 15 (about 116 px). So all three should fit one row in a narrower window than before (it took about 490 px,
  `0.7 × window ÷ zoom − 48`), but that hasn't been seen.
- **The line of instructions at the top wraps** in a narrow window, and the list gives up that room too.
- **A row's name has a tooltip** with its whole name and its path, because names that differ only at the end are cut
  off alike in a small window. A click on the name still ticks its row.
- **A double-click never confirms the bulk delete.** A click on Delete… turns the buttons into the question's, and
  Delete N, Delete the other N or (when all are at risk) Back appears where Delete… was. So each of the question's buttons, Back too, ignores a click that Herdr counts
  as the second or later of a double-click (`click_count` above 1). A first click works, and so does one with no
  count or 0 (a key's or a screen reader's): two slow clicks are two choices. Cancel, Delete…, the rows and Open still
  take every click, and the keys haven't changed (a second ↵ presses Back). Spaces' confirm ignores the same clicks
  on its buttons: opened from the right-click menu, it could appear under the second click of a double-click on the
  menu's item. Only stand-ins have tested this, not a real mouse.
- `--force` still goes by `status` alone. When no ticked worktree is at risk for its commits, the buttons (but for their
  words), the first selection and the skipped worktrees are as they were, by `status` alone.
- **Commits that no branch keeps can usually be found for a while:** `git fsck --no-reflogs --unreachable` lists them
  until Git cleans them up (by default, that can be any written over two weeks ago, even right after the delete),
  `git show <id>` shows a commit's message, to find yours by, and `git branch <name> <id>` keeps it; this isn't
  guaranteed. Packed commits weren't tested.

### Limits

- **Real bare repos:** Git refuses one when it's found from a folder inside it. With a pane there, Jump still lists
  its worktrees, but without dates, so not newest first. Those worktrees, opened themselves, aren't affected.
- **Your own `core.worktree` repo, opened from inside its Git folder:** Git can't tell it from this attack. It loses
  Spaces' worktree list (the bulk delete's too), ahead/behind in Spaces and the graph, Jump's dates, the graph's
  uncommitted marks and Usage's commits. Delete says "Couldn't check", and archive can't count its changes or the
  commits that are only there, and says so.
- **Git older than 2.38** doesn't have the option, so it isn't protected. From 2.38 to about 2.44, Git might also
  refuse inside `.git` or `.git/modules` (not tested).
- **A linked worktree made from such a folder** is found through its `.git` file, so the option doesn't help there. In
  one made by hand, with the option, `status` still ran the author's fsmonitor, and `rev-list` and `log` the download.
- **Made-up worktrees:** such a folder can commit a `worktrees/` folder that lists paths its author chose. Spaces no
  longer lists them, but Jump and Disk still do, and Disk runs `du` on them.
- **Ordinary partial clones:** Git can still download what's missing from their remote.
- **Programs you set up** yourself (filters, hooks, fsmonitor, and diff, merge and other drivers, in your own or the
  clone's own config) still run.

What the delete dialogs can't promise. There may be other limits. `main` also removes the kinds of work listed first,
and has the limits about remotes, symbolic refs, submodules and inner worktrees:
- **Delete also removes work that its checks, and Git's own check, don't look for,** even when the bulk delete's row
  says "clean". The red buttons remove it too:
  - **Git-ignored files, such as `.env` or private notes.**
  - **Commits made while detached, before switching back to a branch, or kept only by `refs/worktree/…`.** If nothing
    else keeps them, no ref or log has them afterwards.
  - **Files that `git status` can't see:** new ones with `status.showUntrackedFiles=no`, or edits to one marked with
    `git update-index --assume-unchanged`.
- **When every ticked worktree is at risk, there's no plain Delete,** so Tab goes from Back to the red button: ↵, Tab,
  ↵ then asks Git to delete them all, with `--force` for those with changes or a failed `status`. On `main`, that
  happens only when every one has changes or a failed `status`. Otherwise, Tab goes to plain Delete there.
- **"On a remote" means this computer's last copy of it.** If the server's branch is gone, a later `fetch --prune` can
  remove the last thing that kept those commits.
- **A branch that's a symbolic ref** to `HEAD`, or to a ref that goes with the worktree, counts as keeping them.
- **Submodules:** a red button that uses `--force` (the archive's Delete permanently always does, and the bulk
  delete's does for those with changes or a failed `status`) also removes a submodule's own commits, even if the main
  repo's branch names them. The dialog says nothing about them.
- **A worktree inside another's ignored folder:** deleting the outer one also deletes the inner one, with its unsaved
  files.
- **Recovering commits isn't guaranteed** (above).
- **A commit made between the checks and the delete isn't counted.** A worktree that wasn't at risk when it was
  checked is still removed by Delete if it's detached by then and has since been given a commit: Git's own check, on
  a plain remove, doesn't look for commits.
- **In a short window, Back and Delete can be off the bottom while the red button still shows:** when they wrap, they
  go under it, and the dialog doesn't scroll. These heights are only estimates: at zoom 1.2, whole buttons need a
  window about 248 px tall in one row, 305 wrapped and 350 with a four-line question; at zoom 1.3, about 269, 330 and
  379. The instructions add about 18 px more when they wrap. On `main` the buttons are in one row. In the demo, in
  windows 800 px wide and 480, 400, 350 and 320 px tall (Herdr's smallest height is 320), every button was whole
  inside the dialog. That doesn't show every zoom or question. At 320, a three-line question covered the list, and
  350 had room for only about one row. At both, Herdr's own "herdr-core 0.1.23 is ready" message covered the bottoms
  of Back and Delete: close it, or use a taller window. Real clicks weren't tried.
- **The bulk delete starts one task for each worktree as it opens, and Herdr allows 1,024 at once** (`main` starts one
  for each too). In the demo (Herdr 0.1.18), it didn't open with 707 worktrees, so nothing could be deleted there. It
  isn't known how many it takes.
- **A row still takes every click,** so the second click of a double-click that opens the bulk delete (Clean up…, or
  the menu's Delete worktrees…) could tick or untick a row under the pointer. That wasn't seen; the line under the
  list counts what's ticked.

## GitLab in the PRs panel

GitLab:
`glab api --paginate --output ndjson` for reads (plain `--paginate` glues pages as `][`), no `--paginate` on writes;
a line comment POSTs `position` as one JSON value with `old_line` and/or `new_line` (both on an unchanged line),
base/start SHAs from the MR version its head belongs to (`versions`), and a range as `line_range` whose ends carry
`old_line`/`new_line`, the line's type and its line code (`sha1(path)_<old>_<new>`, each number the line's place on
that side: lib.js `linePos`); codes alone collapse to the last line after the next push. Read back, both ends are
on one side. MR lists are one page of 100 per state, last updated first, and carry no +/- counts (blank). An outdated thread (written at an older head) gets no line, as on
GitHub; GitLab's old version's numbers only label it ("was line N"), and with no commit to carry it from it stays
apart from the diff. Verified live on a throwaway MR: every line kind, range, reply, edit, delete, resolve, MR comment,
tag badge.

## Excalidraw's arrow speed

Speed: the bundled editor found where an arrow meets a rounded corner by a Newton solve on each of the dozens of
curve pieces the binding gap makes, ~40 ms a line in QuickJS (releasing an arrow took 250-500 ms, dragging joined
shapes lagged). Patched in `main.js` (`herdr-mods:` at `np`/`ip`/`curveChordHits`): two straight-edge crossings
skip the curves (a line meets a convex outline at most twice), and curve pieces are cut by 8 chords, within 0.6 px
of the exact crossing, and both crossings where a line cuts a corner. Releasing an arrow is now ~60 ms.
