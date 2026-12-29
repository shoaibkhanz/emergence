// Sub-agents an agent started itself (`hc run --bg`): they have no tab, so agents() misses them, but a blocked one
// still needs you and a working one is still working. As agents() entries, enough for the inbox's cards and counts.
// Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI.
export const subAgents = (terminals, known) => terminals
  .filter((x) => x.state === "live" && x.parent && (x.program?.agent || x.report) && !known.has(x.address)) // an agent as the graph counts one
  .map((x) => ({ address: x.address, status: x.status === "error" ? "blocked" : x.status, program: x.program, title: x.title || x.name,
    space_name: (x.foreground?.cwd ?? x.cwd ?? "").split("/").filter(Boolean).pop(), sub: true }));

// How many agents need you: the tabs' blocked ones and the blocked sub-agents. The Inbox, the tab bar and the status bar say this number.
export const needYou = (agents, terminals) =>
  [...agents, ...subAgents(terminals, new Set(agents.map((a) => a.address)))].filter((a) => a.status === "blocked").length;

// The Inbox's cards, in its order: blocked anywhere, else finished or idle where the tab isn't settled; a sub-agent's
// finish is its parent's news. Blocked, then done, then idle; the newest first in each. all: agents() + subAgents();
// tabs: tab id -> tab; parents: terminal address -> its parent.
const RANK = { blocked: 0, done: 1, idle: 2 };
export const waiting = (all, tabs, parents) =>
  all.filter((a) => a.status === "blocked" || (RANK[a.status] !== undefined && !tabs.get(a.tab)?.settled && !parents.get(a.address)))
    .sort((x, y) => RANK[x.status] - RANK[y.status] || (tabs.get(y.tab)?.changed_at ?? 0) - (tabs.get(x.tab)?.changed_at ?? 0));

// What ⌘] / ⌘[ walk: the cards' addresses first, then the rest.
export const agentOrder = (cards, all) => [...cards, ...all.filter((a) => !cards.includes(a))].map((a) => a.address);
