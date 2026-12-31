// One shell's window (shell-detail.js) drawn with stand-ins for Herdr's modules (mods/stand-ins.js).
import { test, expect, beforeEach } from "bun:test";
import { stand, colors } from "../stand-ins.js";
const { ShellDetail } = await import("./shell-detail.js");

const NOW = Date.now(), H = 3_600_000;
const INFO = { id: "bdev1", label: "Start the dev server", by: "Build piece 5", startedAt: NOW - 11 * H, outputAt: null, overran: true, byDone: true };
let ran, closed;
beforeEach(() => {
  ran = [];
  closed = [];
  stand.said = [];
  stand.texts = [];
  stand.herdr = { props: () => ({ shell: { pid: 1, harness: "claude", top: "/r", task: "bdev1" }, owner: "t9x", ownerName: "Margo", name: INFO.label, info: INFO, overlay: "o1" }),
    theme: () => colors, exec: async () => ({}), appHome: () => "/app", run: (...a) => ran.push(a), closeOverlay: (o) => closed.push(o), setShared() {} };
});
const cx = { focus_handle: () => ({ focus() {} }), spawn() {}, timer: { after() {} }, notify() {}, stop_propagation() {} };

test("while it reads: the card's facts, so the window isn't blank", () => {
  new ShellDetail(cx).render();
  for (const s of ["Start the dev server", "Go to agent", "Only the agent can stop it."])
    expect(stand.said).toContain(s);
  expect(stand.said.some((s) => /^Started by Margo's sub-agent Build piece 5 at \d+:\d\d, open 11h, wrote nothing yet\. It ran past its time limit\. Its sub-agent has finished\.$/.test(s))).toBe(true);
});

test("read: its whole command and the end of its output, as code", () => {
  const v = new ShellDetail(cx);
  v.d = { command: "npm run dev -- --port 3000", output: "ready in 3s\nlistening on 3000", more: true, bytes: 70_000, outputAt: NOW - 3 * 60_000, by: "Build piece 5" };
  v.render();
  expect(stand.texts).toEqual(["``````\nnpm run dev -- --port 3000\n``````", "``````\nready in 3s\nlistening on 3000\n``````"]);
  expect(stand.said).toContain("Its last lines, 68 KB, written 3m ago");
});

test("no output yet, and a command no transcript has", () => {
  const v = new ShellDetail(cx);
  v.d = { command: null, output: "", more: false, bytes: 0, outputAt: null, by: null };
  v.render();
  expect(stand.said).toContain("It hasn't written anything yet.");
  expect(stand.said).toContain("Its command isn't in a transcript Emergence can read.");
  expect(stand.texts).toEqual([]);
});

test("it ended, or couldn't be read: says so", () => {
  const v = new ShellDetail(cx);
  v.err = { code: "gone", message: "This shell has ended." };
  v.render();
  expect(stand.said).toContain("This shell has ended.");
});

test("Enter goes to its agent; Esc closes", () => {
  const v = new ShellDetail(cx);
  v.key({ key: "enter" }, cx);
  expect(ran).toEqual([["agent.focus", { terminal: "t9x" }]]);
  v.key({ key: "escape" }, cx);
  expect(closed.length).toBe(2); // Enter's went (dismiss) and Esc's
});

// The live loop, run to its end: answers is what each read gets (subagents.py's JSON), in order.
async function live(answers) {
  const asked = [], loops = [];
  stand.herdr.exec = async (_py, args) => { asked.push(JSON.parse(args[3])); return { code: 0, stdout: JSON.stringify(answers[asked.length - 1] ?? answers.at(-1)) }; };
  const v = new ShellDetail({ ...cx, spawn: (f) => loops.push(f) });
  let scrolls = 0;
  v.scroll = { scroll_to_item: () => scrolls++ };
  await loops[0]({ sleep: async () => {}, notify() {} });
  return { v, asked, scrolls: () => scrolls };
}
const READ = { id: "bdev1", command: "npm run dev", by: null, output: "ready", more: false, bytes: 6, outputAt: null };
const REFRESH = { id: "bdev1", output: "ready", more: false, bytes: 6, outputAt: null };

test("refreshes leave the transcripts alone and keep the command; the end is scrolled to only when it wrote", async () => {
  const { v, asked, scrolls } = await live([{ shell: READ }, { shell: REFRESH }, { shell: { ...REFRESH, output: "ready\nGET /", bytes: 12 } },
    { error: { code: "gone", message: "This shell has ended." } }]);
  expect(asked.map((r) => r.command)).toEqual([undefined, false, false, false]);
  expect(v.d).toMatchObject({ command: "npm run dev", output: "ready\nGET /" });
  expect(scrolls()).toBe(2); // its first read, and when it wrote; never when nothing changed
  v.render();
  expect(stand.said).toContain("This shell has ended. What it wrote is below.");
  expect(stand.texts).toContain("``````\nready\nGET /\n``````"); // a crash's last lines stay
});

test("its agent went: three missed refreshes say it stopped updating, and what it showed stays", async () => {
  const { v } = await live([{ shell: READ }, { error: { code: "no-session", message: "Its agent's session isn't running any more." } }]);
  v.render();
  expect(stand.said).toContain("Stopped updating: Its agent's session isn't running any more.");
  expect(stand.texts).toContain("``````\nready\n``````");
});

test("a run of backticks in its output can't close the code block early", () => {
  const v = new ShellDetail(cx);
  v.d = { command: "echo", output: "a\n``````````\n# not a heading", more: false, bytes: 30, outputAt: null, by: null };
  v.render();
  expect(stand.texts[1]).toBe("```````````\na\n``````````\n# not a heading\n```````````");
});
