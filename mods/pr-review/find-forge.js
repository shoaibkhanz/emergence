// Which forge a repo is on, GitHub (gh) or GitLab (glab), and what its lookup loaded. When to look, and which answer
// counts, are the caller's.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import * as github from "./github.js";
import * as gitlab from "./gitlab.js";
import { forgeOrder } from "./web-url.js";

const APIS = { github, gitlab };

// { api: github.js or gitlab.js, info: what its repoInfo gave }. The likelier forge is asked first, by the origin
// remote, then the other. When neither works it throws the likelier's error: the other's only says this isn't its kind
// of remote. run(id, args): runs its one Git command, and gives what it printed.
export async function findForge(id, run) {
  const order = forgeOrder((await run(id, ["remote", "get-url", "origin"]).catch(() => "")).trim());
  let why;
  for (const name of order) {
    try { return { api: APIS[name], info: await APIS[name].repoInfo(id) }; } catch (e) { why ??= e; }
  }
  throw why;
}
