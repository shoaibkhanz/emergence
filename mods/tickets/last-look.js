// What you go by when a finished ticket comes to you: what the whole of it printed, then what its reviews noted and didn't
// call problems, to send back the ones you choose. Methods of Tickets.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { many } from "./board.js";
import { section } from "./details.js";
import { isOver } from "./lib.js";
import { said } from "./marks.js";

const notesOf = (x) => x.parts.flatMap((p) => (p.notes ?? []).map((text, i) => ({ key: `${p.n}.${i}`, n: p.n, text })));

export const lastLook = {
  // It's yours to approve, or to send back after you did.
  atLastLook(x) { return !isOver(x) && (x.stage === "approve" || x.stage === "merge"); },
  sendsNotes(x) { const { chosen = [] } = this.picksOf(x); return this.atLastLook(x) ? notesOf(x).filter((n) => chosen.includes(n.key)) : []; },
  lookedAt(t, x) {
    const all = notesOf(x), { chosen = [] } = this.picksOf(x);
    return all.length > 0 && section(t, "Worth a look", div().text_size(12).text_color(t.muted).child("Noted by the reviews, none of them a problem. Choose any to send back."),
      ...all.map(({ key, n, text }) => h_flex().gap(10).items_start().child(this.pickBox(t, `tk-note-${key}`, chosen.includes(key), () => this.setPicks(x, () => ({ chosen: chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key] }))))
        .child(v_flex().flex_1().min_w(0).child(said(text)).child(div().text_size(12).text_color(t.muted).child(`Sub-ticket ${n}`)))));
  },
  backWords(x) { return `Send back ${many(this.sendsNotes(x).length, "note")}…`; },
  // Your words, with the notes you chose and haven't put there yet.
  withNotes(x, words) { return [words.trim(), ...this.sendsNotes(x).filter((n) => !words.includes(n.text)).map((n) => `- ${n.text}`)].filter(Boolean).join("\n"); },
};
