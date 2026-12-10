// Spaces' n, o and r keys, as methods of Spaces (main.js adds them; key() calls worktreeKey). What each acts on is
// decided in worktree-keys-lib.js.
// n / o: Herdr's own worktree dialog (New / Open) for the row's repo, from its main checkout. It never hands the
// keyboard back, so it rides in a layout overlay beside dialog-return (0 px), which closes with it and says so: Esc gives
// the keyboard back to Spaces; a worktree made or opened leaves it in that space.
// r: on an open linked worktree, the rename-branch dialog (it renames the branch and the spaces that follow it, then
// runs spaces-plus.renamed); elsewhere Herdr's own Rename space box (its prompt mod, as Herdr opens it: 380 by 216, empty
// for a space nobody named), beside dialog-return too, since run("space.rename") opens it out of reach.
import { openOverlay, exec, notify, agents, spaces } from "herdr";
import { READ, headOf } from "./git-read.js";
import { checkoutOf, renameTarget, parseRefs, pushedAs, renameHeight } from "./worktree-keys-lib.js";

const base = (p) => p.replace(/\/+$/, "").split("/").pop();
// One of Herdr's dialogs, with dialog-return (0 px) under it in the same overlay, so its close is known.
const withReturn = (width, height, mod, props) => openOverlay({ kind: "dialog", width, height, layout: { type: "column", children: [
  { type: "block", content: { mod, props } }, { type: "block", size: { px: 0 }, content: { mod: "dialog-return" } }] } });

export const worktreeKeys = {
  worktreeKey(k, r, cx) {
    if (k === "n" || k === "o") {
      const c = checkoutOf(r, this.rows ?? []);
      if (c) withReturn(560, 480, "worktree", { ...c, action: k === "n" ? "new" : "open" });
      return;
    }
    const t = renameTarget(r, this.allSpaces(), agents() ?? []);
    if (t?.kind === "space") this.renameSpace(t.id);
    else if (t) this.askRename(r, t);
  },

  // The branch is read again in the worktree first: the row's can be old. Moved to another branch: that one (main or
  // master: the space only); detached or unreadable: a notice, no dialog. One at a time (a second r waits for none).
  // No cx: a key's is stale after an await. Git can be slow (ssh): once the keyboard has left the list or the cursor has
  // moved, no dialog opens to take the keys typed meanwhile.
  async askRename(r, t) {
    if (this.renaming) return;
    this.renaming = true;
    try {
      const git = (args) => exec("git", [...READ, "-C", t.path, ...args], { on: t.on });
      const [h, refs] = await Promise.all([git(["symbolic-ref", "-q", "HEAD"]).catch(() => ({ code: null })),
        git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]).catch(() => ({ code: null }))]);
      const head = headOf(h);
      if (!head.known) return notify({ title: `Couldn't read the branch in ${base(t.path)}.` });
      if (!head.branch) return notify({ title: `${base(t.path)} isn't on a branch now.` });
      if (!this.fh.is_focused() || this.cur !== r.key) return;
      const now = head.branch === t.branch ? t : renameTarget({ ...r, g: { ...r.g, branch: head.branch } }, this.allSpaces(), agents() ?? []);
      if (now.kind === "space") return this.renameSpace(now.id);
      const { branches, remotes } = refs.code === 0 ? parseRefs(refs.stdout) : { branches: [], remotes: [] };
      const pushed = pushedAs(remotes, now.branch);
      openOverlay({ mod: "rename-branch", kind: "window", key: "rename-branch", width: 440, height: renameHeight({ pushed, agent: now.agent, kept: now.kept }),
        props: { on: now.on, path: now.path, branch: now.branch, branches, pushed, agent: now.agent, spaces: now.spaces, kept: now.kept } });
    } finally {
      this.renaming = false;
    }
  },

  renameSpace(id) {
    const s = (spaces() ?? []).find((x) => x.id === id);
    withReturn(380, 216, "prompt", { title: "rename space", hint: "empty: named after its folder", value: s?.named ? s.name : "",
      command: { name: "space.rename", args: { id } } });
  },

  // The rename dialog's choice is done: read Git again everywhere (a remote repo isn't watched).
  renamed(cx) { this.refreshGit(Object.keys(this.git), cx); },
};
