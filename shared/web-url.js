// A project's and a commit's web address: GitHub or GitLab, from what gh or glab loaded (pr-review) or from a
// Git remote alone (Jump's ⌘O). No Herdr import.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.

// Which forge a remote is likelier on, then the other. GitHub Enterprise or an ssh alias has no "github" in it, so it
// comes out GitLab first.
export const forgeOrder = (url) => (/github/i.test(url ?? "") ? ["github", "gitlab"] : ["gitlab", "github"]);

// The host in a project's web address (url), or null unless that's exactly http(s)://host/path and gh or glab can
// read neither part as anything else: an option, a port, a sign-in, another folder, a query or a placeholder. The
// host is names of letters, digits and "-" joined by dots. The path is two or more names (GitLab's groups nest) of
// letters, digits, ".", "_" and "-", none starting with "-", and none "." or "..".
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i, NAME = /^(?!-|\.\.?$)[a-z0-9._-]+$/i;
export function webHost(url, path) {
  if (typeof url !== "string" || typeof path !== "string") return null;
  const [, host, rest] = /^https?:\/\/([^/]*)\/(.*)$/.exec(url) ?? [], names = path.split("/");
  return host && HOST.test(host) && rest === path && names.length > 1 && names.every((name) => NAME.test(name)) ? host : null;
}

// The loaded project's web address with `more` after it, each part encoded: null unless that address is exactly
// https://host/path (webHost, which also takes http).
export function webUrl(info, more) {
  const host = typeof info?.url === "string" && info.url.startsWith("https://") ? webHost(info.url, info.nwo) : null;
  return host && `https://${host}/${[...info.nwo.split("/"), ...more].map(encodeURIComponent).join("/")}`;
}

// A commit's page under a project, as `more` for webUrl.
export const commitPath = (forge, oid) => (forge === "github" ? ["commit", oid] : ["-", "commit", oid]);

// A remote's address (git remote get-url) as { url: "https://host/path", nwo: path }, or null: https://, ssh:// or
// [user@]host:path, with its sign-in, an ssh port, ".git" and a last "/" dropped. webUrl still checks what comes out.
// ponytail: an ssh alias (a Host in ~/.ssh/config) is taken as the host, so its page won't open; resolve it if asked.
const REMOTES = [/^https:\/\/(?:[^@/]*@)?([^/]+)\/(.+)$/, /^ssh:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/, /^(?:[^@/:]+@)?([^/:]+):(?!\/)(.+)$/];
export function remoteWeb(remote) {
  const s = typeof remote === "string" ? remote.trim() : "";
  const [, host, path] = REMOTES.map((re) => re.exec(s)).find(Boolean) ?? [];
  const nwo = path?.replace(/\/$/, "").replace(/\.git$/, "");
  return host && nwo ? { url: `https://${host}/${nwo}`, nwo } : null;
}

// A commit's page from its repo's remote alone, or null. The forge is forgeOrder's guess from the host alone (a
// "github-mirror" project on GitLab is still GitLab), as gh and glab aren't asked.
export function commitWebUrl(remote, oid) {
  const web = remoteWeb(remote);
  return webUrl(web, commitPath(forgeOrder(web?.url.split("/")[2])[0], oid));
}
