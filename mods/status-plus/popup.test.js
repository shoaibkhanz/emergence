// The System window drawn with stand-ins for Herdr's modules: the figures each tab takes from its commands, and the ⓘ.
import { test, expect } from "bun:test";
import { stand, colors, initCx } from "../stand-ins.js";
import { VM_STAT, SYSCTL, SWAP, DF, IOSTAT } from "./fixtures.js";
const { Popup } = await import("./popup.js");
const { ContextPopup } = await import("./context-popup.js");

const PS = { first: " 10  1  0:10.00 /bin/zsh\n 11 10  0:10.00 /bin/node\n 20  1  0:10.00 /bin/other\n", then: " 10  1  0:10.00 /bin/zsh\n 11 10  0:20.00 /bin/node\n 20  1  0:10.00 /bin/other\n" };
const TOP = "PID    MEM\n10     4096K\n11     2.5G\n20     300M\n";

async function open(tab) {
  const asked = [], closed = [], clock = Date.now;
  let ps = PS.first;
  stand.herdr = {
    theme: () => colors, props: () => ({ tab, overlay: "o1" }), setShared() {}, shared: () => undefined, home: () => "/h", agents: () => [], panes: () => [],
    terminals: () => [{ address: "t1", state: "live", machine: null, pid: 10, foreground: { pid: 11, cwd: "/h/shop" }, parent: null }], closeOverlay: (o) => closed.push(o),
    exec: async (cmd, args) => {
      asked.push(cmd);
      return { code: 0, stdout: { ps, vm_stat: VM_STAT, sysctl: args[1] === "vm.swapusage" ? SWAP : SYSCTL, iostat: IOSTAT, top: TOP, df: DF }[cmd] ?? "" };
    },
  };
  const cx = { ...initCx(), stop_propagation() {} }, settled = () => new Promise((ok) => setTimeout(ok, 1));
  const popup = new Popup(cx);
  await settled();
  ps = PS.then;
  try {
    Date.now = () => clock() + 5000; // 10 s of one core in 5 s on 10 cores: 20%
    await popup.poll(cx);
  } finally { Date.now = clock; }
  const draw = () => { stand.said = []; popup.render(cx); return stand.said; };
  return { popup, cx, asked, closed, draw, settled, press: (key) => popup.key({ key }, cx) };
}

test("CPU: the whole Mac's from iostat; what the agents don't account for is Everything else", async () => {
  const { draw, asked } = await open("cpu");
  const said = draw();
  expect(said).toContain("46%"); // ps alone would say 20%
  expect(said.slice(said.lastIndexOf("Everything else"))[1]).toBe("26%"); // the row; the legend says it too
  expect(asked).not.toContain("top"); // it costs most of a second of CPU: only Memory asks
});

test("Memory: each process's footprint from top, read when the tab shows", async () => {
  const { popup, cx, draw, asked, settled } = await open("cpu");
  popup.switchTab("mem", cx);
  expect(draw()).toContain("Measuring…");
  await settled();
  const said = draw();
  expect(asked.filter((c) => c === "top").length).toBe(1);
  expect(said).toContain("11.4 GB of 16.0 GB");
  expect(said.filter((x) => x === "2.5 GB").length).toBe(2); // the agent's row and node's
  expect(said.slice(said.lastIndexOf("Everything else"))[1]).toBe("300 MB");
});

test("Disk counts in thousands, as Finder does", async () => {
  expect((await open("disk")).draw()).toEqual(expect.arrayContaining(["14.8 GB free", "of 494.4 GB"]));
});

test("i opens the ⓘ card and closes it; Esc closes the card first, then the window; another tab closes it", async () => {
  const { popup, cx, press, closed } = await open("cpu");
  press("i");
  expect(popup.info).toBe(true);
  press("escape");
  expect([popup.info, closed]).toEqual([false, []]);
  press("i"); press("i");
  expect(popup.info).toBe(false);
  press("i"); popup.switchTab("mem", cx);
  expect(popup.info).toBe(false);
  press("escape");
  expect(closed).toEqual(["o1"]);
});

test("the Context window's ⓘ: i and Esc, the same way; nothing to explain when nothing was read", () => {
  for (const answer of [{ harness: "claude", model: "m", used: 182000, point: 367000, window: 1e6, estimate: true, source: "s" }, null]) {
    const closed = [];
    stand.herdr = { theme: () => colors, props: () => ({ answer, overlay: "o1" }), setShared() {}, closeOverlay: (o) => closed.push(o) };
    const cx = { ...initCx(), stop_propagation() {} }, popup = new ContextPopup(cx);
    popup.key({ key: "i" }, cx);
    expect(popup.info).toBe(Boolean(answer));
    popup.render(cx);
    popup.key({ key: "escape" }, cx);
    expect(closed).toEqual(answer ? [] : ["o1"]);
  }
});

test("a healthy figure's bar is split into the agents and the rest, never in the orange kept for what wants you", async () => {
  const { popup, cx } = await open("cpu");
  stand.herdr.theme = () => new Proxy({}, { get: (_t, k) => `#${String(k)}` });
  const all = (el) => [el, ...(el?.calls ?? []).flatMap(([k, ...a]) => (k === "child" ? a : k === "children" ? a[0] : [])).filter((x) => x?.calls).flatMap(all)];
  const inks = all(popup.render(cx)).filter((el) => el.calls.some(([k, v]) => k === "w" && /%$/.test(v))).map((el) => el.calls.find(([k]) => k === "bg")[1]);
  expect(inks.slice(0, 2)).toEqual(["#foreground", "#dim"]);
  expect(inks).not.toContain("#accent");
});

test("what runs under each agent is named with its figure; the tabs show only when the bar can't show all three", async () => {
  const { popup, cx, draw } = await open("cpu");
  expect(draw()).toEqual(expect.arrayContaining(["By agent", "node 20%", "Top processes", "CPU", "Memory", "Disk"]));
  popup.tabbed = false;
  expect(draw()).not.toContain("Disk");
  popup.key({ key: "right" }, cx); // the keys between them stay
  expect(popup.tab).toBe("mem");
});

test("Disk names each worktree by its branch, the repo's own by its folder", async () => {
  const { popup, cx, draw, settled } = await open("cpu");
  const exec = stand.herdr.exec;
  stand.herdr.exec = async (cmd, args) => (cmd === "git" ? { code: 0, stdout: "worktree /w/shop\nbranch refs/heads/main\n\nworktree /w/x\nbranch refs/heads/feat/pay\n" }
    : cmd === "du" ? { code: 0, stdout: "2048\tp\n" } : exec(cmd, args));
  popup.switchTab("disk", cx);
  await settled();
  expect(draw()).toEqual(expect.arrayContaining(["Your worktrees", "shop", "feat/pay", "/w/x", "2 MB"]));
});
