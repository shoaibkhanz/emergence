// What the card's tests share (hover.test.js, hover-errors.test.js), with stand-ins for Herdr's modules
// (mods/stand-ins.js): the real init(), render(), rows and handlers. Not a test, nor part of the mod.
// Nothing happens by itself here: the time, each draw, Spaces' 250 ms check (tick) and each thing the pointer
// does happen only when a test says so. So a test that sends one signal has every other one turned off.
import { expect, setSystemTime } from "bun:test";
import { stand, initCx, textBox } from "../stand-ins.js";
import { READ, isMergeCheck } from "./git-read.js";
export const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // the empty tree's ID that hash-object gives here
const { default: Spaces } = await import("./main.js");
export const { READ_AFTER, OPEN_AFTER, KEEP, LIMIT } = await import("./hover.js"); // the card's waits, which the tests count from
export const LEFT = KEEP - (OPEN_AFTER - READ_AFTER); // how long open()'s card still uses its answer: it came at READ_AFTER, and it opened at OPEN_AFTER

// shop is a repo with a worktree in a space (checkout) and one in none (/w/tax). hotfix is a worktree, and twin a second
// space in it. notes isn't a repo. api and site are repos on two other machines.
export const key = (folder, on = null) => JSON.stringify([on, folder]);
export const SHOP = key("/r/shop/.git"), BILLING = key("/r/billing/.git"), WT = `wt-p:${key("/w/tax")}`, OTHERS = "others-o:shop", CLEAN = "clean-c:shop";
export const SPACES = [["shop"], ["checkout"], ["hotfix"], ["twin"], ["notes"], ["api", "box"], ["site", "vps"]];

let drawing;
export let now, root, saved, facts, gates, view, cx;
// What tests assign: a file can't assign what it imports.
export const world = {};
export const at = (ms) => { now = ms; setSystemTime(new Date(ms)); };
export const quiet = async () => { for (const _ of "123") await new Promise((r) => setTimeout(r, 0)); }; // what's been answered is dealt with
export const wait = (ms, fn, sleep = false) => {
  const timer = { ms, due: now + ms, fn, sleep };
  world.timers.push(timer);
  return { is_done: () => !world.timers.includes(timer), cancel: () => { if (drawing) throw new Error("cancelled in a draw"); if (world.cancels) world.timers = world.timers.filter((t) => t !== timer); } };
};
export const booked = () => world.timers.filter((t) => !t.sleep).map((t) => t.ms); // sleeps are readHover's own
export const pass = async (ms) => { // the time goes by, with no draw and no tick
  const end = now + ms;
  for (let next; (next = world.timers.filter((t) => t.due <= end).sort((a, b) => a.due - b.due)[0]);) {
    world.timers = world.timers.filter((t) => t !== next);
    at(Math.max(now, next.due));
    next.fn(cx);
    await quiet();
  }
  at(end);
  await quiet();
};
export const zero = () => { const due = world.timers.filter((t) => t.ms === 0); world.timers = world.timers.filter((t) => t.ms !== 0); due.forEach((t) => t.fn(cx)); };
export const tick = () => cx.every(250);
export const draw = () => {
  const before = [view.hovered, view.answers?.size, view.reading?.size];
  drawing = true;
  try { root = view.render(cx); } finally { drawing = false; }
  expect([view.hovered, view.answers?.size, view.reading?.size]).toEqual(before);
  expect(view.hovered).toBe(before[0]);
  return root;
};

// What Git says in a folder, unless facts[folder] says otherwise. fail: the branch can't be read. gates[folder] (or one
// for a command, "folder status") holds the answers back until it's opened.
export const shut = (name) => { let open; const held = new Promise((r) => { open = r; }); gates[name] = held; return () => { delete gates[name]; open(); return quiet(); }; };
export function reply(args, cwd, on) {
  const f = { branch: `on-${cwd}`, subject: `last in ${cwd}`, head: `head${cwd}`, behind: 0, merge: 0, status: "", ...facts[cwd], ...facts[`${on}:${cwd}`] };
  const said = args.slice(READ.length), what = said.join(" "), ok = (stdout, code = 0) => ({ code, stdout, stderr: "" });
  expect(args.slice(0, READ.length)).toEqual(READ);
  if (what === "symbolic-ref -q HEAD") { if (f.fail) throw new Error("the machine is away"); return ok(`refs/heads/${f.branch}\n`); }
  if (what === "symbolic-ref -q refs/remotes/origin/HEAD") return ok("refs/remotes/origin/main\n");
  if (what === "rev-parse --verify --quiet --end-of-options refs/remotes/origin/main^{commit}") return ok("base\n");
  if (what.endsWith("HEAD^{commit}")) return ok(`${f.head}\n`);
  if (what.startsWith("rev-list --left-right")) return ok("1\t0\n");
  if (what.startsWith("rev-list --count")) return ok(`${f.behind}\n`);
  if (said[0] === "log") return ok(`${Math.floor(now / 1000) - 3600} ${f.subject}\n`);
  if (said[0] === "status") return ok(f.status);
  if (what === "hash-object -t tree --no-filters /dev/null") return ok(`${EMPTY}\n`);
  if (said[0] === `--attr-source=${EMPTY}` && isMergeCheck(said)) return ok(f.merge === 1 && said.includes("--name-only") ? "tree\0a\0b\0" : "", f.merge);
  throw new Error(`unexpected: git ${what}`);
}

const { window } = globalThis; // GPUI's, in Herdr
export async function start() {
  at(1_700_000_000_000);
  Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} } });
  [drawing, saved, facts, gates] = [false, {}, {}, {}];
  Object.assign(world, { timers: [], execs: [], crew: [], extra: [], hidden: false, scroll: 0, cancels: true, width: 1600, zoom: 1.2 });
  globalThis.window = { viewport_size: () => ({ width: world.width, height: 900 }) };
  world.list = SPACES.map(([id, machine]) => ({ id, name: id, folder: `/r/${id}`, machine, active: id === "shop", status: "idle", tabs: [{ id: `t-${id}`, name: "1", named: false }] }));
  stand.herdr = { machines: () => ["box", "vps"].map((name) => ({ name, layout: "ready" })), settings: () => ({ zoom: world.zoom }), window: () => ({ active: false }),
    focused: () => null, theme: () => new Proxy({}, { get: (_t, name) => name }), spaces: () => world.list, hc: async () => ({}), nextCommand: () => new Promise(() => {}),
    layout: () => ({ id: "root", children: [{ id: "sidebar", size: { px: 268 }, hidden: world.hidden }] }), shared: (k) => saved[k], setShared: (k, v) => { saved[k] = v; },
    run() {}, openOverlay() {}, agents: () => world.crew,
    panes: () => [...SPACES.map(([id]) => ({ pane: `first-${id}`, tab: `t-${id}`, cwd: `/r/${id}` })), ...world.extra],
    exec: (command, args, { cwd, on, timeout }) => {
      if (drawing) throw new Error("read in a draw");
      // Any --no-lazy-fetch is recorded, wherever it is, but only a conflict check's, just after READ, is taken off.
      // reply() checks READ, but not every argument after it: log and status only by name, and merge-tree by its
      // --attr-source and --name-only. git-hover.test.js checks each command's exact arguments, without READ and --no-lazy-fetch.
      const lazy = args.includes("--no-lazy-fetch");
      const taken = args[READ.length] === "--no-lazy-fetch" && isMergeCheck(args.slice(READ.length + 1));
      const rest = taken ? [...args.slice(0, READ.length), ...args.slice(READ.length + 1)] : args;
      world.execs.push({ command, args: rest.slice(READ.length), cwd, on, timeout, lazy });
      return Promise.all([gates[`${cwd} ${rest[READ.length]}`], gates[cwd]]).then(() => reply(rest, cwd, on));
    } };
  cx = Object.assign(initCx(), { stop_propagation: () => { throw new Error("stopped an event"); }, notify: () => { if (drawing) throw new Error("redraw asked for in a draw"); cx.notified++; } });
  cx.sleep = (ms) => new Promise((done) => wait(ms, done, true));
  cx.timer.after = (ms, fn) => { if (drawing && ms !== 0) throw new Error(`a draw booked ${ms} ms`); return wait(ms, fn); };
  stand.input = textBox(cx);
  view = Object.create(Spaces.prototype);
  view.init({}, cx);
  const git = (id, branch, repo, more = {}) => ({ name: id, branch, ahead: 0, behind: 0, repo, top: `/r/${id}`, linked: false, ...more });
  Object.assign(view, {
    foldedSpaces: new Set(), folded: new Set(), othersOpen: new Set(["shop"]), reconnecting: {}, refreshGit() {}, refreshMachines() {},
    machines: ["box", "vps"].map((name) => ({ name, state: "connected" })),
    git: { [key("/r/shop")]: git("shop", "main", SHOP), [key("/r/checkout")]: git("checkout", "feat/checkout", SHOP, { linked: true }),
      [key("/r/hotfix")]: git("hotfix", "fix/totals", BILLING, { linked: true }), [key("/r/twin")]: git("twin", "fix/totals", BILLING, { linked: true, top: "/r/hotfix" }),
      [key("/r/notes")]: null, [key("/r/api", "box")]: git("api", "main", key("/r/api/.git", "box")), [key("/r/site", "vps")]: git("site", "main", key("/r/site/.git", "vps")) },
    trees: { [SHOP]: { list: [{ path: "/r/shop", branch: "main" }, { path: "/r/checkout", branch: "feat/checkout" }, { path: "/w/tax", branch: "feat/tax" }], track: {} } },
    list: { scroll_to_item() {}, offset: () => { if (drawing) throw new Error("scroll read in a draw"); return { x: 0, y: world.scroll }; } },
  });
  await quiet(); // init() asked for its machines, and redraws when they're in
  draw();
  cx.notified = 0;
}
export function stop() { setSystemTime(); globalThis.window = window; }

export const calls = (el, name) => (el?.calls ?? []).filter(([k]) => k === name);
export const val = (el, name) => calls(el, name).at(-1)?.[1];
export const inside = (el) => (el?.calls ?? []).flatMap(([k, a]) => (k === "child" || k === "content" ? [a] : k === "children" ? a : []));
export const all = (el) => [el, ...inside(el).flatMap(all)];
export const byId = (id) => all(root).find((e) => val(e, "id") === id);
export const rowOf = (id) => byId(id.includes(":") ? id : `space-${id}`);
export const having = (name) => all(root).filter((e) => calls(e, name).length);
// What the pointer does, with the handlers of the last draw.
export const point = (id, on = true) => val(rowOf(id), "on_hover")(on, cx);
export const watcher = () => having("on_window_mouse_move")[0];
export const BOUNDS = { x: 9, y: 130, width: 301.2, height: 33.6 }; // a row at zoom 1.2, in window px
export const moveTo = (x, y, more) => ({ position: { x: BOUNDS.x + x, y: BOUNDS.y + y }, local_position: { x, y }, bounds: BOUNDS, ...more });
export const move = (...a) => val(watcher(), "on_window_mouse_move")(moveTo(...a), cx);
export const pressARow = () => having("on_mouse_down_out").forEach((e) => val(e, "on_mouse_down_out")({ button: "left" }, cx)); // before any other handler can stop it
// The card drawn: its row's id, and its words.
export const popup = () => all(root).find((e) => e.calls?.[0][0] === "Popup");
export const card = () => (val(popup(), "content") ? all(val(popup(), "content")).filter((e) => typeof e === "string") : null);
export const cardRow = () => having("on_hover").find((e) => card() && all(e).includes(popup())) && val(having("on_hover").find((e) => all(e).includes(popup())), "id");
export const reads = (cwd) => world.execs.filter((e) => e.args.join(" ") === "symbolic-ref -q HEAD" && (!cwd || e.cwd === cwd)).map((e) => e.cwd);
export const arrive = (id) => { point(id); draw(); };
export const open = async (id = "shop") => { arrive(id); await pass(OPEN_AFTER); draw(); expect([id, cardRow()]).toEqual([id, id.includes(":") ? id : `space-${id}`]); };
export const gone = async () => { // the card and all that came with it, and it doesn't come back by itself
  draw();
  expect([watcher(), popup(), having("on_mouse_down_out"), booked()]).toEqual([undefined, undefined, [], []]);
  const { length } = world.execs;
  await pass(30000);
  tick();
  draw();
  expect([popup(), world.execs.length]).toEqual([undefined, length]);
};
