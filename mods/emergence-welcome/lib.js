// What the welcome page shows, kept pure for bun test. The six things worth trying first (README "Welcome"):
// each card's key is the person's own binding from keys() (none: no chip), and it's done once its id is in the shared
// `welcome.tried.<id>` that tabs-plus, inbox, side and jump write on first use (one key each: shared() lags).
import { glyphs } from "./glyphs.js";

export const CARDS = [
  { id: "inbox", name: "Inbox", what: "Every agent waiting on you, newest first.", action: "tabs-plus.attention", icon: "inbox" },
  { id: "jump", name: "Jump", what: "Any tab, agent or worktree. Type “needs you”.", action: "mod.open:jump", icon: "jump" },
  { id: "agents", name: "Agents", what: "Every agent and sub-agent, with each step it took.", action: "tabs-plus.graph", icon: "agents" },
  { id: "side", name: "Side chat", what: "Ask about an agent’s work while it keeps going.", action: "tabs-plus.side", icon: "side" },
  { id: "git", name: "Review a PR", what: "Diffs and inline comments beside the agent.", action: "tabs-plus.prs", icon: "git" },
  { id: "usage", name: "Usage", what: "Cost and commits by harness, model and skill.", action: "tabs-plus.usage", icon: "usage" },
];

export function cards(bindings, tried) {
  const keyOf = (a) => bindings.find((b) => b.action === a)?.keys;
  return CARDS.map((c) => ({ ...c, key: keyOf(c.action) ? glyphs(keyOf(c.action)) : null, done: !!tried?.[c.id] }));
}

export const progress = (tried) => CARDS.filter((c) => tried?.[c.id]).length;

// keys.json's action as run() takes it: "mod.open:jump" is run("mod.open", {name: "jump"}).
export function command(action) {
  const [name, arg] = action.split(":");
  return arg ? [name, { name: arg }] : [name];
}

// checks: null while they run, else {gh: bool, dot: bool, theme: the theme's name or null}.
export function setup(checks) {
  if (!checks) return ["gh", "dot", "theme"].map((id) => ({ id, state: "checking", name: "Checking…", note: "" }));
  const on = checks.theme === "emergence";
  return [
    checks.gh ? { id: "gh", state: "ok", name: "Pull requests ready", note: "gh signed in, or glab installed." }
      : { id: "gh", state: "missing", name: "Pull requests need gh or glab", note: "gh auth login, or install glab." },
    checks.dot ? { id: "dot", state: "ok", name: "Graphviz installed", note: "Agents can draw on the whiteboard." }
      : { id: "dot", state: "missing", name: "Graphviz not found", note: "For agents’ drawings: brew install graphviz" },
    on ? { id: "theme", state: "ok", name: "Emergence theme is on", note: "Herdr’s Settings change it." }
      : { id: "theme", state: "off", name: "Emergence theme is off", note: "Optional near-black look.", fix: ["app.theme", { name: "emergence" }] },
  ];
}
