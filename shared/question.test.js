// What a waiting agent asks, read off its screen. The first four screens are real ones, caught on 2026-12-29 (Claude Code
// 2.1.358, pi 1.10.0 with its question example, omp); Codex's is written from memory, as its model couldn't be reached.
import { test, expect } from "bun:test";
import { answer, askOf, questionOf } from "./question.js";

const RULE = "─".repeat(110), DOTS = "╌".repeat(110);
const HOOKS = "What should happen to webhooks from card networks?";

test("Claude Code's question, not the prompt above it or a choice's description", () => {
  expect(questionOf(`❯ Ask me about "webhooks from card networks?" now
${RULE}
  Ask · Webhooks

  ${HOOKS}
  ❯ 1. Never limit them
       Is that safe?
    2. Give them their own, higher limit
       They get a separate limit.
    3. Type something else

  ↑/↓ to navigate · enter to select · esc to cancel
`)).toBe(HOOKS);
});

test("pi's question, not the call it also prints or its footer", () => {
  expect(questionOf(` question ${HOOKS}
   Options: 1. Never limit them, 2. Limit them like everything else

${RULE}
 ${HOOKS}

> 1. Never limit them
  2. Limit them like everything else

 ↑↓ navigate • Enter to select • Esc to cancel
${RULE}
/code/payments
↑4 ↓126 W19k $0.098 (sub) 1.9%/1.0M (auto)
`)).toBe(HOOKS);
});

test("omp's question, in a box with round marks", () => {
  const box = (s) => `│ ${s.padEnd(106)} │`;
  expect(questionOf([`╭─ Ask ${"─".repeat(102)}╮`, box(HOOKS), box("❯ ○ Never limit them"), box("  ○ Limit them like everything else"),
    box("  ○ Other: type your own"), box(""), box("  Submit"), `╰${"─".repeat(108)}╯`, "", " Asking about webhooks", "", RULE, "❯", "", "  46s   Opus 5.5", "● ready"].join("\n"))).toBe(HOOKS);
});

test("Claude Code's permission: what it wants to do, as \"Do you want to proceed?\" says nothing alone", () => {
  expect(questionOf(`${RULE}
 Bash command
 Delete the old build

${DOTS}
 rm -rf dist
${DOTS}

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to /code/payments/some/long/path/that/wraps/onto/the/next/line from this
      project
   3. No

 tab to amend · esc to cancel
`)).toBe("Allow this? rm -rf dist");
});

test("Codex's approval: the command, which it prints under the question", () => {
  expect(questionOf(`
  Would you like to run the following command?

  Reason: it writes outside the folder

  $ touch /tmp/a

› 1. Yes, proceed (y)
  2. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`)).toBe("Allow this? touch /tmp/a");
});

test("every line of what it wants to run is in the question, so another command is never taken for it", () => {
  const codex = (cmd) => askOf(`\n  Would you like to run the following command?\n\n  $ ${cmd}\n\n› 1. Yes, proceed (y)\n  2. No\n`);
  expect(codex("cd /tmp/build &&\n    rm -rf ~/code").text).toBe("Allow this? cd /tmp/build && ↵ rm -rf ~/code");
  const claude = (cmd, over = `${RULE}\n Bash command\n\n${DOTS}\n`) => askOf(`${over} ${cmd}\n${DOTS}\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`);
  expect(claude("rm -rf ~/code\n\n echo done")).toEqual({ text: "Allow this? rm -rf ~/code ↵ echo done", at: 0, allow: true, choices: [{ n: 0, label: "Yes" }, { n: 1, label: "No" }] });
  expect(claude("rm -rf ~/code\n ──────\n echo done").text).toBe("Allow this? rm -rf ~/code ↵ ────── ↵ echo done"); // a line it draws isn't the edge
  expect(askOf(`${RULE}\n Bash command\n\n   bun add x\n   Add it\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`).text).toBe("Allow this? bun add x ↵ Add it");
  expect(claude("echo done", "").choices).toEqual([]); // its start has scrolled off the screen: answered in its terminal
});

test("a question that names its subject is left as it is", () => {
  expect(questionOf(`${RULE}\n Do you want to make this edit to address.ts?\n ❯ 1. Yes\n   2. No\n`)).toBe("Do you want to make this edit to address.ts?");
});

test("a question that wrapped is put back together, without the sentence before it", () => {
  const first = "Card networks retry for a day when a webhook is refused, which would hide a real outage, so what should we";
  expect(questionOf(`${RULE}\nOne decision is yours:\n${first}\ndo with them?\n\n  1. Never limit them\n  2. Limit them\n`)).toBe(`${first} do with them?`);
});

test("no question: an old list further up, a list with no question, plain text, nothing", () => {
  const old = `Which one?\n  1. This\n  2. That\n${"Then it worked on.\n".repeat(12)}`;
  for (const screen of [old, "It does two things:\n  1. Reads\n  2. Writes\n", "Working on it.", "", undefined]) expect(questionOf(screen)).toBeNull();
});

const list = (at, labels = ["Never limit them", "Give them their own limit", "Limit them"], q = HOOKS) => `${RULE}\n ${q}\n${labels.map((l, i) => `${i === at ? "❯" : " "} ${i + 1}. ${l}`).join("\n")}\n`;

test("the choices, without one you'd type yourself, and a wrapped one whole", () => {
  expect(askOf(list(1, ["Never", "Always", "Type something else"]))).toEqual({ text: HOOKS, at: 1, choices: [{ n: 0, label: "Never" }, { n: 1, label: "Always" }] });
  const long = "Yes, and always allow access to /code/payments/some/long/path/that/wraps/onto/the/next/line/from this";
  expect(askOf(`${RULE}\n Do you want to make this edit to a.ts?\n ❯ 1. Yes\n   2. ${long}\n      project\n   3. No\n`).choices.map((c) => c.label)).toEqual(["Yes", `${long} project`, "No"]);
});

test("round marks can be picked too; boxes you tick several of can't, nor a list with no pointer", () => {
  const omp = `╭─ Ask ${"─".repeat(60)}╮\n│ ${HOOKS}\n│   ○ Never\n│ ❯ ○ Always\n│   ○ Other: type your own\n│   Submit\n`;
  expect(askOf(omp)).toEqual({ text: HOOKS, at: 1, choices: [{ n: 0, label: "Never" }, { n: 1, label: "Always" }] });
  expect(askOf(list(0, ["[ ] Never", "[x] Always"])).choices).toEqual([]);
  expect(askOf(list(-1)).choices).toEqual([]);
});

// An agent's terminal: its pointer moves with the keys, unless keys are lost (deaf) or doubled (twice).
function agent({ at = 0, deaf = false, twice = false, after = null } = {}) {
  const pressed = [];
  const hc = async ([verb, , ...keys]) => {
    if (verb === "read") return { code: 0, stdout: after && pressed.length ? after : list(at) };
    pressed.push(...keys);
    if (!deaf) for (const k of keys) at += { down: 1, up: -1 }[k] * (twice ? 2 : 1) || 0;
    return { code: 0, stdout: "" };
  };
  return { hc, sleep: async () => {}, pressed };
}

test("answering moves the agent's own pointer, then presses Enter", async () => {
  const down = agent(), up = agent({ at: 2 }), here = agent({ at: 1 });
  expect([await answer(down, "t1", askOf(list(0)), 2), down.pressed]).toEqual(["sent", ["down", "down", "enter"]]);
  expect([await answer(up, "t1", askOf(list(2)), 0), up.pressed]).toEqual(["sent", ["up", "up", "enter"]]);
  expect([await answer(here, "t1", askOf(list(0)), 1), here.pressed]).toEqual(["sent", ["enter"]]); // someone moved it since
});

test("Enter is never pressed on a line you didn't pick, or on another question", async () => {
  const ask = askOf(list(0)), other = agent();
  for (const odd of [{ deaf: true }, { twice: true }]) { const a = agent(odd); expect([await answer(a, "t1", ask, 1), a.pressed]).toEqual(["failed", ["down"]]); }
  const next = agent({ after: list(1, undefined, "Delete the table?") });
  expect([await answer(next, "t1", ask, 1), next.pressed]).toEqual(["changed", ["down"]]);
  expect([await answer(other, "t1", askOf(list(0, ["Never limit them", "Something new", "Limit them"])), 1), other.pressed]).toEqual(["changed", []]);
  expect(await answer({ hc: async () => { throw new Error("gone"); }, sleep: async () => {} }, "t1", ask, 1)).toBe("failed");
});
