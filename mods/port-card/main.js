// The port card: one listening server in detail, opened by Ports as a window with props { server, who, ask, fit }
// (mods/ports/main.js computes server and who; this mod decides nothing about ownership). Open in browser, copy an
// address, Go to agent, Stop. Only the button opens the browser: an address is text, with its own copy button.
// fit: the window has no set size, so the card is as tall as what it says; without it the middle scrolls.
// Stop asks here, Cancel selected (Enter alone cancels, as confirm-safe), re-checks that the pid still holds the port
// (it may have exited, and its pid been reused), then sends SIGTERM. Live CPU from `ps` every 5 s, memory from `top` every 10.
// Every close gives the keyboard back to where it was (shared emergence.over), unless Open or Go to took it elsewhere.

import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, run, props, theme, notify } from "herdr";
import { holdKeyboard, dialogButton } from "./dialog.js";
import { agePrecise, portList, formatMem, shortArgs, canStop, statOutcome, heldOutcome, boundHost, defaultInterface, ipv4 } from "./lib.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { loadInfo } from "./metric-info.js";
import { parseTop, TOP_ARGS, TOP_MS } from "./top-mem.js"; // shared/top-mem.js

const REFRESH_MS = 5000;
const STOP_CHECK_MS = 1000, STOP_WAIT_MS = 10000; // after SIGTERM: check each second, give up after ten
const CLOSE_AFTER_STOP_MS = 1200;
const COPIED_MS = 1500;
// Emergence's dialog standard (RECIPE "Dialogs"): 24px padding, 16px gaps, a 22px title row with the Esc chip, 32px
// buttons of which only the one Enter presses is filled. Type is Herdr's (no font set), mono for commands and paths.
const WIDTH = 480, LABEL_W = 96, MONO = "Geist Mono";
const M = { pad: 24, gap: 16 };
const EXEC = { timeout: 4000 }, TOP_EXEC = { timeout: 8000 };
const ICON = (name) => `mods/port-card/${name}.svg`;
const KIND = { web: "app-window", db: "database", debug: "bug", docker: "container", other: "plug" }; // as the Ports row
const STATUS = { working: "working", blocked: "needs you", done: "finished", idle: "idle" };
const STATE_INK = { working: "working", blocked: "blocked", done: "done", idle: "muted" }; // theme colour names
const FORGOTTEN_S = 3600; // an orphan's age turns amber past an hour, as its Ports row

export default class PortCard extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.dialog = holdKeyboard(cx, () => this.handle.focus());
    const s = props()?.server;
    this.asking = !!props()?.ask && canStop(props()?.who);
    this.sel = null; // the selected button's id; null: the default
    this.stat = null; // { age, cpu } from the last ps
    this.state = "live"; // live | stopping | stopped | still
    if (!s) return; // herdr-app check: no props
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    this.footprint(cx);
    cx.timer.every(TOP_MS, (cx) => this.footprint(cx));
    exec("ps", ["-p", String(s.pid), "-o", "args="], EXEC).then((r) => { this.args = r.stdout.trim(); cx.notify(); }).catch(() => {});
    if (s.network) this.findHost(cx);
  }

  // What others on the network would type: the address the server is bound to, else this Mac's own (two quick reads;
  // without an answer the card only warns).
  async findHost(cx) {
    let host = boundHost(props().server.hosts ?? []);
    if (host === "") {
      const route = await exec("/sbin/route", ["-n", "get", "default"], EXEC).catch(() => null);
      const name = defaultInterface(route?.stdout);
      host = name && ipv4((await exec("/usr/sbin/ipconfig", ["getifaddr", name], EXEC).catch(() => null))?.stdout);
    }
    if (!host) return;
    this.host = host;
    cx.notify();
  }

  async refresh(cx) {
    if (this.state !== "live") return;
    const s = props().server;
    const stat = statOutcome(await exec("ps", ["-p", String(s.pid), "-o", "etime=,%cpu="], EXEC).catch(() => null));
    if (stat === "error") return; // a timeout or failed exec: keep what's shown, try again next time
    if (stat === "gone") { this.state = "stopped"; cx.notify(); return; }
    this.stat = stat;
    cx.notify();
  }

  // Its memory, as Activity Monitor has it; a failed read keeps the last.
  async footprint(cx) {
    if (this.state !== "live" || this.topping) return;
    this.topping = true;
    const { pid } = props().server;
    const r = await exec("top", [...TOP_ARGS, "-pid", String(pid)], TOP_EXEC).catch(() => null);
    this.mem = (r?.code === 0 ? parseTop(r.stdout).get(pid) : null) ?? this.mem;
    this.topping = false;
    cx.notify();
  }

  // Herdr closes a popup on Esc and on a click outside, past key(): this still runs. ("close" is the lifecycle name.)
  async close() { this.dialog.closed(); }

  open(cx) {
    cx.open_url(props().server.url);
    this.dialog.dismiss(true);
  }

  goTo() {
    const w = props().who;
    if (w.sub) run("terminal.peek", { terminal: w.address });
    else if (w.agent) { run("agent.focus", { terminal: w.address }); run("pane.focus", { terminal: w.address }); }
    else { if (w.tab) run("tab.select", { id: w.tab }); run("pane.focus", { terminal: w.address }); }
    this.dialog.dismiss(true);
  }

  // Whether this pid still holds this port (it may have exited, and its pid gone to something else): true, false, or
  // null when lsof itself failed.
  async held() {
    const { pid, port } = props().server;
    const r = await exec("lsof", ["-nP", "-a", "-p", String(pid), `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpcn"], EXEC).catch(() => null);
    return heldOutcome(r, pid, port);
  }

  async stop(cx) {
    const { pid, port } = props().server;
    this.asking = false;
    if (!canStop(props().who)) return; // never Docker, however Stop was reached
    const held = await this.held();
    if (held === null) {
      notify({ title: `Couldn't check :${port}`, body: "Nothing was stopped. Try again.", level: "warning" });
      cx.notify();
      return;
    }
    if (!held) {
      notify({ title: `:${port} already stopped`, level: "info" });
      this.state = "stopped";
      cx.notify();
      return;
    }
    const k = await exec("kill", [String(pid)], EXEC).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
    if (k.code !== 0) {
      notify({ title: `Couldn't stop :${port}`, body: (k.stderr ?? "").trim(), level: "error" });
      cx.notify();
      return;
    }
    this.state = "stopping";
    cx.notify();
    for (let waited = 0; waited < STOP_WAIT_MS; waited += STOP_CHECK_MS) {
      await new Promise((ok) => cx.timer.after(STOP_CHECK_MS, ok));
      if ((await this.held()) === false) { // null (lsof failed) keeps waiting
        this.state = "stopped";
        cx.notify();
        cx.timer.after(CLOSE_AFTER_STOP_MS, () => { if (this.state === "stopped") this.dialog.dismiss(); });
        return;
      }
    }
    this.state = "still";
    notify({ title: `:${port} is still running`, body: "Something may have restarted it (a watcher, or the agent).", level: "warning" });
    cx.notify();
  }

  // The buttons for the moment: the question while asking, else Stop (apart, at the left), Go to and Open in browser
  // (each where it applies).
  buttons() {
    const s = props().server, w = props().who, live = this.state === "live";
    if (this.asking && canStop(w)) return [
      { id: "cancel", label: "Cancel", act: (cx) => { this.asking = false; this.sel = null; cx.notify(); } },
      { id: "stop", label: "Stop", danger: true, act: (cx) => this.stop(cx) },
    ];
    const go = w.kind === "sure" || w.kind === "probable"
      ? [{ id: "go", label: w.agent ? "Go to agent" : "Go to terminal", act: () => this.goTo() }] : [];
    const stop = canStop(w) && live ? [{ id: "ask", label: "Stop…", danger: true, act: (cx) => { this.asking = true; this.sel = null; cx.notify(); } }] : [];
    const open = s.web && live ? [{ id: "open", label: "Open in browser", act: (cx) => this.open(cx) }] : [];
    return [...stop, ...go, ...open];
  }

  selected(list) {
    // Open in browser, else Go to, else what's left: never Stop while there's another.
    const fallback = this.asking ? "cancel" : (list.find((b) => b.id === "open") ?? list.find((b) => b.id === "go") ?? list[0])?.id;
    return list.some((b) => b.id === this.sel) ? this.sel : fallback;
  }

  key(e, cx) {
    const list = this.buttons(), i = list.findIndex((b) => b.id === this.selected(list));
    if (e.key === "escape" && this.info) { this.info = false; cx.notify(); }
    else if (e.key === "escape") this.dialog.dismiss();
    else if (e.key === "enter") list[i]?.act(cx);
    else if (["left", "right", "tab"].includes(e.key) && list.length) {
      const step = e.key === "left" ? -1 : 1;
      this.sel = list[(i + step + list.length) % list.length].id;
      cx.notify();
    } else return;
    cx.stop_propagation();
  }

  copy(cx, text) {
    cx.write_to_clipboard(text);
    this.copied = text;
    cx.notify();
    cx.timer.after(COPIED_MS, (cx) => { this.copied = null; cx.notify(); });
  }

  // The owner's program mark, at half strength when only probable (as the Ports row draws it).
  mark(t, w, size) {
    const p = w.program;
    if (!p?.icon) return div().size(size).flex_none().rounded(size / 2).border(1).border_color(t.dim);
    const m = p.tint && p.tile
      ? h_flex().size(size).rounded(4).bg(p.tile).items_center().justify_center().child(svg(p.icon).size(Math.round(size * 0.66)).text_color(p.color ?? t.foreground))
      : p.tint ? svg(p.icon).size(size).text_color(t.foreground) : image(p.icon).w(size).h(size).rounded(4);
    return div().size(size).flex_none().when(w.probable, (el) => el.opacity(0.5)).child(m);
  }

  // One address: its label, the address (text, not a link) and its own copy button.
  address(t, id, label, url, web) {
    const shown = url.replace(/^http:\/\//, ""), text = web ? url : shown;
    return h_flex().h(30).flex_none().gap(10).items_center()
      .child(div().w(LABEL_W).flex_none().text_color(t.muted).child(label))
      .child(div().id(`pc-${id}`).flex_1().min_w(0).truncate().font_family(MONO).text_size(12.5).text_color(t.foreground).tooltip(url).child(shown))
      .child(h_flex().id(`pc-copy-${id}`).h(26).px(6).flex_none().items_center().rounded(6).cursor_pointer().text_size(11).text_color(t.muted)
        .hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip(`Copy ${text}`).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.copy(cx, text))
        .child(this.copied === text ? div().child("Copied") : svg(ICON("copy")).size(14)));
  }

  render() {
    const t = theme(), p = props();
    if (!p?.server) return div().id("port-card").size_full().bg(t.popover); // herdr-app check
    const s = p.server, w = p.who, owned = w.kind === "sure" || w.kind === "probable";
    const others = s.ports.filter((x) => x !== s.port);
    const fact = (label, value) => h_flex().flex_none().gap(8).items_start()
      .child(div().w(LABEL_W).flex_none().text_color(t.muted).child(label))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(value));

    // The command behind it: whole, up to three lines.
    const command = div().id("pc-cmd").flex_none().max_h(54).overflow_hidden().line_height("18px").font_family(MONO).text_size(12.5)
      .text_color(t.foreground).when(Boolean(this.args), (el) => el.tooltip(this.args)).child(shortArgs(this.args, s.command) || s.command);

    // Where you'd open it from. A server bound to one network address has no other address on this Mac.
    const lan = this.host ? s.url.replace(/\/\/[^/:]+|\/\/\[[^\]]*\]/, `//${this.host}`) : null;
    const addresses = v_flex().id("pc-box").flex_none().pl(14).pr(8).py(6).rounded(10).bg(t.raised)
      .when(lan !== s.url, (el) => el.child(this.address(t, "here", "This Mac", s.url, s.web)))
      .when(Boolean(lan), (el) => el.child(this.address(t, "lan", "Your network", lan ?? "", s.web)))
      .child(div().pl(LABEL_W + 10).pb(4).text_size(12).text_color(s.network ? t.working : t.dim)
        .child(s.network ? "Anyone on the same network can open it." : "Only this Mac can open it."));

    // Who: the program and where it lives, its state; under it what it's doing, why it's only probably this agent's, or
    // where an orphan runs. Both decided by Ports (lib ownerLines).
    const name = w.program?.name, rest = owned && name && w.line1.startsWith(name) ? w.line1.slice(name.length) : null;
    const owner = v_flex()
      .child(h_flex().id("pc-who").gap(8).items_center().tooltip(w.line1)
        .child(this.mark(t, w, 16))
        .child(h_flex().flex_1().min_w(0)
          .map((el) => rest === null ? el.child(div().truncate().child(w.line1))
            : el.child(div().flex_none().font_medium().child(name)).child(div().min_w(0).truncate().child(rest))))
        .when(owned && !!STATUS[w.status], (el) => el.child(div().flex_none().text_size(12).text_color(t[STATE_INK[w.status]]).child(STATUS[w.status]))))
      .when(Boolean(w.line2), (el) => el.child(div().id("pc-why").pl(24).truncate().text_size(12).text_color(t.muted).tooltip(w.line2 ?? "").child(w.line2 ?? "")));

    const st = this.stat, live = this.state === "live";
    const forgotten = w.kind === "orphan" && (st?.age ?? s.age) > FORGOTTEN_S;
    const age = !live ? div().text_color(this.state === "still" ? t.working : t.muted)
        .child(this.state === "stopping" ? "Stopping…" : this.state === "stopped" ? "Stopped" : "Still running")
      : div().when(forgotten, (el) => el.text_color(t.working)).child(st ? agePrecise(st.age) : "…");
    const using = !st || !live ? div().text_color(t.muted).child(live ? "…" : "Nothing")
      : h_flex().gap(4).items_center()
        .child(div().child(`${this.mem == null ? "…" : formatMem(this.mem)} of memory, ${st.cpu}% CPU`))
        .child(infoDot(t, { mod: "port-card", id: "load", info: loadInfo(st.cpu, this.mem), open: !!this.info, onOpen: (open, cx) => { this.info = open; cx.notify(); } }));

    const facts = v_flex().flex_none().gap(8)
      .child(fact("Started by", owner))
      .when(Boolean(s.cwd), (el) => el.child(fact("Folder", div().id("pc-folder").whitespace_nowrap().overflow_hidden().text_ellipsis_start()
        .font_family(MONO).text_size(12.5).tooltip(s.cwd).child(w.folderText || s.cwd))))
      .child(fact("Running for", div().id("pc-running").tooltip(`pid ${s.pid}`).child(age)))
      .child(fact("Using", using))
      .when(others.length > 0, (el) => el.child(fact("Also on", div().child(others.map((x) => `:${x}`).join("  ")))));

    // Buttons (RECIPE "Dialogs"): only the one Enter presses is filled (solid; a destructive one in blocked), with ↵.
    const list = this.buttons(), sel = this.selected(list);
    const button = (b) => dialogButton(t, `pc-${b.id}`, b.label, sel === b.id, b.danger, (_e, cx) => b.act(cx));
    const apart = list[0]?.id === "ask" ? 1 : 0;

    const body = v_flex().gap(M.gap).child(command).child(addresses).child(facts);
    return v_flex().id("port-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .map((el) => p.fit ? el.w(WIDTH) : el.size_full().min_h(0))
      .p(M.pad).gap(M.gap).rounded(10).bg(t.popover).text_size(13)
      .child(h_flex().h(22).flex_none().items_center().gap(10)
        .child(svg(ICON(KIND[s.kind] ?? "plug")).size(16).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(`Port ${s.port}`))
        .child(this.dialog.escChip(t)))
      .child(p.fit ? body : v_flex().id("pc-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body))
      // The Stop question states the deciding fact (Ports' stopFact, never a verdict).
      .when(this.asking, (el) => el.child(div().flex_none().text_size(12).line_height("16px").text_color(t.muted)
        .child(`Stop ${s.command} (pid ${s.pid})? ${w.fact ? `${w.fact} ` : ""}Closes ${portList(s.ports)}.`)))
      .child(h_flex().flex_none().flex_wrap().gap(8).items_center()
        .children(list.slice(0, apart).map(button))
        .child(h_flex().flex_none().ml_auto().gap(8).children(list.slice(apart).map(button))));
  }
}
