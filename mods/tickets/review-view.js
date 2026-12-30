// The page of a ticket that reviews: what was found, with its code, and what you do about it. Methods of Tickets.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared } from "herdr";
import { pullIn } from "./aim.js";
import { MONO, said } from "./marks.js";
import { sendReview } from "./send.js";
import { many } from "./board.js";
import { codeParts, inks } from "./code-colors.js";
import { code, fact, section } from "./details.js";
import { git } from "./git.js";
import { agentFor, isOver } from "./lib.js";
import { linkIn } from "./link.js";
import { showPanel } from "./panel.js";
import { nameOf, pickedWords } from "./programs.js";
import { standingFinds } from "./reviewing.js";
import { addEvent, createTicket } from "./store.js";
import { reviewGate } from "./words.js";
import { startAgent } from "./worker.js";

const AROUND = 2; // lines of code above and below the one a finding is about
const LINES = 400; // characters of a line that are drawn
const PLACE = /^(.+?):(\d+)(?:-\d+)?$/;
const APART = /(?<=[^\w\s])(?=[^\w\s])/; // the font joins symbols ("===") into one shape that covers what's beside it
const OK = { true: ["check", "done", "Yes"], false: ["x", "blocked", "No"], null: [null, "muted", "Can't tell"] };

const SENDING = 60_000; // ms it's given to answer, as in github.js
export const reviewView = {
  // The code each finding of the open one is about, as it is at that commit: { "file:line": [[number, text]] }.
  async readCode() {
    const x = this.opened()?.t;
    if (!x?.finds?.length || this.codes?.of === `${x.id} ${x.head}`) return false;
    const got = await Promise.all(x.finds.map(async ({ at }) => {
      const [, path, line] = PLACE.exec(at ?? "") ?? [], all = path && await git(x.repo, ["show", `${x.head}:${path}`]).catch(() => null), first = Math.max(1, line - AROUND);
      return [at, all ? all.split("\n").slice(first - 1, Number(line) + AROUND).map((text, i) => [first + i, text.replaceAll("\t", "  ").slice(0, LINES)]) : []];
    }));
    this.codes = { of: `${x.id} ${x.head}`, at: Object.fromEntries(got) };
    return true;
  },

  chosen(x) { const { off, words } = this.picksOf(x); return standingFinds(x).filter((f) => !off.includes(f.n)).map((f) => ({ what: words[f.n] ?? f.what, at: f.at, tag: f.tag })); },
  snippet(t, at) {
    const lines = this.codes?.at[at] ?? [], path = PLACE.exec(at ?? "")?.[1] ?? "", here = Number(PLACE.exec(at ?? "")?.[2]), ink = inks(t);
    const parts = (text) => { let i = 0; const out = []; for (const p of codeParts(text, path)) { if (p.start > i) out.push([text.slice(i, p.start), null]); out.push([text.slice(p.start, p.end), ink[p.kind]]); i = p.end; } return [...out, [text.slice(i), null]].flatMap(([s, color]) => s.split(APART).map((x) => [x, color])).filter(([s]) => s); };
    return lines.length > 0 && v_flex().w_full().py(4).rounded(6).bg(t.background).border_1().border_color(t.border).font_family(MONO).text_size(12).line_height("18px").overflow_hidden()
      .children(lines.map(([n, text]) => h_flex().px(8).gap(12).when(n === here, (el) => el.bg(t.selected)).child(div().w(32).flex_none().text_color(t.dim).text_right().child(String(n)))
        .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().children(parts(text).map(([s, color]) => div().flex_none().when(Boolean(color), (el) => el.text_color(color)).child(s))))));
  },

  finding(t, x, f) {
    const mine = x.stage === "approve" && !isOver(x) && f.how !== "no", { off, words } = this.picksOf(x), on = !off.includes(f.n), edit = mine && this.isWriting(x, f.n);
    const tone = { Major: t.blocked, Minor: t.accent }[f.tag] ?? t.muted, small = () => div().text_size(12).text_color(t.muted), by = nameOf(x.rev);
    const box = mine && this.pickBox(t, `tk-pick-${f.n}`, on, () => this.setPicks(x, () => ({ off: on ? [...off, f.n] : off.filter((n) => n !== f.n) })));
    const says = v_flex().flex_1().min_w(0).gap(6).when(mine && !on, (el) => el.opacity(0.55))
      .child(edit ? this.wordsBox(t)
        : h_flex().gap(8).items_start().child(div().flex_1().min_w(0).child(said(words[f.n] ?? f.what))).when(mine, (el) => el.child(this.button(t, `tk-words-${f.n}`, "Reword", "mods/pr-review/message.svg", "Say it in your own words", () => this.write(x, f.n, f.what)))))
      .child(h_flex().gap(8).items_center().flex_wrap().child(div().text_size(12).font_medium().text_color(tone).child(f.tag)).when(Boolean(f.at), (el) => el.child(code(t, f.at)))).children([this.snippet(t, f.at)].filter(Boolean))
      .child(small().child(f.how === "agreed" ? `${by} agrees. ${f.because ?? ""}` : f.how === "no" ? `${by} doesn't agree. ${f.because ?? ""}` : x.stage === "verify" ? `${by} is trying to prove it wrong.` : `${by} gave no answer about it.`));
    return h_flex().gap(10).items_start().children([box, says].filter(Boolean));
  },

  reviewBody(t, x) {
    const stand = standingFinds(x), out = x.finds.filter((f) => f.how === "no"), link = linkIn(x.asked, x.pull), small = (words) => div().text_size(12).text_color(t.muted).child(words), done = x.finds.length > 0 || x.about || x.read;
    const who = (name, part) => { const a = agentFor(x, part), more = pickedWords(a); return fact(t, name, `${nameOf(a.h)}${more ? `, ${more}` : ""}`); }, n = pullIn(x.pull)?.n;
    return [this.gate(t, reviewGate(x)),
      n && h_flex().gap(8).child(this.press(t, "tk-pull", `Pull request ${n} in Git`, false, () => this.leave(() => { setShared("pr-review.open", { repo: x.repo, machine: null, number: n, at: Date.now() }); showPanel("prs"); }))).child(this.press(t, "tk-web", "On the web", false, (cx) => cx.open_url(x.pull))),
      x.about && section(t, x.ranges.length ? "What this change does" : "What this code does", said(x.about)),
      done && section(t, "What it found", ...(stand.length ? stand.map((f) => this.finding(t, x, f)) : [div().child("Nothing to fix.")])),
      out.length > 0 && section(t, `Left out, because ${nameOf(x.rev)} doesn't agree`, ...out.map((f) => this.finding(t, x, f))),
      (x.says.length > 0 || x.ci) && section(t, "Does it do what it was meant to?", ...x.says.map((s) => { const [icon, tone, word] = OK[s.ok ?? null]; return h_flex().gap(8).items_start().child(icon ? svg(`mods/pr-review/${icon}.svg`).size(13).mt(3).flex_none().text_color(t[tone]) : div().size(9).mx(2).mt(5).flex_none().rounded_full().border_1().border_color(t.dim))
        .child(v_flex().flex_1().min_w(0).child(said(s.what)).when(Boolean(s.how), (el) => el.child(small(s.how)))).child(div().flex_none().text_size(12).text_color(t[tone]).child(word)); }), x.ci && small(`CI ${{ passed: "passed", failed: "failed", running: "is still running" }[x.ci]} on this commit.`)),
      x.read && section(t, "What it read", div().child(x.read)),
      section(t, "What you asked", fact(t, "Asked", x.asked), link && fact(t, "Ticket", small(`${link.name} can't be opened by an agent that only reads. It goes by what's written here.`)), x.by && fact(t, "By", x.by), x.body && fact(t, "Its author says", x.body.split("\n")), who("Read by", "build"), who("Second look", "review")),
      this.happened(t, x, null)];
  },

  reviewFoot(t, x, says) {
    if (isOver(x) || !["approve", "fixes"].includes(x.stage) || this.writing) return says ? div().flex_none().p(12).child(says) : null;
    const send = x.stage === "approve" && x.from !== "review" && !x.posting ? this.chosen(x) : [], n = send.length, act = (event) => (cx) => this.decide(x.id, event, cx);
    const verdicts = this.verdicts(t, x, send), note = !x.posting && verdicts.length > 0 && div().text_size(12).text_color(t.muted).child(`What you press is posted to pull request ${pullIn(x.pull).n} as you.`);
    return v_flex().flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.border).children([says, note].filter(Boolean)).child(h_flex().gap(8).flex_wrap().items_center().children([
      ...verdicts,
      !x.pull && n > 0 && this.press(t, "tk-fix", `Make a ticket to fix ${n > 1 ? `these ${n}` : "it"}`, true, (cx) => this.doing(() => this.makeFix(x, send), cx)),
      this.press(t, "tk-again", "Read it again", Boolean(x.from), act({ type: "again" })), this.press(t, "tk-shut", "Close it", false, act({ type: "closed" }))].filter(Boolean)));
  },
  // On a pull request, as you. Asking for changes stands out with something major chosen, or when it doesn't do what it was
  // meant to; otherwise approving does.
  verdicts(t, x, send) {
    if (!x.pull || x.stage !== "approve" || x.from === "review") return [];
    if (x.posting) return this.deciding || (!this.trouble && Date.now() - x.posting.at < SENDING) ? [] : this.wasItSent(t, x);
    const n = send.length, major = n > 0 && (send.some((f) => f.tag === "Major") || x.says.some((s) => s.ok === false)), post = (how) => (cx) => this.doing(() => sendReview(x, how, send), cx);
    const ask = n > 0 && this.press(t, "tk-ask", `Ask for ${many(n, "change")}`, major, post("changes")), yes = this.press(t, "tk-approve", n ? `Approve with ${many(n, "comment")}` : "Approve", !major, post("approved"));
    return [...(major ? [ask, yes] : [yes, ask]), n > 0 && this.press(t, "tk-comment", "Only comment", false, post("comment"))].filter(Boolean);
  },

  // No answer came when it was sent, so only you can see whether it's there.
  wasItSent(t, x) {
    const say = (event) => (cx) => this.decide(x.id, event, cx);
    return [this.press(t, "tk-there", "It's there", false, say({ type: "sent", how: x.posting.how, head: x.head, finds: x.posting.finds ?? [] })), this.press(t, "tk-not-there", "It isn't there", false, say({ type: "unsent", why: "You looked, and it isn't there." }))];
  },

  // What you chose becomes a ticket that builds, from the same branch, and its agent starts on a plan.
  async makeFix(x, send) {
    const t = await createTicket({ title: send.length === 1 ? send[0].what.split(/(?<=[.?!])\s/)[0].slice(0, 80) : `Fix ${many(send.length, "thing")} found in ${x.title}`.slice(0, 100), repo: x.repo, from: x.start, asked: `Fix what a review (${x.id}) found:\n\n${send.map((f) => `- ${f.at ? `${f.at}: ` : ""}${f.what}`).join("\n")}`,
      h: x.h, rev: x.rev, how: x.how });
    await addEvent(x.id, { type: "became", id: t.id });
    this.on = t.id;
    await startAgent(t);
  },
};
