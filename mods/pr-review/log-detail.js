// A picked commit's details in the Git log: its message, the branches that have it, and its changes, each as a view
// (against each parent, Git's own view of a merge's conflicts, or the working tree). The reads take
// `git(args) -> Promise<{ code, stdout, stderr }>`, with READ put in front by the caller, and only ever read.
// What a commit is, its message and its diffs never change; the branches that have it do.
//
// detailView's methods, which log-view.js adds to PrReview, read them in the log's own read (log-live.js), after its
// look and readLog, and draw them. Only a commit a person picked is read, not the one the log picks by itself. The
// forge's lookup, for Open and the pull requests' labels, is a task of its own (forgeWake), and so is the agent session
// that committed it (sessionWake), which Usage's blame.py finds.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, exec, shared, setShared } from "herdr";
import { PREFIXES, SAFE_DIFF, SAFE_LINES, complete } from "./changes-lib.js";
import { diffPane } from "./diff-view.js";
import { findForge } from "./find-forge.js";
import { parseStatus } from "./git-read.js";
import { ago, parseDiff } from "./lib.js";
import { LIST, fileOrder, listShown } from "./file-list.js";
import { shown, writtenOut } from "./log-draw.js";
import { FULL_ID } from "./log-lib.js";
import { AT_ONCE, FRAME_MS, LIMIT_MS, LOST, LOST_MS, remember } from "./log-live.js";
import { DETAILS, ask, asStored, failure } from "./log-read.js";
import { git as runGit, reason } from "./ui.js";

const MESSAGE = "pr-review.log-message"; // the picked commit's message open over its changes (true), else one line
const NAMES = 6; // branches named, and co-authors
const NO_LIST = "GitHub or GitLab didn't answer. Refresh to ask again."; // the open pull requests
const MAX_TEXT = 2000000; // characters of a diff that are drawn

const checked = (oid) => {
  if (typeof oid !== "string" || !FULL_ID.test(oid)) throw new Error(`${JSON.stringify(oid)} isn't a commit's full ID`);
  return oid;
};
const fits = (text) => complete(text) && text.length <= MAX_TEXT;

// `show` doesn't run gpg (log.showSignature) or put its text in what it prints. A view's args are run through asStored.
const showArgs = (more, oid, top = []) => [...top, ...SAFE_LINES, "show", "--no-show-signature", ...SAFE_DIFF, ...PREFIXES, "--format=", ...more, oid];
const diffArgs = (...revs) => [...SAFE_LINES, "diff", ...SAFE_DIFF, ...PREFIXES, ...revs, "--"];

// Its whole message, without the blank lines Git puts after it.
export async function commitMessage(git, oid) {
  const text = await ask(asStored(git), ["show", "-s", "--no-show-signature", ...SAFE_DIFF, "--encoding=UTF-8", "--format=%B", checked(oid)], DETAILS);
  return text.replace(/\n+$/, "");
}

// The local and remote branches that have it, in Git's order (local first): the first six names, and how many more.
export async function holding(git, oid) {
  const lines = (await ask(asStored(git), ["for-each-ref", "--format=%(refname)%00%(symref)", `--contains=${checked(oid)}`, "refs/heads", "refs/remotes"], DETAILS)).split("\n");
  if (lines.pop() !== "") throw new Error("Git's answer stopped early");
  const names = lines.flatMap((line) => { const [ref, symref] = line.split("\0"); return symref ? [] : [ref.replace(/^refs\/(heads|remotes)\//, "")]; });
  return { names: names.slice(0, NAMES), more: Math.max(0, names.length - NAMES) };
}

// What can be shown of a commit ({ oid, parents }, from the log's row): a view against each parent, or against nothing
// for a first commit. A merge of two whose result isn't what Git would make by itself (its conflicts were resolved, or it
// was changed by hand) has "Conflicts" first: Git's own --remerge-diff. Its attributes come from the empty tree, so a
// merge driver or filter that the repo's .gitattributes names never runs. When that check fails in any way (a Git
// before 2.40 has no --attr-source, and exits 129), there are only the parents. Git has no such view for a merge of
// three or more, so it isn't asked.
export async function views(git, { oid, parents }) {
  checked(oid);
  parents.forEach(checked);
  if (!parents.length) return [{ id: "parent", name: "Changes", args: showArgs(["--root"], oid) }];
  const own = parents.map((parent, i) => ({ id: "parent", name: parents.length === 1 ? "Changes" : `Parent ${i + 1}, ${parent.slice(0, 7)}`, args: diffArgs(parent, oid) }));
  const top = parents.length === 2 ? await conflicts(asStored(git), oid).catch(() => null) : null;
  return top ? [top, ...own] : own;
}

// The Conflicts view, with its text (null: too large), or null if it has none.
async function conflicts(git, oid) {
  const empty = checked((await ask(git, ["hash-object", "-t", "tree", "--no-filters", "/dev/null"], DETAILS)).trim()); // the repo's own hash
  const args = showArgs(["--remerge-diff"], oid, [`--attr-source=${empty}`]), answer = await git(args);
  if (answer.code !== 0 || !answer.stdout.trim()) return null;
  return { id: "conflicts", name: "Conflicts", args, text: fits(answer.stdout) ? answer.stdout : null };
}

// The working tree against the commit. It's read only when the person asks for it.
export const compare = (oid) => ({ id: "work", name: "Working tree", args: diffArgs(checked(oid)) });

// A view's files, as parseDiff gives them ({ files, note }), or what to say instead ({ say }). note: what the working
// tree's view leaves out. Conflicts' text was read by views (null: too large).
export async function loadView(given, { id, args, text }) {
  const git = asStored(given);
  const note = id === "work" && parseStatus(await ask(git, ["status", "--porcelain=v2", "-z", "--untracked-files=normal"], DETAILS)).fresh ? "New files aren't compared" : null;
  let out = text;
  if (out === undefined) {
    const answer = await git(args);
    if (answer.code !== 0) throw failure(answer, DETAILS);
    out = fits(answer.stdout) ? answer.stdout : null;
  }
  if (out === null) return { say: "Too large to preview" };
  const files = parseDiff(out);
  if (files.length) return { files, note };
  return { say: id !== "work" ? "No changes" : note ? "Only new files differ, and they aren't compared" : "The working tree is the same as this commit" };
}

// ---- in the log ----

const ASK_AGAIN_MS = 60000; // before blame.py is asked again
const KEEP = 20; // views kept, and commits' details: the oldest loaded goes first
const LIST_TOP = 132; // the files over a commit's file: the pane under the log is short
const SHOWN = 20000; // characters of a message that are drawn
const keyOf = (...parts) => JSON.stringify(parts);
const SESSIONS = { claude: "a Claude Code", codex: "a Codex", omp: "an omp", opencode: "an OpenCode", pi: "a pi" }; // blame.py's "h"

// The fields diff-view.js reads (as Changes' worktree state has them): one view's files, and its picked file and scroll.
// A click on a line selects nothing here: it calls clicked().
function diffState(id, files, clicked) {
  const order = fileOrder(files);
  return { id, info: {}, entry: "log", level: "diff", scroll: {}, get sel() { return null; }, set sel(_lines) { clicked(); },
    diffs: new Map([["log", { files, order, fi: order[0] ?? 0, view: "diff", commit: true }]]) };
}
// A view as it's kept: { s, note } or { say }.
async function shownView(git, at, view, clicked) {
  const got = await loadView(git, view);
  return got.files ? { s: diffState(at, got.files, clicked), note: got.note } : got;
}

export const detailView = {
  // Once, from initLog. infos: each commit's { print, message, names, more, views }, or { print, error }, by repo and ID
  // (print: the look it was read after). views: each view's { s, note }, { say } or { error }. forges: each repo's
  // { asks, api, info, merged }, with the open pull requests (open, or openError), or { asks, error } (asks: the
  // Refresh it was read after). forging: the forge lookup
  // that's running ({ since, lost }), or null. sessions: blame.py's answer for each commit (asking: while it's asked). forgeGit: how many of the lookups' Git commands are running. opened: the
  // commit a person picked. chosen: { oid, at }, its view's number, or "work". compares: how many times Compare was pressed.
  // logDiff: the diff's own state (diffPane), for the view that shows. Its expand would run Git without READ.
  initDetail() {
    this.logDetails = { infos: new Map(), views: new Map(), forges: new Map(), sessions: new Map(), forging: null, forgeGit: 0, opened: null, chosen: null, compares: 0 };
    const pane = (this.logDiff = diffPane(this, { readOnly: true, afterPick: () => { this.logUi.level = "file"; } })); // the file shows drilled down, and has the keys
    Object.defineProperties(pane, { cur: { get: () => this.detailShown()?.got?.s ?? null }, narrow: { get: () => this.narrow },
      keysAway: { get: () => !this.logInFiles() } });
  },

  // The commit a person picked, while it's picked and listed: { repo, row, print }. Else null.
  detailWanted() {
    const log = this.log, repo = this.logRepo(), { opened } = this.logDetails;
    const row = log?.data && opened === log.picked ? log.data.rows.find((r) => r.oid === opened && !r.uncommitted) : null;
    return row ? { repo, row, print: this.logPane.looks.get(repo)?.print } : null;
  },

  // Whether the picked commit's details have answered without files: its error, or its view's ("No changes", too
  // large, an error).
  detailNoFiles() {
    const want = this.detailWanted(), info = want && this.logDetails.infos.get(keyOf(want.repo, want.row.oid));
    if (info && !info.views) return true;
    const got = this.detailShown()?.got;
    return Boolean(got && !got.s);
  },

  // Its chosen view, with the key it's kept by. Compare's is new each time it's pressed.
  detailView(want, info) {
    const { chosen, compares } = this.logDetails, at = chosen?.oid === want.row.oid ? chosen.at : 0;
    const view = at === "work" ? compare(want.row.oid) : info?.views?.[at];
    return view && { ...view, at, key: keyOf(want.repo, ...view.args, at === "work" ? compares : 0) };
  },

  detailShown() {
    const want = this.detailWanted(), info = want && this.logDetails.infos.get(keyOf(want.repo, want.row.oid)), view = info && this.detailView(want, info);
    return view ? { want, info, view, got: this.logDetails.views.get(view.key) } : null;
  },

  // "info", "view" or null: what's read next, once the log's own reads are done. The branches that have the commit are
  // read again after each new look.
  detailNext() {
    const d = this.logDetails, want = this.detailWanted();
    if (!want) return null;
    const info = d.infos.get(keyOf(want.repo, want.row.oid)), view = info && this.detailView(want, info);
    if (!info || info.print !== want.print) return "info";
    return view && !d.views.has(view.key) ? "view" : null;
  },

  // One step, as logRead is one: it's dropped once it isn't wanted, and a lost one ends with an error.
  async detailRead(step, run, cx) {
    const d = this.logDetails, at = this.changesPane.cur.id, repo = this.logRepo();
    const want = this.detailWanted(), info = d.infos.get(keyOf(repo, want.row.oid)), view = step === "view" ? this.detailView(want, info) : null;
    const [map, key, stamp] = step === "info" ? [d.infos, keyOf(repo, want.row.oid), { print: want.print }] : [d.views, view.key, {}];
    const same = { view: () => this.detailShown()?.view.key === key,
      info: () => { const now = this.detailWanted(); return now?.row.oid === want.row.oid && now.print === want.print; } }[step];
    run.still = () => this.logRepo() === repo && same();
    run.lost = () => remember(map, key, { ...stamp, error: LOST }, KEEP);
    const { git } = this.logGit(run, at, cx);
    let got;
    try { got = await this.detailWork(step, { git, at, want, info, view }); } catch (e) { got = { error: reason(e) }; }
    if (this.logPane.run !== run || !this.logOk(run)) return;
    const { first, ...rest } = got;
    remember(map, key, { ...stamp, ...rest }, KEEP);
    if (first) remember(d.views, first.key, first.got, KEEP);
    cx.notify();
  },

  async detailWork(step, { git, at, want, info, view }) {
    const clicked = () => { this.logUi.level = "file"; }; // the files have the keys (logInFiles)
    if (step === "view") return shownView(git, at, view, clicked);
    const { oid, parents } = want.row, kept = info?.views ? info : null; // only the branches change
    const message = kept?.message ?? await commitMessage(git, oid), held = await holding(git, oid);
    if (kept) return { message, ...held, views: kept.views };
    const listed = await views(git, { oid, parents }), [top] = listed; // Conflicts' text is shown, not kept
    const first = top.text === undefined ? null : { key: keyOf(want.repo, ...top.args, 0), got: await shownView(git, at, top, clicked) };
    return { message, ...held, views: listed.map(({ text, ...each }) => each), first };
  },

  // Which agent's session committed the picked commit, beside the log's read. Asked once; one that Usage hasn't read yet,
  // or a lookup that failed, again after a minute (Usage reads every minute) or on Refresh. Another machine's sessions
  // aren't on this one.
  sessionWake(cx) {
    const { sessions } = this.logDetails, want = this.logWanted() ? this.detailWanted() : null, at = this.changesPane.cur?.id;
    if (!want || at.machine) return;
    const { asks } = this.logPane, { oid } = want.row, key = keyOf(want.repo, oid), had = sessions.get(key);
    if (had && (had.asking || !had.again || (had.asks === asks && Math.abs(Date.now() - had.end) < ASK_AGAIN_MS))) return;
    remember(sessions, key, { ...had, asking: true }, KEEP);
    cx.spawn(async (cx) => {
      let got;
      try {
        const { stdout } = await exec("python3", ["-B", `${appHome()}/mods/usage/blame.py`, "--json", JSON.stringify({ repo: at.repo, oid })], { timeout: LIMIT_MS });
        got = JSON.parse(stdout);
      } catch { got = { failed: true }; } // no Usage or no python3: nothing is said
      remember(sessions, key, { ...got, asks, end: Date.now(), again: Boolean(got.unread || got.failed) }, KEEP);
      cx.notify();
    });
  },

  // The forge's lookup and its merged pull requests, as a task of its own beside the log's read, so a slow gh or glab
  // holds up nothing else. One at a time, only while the log shows, once per repo and Refresh. Its answer is dropped if
  // the repo or the Refresh count has changed. Its one Git command waits its turn, as the log's do, and counts until it
  // ends, even once the lookup is lost (gitBusy).
  forgeWake(cx) {
    const d = this.logDetails, lp = this.logPane, repo = this.logRepo();
    if (d.forging || !repo || !this.logWanted() || d.forges.get(repo)?.asks === lp.asks) return;
    // Lost while the open list was asked for, it keeps what was read before that (task.got).
    const asks = lp.asks, at = this.changesPane.cur.id, task = (d.forging = { since: Date.now(), got: null,
      lost: () => remember(d.forges, repo, task.got ? { asks, ...task.got, openError: NO_LIST } : { asks, error: LOST }, KEEP) });
    cx.spawn((cx) => this.forgeRead(task, { repo, asks, at }, cx));
  },

  async forgeRead(task, { repo, asks, at }, cx) {
    const d = this.logDetails, step = () => { task.since = Date.now(); };
    const turn = async (id, args) => {
      while (this.gitBusy() >= AT_ONCE) await cx.sleep(FRAME_MS);
      d.forgeGit++;
      try { return await runGit(id, args, LIMIT_MS); } finally { d.forgeGit--; step(); }
    };
    let got;
    try {
      await cx.sleep(FRAME_MS);
      const found = await findForge(at, turn); // gh and glab name the project they loaded (find-forge.js)
      step();
      got = { ...found, merged: await found.api.mergedPRs(at, found.info) };
      step();
      // The open ones label their rows, and are in the Branch menu and the window's list. Without them, the rest still shows.
      task.got = { ...got };
      Object.assign(got, await found.api.listPRs(at, found.info, "open", "", LIMIT_MS).then((list) => list.map(({ number, title, headRefOid }) => ({ number, title, headRefOid })))
        .then((open) => ({ open }), (e) => ({ openError: reason(e) })));
    } catch (e) { got = { error: reason(e) }; }
    if (d.forging !== task) return; // lost
    d.forging = null;
    if (this.logRepo() === repo && this.logPane.asks === asks) remember(d.forges, repo, { asks, ...got }, KEEP);
    cx.notify();
    this.forgeWake(cx);
  },

  // Every second: with no step for 35 s, the lookup is lost. It ends with an error, and its answer is ignored.
  endLostForge(cx) {
    const d = this.logDetails, task = d.forging;
    if (!task || Math.abs(Date.now() - task.since) <= LOST_MS) return;
    d.forging = null;
    task.lost();
    cx.notify();
  },

  // Forgets that, and reads it again.
  detailAgain(map, key, cx) { map.delete(key); this.logWake(cx); },

  detailCompare(oid, cx) {
    const d = this.logDetails;
    Object.assign(d, { chosen: { oid, at: "work" }, compares: d.compares + 1 });
    this.logWake(cx);
  },

  // The merged pull requests' { number, oid }, for the rows' labels.
  logMerged() { return this.logDetails.forges.get(this.logRepo())?.merged ?? []; },

  // ---- drawing ----

  // For a commit a person picked: what's read so far, where the layout puts it (log-nav.js). "all" under the log; or a
  // part: "head" (its message and branches, beside the log), "diff" (the views and the diff, under it), "tree" (all but
  // the file, its files standing alone) or "file": each alone drilled down, or "tree" under a panel's log and "file"
  // beside it from 1,100. All but "diff" say that the commit is loading or failed; "file" is drawn there only once its
  // files are read, and draws Compare's note only alone.
  detailPane(t, part = "all") {
    const want = this.detailWanted();
    if (!want) return null;
    const d = this.logDetails, key = keyOf(want.repo, want.row.oid), info = d.infos.get(key), pane = this.logDiff, head = !["diff", "file"].includes(part);
    if (!info?.views && part === "diff") return null;
    const under = part === "all" || part === "diff";
    const box = v_flex().id(head ? "log-detail" : "log-detail-diff").flex_1().min_w(0).min_h(0).border_color(t.border).when(under, (el) => el.border_t(1)).when(part === "head", (el) => el.border_l(1))
      .on_window_mouse_move((e, cx) => { if (pane.bar && e.pressed_button === "left") pane.barMove(e, cx); else pane.bar = null; })
      .on_window_mouse_up("left", () => { pane.bar = null; });
    if (!info) return box.child(this.quiet(t, "Loading the commit…"));
    if (!info.views) return box.child(this.quiet(t, shown(info.error), this.button(t, "log-detail-retry", "Try again", (cx) => this.detailAgain(d.infos, key, cx))));
    const view = this.detailView(want, info);
    return box.when(head, (el) => el.child(this.detailHead(t, want, info, part)))
      .when(part !== "head" && part !== "file", (el) => el.child(this.detailTabs(t, want, info, view)))
      .when(part !== "head", (el) => el.child(this.detailDiff(t, view, d.views.get(view.key), part)));
  },

  // Its message, ID and branches, and what can be done with it. Copy and Open call Herdr only when they're pressed.
  // Over the changes it's the subject, then its author, age, ID and buttons, until the chevron or the subject opens the
  // rest, for every repo (shared MESSAGE); beside the log ("head") it has its own column and is always open.
  detailHead(t, { repo, row }, info, part) {
    const [subject, ...rest] = info.message.slice(0, SHOWN).split("\n"), body = rest.join("\n").trim();
    const forge = this.logDetails.forges.get(repo), url = forge?.api?.commitUrl(forge.info, row.oid) ?? null;
    const on = info.names.length ? `On ${info.names.map(shown).join(", ")}${info.more ? ` and ${info.more} more` : ""}` : "On no branch";
    // The branches as chunks, a name to each, that wrap whole: only a name wider than the line is cut (the tooltip has it).
    const names = info.names.map(shown), bits = names.length ? [...names.map((n, i) => `${i ? "" : "On "}${n}${i < names.length - 1 ? "," : ""}`), ...(info.more ? [`and ${info.more} more`] : [])] : ["On no branch"];
    const co = row.coAuthors ?? [], named = co.slice(0, NAMES).map((value) => shown(value.split("<", 1)[0].trim() || value)); // a name, else its email
    const by = `${shown(row.author)}${co.length ? ` with ${named.join(", ")}${co.length > NAMES ? ` and ${co.length - NAMES} more` : ""}` : ""}`;
    const made = this.logDetails.sessions.get(keyOf(repo, row.oid)) ?? {}, [, month, day, year] = String(new Date(made.start)).split(" ");
    const session = SESSIONS[made.h] ? `Committed in ${SESSIONS[made.h]} session, started ${Number(day)} ${month} ${year}`
      : made.unread ? "Usage hasn't read the latest sessions yet, so this commit's isn't known" : null;
    const when = Number.isFinite(Date.parse(row.at)) ? ago(row.at) : null;
    const fold = part !== "head", open = !fold || shared(MESSAGE) === true, flip = (cx) => { setShared(MESSAGE, !open); cx.notify(); };
    return v_flex().flex_none().px(16).py(10).gap(6).border_b(1).border_color(t.border)
      .child(h_flex().flex_none().gap(8).items_start()
        .child(div().id("log-subject").flex_1().min_w(0).max_h(44).overflow_hidden().text_size(15).line_height("22px").font_semibold().tooltip(shown(subject)).when(fold, (el) => el.cursor_pointer().on_click((_e, cx) => flip(cx)))
          .child(shown(subject) || "No message"))
        .when(fold, (el) => el.child(this.iconBtn("log-more", open ? "chevron-up" : "chevron-down", open ? "Hide the message" : "Show the message", flip))))
      .child(h_flex().id("log-line").flex_none().gap(8).items_center().text_size(12).text_color(t.muted)
        .when(!open, (el) => el.child(div().min_w(0).truncate().child(shown(row.author)))) // open, "log-by" says who
        .when(Boolean(when), (el) => el.child(div().flex_none().child(when === "now" ? when : `${when} ago`)))
        .child(div().flex_1().child(row.oid.slice(0, 7)))
        .child(this.iconBtn("log-copy", "copy", "Copy the commit's ID", (cx) => cx.write_to_clipboard(row.oid)))
        .when(Boolean(url), (el) => el.child(this.iconBtn("log-open", "external-link", "Open on the web", (cx) => cx.open_url(url))))
        .child(this.iconBtn("log-compare", "git-compare", "Compare with the working tree", (cx) => this.detailCompare(row.oid, cx))))
      .when(open && Boolean(body), (el) => el.child(v_flex().id("log-message").max_h(160).overflow_y_scrollbar().text_size(12).text_color(t.muted)
        .children(body.split("\n").map((line) => div().min_h(16).child(writtenOut(line))))))
      .when(open, (el) => el.child(div().id("log-by").flex_none().min_w(0).truncate().text_size(12).text_color(t.dim).child(by)))
      .when(open && Boolean(session), (el) => el.child(h_flex().flex_none().gap(4).items_center()
        .child(div().id("log-session").min_w(0).truncate().text_size(12).text_color(t.dim).child(session))
        .when(Boolean(made.id), (row) => row.child(this.iconBtn("log-session-copy", "copy", "Copy the session's ID", (cx) => cx.write_to_clipboard(made.id))))))
      .when(open, (el) => el.child(h_flex().id("log-on").flex_none().min_w(0).max_h(48).overflow_hidden().flex_wrap().gap_x(4).text_size(12).line_height("16px").text_color(t.dim).tooltip(on) // three lines
        .children(bits.map((bit) => div().min_w(0).truncate().child(bit)))));
  },

  detailTabs(t, want, info, view) {
    const tab = (id, label, at) => {
      const on = view.at === at;
      return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
        .when(on, (el) => el.bg(t.selected).font_medium()).when(!on, (el) => el.text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { if (!on) { this.logDetails.chosen = { oid: want.row.oid, at }; this.logWake(cx); } cx.notify(); })
        .child(label);
    };
    return h_flex().flex_none().px(12).py(6).gap(4).border_b(1).border_color(t.border)
      .children(info.views.map((each, i) => tab(`log-view-${i}`, each.name, i)))
      .when(view.at === "work", (el) => el.child(tab("log-view-work", "Working tree", "work")));
  },

  // The view's files (wide: with their tree), drawn by diff-view.js with the log's own state. part: "tree" or "file"
  // draws only that.
  detailDiff(t, view, got, part) {
    const pane = this.logDiff;
    if (!got) return this.quiet(t, "Loading the changes…");
    if (got.error) return this.quiet(t, shown(got.error), this.button(t, "log-view-retry", "Try again", (cx) => this.detailAgain(this.logDetails.views, view.key, cx)));
    if (got.say) return this.quiet(t, got.say);
    const { s } = got, d = s.diffs.get("log");
    // Side by side where there's room; over the file, a list of one file would only take its place.
    const both = !["tree", "file"].includes(part) && !this.logNarrow(), place = this.logFileRoom(part) >= LIST.stackAt ? "side" : "top", worth = place === "side" || d.files.length > 1;
    const list = part === "tree" ? pane.treeColumn(t, s, d, "full") : both && worth && listShown() ? pane.treeColumn(t, s, d, place) : null;
    const file = part === "tree" ? list : v_flex().flex_1().min_w(0).min_h(0).child(pane.fileHead(t, s, d, both && worth && !list)).when(pane.finding, (el) => el.child(pane.findBar(t, d))).child(pane.diff(t, s, d, pane.layout(s, d)));
    return v_flex().flex_1().min_h(0)
      .when(Boolean(got.note) && (part !== "file" || this.logLayout() === "file"), (el) => el.child(div().flex_none().px(16).py(6).border_b(1).border_color(t.border).text_size(12).text_color(t.muted).child(got.note)))
      .child(pane.filesAnd(place, both && list && (place === "top" ? list.max_h(LIST_TOP) : list), file));
  },
};
