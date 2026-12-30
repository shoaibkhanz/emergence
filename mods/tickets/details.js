// The open ticket or step: what was asked, its plan, what each check showed, what happened, and what you can decide.
// Along the panel's bottom, or beside the board when the panel is very wide. Methods of Tickets (main.js installs them);
// the words are words.js'.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea } from "gpui-base";
import { focused, layout, run, setShared, shared, spaces } from "herdr";
import { SEVEN, many, stepSays, track } from "./board.js";
import { folderName, HARNESS } from "./marks.js";
import { addEvent } from "./store.js";
import { agentOf, idleNow, startAgent } from "./worker.js";
import { checkRow, decision, history, partGate, short, ticketGate, waitsFor } from "./words.js";

const SIDE_FROM = 1140, SIDE_W = 400, SHARE = 0.5; // beside the board from this width, this wide; else this much of the height
const MONO = "Geist Mono";
export const besideBoard = (width) => width >= SIDE_FROM;

const section = (t, title, ...rows) => v_flex().gap(8).child(div().text_size(13).font_semibold().child(title)).children(rows.filter(Boolean));
// Geist Mono draws "--" as one shape, a character too narrow, so the space before it is lost. A command is drawn a word at a
// time with its hyphens apart, and each space as wide as it is: what you read is exactly what runs.
const CHAR = 7.2; // px, one character at 12 px
const command = (t, cmd) => h_flex().flex_wrap().max_w_full().px(6).py(2).rounded(5).bg(t.raised).font_family(MONO).text_size(12).text_color(t.muted)
  .children(cmd.split(/(?<= )(?! )/).map((word) => h_flex().max_w_full().pr((word.length - word.trimEnd().length) * CHAR).children(word.trimEnd().split(/(?<=-)(?=-)/).map((s) => div().child(s)))));
const code = (t, text) => div().max_w_full().px(6).py(2).rounded(5).bg(t.raised).font_family(MONO).text_size(12).text_color(t.muted).child(text);
const fact = (t, name, value) => h_flex().gap(12).items_start().child(div().w(76).flex_none().text_color(t.muted).child(name))
  .child(v_flex().flex_1().min_w(0).gap(4).children([value].flat().map((line) => div().child(line))));

const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
// Shows a panel (tabs-plus's command opens it, or closes the one showing).
const show = (id) => { const root = layout(); if (find(root, "panel")?.hidden || find(root, "panel-body")?.active !== id) run(`tabs-plus.${id}`); };

export const details = {
  // The open one, or the one you're writing about: { t, p (null: the ticket itself) }, or null.
  opened() {
    const key = this.back ?? (this.open ? this.on : null), [id, n] = key?.split(".") ?? [], t = id && (this.tickets ?? []).find((x) => x.id === id);
    const p = t && n ? t.parts?.[Number(n) - 1] : null;
    return !t || t.unreadable || (n && !p) ? null : { t, p };
  },

  // What you decided. The store asks again whether it can happen, as the ticket may have moved on since this was drawn.
  decide(id, event, cx) { return this.doing(async () => { await addEvent(id, event); if (this.back) { this.words.set_value(""); this.stopWriting(); } }, cx); },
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
    const { t: x, p } = now, beside = besideBoard(this.width);
    return v_flex().id("tk-details").flex_none().min_h(0).bg(t.surface).border_color(t.border)
      .map((el) => (beside ? el.w(SIDE_W).h_full().border_l(1) : el.w_full().h(Math.round((this.height ?? 800) * SHARE)).border_t(1)))
      .child(h_flex().flex_none().px(16).pt(14).pb(8).gap(10).items_start()
        .when(Boolean(p), (el) => el.child(this.button(t, "tk-back", "", "mods/pr-review/chevron-left.svg", `Back to ${x.title}`, () => { this.on = x.id; this.back = null; })))
        .child(v_flex().flex_1().min_w(0).child(div().text_size(15).font_semibold().child(p?.name ?? x.title))
          .child(div().text_size(12).text_color(t.muted).child(p ? `Step ${p.n} of ${x.title}${p.by > 0 ? `. Found by step ${p.by} while it worked` : ""}` : `${x.id} in ${folderName(x.repo)}`)))
        .child(this.button(t, "tk-close", "", "mods/pr-review/x.svg", "Close (Esc)", () => { this.open = false; this.back = null; })))
      .when(!p && !x.merged && x.stopped == null, (el) => el.child(this.tools(t, x)))
      .when(!p, (el) => el.child(this.stages(t, x)))
      .child(v_flex().id(`tk-read-${x.id}.${p?.n ?? ""}`).flex_1().min_h(0).px(16).pt(6).pb(20).gap(20).overflow_y_scrollbar().children((p ? this.partBody(t, x, p) : this.ticketBody(t, x)).filter(Boolean)))
      .children([this.foot(t, x, p)].filter(Boolean));
  },

  // Its agent, and stopping it. A ticket that's stopped leaves its branch and its agent's terminal as they are.
  tools(t, x) {
    const pane = agentOf(x), h = HARNESS[x.h]?.name ?? "An agent", row = (...el) => h_flex().flex_none().px(16).pb(12).gap(8).flex_wrap().items_center().children(el.filter(Boolean));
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
      if (!oid || !shared("pr-review.window")) show("prs"); // an open Git window takes a commit itself
    });
  },
  // The Agents map with its agent as the one you're on, so its sub-agents are in view.
  showAgents(pane) {
    this.leave(() => {
      const there = spaces().find((s) => s.tabs.some((tab) => tab.id === pane.tab))?.id === focused()?.space;
      if (!there) setShared("panel.carry", { id: "graph", at: Date.now() }); // the panel comes along to its space (tabs-plus)
      run("agent.focus", { terminal: pane.terminal });
      if (there) show("graph");
    });
  },

  press(t, id, label, main, onClick) {
    return h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(7).border_1().text_size(12).font_medium().cursor_pointer().role("button")
      .map((el) => (main ? el.bg(t.solid).border_color(t.solid).text_color(t.solid_foreground) : el.bg(t.raised).border_color(t.input))).when(this.deciding, (el) => el.opacity(0.5)).hover((s) => s.opacity(0.88))
      .on_click((e, cx) => { if (e?.click_count > 1) return; onClick(cx); cx.notify(); }).child(label); // a double-click's second press would be about what came next, unread
  },

  // The seven stages, each named.
  stages(t, x) {
    const { i } = track(x);
    return h_flex().flex_none().px(16).pb(10).justify_between().children(SEVEN.map(([, label], k) => v_flex().gap(6)
      .child(div().h(6).w(k === i ? 14 : 6).rounded(3).map((el) => (k > i ? el.border_1().border_color(t.dim) : el.bg(k === i ? t.foreground : t.dim))))
      .child(div().text_size(12).text_color(k === i ? t.foreground : k > i ? t.dim : t.muted).child(label))));
  },

  gate(t, [name, says]) { return div().text_color(t.muted).child(h_flex().flex_wrap().gap_x(6).child(div().font_semibold().text_color(t.foreground).child(`${name}.`)).child(says)); },

  checks(t, x, of) {
    return of.want.map((c, i) => {
      const { word, tone, says, out } = checkRow(x, of, c);
      return v_flex().id(`tk-check-${i}`).gap(4)
        .child(h_flex().gap(8).items_start().child(tone ? svg(`mods/pr-review/${tone === "done" ? "check" : "x"}.svg`).size(13).mt(3).flex_none().text_color(t[tone]) : div().size(9).mx(2).mt(5).flex_none().rounded_full().border_1().border_color(t.dim))
          .child(v_flex().flex_1().min_w(0).gap(3).items_start().child(div().child(`${c.what}${c.app ? " (real app)" : ""}`)).child(div().text_size(12).text_color(t.muted).child(says)).when(Boolean(c.cmd), (el) => el.child(command(t, c.cmd))))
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

  partBody(t, x, p) {
    const h = HARNESS[x.rev]?.name ?? x.rev;
    return [this.gate(t, partGate(x, p)), p.head && x.place && h_flex().child(this.press(t, "tk-commit", `Changes in ${short(p.head)}`, false, () => this.showGit(x, p.head))), this.newCommand(t, x, p), section(t, "What was asked for", div().child(p.asked), p.words && fact(t, "You added", p.words)),
      p.said && section(t, "What it says it did", div().child(p.said)), this.verify(t, x, p),
      p.head && section(t, "Review", div().text_size(12).text_color(t.muted).child(`${h} reads this. It didn't write it, and can only read.`),
        ...(p.problems?.length ? p.problems.map((q) => h_flex().gap(8).items_start().child(svg("mods/pr-review/triangle-alert.svg").size(13).mt(3).flex_none().text_color(t.working)).child(v_flex().flex_1().min_w(0).gap(3).items_start().child(q.what).when(Boolean(q.at), (el) => el.child(code(t, q.at)))))
          : [div().child(p.problems ? "Nothing to fix." : "Not started. It starts when every check has run and none failed.")])), this.happened(t, x, p.n)];
  },

  ticketBody(t, x) {
    const own = x.want.map((c) => c.what), kids = this.kids[x.id] ?? [];
    const spec = section(t, "Spec", x.spec && fact(t, "What", x.spec.what), own.length > 0 && fact(t, "Done when", own), x.spec?.out.length > 0 && fact(t, "Left out", x.spec.out), x.said.length > 0 && fact(t, "You added", x.said), fact(t, "You asked", x.asked));
    const planned = (c) => v_flex().gap(3).items_start().child(h_flex().w_full().gap(8).items_start().child(div().flex_1().min_w(0).child(`${c.what}${c.app ? " (real app)" : ""}`)).when(Boolean(c.cmd) && !this.usedIn(x).has(c.cmd), (el) => el.child(div().flex_none().text_size(12).text_color(t.accent).child("New command"))))
      .child(c.cmd ? command(t, c.cmd) : div().text_size(12).text_color(t.muted).child("No command can try this, so it will say “Not checked”."));
    const plan = x.hold != null && section(t, "Plan", ...x.parts.map((p) => h_flex().gap(10).items_start().child(div().w(14).flex_none().text_color(t.dim).child(String(p.n)))
      .child(v_flex().flex_1().min_w(0).gap(8).child(v_flex().child(div().font_medium().child(p.name)).child(div().text_size(12).text_color(t.muted).child(p.asked)).when(Boolean(p.risk), (el) => el.child(div().text_size(12).text_color(t.accent).child(`Risk: ${p.risk}`))).when(p.after.length > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`After ${p.after.join(", ")}`)))).children(p.want.map(planned)))),
      div().pt(4).font_medium().child("When they're all done"), ...x.want.map(planned));
    const steps = x.started && section(t, "Steps", v_flex().children(x.parts.map((p) => this.step(t, x, p))));
    const working = kids.filter((k) => k.running).length;
    const started = kids.length > 0 && section(t, "Sub-agents", div().text_size(12).text_color(t.muted).child(`${HARNESS[x.h]?.name ?? "Its agent"} started ${many(kids.length, "sub-agent")}. ${working ? `${working} still working.` : "All finished."}`), this.kidsList(t, x, kids));
    return [this.gate(t, ticketGate(x)), this.newCommand(t, x, x), steps, started, spec, plan, x.started && this.verify(t, x, x), this.happened(t, x, null)];
  },

  // One line of the plan's checklist. A press opens the step.
  step(t, x, p) {
    const c = stepSays(x, p, Date.now()), now = ["build", "verify", "review"].includes(p.stage), key = `${x.id}.${p.n}`;
    return h_flex().id(`tk-${key}`).mx(-6).px(6).py(5).gap(8).items_start().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.on = key; this.open = true; this.back = null; cx.notify(); })
      .child(p.stage === "done" ? svg("mods/pr-review/check.svg").size(13).mt(3).flex_none().text_color(c.ok ? t.done : t.muted) : div().size(9).mx(2).mt(5).flex_none().rounded_full().map((el) => (now ? el.bg(t.working) : el.border_1().border_color(t.dim))))
      .child(v_flex().flex_1().min_w(0).child(div().child(`${p.n}. ${p.name}`)).when(Boolean(c.says), (el) => el.child(div().text_size(12).text_color(c.red ? t.blocked : t.muted).child(c.says))))
      .when(c.added != null, (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(`+${c.added} −${c.deleted}`)));
  },

  // Commands you already approved on another ticket in this repository: a plan marks the rest as new.
  usedIn(x) { return new Set((this.tickets ?? []).filter((o) => o.repo === x.repo && o.id !== x.id).flatMap((o) => o.okd ?? [])); },

  // Your decision stays at the foot. Where something failed, sending it back is the one that stands out.
  foot(t, x, p) {
    const d = decision(x, p), says = this.trouble && div().text_size(12).text_color(t.blocked).child(this.trouble);
    if (!d) return says ? div().flex_none().p(12).child(says) : null;
    const press = (...of) => this.press(t, ...of);
    const box = v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).when(Boolean(says), (el) => el.child(says));
    if (this.back) return box.child(div().text_size(12).text_color(t.muted).child(d.ask))
      .child(div().px(10).py(6).rounded(8).bg(t.background).border_1().border_color(t.input).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.words.focus(); }).child(Textarea.new(this.words).id("tk-words").h(56).w_full().text_size(13)))
      .child(h_flex().gap(8).child(press("tk-send", "Send ⌘↵", true, (cx) => this.sendBack(cx))).child(press("tk-keep", "Cancel", false, () => this.stopWriting())));
    const yes = d.yes && press("tk-yes", d.yes[0], !d.backFirst, (cx) => this.decide(x.id, d.yes[1], cx));
    const no = press("tk-no", d.no[0], d.backFirst === true, (cx) => (d.no[1] ? this.decide(x.id, d.no[1], cx) : this.askWhy(p ? `${x.id}.${p.n}` : x.id)));
    return box.child(h_flex().gap(8).flex_wrap().children((d.backFirst ? [no, yes] : [yes, no]).filter(Boolean)));
  },

  // You write what should change: about `key` until it's sent or dropped, whatever you select meanwhile. Words you didn't
  // send are still there if you come back to the same one.
  askWhy(key) {
    if (this.wroteOn !== key) this.words.set_value("");
    this.back = this.wroteOn = key;
    this.trouble = null;
    this.words.focus();
  },
  stopWriting() { this.back = null; this.handle.focus(); },
  sendBack(cx) {
    const { t, p } = this.opened() ?? {}, text = this.words.value().trim(), back = t && decision(t, p)?.back;
    if (back && text) return this.decide(t.id, { ...back, text }, cx);
  },
  // The tickets were read again: what you're writing about may have moved on, so there's nothing left to send it back to.
  stillWriting() {
    if (!this.back || this.deciding) return;
    const now = this.opened();
    if (!now || !decision(now.t, now.p)?.back) { this.stopWriting(); this.trouble = "It moved on while you were writing, so nothing was sent."; }
  },
};
