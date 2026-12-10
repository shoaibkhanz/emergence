// Spaces' n, o and r keys, as methods of Spaces (main.js adds them; key() calls worktreeKey). What each acts on is
// decided in worktree-keys-lib.js.
// n / o: Herdr's own worktree dialog (New / Open) for the row's repo, from its main checkout. It never hands the
// keyboard back, so it rides in a layout overlay beside dialog-return (0 px), which closes with it and says so: Esc gives
// the keyboard back to Spaces; a worktree made or opened leaves it in that space.
// r: on an open linked worktree, the rename-branch dialog (it renames the branch and the spaces that follow it, then
// runs spaces-plus.renamed); elsewhere Herdr's own space rename, which asks for the name.
import { run, openOverlay, exec, notify, agents } from "herdr";
import { READ, headOf } from "./git-read.js";
import { checkoutOf, renameTarget, parseRefs, pushedAs, renameHeight } from "./worktree-keys-lib.js";

const base = (p) => p.replace(/\/+$/, "").split("/").pop();

export const worktreeKeys = {
  worktreeKey(k, r, cx) {
    if (k === "n" || k === "o") {
      const c = checkoutOf(r, this.rows ?? []);
      if (c) openOverlay({ kind: "dialog", width: 560, height: 480, layout: { type: "column", children: [
        { type: "block", content: { mod: "worktree", props: { ...c, action: k === "n" ? "new" : "open" } } },
        { type: "block", size: { px: 0 }, content: { mod: "dialog-return" } }] } });
      return;
    }
    const t = renameTarget(r, this.allSpaces(), agents() ?? []);
    if (t?.kind === "space") run("space.rename", { id: t.id });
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
      if (now.kind === "space") return run("space.rename", { id: now.id });
      const { branches, remotes } = refs.code === 0 ? parseRefs(refs.stdout) : { branches: [], remotes: [] };
      const pushed = pushedAs(remotes, now.branch);
      openOverlay({ mod: "rename-branch", kind: "window", key: "rename-branch", width: 440, height: renameHeight({ pushed, agent: now.agent, kept: now.kept }),
        props: { on: now.on, path: now.path, branch: now.branch, branches, pushed, agent: now.agent, spaces: now.spaces, kept: now.kept } });
    } finally {
      this.renaming = false;
    }
  },

  // The rename dialog's choice is done: read Git again everywhere (a remote repo isn't watched).
  renamed(cx) { this.refreshGit(Object.keys(this.git), cx); },
};
