// Rename a worktree's branch (Spaces' r on an open linked worktree). It opens with the branch's name selected; ↵ or
// Rename checks HEAD is still that branch, runs `git branch -m`, renames the spaces that follow the branch's name, says
// so, and runs spaces-plus.renamed (Spaces reads Git again). The folder keeps its name: terminals and agents are in it.
// Props (spaces-plus worktree-keys.js): { on, path, branch, branches, pushed, agent, spaces, kept }.
// Every close gives the keyboard back to where it was (shared emergence.over).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { run, props, theme, exec, notify } from "herdr";
import { READ, SAFE, headOf } from "./git-read.js";
import { nameProblem } from "./lib.js";

const ICON = (name) => `mods/rename-branch/${name}.svg`;
const base = (path) => path.split("/").filter(Boolean).at(-1) ?? path;
import { holdKeyboard, DIALOG, dialogButton } from "./dialog.js";

const P0 = { on: null, path: "", branch: "", branches: [], pushed: null, agent: false, spaces: [], kept: false }; // herdr-app check: no props

export default class RenameBranch extends View {
  init(_props, cx) {
    const p = this.p();
    this.error = null;
    this.renaming = null; // the rename under way: a second ↵ waits for it
    this.input = InputState.new({ placeholder: "Branch name" });
    this.input.set_value(p.branch);
    this.input.set_selected_range({ start: 0, end: p.branch.length }); // once: the dialog's later focus() keeps what's typed
    this.input.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.rename(cx));
    this.dialog = holdKeyboard(cx, () => this.input.focus()); // the keyboard goes back where it was when this closes
  }

  p() { return { ...P0, ...props() }; }

  // ↵ or Rename: nothing while one is under way, after an error until the name changes, or if the name can't be used.
  // The work runs in cx.spawn: a handler's cx is stale after an await, so the redraw that shows an error comes from it.
  rename(cx) {
    const p = this.p(), name = this.input.value().trim();
    if (this.renaming || this.error || nameProblem(name, { old: p.branch, branches: p.branches }) !== null) return this.renaming;
    let done;
    this.renaming = new Promise((resolve) => { done = resolve; });
    cx.spawn(async (later) => {
      try {
        this.error = await this.run(p, name);
      } finally {
        this.renaming = null;
        done();
      }
      if (this.error) later.notify(); // on success the dialog has closed
    });
    cx.notify(); // Rename dims while it runs
    return this.renaming;
  }

  // The rename itself -> null when done (the dialog has closed), else what to show.
  async run(p, name) {
    const git = (args) => exec("git", args, { on: p.on });
    try {
      const head = headOf(await git([...READ, "-C", p.path, "symbolic-ref", "-q", "HEAD"]));
      if (!head.known) return "Couldn't read the branch.";
      if (!head.branch) return "It isn't on a branch now.";
      if (head.branch !== p.branch) return `The branch is now ${head.branch}.\nClose and try again.`; // two lines: see render
      // --end-of-options: both are names, never options (a hand-made old one can start with -; Git 2.24+).
      const r = await git([...SAFE, "-C", p.path, "branch", "-m", "--end-of-options", p.branch, name]);
      if (r.code !== 0) return r.stderr?.trim().split("\n")[0] || "Git couldn't rename the branch."; // its first line: two fit
    } catch {
      return p.on ? `Couldn't reach ${p.on}.` : "Couldn't run git.";
    }
    // Git has renamed it: a space that can't be renamed (Herdr's run throws: it closed, its machine's layout is away)
    // mustn't stop the notice, Spaces' new read or the close, so the dialog never shows a branch that's already gone.
    const kept = p.spaces.filter((id) => { try { run("space.rename", { id, name }); return false; } catch { return true; } });
    notify({ title: `Renamed ${p.branch} → ${name}${kept.length ? "; a space kept its old name" : ""}` });
    try { run("spaces-plus.renamed"); } catch {} // else Spaces reads Git again when the window comes back or a command ends
    this.dialog.dismiss();
    return null;
  }

  // Herdr's hook: runs on every close (Esc, Cancel, a rename that's done).
  async close() { this.dialog.closed(); }

  // A window gets its own Esc (Herdr doesn't close it): the key comes up from the text field to here (checked live).
  key(e, cx) {
    if (e.key !== "escape") return;
    this.dialog.dismiss();
    cx.stop_propagation();
  }

  // The notes under the name, one line each (renameHeight counts them): the folder always, then what keeps the old name,
  // [words, amber, icon]. Amber marks what you'd lose track of (the remote, its PR, an agent). Whether there is a PR
  // isn't known without asking the remote, so its line says "any".
  lines(p) {
    return [["The folder keeps its name.", false, "mods/workspace-chrome/folder.svg"],
      p.pushed && [`The remote keeps the old name: ${p.pushed}`, true, ICON("cloud")], // a long remote is cut short, not what it means
      p.pushed && ["Any pull request for it stops showing here.", true, ICON("git-pull-request")],
      p.agent && ["An agent here still knows the old name.", true, ICON("bot")],
      p.kept && ["Your space name stays.", false, "mods/workspace-chrome/square-pen.svg"]].filter(Boolean);
  }

  render() {
    const t = theme(), p = this.p();
    const problem = nameProblem(this.input.value(), { old: p.branch, branches: p.branches }), ready = problem === null && !this.renaming && !this.error; // after an error, until the name changes
    const click = (go) => (e, cx) => { if (!(e?.click_count > 1)) go(cx); }; // a double-click's rest, from before this opened: ignored
    const said = this.error ?? problem; // "" says nothing
    return v_flex().id("rename-branch").on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(DIALOG.pad).gap(10).rounded(DIALOG.radius).bg(t.popover).text_size(13)
      .child(h_flex().h(DIALOG.title).flex_none().items_center().gap(12)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(`Rename branch in ${base(p.path)}`))
        .child(this.dialog.escChip(t)))
      .child(v_flex().flex_1().min_h(0).gap(10)
        .child(v_flex().flex_none()
          .child(Input.new(this.input).h(34).flex_none().px(10).rounded(8).border_1().border_color(said ? t.blocked : t.input).bg(t.surface).text_size(13).text_color(t.foreground))
          // What's wrong with the name, under it: one line that's always there, so nothing moves as you type. Two
          // sentences (a \n) share it, the first cut short, so what to do always shows.
          .child(h_flex().h(16).gap(4).items_center().text_size(12).line_height("16px").text_color(t.blocked)
            .children((said || "").split("\n").map((l, i) => (i ? div().flex_none() : div().id("rb-said").min_w(0).truncate().tooltip(l)).child(l)))))
        .children(this.lines(p).map(([w, heed, icon]) => h_flex().h(21).flex_none().gap(8).items_center().text_color(t.muted)
          .child(svg(icon).size(14).flex_none().text_color(heed ? t.working : t.dim)).child(div().flex_1().min_w(0).truncate().child(w)))))
      .child(h_flex().h(DIALOG.button).flex_none().gap(8).items_center().justify_end()
        .child(dialogButton(t, "b0", "Cancel", false, false, click(() => this.dialog.dismiss())))
        .child(dialogButton(t, "b1", "Rename", ready, false, click((cx) => this.rename(cx)))
          .when(!ready, (el) => el.text_color(t.dim).cursor_default()))); // nothing to press yet: it says so
  }
}
