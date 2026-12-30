// Your comments on the lines of a plan that waits for you: a press on a line opens a box under it, and they go to the agent
// together, each with the line it's about. Until they're sent they're kept in shared "tickets.notes" ({ ticket: { plan (its
// time), on: { line: text } } }), so the panel, the full window and a restart have the same ones. Methods of Tickets
// (main.js installs them).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared, shared } from "herdr";
import { many } from "./board.js";

const KEY = "tickets.notes";
const QUOTE = 200; // characters of a line the agent gets back: it wrote it
const checksOf = (want, key, where) => want.map((c, i) => ({ key: `${key}.${i}`, where, quote: c.cmd ? `${c.what}: ${c.cmd}` : c.what }));

/** A plan's lines, in the order they're read: [{ key, where (what it is, in words), quote }]. */
export const planLines = (t) => [{ key: "all", where: "the whole plan" }, { key: "what", where: "what is wanted", quote: t.spec.what },
  ...t.want.map((c, i) => ({ key: `done.${i}`, where: "when it's done", quote: c.what })), ...t.spec.out.map((o, i) => ({ key: `out.${i}`, where: "what is left out", quote: o })),
  ...t.parts.flatMap((p) => [{ key: String(p.n), where: `sub-ticket ${p.n}`, quote: p.name }, ...checksOf(p.want, p.n, `a check of sub-ticket ${p.n}`)]), ...checksOf(t.want, "want", "a check of the finished ticket")];

const quoted = (words) => `, "${words.length > QUOTE ? `${words.slice(0, QUOTE)}…` : words}"`;
/** Comments ({ line: text }) as the agent reads them. */
export const inWords = (t, notes) => planLines(t).filter((l) => notes[l.key]).map((l) => `On ${l.where}${l.quote ? quoted(l.quote) : ""}:\n${notes[l.key]}`).join("\n\n");

/** "Send 2 comments", and starting anyway. */
export const noteWords = (n) => ({ send: `Send ${many(n, "comment")}`, start: `Start without ${n > 1 ? "them" : "it"}` });

const written = (t, text) => v_flex().ml(2).pl(10).border_l(2).border_color(t.accent).children(text.split("\n").map((s) => div().child(s || " ")));

export const comments = {
  // This ticket's: { line: text }, with the one you're writing as it is now.
  notes(x) {
    if (x.hold == null) return {};
    const kept = shared(KEY)?.[x.id], on = kept?.plan === x.hold ? kept.on : {}, w = this.noting;
    if (w?.id !== x.id || w.plan !== x.hold) return on;
    const { [w.line]: _was, ...rest } = on, text = this.note.value().trim();
    return text ? { ...rest, [w.line]: text } : rest;
  },
  // Those of plans that aren't waiting any more go.
  saveNotes(x, on) {
    const others = Object.entries(shared(KEY) ?? {}).filter(([id, n]) => id !== x.id && this.tickets.some((t) => t.id === id && t.hold === n.plan));
    setShared(KEY, Object.fromEntries([...others, ...(Object.keys(on).length ? [[x.id, { plan: x.hold, on }]] : [])]));
  },

  // The box is open on the page that shows: the letters are its.
  writingNote() { const now = this.opened(); return Boolean(this.noting) && !now?.p && now?.t.id === this.noting.id; },
  startNote(x, line) {
    if (this.writingNote() && this.noting.line === line) return;
    this.keepNote();
    if (this.back) this.stopWriting();
    this.note.set_value(this.notes(x)[line] ?? "");
    Object.assign(this, { noting: { id: x.id, plan: x.hold, line }, trouble: null });
    this.note.focus();
  },
  // Keeps what's in the box; an empty one is no comment.
  keepNote() {
    const x = this.noting && this.tickets?.find((t) => t.id === this.noting.id);
    if (x && x.hold === this.noting.plan) this.saveNotes(x, this.notes(x));
    this.noting = null;
  },
  stopNote() { this.noting = null; this.handle.focus(); },

  // What you said about all of the plan stays with the buttons at the foot: a press on it changes it.
  wholeNote(t, x) {
    const text = this.notes(x).all;
    if (this.writingNote() && this.noting.line === "all") return this.noteBox(t, x, "all");
    return text && div().id("tk-line-all").rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).role("button").accessibility_label("Change your comment on the whole plan").on_click((_e, cx) => { this.startNote(x, "all"); cx.notify(); }).child(written(t, text));
  },
  // A line of the plan: el, with your comment or its box under it. Once it's started there's nothing to comment on.
  line(t, x, line, el) {
    if (x.hold == null) return el;
    const open = this.writingNote() && this.noting.line === line, text = this.notes(x)[line];
    return v_flex().w_full().gap(4)
      .child(h_flex().id(`tk-line-${line}`).mx(-6).my(-2).px(6).py(2).gap(8).items_start().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).role("button").accessibility_label("Comment on this line")
        .on_hover((on, cx) => { if (on) this.overLine = line; else if (this.overLine === line) this.overLine = null; cx.notify(); })
        .on_click((_e, cx) => { this.startNote(x, line); cx.notify(); })
        .child(div().flex_1().min_w(0).child(el)).child(div().size(13).mt(3).flex_none().when(this.overLine === line && !open, (el) => el.child(svg("mods/pr-review/message.svg").size(13).text_color(t.muted)))))
      .children([open ? this.noteBox(t, x, line) : text && written(t, text).mb(6)].filter(Boolean));
  },
  noteBox(t, x, line) {
    const done = (f) => () => { f(); this.handle.focus(); }, { [line]: was, ...rest } = shared(KEY)?.[x.id]?.on ?? {};
    return v_flex().pb(4).gap(8).child(this.textBox(t, "tk-note", this.note)).child(h_flex().gap(8).child(this.press(t, "tk-note-keep", "Save ⌘↵", true, done(() => this.keepNote())))
      .child(this.press(t, "tk-note-stop", "Cancel", false, () => this.stopNote())).when(Boolean(was), (el) => el.child(this.press(t, "tk-note-drop", "Delete", false, done(() => { this.noting = null; this.saveNotes(x, rest); })))));
  },
};
