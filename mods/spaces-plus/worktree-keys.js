// Spaces' n, o and r keys, as methods of Spaces (main.js adds them; key() calls worktreeKey). What each acts on is
// decided in worktree-keys-lib.js.
// n / o: Herdr's own worktree dialog (New / Open) for the row's repo, from its main checkout. It never writes
// emergence.over, so the keyboard ends in the terminal, as ⌘⇧O's does.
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
      if (c) openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { ...c, action: k === "n" ? "new" : "open" } });
      return;
    }
    const t = renameTarget(r, this.allSpaces(), agents() ?? []);
    if (t?.kind === "space") run("space.rename", { id: t.id });
    else if (t) this.askRename(r, t, cx);
  },

  // The branch is read again in the worktree first: the row's can be old. Moved to another branch: that one (main or
  // master: the space only); detached or unreadable: a notice, no dialog. One at a time (a second r waits for none).
  async askRename(r, t, cx) {
    if (this.renaming) return;
    this.renaming = true;
    try {
      const git = (args) => exec("git", [...READ, "-C", t.path, ...args], { on: t.on });
      const [h, refs] = await Promise.all([git(["symbolic-ref", "-q", "HEAD"]).catch(() => ({ code: null })),
        git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]).catch(() => ({ code: null }))]);
      const head = headOf(h);
      if (!head.known) return notify({ title: `Couldn't read the branch in ${base(t.path)}.` });
      if (!head.branch) return notify({ title: `${base(t.path)} isn't on a branch now.` });
      const now = head.branch === t.branch ? t : renameTarget({ ...r, g: { ...r.g, branch: head.branch } }, this.allSpaces(), agents() ?? []);
      if (now.kind === "space") return run("space.rename", { id: now.id });
      const { branches, remotes } = refs.code === 0 ? parseRefs(refs.stdout) : { branches: [], remotes: [] };
      const pushed = pushedAs(remotes, now.branch);
      openOverlay({ mod: "rename-branch", kind: "window", key: "rename-branch", width: 440, height: renameHeight({ pushed, agent: now.agent, kept: now.kept }),
        props: { on: now.on, path: now.path, branch: now.branch, branches, pushed, agent: now.agent, spaces: now.spaces, kept: now.kept } });
    } finally {
      this.renaming = false;
      cx.notify();
    }
  },

  // The rename dialog's choice is done: read Git again everywhere (a remote repo isn't watched).
  renamed(cx) { this.refreshGit(Object.keys(this.git), cx); },
};
