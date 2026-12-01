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
archive (Spaces and the bulk delete), the graph's ahead/behind and `subagents.py`'s `status`, and `output.py`'s `log`
and `show`. The other commands ran nothing in the tests, so they don't have it. Tests: `shared/hostile_repo.py`.

The sidebar's Git card (#46) and PR review (#48) are protected in their own pull requests: none of the three is
enough by itself.

A "commits only here" check that fails never counts as 0. Unless Git exits with 0 and prints only a whole number
(`onlyHereCount` in each mod's lib.js), Spaces' dialogs say "Couldn't check for commits that are only here.". In the
bulk delete, a worktree with no changes says "commits not checked" instead of "clean", and the line under the list
and the question say how many ("2 not checked for commits only there"). With that, the question's other words get
shorter to stay on one line at 680. The buttons, the skipped worktrees and `--force` still go by `status` alone. A
worktree with no commits yet can't be checked either, so it says so too.

Limits:
- **Real bare repos:** Git refuses one when it's found from a folder inside it. With a pane there, Jump still lists
  its branches, but without dates, so not newest first. Its worktrees, opened themselves, aren't affected.
- **Your own `core.worktree` repo, opened from inside its Git folder:** Git can't tell it from this attack. It loses
  Spaces' worktree list (the bulk delete's too), ahead/behind in Spaces and the graph, Jump's dates, the graph's
  uncommitted marks and Usage's commits. Delete says "Couldn't check", and archive can't count its changes or the
  commits that are only there, and says so.
- **Git older than 2.38** doesn't have the option, so it isn't protected.
- **A linked worktree made from such a folder** is found through its `.git` file, so the option probably doesn't help
  there (not tested).
- **Ordinary partial clones:** Git can still download what's missing from their remote.
- **Programs you set up** yourself (filters, hooks, fsmonitor, in your own or the clone's own config) still run.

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
