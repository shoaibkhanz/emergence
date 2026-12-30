// What's being done on the open ticket, as cards that move from To do to Done: its sub-tickets, each with the sub-agents
// that help with it, there as soon as they're started. Methods of Tickets (main.js installs them).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay } from "herdr";
import { ago, kidsFor, kidsOn, lanes, many, partTone, stepSays } from "./board.js";
import { section } from "./details.js";
import { oneLine } from "./lib.js";
import { dotted, mark } from "./marks.js";
import { nameOf } from "./programs.js";
import { fitWindow } from "./window-fit.js";

const BESIDE = 640, SENT = 150; // px of page from which the three are beside each other; characters of an instruction on a card
// Its start, on one line: headings in the line, and without the words omp puts before each.
const start = (s) => { const w = oneLine(s.replace(/^Complete assignment thoroughly:/, "").replace(/^#+ *(.+?):?$/gm, "$1:").replace(/\*\*|`/g, "")); return w.length > SENT ? `${w.slice(0, SENT).replace(/\s+\S*$/, "")}…` : w; };
// A sub-agent's card is in its sub-ticket's, so a press on it is only its own.
const card = (t, id, label, go) => v_flex().id(id).flex_none().w_full().min_w(0).gap(4).rounded(7).cursor_pointer().role("button").accessibility_label(label)
  .on_click((_e, cx) => { cx.stop_propagation(); go(); cx.notify(); });
const small = (t, words) => div().min_w(0).text_size(12).text_color(t.muted).child(words);
const when = (t, words) => div().flex_none().text_size(12).text_color(t.dim).child(words);

export const work = {
  work(t, x) {
    const kids = this.kids[x.id] ?? [], all = lanes(x), own = kidsFor(x, kids, null), working = kids.filter((k) => k.running).length, done = x.parts.filter((p) => p.stage === "done").length;
    if (!x.started && !kids.length) return null;
    const beside = (this.page.all || !this.page.beside ? this.width : this.page.width) >= BESIDE, [todo, now, over] = all;
    const lane = (l) => v_flex().gap(8).min_w(0).when(beside, (el) => el.flex_1().flex_basis(0)).child(h_flex().gap(6).text_size(12).text_color(t.muted).child(l.label).child(div().text_color(t.dim).child(String(l.steps.length))))
      .children(l.steps.map((p) => this.stepCard(t, x, p, kids)));
    const says = [x.started && `${done} of ${x.parts.length} done.`, kids.length > 0 && `${nameOf(x.h, "Its agent")} started ${many(kids.length, "sub-agent")}, ${working ? `${working} still working` : "all finished"}.`].filter(Boolean).join(" ");
    return section(t, x.started ? "Sub-tickets" : "Sub-agents", small(t, says),
      x.started && (beside ? h_flex().items_start().gap(12) : v_flex().gap(18)).children((beside ? all : [now, todo, over]).filter((l) => beside || l.steps.length > 0).map(lane)),
      own.length > 0 && v_flex().gap(8).when(Boolean(x.started), (el) => el.pt(8).child(small(t, "For the whole ticket"))).children(this.kidCards(t, x, x.id, own, kids, Boolean(x.started))));
  },

  // A press opens the sub-ticket. The sub-agents that help with it are in it.
  stepCard(t, x, p, kids) {
    const now = Date.now(), c = stepSays(x, p, now), held = this.held(x), tone = partTone(x, p, held), mine = kidsFor(x, kids, p.n);
    const says = small(t, p.stage === "build" && tone === "you" ? (held === "lost" ? "Its agent stopped" : "Waits for your answer") : c.says).when(tone === "you", (el) => el.text_color(t.blocked));
    return card(t, `tk-${x.id}.${p.n}`, `Sub-ticket ${p.n}, ${p.name}`, () => this.openStep(x, p.n)).px(11).py(10).bg(t.raised).hover((s) => s.bg(t.selected))
      .child(h_flex().gap(7).items_start().when(p.stage === "done", (el) => el.child(svg("mods/pr-review/check.svg").size(13).mt(3).flex_none().text_color(c.ok ? t.foreground : t.dim))).child(div().flex_1().min_w(0).font_medium().child(`${p.n}. ${p.name}`)))
      .child(h_flex().gap(8).items_start().child((tone === "now" ? dotted(t, tone, says) : says).flex_1()).child(when(t, c.added != null ? `+${c.added} −${c.deleted}` : c.when ?? "")))
      .when(mine.length > 0, (el) => el.child(v_flex().gap(6).pt(4).children(this.kidCards(t, x, `${x.id}.${p.n}`, mine, kids, p.stage === "done"))));
  },

  // Some sub-agents' cards. Once their work is over they're a count, until you want to see them.
  kidCards(t, x, key, mine, kids, over) {
    const open = Boolean(this.more[key]), { show, rest } = kidsOn(mine, open), shut = over && mine.every((k) => !k.running), hidden = shut ? mine.length : rest;
    return [...(shut && !open ? [] : show.map((k) => this.kidCard(t, x, k, kids))),
      hidden > 0 && small(t, open ? (shut ? "Hide sub-agents" : "Show fewer") : shut ? `Show ${many(hidden, "sub-agent")}` : `Show ${hidden} more`).id(`tk-more-${key}`).cursor_pointer().role("button").hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.more = { ...this.more, [key]: !open }; this.keep(); cx.notify(); })].filter(Boolean);
  },

  // One sub-agent: what it was sent, then what it's doing or what came back. A press opens all of it, as the Agents panel does.
  kidCard(t, x, k, kids) {
    const { task, result } = this.sent[k.key] ?? {}, files = k.edited?.length ?? 0, at = k.running ? k.startedAt : k.finishedAt ?? k.updatedAt;
    const says = small(t, [k.running ? k.action || "Working" : "Finished", files > 0 && many(files, "file")].filter(Boolean).join(", "));
    return card(t, `tk-sub-${k.key}`, `Sub-agent, ${k.title}`, () => this.openKid(x, k, kids)).px(10).py(8).border_1().border_color(t.input).hover((s) => s.bg(t.hover))
      .child(h_flex().gap(7).items_start().child(div().mt(2).flex_none().child(mark(t, k.ask.harness, 13))).child(div().flex_1().min_w(0).child(k.title)))
      .when(Boolean(task) && task.trim() !== k.title, (el) => el.child(small(t, `Sent: ${start(task ?? "")}`))).when(Boolean(result) && !k.running, (el) => el.child(small(t, `Came back: ${start(result ?? "")}`)))
      .child(h_flex().gap(8).items_start().child((k.running ? dotted(t, "now", says) : says).flex_1()).when(at != null, (el) => el.child(when(t, ago(at, Date.now())))));
  },

  // What it was told, what came back and every step between. The arrows there go through the ticket's others.
  openKid(x, k, kids) {
    const near = kids.filter((o) => o.from === k.from);
    openOverlay({ mod: "agent-graph", kind: "window", key: "agent-details", ...fitWindow({ width: 1000, height: 900 }, { width: 0.9, height: 0.9 }),
      props: { detail: k.ask, name: k.title, sub: k, owner: k.from, ownerName: nameOf(k.ask.harness, "Its agent"), near: near.map((o) => ({ detail: o.ask, name: o.title })), at: near.findIndex((o) => o.key === k.key) } });
  },
};
