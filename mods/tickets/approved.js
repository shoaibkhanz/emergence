// The foot of a ticket you approved: whether it can go in, why not, and the last look before it does. Methods of Tickets.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared } from "herdr";
import { many, resultOf } from "./board.js";
import { bringIn, mergeIn, sendBackToFix, standing, toMerge } from "./merge.js";
import { showPanel } from "./panel.js";
import { addEvent } from "./store.js";

const waiting = (x) => !x.unreadable && x.approved != null && !x.merged && x.stopped == null;

export const approvedFoot = {
  // Where the branches of approved tickets stand now. One that's in already, merged by hand, is written down as merged.
  async stand() {
    const all = await Promise.all((this.tickets ?? []).filter(waiting).map(async (x) => {
      try {
        const f = await standing(x);
        if (f.there && x.stage === "merge") await addEvent(x.id, { type: "merged", commit: f.tip });
        return [x.id, f];
      } catch (e) { return [x.id, { error: e.message }]; }
    }));
    return Object.fromEntries(all);
  },

  approvedFoot(t, x, says) {
    if (!waiting(x)) return null;
    const f = this.stands[x.id], main = x.start ?? "its branch", m = f?.error ? { why: `Git couldn't read ${main}: ${f.error}` } : toMerge(x, f ?? null);
    const box = v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).when(Boolean(says), (el) => el.child(says)), row = (...of) => h_flex().gap(8).flex_wrap().items_center().children(of.filter(Boolean));
    const note = (words) => div().text_size(12).text_color(t.muted).child(words), after = (go) => (cx) => { this.merging = null; this.doing(() => go(x), cx); };
    if (this.merging === x.id && m.ready) {
      const steps = x.parts.filter((p) => p.head), open = x.want.filter((c) => resultOf(x, c) !== "passed"), sum = (i) => steps.reduce((n, p) => n + (p.diff?.[i] ?? 0), 0);
      return box.child(div().font_semibold().child(`Merge into ${main}?`))
        .child(note(`${many(steps.length, "step")}, ${many(new Set(steps.flatMap((p) => p.paths)).size, "file")}, +${sum(0)} −${sum(1)}. It stays on this Mac, and so do the branch ${x.place.branch} and its folder.`))
        .children(open.map((c) => div().text_size(12).text_color(t.accent).child(`Not checked: ${c.what}`)))
        .child(row(this.press(t, "tk-merge-yes", `Merge into ${main}`, true, after(mergeIn)), this.press(t, "tk-merge-no", "Cancel", false, () => { this.merging = null; })));
    }
    const act = { update: bringIn, fix: sendBackToFix }[m.act];
    return box.child(note(m.why)).child(row(
      m.ready && this.press(t, "tk-merge", `Merge into ${main}…`, true, () => { this.merging = x.id; }),
      act && this.press(t, "tk-merge-act", m.label, true, after(act)),
      m.act === "see" && this.press(t, "tk-merge-see", m.label, false, () => this.leave(() => { setShared("git.tab", { tab: "changes", root: f.at, machine: null, at: Date.now() }); showPanel("prs"); })),
      x.stage === "merge" && this.press(t, "tk-no", this.sendsNotes(x).length ? this.backWords(x) : "Send back…", false, () => this.askWhy(x.id))));
  },
};
