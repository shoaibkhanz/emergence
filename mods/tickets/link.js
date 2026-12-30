// A new ticket written elsewhere: you paste its link, and the agent reads it with what it has for that (its own MCP
// connection, or gh and glab). Emergence never opens it and holds no login for it.
const TITLE_CAP = 60;
const KINDS = [
  [/^https:\/\/[^/]+\/(?:.*\/)?browse\/([A-Z][A-Z0-9]+-\d+)/, "Jira"], [/^https:\/\/linear\.app\/[^/]+\/issue\/([A-Z][A-Z0-9]*-\d+)/i, "Linear"],
  [/^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:issues|pull)\/(\d+)/, "GitHub"], [/^https:\/\/[^/]+\/.+\/-\/(?:issues|work_items|merge_requests)\/(\d+)/, "GitLab"],
];

const LINK = /https:\/\/[^\s<>"')\]]+/g;
/** Every web link in these words. */
export const linksIn = (text) => (text.match(LINK) ?? []).map((url) => url.replace(/[.,;:!?]+$/, ""));

/** The first web link in these words, but for `not`: { url, name: "Jira PAY-214" (its site, when it's none of the kinds known) }, or null. */
export function linkIn(text, not = null) {
  const url = linksIn(text).find((u) => u !== not);
  if (!url) return null;
  const kind = KINDS.find(([re]) => re.test(url)), id = kind?.[0].exec(url)[1];
  return { url, name: kind ? `${kind[1]} ${/^\d/.test(id) ? "#" : ""}${id.toUpperCase()}` : url.split("/")[2] };
}

/** A ticket's name: its first line or sentence, cut at a word; nothing but a link: what it links to. */
export function titleOf(text) {
  const link = linkIn(text), own = (link ? text.replace(link.url, "") : text).trim();
  const line = own.split(/\n|(?<=[.?!])\s/)[0].replace(/[.:]$/, "").trim() || (link?.name ?? "");
  return line.length > TITLE_CAP ? `${line.slice(0, TITLE_CAP).replace(/\s\S*$/, "")}…` : line;
}
/** Nothing was written but a link, so the ticket's real name isn't known until the agent has read it. */
export const onlyLink = (text) => { const link = linkIn(text); return Boolean(link) && text.trim() === link.url; };

const PULL = [[/^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/, "github"], [/^https:\/\/([^/]+)\/(.+?)\/-\/merge_requests\/(\d+)/, "gitlab"]];
/** The pull request a link is to: { forge, at: "host/owner/name", n }, or null. */
export function pullIn(url) {
  const [re, forge] = PULL.find(([re]) => re.test(url ?? "")) ?? [], m = re?.exec(url);
  return m ? { forge, at: `${m[1]}/${m[2]}`, n: Number(m[3]) } : null;
}
