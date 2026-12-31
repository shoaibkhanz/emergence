// For this mod's tests: the panel as Herdr starts it, with made-up agents, sub-agents and scripts, its git already read.
import { stand, initCx, colors, paintPath } from "../stand-ins.js";

export const MIN = 60_000, HOUR = 60 * MIN;
export const sub = (i, more = {}) => ({ id: `s${i}`, title: `Ticket ${i}`, running: true, action: "Run the tests", startedAt: Date.now() - i * MIN, updatedAt: Date.now(), finishedAt: null, edited: [], failed: 0,
  tools: 3, tokens: 1000, cost: 0.1, costKind: "estimate", worktree: null, ...more });
export const done = (i, more = {}) => sub(i, { running: false, action: null, startedAt: Date.now() - (i + 9) * MIN, updatedAt: Date.now() - i * MIN, finishedAt: Date.now() - i * MIN, ...more });
export const shell = (i, more = {}) => ({ id: `b${i}`, label: `bun run dev:${i}`, by: null, startedAt: Date.now() - i * MIN, outputAt: Date.now() - MIN, overran: false, byDone: false, ...more });
export const agent = (address, more = {}) => ({ address, status: "working", title: `Agent ${address}`, app: "claude", since: Date.now() - 20 * MIN, cwd: "/r", subagents: [], shells: [], ...more });

export function openPanel(list, { width = 700, height = 800, props = { panel: true }, store = {}, shared = {}, branch = "main", pr = undefined } = {}) {
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  globalThis.window = { paint_path: paintPath, viewport_size: () => ({ width: 1600, height: 1000 }) };
  const log = { overlays: [], ran: [], closed: [] }, cx = initCx();
  Object.assign(cx, { spawn() {}, stop_propagation() {} });
  stand.herdr = { layout: () => ({ id: "root", children: [{ id: "panel", size: { px: width }, children: [{ id: "panel-body", active: "graph" }] }] }), props: () => props,
    shared: (k) => shared[k], setShared: (k, v) => { shared[k] = v; }, theme: () => colors, settings: () => ({ zoom: 1 }), appHome: () => "/app", home: () => "/h",
    run: (...a) => log.ran.push(a), openOverlay: (o) => log.overlays.push(o), closeOverlay: (o) => log.closed.push(o), nextCommand: () => new Promise(() => {}), focused: () => null, spaces: () => [],
    panes: () => [], exec: async () => ({ code: 1, stdout: "" }), agents: () => list,
    terminals: () => list.map((a) => ({ address: a.address, state: "live", status: a.status, pid: 5, cwd: a.cwd, parent: a.parent, program: a.app ? { name: a.app, key: a.app, agent: true } : { name: "zsh" } })) };
  return import("./main.js").then(({ default: AgentGraph }) => {
    const view = Object.create(AgentGraph.prototype);
    view.init({}, cx);
    view.loaded = view.subsRead = true;
    view.raw = { width, height };
    for (const a of list) view.git.set(`|${a.cwd}`, { at: Date.now(), v: { top: a.cwd, common: "/r/app/.git", branch: a.branch ?? branch, ahead: 0, behind: 0 } });
    if (pr !== undefined) view.prs.set("|/r/app/.git", { at: Date.now(), v: new Map(pr ? [[branch, pr]] : []) });
    view.subs = Object.fromEntries(list.map((a) => [a.address, { edited: [], session: `S-${a.address}`, subagents: a.subagents, shells: a.shells, tools: 5, tokens: 10, cost: 1, costKind: "estimate", startedAt: a.startedAt ?? null, active: a.active ?? [] }]));
    const draw = () => { Object.assign(stand, { said: [], texts: [], tips: [], clicks: {} }); return (view.root = view.render(cx)); };
    draw();
    // A key as Herdr sends it to the panel; then its redraw.
    const press = (key, modifiers = {}) => { view.root.calls.find(([k]) => k === "on_key_down")[1]({ key, key_char: key, modifiers }, cx); return draw(); };
    return { view, cx, draw, press, store, shared, click: (id) => { stand.clicks[id]({}, cx); return draw(); }, ...log };
  });
}

/** Every element in a drawing that has this id. */
export function drawn(el, id) {
  const inside = (el.calls ?? []).flatMap(([k, a]) => (k === "child" ? [a] : k === "children" ? a : [])).filter((x) => x?.calls);
  return [...(el.calls ?? []).some(([k, a]) => k === "id" && a === id) ? [el] : [], ...inside.flatMap((x) => drawn(x, id))];
}
