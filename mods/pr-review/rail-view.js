// The PR list and Compare branches: its two sides, and the picker for each. They're methods of PrReview, which main.js adds.
import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Scrollbar } from "gpui-base";
import { shared, setShared } from "herdr";
import { ago, parseBranches, pickerRows, agentOnPR } from "./lib.js";
import { icon, tint, field, STATES, git, PICKER_ROWS, thousands, mark, URGENT, shown } from "./ui.js";
import { parseWorktrees } from "./git-read.js";
import { complete } from "./changes-lib.js";
import { agentStates } from "./log-nav.js";

const MAX_TREES = 1000; // worktrees kept: each draw asks which agents are in each (as Changes keeps)

export const railView = {
  // After a resize or an Enter, never while drawing: a search box that's no longer drawn gives the keyboard back to the view.
  searchGone() {
    if (this.inSearch && this.cur?.info && !this.listShows(this.cur)) { this.inSearch = false; this.handle.focus(); }
  },

  // What this computer has for the PR list, read with it: the repo's worktrees, whose agents show on their PRs, and each
  // listed or open PR's branch that isn't a fork's, as a local branch and as origin's copy, with its commit (logRef).
  // Nothing is fetched. A read that fails keeps what the last one found, so a PR's Show in Git log waits for one that works.
  // One that lands after a read that started later is dropped.
  readHere(s, cx) {
    const names = [...new Set([...(s.prs ?? []), s.diffs.get(s.entry)?.pr].filter((p) => p?.isCrossRepository === false && p.headRefName).map((p) => p.headRefName))];
    const refs = names.flatMap((name) => [`refs/heads/${name}`, `refs/remotes/origin/${name}`]), asked = (s.hereAsked ?? 0) + 1;
    s.hereAsked = asked;
    cx.spawn(async (cx) => {
      const [trees, found] = await Promise.all([git(s.id, ["worktree", "list", "--porcelain"]).catch(() => null),
        refs.length ? git(s.id, ["for-each-ref", "--format=%(objectname) %(refname)", "--end-of-options", ...refs]).catch(() => null) : ""]);
      if (asked < (s.hereGot ?? 0)) return;
      s.hereGot = asked;
      if (trees !== null && complete(trees)) s.trees = parseWorktrees(trees).filter((w) => !w.bare && !w.prunable).slice(0, MAX_TREES);
      if (found !== null && complete(found)) s.here = { names: new Set(names), refs: found.split("\n").filter(Boolean).map((l) => { const [oid, ref] = l.split(" "); return { oid, ref }; }) };
      cx.notify();
    });
  },

  // The two sides "This branch" compares, picked per repo: the base (else the default branch) and the head (else
  // null: the checked-out branch with its uncommitted work).
  baseOf(s) { return shared("pr-review.bases")?.[s.id.repo] ?? s.info.defaultBranch; },
  headOf(s) { return shared("pr-review.heads")?.[s.id.repo] ?? null; },
  compareTitle(s) { return `${this.headOf(s) ?? "This branch"} vs ${this.baseOf(s)}`; },

  // The picker for one side of the compare ("base" or "head"): local and remote branches, most recent first, filtered as you type.
  openBase(s, cx, side) {
    this.basePick = side;
    this.baseCursor = 0;
    this.baseQ.set_value("");
    this.baseQ.focus();
    cx.spawn(async (cx) => {
      const out = await git(s.id, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(committerdate:iso-strict)", "refs/heads", "refs/remotes"]).catch(() => "");
      s.branches = parseBranches(out); // [{ref, name, tag, at}], lib
      cx.notify();
    });
  },

  pickBase(s, b, cx) {
    const key = this.basePick === "head" ? "pr-review.heads" : "pr-review.bases";
    setShared(key, { ...shared(key), [s.id.repo]: b });
    this.closeBase();
    s.cursor = 0; s.level = "pr"; // picking a side shows that compare at once
    this.open(s, "local", cx, true);
  },

  closeBase() { this.basePick = false; this.unfocus(); },

  // The picker's rows (lib pickerRows): the other side left out; the head side starts with this branch (null).
  bases(s) {
    const head = this.basePick === "head", here = s.branch ?? "";
    return pickerRows(s.branches ?? [], this.baseQ.value(), { other: head ? this.baseOf(s) : this.headOf(s) ?? here, here, head });
  },

  // A row: ✓ on the side's pick, the name (the typed text bold), its tag (local, or the remote) and its last commit's age.
  baseRow(t, s, r, i, cur) {
    const picked = (r?.ref ?? null) === (cur ?? null), name = r ? r.name : `${s.branch ?? "detached"} (with uncommitted)`, [h0, h1] = r?.hit ?? [0, 0];
    const local = r?.tag === "local";
    return h_flex().id(`base-${i}`).h(30).mx(6).px(8).gap(8).items_center().rounded(6).cursor_pointer().text_size(13).tooltip(r ? r.ref : name)
      .when(i === this.baseCursor, (el) => el.bg(t.selected)).hover((x) => x.bg(t.hover))
      .on_click((_e, cx) => { this.pickBase(s, r?.ref ?? null, cx); cx.notify(); })
      .child(div().w(12).flex_none().text_size(12).text_color(t.accent).child(picked ? "✓" : ""))
      .child(h_flex().flex_1().min_w(0).text_color(picked ? t.accent : t.foreground)
        .child(div().flex_none().child(name.slice(0, h0)))
        .when(h1 > h0, (el) => el.child(div().flex_none().font_semibold().child(name.slice(h0, h1))))
        .child(div().min_w(0).truncate().child(name.slice(h1))))
      .child(r ? h_flex().h(18).px(6).flex_none().items_center().rounded(5).text_size(11)
        .bg(local ? tint(t.accent, "1f") : t.raised).text_color(local ? t.accent : t.muted).child(r.tag) : div())
      .child(div().w(26).flex_none().text_size(11).text_color(t.dim).child(r ? ago(r.at) : "now"));
  },

  basePicker(t, s) {
    const cur = this.basePick === "head" ? this.headOf(s) : this.baseOf(s), rows = this.bases(s), shown = rows.slice(0, PICKER_ROWS), more = rows.length - shown.length;
    this.baseCursor = Math.min(this.baseCursor, Math.max(0, shown.length - 1));
    const empty = s.branches ? "No branch matches." : "Loading branches…";
    return v_flex().flex_none().bg(t.surface)
      .child(h_flex().h(44).px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(h_flex().flex_1().min_w(0).h(30).px(10).gap(8).items_center().rounded(8).bg(t.background).border_1().border_color(t.accent).on_mouse_down("left", field)
          .child(icon("git-branch").size(14).flex_none().text_color(t.dim))
          .child(Input.new(this.baseQ).id("base-input").flex_1().h_full().text_size(13)))
        .child(this.iconBtn("base-close", "x", "Close  Esc", () => this.closeBase())))
      // The list scrolls under a bar that always shows (the default one shows only while scrolling).
      .child(v_flex().relative().max_h(264)
        .child(v_flex().id("base-list").max_h(264).py(6).overflow_y_scroll().track_scroll(this.baseList)
          .children(shown.map((r, i) => this.baseRow(t, s, r, i, cur)))
          .when(more > 0, (el) => el.child(div().px(16).py(6).text_size(12).text_color(t.muted).child(`${thousands(more)} more: type to narrow`)))
          .when(!rows.length, (el) => el.child(div().px(16).py(6).text_size(12).text_color(t.muted).child(empty))))
        .child(Scrollbar.vertical("base-list").mode("always").absolute().inset_0()))
      .child(h_flex().h(28).px(12).gap(6).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().flex_1().child(s.branches ? `${rows.filter(Boolean).length} of ${s.branches.length}` : ""))
        .child("↑↓ move · ↵ pick · esc close"));
  },

  // One side of the compare in the diff header ("head" or "base"): its branch whole (there's room), a ▾ that opens the
  // picker under the header. Hover says the whole name and its role.
  sideChip(t, s, side) {
    const on = this.basePick === side, head = side === "head", name = head ? this.headName(s) : this.baseOf(s);
    return h_flex().id(`${side}-chip`).min_w(0).h(26).px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : t.raised).hover((x) => x.bg(t.hover))
      .tooltip(head ? `${name}: its changes are shown. Click to pick another` : `${name}: compared against; its own changes aren't shown. Click to pick another`)
      .on_mouse_down("left", field)
      .on_click((_e, cx) => { cx.stop_propagation(); if (on) this.closeBase(); else this.openBase(s, cx, side); cx.notify(); })
      .child(icon("git-branch").size(13).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(name))
      .child(icon("chevron-down").size(12).flex_none().text_color(on ? t.foreground : t.dim));
  },

  // A PR's two branches into Compare branches, opened there if the PR is still the one open: to swap them or try another
  // base. A PR is what's on the remote, so each side is origin's copy when there is one.
  comparePR(s, pr, cx) {
    this.pickTab("prs", cx); // now, not once Git answers: you may have left for Changes by then
    cx.spawn(async (cx) => {
      const ref = async (b) => (await git(s.id, ["rev-parse", "--verify", "--quiet", "--end-of-options", `origin/${b}`]).then(() => true, () => false)) ? `origin/${b}` : b;
      const [h, b] = await Promise.all([ref(pr.headRefName), ref(pr.baseRefName)]);
      if (this.cur !== s || s.entry !== pr.number) return; // not shows(): Changes may show by now, and it still opens behind it
      setShared("pr-review.heads", { ...shared("pr-review.heads"), [s.id.repo]: h });
      setShared("pr-review.bases", { ...shared("pr-review.bases"), [s.id.repo]: b });
      s.cursor = 0; s.level = "pr";
      this.open(s, "local", cx, true);
      cx.notify();
    });
  },

  // The head side as it's written: the branch picked, else this worktree's: null when it's on none, undefined until read.
  headName(s) { return this.headOf(s) ?? s.branch ?? (s.branch === null ? "detached" : "this branch"); },

  // ⇄: the other way round, to see what the base adds instead (the head's uncommitted work isn't a branch: the swap
  // takes its branch).
  swapSides(s, cx) {
    const h = this.headOf(s) ?? s.branch, b = this.baseOf(s);
    if (!h || h === b) return;
    setShared("pr-review.heads", { ...shared("pr-review.heads"), [s.id.repo]: b });
    setShared("pr-review.bases", { ...shared("pr-review.bases"), [s.id.repo]: h });
    this.closeBase();
    this.open(s, "local", cx, true);
  },

  // ---- left rail ----

  // full: the whole panel (drill-down list) instead of the 280px rail.
  rail(t, s, full) {
    // The agents of the worktrees on a listed PR's branch: Herdr's agents read once a draw, every worktree counted.
    const prs = s.prs ?? [], named = new Set(prs.map((p) => p.headRefName)), on = (s.trees ?? []).filter((w) => named.has(w.branch));
    const states = on.length ? agentStates(s.trees, s.id.machine, on) : null;
    const row = (i, active, entry, content) => h_flex().id(`rail-${i}`).h(52).flex_none().mx(8).px(12).gap(10).items_center().rounded(8).cursor_pointer()
      .when(active, (el) => el.bg(t.selected)).when(!active && s.cursor === i, (el) => el.bg(t.hover))
      .hover((x) => x.bg(active ? t.selected : t.hover))
      .on_click((_e, cx) => { if (this.tab === "prs" && this.cur === s) { s.cursor = i; s.level = "pr"; this.open(s, entry, cx); } cx.notify(); }) // else it would clear the open PR's text
      .child(content);
    const empty = s.prsError ?? (s.prs == null ? "Loading pull requests…" : prs.length ? null
      : s.search.trim() ? `No pull requests match “${s.search.trim()}”.` : `No ${s.state === "all" ? "" : s.state + " "}pull requests.`);
    // Two kinds of comparison, each under its own header: the branches you pick, and the PRs, each bringing its own
    // pair (its branch → the one it merges into). Search and Open · Closed · All filter the PRs only.
    const section = (label) => div().px(20).pt(12).pb(6).flex_none().text_size(11.5).font_medium().text_color(t.dim).child(label);
    return v_flex().h_full()
      .when(full, (el) => el.flex_1().min_w(0))
      .when(!full, (el) => el.w(280).flex_none().bg(t.surface).border_r(1).border_color(t.border))
      .child(div().h(8).flex_none())
      // Click the row to show the compare, a side's ▾ to pick that branch (the picker opens right under).
      .child(row(0, s.entry === "local", "local", h_flex().flex_1().min_w(0).gap(10).items_center()
        .child(icon("git-branch").size(14).flex_none().text_color(t.muted))
        // The entry; its two sides are picked in the diff header, where the names fit whole (hover here for them).
        .child(v_flex().id("compare-pair").flex_1().min_w(0).gap(2).tooltip(`Changes on ${this.headName(s)} against ${this.baseOf(s)}`)
          .child(div().text_size(13).text_color(t.foreground).child("Compare branches"))
          .child(div().truncate().text_size(11).text_color(t.dim).child(`${this.headName(s)} → ${this.baseOf(s)}`)))))
      .child(section("Pull requests"))
      .child(v_flex().px(12).pb(8).gap(8).flex_none()
        .child(h_flex().h(32).px(10).gap(8).items_center().rounded(8).bg(t.background).border_1().border_color(this.inSearch ? t.accent : t.input).on_mouse_down("left", field)
          .child(icon("search").size(14).flex_none().text_color(t.dim))
          .child(Input.new(this.search).id("pr-search").flex_1().h_full().text_size(13)))
        .child(h_flex().h(28).p(2).gap(2).rounded(8).bg(t.raised)
          .children(STATES.map(([k, label]) => h_flex().id(`st-${k}`).flex_1().h_full().items_center().justify_center().rounded(6).text_size(12).cursor_pointer()
            .when(s.state === k, (el) => el.bg(t.background).text_color(t.foreground).font_medium())
            .when(s.state !== k, (el) => el.text_color(t.muted).hover((x) => x.text_color(t.foreground)))
            .on_click((_e, cx) => { if (s.state !== k) { s.state = k; this.loadPRs(s, cx); } cx.notify(); })
            .child(label)))))
      .child(v_flex().id("pr-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).pb(8)
        .children(prs.map((p, i) => row(i + 1, s.entry === p.number, p.number, this.prRow(t, p, states ? agentOnPR(p, s.trees, states) : null))))
        .when(Boolean(empty), (el) => el.child(div().px(20).py(8).text_center().text_size(13).text_color(t.muted).child(empty))));
  },

  // A PR in the list says what it compares: its branch → the one it merges into (set by the PR, not by the picks above).
  // Line 2 keeps "→ base" whole: the PR's own branch shortens first. Counts are in the PR's header once open. Before its
  // age, the mark of the most urgent agent on its branch here (state), in words in the tooltip: after the bot icon, as the
  // mark alone, a spinner or a check, reads as the PR's CI.
  prRow(t, p, state) {
    return v_flex().flex_1().min_w(0).gap(4)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().child(shown(p.title)))
        .child(this.stateChip(t, p)))
      .child(h_flex().id(`pr-pair-${p.number}`).gap(4).items_center().text_size(11).text_color(t.dim)
        .tooltip(`${shown(p.headRefName ?? "?")} → ${shown(p.baseRefName ?? "?")}${p.author?.login ? ` · by ${shown(p.author.login)}` : ""}${state ? ` · Agent: ${URGENT[state]}` : ""}`)
        .child(div().flex_none().child(`#${p.number} ·`))
        .child(div().min_w(0).truncate().child(shown(p.headRefName ?? "?")))
        .child(div().flex_none().child(`→ ${shown(p.baseRefName ?? "?")}`))
        .child(div().flex_1())
        .when(Boolean(state), (el) => el.child(icon("bot").size(12).flex_none()).child(mark(t, state)))
        .child(div().flex_none().text_size(11).child(ago(p.updatedAt))));
  },
};
