// The open ticket or step: what was asked, its plan, what each check showed, what happened, and what you can decide.
// Where it is and how big: page.js. Methods of Tickets (main.js installs them);
// the words are words.js'.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea } from "gpui-base";
import { focused, run, setShared, shared, spaces } from "herdr";
import { many, stagesOf, stepSays, track } from "./board.js";
import { inWords, noteWords } from "./comments.js";
import { linkIn } from "./link.js";
import { agentFor, isOver, isReview } from "./lib.js";
import { nameOf, pickedWords } from "./programs.js";
import { MONO, folderName, said, stageInk } from "./marks.js";
import { showPanel } from "./panel.js";
import { addEvent } from "./store.js";
import { agentOf, idleNow, startAgent } from "./worker.js";
import { checkRow, decision, history, partGate, short, ticketGate, waitsFor } from "./words.js";

const READ_W = 820; // px a page's lines are at most, however wide it is

export const section = (t, title, ...rows) => v_flex().gap(8).child(div().text_size(13).font_semibold().child(title)).children(rows.filter(Boolean));
// Geist Mono joins symbols into one shape ("--", "!=="), which hides what they are. A command is drawn a word at a
// time with its symbols apart, and each space as wide as it is: what you read is exactly what runs.
const CHAR = 7.2; // px, one character at 12 px
const command = (t, cmd) => h_flex().flex_wrap().max_w_full().px(6).py(2).rounded(5).bg(t.raised).font_family(MONO).text_size(12).text_color(t.muted)
  .children(cmd.split(/(?<= )(?! )/).map((word) => h_flex().flex_wrap().max_w_full().pr((word.length - word.trimEnd().length) * CHAR).children(word.trimEnd().split(/(?<=[^\w])(?=[^\w])/).map((s) => div().child(s)))));
export const code = (t, text) => div().max_w_full().px(6).py(2).rounded(5).bg(t.raised).font_family(MONO).text_size(12).text_color(t.muted).child(text);
// line(el, i): what each line of the value is drawn in.
export const fact = (t, name, value, line = (el) => el) => h_flex().gap(12).items_start().child(div().w(76).flex_none().text_color(t.muted).child(name))
  .child(v_flex().flex_1().min_w(0).gap(4).children([value].flat().map((words, i) => line(typeof words === "string" ? said(words) : words, i))));

export const details = {
  // The open one, or the one you're writing about: { t, p (null: the ticket itself) }, or null.
  opened() {
    return this.at(this.back ?? (this.open ? this.on : null));
  },
  at(key) {
    const [id, n] = key?.split(".") ?? [], t = id && (this.tickets ?? []).find((x) => x.id === id);
    const p = t && n ? t.parts?.[Number(n) - 1] : null;
    return !t || t.unreadable || (n && !p) ? null : { t, p };
  },

  // What you decided. The store asks again whether it can happen, as the ticket may have moved on since this was drawn.
  decide(id, event, cx) { return this.doing(async () => { await addEvent(id, event); this.decided(id, event); if (this.back) { this.words.set_value(""); this.stopWriting(); } }, cx); },
  // Comments you sent are the agent's now; ones a start left out aren't about anything any more.
  decided(id, event) {
    if (event.n != null || !["back", "started"].includes(event.type)) return;
    if (this.noting?.id === id) this.stopNote();
    this.saveNotes({ id }, {});
  },
  // In a task of its own: a press's cx ends with the press, at the first wait.
  doing(f, cx) {
    if (this.deciding) return;
    this.deciding = true;
    this.trouble = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await f(); } catch (e) { this.trouble = e.message; }
      this.deciding = false;
      await this.load(cx);
    });
  },

  details(t) {
    const now = this.opened();
    if (!now) return null;
    const { t: x, p } = now, { all } = this.page;
    return v_flex().id("tk-details").min_h(0).bg(t.surface).border_color(t.border)
      .child(h_flex().flex_none().px(16).pt(14).pb(8).gap(10).items_start()
        .when(Boolean(p), (el) => el.child(this.button(t, "tk-back", "", "mods/pr-review/chevron-left.svg", `Back to ${x.title}`, () => { this.on = x.id; this.back = null; })))
        .child(v_flex().flex_1().min_w(0).child(div().text_size(15).font_semibold().child(p?.name ?? x.title))
          .child(div().text_size(12).text_color(t.muted).child(p ? `Step ${p.n} of ${x.title}${p.by > 0 ? `. Found by step ${p.by} while it worked` : ""}` : `${x.id} in ${folderName(x.repo)}`)))
        .child(this.button(t, "tk-fill", "", `mods/pr-review/chevrons-${all ? "right" : "left"}.svg`, all ? "Beside the board (E)" : "The whole panel (E)", () => this.page.fill()))
        .child(this.button(t, "tk-close", "", "mods/pr-review/x.svg", "Close (Esc)", () => { this.open = false; this.back = null; })))
      .when(!p && !isOver(x), (el) => el.child(this.tools(t, x)))
      .when(!p, (el) => el.child(this.stages(t, x)))
      .child(v_flex().id(`tk-read-${x.id}.${p?.n ?? ""}`).flex_1().min_h(0).px(16).pt(6).pb(20).overflow_y_scrollbar().child(v_flex().w_full().max_w(READ_W).gap(20).children((p ? this.partBody(t, x, p) : isReview(x) ? this.reviewBody(t, x) : this.ticketBody(t, x)).filter(Boolean))))
      .children([this.foot(t, x, p)].filter(Boolean)).map((el) => this.page.place(t, el));
  },

  // Its agent, and stopping it. A ticket that's stopped leaves its branch and its agent's terminal as they are.
  tools(t, x) {
    const pane = agentOf(x), h = nameOf(x.h, "An agent"), row = (...el) => h_flex().flex_none().px(16).pb(12).gap(8).flex_wrap().items_center().children(el.filter(Boolean));
    if (this.stopping === x.id) return row(div().flex_1().min_w(200).text_size(12).text_color(t.muted).child(`Stop ${x.id}? ${x.place ? `Its branch and everything done so far stay${pane ? `, and so does ${h}'s terminal` : ""}.` : "It leaves the board."}`),
      this.press(t, "tk-stop-yes", "Stop ticket", true, (cx) => { this.stopping = null; this.decide(x.id, { type: "stopped" }, cx); }), this.press(t, "tk-stop-no", "Keep it", false, () => { this.stopping = null; }));
    return row(pane && this.press(t, "tk-go", "Terminal", false, () => this.leave(() => run("agent.focus", { terminal: pane.terminal }))),
      x.place && this.press(t, "tk-git", "Changes", false, () => this.showGit(x, x.head)), pane && this.press(t, "tk-graph", "Agents", false, () => this.showAgents(pane)),
      idleNow(x) && this.press(t, "tk-start", `Start ${h}${x.place ? " again" : ""}`, true, (cx) => this.doing(() => startAgent(x), cx)), this.press(t, "tk-stop", "Stop ticket…", false, () => { this.stopping = x.id; }));
  },

  // Somewhere else in Herdr: the board's own window goes first.
  leave(go) { if (this.full) this.dialog.dismiss(true); go(); },
  // Git on the ticket's folder: its log at that commit, or, with nothing committed yet, what has changed so far.
  showGit(x, oid) {
    this.leave(() => {
      setShared(...(oid ? ["git.goto", { repo: x.place.path, machine: null, oid, at: Date.now() }] : ["git.tab", { tab: "changes", root: x.place.path, machine: null, at: Date.now() }]));
      if (!oid || !shared("pr-review.window")) showPanel("prs"); // an open Git window takes a commit itself
    });
  },
  // The Agents map with its agent as the one you're on, so its sub-agents are in view.
  showAgents(pane) {
    this.leave(() => {
      const there = spaces().find((s) => s.tabs.some((tab) => tab.id === pane.tab))?.id === focused()?.space;
      if (!there) setShared("panel.carry", { id: "graph", at: Date.now() }); // the panel comes along to its space (tabs-plus)
      run("agent.focus", { terminal: pane.terminal });
      if (there) showPanel("graph");
    });
  },

  press(t, id, label, main, onClick) {
    return h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(7).border_1().text_size(12).font_medium().cursor_pointer().role("button")
      .map((el) => (main ? el.bg(t.solid).border_color(t.solid).text_color(t.solid_foreground) : el.bg(t.raised).border_color(t.input))).when(this.deciding, (el) => el.opacity(0.5)).hover((s) => s.opacity(0.88))
      .on_click((e, cx) => { if (e?.click_count > 1) return; onClick(cx); cx.notify(); }).child(label); // a double-click's second press would be about what came next, unread
  },

  // The seven stages, each named, in its colour once it's reached.
  stages(t, x) {
    const { i } = track(x), all = stagesOf(x), wide = all.length > 4;
    return h_flex().flex_none().max_w(READ_W).px(16).pb(10).map((el) => (wide ? el.justify_between() : el.gap(40))).children(all.map(([, label], k) => v_flex().gap(6)
      .child(div().h(6).w(k === i ? 14 : 6).rounded(3).map((el) => (k > i ? el.border_1().border_color(t.dim) : el.bg(stageInk(t, all[k][0])))))
      .child(div().text_size(12).text_color(k === i ? stageInk(t, all[k][0]) : k > i ? t.dim : t.muted).when(k === i, (el) => el.font_medium()).child(label))));
  },

  gate(t, [name, says]) { return v_flex().child(div().font_semibold().child(name)).child(div().text_color(t.muted).child(says)); },

  checks(t, x, of) {
    return of.want.map((c, i) => {
      const { word, tone, says, out } = checkRow(x, of, c);
      return v_flex().id(`tk-check-${i}`).gap(4)
        .child(h_flex().gap(8).items_start().child(tone ? svg(`mods/pr-review/${tone === "done" ? "check" : "x"}.svg`).size(13).mt(3).flex_none().text_color(t[tone]) : div().size(9).mx(2).mt(5).flex_none().rounded_full().border_1().border_color(t.dim))
          .child(v_flex().flex_1().min_w(0).gap(3).items_start().child(said(`${c.what}${c.app ? " (real app)" : ""}`)).child(div().text_size(12).text_color(t.muted).child(says)).when(Boolean(c.cmd), (el) => el.child(command(t, c.cmd))))
          .child(div().flex_none().text_size(12).text_color(tone ? t[tone] : t.muted).child(word)))
        .when(Boolean(out), (el) => el.child(div().ml(21).p(8).rounded(6).bg(t.raised).font_family(MONO).text_size(12).line_height("18px").children(out.split("\n").slice(-30).map((l) => div().child(l || " ")))));
    });
  },

  verify(t, x, of) {
    if (!of.want.length) return null;
    const tried = of.want.some((c) => c.got);
    return section(t, "Verify", div().text_size(12).text_color(t.muted).child(tried ? "Run by Emergence, not by an agent." : `Emergence runs these ${of === x ? "when every step is done" : "once this is committed"}. No agent decides a result.`), ...this.checks(t, x, of));
  },

  // The exact command that isn't in the plan you approved, and what it's for.
  newCommand(t, x, of) {
    const c = waitsFor(x, of);
    return c && x.started ? v_flex().p(12).gap(8).rounded(8).border_1().border_color(t.accent).child(div().font_semibold().child("New command")).child(command(t, c.cmd)).child(fact(t, "What for", `To check this: ${c.what}`)) : null;
  },

  happened(t, x, n) {
    const rows = history(x, n);
    return rows.length ? section(t, "History", ...rows.map(([at, words]) => h_flex().gap(12).items_start().text_size(12).child(div().w(36).flex_none().text_color(t.dim).child(at)).child(div().flex_1().min_w(0).text_color(t.muted).child(words)))) : null;
  },

  // What another agent found in the change. What has to be fixed first, then what's only worth a look.
  review(t, x, p) {
    const item = (icon, ink, words, at) => h_flex().gap(8).items_start().child(svg(icon).size(13).mt(3).flex_none().text_color(ink)).child(v_flex().flex_1().min_w(0).gap(3).items_start().child(said(words)).when(Boolean(at), (el) => el.child(code(t, at))));
    const says = p.problems?.length ? null : p.problems ? "Nothing to fix." : p.stage === "review" ? `${nameOf(x.rev)} is reading it now.` : p.from === "review" ? p.why : "Not started. It starts once every check has passed.";
    return section(t, "Review", div().text_size(12).text_color(t.muted).child(`Read by ${nameOf(x.rev)}, in a copy it can't change. It isn't told what the builder says about it.`), says && div().child(says),
      ...(p.problems ?? []).map((q) => item("mods/pr-review/triangle-alert.svg", t.working, q.what, q.at)), ...(p.notes ?? []).map((n) => item("mods/pr-review/message.svg", t.dim, n, null)),
      p.read && div().text_size(12).text_color(t.muted).child(p.read));
  },

  partBody(t, x, p) {
    return [this.gate(t, partGate(x, p)), p.head && x.place && h_flex().child(this.press(t, "tk-commit", `Changes in ${short(p.head)}`, false, () => this.showGit(x, p.head))), this.newCommand(t, x, p), section(t, "What was asked for", said(p.asked), p.words && fact(t, "You added", p.words)),
      p.said && section(t, "What it says it did", said(p.said)), this.verify(t, x, p),
p.head && this.review(t, x, p), this.happened(t, x, p.n)];
  },

  // The ticket it came from, when a link was pasted, and whether its agent says it read it: Emergence can't open it.
  source(t, x) {
    const link = linkIn(x.asked), h = nameOf(x.h, "Its agent");
    return link && fact(t, "Ticket", [div().id("tk-link").cursor_pointer().tooltip(link.url).role("link").hover((s) => s.text_color(t.accent)).on_click((_e, cx) => cx.open_url(link.url)).child(link.name),
      div().text_size(12).text_color(t.muted).child(x.spec?.read ? `${h} says it read it: ${x.spec.read}` : x.spec ? `${h} didn't say it read it` : `${h} opens it first`)]);
  },

  ticketBody(t, x) {
    const own = x.want.map((c) => c.what), kids = this.kids[x.id] ?? [], on = (key) => (el, i) => this.line(t, x, key === "what" ? key : `${key}.${i}`, el); // comments.js
    const spec = section(t, "Spec", this.source(t, x), x.spec && fact(t, "What", x.spec.what, on("what")), own.length > 0 && fact(t, "Done when", own, on("done")), x.spec?.out.length > 0 && fact(t, "Left out", x.spec.out, on("out")), x.said.length > 0 && fact(t, "You added", x.said), fact(t, "You asked", x.asked),
      x.skills.length > 0 && fact(t, "Skills", x.skills.map((s) => `${s.name}${x.used[s.name] ? `: ${x.used[s.name]}` : x.spec ? ": it hasn't said what it was for" : ""}`)),
      ...[["Builder", "build"], ["Reviewer", "review"]].map(([name, part]) => { const a = agentFor(x, part), more = pickedWords(a); return fact(t, name, `${nameOf(a.h)}${more ? `, ${more}` : ""}`); }));
    const planned = (key) => (c, i) => on(key)(v_flex().gap(3).items_start().child(h_flex().w_full().gap(8).items_start().child(div().flex_1().min_w(0).child(`${c.what}${c.app ? " (real app)" : ""}`)).when(Boolean(c.cmd) && !this.usedIn(x).has(c.cmd), (el) => el.child(div().flex_none().text_size(12).text_color(t.accent).child("New command"))))
      .child(c.cmd ? command(t, c.cmd) : div().text_size(12).text_color(t.muted).child("No command can try this, so it will say “Not checked”.")), i);
    const plan = x.hold != null && section(t, "Plan", ...x.parts.map((p) => h_flex().gap(10).items_start().child(div().w(14).flex_none().text_color(t.dim).child(String(p.n)))
      .child(v_flex().flex_1().min_w(0).gap(8).child(this.line(t, x, String(p.n), v_flex().child(div().font_medium().child(p.name)).child(div().text_size(12).text_color(t.muted).child(said(p.asked))).when(Boolean(p.risk), (el) => el.child(div().text_size(12).text_color(t.accent).child(`Risk: ${p.risk}`))).when(p.after.length > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`After ${p.after.join(", ")}`))))).children(p.want.map(planned(p.n))))),
      div().pt(4).font_medium().child("When they're all done"), ...x.want.map(planned("want")));
    const steps = x.started && section(t, "Steps", v_flex().children(x.parts.map((p) => this.step(t, x, p))));
    const looks = this.atLastLook(x) ? [this.verify(t, x, x), this.lookedAt(t, x)] : [];
    const working = kids.filter((k) => k.running).length;
    const started = kids.length > 0 && section(t, "Sub-agents", div().text_size(12).text_color(t.muted).child(`${nameOf(x.h, "Its agent")} started ${many(kids.length, "sub-agent")}. ${working ? `${working} still working.` : "All finished."}`), this.kidsList(t, x, kids));
    return [this.gate(t, ticketGate(x)), this.pullLinks(t, x), this.pullDraft(t, x), this.questions(t, x), this.newCommand(t, x, x), ...looks, steps, started, spec, plan, this.talked(t, x), x.started && !looks.length && this.verify(t, x, x), this.happened(t, x, null)];
  },

  // One line of the plan's checklist. A press opens the step.
  step(t, x, p) {
    const c = stepSays(x, p, Date.now()), now = ["build", "verify", "review"].includes(p.stage), key = `${x.id}.${p.n}`;
    return h_flex().id(`tk-${key}`).mx(-6).px(6).py(5).gap(8).items_start().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.on = key; this.open = true; this.back = null; cx.notify(); })
      .child(p.stage === "done" ? svg("mods/pr-review/check.svg").size(13).mt(3).flex_none().text_color(c.ok ? t.done : t.muted) : div().size(9).mx(2).mt(5).flex_none().rounded_full().map((el) => (now ? el.bg(stageInk(t, p.stage)) : el.border_1().border_color(t.dim))))
      .child(v_flex().flex_1().min_w(0).child(div().child(`${p.n}. ${p.name}`)).when(Boolean(c.says), (el) => el.child(div().text_size(12).text_color(c.red ? t.blocked : now ? stageInk(t, p.stage) : t.muted).child(c.says))))
      .when(c.added != null, (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(`+${c.added} −${c.deleted}`)));
  },

  // Commands you already approved on another ticket in this repository: a plan marks the rest as new.
  usedIn(x) { return new Set((this.tickets ?? []).filter((o) => o.repo === x.repo && o.id !== x.id).flatMap((o) => o.okd ?? [])); },

  // Your decision stays at the foot. Where something failed, sending it back is the one that stands out.
  foot(t, x, p) {
    const d = decision(x, p), says = this.trouble && div().text_size(12).text_color(t.blocked).child(this.trouble);
    if (isReview(x)) return this.reviewFoot(t, x, says);
    if (!p && x.asking) return this.answersFoot(t, x, says);
    const merge = !p && !this.back && this.approvedFoot(t, x, says);
    if (merge) return merge;
    if (!d) return says ? div().flex_none().p(12).child(says) : null;
    const press = (...of) => this.press(t, ...of);
    const box = v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).when(Boolean(says), (el) => el.child(says));
    const plan = !p && x.hold != null, n = plan ? Object.keys(this.notes(x)).length : 0, words = noteWords(n), whole = plan && this.wholeNote(t, x);
    if (this.back) return box.child(div().text_size(12).text_color(t.muted).child(d.ask))
      .child(this.textBox(t, "tk-words", this.words))
      .child(h_flex().gap(8).child(press("tk-send", "Send ⌘↵", true, (cx) => this.sendBack(cx))).child(press("tk-keep", "Cancel", false, () => this.stopWriting())));
    const send = n > 0 && press("tk-send-notes", words.send, true, (cx) => this.sendBack(cx));
    const yes = d.yes && press("tk-yes", n ? words.start : d.yes[0], !d.backFirst && !n, (cx) => this.decide(x.id, d.yes[1], cx));
    const no = !whole && press("tk-no", !p && this.sendsNotes(x).length ? this.backWords(x) : d.no[0], d.backFirst === true, (cx) => (d.no[1] ? this.decide(x.id, d.no[1], cx) : plan ? this.startNote(x, "all") : this.askWhy(p ? `${x.id}.${p.n}` : x.id)));
    return box.when(Boolean(whole), (el) => el.child(whole)).child(h_flex().gap(8).flex_wrap().children((n ? [send, no, yes] : d.backFirst ? [no, yes] : [yes, no]).filter(Boolean)));
  },

  textBox(t, id, state, height = 56) {
    return div().px(10).py(6).rounded(8).bg(t.background).border_1().border_color(t.input).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); state.focus(); }).child(Textarea.new(state).id(id).h(height).w_full().text_size(13));
  },

  // You write what should change: about `key` until it's sent or dropped, whatever you select meanwhile. Words you didn't
  // send are still there if you come back to the same one.
  askWhy(key) {
    this.keepNote();
    const { t, p } = this.at(key) ?? {}, was = this.wroteOn === key ? this.words.value() : "";
    this.words.set_value(t && !p ? this.withNotes(t, was) : was);
    this.back = this.wroteOn = key;
    this.trouble = null;
    this.words.focus();
  },
  stopWriting() { this.back = null; this.handle.focus(); },
  sendBack(cx) {
    const { t, p } = this.opened() ?? {}, text = t && !p && t.hold != null ? inWords(t, this.notes(t)) : this.words.value().trim(), back = t && decision(t, p)?.back;
    if (back && text) return this.decide(t.id, { ...back, text }, cx);
  },
  // The tickets were read again: what you're writing about may have moved on, so there's nothing left to send it back to.
  stillWriting() {
    if (this.deciding) return;
    if (this.noting && this.tickets.find((x) => x.id === this.noting.id)?.hold !== this.noting.plan) { this.stopNote(); this.trouble = "The plan changed while you were writing, so your comment wasn't sent."; }
    if (!this.back) return;
    const now = this.opened();
    if (!now || !decision(now.t, now.p)?.back) { this.stopWriting(); this.trouble = "It moved on while you were writing, so nothing was sent."; }
  },
};
