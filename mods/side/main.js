// Side sessions: ⌘⌥/ on an agent's pane opens a side chat beside it that has the agent's conversation as background
// (Claude, pi, omp: a fresh session; OpenCode: a read-only fork shown without its history), in the right panel's Side view,
// one tab per side chat (findings and design: docs/superpowers/specs/2026-11-15-side-sessions-*.md, local).
// One mod, three copies:
//   props {resident: true}  a 0px layout block that gets the key commands (a mod hears them only while shown);
//   props {panel: true}     the Side view's header: a tab per open side chat, ✕ to end one;
//   props {view: "harnesses"} the popup choosing which harnesses side sessions work for.
// The copy itself is the harness's own (side.py's adapters). It runs in a slot: a terminal side-N that the layout's
// fixed block side-N shows, hosting one chat after another (host.py) and never ending, because Herdr deletes a block
// whose terminal is finished from the layout file, and emergence.json is the repo's. Switching tabs is layout.select
// (click state), never a layout-file write. One idle host is kept warm, so a key press shows its slot at once
// ("Opening a side chat…") while the helper finds the session and the agent loads.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { holdKeyboard, dialogButton, DIALOG } from "./dialog.js";
import { exec, hc, run, theme, props, nextCommand, focused, panes, agents, terminals, spaces, knownAgents, notify,
  openOverlay, appHome, home, layout, shared, setShared, settings } from "herdr";
import { NAMES, harnessOf, decide, noticeFor, tabsOf, started, claim, BANNER, withoutTab, INTRO, withoutStarting, withoutStale, sideFrame, entry } from "./lib.js";
import { slotView, show as showSlot } from "./slots.js";
import { holder } from "./keyboard.js";
import { tried } from "./tried.js";

const SUPPORTED = ["claude", "codex", "opencode", "pi", "omp"]; // harnesses with an adapter in side.py
// Each harness's mark, as Herdr draws it (tint: a one-colour icon, inked like the text).
const MARKS = { claude: ["icons/claude.svg"], codex: ["icons/codex.svg"], opencode: ["icons/opencode.svg", true], pi: ["icons/pi.svg", true], omp: ["mods/inbox/omp.svg"] };
const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
// The person's harness switches: only the ones they flipped (never switched = on). Shared, not localStorage: each copy
// of a mod (key listener, popup) has its own store.
const choices = () => shared("side.harnesses") ?? null;
const say = (n, level = "info") => n && notify({ ...n, level });
const warn = (n) => say(n, "warning");
const py = (file, args, timeout = 30000) => exec("python3", ["-B", `${appHome()}/mods/side/${file}`, ...args], { timeout });
const SLOT_DIR = () => `${appHome()}/data/side/slots`;
const layoutSlots = () => (find(layout(), "side-slots")?.children ?? []).map((c) => c.id);
const view = () => slotView(terminals(), layoutSlots(), shared("side.tabs") ?? {}, Date.now());
const onSide = () => !find(layout(), "panel")?.hidden && find(layout(), "panel-body")?.active === "side";
const WATCHED_MS = 6000; // the header redraws at least every 5 s while shown (init's timer)
const starting = {}; // slot -> when its host's start began (lib withoutStarting); one resident copy starts hosts
const taken = new Set(); // slots whose hc run found the name taken: a host Herdr doesn't list as live (host)

async function helper(op, req) {
  try {
    const r = await py("side.py", [op, "--json", JSON.stringify(req)]);
    if (r.code !== 0) return { error: { code: "helper", message: r.stderr.trim().split("\n").pop() || `side.py exited ${r.code}` } };
    return JSON.parse(r.stdout);
  } catch (e) {
    return { error: { code: "helper", message: String(e?.message ?? e) } };
  }
}

const show = (slot, focus) => showSlot(run, slot, focus);

// What opening the panel goes to (lib entry), for the agent in terminal `agent` or wherever you are (null).
const target = (agent) => entry({ open: view().open, last: find(layout(), "side-slots")?.active, tabs: shared("side.tabs") ?? {}, agent });

// The panel given the keyboard back: into the chat last shown, else the first open, as ⌘⌥/ shows one (the chats'
// stack may be hidden). Only ever shows one: this can run again for the same signal (a reload's new copy), so
// starting one is Side.open's alone, a command heard once.
function enter() {
  const to = target(null);
  if (to) show(to.show);
}

// Where you are: the focused pane, its agent's harness (null: none, or not a pane) and whether it's on another machine.
// inChat: with the keyboard in a side chat (no pane), the agent the chat is about: "New chat" is another about it.
function here(inChat = false) {
  const f = focused(), about = inChat && !f?.pane && onSide() ? shared("side.tabs")?.[find(layout(), "side-slots")?.active]?.agent : null;
  const pane = f?.pane ? panes().find((x) => x.pane === f.pane) : about ? panes().find((x) => x.terminal === about) : null;
  const agent = pane && agents().find((a) => a.pane === pane.pane), h = harnessOf(pane, agent);
  return { pane, agent, h, remote: !!(h && spaces().find((s) => s.id === f.space)?.machine) };
}
const choice = (h) => decide(h, choices(), SUPPORTED);

export default class Side extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.view === "harnesses") return this.initChooser(cx);
    if (p.panel) {
      this.kb = holder({ id: "side", panel: true, focus: enter, held: () => false, shown: onSide }); // a chat's terminal has the keyboard, never this
      return cx.timer.every(5000, (cx) => cx.notify()); // a handed-over chat that never started drops out
    }
    if (!p.resident) return;
    this.retryAt = shared("side.retry")?.at; // a retry from before this load isn't for us
    const saved = choices(), kept = withoutStale(saved, SUPPORTED); // the first chooser's leftovers go (lib withoutStale)
    if (JSON.stringify(kept) !== JSON.stringify(saved)) setShared("side.harnesses", kept);
    // Emergence settings draws these switches too, and mods can't import each other.
    const offer = { names: NAMES, supported: SUPPORTED };
    if (JSON.stringify(shared("side.supported")) !== JSON.stringify(offer)) setShared("side.supported", offer);
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "chat" || c === "open") tried("side");
        if (c === "chat") this.press(false);
        else if (c === "open") try { this.open(); } catch (e) { warn({ title: "Side chat couldn't open", body: String(e?.message ?? e) }); }
        else if (c === "harnesses") openOverlay({ mod: "side", props: { view: "harnesses" }, kind: "dialog", width: 440 });
      }
    });
  }

  // Not awaited by the command loop, so a second press during a copy finds busy set; a throw never kills the loop.
  press(retry) {
    this.chat(retry).catch((e) => warn({ title: "Side chat couldn't start", body: String(e?.message ?? e) }));
  }

  // ---- ⌘⇧S or the Side button opened the panel (tabs-plus: side.open, once a press): the chat with the agent you're on, else a new one ----
  // Started as ⌘⌥/ does, with all it checks: a start that fails says why, and the panel closes (lib sideFrame). Where
  // none can start (a shell) nothing is tried, and with none open the panel keeps its hint.
  open() {
    const { pane, h, remote } = here();
    const to = target(h && !remote && choice(h).action !== "notice" ? pane.terminal : null);
    if (to?.start) this.press(false);
    else if (to) show(to.show);
  }

  // ---- ⌘⌥/: a side chat for the focused agent ----
  async chat(retry) {
    if (this.busy) return say({ title: "A side chat is already opening" });
    this.busy = true;
    let shown = null, ok = false; // a warm slot shown before the helper ran is dropped again if the press fails
    try {
      const { pane, agent, h, remote } = here(true);
      if (remote) return say({ title: "Side chat works on this computer's agents" });
      const d = choice(h);
      if (d.action === "choose" && !retry) {
        openOverlay({ mod: "side", props: { view: "harnesses", then: "chat" }, kind: "dialog", width: 440 });
        return;
      }
      if (d.action !== "open") return say(d.notice ?? { title: "Choose harnesses first" });
      const slotted = !!find(layout(), "side-slots");
      await this.warming; // a host being started for a slot must not be started twice
      const spot = slotted ? claim(withoutStarting(view(), starting, Date.now())) : null; // before any copy: a copy with nowhere to go would be left behind
      if (slotted && !spot) return say({ title: "Close a side chat first" });
      const label = `${NAMES[h]} · ${(pane.cwd ?? "").split("/").filter(Boolean).pop()}`; // folders tell chats apart; tab names repeat
      const from = pane.branch || agent?.tab_name || null; // as the inbox names an agent
      const about = { harness: h, label, from, agent: pane.terminal }; // agent: whose chat it is, for ⌘⇧S (lib entry)
      if (spot && !spot.create) { this.tab(spot.slot, about); show(spot.slot); shown = spot.slot; } // at once: its host is warm
      const pid = terminals().find((t) => t.address === pane.terminal)?.foreground?.pid;
      const found = await helper("locate", { harness: h, pid, cwd: pane.cwd });
      if (found.error) return warn(noticeFor(found, h));
      const made = await helper("copy", { session: found.session, pid, dataDir: `${appHome()}/data/side` });
      if (made.error) return warn(noticeFor(made, h));
      if (!slotted) run("terminal.open", { argv: made.launch.argv, folder: made.launch.cwd, place: "right", name: `${NAMES[h]} · side` });
      else if (!(await this.start(spot, made.launch, about))) return;
      ok = true;
      say(noticeFor(found, h));
      say(noticeFor(made, h));
    } finally {
      if (shown && !ok) setShared("side.tabs", withoutTab(shared("side.tabs") ?? {}, shown)); // the panel moves off it
      this.busy = false;
      this.warm(); // the next press's slot
    }
  }

  // What the panel and the sidebar show for a slot; its time keeps it open until its agent has started (lib slotView).
  tab(slot, about) {
    setShared("side.tabs", { ...(shared("side.tabs") ?? {}), [slot]: { ...about, at: Date.now() } });
  }

  // A slot's host: its terminal runs host.py, which never ends (the slot's layout block depends on it). A name already
  // taken is the slot's host still running from before a Herdr restart, which terminals() may not list yet: it's used
  // as it is (if it isn't a host, host.py send fails and says so).
  async host(slot) {
    starting[slot] = Date.now();
    const r = await hc(["run", "--bg", "--name", slot, "--cwd", home(), "--no-parent", "--no-notify", "--",
      "python3", "-B", `${appHome()}/mods/side/host.py`, "serve", slot, SLOT_DIR()]);
    const said = (r.stderr || r.stdout).trim().split("\n").pop();
    let kind = null;
    try { kind = JSON.parse(said).error?.kind ?? null; } catch {} // not JSON: an error said in words
    const reused = r.code !== 0 && kind === "name_taken";
    if (reused) taken.add(slot);
    else taken.delete(slot);
    if (r.code !== 0 && !reused) warn({ title: "Side chat couldn't start", body: said });
    return r.code === 0 || reused;
  }

  // Keep one idle host ready, so the next key press shows its slot at once (its terminal exists before it's shown).
  warm() {
    if (this.warming || this.busy || !find(layout(), "side-slots")) return; // a press claims its own slot
    const v = withoutStarting(view(), starting, Date.now());
    if (v.idle.length || !v.missing.length || v.missing.some((s) => taken.has(s))) return; // a taken host is a warm one
    this.warming = this.host(v.missing[0]).catch(() => false).finally(() => { this.warming = null; });
  }

  // Hand the chat to its slot's host (starting the host first when none was warm).
  async start({ slot, create }, launch, about) {
    if (create && !(await this.host(slot))) return false;
    const r = await py("host.py", ["send", slot, SLOT_DIR(), JSON.stringify({ argv: launch.argv, cwd: launch.cwd, intro: INTRO })]);
    if (r.code !== 0) { warn({ title: "Side chat couldn't start", body: r.stderr.trim().split("\n").pop() }); return false; }
    if (create) { // a block shown before its terminal existed stays blank until shown again (findings §3)
      this.tab(slot, about);
      show(slot);
      run("layout.hide", { id: "side-slots" });
      await exec("sleep", ["0.3"]);
      show(slot);
    }
    return true;
  }

  // ---- the Side view's header ----
  // ✕ ends the chat, never the slot's terminal (host.py). The last one closes the panel.
  async end(slot, open) {
    setShared("side.tabs", withoutTab(shared("side.tabs") ?? {}, slot));
    const others = open.filter((s) => s !== slot);
    if (others.length) show(others[0]);
    else { run("layout.hide", { id: "side-slots" }); run("layout.hide", { id: "panel" }); }
    await py("host.py", ["stop", slot, SLOT_DIR()]);
  }

  renderPanel(t) {
    const marked = started(shared("side.tabs") ?? {}, terminals()); // a running chat: its end closes the panel at once
    if (marked) setShared("side.tabs", marked);
    const { open } = view(), stack = find(layout(), "side-slots"), now = Date.now();
    // Never show an idle slot: a chat that ended by itself (/exit, Ctrl-D) moves to another open one, or closes the
    // panel as ✕ does; the view opened with none keeps its hint (lib sideFrame). Watched: open on a recent frame here.
    const watched = this.seen?.slot === stack?.active && now - this.seen.at < WATCHED_MS;
    this.seen = onSide() && open.includes(stack?.active) ? { slot: stack.active, at: now } : null;
    const d = stack && onSide() ? sideFrame({ open, active: stack.active, hidden: stack.hidden, watched }) : null;
    if (d?.show) show(d.show, false);
    else if (d?.close) { run("layout.hide", { id: "side-slots" }); if (d.close === "panel") run("layout.hide", { id: "panel" }); }
    return this.renderHeader(t, open, stack);
  }

  // The panel's top: the chats' tabs and "New chat", then what the chat shown can see. With none open and the whole
  // column to itself, the way to start one.
  renderHeader(t, open, stack) {
    const saved = shared("side.tabs") ?? {};
    const root = v_flex().id("side-header").size_full().bg(t.background).text_size(13).text_color(t.foreground)
      .on_size_change((size, cx) => { const z = Number(settings()?.zoom) || 1; this.size = { w: size.width / z, h: size.height / z }; cx.notify(); });
    const start = (id, label, main) => h_flex().id(id).flex_none().h(main ? 32 : 26).px(main ? 14 : 10).items_center().rounded(8).text_size(12).cursor_pointer()
      .map((el) => (main ? el.bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.9))
        : el.border_1().border_color(t.border).hover((s) => s.bg(t.hover))))
      .tooltip("⌘⌥/").on_click(() => run("side.chat")).child(label);
    const title = () => div().flex_none().text_size(15).font_semibold().child("Side chats");
    if (!open.length) {
      const { pane, agent, h, remote } = here();
      const what = (h && !remote && (pane.branch || agent?.tab_name)) || "an agent's work";
      const ask = `Ask about ${what} without stopping it.`;
      const sees = "The chat starts with everything the agent knows now. Nothing you ask reaches the agent.";
      if ((this.size?.h ?? 0) >= 200) {
        return root.items_center().justify_center().child(v_flex().w_full().max_w(380).p(24).gap(10).items_start()
          .child(div().text_size(15).font_semibold().child(ask)).child(div().text_color(t.muted).child(sees))
          .child(start("side-start", "Start a side chat", true)));
      }
      return root.justify_center().px(12).gap(6)
        .child(h_flex().gap(8).items_center().child(title()).child(div().flex_1()).child(start("side-start", "Start a side chat", true)))
        .child(div().text_size(12).line_height("16px").text_color(t.muted).child(`${ask} Nothing you ask reaches it.`));
    }
    const tab = ({ slot, label }) => {
      const about = saved[slot] ?? {}, on = slot === stack?.active, [icon, tint] = MARKS[about.harness] ?? [];
      // The agent's branch or tab, else the folder in the label: the mark already says which harness.
      const name = about.from || label.split(" · ").at(-1);
      return h_flex().id(`tab-${slot}`).h(28).flex_none().pl(10).pr(4).gap(6).items_center().rounded(8).cursor_pointer().tooltip(label)
        .map((el) => (on ? el.bg(t.selected) : el.text_color(t.muted))).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => show(slot))
        .when(Boolean(icon), (el) => el.child(tint ? svg(icon).size(14).flex_none().text_color(t.foreground) : image(icon).w(14).h(14).flex_none().rounded(4)))
        .child(div().truncate().max_w(220).child(name))
        .child(h_flex().id(`end-${slot}`).size(20).flex_none().items_center().justify_center().rounded(4).tooltip("End this chat").role("button").accessibility_label(`End ${label}`).text_color(t.dim).hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.end(slot, open); }).child("✕"));
    };
    const about = saved[stack?.active] ?? saved[open[0]] ?? {};
    const at = about.at ? new Date(about.at) : null;
    const upTo = at ? ` up to ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : "";
    const there = about.agent && (panes() ?? []).some((p) => p.terminal === about.agent);
    const knows = !about.from ? div().child(BANNER) : h_flex().flex_wrap().gap_x(4)
      .child("Knows")
      .child(div().id("side-agent").min_w(0).truncate().text_color(t.foreground)
        .when(Boolean(there), (el) => el.cursor_pointer().tooltip("Go to the agent").hover((s) => s.text_color(t.accent)).on_click(() => run("pane.focus", { terminal: about.agent })))
        .child(about.from))
      .when(Boolean(upTo), (el) => el.child(`${upTo.trim()}.`)).child("Nothing here reaches it.");
    return root.border_b_1().border_color(t.border)
      .child(h_flex().h(40).flex_none().px(10).gap(8).items_center()
        // The panel's button already names it: where it's narrow, the tabs get the room.
        .when((this.size?.w ?? 1000) >= 420, (el) => el.child(title()))
        .child(h_flex().id("side-tabs").flex_1().min_w(0).h_full().items_center().gap(4).overflow_x_scrollbar().children(tabsOf(open, saved).map(tab)))
        .when(open.length < (layoutSlots().length || 6), (el) => el.child(start("side-new", "New chat", false))))
      .child(div().flex_1().min_h(0).px(14).overflow_hidden().text_size(12).line_height("16px").text_color(t.muted).child(knows));
  }

  // ---- which harnesses (first use, or side.harnesses) ----
  initChooser(cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    this.picked = { ...(choices() ?? {}) };
    this.known = null;
    cx.spawn(async (cx) => {
      this.known = Object.fromEntries((await knownAgents().catch(() => [])).map((a) => [a.key, a.installed]));
      cx.notify();
    });
  }

  // Herdr's hook, on every close. Only the chooser has a dialog.
  async close() { this.dialog?.closed(); }

  done() {
    const chat = props().then === "chat"; // the press that opened this starts now, and its chat takes the keyboard
    setShared("side.harnesses", withoutStale(this.picked, SUPPORTED)); // only what was flipped: a harness never switched stays on
    if (chat) setShared("side.retry", { at: Date.now() });
    this.dialog.dismiss(chat);
  }

  renderChooser(t) {
    const known = this.known;
    const row = (h) => {
      const on = !!known?.[h] && this.picked[h] !== false, can = !!known?.[h] && SUPPORTED.includes(h);
      const why = !known ? "…" : !known[h] ? "not installed" : !SUPPORTED.includes(h) ? "coming" : null;
      return h_flex().id(`h-${h}`).h(36).px(12).gap(10).items_center().rounded(6).bg(t.surface).border_1().border_color(t.border)
        .when(can, (el) => el.cursor_pointer().on_click((_e, cx) => { this.picked = { ...this.picked, [h]: !on }; cx.notify(); }))
        .child(div().flex_1().text_color(can ? t.foreground : t.dim).child(NAMES[h]))
        .child(why ? div().text_size(12).text_color(t.dim).child(why)
          : h_flex().w(36).h(20).p(2).flex_none().items_center().rounded(10).border_1() // Emergence settings' switch
            .map((el) => on ? el.bg(t.accent).border_color(t.accent).justify_end() : el.bg(t.raised).border_color(t.input))
            .child(div().size(14).rounded(7).bg(on ? t.accent_foreground : t.muted)));
    };
    return v_flex().id("side-harnesses").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "enter") { this.done(); cx.stop_propagation(); } })
      .size_full().p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(h_flex().h(DIALOG.title).items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Side sessions"))
        .child(this.dialog.escChip(t)))
      .child(div().text_color(t.muted).child("Open a copy of an agent's conversation beside it. Choose the harnesses it works for."))
      .child(v_flex().gap(6).children(Object.keys(NAMES).map(row)))
      .child(h_flex().justify_end().child(dialogButton(t, "side-done", "Done", true, false, () => this.done())));
  }

  render(cx) {
    const t = theme(), p = props() ?? {};
    if (p.view === "harnesses") return this.renderChooser(t);
    if (p.panel) { this.kb.tick(cx); return this.renderPanel(t); }
    const retry = shared("side.retry"); // Done in the chooser opened by a key press: run that press again
    if (p.resident && retry && retry.at !== this.retryAt) { this.retryAt = retry.at; this.press(true); }
    if (p.resident) this.warm(); // here, not in init: the layout isn't read yet at init; warm() is idempotent
    return div();
  }
}
