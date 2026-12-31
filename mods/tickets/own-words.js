// What you chose and wrote on a ticket's page before you send it: which findings of a review go and in what words, or your
// answers to its agent's questions. Kept until then, through a restart; about other work, or other questions, it's gone.
// Methods of Tickets.
import { svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

const about = (x) => `${x.id} ${x.asking?.at ?? `${x.head} ${x.round}`}`; // read again, its findings are others

export const ownWords = {
  picksOf(x) { return this.picks[about(x)] ?? { off: [], words: {} }; },
  setPicks(x, f) {
    const live = new Set((this.tickets ?? []).map(about)), kept = Object.entries(this.picks).filter(([key]) => live.has(key));
    this.picks = { ...Object.fromEntries(kept), [about(x)]: { ...this.picksOf(x), ...f(this.picksOf(x)) } };
    localStorage.setItem("picks", JSON.stringify(this.picks));
  },
  setWords(x, key, text) { this.setPicks(x, ({ words }) => ({ words: { ...words, [key]: text } })); },

  pickBox(t, id, on, toggle) {
    return h_flex().id(id).size(16).mt(2).flex_none().items_center().justify_center().rounded(4).border_1().cursor_pointer().role("check_box").accessibility_label(on ? "Leave this one out" : "Include this one")
      .map((el) => (on ? el.bg(t.foreground).border_color(t.foreground) : el.border_color(t.dim))).on_click((_e, cx) => { toggle(); cx.notify(); }).when(on, (el) => el.child(svg("mods/pr-review/check.svg").size(11).text_color(t.background)));
  },

  // The box for your own words: about `key` until it's kept or dropped. was: what it starts with.
  write(x, key, was = "") { this.writing = { x, key }; this.note.set_value(this.picksOf(x).words[key] ?? was); this.note.focus(); },
  isWriting(x, key) { return this.writing?.x.id === x.id && this.writing.key === key; },
  keepWords() {
    const { x, key } = this.writing, text = this.note.value().trim();
    if (text) this.setWords(x, key, text);
    this.stopWords();
  },
  stopWords() { this.writing = null; this.handle.focus(); },
  wordsBox(t, height) {
    return v_flex().gap(8).child(this.textBox(t, "tk-own", this.note, height)).child(h_flex().gap(8).child(this.press(t, "tk-own-keep", "Save ⌘↵", true, () => this.keepWords())).child(this.press(t, "tk-own-stop", "Cancel", false, () => this.stopWords())));
  },
};
