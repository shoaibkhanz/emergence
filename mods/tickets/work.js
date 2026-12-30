// What's being done on the open ticket, as cards that move from To do to Done: its sub-tickets, and the sub-agents its agent
// starts, each there as soon as it's started. Methods of Tickets (main.js installs them).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay } from "herdr";
import { NAME, ago, lanes, many, stepSays } from "./board.js";
import { section } from "./details.js";
import { oneLine } from "./lib.js";
import { mark, stageInk } from "./marks.js";
import { nameOf } from "./programs.js";
import { fitWindow } from "./window-fit.js";

const BESIDE = 640, SENT = 150; // px of page from which the three are beside each other; characters of an instruction on a card
// Its start, on one line: headings in the line, and without the words omp puts before each.
const start = (s) => { const w = oneLine(s.replace(/^Complete assignment thoroughly:/, "").replace(/^#+ *(.+?):?$/gm, "$1:")); return w.length > SENT ? `${w.slice(0, SENT).trimEnd()}…` : w; };
const card = (t, id, label, go) => v_flex().id(id).flex_none().w_full().min_w(0).px(10).py(8).gap(3).rounded(7).bg(t.raised).cursor_pointer().hover((s) => s.bg(t.selected)).role("button").accessibility_label(label)
  .on_click((_e, cx) => { go(); cx.notify(); });
const small = (t, words) => div().min_w(0).text_size(12).text_color(t.muted).child(words);
const when = (t, words) => div().flex_none().text_size(12).text_color(t.dim).child(words);

export const work = {
  work(t, x) {
    const kids = this.kids[x.id] ?? [], open = this.more[x.id], all = lanes(x, kids, open), working = kids.filter((k) => k.running).length;
    if (!x.started && !kids.length) return null;
    const beside = (this.page.all || !this.page.beside ? this.width : this.page.width) >= BESIDE;
    const lane = (l) => v_flex().gap(6).min_w(0).when(beside, (el) => el.flex_1().flex_basis(0)).child(h_flex().gap(6).text_size(12).text_color(t.muted).child(l.label).child(div().text_color(t.dim).child(String(l.n))))
      .children([...l.steps.map((p) => this.stepCard(t, x, p)), ...l.kids.map((k) => this.kidCard(t, x, k, kids))])
      .when(l.rest > 0, (el) => el.child(div().id("tk-more-kids").text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.more = { ...this.more, [x.id]: !open }; this.keep(); cx.notify(); }).child(open ? "Show fewer" : `${l.rest} more`)));
    return section(t, !x.started ? "Sub-agents" : kids.length ? "Sub-tickets and sub-agents" : "Sub-tickets",
      kids.length > 0 && small(t, `${nameOf(x.h, "Its agent")} started ${many(kids.length, "sub-agent")}. ${working ? `${working} still working.` : "All finished."}`),
      (beside ? h_flex().items_start().gap(10) : v_flex().gap(14)).children(all.filter((l) => beside || l.n > 0).map(lane)));
  },

  // A press opens the sub-ticket.
  stepCard(t, x, p) {
    const now = Date.now(), c = stepSays(x, p, now), ink = c.red ? t.blocked : p.stage === "todo" || p.stage === "done" ? t.muted : stageInk(t, p.stage), says = c.says || (p.stage === "build" || p.stage === "approve" ? NAME[p.stage] : "");
    return card(t, `tk-${x.id}.${p.n}`, `Sub-ticket ${p.n}, ${p.name}`, () => { this.on = `${x.id}.${p.n}`; this.open = true; this.back = null; })
      .child(h_flex().gap(7).items_start().when(p.stage === "done", (el) => el.child(svg("mods/pr-review/check.svg").size(13).mt(3).flex_none().text_color(c.ok ? t.done : t.muted))).child(div().flex_1().min_w(0).child(`${p.n}. ${p.name}`)))
      .when(Boolean(says) || c.added != null || c.when != null, (el) => el.child(h_flex().gap(8).items_start().child(small(t, says).flex_1().text_color(ink)).child(when(t, c.added != null ? `+${c.added} −${c.deleted}` : c.when ?? ""))));
  },

  // One sub-agent: what it was sent, and what it's doing. A press opens all of it, as the Agents panel does.
  kidCard(t, x, k, kids) {
    const sent = this.sent[k.key], files = k.edited?.length ?? 0, at = k.running ? k.startedAt : k.finishedAt ?? k.updatedAt;
    const says = [k.running ? k.action || "Working" : "Finished", files > 0 && many(files, "file")].filter(Boolean).join(", ");
    return card(t, `tk-sub-${k.key}`, `Sub-agent, ${k.title}`, () => this.openKid(x, k, kids))
      .child(h_flex().gap(7).items_start().child(div().mt(2).flex_none().child(mark(t, k.ask.harness, 13))).child(div().flex_1().min_w(0).child(k.title)))
      .when(Boolean(sent) && sent.trim() !== k.title, (el) => el.child(small(t, start(sent ?? ""))))
      .child(h_flex().gap(8).items_start().child(small(t, says).flex_1().text_color(k.running ? t.working : t.muted)).when(at != null, (el) => el.child(when(t, ago(at, Date.now())))))
      .when(k.n != null, (el) => el.child(small(t, `For sub-ticket ${k.n}`)));
  },

  // What it was told, what came back and every step between. The arrows there go through the ticket's others.
  openKid(x, k, kids) {
    const near = kids.filter((o) => o.from === k.from);
    openOverlay({ mod: "agent-graph", kind: "window", key: "agent-details", ...fitWindow({ width: 1000, height: 900 }, { width: 0.9, height: 0.9 }),
      props: { detail: k.ask, name: k.title, sub: k, owner: k.from, ownerName: nameOf(k.ask.harness, "Its agent"), near: near.map((o) => ({ detail: o.ask, name: o.title })), at: near.findIndex((o) => o.key === k.key) } });
  },
};
