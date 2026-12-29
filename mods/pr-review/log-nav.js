// The Git log's window: methods of PrReview, which log-view.js adds. Beside the log, a list of worktrees, branches, open
// pull requests, remotes and tags, each with how far it's behind the default branch, and a mark on a worktree whose
// commits would conflict with it. A click on a row sets the Branch filter, as the Branch menu does. Then the columns:
// the list, the log over the diff, and the details; the details under the log when there's less room; and under 760
// px one at a time (logLayout). The panel has no list: from 1,100 px the log with a picked commit under it, beside the
// commit's file; then the log over the details, and under 480 px the same drill-down.
//
// The conflict checks are a task of their own beside the log's read, as the forge lookup is (log-detail.js): only for
// worktrees, only while the window's list shows, at most two at a time, and once per pair of commits. Each command
// waits its turn and counts in gitBusy, with a 30 s limit. An answer is dropped if the repo or the Refresh count has
// changed. A check Git couldn't finish is asked again only after a Refresh, and one with no step for 35 s is lost.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { agents, exec, panes } from "herdr";
import { agentsIn } from "./changes-lib.js";
import { READ, conflictsWith, isMergeCheck } from "./git-read.js";
import { FULL_ID, filterable, folderName, headsOf } from "./log-lib.js";
import { AT_ONCE, FRAME_MS, LIMIT_MS, LOST_MS, logLive, remember } from "./log-live.js";
import { shown, tip } from "./log-draw.js";
import { LIST_ROOM, URGENT, icon, mark, thousands } from "./ui.js";
import { DETAILS_W, LIST_W } from "./log-sizes.js";

// The columns' sizes are log-sizes.js's (dragged, or their defaults); the layouts change at the defaults' widths.
const LIST_H = 200; // the list's height over the log, in a window under 760 px
const ROW_H = 28;
export const LOG_NARROW = 480; // the panel's width below which the log drills down (Pull requests and Changes: NARROW)
const THREE = LIST_W + DETAILS_W + 640; // the window's width from which the log keeps 640 px between the other two
const WIDE = 440 + 660; // the panel's width from which the file has a column of its own
const CHECKS = 2; // at once
const KEPT = 200; // pairs' answers kept, and those Git couldn't give
// A check's command as it's run: what's really stored, as the log reads it, and for its merge-tree calls no download in
// a partial clone (Git then exits with 128).
export const navArgs = (args) => [...READ, "--no-replace-objects", ...(isMergeCheck(args) ? ["--no-lazy-fetch"] : []), ...args];
const pairOf = (base, head) => `${base} ${head}`; // conflictsWith's own key, so a lost check is forgotten there too
const title = (base, { files }) => `Would conflict with ${shown(base?.name)}${files ? `: ${files} file${files === 1 ? "" : "s"}` : ""}. Uncommitted changes aren't included.`;
const lists = new WeakMap(); // each read's list, and what else it was made from

// Each worktree's agents' most urgent state (URGENT), or null, by its path. Herdr's agents and panes are read once, and
// each worktree's agents are found once: the log's draw asks this once, for its list and the window's alike. roots: the
// worktrees to answer for, if not all; every one in trees still counts, so an agent in one inside another is only there.
export function agentStates(trees, machine, roots = trees) {
  const all = agents(), where = panes(), tops = trees.map(({ path }) => path);
  return new Map(roots.map(({ path }) => {
    const here = agentsIn(path, machine, all, where, tops);
    return [path, Object.keys(URGENT).find((k) => here.some((a) => a.status === k)) ?? null];
  }));
}

// The window's list, in groups: Worktrees, Branches, Open pull requests, Remotes and Tags, each only if it has rows.
// worktrees: look's, each with its agent's `state` (unknown ones are left out); branches: readBranches'; prs: the forge's
// open pull requests ({ number, title, headRefOid }); conflicts: the answer for each worktree's HEAD ({ files } or
// null), by its commit. Each row is { group, name, behind, conflict, state, filter }: behind is null unless it's more
// than 0; filter is the ref a click puts in the Branch filter (a detached worktree's commit; for a pull request, a branch
// here at its head commit), or null if there's none. Names aren't written out: the drawing does that.
export function navRows({ worktrees, branches, prs, conflicts }) {
  const refs = branches ?? [], behindOf = new Map(refs.map((b) => [b.ref, b.behind])), at = headsOf(branches);
  const row = (group, name, filter, behind, more) => ({ group, name, behind: behind > 0 ? behind : null, conflict: null, state: null, filter, ...more });
  const kind = (k, group) => refs.filter((b) => b.kind === k).map((b) => row(group, b.name, b.ref, b.behind));
  return [
    ...filterable(worktrees).map(({ path, ref, head, state }) =>
      row("Worktrees", folderName(path), ref ?? head, ref ? behindOf.get(ref) : null, { conflict: conflicts.get(head) ?? null, state: state ?? null })),
    ...kind("branch", "Branches"),
    ...(prs ?? []).map(({ number, title: name, headRefOid }) => {
      const head = at.get(headRefOid);
      return row("Open pull requests", `#${number} ${name}`, head?.ref ?? null, head?.behind);
    }),
    ...kind("remote", "Remotes"),
    ...kind("tag", "Tags"),
  ];
}

export const logNav = {
  // Once, from initLog, after logUi. cache: conflictsWith's. marks: each pair's answer ({ files } or null). tried: the
  // Refresh count when each pair Git couldn't answer was asked. running: each pair's check ({ since, asks }). git: how
  // many of their commands are running. seq: how many answers were kept.
  initNav() {
    this.logNav = { cache: new Map(), marks: new Map(), tried: new Map(), running: new Map(), git: 0, seq: 0 };
  },

  gitBusy() { return logLive.gitBusy.call(this) + this.logNav.git; },

  logWake(cx) {
    logLive.logWake.call(this, cx);
    this.navWake(cx);
  },

  // What the log shows. A window: "three" (the list, the log over the diff, the details) or "two" (the list, then the log
  // over the details); a panel: "beside" from 1,100 px (the log over the commit and its files, beside the file) or "over"
  // (the log over the details), and "over" before its first size. A window under 760 px, or a panel under 480, drills
  // down: "list" (a window's list over the log; a panel's log), "commit" (its details and files) or "file".
  logLayout() {
    if (this.panel && !this.logNarrow()) return (this.width ?? 0) >= WIDE ? "beside" : "over";
    if (!this.panel && this.W >= LIST_ROOM) return this.W >= THREE ? "three" : "two";
    const { level } = this.logUi;
    return level !== "list" && this.detailWanted() ? level : "list";
  },

  // Whether the picked commit's files have the keys, not the list. Drilled down, while they show; else once one of its
  // files or lines is clicked (level "file"), until Esc or a click on a row.
  logInFiles() {
    const layout = this.logLayout();
    if (layout === "commit" || layout === "file") return true;
    return layout !== "list" && this.logUi.level === "file" && Boolean(this.detailWanted()) && !this.detailNoFiles();
  },

  // A log row's width: the panel's less the file column, or the window's less the list and the details beside the log,
  // and their borders.
  logRowWidth() {
    const layout = this.logLayout(), picked = Boolean(this.detailWanted()), { list, details, file } = this.sizesNow();
    if (this.panel) return (this.width ?? LIST_ROOM) - 2 - (layout === "beside" && picked ? file : 0);
    return this.W - 2 - (layout === "three" || layout === "two" ? list + 1 + (layout === "three" && picked ? details : 0) : 0);
  },

  // The room a picked commit's files and file have: the panel's, or the window's less the list (and, in three columns,
  // the details).
  logFileRoom(part) {
    if (this.panel) return (this.width ?? LIST_ROOM) - 2;
    const { list, details } = this.sizesNow(), layout = this.logLayout();
    return this.W - 2 - (layout === "list" ? 0 : list + 1) - (part === "diff" ? details : 0);
  },

  // A panel's under LOG_NARROW: the log drills down there.
  logNarrow() { return Boolean(this.panel) && (this.width ?? Infinity) < LOG_NARROW; },

  // A panel's new size (main.js). If the log's layout changes, the list's height does too: the picked row is scrolled
  // back into view. Made narrower than LOG_NARROW, it keeps whether a file had the keys; made wider again, a file opened
  // only in the drill-down gives them back to the list, and the level is the commit's, so narrower drills back to it.
  navResize(width) {
    const was = this.tab === "log" && this.logLayout(), drilled = this.logNarrow(), lu = this.logUi;
    this.width = width;
    this.sized();
    if (!drilled && this.logNarrow()) lu.held = lu.level === "file";
    else if (drilled && !this.logNarrow() && lu.level === "file" && !lu.held) lu.level = "commit";
    const i = was && was !== this.logLayout() ? this.log?.data?.rows.findIndex(({ oid }) => oid === this.log.picked) ?? -1 : -1;
    if (i >= 0) this.logUi.scroll.scroll_to_item(i);
  },

  navShows() { return !this.panel && ["three", "two", "list"].includes(this.logLayout()) && this.logWanted(); },

  // Back from a file to its commit, and from a commit to the list, closing the diff's find: it's drawn only with the
  // file. Not drilled down, the keys go back from the files to the list. Whether there was one.
  navBack() {
    const layout = this.logLayout();
    if (layout !== "commit" && layout !== "file") {
      if (!this.logInFiles()) return false;
      this.logUi.level = "commit";
      return true;
    }
    Object.assign(this.logUi, { level: layout === "file" ? "commit" : "list", held: false }); // a file opened after it is the drill-down's
    if (this.logDiff.finding) this.logDiff.closeFind();
    return true;
  },

  // ---- conflict checks ----

  // Each known worktree's HEAD with the default branch, once the log's read has ended: not that commit, nor one that
  // isn't behind it, and only the first 200.
  navPairs() {
    const log = this.log, base = log?.data?.base;
    if (!log || log.loading || !FULL_ID.test(base?.oid ?? "")) return [];
    const behind = new Map((log.data.branches ?? []).map((b) => [b.ref, b.behind]));
    return (log.data.worktrees ?? []).filter(({ files, ref, head }) => files !== null && FULL_ID.test(head ?? "") && head !== base.oid && behind.get(ref) !== 0)
      .slice(0, KEPT).map(({ head }) => ({ base: base.oid, head, pair: pairOf(base.oid, head) })); // more would push answers out, to be asked again
  },

  // Lets a lost check go, then starts what's wanted while the list shows. It runs in draws too, so it only sets and spawns.
  navWake(cx) {
    const ln = this.logNav, lp = this.logPane, now = Date.now();
    for (const [pair, task] of ln.running) {
      if (Math.abs(now - task.since) <= LOST_MS) continue; // abs: the clock can be set back
      ln.running.delete(pair);
      ln.cache.delete(pair);
      remember(ln.tried, pair, task.asks, KEPT);
    }
    if (!this.navShows()) return;
    const repo = this.logRepo(), { asks } = lp;
    for (const { base, head, pair } of this.navPairs()) {
      if (ln.running.size >= CHECKS) return;
      if (ln.marks.has(pair) || ln.running.has(pair) || ln.tried.get(pair) === asks) continue;
      const task = { since: now, asks };
      ln.running.set(pair, task);
      cx.spawn((cx) => this.navCheck(task, { base, head, pair, repo, at: this.changesPane.cur.id }, cx));
    }
  },

  async navCheck(task, { base, head, pair, repo, at }, cx) {
    const ln = this.logNav;
    let failed = false; // Git didn't answer 0 or 1: an older Git, a partial clone, a time limit
    const git = async (args) => {
      while (this.gitBusy() >= AT_ONCE) { await cx.sleep(FRAME_MS); task.since = Date.now(); } // waiting isn't lost

      ln.git++;
      try {
        const answer = await exec("git", navArgs(args), { cwd: at.repo, on: at.machine, timeout: LIMIT_MS });
        if (answer.code !== 0 && answer.code !== 1) failed = true;
        return answer;
      } catch (e) { failed = true; throw e; } finally { ln.git--; task.since = Date.now(); }
    };
    await cx.sleep(FRAME_MS);
    const got = await conflictsWith(git, base, head, ln.cache); // it never rejects
    if (ln.running.get(pair) !== task) return; // lost
    ln.running.delete(pair);
    if (failed) ln.cache.delete(pair);
    if (this.logRepo() === repo && this.logPane.asks === task.asks) {
      if (failed) remember(ln.tried, pair, task.asks, KEPT);
      else { remember(ln.marks, pair, got, KEPT); ln.seq++; }
      cx.notify();
    }
    this.navWake(cx);
  },

  // ---- drawing ----

  // The log around logBody's own (`body`: the bar, notes, list and Load more): a commit or a file drilled down, else the
  // window's list beside it, and in three columns a picked commit's details; a panel's picked commit's file beside it from
  // 1,100 px, blank until the view's files are read. states: agentStates'. The log has the dividers' strips (log-sizes.js).
  navFrame(t, log, body, states) {
    const layout = this.logLayout(), sizes = this.sizesNow();
    if (layout === "commit" || layout === "file") {
      return v_flex().flex_1().min_w(0).min_h(0).h_full()
        .child(h_flex().id("log-drill").flex_none().h(36).px(8).items_center().border_b(1).border_color(t.border)
          .child(this.iconBtn("log-back", "chevron-left", "Back", () => this.navBack())))
        .child(this.detailPane(t, layout === "commit" ? "tree" : "file"));
    }
    if (layout === "beside" && this.detailWanted()) {
      const file = v_flex().id("log-file").w(sizes.file).flex_none().min_h(0).border_l(1).border_color(t.border).relative()
        .when(Boolean(this.detailShown()?.got?.s), (el) => el.child(this.detailPane(t, "file"))).child(this.sizeSide(t, "log"));
      return h_flex().flex_1().min_w(0).min_h(0).h_full().items_stretch().child(body).child(file);
    }
    if (this.panel) return body;
    const details = layout === "three" ? this.detailPane(t, "head") : null, list = this.navList(t, log, states);
    if (layout === "list") return v_flex().flex_1().min_w(0).min_h(0).h_full().child(list.h(LIST_H).border_b(1)).child(body);
    return h_flex().flex_1().min_w(0).min_h(0).h_full().items_stretch().child(list.w(sizes.list).border_r(1)).child(body.relative().child(this.sizeSide(t, "list")))
      .when(Boolean(details), (el) => el.child(details.w(sizes.details).flex_none().relative().child(this.sizeSide(t, "details"))));
  },

  // What's under the log, with its divider's strip on its top border: the window's diff, 290 px high until dragged (three
  // columns); a panel's commit and its files (beside) or the details (two, or a panel's over), with the height the log
  // leaves them until dragged; or nothing.
  navUnder(t, layout) {
    if (layout === "three") return this.detailPane(t, "diff")?.h(this.sizesNow().diff).flex_none().relative().child(this.sizeUnder(t, "diff")) ?? null;
    const pane = layout === "beside" ? this.detailPane(t, "tree")?.border_t(1) : layout === "two" || layout === "over" ? this.detailPane(t) : null;
    if (!pane) return null;
    const { under } = this.sizesNow();
    return pane.relative().on_size_change((size, cx) => this.sizeMeasured("underH", size, cx))
      .when(under != null, (el) => el.h(under).flex_none()).child(this.sizeUnder(t, "under"));
  },

  // The list, drawn only where it's on screen, and why there are no pull requests in it if the forge couldn't list them.
  navList(t, log, states) {
    const items = this.navItems(log, states), { refs } = log.filter, { base } = log.data, why = this.logDetails.forges.get(this.logRepo())?.openError;
    const draw = ({ start, end }) => items.slice(start, end).map((it, k) => {
      if (it.header) return div().h(ROW_H).px(12).pt(10).text_size(11).text_color(t.dim).child(it.header);
      return h_flex().h(ROW_H).px(12).gap(8).items_center().text_size(12)
        .when(it.filter !== null && refs.includes(it.filter), (el) => el.bg(t.selected))
        .when(it.filter !== null, (el) => el.cursor_pointer()).when(it.filter === null, (el) => el.text_color(t.muted))
        .when(Boolean(it.state), (el) => el.child(mark(t, it.state)))
        .child(div().flex_1().min_w(0).truncate().child(shown(it.name)))
        .when(it.behind !== null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`${thousands(it.behind)} behind`)))
        .when(Boolean(it.conflict), (el) => el.child(div().id(`log-nav-conflict-${start + k}`).flex_none().tooltip(title(base, it.conflict))
          .child(icon("triangle-alert").size(12).text_color(t.muted))));
    });
    return v_flex().id("log-nav").flex_none().min_h(0).border_color(t.border)
      .child(div().relative().flex_1().min_h(0)
        .child(v_virtual_list("log-nav-rows", items.length, ROW_H, (i) => items[i].key, draw).size_full()
          .on_item_click((key, cx) => { this.navPick(key, cx); cx.notify(); }))
        .child(Scrollbar.vertical("log-nav-rows").absolute().inset_0()))
      .when(Boolean(why), (el) => el.child(div().id("log-nav-prs-error").flex_none().px(12).py(6).border_t(1).border_color(t.border)
        .text_size(11).text_color(t.muted).tooltip(tip(why)).child("Couldn't list open pull requests")));
  },

  // navRows' rows with their groups' headers, made again only when the read, the forge, an answer or an agent's state changes.
  navItems(log, stateOf) {
    const ln = this.logNav, { data } = log, trees = data.worktrees ?? [], states = trees.map(({ path }) => stateOf.get(path) ?? null);
    const forge = this.logDetails.forges.get(this.logRepo()), made = lists.get(data), key = states.join(" ");
    if (made?.forge === forge && made.seq === ln.seq && made.key === key) return made.items;
    const base = data.base?.oid, conflicts = new Map(trees.map(({ head }) => [head, (base && ln.marks.get(pairOf(base, head))) ?? null]));
    const rows = navRows({ worktrees: trees.map((w, i) => ({ ...w, state: states[i] })), branches: data.branches, prs: forge?.open, conflicts });
    const items = rows.flatMap((row, i) => [...(row.group === rows[i - 1]?.group ? [] : [{ header: row.group, key: `h\0${row.group}` }]),
      { ...row, key: `${i}\0${row.filter ?? ""}` }]);
    lists.set(data, { forge, seq: ln.seq, key, items });
    return items;
  },

  // A row's click: its ref becomes the Branch filter, or the filter is cleared if that's all it has.
  navPick(key, cx) {
    const ref = key.slice(key.indexOf("\0") + 1), filter = this.log?.filter;
    if (key.startsWith("h\0") || !ref || !filter) return;
    this.logFilter({ refs: filter.refs.length === 1 && filter.refs[0] === ref ? [] : [ref] }, cx);
  },
};
