import { test, expect } from "bun:test";
import { parseTop } from "./top-mem.js";

test("parseTop: each process's footprint in KB, past top's own summary; units, and the marks of a change", () => {
  const top = `Processes: 841 total, 6 running, 835 sleeping, 5937 threads
2026/12/20 09:48:02
PhysMem: 15G used (2405M wired, 6280M compressor), 103M unused.

PID    MEM
97826  15M
95041  2832K
412    2.1G+
7*     512K-
9      0B
`;
  expect([...parseTop(top)]).toEqual([[97826, 15 * 1024], [95041, 2832], [412, Math.round(2.1 * 1024 ** 2)], [7, 512], [9, 0]]);
  expect(parseTop(null).size).toBe(0);
});
