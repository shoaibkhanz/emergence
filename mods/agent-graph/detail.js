// A sub-agent's details: what it was told, what came back, and every step between. In the Agents panel under (or beside)
// its row, or in a window of its own (agent-graph's own mod, props { detail, owner, ownerName, name, sub, panel, tab,
// near, at }). Three tabs:
//   Overview: its instruction beside its output, then its figures and the mix of work it did;
//   Steps: every tool call on a timeline (runs of one kind folded, failures never), opened to its input and output
//          (failed ones are open already); what a read returned or an edit changed is code with its line numbers;
//   Files: what it edited and read as one folder tree (shared/file-list.js), beside the selected one as it is now: code
//          in Herdr's code view, Markdown rendered, a picture drawn.
// ←/→ switch tabs, ↑/↓ move, Space opens, f goes to the next failed step, ↵ goes to its agent, Esc closes. subagents.py reads
// the transcript when this opens and every 5 s while the sub-agent runs and this shows; nothing read here is kept.

import { div, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, TextView, Editor } from "gpui-base";
import { exec, props, theme, home, appHome } from "herdr";
import { ago, groupSteps, toolMix, stepStatus, RUN_BREATH, nextFailed, stepTarget, groupTarget, offset, took, tokens, costLabel, costNote, own, modelName, foldMarkdown, filePreview, historyHint } from "./lib.js";
import { codeView } from "./code-view.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { tokensInfo, costInfo } from "./metric-info.js";
import { readImage, dropPictures, pictureSize, imageFacts, BACKDROP } from "./file-image.js";
import { windowSize } from "./window-fit.js";
import { holdKeyboard, DIALOG } from "./dialog.js";
import { detail as readDetail, step as readStep, steps as readSteps } from "./subagents.js";
import { fileList, fileOrder, fileTree, listShown, showFiles, LIST } from "./file-list.js"; // shared/file-list.js
import { detailHead, goToAgent, pair, heading, clock, roomOf, readable } from "./detail-head.js";
import { codeRows, MONO } from "./step-code.js";
import { alpha, glyph, ring, tick } from "./marks.js";

const TABS = ["overview", "steps", "files"];
const FOLD = { task: 1200, result: 1600 }; // characters shown (whole lines, fences closed: lib foldMarkdown) until Space shows the rest
const LIVE_MS = 5000;
const DIFF_LINES = 120; // subagents.py cuts an opened edit there
const FAILED_OPEN = 20; // the newest failed steps, open without being asked: subagents.py reads that many at once
const FILE = { lines: 5000, chars: 1000000 }; // an opened file's start
const PICTURES = "data/agent-graph/pictures"; // where its pictures are copied for Herdr to draw (file-image.js)
const WORD = { read: "Read", edit: "Edit", run: "Run", search: "Search", web: "Web", agent: "Sub-agent", other: "Other" };
const dur = (ms) => (ms == null ? "" : ms < 1000 ? `${ms}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : took(ms));

export class Detail {
  // host: the panel, when it's drawn there (main.js dock): { dock, room, hidden, dismiss, closed, step, can, bigger }.
  constructor(cx, p = props() ?? {}, host = null) {
    this.p = p;
    this.d = p.sub ? { ...p.sub, title: p.name, steps: [], read: [] } : null; // the card's facts while the transcript loads
    this.err = null;
    this.loading = true;
    this.tab = TABS.includes(p.tab) ? p.tab : "overview"; // the tab it opens on
    this.sel = { overview: "task", steps: null, files: null }; // per tab, by id (a refresh keeps it)
    this.open = new Set(); // ids shown whole: task, result, a step group, a step
    this.shut = new Set(); // failed steps you closed: they open by themselves
    this.stepInfo = {}; // call -> { input, output, ok } | "loading" | { error }
    this.file = null; // the opened file: { id, info: "loading" | { error, image? } | { text, more, code?: EditorState } | { image } }
    this.copies = []; // pictures this window copied for Herdr to draw (file-image.js): deleted when another file opens, or it closes
    this.followed = true; // Steps follows the newest call while it runs, until you move
    this.scroll = { overview: ScrollHandle.new(), steps: ScrollHandle.new(), files: ScrollHandle.new() };
    this.cur = null; // the selected row as this draw found it (render): selected() walks the whole list, so never per row
    this.kids = {}; // tab -> the id of each child of its scroll list, in order (null: not a row), for scroll_to_item
    this.h = host?.h ?? cx.focus_handle();
    this.dialog = host ?? holdKeyboard(cx, () => this.h.focus()); // the keyboard goes back where it was when this closes
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host calls made before a copy's first frame never resolve
      let misses = 0; // refreshes that failed in a row (its agent gone): three end the live loop
      for (;;) {
        while (this.dialog.hidden?.() && !this.closed) await cx.sleep(1000); // its panel isn't showing: nothing is read
        if (this.closed) return;
        const out = await readDetail(p.detail);
        if (this.closed) return;
        const first = !this.got;
        if (out?.detail) { this.d = out.detail; this.err = null; this.got = true; misses = 0; this.follow = true; }
        else if (!this.got) this.err = out?.error ?? { code: "failed", message: "Couldn't read it." }; // a later miss keeps what it showed
        else misses++;
        this.loading = false;
        if (first && this.got && p.atFailure && this.tab === "steps") { // F on the rows: the step that failed, not the first
          this.nextFailure(null);
          cx.timer.after(50, () => this.scrollTo(this.selected()));
        }
        this.fetch(cx);
        cx.notify();
        if (this.err || !this.d?.running || misses >= 3) return;
        await cx.sleep(LIVE_MS);
        if (this.closed) return;
      }
    });
  }

  // Herdr's close hook, forwarded by AgentGraph (this copy isn't the View).
  async close() {
    this.closed = true;
    this.file?.info?.code?.release();
    await this.dropCopies();
    this.dialog.closed();
  }

  // ---- What ↑/↓ walk in each tab, by id ----

  rows() { return groupSteps(this.d?.steps ?? []); }

  items(tab = this.tab) {
    const d = this.d ?? {};
    if (tab === "overview") return ["task", "result"];
    if (tab === "files") { const list = this.touched(); return fileOrder(list).map((i) => list[i].id); }
    return this.rows().flatMap((r) => (r.group && this.open.has(r.id) ? [r.id, ...r.steps.map((s) => s.call)] : [r.group ? r.id : r.call]));
  }

  // The files it edited, then those it only read, as the list wants them. path: as the tree shows it.
  touched() {
    const { edited = [], read = [] } = this.d ?? {}, mine = new Set(edited.map((e) => e.path)), shown = (f) => f.rel ?? f.path.replace(home(), "~");
    return [...edited.map((e) => ({ id: `e:${e.path}`, path: shown(e), edited: true, dirty: e.dirty })),
      ...read.flatMap((r) => (mine.has(r.path) ? [] : [{ id: `r:${r.path}`, path: shown(r) }]))];
  }

  selected() {
    const list = this.items();
    if (this.tab === "steps" && this.followed && this.d?.running) return list[list.length - 1] ?? null;
    const sel = this.sel[this.tab];
    if (list.includes(sel)) return sel;
    if (this.tab === "files") return this.touched()[0]?.id ?? null; // its newest edit, wherever the tree puts it
    const g = this.tab === "steps" && this.rows().find((r) => r.group && r.steps.some((x) => x.call === sel)); // a run grew around it
    return g ? g.id : list[0] ?? null;
  }

  toggle(id, cx) {
    if (!id) return;
    if (this.tab === "files") return this.openFile(cx, id, true); // again: it may have changed
    const was = this.isOpen(id), without = (set) => new Set([...set].filter((x) => x !== id));
    this.open = was ? without(this.open) : new Set([...this.open, id]);
    this.shut = was ? new Set([...this.shut, id]) : without(this.shut);
    const call = !was && this.tab === "steps" && !id.startsWith("g:") ? id : null;
    const info = call && this.stepInfo[call];
    if (call && (!info || info.error || (info !== "loading" && info.output == null))) this.loadStep(call, cx); // again while it ran
  }

  // The newest failed steps are open until you close them: a failure is what you came to read.
  failedOpen() { return (this.d?.steps ?? []).filter((s) => s.ok === false).slice(-FAILED_OPEN).map((s) => s.call); }
  isOpen(id, failed = this.tab === "steps" && this.failedOpen().includes(id)) { return this.open.has(id) || (failed && !this.shut.has(id)); }

  // What the tab showing needs read: Files' selected file; in Steps, the failed ones' input and output, in one run.
  fetch(cx) {
    this.openFile(cx);
    const calls = this.tab === "steps" ? this.failedOpen().filter((c) => !this.stepInfo[c]) : [];
    if (!calls.length) return;
    const put = (each) => { this.stepInfo = { ...this.stepInfo, ...Object.fromEntries(calls.map((c) => [c, each(c)])) }; };
    put(() => "loading");
    cx.spawn(async (cx) => {
      const out = await readSteps(this.p.detail, calls);
      if (this.closed) return;
      put((c) => out?.steps?.[c] ?? { error: out?.error?.message ?? "Couldn't read it." });
      cx.notify();
    });
  }

  // Files shows the selected file beside the list, as PR review's tree and diff: one picked by ↑/↓, a click or a tab
  // switch opens at once; `again` (Space, a click) reads it again. id: e:|r:<absolute path>. head, not readTextFile:
  // that reads past 1 MiB as empty.
  openFile(cx, id = this.tab === "files" && this.selected(), again = false) {
    if (!id || (!again && this.file?.id === id)) return;
    this.file?.info?.code?.release();
    const file = (this.file = { id, info: "loading" });
    cx.spawn(async (cx) => {
      const path = id.slice(2);
      await this.dropCopies();
      const pic = await readImage(path, exec, appHome(), PICTURES); // a picture: drawn, not read as text (null: not one)
      if (pic?.image?.copy) this.copies.push(pic.image.copy);
      if (this.closed) return this.dropCopies();
      if (this.file !== file) return; // another file opened meanwhile: its copy goes with the next open or the window
      if (pic) { this.file = { ...file, info: pic }; cx.notify(); return; }
      const r = await exec("head", ["-n", String(FILE.lines + 1), "--", path], { timeout: 5000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      if (this.closed || this.file !== file) return; // closed, or another file opened meanwhile
      const why = (r.stderr || "").trim().split("\n").pop().replace(/^head: /, "").replace(`${path}: `, "");
      const got = r.code ? { error: `Couldn't read it: ${why || "head failed"}` } : filePreview(r.stdout ?? "", FILE.lines, FILE.chars);
      this.file = { ...file, info: got.error || !got.text || /\.(md|markdown|mdx)$/i.test(path) ? got : { ...got, code: codeView(got.text, path) } };
      cx.notify();
    });
  }

  // Deletes the pictures this window copied: only its own (the panel's or another window's may be showing).
  async dropCopies() {
    const gone = this.copies;
    this.copies = [];
    await dropPictures(exec, gone);
  }

  loadStep(call, cx) {
    this.stepInfo = { ...this.stepInfo, [call]: "loading" };
    cx.spawn(async (cx) => {
      const out = await readStep(this.p.detail, call);
      if (this.closed) return;
      this.stepInfo = { ...this.stepInfo, [call]: out?.step ?? { error: out?.error?.message ?? "Couldn't read it." } };
      cx.notify();
    });
  }

  key(e, cx) {
    const list = this.items(), at = list.indexOf(this.selected());
    if (e.key === "escape" && this.info) { this.info = null; cx.notify(); }
    else if (e.key === "escape") this.dialog.dismiss();
    else if (e.key === "enter") goToAgent(this.p, this.dialog);
    else if (e.key === "left" || e.key === "right") this.show(TABS[(TABS.indexOf(this.tab) + (e.key === "left" ? TABS.length - 1 : 1)) % TABS.length]);
    else if ((e.key === "down" || e.key === "up") && list.length) {
      this.sel = { ...this.sel, [this.tab]: list[Math.max(0, Math.min(list.length - 1, at + (e.key === "down" ? 1 : -1)))] };
      if (this.tab === "steps") this.followed = false;
    } else if (e.key === "space" || e.key_char === " ") this.toggle(this.selected(), cx);
    else if (e.key === "f" && !e.modifiers?.platform && !e.modifiers?.control) this.nextFailure();
    else return;
    if (!this.closed) this.fetch(cx);
    this.scrollTo(this.selected());
    cx.stop_propagation();
    cx.notify();
  }

  // Another tab: an open ⓘ card closes with its own.
  show(tab) {
    this.tab = tab;
    this.info = null;
  }

  // f: the Steps tab, on the next failed step after the selected one (round to the first).
  nextFailure(from) {
    const failed = new Set((this.d?.steps ?? []).filter((s) => s.ok === false).map((s) => s.call));
    if (!failed.size) return;
    const was = from !== undefined ? from : this.tab === "steps" ? this.selected() : this.sel.steps;
    this.show("steps");
    this.sel = { ...this.sel, steps: nextFailed(this.items(), failed, was) };
    this.followed = false;
  }

  scrollTo(id) {
    if (this.tab === "files") return this.scroll.files.scroll_to_item(this.rowOf?.(id) ?? 0);
    const i = (this.kids[this.tab] ?? []).indexOf(id);
    if (i >= 0) this.scroll[this.tab].scroll_to_item(i);
  }

  // ---- Drawing ----

  kindColor(t, kind) {
    // Not the "Working" amber for shell commands, the commonest kind: every finished one looked still running.
    return { read: t.ansi4, edit: t.accent, run: t.muted, search: t.ansi5, web: t.ansi6, agent: t.done }[kind] ?? t.dim;
  }

  // Markdown, Herdr's own (TextView: selectable), folded to its first whole lines within `fold` characters until opened
  // (lib foldMarkdown: a cut never leaves a code fence open).
  text(t, id, body, fold) {
    const whole = this.open.has(id), all = foldMarkdown(body, Infinity), part = foldMarkdown(body, fold), shown = whole ? all : part;
    return readable(this.dialog, v_flex()).w_full().gap(6)
      .child(TextView.markdown(`md-${id}-${whole ? "all" : part.more}`, shown.text).raw_html(false).selectable(true).scrollable(false)
        .w_full().text_size(13).text_color(t.foreground))
      .when(part.more > 0, (el) => el.child(div().id(`more-${id}`).self_start().text_size(12).text_color(this.cur === id ? t.foreground : t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.sel = { ...this.sel, overview: id }; this.toggle(id, cx); cx.notify(); })
        .child(whole ? "Show less" : `Show the rest, ${part.more} more line${part.more > 1 ? "s" : ""}`)));
  }

  // What it was told.
  instruction(t, d) {
    const none = this.p.detail?.harness === "codex" ? "Codex encrypts what it tells a sub-agent, so it can't be shown." : "Its transcript has no instruction.";
    return v_flex().gap(8).child(heading(t, "Instruction"))
      .child(d.task ? this.text(t, "task", d.task, FOLD.task) : div().w_full().text_color(t.muted).child(this.loading ? "Reading its transcript…" : none));
  }

  // What came back; while it works, the last thing it said and what it's doing now.
  output(t, d, now) {
    const say = (text) => div().w_full().text_color(t.muted).child(text), last = d.steps?.at(-1), said = d.said?.text ? d.said : null;
    const body = this.loading ? [say("Reading its transcript…")] : d.result && !(d.running && d.result === said?.text) ? [this.text(t, "result", d.result, FOLD.result)]
      : !d.running ? [say("It finished without saying what it found. Its steps show what it did.")]
      : [say(said ? `Still working. This is the last thing it said, ${ago(said.at, now) === "now" ? "just now" : `${ago(said.at, now)} ago`}:` : "Still working. It hasn't said anything yet."),
        ...(said ? [this.text(t, "result", said.text, FOLD.result)] : []),
        ...(last ? [h_flex().w_full().flex_wrap().gap(6).items_center().text_color(t.muted).child(ring(t)).child(`Now: ${last.bare && last.target ? "running" : last.label}`)
          .when(Boolean(last.target), (el) => el.child(div().min_w(0).font_family(MONO).text_size(12).text_color(t.foreground).child(last.target)))] : [])];
    return v_flex().gap(8).child(heading(t, "Output")).children(body);
  }

  // One quiet figure under the two texts.
  fact(t, name, value, more = "", { tone = null, info = null } = {}) {
    return h_flex().flex_none().max_w_full().h(20).gap(6).items_center().text_size(12)
      .child(div().flex_none().text_color(t.dim).child(name)).child(div().min_w(0).truncate().text_color(t.muted).child(value))
      .when(Boolean(more), (el) => el.child(div().flex_none().text_color(tone ?? t.dim).child(more)))
      .when(Boolean(info), (el) => el.child(infoDot(t, { mod: "agent-graph", id: info.title, info, open: this.info === info.title,
        onOpen: (open, cx) => { this.info = open ? info.title : null; cx.notify(); } })));
  }

  overview(t, d, now) {
    const steps = d.steps ?? [], failed = this.failures(d), m = own(d), mix = toolMix(steps);
    const facts = h_flex().w_full().flex_wrap().gap_x(24).gap_y(4)
      .child(this.fact(t, "Tool calls", String(steps.length || m.tools), failed ? `${failed} failed` : steps.length ? "none failed" : "", { tone: failed ? t.blocked : null }))
      .child(this.fact(t, "Tokens", m.tokens ? tokens(m.tokens) : "not known", "", { info: tokensInfo(m) }))
      .child(this.fact(t, "Cost", costLabel(m) || "not known", costNote(m, d), { info: costInfo(m, d.costKind) }))
      .when(Boolean(d.model), (el) => el.child(this.fact(t, "Model", modelName(d.model))))
      .when(Boolean(d.type), (el) => el.child(this.fact(t, "Kind", d.type)))
      .when(Boolean(d.worktree), (el) => el.child(this.fact(t, "Worktree", d.worktree.split("/").pop())));
    const bar = !mix.length ? null : v_flex().w_full().gap(8)
      .child(h_flex().h(4).w_full().max_w(560).rounded(2).overflow_hidden().gap(2)
        .children(mix.map((x) => div().h_full().flex_grow(x.n).flex_basis(0).min_w(4).bg(this.kindColor(t, x.kind)))))
      .child(h_flex().gap_x(14).gap_y(4).flex_wrap().children(mix.map((x) => h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
        .child(div().size(6).rounded(3).bg(this.kindColor(t, x.kind))).child(`${WORD[x.kind]} ${x.n}`))));
    return v_flex().w_full().pb(4).gap(22).child(pair(this.dialog, this.instruction(t, d), this.output(t, d, now)))
      .child(v_flex().w_full().gap(10).pt(14).border_t(1).border_color(t.border).child(facts).when(Boolean(bar), (el) => el.child(bar)));
  }

  // A step's dot: done, in its tool's colour; running, the "Working" amber, a size up and breathing; stopped (its agent
  // ended before an answer), a still ring in its tool's colour; failed, a red ✕.
  stepDot(t, kind, status) {
    if (status === "failed") return div().size(9).flex().items_center().justify_center().text_size(10).text_color(t.blocked).child("✕");
    if (status === "running") return div().size(9).rounded(5).bg(t.working).loop("opacity", RUN_BREATH);
    if (status === "stopped") return div().size(7).rounded(4).border_1().border_color(this.kindColor(t, kind));
    return div().size(7).rounded(4).bg(this.kindColor(t, kind));
  }

  // One timeline row: offset, its dot, what it did, on what, then how long, or running / stopped, or failed and how long.
  stepRow(t, s, depth, d) {
    const id = s.group ? s.id : s.call, on = this.cur === id, open = this.isOpen(id, this.failedNow.has(id)), kind = s.kind, status = stepStatus(s, d.running);
    const bare = !s.group && s.bare && s.target; // a command with no words of its own: its program says it
    const what = s.group ? `${WORD[kind]}, ${s.steps.length} calls` : bare ? s.target : s.label;
    const target = s.group ? groupTarget(s.steps) : bare ? "" : stepTarget(s);
    const row = h_flex().id(`st-${id}`).h(28).flex_none().px(8).gap(10).items_center().rounded(4).cursor_pointer()
      .when(on, (el) => el.bg(t.hover)).hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => { this.sel = { ...this.sel, steps: id }; this.followed = false; this.toggle(id, cx); cx.notify(); })
      .child(div().w(52).flex_none().text_size(11.5).text_color(t.dim).child(d.startedAt != null ? offset(s.at - d.startedAt) : ""))
      .child(div().pl(depth * 16).flex_none().child(div().w(9).flex().justify_center().child(this.stepDot(t, kind, status))))
      .child(div().flex_shrink(1).min_w(0).truncate().text_color(t.foreground).child(what))
      .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(t.muted).child(target ?? ""))
      .child(status === "failed" ? h_flex().flex_none().gap(8).items_center() // the tag, and still how long it took
          .child(div().px(6).py(1).rounded(4).bg(alpha(t.blocked, 0.15)).text_size(11).text_color(t.blocked).child("failed"))
          .child(div().text_size(11).text_color(t.dim).child(dur(s.ms)))
        : status === "running" ? div().flex_none().text_size(11).text_color(t.working).child("running")
        : div().flex_none().text_size(11).text_color(t.dim).child(status === "stopped" ? "stopped" : dur(s.ms)))
      .child(glyph(open ? "chevron-down" : "chevron-right", 13).text_color(t.dim));
    const info = !s.group && open ? this.stepInfo[s.call] : null;
    return [row, ...(info ? [this.stepOpen(t, s, info)] : [])];
  }

  stepOpen(t, s, info) {
    // Text that isn't source code: a fenced block in Herdr's markdown view, its code font, selectable (a longer fence than any in the text).
    const plain = (name, body) => TextView.markdown(`so-${s.call}-${name}`, `${"`".repeat(6)}\n${body ?? ""}\n${"`".repeat(6)}`).selectable(true).scrollable(false)
      .w_full().text_size(12).text_color(t.foreground);
    const part = (name, body) => v_flex().w_full().gap(4).child(div().text_size(11.5).text_color(t.dim).child(name)).child(body);
    const code = info.diff ?? info.code?.text.split("\n").map((x, i) => [" ", info.code.from + i, x]);
    const file = info.input ?? "";
    const out = info.output == null ? div().text_size(12).text_color(t.dim).child(this.d?.running ? "No output yet." : "Its agent ended before it answered.")
      : code ? part(info.diff ? "What it changed" : "Output", codeRows(t, `sc-${s.call}`, code, file)) : part(info.ok === false ? "Output, failed" : "Output", plain("Output", info.output));
    return readable(this.dialog, v_flex()).id(`so-${s.call}`).flex_none().ml(roomOf(this.dialog) < 560 ? 12 : 62).mr(8).mb(8).gap(8)
      .child(info === "loading" ? div().text_size(12).text_color(t.dim).child("Reading…")
        : info.error ? div().text_size(12).text_color(t.muted).child(info.error)
        : v_flex().w_full().gap(8).when(Boolean(info.input), (el) => el.child(part(s.kind === "run" ? "Command" : "Input", plain("Input", info.input)))).child(out)
          .when(info.diff?.length >= DIFF_LINES, (el) => el.child(div().text_size(12).text_color(t.dim).child(`Its first ${DIFF_LINES} lines.`))));
  }

  steps(t, d) {
    const rows = this.rows();
    if (!rows.length) return div().text_color(t.dim).child(this.loading ? "Reading its transcript…" : d.running ? "No steps yet." : "It took no steps.");
    const kids = [], keys = [];
    this.failedNow = new Set(this.failedOpen());
    const add = (s, depth) => this.stepRow(t, s, depth, d).forEach((el, i) => { kids.push(el); keys.push(i ? null : s.group ? s.id : s.call); });
    for (const r of rows) { add(r, 0); if (r.group && this.open.has(r.id)) r.steps.forEach((x) => add(x, 1)); }
    this.kids.steps = keys;
    if (this.follow && this.followed && d.running) { this.follow = false; this.scroll.steps.scroll_to_item(keys.length - 1); } // the newest call in view
    return v_flex().id("dt-steps").flex_1().min_h(0)
      .overflow_y_scrollbar().track_scroll(this.scroll.steps).children(kids);
  }

  // The selected file: a bar (name, folders), then Herdr's code view or rendered Markdown.
  fileView(t, n) {
    if (!this.file) return v_flex().flex_1();
    const { id, info } = this.file, p = id.slice(2);
    const note = (text, c = t.dim) => v_flex().flex_1().items_center().justify_center().text_size(12).text_color(c).child(text);
    const pic = info?.image;
    const body = info === "loading" ? note("Reading…") : info.error ? note(info.error, t.muted) : pic ? this.picture(t, id, pic)
      : !info.text ? note("Empty.")
      : info.code ? Editor.new(info.code).flex_1().min_h(0)
      : v_flex().id("dt-file-md").flex_1().min_h(0).px(16).py(12).overflow_y_scrollbar()
        .child(TextView.markdown(`fv-${id}-${info.text.length}`, info.text).raw_html(false).selectable(true).scrollable(false).w_full().text_size(13).text_color(t.foreground));
    return readable(this.dialog, v_flex()).id("dt-file").flex_1().min_w(0).min_h(0).overflow_hidden()
      .child(h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .when(!listShown(), (el) => el.child(showFiles(t, n)))
        .child(div().flex_none().max_w(320).truncate().text_color(t.foreground).child(p.slice(p.lastIndexOf("/") + 1)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(stepTarget({ kind: "read", target: p }) ?? ""))
        .when(Boolean(info.more), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`its first ${FILE.lines} lines`)))
        .when(Boolean(pic), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(imageFacts(pic))))
        .child(div().flex_none().text_size(12).text_color(t.muted).child("As it is now")))
      .child(body);
  }

  // A picture, fitted to its pane (the width less the list; the height less the rest), on a light backdrop
  // (file-image.js pictureSize: a raster one never enlarged).
  picture(t, id, pic) {
    const w = roomOf(this.dialog), beside = w >= LIST.stackAt && listShown() ? LIST.w : 0;
    const fit = pictureSize(pic, Math.max(120, w - beside - 32), Math.max(120, (this.dialog.tall?.() ?? windowSize().height * 0.9) - 260));
    return v_flex().id(`dt-pic-${id}`).flex_1().min_h(0).items_center().justify_center().p(16).overflow_y_scrollbar()
      .child(div().w(fit.width).h(fit.height).flex_none().rounded(4).overflow_hidden().bg(BACKDROP).child(image(pic.src).w(fit.width).h(fit.height)));
  }

  files(t) {
    const list = this.touched();
    if (!list.length) return div().text_color(t.dim).child(this.loading ? "Reading its transcript…" : this.d?.running ? "It hasn't opened any files yet." : "It opened no files.");
    const dirty = list.filter((f) => f.dirty).length, wide = roomOf(this.dialog) >= LIST.stackAt;
    const at = list.findIndex((f) => f.id === this.cur);
    const word = (text) => div().flex_none().text_size(11).text_color(t.dim).child(text);
    const side = !listShown() ? null : fileList(t, { files: list, on: at, scroll: this.scroll.files, place: wide ? "side" : "top",
      note: dirty ? `, ${dirty} not committed` : "", pick: (i, cx) => { this.sel = { ...this.sel, files: list[i].id }; this.toggle(list[i].id, cx); },
      look: (f) => ({ faint: !f.edited, tail: [...(f.dirty ? [div().size(6).flex_none().rounded(3).bg(t.accent)] : []), word(f.edited ? "edited" : "read")] }) });
    this.rowOf = (id) => fileTree(list).findIndex((r) => !r.dir && list[r.fi].id === id); // folders are rows of its list too
    return (wide ? h_flex().items_stretch() : v_flex()).w_full().flex_1().min_h(0).rounded(8).border_1().border_color(t.border).overflow_hidden()
      .when(Boolean(side), (el) => el.child(side)).child(this.fileView(t, list.length));
  }

  tabs(t, d) {
    const n = { steps: d.steps?.length || null, files: (d.edited?.length ?? 0) + (d.read?.length ?? 0) || null }, failed = this.failures(d);
    return h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.raised).border_1().border_color(t.input).self_start()
      .children(TABS.map((k) => h_flex().id(`dt-tab-${k}`).h(26).px(12).gap(6).items_center().rounded(6).text_size(12).cursor_pointer()
        .map((el) => (k === this.tab ? el.bg(t.background).text_color(t.foreground) : el.text_color(t.muted)))
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.show(k); this.fetch(cx); cx.notify(); })
        .child(k[0].toUpperCase() + k.slice(1)).when(n[k] != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(n[k]))))
        .when(k === "steps" && failed > 0, (el) => el.child(div().text_size(11).text_color(t.blocked).child(`${failed} failed`)))));
  }

  failures(d) { return (d.steps ?? []).filter((s) => s.ok === false).length; }

  // "Asked by Margo at 12:47, working for 8m."
  line(d, now) {
    const by = this.p.ownerName ? `Asked by ${this.p.ownerName}` : "Asked", at = d.startedAt != null ? ` at ${clock(d.startedAt)}` : "";
    const end = d.endedAt ?? now, for_ = d.startedAt != null ? took((d.running ? now : end) - d.startedAt) : null, was = ago(end, now);
    return `${by}${at}, ${d.running ? (for_ ? `working for ${for_}` : "working") : `finished ${was === "now" ? "just now" : `${was} ago`}${for_ ? ` after ${for_}` : ""}`}`;
  }

  render() {
    const t = theme(), d = this.d ?? {}, now = Date.now(), dock = this.dialog.dock;
    this.cur = this.selected();
    const body = this.err
      ? v_flex().flex_1().min_h(0).gap(6).child(div().text_color(t.muted).child(this.err.message))
        .when(historyHint(this.err), (el) => el.child(div().text_size(12).text_color(t.dim).child("History is kept a week at most (Emergence settings: Sub-agent history); past that, a sub-agent drops out.")))
      : this.tab === "overview" ? v_flex().id("dt-overview").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll.overview).child(this.overview(t, d, now))
      : this.tab === "steps" ? this.steps(t, d) : this.files(t);
    const known = Boolean(this.d), head = detailHead(t, { p: this.p, host: this.dialog, name: d.title ?? this.p.name ?? "Sub-agent", tabs: this.tabs(t, d),
      mark: !known ? null : d.running ? ring(t) : tick(t), line: known ? this.line(d, now) : this.p.ownerName ? `Asked by ${this.p.ownerName}` : "", go: () => goToAgent(this.p, this.dialog) });
    if (dock) return v_flex().id("ag-detail").size_full().min_h(0).px(16).pt(14).pb(12).gap(14).text_size(13).child(head).child(body);
    return v_flex().id("ag-detail").track_focus(this.h).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(DIALOG.pad).gap(DIALOG.gap).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(head).child(body)
      .child(div().flex_none().w_full().truncate().text_size(12).text_color(t.muted)
        .child(`←→ tabs, ↑↓ move, space opens${this.failures(d) ? ", f next failure" : ""}, ↵ its agent, Esc closes`));
  }
}
