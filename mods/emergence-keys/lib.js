// Every Emergence shortcut, grouped. `action`: read from keys.json (so a rebind shows); `keys`: handled inside a mod,
// `mod` naming it when it's checked against keys.json's global and layout bindings (clash.test.js).
import { glyphs } from "./glyphs.js";

export const GROUPS = [
  ["Panels", [
    [{ action: "tabs-plus.files" }, "Files: the repo's files"],
    [{ action: "tabs-plus.git-changes" }, "Changes: what's changed in the repo, in the Git panel"],
    [{ action: "tabs-plus.graph" }, "Agents: every agent, its worktree and PR"],
    [{ action: "tabs-plus.tickets" }, "Tickets: what you asked for, from Spec to Merge"],
    [{ action: "tabs-plus.excalidraw" }, "Excalidraw: the whiteboard, open or closed", "Drawing"],
    [{ action: "tabs-plus.prs" }, "Git: review pull requests and compare branches", "PRs"],
    [{ action: "tabs-plus.skills" }, "Library: every skill and plugin"],
    [{ action: "tabs-plus.usage" }, "Usage: what your agents cost and deliver"],
    [{ action: "tabs-plus.side" }, "Side: your chat with the agent you're on, or a new one", "Side chat"],
    [{ action: "side.chat" }, "New side chat: ask the focused agent something, in a copy beside it"],
    [{ keys: "↑ ↓ · ← → · ↵ · Esc" }, "In a panel: step through · switch tabs · open · step back, then to the terminal", ["Up", "Down", "Tab left", "Tab right", "Open", "Step back"]],
    [{ keys: "ctrl-h · ctrl-l" }, "From a panel to the terminal · from the terminal into the panel", ["To terminal", "To panel"]],
  ]],
  ["Sidebar", [
    [{ action: "tabs-plus.rail" }, "Hide it, or show it with the keyboard in Spaces (if unfolded)", "Sidebar"],
    [{ action: "tabs-plus.attention" }, "The keyboard into the Inbox", "Inbox"],
    [{ keys: "↑ ↓ · ↵" }, "Move · open the space or worktree, or go to the agent", ["Up", "Down", "Open"]],
    [{ keys: "← →" }, "On a repo: fold or unfold it", ["Fold", "Unfold"]],
    [{ keys: "←" }, "On a worktree: delete it (asks first; also on right-click)", "Delete"],
    [{ keys: "→" }, "On a worktree: archive it, or delete it permanently (asks first; also on right-click)", "Archive"],
    [{ keys: "⇧←" }, "Delete several worktrees: tick them in a list (also on right-click)", "Delete many"],
    [{ keys: "n" }, "New worktree, branched from the repo's main checkout (Herdr's dialog)", "New tree"],
    [{ keys: "o" }, "Open one of the repo's worktrees (Herdr's dialog)", "Open tree"],
    [{ keys: "r" }, "Rename: on an open worktree, its branch and space (asks first); elsewhere, the space", "Rename"],
    [{ keys: "↵ ↓ · Esc" }, "In Spaces' filter box: go to the first match · close it", ["First match", "First match", "Close"]],
    [{ action: "inbox.focus", section: "mod:spaces-plus" }, "Spaces → Inbox", "Next list"],
    [{ action: "ports.down", section: "mod:inbox" }, "Inbox → Ports", "Next list"],
    [{ action: "side-chats.down", section: "mod:ports" }, "Ports → Side chats", "Next list"],
    [{ action: "ports.up", section: "mod:side-chats" }, "Side chats → Ports", "List above"],
    [{ action: "inbox.focus", section: "mod:ports" }, "Ports → Inbox", "List above"],
    [{ action: "spaces-plus.focus", section: "mod:inbox" }, "Inbox → Spaces", "List above"],
    [{ keys: "↵ · ←" }, "On a port: its card · stop it (asks first)", ["Port card", "Stop port"]],
    [{ keys: "↵" }, "On a side chat: open it in the panel", "Open chat"],
    [{ action: "spaces-plus.back", keys: "Esc" }, "Back to the terminal you came from", "Terminal"],
  ]],
  ["Git", [
    [{ keys: "⌘F", mod: "pr-review" }, "Find across the PR", "Find in PR"],
    [{ keys: "[ ]", mod: "pr-review" }, "Previous · next commit", ["Last commit", "Next commit"]],
    [{ keys: "⌘\\", mod: "pr-review" }, "Hide · show the pull requests beside the diff", "PR list"],
    [{ keys: "↑ ↓ · ← → · ↵ · / or ⌘F", mod: "pr-review" }, "Git log: move · parent / child · into the commit's files (an uncommitted row: Changes) · search", ["Up", "Down", "Parent", "Child", "Files", "Search", "Search"]],
  ]],
  ["Tickets", [
    [{ keys: "N · A · C · F" }, "New ticket · active or all · collapse or expand every card · full screen", ["New", "All", "Collapse", "Full"]],
    [{ keys: "← →" }, "On a ticket: hide · show what's being done on it", ["Fold", "Unfold"]],
    [{ keys: "↵ · E · ⌘↵" }, "Open or close the one you're on · give its page the whole panel · keep a comment, or send what you wrote", ["Open", "Whole panel", "Send"]],
  ]],
  ["Jump and worktrees", [
    [{ action: "mod.open:jump" }, "Jump: every session and worktree; s: sessions only, c: the repo's commits, d: drawings", "Jump"],
    [{ action: ["jump.down", "jump.up"], section: "mod:jump" }, "In Jump: move down · up (or ↓ ↑)", ["Down", "Up"]],
    [{ keys: "↵ · ⌘↵", mod: "jump" }, "In Jump: go · open a commit or drawing in a window", ["Go", "Window"]],
    [{ keys: "⌃Y · ⌃R", mod: "jump" }, "In Jump: copy a commit's ID, a session's branch or a drawing's path · bring back your last search", ["Copy", "Last search"]],
    [{ keys: "⌘O", mod: "jump" }, "In Jump: open a commit's page on GitHub or GitLab", "Web page"],
    [{ action: "tabs-plus.worktrees" }, "Every worktree of the repo you're in", "This repo"],
    [{ action: "mod.open:emergence-keys" }, "These keys", "Keys"],
    [{ action: "mod.open:emergence-settings" }, "Emergence settings: the switches the mods keep", "Settings"],
  ]],
  ["Panes", [
    [{ action: ["nav-keys.left", "nav-keys.down", "nav-keys.up", "nav-keys.right"] }, "Move between panes and (n)vim splits (nav-keys, optional)", ["Pane left", "Pane down", "Pane up", "Pane right"]],
  ]],
];


// A row's keys as text: the person's bindings (keys()) for its actions, "—" unbound, then the mod's own keys.
function textOf(k, bindings) {
  // A row may name the section its binding lives in: inbox.focus is ctrl-j in Spaces and ctrl-k in Ports.
  const keyOf = (a) => bindings.find((b) => b.action === a && (!k.section || b.section === k.section))?.keys;
  const actions = [k.action ?? []].flat(), bound = actions.map(keyOf).filter(Boolean);
  return [bound.length ? bound.map(glyphs).join(" ") : actions.length && !k.keys ? "—" : "", k.keys ?? ""].filter(Boolean).join(" · ");
}

// Tickets' keys, only while its switch is on.
const listed = (tickets) => (tickets ? GROUPS : GROUPS.filter(([name]) => name !== "Tickets").map(([name, list]) => [name, list.filter(([k]) => k.action !== "tabs-plus.tickets")]));

// [group, [[keys text, what], ...]] for the bindings, filtered by text.
export function rows(bindings, filter = "", tickets = false) {
  const f = filter.trim().toLowerCase();
  return listed(tickets).map(([name, list]) => [name, list.map(([k, what]) => [textOf(k, bindings), what])
    .filter(([text, what]) => !f || `${text} ${what}`.toLowerCase().includes(f))]).filter(([, list]) => list.length);
}

// The keyboard picture. A row's text as strokes [{ mods: "⌘⇧", key: "A" }]: "⌘↵ · ⌃Y", "ctrl-h", "[ ]", "/ or ⌘F".
const MODS = { "⌘": "cmd", "⌥": "alt", "⌃": "ctrl", "⇧": "shift" }, NAMED = { Enter: "↵", Escape: "Esc", Up: "↑", Down: "↓", Left: "←", Right: "→" };
export function strokes(text) {
  return text.split(/\s+|·/).filter((w) => w && w !== "or" && w !== "—").map((word) => {
    const held = new Set();
    let key = word;
    for (let m; key.length > 1 && (m = key.match(/^(⌘|⌥|⌃|⇧|cmd-|alt-|ctrl-|shift-)(?=.)/)); key = key.slice(m[1].length)) held.add(MODS[m[1]] ?? m[1].slice(0, -1));
    return { mods: Object.entries(MODS).filter(([, name]) => held.has(name)).map(([g]) => g).join(""), key: NAMED[key] ?? (key.length === 1 ? key.toUpperCase() : key) };
  });
}

// What a lit key can do from the keys window itself: the actions that work from anywhere.
const runs = (action) => (typeof action === "string" && /^(tabs-plus\.|side\.chat$|mod\.open:(?!emergence-keys))/.test(action) ? action : null);

// The keyboard's layers, all from GROUPS and the bindings: one per set of modifiers held, then one per group for the
// keys pressed alone there. [{ id, name, mods: [glyph], keys: { key: { label, action } }, rows: [[text, what, group]] }]
const HELD = ["⌘⇧", "⌘", "⌘⌥", "⌃"], ALONE = { Panels: "In a panel", Sidebar: "In the sidebar", Git: "In Git", "Jump and worktrees": "In Jump" };
export function layers(bindings, tickets = false) {
  const out = new Map();
  for (const [group, list] of listed(tickets)) for (const [k, what, short] of list) {
    const text = textOf(k, bindings);
    strokes(text).forEach(({ mods, key }, i) => {
      const id = mods || `in ${group}`;
      if (!out.has(id)) out.set(id, { id, name: mods || ALONE[group] || group, mods: [...mods], keys: {}, rows: [] });
      const layer = out.get(id), label = (Array.isArray(short) ? short[i] : short) ?? what.split(/:| \(/)[0];
      layer.keys[key] ??= { label, action: runs(k.action) };
      if (!layer.rows.some((r) => r[1] === what)) layer.rows.push([text, what, group]);
    });
  }
  const rank = (l) => (HELD.includes(l.id) ? HELD.indexOf(l.id) : l.mods.length ? HELD.length : HELD.length + 1);
  return [...out.values()].sort((a, b) => rank(a) - rank(b));
}

export const BOARD = [["Esc", "`", ..."1234567890-="], ["⇥", ..."QWERTYUIOP[]\\"], ["⇪", ..."ASDFGHJKL;'", "↵"], ["⇧", ..."ZXCVBNM,./", "⇧"],
  ["⌃", "⌥", "⌘", "Space", "⌘", "⌥", "←", "↑", "↓", "→"]];
