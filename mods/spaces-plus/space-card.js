// What the card says for a space that isn't a Git repo (a plain folder, or one that has gone): parts for card() (card.js),
// from what's already known, so it needs no read. No Herdr import.
import { clean } from "./git-hover.js";

// Agents' states, most urgent first, in the Ports card's words (mods/port-card/main.js STATUS).
const WORDS = { blocked: "needs you", done: "finished", working: "working", idle: "idle" };
const ORDER = Object.keys(WORDS);

// The space's most urgent agent (of agents(), the first in its order), whose task the card shows; null with none.
export const busiest = (agents) => ORDER.map((s) => agents.find((a) => a.status === s)).find(Boolean) ?? null;

// A folder with `home` as ~ (home: null for a space on another machine). Empty is the machine's home (herdr.d.ts).
const tilde = (folder, home) => {
  if (!folder) return "~";
  return home && (folder === home || folder.startsWith(`${home}/`)) ? `~${folder.slice(home.length)}` : folder;
};

// `agents`: the space's own; `task`: busiest's (taskOf); `noGit`: Git said for sure its folder isn't a repo.
export function spaceParts({ folder, machine, agents, task, noGit, home }) {
  const counts = ORDER.map((s) => [agents.filter((a) => a.status === s).length, WORDS[s]]).filter(([n]) => n > 0);
  const text = clean(task);
  return {
    folder: tilde(folder, (machine ?? null) === null ? home : null),
    agents: counts.map(([n, w]) => `${n} ${w}`).join(" · ") || null,
    latest: text ? { text, kind: "task" } : null,
    note: noGit ? { text: "Not a Git repo", kind: "quiet" } : null,
  };
}
