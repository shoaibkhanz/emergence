import { test, expect } from "bun:test";
import { CO_AUTHORS, parseLog } from "./log-lib.js";

// Which agent a co-author is, and how much of its name is read to find out.

const commitWith = (coAuthors) => `${["a".repeat(40), "", "A", "", "", "", coAuthors, ""].join("\0")}\0`;
const agentsOf = (coAuthors) => parseLog(commitWith(coAuthors))[0].agents;

test("an agent's name: the hard ones, each with the answer it had when the whole name was read", () => {
  const same = {
    OpenCode: ["OpenCode <x@y>", "OPENCODE", "opencode-2", "OpenCode\u{1f600}", "OpenCode\ud800", "OpenCode\udc00x", "OpenCodeⒶ", "﻿OpenCode　x"],
    Claude: ["cLAUDE @x", "Claude﻿x", "Claude @", "Claude\u0085x", "Claude x@y", "\t Claude. <x@y>", "Claude<@"],
    Amp: ["AMP", "Amp​x"],
    omp: ["OMP", "omp @x"],
    pi: ["pi", "Pi", "pI", "PI", " Pi﻿", " pi <Pi Jones>", "pi<"],
    none: [
      "OpenCodeX", "OpenCode9", "OpenCode_", "opencodeopencode", "OpenCodé", "OpenCodeİ", "OpenCode\u{10400}", "OpenCodeⅧ", "OpenCodİ", "\ud800OpenCode",
      "ClaudeK", "ClaudeΣ", "Claudėx", "AmpÉ", "claude@x", "claude.@x y", "@claude", "x Claude", "-Claude", "\u0085Claude", "<Claude", " ", "﻿", "İ", "\ud800",
      "Pi Jones", "pi 2", "pi-agent", "pi.", "Pí", "pi\u0085", "pi​", "pi\u{1f600}", "pi\ud800", "pİ", "Pİ", "pı", "pi̇", "piİ", "pi @x", "pi x",
    ],
  };
  for (const [agent, values] of Object.entries(same)) {
    for (const value of values) expect([value, agentsOf(value)]).toEqual([value, agent === "none" ? [] : [agent]]);
  }
});

// How many characters `work` puts into lower case, and how many the patterns with letter classes (the "u" ones) match.
// Like the split counts in log-read.test.js, that doesn't depend on how fast this computer is.
function count(work) {
  const { toLowerCase } = String.prototype;
  const { exec } = RegExp.prototype;
  let lowered = 0, matched = 0;
  try {
    String.prototype.toLowerCase = function () {
      lowered += this.length;
      return toLowerCase.call(this);
    };
    RegExp.prototype.exec = function (text) {
      const found = exec.call(this, text);
      if (this.unicode) matched += found?.[0].length ?? 0;
      return found;
    };
    work();
  } finally {
    String.prototype.toLowerCase = toLowerCase;
    RegExp.prototype.exec = exec;
  }
  return { lowered, matched };
}

test.each([
  ["one value of 2,795,000 U+0130", 1, "İ".repeat(2795000)],
  ["20,000 values of 138 U+0130", CO_AUTHORS, "İ".repeat(138)],
  ["one long value with no space", 1, "a".repeat(2795000)],
])("an agent's name: only 9 characters of each are put into lower case and matched: %s", (_, values, value) => {
  let agents;
  const work = count(() => { agents = agentsOf(Array(values).fill(value).join("\x1d")); });
  expect(agents).toEqual([]);
  // One more than the longest agent's name, OpenCode. If a longer one is added, this changes too.
  expect(work).toEqual({ lowered: 9 * values, matched: 9 * values });
});
