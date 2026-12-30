// An agent's questions on its ticket's page, and what was asked and answered before. Methods of Tickets.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { many } from "./board.js";
import { section } from "./details.js";
import { said } from "./marks.js";
import { nameOf } from "./programs.js";

export const askView = {
  // Your answers so far. One you gave to the same question before is still your answer.
  answersTo(x) {
    const { words } = this.picksOf(x);
    return x.asking.questions.map((q, i) => words[i] ?? x.talk.findLast((was) => was.ask === q.ask)?.answer);
  },
  // One question: its answers to press, or your own words.
  question(t, x, q, i) {
    const answer = this.answersTo(x)[i], own = Boolean(answer) && !q.options.includes(answer), writing = this.isWriting(x, i);
    const choice = (id, on, label, pick) => h_flex().id(id).px(10).py(7).gap(10).items_start().rounded(8).border_1().cursor_pointer().role("button").border_color(on ? t.foreground : t.border).when(on, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { pick(); cx.notify(); }).child(div().size(9).mt(5).flex_none().rounded_full().map((el) => (on ? el.bg(t.foreground) : el.border_1().border_color(t.dim)))).child(div().flex_1().min_w(0).child(said(label)));
    return v_flex().gap(6).child(div().font_medium().child(said(`${i + 1}. ${q.ask}`))).children(q.options.map((o, k) => choice(`tk-a-${i}-${k}`, answer === o, o, () => { this.writing = null; this.setWords(x, i, o); })))
      .child(writing ? this.wordsBox(t) : choice(`tk-a-${i}-own`, own, own ? answer : q.options.length ? "Something else…" : "Write your answer…", () => this.write(x, i, own ? answer : "")));
  },
  questions(t, x) {
    return x.asking && section(t, many(x.asking.questions.length, "question"), v_flex().gap(16).children(x.asking.questions.map((q, i) => this.question(t, x, q, i))));
  },
  answersFoot(t, x, says) {
    if (this.writing) return says ? div().flex_none().p(12).child(says) : null;
    const words = this.answersTo(x), all = x.asking.questions, open = all.map((q, i) => ({ q, i })).filter(({ i }) => !words[i]), left = open.length, its = open.filter(({ q }) => q.options.length);
    const take = () => this.setPicks(x, (was) => ({ words: { ...was.words, ...Object.fromEntries(its.map(({ q, i }) => [i, q.options[0]])) } })); // they're only chosen: you still send them
    return v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).when(Boolean(says), (el) => el.child(says)).child(left ? h_flex().gap(12).items_center().when(its.length > 0, (el) => el.child(this.press(t, "tk-its", `Choose ${nameOf(x.h, "its agent")}'s picks`, false, take))).child(div().text_size(12).text_color(t.muted).child(`${many(left, "question")} to answer. The first answer is the one it would pick.`))
      : h_flex().child(this.press(t, "tk-answer", all.length > 1 ? "Send the answers" : "Send the answer", true, (cx) => this.decide(x.id, { type: "answered", of: x.asking.at, answers: words }, cx))));
  },
  // What was settled between you, for as long as the ticket is there.
  talked(t, x) {
    return x.talk.length > 0 && section(t, `What ${nameOf(x.h, "it")} asked you`, ...x.talk.map((q) => v_flex().gap(2).child(div().text_color(t.muted).child(said(`${q.ask}${q.n ? ` (sub-ticket ${q.n})` : ""}`))).child(said(q.answer))));
  },
};
