// The foot of a ticket you approved: whether it can go in, why not, and the last look before it does. Methods of Tickets.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared } from "herdr";
import { many, nameOfPull, resultOf } from "./board.js";
import { section } from "./details.js";
import { pullIn } from "./link.js";
import { bringIn, mergeIn, sendBackToFix, standing, toMerge } from "./merge.js";
import { said } from "./marks.js";
import { showPanel } from "./panel.js";
import { askPull, fetchBase, openPull, pullWords, toPull } from "./pull.js";
import { addEvent } from "./store.js";

const ASK_EVERY = 60_000; // ms between asking a server about a pull request
const waiting = (x) => !x.unreadable && x.approved != null && !x.merged && x.stopped == null;

export const approvedFoot = {
  // Where the branches of approved tickets stand now. One that's in already, merged by hand, is written down as merged.
  async stand() {
    const all = await Promise.all((this.tickets ?? []).filter(waiting).map(async (x) => {
      try {
        const f = await standing(x);
        if (f.there && x.stage === "merge") await addEvent(x.id, { type: "merged", commit: f.tip });
        const there = x.pull && await this.askNow(x);
        // Only when it had the newest work: one you sent back since still has some to go in.
        if (there?.state === "MERGED" && x.stage === "merge" && x.pushed === x.head) await addEvent(x.id, { type: "merged", commit: x.head, there: true });
        return [x.id, { ...f, pull: there || null }];
      } catch (e) { return [x.id, { error: e.message }]; }
    }));
    return Object.fromEntries(all);
  },

  // How its pull request is now, asked for once a minute, or at once when something new was sent. One that can't be asked says why.
  async askNow(x) {
    const key = `${x.pull} ${x.pushed}`, last = this.asked[x.id];
    if (last?.key === key && Math.abs(Date.now() - last.at) < ASK_EVERY) return last.said;
    const now = await askPull(x).catch((e) => ({ error: e.message }));
    this.asked[x.id] = { key, at: Date.now(), said: now };
    return now;
  },

  // Its pull request, in the Git panel and on its server.
  pullLinks(t, x) {
    const n = pullIn(x.pull)?.n;
    return n && h_flex().gap(8).child(this.press(t, "tk-pull", `${nameOfPull(x)} in Git`, false, () => this.leave(() => { setShared("pr-review.open", { repo: x.repo, machine: null, number: n, at: Date.now() }); showPanel("prs"); })))
      .child(this.press(t, "tk-web", "On the web", false, (cx) => cx.open_url(x.pull)));
  },
  // What it will say, while you have the last look: yours to change first.
  pullText(x) { return this.picksOf(x).words.pull ?? pullWords(x); },
  pullDraft(t, x) {
    if (this.merging !== x.id || !this.stands[x.id]?.server) return null;
    return section(t, "What the pull request will say", this.isWriting(x, "pull") ? this.wordsBox(t, 220)
      : v_flex().w_full().p(12).gap(2).rounded(8).bg(t.raised).child(div().pb(4).font_semibold().child(x.title)).children(this.pullText(x).split("\n").map((l) => (l ? said(l) : div().h(8)))), !this.isWriting(x, "pull") && h_flex().child(this.press(t, "tk-pull-words", "Change the words", false, () => this.write(x, "pull", pullWords(x)))));
  },

  approvedFoot(t, x, says) {
    if (!waiting(x)) return null;
    const f = this.stands[x.id], main = x.start ?? "its branch", m = f?.error ? { why: `Git couldn't read ${main}: ${f.error}` } : f?.server ? toPull(x, f, f.pull) : toMerge(x, f ?? null);
    const box = v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).when(Boolean(says), (el) => el.child(says)), row = (...of) => h_flex().gap(8).flex_wrap().items_center().children(of.filter(Boolean));
    const note = (words) => div().text_size(12).text_color(t.muted).child(words), after = (go) => (cx) => { this.merging = null; this.doing(() => go(x), cx); };
    if (this.merging === x.id && m.ready) {
      const steps = x.parts.filter((p) => p.head), open = x.want.filter((c) => resultOf(x, c) !== "passed"), sum = (i) => steps.reduce((n, p) => n + (p.diff?.[i] ?? 0), 0);
      const pull = m.act === "open", ends = pull ? `It sends the branch ${x.place.branch} to ${f.server.remote}, as you. You merge it there.` : `It stays on this Mac, and so do the branch ${x.place.branch} and its folder.`;
      return box.child(div().font_semibold().child(pull ? `Open a pull request into ${f.server.base}?` : `Merge into ${main}?`))
        .child(note(`${many(steps.length, "step")}, ${many(new Set(steps.flatMap((p) => p.paths)).size, "file")}, +${sum(0)} −${sum(1)}. ${ends}`))
        .when(f.extra > 0, (el) => el.child(div().text_size(12).text_color(t.accent).child(`${main} has ${many(f.extra, "commit")} that ${f.extra > 1 ? "aren't" : "isn't"} on ${f.server?.remote} yet. ${f.extra > 1 ? "They go" : "It goes"} along in this pull request.`)))
        .children(open.map((c) => div().text_size(12).text_color(t.accent).child(`Not checked: ${c.what}`)))
        .child(row(!this.writing && this.press(t, "tk-merge-yes", pull ? "Open pull request" : `Merge into ${main}`, true, after(pull ? () => openPull(x, f, this.pullText(x)) : mergeIn)), this.press(t, "tk-merge-no", "Cancel", false, () => { this.merging = null; if (this.writing) this.stopWords(); })));
    }
    // Your last look goes by where the server's branch is now.
    const look = (cx) => this.doing(async () => { await fetchBase(x, f.server); this.stands = { ...this.stands, [x.id]: { ...await standing(x), pull: f.pull } }; this.merging = x.id; }, cx);
    const fix = f?.server ? async () => { await fetchBase(x, f.server); await sendBackToFix(x, f.server.ref.replace("refs/remotes/", "")); } : () => sendBackToFix(x);
    const act = { update: bringIn, fix, send: () => openPull(x, f, this.pullText(x)) }[m.act];
    return box.child(note(m.why)).child(row(
      m.act === "open" ? this.press(t, "tk-open", m.label, true, look) : m.ready && !m.act && this.press(t, "tk-merge", `Merge into ${main}…`, true, () => { this.merging = x.id; }),
      act && this.press(t, "tk-merge-act", m.label, true, after(act)),
      m.act === "see" && this.press(t, "tk-merge-see", m.label, false, () => this.leave(() => { setShared("git.tab", { tab: "changes", root: f.at, machine: null, at: Date.now() }); showPanel("prs"); })),
      x.stage === "merge" && this.press(t, "tk-no", this.sendsNotes(x).length ? this.backWords(x) : "Send back…", false, () => this.askWhy(x.id))));
  },
};
