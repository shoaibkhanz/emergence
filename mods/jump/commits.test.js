// ⌘E's c: (commits.js), on the Git log's own command and parser (log-format.js, a copy of shared/'s).
import { test, expect } from "bun:test";
import { LOG_FORMAT, logArgs, parseLog } from "./log-format.js";

const BLANK = { refs: [], author: null, agent: false, since: null, path: null, text: "" };
const ID = (n) => n.toString(16).padStart(40, "0");
// One commit as `git log -z --format=<LOG_FORMAT>` prints it.
export const record = (n, subject, { author = "ann", at = "2026-12-01T10:00:00Z", refs = "" } = {}) =>
  `${[ID(n), "", author, at, at, refs, "", subject].join("\0")}\0`;

test("log-format: jump's copy builds the Git log's command and reads its output", () => {
  const { args } = logArgs(BLANK, 1000);
  expect(["--max-count=1001", "--topo-order", "--branches", `--format=${LOG_FORMAT}`].every((a) => args.includes(a))).toBe(true);
  expect(parseLog(record(1, "Fix the tax")).map((c) => [c.oid, c.subject])).toEqual([[ID(1), "Fix the tax"]]);
});
