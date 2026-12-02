// Which forge a repo is on, GitHub (gh) or GitLab (glab), and what its lookup loaded. When to look, and which answer
// counts, are the caller's.
import * as github from "./github.js";
import * as gitlab from "./gitlab.js";
import { forgeOrder } from "./gitlab-map.js";
import { git } from "./ui.js";

const APIS = { github, gitlab };

// { api: github.js or gitlab.js, info: what its repoInfo gave }. The likelier forge is asked first, by the origin
// remote, then the other. When neither works it throws the likelier's error: the other's only says this isn't its kind
// of remote. run: what runs its one Git command, as ui.js's git does.
export async function findForge(id, run = git) {
  const order = forgeOrder((await run(id, ["remote", "get-url", "origin"]).catch(() => "")).trim());
  let why;
  for (const name of order) {
    try { return { api: APIS[name], info: await APIS[name].repoInfo(id) }; } catch (e) { why ??= e; }
  }
  throw why;
}
