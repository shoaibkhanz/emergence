// Comments: the threads on a diff's lines, the list of every comment, and writing, editing and deleting them. They're methods of
// PrReview, which main.js adds.
import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextView } from "gpui-base";
import { notify } from "herdr";
import { selectRange, commentPayload, ago, TAGS, tagBody, splitTag, shown, mentions, carryThreads, toCarry, settle, threadLines, hunkTail, everything, latest, talkPage, TALK_PAGE } from "./lib.js";
import { codeParts } from "./code-colors.js";
import { MONO, icon, tint, H, field, TALK, reason, shown as oneLine } from "./ui.js";

export const commentsView = {
  async fetchThreads(s, n) {
    const d = s.diffs.get(n);
    if (!d) return;
    const seq = (d.tseq = (d.tseq ?? 0) + 1);
    d.reading = (d.reading ?? 0) + 1;
    try {
      const r = await s.api.threads(s.id, s.info, n);
      if (seq !== d.tseq) return; // a later fetch (after a reply or resolve) got there first
      // Outdated threads carry to this head through a compare from the commit each was written on, once per commit.
      // ponytail: a failed compare stays null until the head moves; retry it if that bites.
      if (d.comparedTo !== r.headOid) Object.assign(d, { compares: new Map(), comparedTo: r.headOid });
      const cmp = d.compares, oids = [...new Set(r.threads.map(toCarry).filter((o) => o && !cmp.has(o)))];
      await Promise.all(oids.map(async (o) => cmp.set(o, await s.api.compare(s.id, s.info, o, r.headOid).catch(() => null))));
      if (seq !== d.tseq) return;
      // The threads wait for a diff taken at their head before they go on it (settle); the list of every comment needn't.
      const threads = carryThreads(r.threads, (o) => cmp.get(o));
      Object.assign(d, { skip: (r.pages ?? 1) - 1, headOid: r.headOid, talk: everything(r.talk, threads), threadsError: null, next: { at: r.headOid, threads } });
      Object.assign(d, settle(d));
    } catch (e) { d.threadsError = e.message; } finally { d.reading--; }
  },

  loadThreads(s, n, cx) { cx.spawn(async (cx) => { await this.fetchThreads(s, n); cx.notify(); }); },

  // After a write to PR n: its fresh comments wait when the head moved past the diff shown, so fetch that diff now
  // (sync), if it still shows.
  catchUp(s, n, cx) { if (this.shows(s, n) && s.diffs.get(n)?.next) this.sync(s, cx); },

  // ---- writes: never retried; each that fails sends a message, and its error stays inline ----

  // Herdr's types don't promise when a spawned body starts, and anything can change before it ends: each write reads
  // what it sends first. Once it's sent, anything that throws is thrown again, never shown as a write that failed.
  post(cx) {
    const s = this.cur, n = s?.entry, sel = s?.sel, d = s?.diffs.get(n), f = sel && d?.files[sel.fi];
    const text = this.composer.value().trim();
    if (!f || !text || this.posting || d.loading || !d.headOid) return; // loading: its lines may not be the new head's
    const { api, info } = s, { tag } = this, { focus } = sel, where = commentPayload(f.path, selectRange(f.rows, sel.anchor, focus), f.rows, f.oldPath);
    const comment = { body: tagBody(tag, text), commit_id: d.at ?? d.headOid, ...where }; // the lines are the shown diff's
    this.posting = true;
    this.composeError = null;
    cx.spawn(async (cx) => {
      let sent = false;
      try {
        await api.createComment(s.id, info, n, comment);
        sent = true;
        if (this.clearPosted(s, n, text, tag, this.composer, "composer", "tag") && (!s.sel || (s.sel === sel && sel.focus === focus))) { // not other lines since
          s.sel = null;
          if (this.cur === s) this.unfocus();
        }
        await this.fetchThreads(s, n);
        this.catchUp(s, n, cx);
      } catch (e) {
        if (sent) throw e;
        this.failed(s, n, "Comment", "composeError", reason(e));
      } finally { this.posting = false; cx.notify(); }
    });
    cx.notify();
  },

  // PR n of repo s still shows, on Pull requests: behind another tab, no newer diff is read, and nothing scrolls. What
  // a write clears or keeps goes by its repo and PR alone, whatever tab shows.
  shows(s, n) { return this.tab === "prs" && this.cur === s && s.entry === n; },

  // Once posted to PR n of repo s: its text is cleared if it hasn't changed, in its box or parked with its repo (as
  // key), and its tag too if it's still the one sent. Anything else there stays. Whether the text was cleared.
  clearPosted(s, n, text, sentTag, box, key, tag) {
    const here = this.cur === s, at = here ? { [key]: box.value(), [tag]: this[tag] } : s.parked;
    if (s.entry !== n || at[key].trim() !== text) return false;
    const left = at[tag] === sentTag ? null : at[tag];
    if (here) { box.set_value(""); this[tag] = left; } else s.parked = { ...s.parked, [key]: "", [tag]: left };
    return true;
  },

  // A failed write's error, where its text is: shown, or parked with its repo until that shows again (enter).
  keepError(s, key, error) { if (this.cur === s) this[key] = error; else s.parked = { ...s.parked, [key]: error }; },

  // A write (what) to PR n of repo s failed, or timed out after it was posted: a message says so, then its error (key)
  // is kept, even if the message throws.
  failed(s, n, what, key, error) {
    try { notify({ title: `${what} on ${s.name} #${n} may not have gone through`, body: error.msg ?? error, level: "error" }); }
    finally { if (s.entry === n || (error.thread && error.thread !== TALK.id)) this.keepError(s, key, error); } // every PR has TALK
  },

  // One thread write (what: its kind; fn), to the PR open now: busy while it runs, then its error or the fresh threads.
  act(what, th, fn, cx, after) {
    const s = this.cur, n = s.entry, { api, info } = s;
    if (this.busy) return;
    this.busy = th.id;
    this.actError = null;
    cx.spawn(async (cx) => {
      let sent = false;
      try { await fn(api, info, n); sent = true; after?.(); await this.fetchThreads(s, n); this.catchUp(s, n, cx); }
      catch (e) {
        if (sent) throw e;
        this.failed(s, n, what, "actError", { thread: th.id, msg: reason(e) });
      } finally { this.busy = null; cx.notify(); }
    });
    cx.notify();
  },

  startDraft(kind, th, c) {
    this.dropDraft();
    const { tag, text } = kind === "edit" ? splitTag(c.body) : { tag: null, text: "" };
    const state = this.textarea(kind === "reply" ? "Reply" : "Edit comment", (cx) => this.saveDraft(cx), text);
    this.draft = { kind, thread: th.id, comment: c?.databaseId, state, tag };
    state.focus();
  },

  dropDraft() { this.draft?.state.release(); if (this.draft) this.unfocus(); this.draft = null; this.typing = false; },

  saveDraft(cx) {
    const dr = this.draft, s = this.cur;
    const text = dr?.state.value().trim();
    const body = text && tagBody(dr.tag, text);
    const th = body && (dr.thread === TALK.id ? TALK : latest(s.diffs.get(s.entry) ?? {}).find((x) => x.id === dr.thread));
    if (!th) return;
    this.act(dr.kind === "reply" ? "Reply" : "Edit", th,
      (api, info, n) => (dr.kind === "reply" ? api.reply(s.id, info, n, th.comments[0].databaseId, body, th.id) : api.editComment(s.id, info, dr.comment, body, th.where, n)), cx,
      () => this.closeSent(s, dr, body));
  },

  // A sent reply or edit (dr) closes, here or parked with its repo, unless its text or tag changed since. Its box
  // can't be read once released, so first it must still be there.
  closeSent(s, dr, body) {
    const here = this.draft === dr;
    if (!here && s.parked?.draft !== dr) return;
    if (tagBody(dr.tag, dr.state.value().trim()) !== body) return;
    if (here) return this.dropDraft();
    dr.state.release();
    s.parked = { ...s.parked, draft: null };
  },

  // Scrolls that list to an item, on the page that has it.
  toTalk(d, ti) {
    const n = d.talk.length, now = talkPage(n, d.until);
    if (ti < now.from || ti >= now.end) d.until = ti + TALK_PAGE / 2 < n ? ti + TALK_PAGE / 2 : null;
    const { from } = talkPage(n, d.until);
    this.talkScroll.scroll_to_item(ti - from + (from ? 1 : 0)); // past Earlier comments
  },

  // Every comment, oldest first (the description, the ones on the PR, reviews with a verdict or a note, and the threads
  // on its files), then a box to comment on the PR. It refreshes every 5 s.
  talkView(t, s, d) {
    const VERDICT = { APPROVED: ["Approved", t.done], CHANGES_REQUESTED: ["Changes requested", t.blocked], DISMISSED: ["Dismissed", t.idle], COMMENTED: ["Reviewed", t.idle] };
    const found = this.hits(d), hits = new Set(found.map((h) => h.ti)), dr = this.draft?.thread === TALK.id ? this.draft : null;
    this.marks = new Map(found.filter((h) => h.th).map((h) => [`${h.th}/${h.ci}`, [h]])); // as the diff's
    const card = (c, ti) => {
      if (c.th) return this.talkThread(t, s, d, c.th);
      if (c.isMinimized && !this.expanded.has(c.id)) return this.hiddenLine(t, c, c.author).px(16).border_b(1).border_color(t.border);
      const editing = dr?.kind === "edit" && dr.comment === c.databaseId, { tag, text } = splitTag(c.body);
      return v_flex().flex_none().gap(6).px(16).py(12).border_b(1).border_color(t.border)
        .when(hits.has(ti), (el) => el.bg(tint(t.accent, this.findHit?.ti === ti ? "33" : "14")))
        .child(this.commentActs(t, h_flex().gap(8).items_center()
          .when(Boolean(c.isMinimized), (el) => el.child(this.foldBtn(c.id).child(icon("chevron-down").size(13).text_color(t.dim))))
          .child(div().text_size(13).font_semibold().text_color(t.accent).child(oneLine(c.author ?? "ghost")))
          .when(c.kind === "body", (el) => el.child(div().text_size(12).text_color(t.muted).child("opened this")))
          .when(c.kind === "review", (el) => el.child(this.chip(t, ...(VERDICT[c.state] ?? [c.state, t.idle]))))
          .when(Boolean(tag) && !editing, (el) => { const [, label, , ink] = TAGS.find(([k]) => k === tag); return el.child(this.chip(t, label, t[ink])); })
          .child(div().text_size(11).text_color(t.dim).child(ago(c.at)))
          .child(div().flex_1()), s, TALK, c, editing))
        .child(editing ? this.editBox(t, dr)
          : text.trim() ? TextView.markdown(`talk-${c.id}`, mentions(text)).selectable(true).scrollable(false).w_full().text_size(13).text_color(t.foreground)
          : div().text_size(12).text_color(t.dim).child(c.kind === "body" ? "No description." : "No note."));
    };
    const n = d.talk.length, { from, end } = talkPage(n, d.until);
    const turn = (id, label, until, ti) => h_flex().flex_none().justify_center().py(12).border_b(1).border_color(t.border)
      .child(this.button(t, id, label, () => { d.until = until; this.toTalk(d, ti); }));
    const err = this.talkError ?? (this.actError?.thread === TALK.id ? this.actError.msg : null);
    return v_flex().flex_1().min_h(0)
      .when(Boolean(this.finding), (el) => el.child(this.findBar(t, d)))
      .child(v_flex().id("talk").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.talkScroll)
        .when(from > 0, (el) => el.child(turn("talk-earlier", "Earlier comments", from, from - 1)))
        .children(d.talk.slice(from, end).map((c, i) => card(c, from + i)))
        .when(end < n, (el) => el.child(turn("talk-later", "Later comments", end + TALK_PAGE < n ? end + TALK_PAGE : null, end))))
      .child(v_flex().flex_none().p(12).gap(8).border_t(1).border_color(t.border)
        .child(this.tagRow(t, "talk", this.talkTag, (k) => (this.talkTag = k)))
        .child(div().rounded(6).bg(t.background).border_1().border_color(t.input).px(8).py(6).on_mouse_down("left", field).child(Textarea.new(this.talkBox).id("talk-box").h(56).w_full().text_size(13)))
        .when(Boolean(err), (el) => el.child(div().text_size(12).text_color(t.blocked).child(err)))
        .child(h_flex().justify_end().child(this.button(t, "talk-post", this.talkPosting ? "Posting…" : "Comment  ⌘↵", (cx) => this.postTalk(cx), true, this.talkPosting))));
  },

  // A thread in that list: its file, which goes to it in the diff (if the diff still has that file), over its card with its code.
  talkThread(t, s, d, th) {
    const fi = (d.full?.files ?? d.files ?? []).findIndex((f) => f.path === th.path);
    const name = h_flex().min_w(0).gap(6).items_center().text_size(12).text_color(t.muted)
      .child(icon("file").size(13).flex_none()).child(div().min_w(0).truncate().child(oneLine(th.path)));
    return v_flex().flex_none().gap(8).px(16).py(12).border_b(1).border_color(t.border)
      .child(h_flex().min_w(0).child(fi < 0 ? name : name.id(`goto-${th.id}`).cursor_pointer().hover((x) => x.text_color(t.foreground)).tooltip("Show it in the changes")
        .on_mouse_down("left", field).on_click((_e, cx) => { this.expanded.add(th.id); this.goToThread(s, d, { id: th.id, fi }, cx); cx.notify(); })))
      .child(this.thread(t, s, th, true));
  },

  postTalk(cx) {
    const s = this.cur, n = s?.entry, text = this.talkBox.value().trim();
    if (!text || this.talkPosting || typeof n !== "number") return;
    const { api, info } = s, tag = this.talkTag, body = tagBody(tag, text);
    this.talkPosting = true;
    this.talkError = null;
    cx.spawn(async (cx) => {
      let sent = false;
      try {
        await api.postComment(s.id, info, n, body);
        sent = true;
        this.clearPosted(s, n, text, tag, this.talkBox, "talk", "talkTag");
        await this.fetchThreads(s, n);
        const talk = s.diffs.get(n)?.talk;
        if (talk && this.shows(s, n)) this.toTalk(s.diffs.get(n), talk.length - 1);
      } catch (e) {
        if (sent) throw e;
        this.failed(s, n, "Comment", "talkError", reason(e));
      } finally { this.talkPosting = false; cx.notify(); }
    });
    cx.notify();
  },

  // Review label chips: one or none, toggled; posted as a badge ahead of the comment.
  tagRow(t, key, cur, set) {
    return h_flex().gap(6).flex_wrap().items_center().children(TAGS.map(([k, label, , ink]) => {
      const on = cur === k, c = t[ink];
      return h_flex().id(`${key}-tag-${k}`).h(22).px(8).flex_none().items_center().rounded(6).border_1().text_size(11).cursor_pointer()
        .border_color(on ? c : t.border).bg(on ? tint(c, "26") : t.background).text_color(on ? c : t.muted)
        .hover((x) => x.border_color(c).text_color(c)).on_mouse_down("left", field) // the comment box keeps the keyboard
        .on_click((_e, cx) => { set(on ? null : k); cx.notify(); })
        .child(label);
    }));
  },

  // Selected lines get the comment box docked under the diff, not inline: selecting stays free until you write.
  composerCard(t, s, d, r) {
    const where = `${r.side === "LEFT" ? "old " : ""}line${r.start === r.end ? ` ${r.end}` : `s ${r.start}–${r.end}`}`;
    if (s.entry === "local") return div().flex_none().px(16).py(10).border_t(1).border_color(t.border).text_size(12).text_color(t.muted)
      .child(`Selected ${where}. This branch is read-only here: comments need a pull request.`);
    return v_flex().flex_none().px(16).py(12).gap(8).bg(t.surface).border_t(1).border_color(t.accent)
      .child(h_flex().gap(8).items_center()
        .child(icon("message").size(13).text_color(t.accent))
        .child(div().flex_none().text_size(12).text_color(t.muted).child(`Comment on ${where}`))
        .child(div().flex_1())
        .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child("⌘↵ post · Esc cancel")))
      .child(this.tagRow(t, "compose", this.tag, (k) => (this.tag = k)))
      .child(div().rounded(6).bg(t.background).border_1().border_color(t.input).px(8).py(6).on_mouse_down("left", field).child(Textarea.new(this.composer).id("composer").h(64).w_full().text_size(13)))
      .when(Boolean(this.composeError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.composeError)))
      .child(h_flex().gap(8).items_center().justify_end()
        .child(this.button(t, "compose-cancel", "Cancel", () => { s.sel = null; this.tag = null; this.composeError = null; this.unfocus(); }))
        .child(this.button(t, "compose-post", this.posting ? "Posting…" : "Comment", (cx) => this.post(cx), true, this.posting || d.loading || !d.headOid)));
  },

  // What opens or folds a resolved thread, or a comment that's hidden on GitHub.
  foldBtn(id) {
    return h_flex().id(`thr-${id}`).cursor_pointer().on_click((_e, cx) => {
      this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id);
      cx.notify();
    });
  },

  // One line for what's folded: its chips, who, and the first line of what they wrote.
  foldedLine(t, id, chips, who, body) {
    return this.foldBtn(id).h(30).gap(8).items_center().hover((x) => x.bg(t.hover))
      .child(icon("chevron-right").size(13).flex_none().text_color(t.dim)).children(chips)
      .child(div().flex_none().text_size(12).font_semibold().text_color(t.accent).child(oneLine(who)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(splitTag(body).text.split("\n")[0]));
  },

  hiddenLine(t, c, who) {
    return this.foldedLine(t, c.id, [this.chip(t, c.minimizedReason ? `Hidden, ${c.minimizedReason}` : "Hidden", t.idle)], who ?? "ghost", c.body);
  },

  // A thread's card. code: with the lines it was written on, where the diff around it doesn't show them.
  thread(t, s, th, code) {
    const busy = this.busy === th.id;
    const err = this.actError?.thread === th.id ? this.actError.msg : null;
    const first = th.comments[0];
    const card = v_flex().rounded(10).bg(t.surface).border_1().border_color(this.atThread === th.id ? t.accent : t.border).overflow_hidden();
    if (th.isResolved && !this.expanded.has(th.id)) return card.child(this.foldedLine(t, th.id,
      [this.chip(t, "Resolved", t.done), th.isOutdated && this.chip(t, "Outdated", t.idle)].filter(Boolean), first?.author?.login, first?.body).px(12)
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`${th.comments.length} comment${th.comments.length === 1 ? "" : "s"}`)));
    const { at, was } = threadLines(th), side = th.diffSide === "LEFT" ? "old · " : "";
    const lines = code ? hunkTail(first?.diffHunk) : []; // the last ones of its hunk then, as the diff draws lines
    const dr = this.draft?.thread === th.id ? this.draft : null;
    return card
      .child(h_flex().h(36).px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .when(th.isResolved, (el) => el.child(this.foldBtn(th.id).child(icon("chevron-down").size(13).text_color(t.dim))))
        .when(Boolean(at), (el) => el.child(div().text_size(11).text_color(t.dim).child(`${side}${at}`)))
        .when(th.isOutdated, (el) => el.child(this.chip(t, was ? `Outdated · ${side}${was}` : "Outdated", t.idle)))
        .when(th.isResolved, (el) => el.child(this.chip(t, "Resolved", t.done)))
        .child(div().flex_1())
        .when(busy, (el) => el.child(icon("spinner").size(13).text_color(t.dim).spin(900)))
        .when(!busy, (el) => el.child(this.link(t, `res-${th.id}`, th.isResolved ? "Unresolve" : "Resolve",
          (cx) => this.act(th.isResolved ? "Unresolve" : "Resolve", th, (api, info, n) => (th.isResolved ? api.unresolveThread : api.resolveThread)(s.id, th.id, info, n), cx)))))
      .when(lines.length > 0, (el) => el.child(v_flex().py(4).bg(t.background).border_b(1).border_color(t.border)
        .children(lines.map((l, i) => h_flex().id(`hunk-${th.id}-${i}`).h(H.row).px(12).gap(8).items_center().font_family(MONO).text_size(12)
          .when(l.kind === "add", (x) => x.bg(tint(t.done, "1a"))).when(l.kind === "del", (x) => x.bg(tint(t.blocked, "1a")))
          .child(div().w(10).flex_none().text_color(l.kind === "add" ? t.done : l.kind === "del" ? t.blocked : t.dim).child({ add: "+", del: "−" }[l.kind] ?? ""))
          .child(div().flex_1().min_w(0).whitespace_nowrap().overflow_hidden().child(this.coded(t, shown(l.text), codeParts(shown(l.text), th.path ?? ""))))))))
      .children(th.comments.map((c, ci) => this.comment(t, s, th, c, ci, dr)))
      .when(Boolean(err), (el) => el.child(div().px(12).pb(10).text_size(12).text_color(t.blocked).child(err)))
      .child(dr?.kind === "reply"
        ? v_flex().p(12).gap(8).border_t(1).border_color(t.border)
          .child(this.tagRow(t, `reply-${th.id}`, dr.tag, (k) => (dr.tag = k)))
          .child(div().rounded(6).bg(t.background).border_1().border_color(t.input).px(8).py(6).on_mouse_down("left", field).child(Textarea.new(dr.state).id(`reply-${th.id}`).h(48).w_full().text_size(13)))
          .child(h_flex().gap(8).justify_end()
            .child(this.button(t, `reply-cancel-${th.id}`, "Cancel", () => this.dropDraft()))
            .child(this.button(t, `reply-send-${th.id}`, busy ? "Sending…" : "Reply", (cx) => this.saveDraft(cx), true, busy)))
        : h_flex().h(36).px(12).items_center().border_t(1).border_color(t.border)
          .child(this.link(t, `reply-${th.id}`, "Reply…", () => this.startDraft("reply", th))));
  },

  comment(t, s, th, c, ci, dr) {
    const editing = dr?.kind === "edit" && dr.comment === c.databaseId;
    const { tag, text } = splitTag(c.body), hit = this.marks?.get(`${th.id}/${ci}`)?.[0];
    if (c.isMinimized && !hit && !editing && !this.expanded.has(c.id)) return this.hiddenLine(t, c, c.author?.login).px(12).when(ci > 0, (el) => el.border_t(1).border_color(t.border));
    return v_flex().px(12).py(10).gap(4).when(ci > 0, (el) => el.border_t(1).border_color(t.border))
      .when(Boolean(hit), (el) => el.bg(tint(t.accent, hit === this.findHit ? "33" : "14")))
      .child(this.commentActs(t, h_flex().gap(8).items_center()
        .when(Boolean(c.isMinimized), (el) => el.child(this.foldBtn(c.id).child(icon("chevron-down").size(13).text_color(t.dim))))
        .child(div().text_size(13).font_semibold().text_color(t.accent).child(oneLine(c.author?.login ?? "ghost")))
        .when(c.state === "PENDING", (el) => el.child(this.chip(t, "Not submitted", t.idle)))
        .when(Boolean(tag) && !editing, (el) => { const [, label, , ink] = TAGS.find(([k]) => k === tag); return el.child(this.chip(t, label, t[ink])); })
        .child(div().text_size(11).text_color(t.dim).child(ago(c.createdAt)))
        .child(div().flex_1()), s, th, c, editing))
      .child(editing ? this.editBox(t, dr) : TextView.markdown(`md-${c.id}`, mentions(text)).selectable(true).scrollable(false).w_full().text_size(13).text_color(t.foreground));
  },

  // A comment's Edit and Delete (Delete asks first), at the end of its header row; th is its thread, or TALK.
  commentActs(t, row, s, th, c, editing) {
    const id = c.databaseId, ask = `${th.id}/${id}`, confirming = this.confirm === ask, idle = !confirming && !editing && this.busy !== th.id;
    return row
      .when(confirming, (el) => el
        .child(div().text_size(12).text_color(t.muted).child("Delete this comment?"))
        .child(this.link(t, `del-yes-${id}`, "Delete", (cx) => { this.confirm = null; this.act("Delete", th, (api, info, n) => api.deleteComment(s.id, info, id, th.where, n), cx); }, t.blocked))
        .child(this.link(t, `del-no-${id}`, "Keep", () => (this.confirm = null))))
      .when(idle && c.viewerCanUpdate, (el) => el.child(this.link(t, `edit-${id}`, "Edit", () => this.startDraft("edit", th, c))))
      .when(idle && c.viewerCanDelete, (el) => el.child(this.link(t, `del-${id}`, "Delete", () => (this.confirm = ask))));
  },

  editBox(t, dr) {
    const id = dr.comment;
    return v_flex().gap(8).pt(4)
      .child(this.tagRow(t, `edit-${id}`, dr.tag, (k) => (dr.tag = k)))
      .child(div().rounded(6).bg(t.background).border_1().border_color(t.input).px(8).py(6).on_mouse_down("left", field).child(Textarea.new(dr.state).id(`edit-box-${id}`).h(64).w_full().text_size(13)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, `edit-cancel-${id}`, "Cancel", () => this.dropDraft()))
        .child(this.button(t, `edit-save-${id}`, "Save", (cx) => this.saveDraft(cx), true, this.busy === dr.thread)));
  },
};
