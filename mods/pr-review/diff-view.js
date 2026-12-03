// The changed files and their lines: the file tree, one file's diff (with the lines it leaves out) and find. They're
// methods of PrReview, which main.js adds.
import { div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, VirtualListScrollHandle } from "gpui-base";
import { exec, shared, setShared } from "herdr";
import { selectRange, anchorThreads, firstVisible, fileTree, shown, findAll, findTalk, gapBefore, hiddenRows, pairRows } from "./lib.js";
import { MONO, icon, tint, H, GUTTER, CH, field, holds, git, shown as named } from "./ui.js"; // named: a name written out; lib.js's shown only widens tabs
import { SAFE_DIFF } from "./changes-lib.js";
import { isViewed, setViewed, prKey, pending, withOwn, nextLine } from "./viewed.js";

const VIEWED = "pr-review.viewed";
const WROTE_MS = 1000; // the longest this copy shows its own Viewed change that shared(), a few draws behind, has yet to show
const LINE_KEEP = 20; // the saved texts this copy remembers, to tell an older one shared() says again from another copy's
const SPLIT_W = 800; // the diff's px for side by side: 44 characters of code a side

// A working tree file, read only if it's still a regular file in a folder inside the repo: a link or a pipe may have been
// put there since the diff was read, or one of its folders made a link (even by git switch). Else it ends with
// NOT_REGULAR. The folder is ${1%/*}, not $(dirname …), and compared as $PWD, not $(pwd -P): $(…) drops a final newline.
const NOT_REGULAR = 3;
const REGULAR_CAT = '(cd -P . && top=$PWD && cd -P -- "${1%/*}" && case "$PWD/" in "$top"/*) ;; *) exit 1;; esac)'
  + ` && test -f "$1" && ! test -L "$1" || exit ${NOT_REGULAR}; exec cat -- "$1"`;

// A diff drawn by these methods outside PR review: an object that inherits from the view, with its own copy of each
// field they write on `this` (heights and expanded are only for comments), its own find box and file list's scroll.
// more: the caller's own fields and methods, which win.
export function diffPane(view, more) {
  const pane = Object.assign(Object.create(view), {
    cur: null, finding: false, findQ: InputState.new({ placeholder: "Find in this file" }), findHit: null, findMemo: null, findEvery: false, inFind: false, typing: false,
    marks: null, hx: 0, codeW: undefined, diffW: undefined, diffH: undefined, bar: null, reveal: false, dragging: false,
    narrow: false, railOpen: false, treeScroll: VirtualListScrollHandle.new(),
  }, more);
  pane.findQ.on("focus", () => { pane.typing = pane.inFind = true; });
  pane.findQ.on("blur", () => { pane.typing = pane.inFind = false; });
  pane.findQ.on("change", (_e, cx) => { pane.jump(0); cx.notify(); });
  pane.findQ.on("submit", (e, cx) => { pane.jump(e?.shift ? -1 : 1); cx.notify(); });
  return pane;
}

export const diffView = {
  // ---- files ----

  // The open entry's diff state once it has files; up / down then walk its files, not the PR list.
  openFiles(s) {
    const d = s.entry != null && !(this.narrow && (s.level ?? "list") === "list") ? s.diffs.get(s.entry) : null;
    return d?.files?.length ? d : null;
  },

  // Shows file fi's diff: where the tree stands alone (stacked, drill-down), that swaps it for the diff.
  pickFile(s, d, fi) {
    d.fi = fi;
    d.view = s.level = "diff";
    s.scroll[s.entry] = 0;
  },

  // The previous / next file in tree order: shown at once, or just highlighted while the tree stands alone.
  stepFile(s, d, by) {
    const o = d.order ?? [], i = Math.max(0, Math.min(o.indexOf(d.fi) + by, o.length - 1));
    if (o[i] === d.fi) return;
    d.fi = o[i];
    s.scroll[s.entry] = 0;
    this.treeScroll.scroll_to_item(fileTree(d.files).findIndex((r) => r.fi === d.fi));
  },

  // ---- find (⌘F): in the shown file, or across every file of the entry ----

  // The entry find works in: its conversation when that shows (files or not), else its files.
  findable(s) { const d = s.diffs.get(s.entry); return d?.pane === "talk" ? d : this.openFiles(s); },

  openFind(s) {
    const d = this.findable(s);
    if (d.pane === "commits") d.pane = null; // the bar sits over the diff
    if (d.pane !== "talk" && (this.narrow ? s.level !== "diff" : !this.side() && d.view !== "diff")) this.pickFile(s, d, d.fi);
    this.finding = true;
    this.findQ.focus();
    this.findQ.set_selected_range({ start: 0, end: this.findQ.value().length }); // as in a browser: type to replace
  },

  closeFind() { this.finding = false; this.findHit = null; this.typing = this.inFind = false; this.handle.focus(); },

  // The matches in scope (tree order; in the conversation, its comments), kept until the diff or the query changes.
  hits(d) {
    const q = this.finding ? this.findQ.value() : "";
    const talk = d?.pane === "talk" && d.talk, th = talk || (d?.commit ? null : d?.threads); // a commit's lines aren't the PR's: its comments stay on all changes
    if (!q || !(talk || d?.files)) return [];
    if (this.findMemo?.files !== d.files || this.findMemo.threads !== th || this.findMemo.q !== q) {
      const o = this.findHit, all = talk ? findTalk(talk, q) : findAll(d.files, q, d.order, th ?? []);
      this.findMemo = { files: d.files, threads: th, q, all };
      this.findHit = o && (all.find((h) => h.fi === o.fi && h.ri === o.ri && h.start === o.start && h.th === o.th && h.ci === o.ci && h.id === o.id) ?? null); // fresh threads keep your place
    }
    return talk || this.findEvery ? this.findMemo.all : this.findMemo.all.filter((h) => h.fi === d.fi);
  },

  // The next (1) or previous (-1) match, or (0) the first from the shown file on (also when the current one is
  // stale: another file, PR or refresh); its file opens, its line a third down.
  jump(by) {
    const s = this.cur, d = s?.info ? this.findable(s) : null, hs = d ? this.hits(d) : [], n = hs.length;
    if (!n) return void (this.findHit = null);
    const i = hs.indexOf(this.findHit);
    if (d.pane === "talk") { this.findHit = hs[i < 0 ? (by < 0 ? n - 1 : 0) : (i + by + n) % n]; return this.talkScroll.scroll_to_item(this.findHit.ti); }
    const rank = new Map(d.order.map((fi, k) => [fi, k])), p = rank.get(d.fi);
    const j = Math.max(0, hs.findIndex((x) => rank.get(x.fi) >= p));
    const h = (this.findHit = hs[by && i >= 0 && hs[i].fi === d.fi ? (i + by + n) % n : by < 0 ? (j - 1 + n) % n : j]);
    if (h.fi !== d.fi) { this.pickFile(s, d, h.fi); this.treeScroll.scroll_to_item(fileTree(d.files).findIndex((r) => r.fi === h.fi)); }
    if (h.th) this.expanded.add(h.th); // a resolved thread opens to show it
    const L = this.layout(s, d), at = L.items.findIndex((x) => (h.th ? x.k === "thread" && x.th.id === h.th : holds(x, h.ri)));
    s.scroll[s.entry] = L.tops[at] - (this.diffH ?? 600) / 3;
    // A match past the code column's edge scrolls sideways into view, a third in (render clamps).
    const f = d.files[h.fi], w = this.codeW ?? 680, hx = f.hx ?? 0;
    if (!h.th && (h.start * CH < hx || h.end * CH > hx + w)) f.hx = h.start * CH - w / 3;
    this.reveal = false;
  },

  findBar(t, d) {
    const hs = this.hits(d), q = this.findQ.value(), i = hs.indexOf(this.findHit), at = i >= 0 ? i + 1 : "–";
    const scope = (all, label) => h_flex().id(`find-${all ? "all" : "file"}`).h_full().px(8).items_center().rounded(5).text_size(12).cursor_pointer()
      .when(this.findEvery === all, (el) => el.bg(t.background).text_color(t.foreground).font_medium())
      .when(this.findEvery !== all, (el) => el.text_color(t.muted).hover((x) => x.text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { if (this.findEvery !== all) { this.findEvery = all; this.jump(0); } cx.notify(); })
      .child(label);
    return h_flex().h(44).flex_none().px(12).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border)
      .child(h_flex().flex_1().min_w(0).h(30).px(10).gap(8).items_center().rounded(8).bg(t.background).border_1().border_color(this.inFind ? t.accent : t.input).on_mouse_down("left", field)
        .child(icon("search").size(14).flex_none().text_color(t.dim))
        .child(Input.new(this.findQ).id("find-input").flex_1().h_full().text_size(13))
        .when(Boolean(q), (el) => el.child(div().flex_none().text_size(11).text_color(hs.length ? t.dim : t.blocked).child(hs.length ? `${at} of ${hs.length}` : "No results"))))
      .when(d.pane !== "talk", (el) => el.child(h_flex().h(28).p(2).gap(2).flex_none().rounded(7).bg(t.raised)
        .child(scope(true, this.narrow ? "All" : "All files")).child(scope(false, this.narrow ? "File" : "This file"))))
      .child(this.iconBtn("find-prev", "chevron-up", "Previous match  ⇧↵", () => this.jump(-1)))
      .child(this.iconBtn("find-next", "chevron-down", "Next match  ↵", () => this.jump(1)))
      .child(this.iconBtn("find-close", "x", "Close  Esc", () => this.closeFind()));
  },

  // A line with its matches marked; the current one solid.
  marked(t, text, ms) {
    return h_flex().children([...ms.flatMap((m, i) => {
      const on = m === this.findHit;
      return [div().child(text.slice(ms[i - 1]?.end ?? 0, m.start)), div().rounded(2).bg(on ? t.accent : tint(t.accent, "4d")).when(on, (el) => el.text_color(t.accent_foreground)).child(text.slice(m.start, m.end))];
    }), div().child(text.slice(ms.at(-1).end))]);
  },

  // The changed files as a folder tree with comment and +/- counts. full: the whole area, else a 260px column. While
  // keysAway (the Git log's list has the keys), the picked file has the hover colour.
  treeColumn(t, s, d, full) {
    // Finding in all files: each file's match count, the rest dimmed.
    const hs = this.findEvery ? this.hits(d) : [], fc = hs.length ? hs.reduce((m, h) => m.set(h.fi, (m.get(h.fi) ?? 0) + 1), new Map()) : null;
    const key = this.viewedKeyOf(s, d), all = key && this.viewedAll();
    return v_flex().id("files").h_full().py(8).overflow_y_scrollbar().track_scroll(this.treeScroll)
      .when(full, (el) => el.flex_1().min_w(0).min_h(0)).when(!full, (el) => el.w(260).flex_none().border_r(1).border_color(t.border))
      .children(fileTree(d.files).map((r, i) => {
        const row = h_flex().id(`tree-${i}`).flex_none().mx(8).pl(8 + r.depth * 14).pr(8).gap(8).items_center().rounded(6);
        if (r.dir) return row.h(26).text_size(12).text_color(t.muted).child(icon("folder").size(13).flex_none().text_color(t.dim)).child(div().min_w(0).truncate().child(named(r.name)));
        const f = d.files[r.fi], n = d.commit ? 0 : (d.threads ?? []).filter((x) => x.path === f.path).length, on = r.fi === d.fi;
        return row.h(30).cursor_pointer().tooltip(named(f.path))
          .when(on, (el) => el.bg(this.keysAway ? t.hover : t.selected)).hover((x) => x.bg(on ? t.selected : t.hover))
          .on_click((_e, cx) => { this.pickFile(s, d, r.fi); cx.notify(); })
          .child(icon("file").size(13).flex_none().text_color({ added: t.done, deleted: t.blocked }[f.status] ?? t.dim))
          .child(div().flex_1().min_w(0).truncate().when(f.status === "deleted", (el) => el.text_color(t.muted)).child(named(r.name)))
          .when(Boolean(key) && isViewed(all, key, f.path, f.mark), (el) => el.child(icon("check").size(12).flex_none().text_color(t.done)))
          .when(n > 0, (el) => el.child(h_flex().gap(4).items_center().flex_none().text_size(11).text_color(t.muted).child(icon("message").size(12)).child(String(n))))
          .when(f.additions + f.deletions > 0, (el) => el.child(this.counts(t, f.additions, f.deletions)))
          .when(Boolean(fc), (el) => (fc.has(r.fi) ? el.child(div().flex_none().px(5).rounded(4).bg(tint(t.accent, "26")).text_size(11).text_color(t.accent).child(String(fc.get(r.fi)))) : el.opacity(0.4)));
      }));
  },

  // The shown file's diff items with their heights: rows, notes, thread cards; and the selected range.
  layout(s, d) {
    const items = [], tops = [], fi = d.fi, f = d.files[fi];
    let y = 0;
    const push = (it) => { items.push(it); tops.push(y); y += it.h; };
    const card = (th, loose = false) => {
      const open = !th.isResolved || this.expanded.has(th.id);
      const measure = `th-${th.id}-${open}-${loose}`;
      push({ k: "thread", key: `th-${th.id}`, th, loose, measure, h: this.heights.get(measure) ?? (open ? H.thread : H.resolved) });
    };
    const { at, loose } = anchorThreads(f.rows, d.commit ? [] : (d.threads ?? []).filter((x) => x.path === f.path));
    const note = f.binary ? "Binary file not shown." : f.rows.length ? null
      : { deleted: "Empty file deleted.", renamed: "Renamed without changes.", added: "Empty file added." }[f.status] ?? "No text changes.";
    if (note) push({ k: "note", key: `note-${fi}`, text: note, h: H.note });
    loose.forEach((th) => card(th, true));
    const range = s.sel?.fi === fi ? selectRange(f.rows, s.sel.anchor, s.sel.focus) : null;
    const on = (ri) => ri != null && Boolean(range) && ri >= range.from && ri <= range.to;
    if (this.splitOn()) for (const p of pairRows(f.rows)) {
      // Side by side: a pair per line (context on both sides), hunk headers across; cards under the pair.
      if (p.hunk != null) push({ k: "row", key: `r-${fi}-${p.hunk}`, fi, ri: p.hunk, row: f.rows[p.hunk], h: H.hunk });
      else push({ k: "pair", key: `p-${fi}-${p.l}-${p.r}`, fi, l: p.l, r: p.r, onL: on(p.l), onR: on(p.r), h: H.row });
      new Set([p.hunk ?? p.l, p.r]).forEach((ri) => ri != null && (at.get(ri) ?? []).forEach((th) => card(th)));
    }
    else f.rows.forEach((row, ri) => {
      push({ k: "row", key: `r-${fi}-${ri}`, fi, ri, row, on: on(ri), h: row.kind === "hunk" ? H.hunk : H.row });
      (at.get(ri) ?? []).forEach((th) => card(th));
    });
    if (this.tailLeft(f)) push({ k: "tail", key: `tail-${fi}`, h: H.hunk });
    return { items, tops, heights: items.map((x) => x.h), total: y + 24, range };
  },

  // ---- the unchanged lines a diff leaves out ----

  // The new side has them: added files are whole already, deleted ones have none. A link or a submodule (mode) isn't
  // a file: its one line shows already, and reading it would follow the link. Nor is what's found there once the diff
  // was read, if it isn't a regular file, or isn't in a folder inside the repo's top (notFile).
  canExpand(f) { return !f.binary && !f.mode && !f.notFile && f.rows.length > 0 && f.status !== "added" && f.status !== "deleted"; },
  gapAt(f, at) { const g = gapBefore(f.rows, at); return g.to == null ? (f.lines ? f.lines.length - g.from + 1 : Infinity) : g.to - g.from + 1; },
  tailLeft(f) { return this.canExpand(f) && this.gapAt(f, f.rows.length) > 0; },

  // Splices them in as context rows above hunks (ats: their row indices) and/or after the last (f.rows.length), from
  // the new side's file: the PR's head, the commit shown, or this branch's working tree. Fetched once per file.
  expand(s, d, f, ats, cx) {
    if (f.expanding || !this.canExpand(f)) return; // one at a time: a second splice at the same index would land on the first's rows
    f.expanding = true;
    cx.spawn(async (cx) => {
      try {
        if (!f.lines) {
          let text;
          if (s.entry !== "local") text = await s.api.fileAt(s.id, s.info, f.path, d.commit ?? d.at ?? d.headOid ?? d.pr?.headRefName);
          else if (d.commit || this.headOf(s)) text = await git(s.id, ["show", ...SAFE_DIFF, "--end-of-options", `${d.commit ?? this.headOf(s)}:${f.path}`]);
          else { // ./: a file named "-" isn't standard input
            const r = await exec("sh", ["-c", REGULAR_CAT, "_", `./${f.path}`], { cwd: s.id.repo, on: s.id.machine });
            if (r.code === NOT_REGULAR) return void (f.notFile = true);
            if (r.code !== 0) throw new Error(r.stderr.trim() || "can't read it");
            text = r.stdout;
          }
          f.lines = text.replace(/\n$/, "").split("\n");
        }
        for (const at of [...ats].sort((a, b) => b - a)) f.rows.splice(at, 0, ...hiddenRows(f.rows, f.lines, at));
        f.expandError = null;
        s.sel = null; this.findMemo = this.findHit = null; // row indices moved
      } catch (e) { f.expandError = e.message; }
      finally { f.expanding = false; cx.notify(); }
    });
  },

  expandAll(s, d, f, cx) {
    this.expand(s, d, f, [...f.rows.map((r, i) => (r.kind === "hunk" && this.gapAt(f, i) > 0 ? i : -1)).filter((i) => i >= 0), ...(this.tailLeft(f) ? [f.rows.length] : [])], cx);
  },

  // A hunk header, or the file's end, that opens the lines hidden there.
  gapRow(t, s, d, f, it, at, label) {
    const n = this.gapAt(f, at), open = this.canExpand(f) && n > 0 && !f.expanding;
    return h_flex().id(it.key).h(it.h).pl(GUTTER).pr(16).gap(8).items_center().bg(t.surface).text_size(11).text_color(t.dim)
      .when(open, (el) => el.cursor_pointer().hover((x) => x.text_color(t.foreground)).tooltip(n === Infinity ? "Show the rest of the file" : `Show ${n} unchanged line${n === 1 ? "" : "s"}`)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { this.expand(s, d, f, [at], cx); cx.notify(); }))
      .child(div().flex_1().min_w(0).truncate().font_family(MONO).child(label)) // the hunk header is the diff's own text
      .when(open, (el) => el.child(h_flex().flex_none().gap(4).items_center().child(icon("unfold-vertical").size(12))
        .child(n === Infinity ? "Rest of the file" : `${n} line${n === 1 ? "" : "s"}`)));
  },

  diff(t, s, d, L) {
    const view = this.diffH ?? 600;
    const max = Math.max(0, L.total - view);
    // A reply or edit is drawn only on screen: when side by side flips, the rows above its card change, so it's shown as find does.
    const split = this.splitOn(), card = this.draft && split !== this.drewSplit ? L.items.findIndex((x) => x.k === "thread" && x.th.id === this.draft.thread) : -1;
    if (card >= 0) s.scroll[s.entry] = L.tops[card] - view / 3;
    this.drewSplit = split;
    // Once a selection is made (until the next scroll), its last line stays above the docked comment box.
    const end = this.reveal && L.range ? L.items.findIndex((it) => holds(it, L.range.to)) : -1;
    if (end >= 0) s.scroll[s.entry] = Math.max(s.scroll[s.entry] ?? 0, L.tops[end] + L.heights[end] + 8 - view);
    const scroll = (s.scroll[s.entry] = Math.max(0, Math.min(s.scroll[s.entry] ?? 0, max)));
    // Find: this file's matches by row, for row() to mark.
    const hs = this.hits(d);
    this.marks = new Map();
    for (const h of hs) if (h.fi === d.fi) { const k = h.th ? `${h.th}/${h.ci}` : h.ri; (this.marks.get(k) ?? this.marks.set(k, []).get(k)).push(h); }
    const vis = [];
    for (let i = firstVisible(L.tops, L.heights, scroll); i < L.items.length && L.tops[i] < scroll + view; i++) vis.push(i);
    const thumbH = Math.max(32, (view * view) / Math.max(L.total, 1));
    // Sideways: lines longer than the code column scroll by trackpad, shift-wheel or the bottom bar.
    // The code column: the diff less the line numbers and sign (per side when side by side; 1: the divider).
    const f = d.files[d.fi], dw = this.diffW ?? 800, codeW = (this.codeW = this.splitOn() ? (dw - 1) / 2 - 76 : dw - GUTTER - 16);
    if (f.colsAt !== f.rows.length) { f.colsAt = f.rows.length; f.cols = f.rows.reduce((m, r) => Math.max(m, shown(r.text ?? "").length), 0); }
    const maxX = Math.max(0, Math.ceil(f.cols * CH) + 8 - codeW);
    const hx = (this.hx = f.hx = Math.max(0, Math.min(f.hx ?? 0, maxX)));
    const thumbW = Math.max(32, (codeW * codeW) / (codeW + maxX)), track = codeW + 8 - thumbW;
    return div().id("diff").relative().flex_1().min_w(0).min_h(0).overflow_hidden()
      .on_size_change((size, cx) => {
        const w = size.width / this.zoom, h = size.height / this.zoom;
        if (Math.abs(h - (this.diffH ?? 0)) > 0.5 || Math.abs(w - (this.diffW ?? 0)) > 0.5) { this.diffH = h; this.diffW = w; cx.notify(); }
      })
      .on_scroll_wheel((e, cx) => {
        const side = e.modifiers.shift && !e.delta.x; // a plain mouse wheel scrolls sideways with shift
        const dx = side ? e.delta.y : e.delta.x, dy = side ? 0 : e.delta.y;
        if (dy) { this.reveal = false; s.scroll[s.entry] = Math.max(0, Math.min((s.scroll[s.entry] ?? 0) - dy, max)); }
        f.hx = Math.max(0, Math.min((f.hx ?? 0) - dx, maxX)); // f.hx, not the render's: wheel events can outrun frames
        cx.notify();
      })
      .children(vis.map((i) => this.item(t, s, d, L.items[i]).absolute().left(0).right(0).top(L.tops[i] - scroll)))
      .when(max > 0, (el) => el.child(div().id("diff-bar").absolute().right(2).w(6).top((scroll / max) * (view - thumbH)).h(thumbH).rounded(3)
        .bg(tint(t.foreground, this.bar && !this.bar.f ? "55" : "26")).hover((x) => x.bg(tint(t.foreground, "40")))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.bar = { y: e.position.y, scroll, k: max / (view - thumbH), entry: s.entry }; cx.notify(); })))
      .when(maxX > 0, (el) => el.child(div().id("diff-hbar").absolute().bottom(2).h(6).left(GUTTER + (hx / maxX) * track).w(thumbW).rounded(3)
        .bg(tint(t.foreground, this.bar?.f ? "55" : "26")).hover((x) => x.bg(tint(t.foreground, "40")))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.bar = { x: e.position.x, from: hx, k: maxX / track, entry: s.entry, f }; cx.notify(); })));
  },

  // Cards size to their content: measured once drawn, laid out by that from then on.
  measured(it, el) {
    return div().id(it.key).pl(this.narrow ? 12 : GUTTER).pr(this.narrow ? 12 : 24).py(6).child(el)
      .on_size_change((size, cx) => {
        const h = size.height / this.zoom;
        if (Math.abs(h - (this.heights.get(it.measure) ?? 0)) > 0.5) { this.heights.set(it.measure, h); cx.notify(); }
      });
  },

  item(t, s, d, it) {
    if (it.k === "row" && it.row.kind === "hunk") return this.gapRow(t, s, d, d.files[it.fi], it, it.ri, it.row.text);
    if (it.k === "tail") return this.gapRow(t, s, d, d.files[d.fi], it, d.files[d.fi].rows.length, "");
    if (it.k === "row") return this.row(t, s, it);
    if (it.k === "pair") return this.pair(t, s, d, it);
    if (it.k === "note") return h_flex().h(it.h).pl(this.narrow ? 16 : GUTTER).pr(16).items_center().text_size(12).text_color(t.muted).child(div().min_w(0).truncate().child(it.text));
    return this.measured(it, this.thread(t, s, it.th, it.loose));
  },

  // The shown file's header above its diff, with previous / next file.
  fileHead(t, s, d) {
    const f = d.files[d.fi], label = { added: "Added", deleted: "Deleted", renamed: "Renamed" }[f.status];
    const key = typeof f.mark === "string" ? this.viewedKeyOf(s, d) : null;
    const nav = (by, name, tip) => h_flex().id(`file-${by}`).size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { this.stepFile(s, d, by); cx.notify(); })
      .child(icon(name).size(14));
    return h_flex().h(H.file).flex_none().pl(16).pr(12).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border)
      .child(div().min_w(0).truncate().text_size(12).font_medium().child(named(f.path)))
      .when(f.status === "renamed", (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(`from ${named(f.oldPath)}`)))
      .child(div().flex_1())
      .when(Boolean(f.expandError), (el) => el.child(div().flex_none().max_w(260).truncate().text_size(11).text_color(t.blocked).child(`Couldn't show more: ${f.expandError}`)))
      .when(Boolean(label), (el) => el.child(this.chip(t, label, { deleted: t.blocked, added: t.done }[f.status] ?? t.idle)))
      .when(f.additions + f.deletions > 0, (el) => el.child(this.counts(t, f.additions, f.deletions)))
      .when(Boolean(key), (el) => el.child(this.viewedBox(t, key, f)))
      .when(this.canExpand(f) && (this.tailLeft(f) || f.rows.some((r, i) => r.kind === "hunk" && this.gapAt(f, i) > 0)), (el) => el.child(this.iconBtn("expand-all", "unfold-vertical", "Show the whole file", (cx) => this.expandAll(s, d, f, cx))))
      .child(this.iconBtn("find-open", "search", "Find  ⌘F", () => this.openFind(s)))
      .when(this.splitRoom(), (el) => el.child(this.iconBtn("split", this.splitOn() ? "rows-2" : "columns-2", this.splitOn() ? "Unified diff" : "Side by side",
        () => setShared("pr-review.split", !this.splitOn()))))
      .when(d.files.length > 1, (el) => el.child(nav(-1, "chevron-up", "Previous file  ↑")).child(nav(1, "chevron-down", "Next file  ↓")));
  },

  // ---- Viewed: a PR's files ticked on this computer, until their text changes (viewed.js) ----

  // The key of the PR whose own changes show, or null: Compare branches, one commit, Changes and the Git log have none.
  viewedKeyOf(s, d) { return d.commit ? null : prKey(s); },

  // The saved ticks, read fresh, with this copy's own changes that shared() doesn't show yet. Changes no field: it's drawn.
  viewedAll() {
    const all = shared(VIEWED);
    return withOwn(all, pending(this.viewedOwn, this.viewedLine, all, Date.now(), WROTE_MS));
  },

  // Saves the box's click on top of what shared() shows and this copy's own changes it doesn't hold yet.
  viewedClick(key, f, on) {
    const seen = shared(VIEWED), text = JSON.stringify(seen ?? null), now = Date.now();
    const own = (this.viewedOwn ?? []).filter((c) => Math.abs(now - c.at) < WROTE_MS), line = own.length ? this.viewedLine : [];
    const all = setViewed(withOwn(seen, pending(own, line, seen, now, WROTE_MS)), key, f.path, f.mark, !on, now), wrote = JSON.stringify(all);
    this.viewedLine = nextLine(line, text, wrote, LINE_KEEP);
    this.viewedOwn = [...own.filter((c) => c.key !== key || c.path !== f.path), { key, path: f.path, mark: f.mark, on: !on, at: now, wrote }];
    // Limit: two copies that each click before seeing the other's save lose the earlier change (fix: per-path times, a 2nd save).
    setShared(VIEWED, all);
  },

  // The file header's Viewed box, for a file that can be ticked; its word only where there's room.
  viewedBox(t, key, f) {
    const on = isViewed(this.viewedAll(), key, f.path, f.mark);
    return h_flex().id("file-viewed").h(24).px(6).gap(6).flex_none().items_center().rounded(6).cursor_pointer().text_size(12)
      .text_color(on ? t.foreground : t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))
      .tooltip(on ? "Viewed: untick to mark it not viewed" : "Mark as viewed, on this computer, until the file changes")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { this.viewedClick(key, f, on); cx.notify(); })
      .child(h_flex().size(14).flex_none().items_center().justify_center().rounded(3).border_1().border_color(on ? t.accent : t.dim)
        .when(on, (el) => el.bg(t.accent).child(icon("check").size(10).text_color(t.accent_foreground))))
      .when(!this.narrow, (el) => el.child("Viewed"));
  },

  // Side by side needs room in a panel: not narrow, and the diff, once measured, SPLIT_W wide. Else it stays unified. A
  // window always has it, as in v0.3.0.
  splitRoom() { return !this.narrow && (!this.panel || (this.diffW ?? Infinity) >= SPLIT_W); },
  splitOn() { return this.splitRoom() && Boolean(shared("pr-review.split")); },

  row(t, s, it) { return this.line(t, s, it.key, it.fi, it.ri, it.row, it.on, [it.row.old, it.row.new]).h(it.h); },

  // Side by side: the old line on the left, the new on the right, blank where a side has none.
  pair(t, s, d, it) {
    const rows = d.files[it.fi].rows;
    const half = (ri, on, left) => ri == null ? div().flex_1().min_w(0).h_full().bg(t.surface)
      : this.line(t, s, `${it.key}-${left ? "l" : "r"}`, it.fi, ri, rows[ri], on, [left ? rows[ri].old : rows[ri].new]).flex_1().min_w(0).h_full();
    return h_flex().id(it.key).h(it.h).child(half(it.l, it.onL, true)).child(div().w(1).h_full().flex_none().bg(t.border)).child(half(it.r, it.onR, false));
  },

  // One diff line: coloured by kind, selected by click, shift-click or drag. nums: the line numbers it shows.
  line(t, s, key, fi, ri, r, on, nums) {
    const add = r.kind === "add", del = r.kind === "del";
    const num = (n) => div().w(44).flex_none().pr(8).text_right().text_size(11).text_color(on ? t.accent : t.dim).child(n == null ? "" : String(n));
    return h_flex().id(key).items_center().font_family(MONO).text_size(12).cursor_pointer()
      .when(add, (el) => el.bg(tint(t.done, "1a"))).when(del, (el) => el.bg(tint(t.blocked, "1a")))
      .when(on, (el) => el.bg(t.selected))
      .hover((x) => x.bg(on ? t.selected : t.hover))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.handle.focus(); // the keyboard to the view; a comment box takes it on release (mouseUp)
        if (e.modifiers.shift && s.sel?.fi === fi) s.sel.focus = ri;
        else s.sel = { fi, anchor: ri, focus: ri };
        this.dragging = true;
        cx.notify();
      })
      .on_mouse_move((_e, cx) => {
        if (!this.dragging || s.sel?.fi !== fi || s.sel.focus === ri) return;
        s.sel.focus = ri;
        cx.notify();
      })
      .child(div().w(2).h_full().flex_none().when(on, (el) => el.bg(t.accent)))
      .children(nums.map(num))
      .child(div().w(14).flex_none().text_color(add ? t.done : del ? t.blocked : t.dim).child(add ? "+" : del ? "−" : ""))
      .child(div().flex_1().min_w(0).pr(16).whitespace_nowrap().overflow_hidden().when(Boolean(r.extra), (el) => el.text_color(t.muted))
        .child(div().relative().left(-(this.hx ?? 0)).child(this.marks?.has(ri) ? this.marked(t, shown(r.text), this.marks.get(ri)) : shown(r.text))));
  },
};
