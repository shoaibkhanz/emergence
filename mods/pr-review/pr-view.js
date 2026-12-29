// An open PR or compare: its header, its commits, and which of its parts shows. They're methods of PrReview, which
// main.js adds.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, run } from "herdr";
import { parseDiff, ago, anchorThreads, logRef, branchesHere } from "./lib.js";
import { fileOrder, fileTree, listShown } from "./file-list.js";
import { icon, field, git, mark, shown } from "./ui.js";
import { SAFE_DIFF, agentsIn, whoHere } from "./changes-lib.js";
import { healthItems } from "./health.js";
import { writtenOut } from "./log-draw.js";
import { FULL_ID } from "./log-lib.js";
import { viewedCount } from "./viewed.js";

const LINE = 28; // a line of the header's buttons
const TIGHT = 480; // the header's room under which Browse pull requests goes under the title, not beside it
const RAIL_ROOM = 280 + 260 + 500; // the PR list, the file list and a readable diff
const NOT_HERE = "This branch isn't on this computer.", BEHIND = "This branch here is behind the pull request. Fetch it to see the newest commit.";

export const prView = {
  // Narrow the entry to one commit's own changes (oid), or back to all of them (null). Comments stay on all changes:
  // their lines are the whole PR's. A file shown stays shown when the commit touches it.
  pickCommit(s, d, oid, cx) {
    if (d.loading) return; // the whole diff first: it's what "All changes" goes back to
    d.pane = null;
    s.sel = null;
    if (oid === d.commit) return;
    const keep = d.files?.[d.fi]?.path, show = (v) => { const at = v.files.findIndex((f) => f.path === keep); Object.assign(d, v, { fi: at >= 0 ? at : v.order[0] ?? 0 }); s.scroll[s.entry] = 0; };
    d.full ??= { files: d.files, order: d.order };
    d.commit = oid;
    if (!oid) { show(d.full); d.full = null; return; }
    const had = d.byCommit?.get(oid);
    if (had) return show(had);
    d.commitLoading = true;
    cx.spawn(async (cx) => {
      try {
        const files = parseDiff(s.entry === "local" ? await git(s.id, ["show", "--no-show-signature", "--format=", ...SAFE_DIFF, "--diff-merges=first-parent", "--end-of-options", oid]) : await s.api.commitDiff(s.id, s.info, oid));
        const v = { files, order: fileOrder(files) };
        (d.byCommit ??= new Map()).set(oid, v);
        if (d.commit === oid) show(v);
        d.commitError = null;
      } catch (e) { d.commitError = e.message; }
      d.commitLoading = false;
      cx.notify();
    });
  },

  // The comment box, a reply or edit, and the find bar are drawn only with the diff. Each draw: if the layout step has
  // changed (narrow, the tree over the diff, the tree beside it) while lines are selected, a reply or edit is open or
  // find is, the diff shows. Only on the change, so the narrow Back still goes back. The step is the repo's: one crossed
  // while another repo shows is seen when it's back.
  diffStays() {
    const s = this.cur;
    if (!s) return;
    const step = this.narrow ? "narrow" : this.side() ? "side" : "stacked", was = s.step;
    s.step = step;
    const d = was && was !== step && s.entry != null && (s.sel || this.draft || this.finding) && s.diffs.get(s.entry);
    if (d) s.level = "diff";
  },

  // The PR list beside an open PR: in a panel by its width (from RAIL_ROOM there's room for the list, the files and the
  // diff), in a window always, until ⌘\ or its button is pressed, then by the press.
  railOn() { return !this.alone && (this.railOpen ?? (!this.panel || (this.width ?? Infinity) >= RAIL_ROOM)); },
  toggleRail() { this.railOpen = !this.railOn(); },

  // ---- main: entry header, files, diff ----

  // The selected entry's diff state, PR, files, title and branch line.
  entryInfo(s) {
    const d = s.diffs.get(s.entry);
    const local = s.entry === "local";
    const pr = local ? null : s.prs?.find((p) => p.number === s.entry) ?? d.pr;
    const base = local ? this.baseOf(s) : pr?.baseRefName ?? s.info.defaultBranch, head = local && this.headOf(s);
    return {
      d, local, pr, files: d.files ?? [],
      title: shown(pr?.title ?? (local ? `Changes on ${this.headName(s)}` : "Pull request")),
      // what the compare holds: only what the head adds since the two split (the merge-base); the base's own changes since don't show
      sub: pr ? `${shown(pr.headRefName)} into ${shown(base)}` : head ? `What it adds to ${base}, since they split` : local ? `What it adds to ${base}, since they split, with what isn't committed` : "",
      quiet: d.loading && !d.files ? "Loading diff…" : d.error ?? (d.files?.length ? null : "No changes"),
    };
  },

  threadsBanner(t, d) {
    return div().px(16).py(8).text_size(12).text_color(t.blocked).border_b(1).border_color(t.border).child(`Comments unavailable: ${d.threadsError}`);
  },

  // What's over an entry's files: its header, its branch picker, the commit it's narrowed to, and what went wrong.
  // bare: the drill-down's diff level, without the header.
  entryTop(t, s, bare) {
    const info = this.entryInfo(s), { d, local, pr } = info;
    return v_flex().flex_1().min_w(0).h_full()
      .when(!bare, (el) => el.child(v_flex().id("pr-head").flex_none().px(16).pt(10).pb(8).gap(6).border_b(1).border_color(t.border).children(local ? this.compareTop(t, s, info) : this.prTop(t, s, info))))
      .when(!bare && Boolean(pr) && Boolean(d.logNote), (el) => el.child(div().id("pr-log-note").px(16).py(8).text_size(12).text_color(t.muted)
        .border_b(1).border_color(t.border).child(d.logNote)))
      .when(!bare && local && Boolean(this.basePick), (el) => el.child(div().mx(12).mt(8).max_w(480).flex_none().rounded(8).overflow_hidden()
        .border_1().border_color(t.border).shadow_lg().child(this.basePicker(t, s)))) // under the header's pickers
      .when(Boolean(d.commit), (el) => el.child(this.commitBar(t, s, d)))
      .when(Boolean(d.threadsError) && !d.pane && !info.quiet, (el) => el.child(this.threadsBanner(t, d)));
  },

  // The open entry: its files and the picked one's diff. With room the file list sits beside the diff; without, above it
  // (file-list.js).
  main(t, s, bare) {
    // Centred on the whole panel, not just the room beside the 280px list (+1 border) that's always shown here.
    if (s.entry == null) return this.quiet(t, "Pick a pull request, or Compare branches, to see its changes.").pr(281);
    const { d, quiet } = this.entryInfo(s), top = this.entryTop(t, s, bare);
    if (d.pane) return top.child(this.paneView(t, s, d));
    if (quiet) return top.child(this.quiet(t, quiet));
    const L = this.layout(s, d), list = !bare && listShown(), place = this.side() ? "side" : "top";
    return top.child(this.filesAnd(place, list && this.treeColumn(t, s, d, place),
      v_flex().flex_1().min_w(0).min_h(0).child(this.fileHead(t, s, d, !bare && !list)).when(Boolean(this.finding), (el) => el.child(this.findBar(t, d))).child(this.diff(t, s, d, L))
        .when(Boolean(L.range) && !this.dragging && !d.commit, (el) => el.child(this.composerCard(t, s, d, L.range)))));
  },

  // The way to the PR list: beside the title while it's hidden, or, with no room for it, what goes back to it. Shown
  // beside the PR, a button hides it.
  browseBtn(t, s) {
    if (this.railOn()) return this.iconBtn("rail-toggle", "panel-left-close", "Hide pull requests  ⌘\\", () => this.toggleRail());
    return this.button(t, this.alone ? "pr-back" : "rail-toggle", h_flex().gap(6).items_center().child(icon("git-pull-request").size(13).flex_none()).child("Browse pull requests"),
      () => (this.alone ? this.browse(s) : this.toggleRail())).tooltip(`The list, its search and Compare branches${this.alone ? "" : "  ⌘\\"}`);
  },

  // The header's lines: what's open beside the way to the list, the facts, then what can be done.
  headLines(t, s, title, facts, actions) {
    const room = this.room(), browse = this.narrow ? null : this.browseBtn(t, s), shown = this.railOn(), under = room < TIGHT && !shown;
    const line = () => h_flex().min_w(0).flex_wrap().items_center().gap_y(4);
    return [h_flex().min_w(0).gap(8).items_start().when(shown, (el) => el.child(browse)).child(title).when(Boolean(browse) && !shown && !under, (el) => el.child(browse)),
      line().gap_x(14).text_size(12).text_color(t.muted).children(facts.filter(Boolean)),
      line().gap_x(4).children([under && browse, ...actions].filter(Boolean))];
  },

  // How much it changes, and how many files are viewed while the file list, which says it, is hidden.
  tallies(t, s, d) {
    const files = d.files ?? [], seen = this.viewedOf(s, d), sum = (key) => files.reduce((n, f) => n + f[key], 0);
    return [files.length > 0 && this.counts(t, sum("additions"), sum("deletions")), seen && !this.narrow && !listShown() && this.viewedTally(t, seen)];
  },

  // The compare: its two branches, each its own picker (long names stay whole), then what it holds.
  compareTop(t, s, { d, sub }) {
    const label = (text) => div().flex_none().text_size(13).text_color(t.muted).child(text);
    const sides = h_flex().flex_1().min_w(0).flex_wrap().gap_x(8).gap_y(4).items_center()
      .child(label("Changes on"))
      .child(this.sideChip(t, s, "head"))
      .child(h_flex().id("swap-sides").size(26).flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_size(14)
        .text_color(t.dim).hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip("Swap: show what the other branch adds")
        .on_mouse_down("left", field).on_click((_e, cx) => { this.swapSides(s, cx); cx.notify(); }).child("⇄"))
      .child(label("against"))
      .child(this.sideChip(t, s, "base"));
    return this.headLines(t, s, sides, [div().min_w(0).child(sub), ...this.tallies(t, s, d)], [d.commits?.length > 0 && this.paneToggle(t, d, "commits")]);
  },

  // A PR: its number and title as text, up to three lines; then its state, checks, conflicts, author, branches, size and
  // who's working on it here; then the next open comment, its conversation, its commits, and where else it can be seen.
  prTop(t, s, { d, pr, title, sub }) {
    const name = h_flex().flex_1().min_w(0).gap(8).items_start().text_size(16).line_height("24px")
      .child(div().flex_none().text_color(t.dim).child(`#${s.entry}`))
      .child(div().id("pr-title").flex_1().min_w(0).max_h(72).overflow_hidden().font_semibold().tooltip(title).child(title));
    const when = pr && ago(pr.updatedAt);
    return this.headLines(t, s, name, pr ? [this.stateChip(t, pr), ...this.health(t, d, pr),
      div().flex_none().child(`${shown(pr.author?.login)}, ${when}${when === "now" ? "" : " ago"}`),
      div().id("pr-branches").min_w(0).truncate().tooltip(sub).child(sub), ...this.tallies(t, s, d), this.workingHere(t, s, pr)] : this.tallies(t, s, d),
    [this.nextOpenBtn(t, s, d), d.talk && this.paneToggle(t, d, "talk"), d.commits?.length > 0 && this.paneToggle(t, d, "commits"),
      pr && this.headBtn(t, "pr-compare", "Compare branches", `Open ${shown(pr.headRefName)} against ${shown(pr.baseRefName)} in Compare branches, to swap them or pick another base`, (cx) => this.comparePR(s, pr, cx)),
      pr && this.logShows(s, pr) && this.headBtn(t, "pr-log", "Show in Git log", `Show ${shown(pr.headRefName)} in the Git log, at the PR's head commit`, (cx) => this.showInLog(s, pr, cx))]);
  },

  headBtn(t, id, label, tip, press) {
    return h_flex().id(id).h(LINE).px(8).flex_none().items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
      .hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => { press(cx); cx.notify(); }).child(label);
  },

  // The most urgent agent in a worktree here that's on the PR's own branch: a click goes to it.
  workingHere(t, s, pr) {
    const on = pr.state === "OPEN" && pr.isCrossRepository === false ? (s.trees ?? []).filter((w) => w.branch === pr.headRefName) : [];
    if (!on.length) return null;
    const all = agents(), where = panes(), tops = s.trees.map((w) => w.path);
    const who = whoHere(on.flatMap((w) => agentsIn(w.path, s.id.machine, all, where, tops)));
    return who && h_flex().id("pr-agent").flex_none().gap(6).items_center().rounded(4).cursor_pointer().hover((x) => x.text_color(t.foreground)).tooltip("Go to its terminal")
      .on_click(() => { run("agent.focus", { terminal: who.agent.address }); run("pane.focus", { terminal: who.agent.address }); })
      .child(mark(t, who.state)).child(who.words);
  },

  // ---- the PR's open comments, one after another ----

  // Its unresolved threads on the files that show, in the order they're drawn: [{ id, fi }].
  openThreads(d) {
    const files = d.full?.files ?? d.files ?? [], open = (d.threads ?? []).filter((x) => !x.isResolved);
    if (!open.length) return [];
    return (d.full?.order ?? d.order ?? []).flatMap((fi) => {
      const here = open.filter((x) => x.path === files[fi].path);
      if (!here.length) return [];
      const { at, loose } = anchorThreads(files[fi].rows, here);
      return [...loose, ...[...at.keys()].sort((a, b) => a - b).flatMap((ri) => at.get(ri))].map(({ id }) => ({ id, fi }));
    });
  },

  nextOpenBtn(t, s, d) {
    const n = this.openThreads(d).length;
    return n > 0 && this.button(t, "next-open", n === 1 ? "Go to the open comment" : `Next of ${n} open comments`, (cx) => this.nextOpen(s, d, cx));
  },

  // The open comment after the last one gone to: its file, with its card a third down.
  nextOpen(s, d, cx) {
    const all = this.openThreads(d), to = all[(all.findIndex((x) => x.id === this.atThread) + 1) % all.length];
    if (!to || d.loading) return;
    if (d.commit) this.pickCommit(s, d, null, cx); // a commit's lines aren't the PR's
    d.pane = null;
    this.pickFile(s, d, to.fi);
    this.treeScroll.scroll_to_item(fileTree(d.files).findIndex((r) => r.fi === to.fi));
    const L = this.layout(s, d), at = L.items.findIndex((x) => x.k === "thread" && x.th.id === to.id);
    s.scroll[s.entry] = (L.tops[at] ?? 0) - (this.diffH ?? 600) / 3; // the diff clamps it
    Object.assign(this, { atThread: to.id, reveal: false });
  },

  // Whether it has Show in Git log. A PR not from a fork has it once its branches here are read (rail-view.js
  // readHere); a fork's at once, as its branch here isn't its own.
  logShows(s, pr) { return pr.isCrossRepository !== false || Boolean(s.here?.names.has(pr.headRefName)); },

  // The Git log with only the PR's branch here (lib logRef) in its Branch filter, at the PR's head commit. With none, a
  // note under the header instead: nothing is run or fetched. If that branch isn't at the head, one read asks which of
  // its refs hold the head, as the log would otherwise pick another commit; with none, a note says to fetch. The head is
  // the comments' (d.headOid, read every 5 s, even while a selection or a draft holds the diff back), else the diff's,
  // else the PR list's, which can be 30 s old.
  showInLog(s, pr, cx) {
    const d = s.diffs.get(pr.number) ?? {}, oid = [d.headOid, d.at].find((o) => FULL_ID.test(o ?? "")) ?? pr.headRefOid;
    const refs = s.here?.refs ?? [], ref = logRef({ ...pr, headRefOid: oid }, refs);
    d.logNote = ref ? null : NOT_HERE;
    if (!ref) return;
    if (refs.some((r) => r.ref === ref && r.oid === oid)) return void this.openLog(s, { ref, oid }, cx);
    if (!FULL_ID.test(oid ?? "")) return void (d.logNote = BEHIND);
    cx.spawn(async (cx) => {
      const out = await git(s.id, ["for-each-ref", `--contains=${oid}`, "--format=%(refname)", "--end-of-options", ...branchesHere(pr, refs).map((r) => r.ref)]).catch(() => "");
      const held = logRef(pr, out.split("\n").filter(Boolean).map((name) => ({ ref: name })));
      if (!held) d.logNote = BEHIND;
      else if (this.cur === s && s.entry === pr.number && this.tab === "prs") this.openLog(s, { ref: held, oid }, cx); // still on this PR
      cx.notify();
    });
  },

  // A PR's checks and conflicts, for the head its diff shows (health.js): a 12 px icon of its own for each, then its words.
  health(t, d, pr) {
    return healthItems(d.health, d.at, writtenOut(pr.baseRefName)).map((h) => h_flex().id(h.id).min_w(0).gap(4).items_center().tooltip(h.words)
      .child(icon(h.icon).size(12).flex_none().text_color(t[h.tone])).child(div().min_w(0).truncate().child(h.words)));
  },

  // How many of the PR's own files that can be ticked are ticked (viewed.js), or null: none yet, or not a PR's own changes.
  viewedOf(s, d) { const key = this.viewedKeyOf(s, d); return key && viewedCount(this.viewedAll(), key, d.files); },

  viewedTally(t, n) {
    return h_flex().id("files-viewed").flex_none().gap(4).items_center()
      .child(icon("check").size(13).text_color(n.viewed === n.of ? t.done : t.dim)).child(`${n.viewed} of ${n.of} file${n.of === 1 ? "" : "s"} viewed`);
  },

  // The header's Conversation and Commits buttons: each swaps the changes for its list, and back.
  paneToggle(t, d, pane) {
    const talk = pane === "talk", n = talk ? d.talk.length - 1 : d.commits.length, on = d.pane === pane;
    const tip = on ? "Back to the changes" : talk ? "The conversation: the description, comments on the PR and reviews" : "Commit history: review one commit at a time";
    return this.headBtn(t, `${pane}-toggle`, `${n} ${talk ? "comment" : "commit"}${n === 1 ? "" : "s"}`, tip, () => {
      d.pane = on ? null : pane;
      if (!on && talk) this.talkScroll.scroll_to_item(d.talk.length - 1);
      else if (!on) this.commitScroll.scroll_to_item(0); // opened, it starts at the top
    }).on_mouse_down("left", field).when(on, (x) => x.bg(t.selected)).when(on || (!talk && Boolean(d.commit)), (x) => x.text_color(t.foreground));
  },

  paneView(t, s, d) { return d.pane === "talk" ? this.talkView(t, s, d) : this.commitList(t, s, d); },

  // The commits, oldest first, under "All changes"; one opens its own diff.
  commitList(t, s, d) {
    const cs = d.commits, w = String(cs.length).length;
    const row = (id, on, n, sha, title, meta, oid) => h_flex().id(id).h(40).flex_none().px(16).gap(12).items_center().cursor_pointer().border_b(1).border_color(t.border)
      .when(on, (x) => x.bg(t.selected)).when(!on, (x) => x.hover((h) => h.bg(t.hover)))
      .on_click((_e, cx) => { this.pickCommit(s, d, oid, cx); cx.notify(); })
      .child(div().w(8 + w * 8).flex_none().text_size(11).text_color(t.dim).child(n))
      .child(div().w(64).flex_none().text_size(11).text_color(on ? t.accent : t.dim).child(sha))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground).when(on, (x) => x.font_medium()).child(title))
      .child(div().flex_none().text_size(12).text_color(t.muted).child(meta));
    return v_flex().id("commits").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.commitScroll)
      .child(row("commit-all", !d.commit, "", "", "All changes", `${cs.length} commit${cs.length === 1 ? "" : "s"}, with comments`, null))
      .children(cs.map((c, i) => row(`commit-${c.oid}`, d.commit === c.oid, String(i + 1), c.oid.slice(0, 7), shown(c.headline), `${shown(c.author)} · ${ago(c.at)}`, c.oid)));
  },

  // Over a commit's diff: which one, the previous and next, and the way back to all changes.
  commitBar(t, s, d) {
    const cs = d.commits, i = cs.findIndex((c) => c.oid === d.commit), step = (by) => (cx) => this.pickCommit(s, d, cs[i + by].oid, cx);
    return h_flex().h(36).flex_none().pl(16).pr(8).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border).text_size(12)
      .child(icon("git-commit").size(14).flex_none().text_color(t.accent))
      .child(div().flex_none().text_color(t.muted).child(`Commit ${i + 1} of ${cs.length}`))
      .child(div().flex_none().text_size(11).text_color(t.accent).child(d.commit.slice(0, 7)))
      .child(div().flex_1().min_w(0).truncate().text_color(d.commitError ? t.blocked : t.foreground)
        .child(d.commitError ? `Couldn't load it: ${d.commitError}` : d.commitLoading ? "Loading…" : shown(cs[i]?.headline)))
      .when(i > 0, (el) => el.child(this.iconBtn("commit-prev", "chevron-left", "Previous commit  [", step(-1))))
      .when(i >= 0 && i < cs.length - 1, (el) => el.child(this.iconBtn("commit-next", "chevron-right", "Next commit  ]", step(1))))
      .child(h_flex().id("commit-all").h(26).px(8).items_center().rounded(6).cursor_pointer().text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))
        .tooltip("The whole PR, with its comments").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.pickCommit(s, d, null, cx); cx.notify(); }).child("All changes"));
  },

  // Drill-down level 2: the entry's header, then its files; one opens its diff.
  detail(t, s) {
    const { d, quiet } = this.entryInfo(s);
    return this.entryTop(t, s).child(d.pane ? this.paneView(t, s, d) : quiet ? this.quiet(t, quiet) : this.treeColumn(t, s, d, "full"));
  },
};
