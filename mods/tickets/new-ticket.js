// The New ticket window: what you want done, where, who builds it and who reviews it.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { exec, focused, knownAgents, notify, panes, shared, spaces } from "herdr";
import { DIALOG, dialogButton, holdKeyboard } from "./dialog.js";
import { READ, defaultBase } from "./git-read.js";
import { forgeOf } from "./aim.js";
import { linkIn, linksIn, onlyLink, pullIn, titleOf } from "./link.js";
import { segments } from "./marks.js";
import { HARNESS, nameOf } from "./programs.js";
import { menu } from "./menu.js";
import { SkillPick } from "./skill-pick.js";
import { Who } from "./who.js";
import { createTicket } from "./store.js";
import { startAgent } from "./worker.js";

/** The branches open in Herdr on this Mac, the one you're on first, then each repository's main one: [{ repo (its main checkout), name, branch, ticket (it's one's own) }]. */
export async function places() {
  const local = new Set((spaces() ?? []).filter((s) => !s.machine).flatMap((s) => s.tabs.map((tab) => tab.id))), here = focused()?.pane;
  const open = (panes() ?? []).filter((p) => local.has(p.tab) && p.cwd && p.branch).sort((a, b) => Number(b.pane === here) - Number(a.pane === here));
  const found = await Promise.all([...new Set(open.map((p) => p.cwd))].map(async (cwd) => {
    const r = await exec("git", [...READ, "-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir", "--abbrev-ref", "HEAD", "--show-toplevel"]).catch(() => null);
    const [common, branch, top] = r?.code === 0 ? r.stdout.trim().split("\n") : [];
    return common?.endsWith("/.git") && branch !== "HEAD" ? { repo: common.slice(0, -5), name: common.split("/").at(-2), branch, ticket: Boolean(shared("tickets.on")?.[top]) } : null; // not a bare repo's, nor with no branch out
  }));
  const repos = [...new Map(found.filter(Boolean).map((p) => [p.repo, p])).values()], main = await Promise.all(repos.map(async ({ repo, name }) => {
    const git = (args) => exec("git", [...READ, "-C", repo, ...args]).catch(() => ({ code: 1 })), branch = (await defaultBase(git))?.name;
    return branch && (await git(["rev-parse", "-q", "--verify", `refs/heads/${branch}`])).code === 0 ? { repo, name, branch, ticket: false } : null;
  }));
  const all = [...found, ...main];
  return all.filter((p, i) => p && all.findIndex((q) => q?.repo === p.repo && q.branch === p.branch) === i);
}

// Why the new ticket's branch can't have this name, or null. A branch and a folder of branches can't share one, and a Mac's
// disk doesn't tell capitals apart.
async function badBranch(repo, name) {
  const git = (...args) => exec("git", [...READ, "-C", repo, ...args]);
  if (name.toLowerCase() === "ticket") return `Tickets that you don't name are under ticket/, so there can't be a branch called ${name}.`;
  if (name.startsWith("-") || name === "HEAD" || (await git("check-ref-format", `refs/heads/${name}`)).code !== 0) return `Git can't have a branch called ${name}.`;
  const all = await git("for-each-ref", "--format=%(refname)", "refs/heads/"), low = name.toLowerCase();
  if (all.code !== 0) return "Couldn't read the repository's branches.";
  const there = all.stdout.split("\n").filter(Boolean).map((r) => r.slice("refs/heads/".length)).find((b) => { const other = b.toLowerCase(); return other === low || other.startsWith(`${low}/`) || low.startsWith(`${other}/`); });
  return !there ? null : `There's a branch called ${there} already${there.toLowerCase() === low ? "" : `, so there can't be one called ${name}`}.`;
}

const nobody = { h: null, model: null, effort: null };
let draft = { kind: "build", text: "", done: "", not: "", branch: "", skills: [], build: nobody, review: nobody }; // what you typed is still there if the window closes by mistake

const REVIEW_HINT = "A link to a pull request, or what to look at and what for. Add what it was meant to do, such as the text of its Jira or Linear ticket.";
const picked = ({ model, effort }) => ({ model, effort });

export class NewTicket {
  constructor(cx) {
    this.places = null; // looking
    this.place = null;
    this.installed = null; // the harnesses on this Mac, once asked
    this.choosing = false;
    this.error = null;
    this.saving = false;
    this.text = TextareaState.new({ placeholder: "Describe it, or paste a link to it: Jira, Linear, GitHub, GitLab", value: draft.text, rows: 5 });
    this.done = InputState.new({ placeholder: "Optional. One line is enough", value: draft.done });
    this.text.on("change", (_e, cx) => { draft = { ...draft, text: this.text.value() }; this.error = null; this.whereItIs(); cx.notify(); });
    this.done.on("change", () => { draft = { ...draft, done: this.done.value() }; });
    this.not = InputState.new({ placeholder: "Optional. What it must not touch", value: draft.not });
    this.not.on("change", () => { draft = { ...draft, not: this.not.value() }; });
    this.branch = InputState.new({ placeholder: "Optional. Else it's named after the ticket", value: draft.branch });
    this.branch.on("change", (_e, cx) => { draft = { ...draft, branch: this.branch.value() }; this.error = null; cx.notify(); });
    for (const box of [this.text, this.done, this.not, this.branch]) box.on("submit", (e, cx) => { if (e.secondary) this.create(cx); });
    this.build = new Who({ id: "nt-h", get: () => draft.build, set: (build) => { draft = { ...draft, build, review: draft.review.h === build.h ? this.other(build.h) : draft.review }; } });
    this.review = new Who({ id: "nt-rev", get: () => draft.review, set: (review) => { draft = { ...draft, review }; } });
    this.skills = new SkillPick({ get: () => draft.skills, set: (skills) => { draft = { ...draft, skills }; }, text: () => this.text.value() });
    this.dialog = holdKeyboard(cx, () => this.text.focus());
    cx.spawn(async (cx) => {
      this.places = await places();
      const [here] = this.places;
      this.place = (here?.ticket && this.places.findLast((p) => p.repo === here.repo && !p.ticket)) || here || null; // from another ticket's branch only if you say so
      const far = (p) => (p === this.place ? 0 : p.ticket ? 3 : p.repo === this.place.repo ? 1 : 2);
      this.places = this.places.toSorted((a, b) => far(a) - far(b)); // the chosen one at the top, other tickets' last
      this.skills.look(this.place?.repo ?? null, cx);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      const known = await knownAgents().catch(() => []);
      this.installed = Object.keys(HARNESS).filter((h) => known.some((a) => a.key === h && a.installed));
      const here = (who) => this.installed.includes(who.h), build = here(draft.build) ? draft.build : { ...nobody, h: this.installed[0] ?? null };
      draft = { ...draft, build, review: here(draft.review) ? draft.review : this.other(build.h) };
      cx.notify();
    });
  }

  other(h) { return { ...nobody, h: this.installed.find((x) => x !== h) ?? h }; } // the reviewer starts on a different kind of agent
  ready() { return Boolean(this.text.value().trim() && this.place && draft.build.h && !this.saving); }

  create(cx) {
    if (!this.ready()) return;
    this.saving = true;
    cx.notify();
    if (draft.kind === "review") return this.createReview(cx);
    const text = this.text.value().trim(), done = this.done.value().trim(), not = this.not.value().trim(), branch = this.branch.value().trim(), { repo, branch: from } = this.place;
    cx.spawn(async (cx) => {
      try {
        const bad = branch && await badBranch(repo, branch);
        if (bad) { this.saving = false; this.error = bad; return cx.notify(); }
        const t = await createTicket({ title: titleOf(text), skills: this.skills.chosen(), repo, from, branch, asked: [text, done && `Done when: ${done}`, not && `Leave alone: ${not}`].filter(Boolean).join("\n\n"), h: draft.build.h, rev: draft.review.h, how: { build: picked(draft.build), review: picked(draft.review) }, named: !onlyLink(text) });
        this.cleared();
        await startAgent(t).catch((e) => notify({ title: `${t.id} is saved, but its agent couldn't start`, body: e.message })); // its Start button is on the board
        this.dialog.dismiss();
      } catch (e) { this.saving = false; this.error = `Couldn't save the ticket: ${e.message}`; cx.notify(); }
    });
  }

  // The next one starts empty, with the same agents and their defaults.
  cleared() { draft = { ...draft, text: "", done: "", not: "", branch: "", skills: [], build: { ...nobody, h: draft.build.h }, review: { ...nobody, h: draft.review.h } }; }

  // A pull request's own repository, when it's open here: any other would be refused.
  whereItIs() {
    const pull = draft.kind === "review" && this.pull(), name = pull && pullIn(pull).at.split("/").at(-1);
    if (name && this.place?.name !== name) this.place = this.places?.find((p) => p.name === name) ?? this.place;
  }
  pull() { return linksIn(this.text.value()).find(pullIn) ?? null; }
  // One that reviews has no branch and no terminal: the worker has it read.
  createReview(cx) {
    const text = this.text.value().trim(), pull = this.pull(), { repo, branch: from } = this.place;
    cx.spawn(async (cx) => {
      try {
        if (pull) await forgeOf({ repo, pull }); // it's this repository's, and it can be asked about
        await createTicket({ kind: "review", pull, title: titleOf(text), repo, from, asked: text, h: draft.build.h, rev: draft.review.h, how: { build: picked(draft.build), review: picked(draft.review) }, named: !(pull && titleOf(text) === linkIn(pull).name) });
        this.cleared();
        this.dialog.dismiss();
      } catch (e) { this.saving = false; this.error = e.message; cx.notify(); }
    });
  }

  closed() { this.dialog.closed(); }

  // Closes an open menu; true when there was one.
  shut() {
    const was = this.choosing || this.skills.open || this.build.open || this.review.open;
    this.choosing = false; this.skills.open = false; this.build.open = null; this.review.open = null;
    return Boolean(was);
  }

  render(t) {
    const here = this.place, review = draft.kind === "review", pull = review ? this.pull() : null, link = linkIn(this.text.value(), pull), boxed = (el) => el.rounded(8).border_1().border_color(t.input).bg(t.surface);
    const row = (label, says, control) => h_flex().min_h(48).flex_none().py(6).gap(12).items_center().border_t(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).child(div().font_medium().child(label)).when(Boolean(says), (el) => el.child(div().text_size(12).text_color(t.muted).child(says)))).children([control].filter(Boolean));
    const agents = (who) => !this.installed ? div().text_size(12).text_color(t.muted).child("Looking for agents…") : this.installed.length ? who.render(t, this.installed) : null;
    return v_flex().id("new-ticket").size_full().min_h(0).p(DIALOG.pad).gap(10).rounded(DIALOG.radius).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.keystroke === "escape") { if (!this.shut()) this.dialog.dismiss(); cx.stop_propagation(); } else if (e.keystroke === "cmd-enter") { this.create(cx); cx.stop_propagation(); } })
      .child(h_flex().h(DIALOG.title).flex_none().items_center().child(div().flex_1().text_size(15).font_semibold().child("New ticket")).child(this.dialog.escChip(t)))
      .child(h_flex().flex_none().child(segments(t, "nt-kind", [["build", "Build something"], ["review", "Review something"]], draft.kind, (kind) => { draft = { ...draft, kind }; this.error = null; this.shut(); this.whereItIs(); })))
      .child(v_flex().id("nt-body").flex_1().min_h(0).gap(8).overflow_y_scrollbar()
        .child(boxed(div()).flex_none().px(10).py(8).on_mouse_down("left", () => this.text.focus()).child(Textarea.new(this.text).id("nt-text").h(100).w_full().text_size(13)))
        .when(Boolean(link), (el) => el.child(div().flex_none().px(2).text_size(12).text_color(t.muted).child(review ? `${link.name} can't be opened by an agent that only reads. Paste what it says here.` : `${link.name}: ${nameOf(draft.build.h, "the agent")} opens it with its own connection. If it has none, it says so and waits for you.`)))
        .when(review && !this.text.value(), (el) => el.child(div().flex_none().px(2).text_size(12).text_color(t.muted).child(REVIEW_HINT)))
        .children((review ? [] : [["Done when", this.done, "nt-done"], ["Leave alone", this.not, "nt-not"], ["New branch", this.branch, "nt-branch"]]).map(([label, box, id]) => boxed(h_flex()).h(34).flex_none().px(10).gap(10).items_center().child(div().w(72).flex_none().text_color(t.muted).child(label)).child(Input.new(box).id(id).flex_1().text_size(13))))
        .child(row(review ? "Where" : "Starts from", here ? (!review ? "The new branch is made from this one" : pull ? "The repository the pull request is in" : "What this branch changed. On the main one, the code as it is") : this.places ? "Open a repository in Herdr first" : "Looking at what's open…",
          here ? menu(t, { id: "nt-place", tip: "Start from another branch", label: `${here.name}, ${here.branch}`, boxed: true, anchor: "top_right", open: this.choosing, onOpen: (on) => { this.choosing = on; },
            choices: this.places.map((p) => [p.branch, p.name]), chosen: this.places.indexOf(here), pick: (i, cx) => { this.place = this.places[i]; this.skills.look(this.place.repo, cx); } }) : div()))
        .when(!review, (el) => el.child(row("Skills", "It reads these first. Or write /name above", this.skills.render(t))))
        .child(row(review ? "Read by" : "Built by", this.installed && !this.installed.length ? "No agent it can use is installed" : review ? "It reads the change and the code around it, and can't edit anything" : "It starts now, in a terminal you can watch, and shows you a plan first", agents(this.build)))
        .child(row(review ? "Second look by" : "Reviewed by", draft.build.h && draft.build.h === draft.review.h ? "It only reads. The same kind of agent may miss the same things" : review ? "It tries to prove each finding wrong before you see it" : "Never the agent that builds it. It only reads", agents(this.review)))
        .child(row(review ? "You're asked once" : "You're asked twice", review ? "To choose what to send. Nothing is posted before that" : "To start its plan, and to approve the finished ticket. In between, only if it has a question, or for a new command or something risky", null)))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().h(DIALOG.button).flex_none().gap(8).items_center().justify_end()
        .child(dialogButton(t, "nt-cancel", "Cancel", false, false, () => this.dialog.dismiss()))
        .child(dialogButton(t, "nt-create", "Create ticket ⌘", true, false, (_e, cx) => this.create(cx)).when(!this.ready(), (el) => el.opacity(0.5).cursor_default())));
  }
}
