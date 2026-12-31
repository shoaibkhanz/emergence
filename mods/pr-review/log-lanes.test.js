import { createHash } from "node:crypto";
import { test, expect } from "bun:test";
import { LINE_PARENTS, LINE_ROWS, lanes, overLimit, withUncommitted } from "./log-lib.js";

// What lanes() keeps when there are more lanes than it shows. log-lib.test.js checks every parent link with room for
// every lane; here, a drawing with few places must be that same drawing with its further lanes put together.

const ALL = 100000; // room for every lane in these tests
const c = (oid, ...parents) => ({ oid, parents });
const many = (count, name) => Array.from({ length: count }, (_, i) => name(i));
const pieceCount = (drawn) => drawn.reduce((sum, { pieces }) => sum + pieces.length, 0);
const widest = (drawn) => Math.max(...drawn.map(({ pieces }) => pieces.length));

function random(seed) {
  let state = seed;
  return (n) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * n); };
}

// Up to 60 commits and 3 uncommitted rows, often over many lanes: merges, several roots, missing and repeated parents.
function history(pick) {
  const size = 1 + pick(60);
  const reach = 1 + pick(size); // how far down a parent can be: a long reach ends at the last commit, so lanes pile up
  const parentOf = (i) => (i === size - 1 || pick(8) === 0 ? `gone${pick(5)}` : `n${Math.min(size - 1, i + 1 + pick(reach))}`);
  const commits = many(size, (i) => c(`n${i}`, ...many([0, 1, 1, 1, 1, 2, 2, 3, 6][pick(9)], () => parentOf(i))));
  const worktrees = many(pick(4), (i) => ({ path: `/${i}`, head: pick(5) === 0 ? "gone0" : `n${pick(size)}`, files: 1 }));
  return { rows: withUncommitted(commits, worktrees), mainTip: [null, "gone0", `n${pick(size)}`, `n${pick(size)}`][pick(4)] };
}

// The full drawing, with every lane after the last place put at that place, and a row's identical pieces made one.
function fold(drawn, shown) {
  const place = (lane) => Math.min(lane, shown - 1);
  return drawn.map(({ at, pieces }) => ({
    at: place(at),
    pieces: new Set(pieces.map(([part, from, to]) => [part, place(from), place(to)].join(" "))),
    more: at >= shown,
  }));
}
function expectFolded(rows, mainTip, shown) {
  const drawn = lanes(rows, mainTip, { shown });
  const sets = drawn.map(({ at, pieces, more }) => ({ at, pieces: new Set(pieces.map((piece) => piece.join(" "))), more }));
  expect(sets).toEqual(fold(lanes(rows, mainTip, { shown: ALL }), shown));
  drawn.forEach(({ pieces }, i) => expect(pieces.length).toBe(sets[i].pieces.size)); // none twice
  return drawn;
}

// Every line that goes out of a row comes into the next one, and no other does (with no missing parents).
const joins = (drawn) => drawn.slice(1).every((row, i) => {
  const out = new Set(drawn[i].pieces.filter(([part]) => part !== "top").map(([, , to]) => to));
  const into = new Set(row.pieces.filter(([part]) => part !== "bottom").map(([, from]) => from));
  return out.size === into.size && [...out].every((x) => into.has(x));
});

// `count` branches from one commit, newest first. Each needs a lane of its own.
const star = (count) => [...many(count, (i) => c(`b${i}`, "root")), c("root")];

test("lanes: 500 made-up histories are drawn exactly as before there was a limit, with room for every lane", () => {
  const pick = random(20261201);
  const hash = createHash("sha256");
  let most = 0;
  for (let n = 0; n < 500; n++) {
    const { rows, mainTip } = history(pick);
    const drawn = lanes(rows, mainTip, { shown: ALL });
    expect(drawn.every(({ more }) => more === false)).toBe(true);
    most = Math.max(most, ...drawn.map(({ at }) => at));
    hash.update(JSON.stringify(drawn.map(({ at, pieces }) => [at, pieces])));
  }
  expect(most).toBeGreaterThan(20);
  // Made with the lanes() of d228a4f. A change here means the tree itself changed.
  expect(hash.digest("hex")).toBe("152faa258f427addfb6494030bb49b324b4a1e05b913a3006b96e36dbd7942c5");
});

test("lanes: few places give the same drawing, with further lanes at the last place and no piece twice", () => {
  const pick = random(7);
  let folded = 0;
  for (let n = 0; n < 1000; n++) {
    const { rows, mainTip } = history(pick);
    const drawn = expectFolded(rows, mainTip, [2, 3, 8, 8][n % 4]);
    folded += Number(drawn.some(({ more }) => more));
  }
  expect(folded).toBeGreaterThan(300);
});

test("lanes: eight lanes fit, and the ninth is drawn at the eighth's place", () => {
  const eight = lanes(star(8), null);
  expect(eight.map(({ at, more }) => [at, more])).toEqual([...many(8, (i) => [i, false]), [0, false]]);
  expect(eight).toEqual(lanes(star(8), null, { shown: ALL }));

  const nine = expectFolded(star(9), null, 8);
  expect(nine.map(({ at, more }) => [at, more])).toEqual([...many(8, (i) => [i, false]), [7, true], [0, false]]);
  expect(nine[8].pieces).toEqual([...many(8, (i) => ["all", i, i]), ["bottom", 7, 7]]); // a real lane passes its dot
  expect(nine[9].pieces).toEqual(many(8, (i) => ["top", i, 0])); // lanes 7 and 8 come in as one piece
  expect(joins(nine)).toBe(true);
});

test("lanes: a line between two further lanes stays, and the last place has one only while a lane needs it", () => {
  // Lanes 0 and 1 are a and b. The merge in lane 2 goes to lanes 2 and 3, and both are drawn at place 1.
  const rows = [c("a", "r"), c("b", "r"), c("m", "p", "q"), c("p"), c("q"), c("r")];
  const drawn = expectFolded(rows, null, 2);
  expect(drawn[2]).toEqual({ at: 1, pieces: [["all", 0, 0], ["all", 1, 1], ["bottom", 1, 1]], more: true });
  expect(drawn[3]).toEqual({ at: 1, pieces: [["all", 0, 0], ["all", 1, 1], ["top", 1, 1]], more: true });
  expect(drawn[5]).toEqual({ at: 0, pieces: [["top", 0, 0], ["top", 1, 0]], more: false });
  expect(joins(drawn)).toBe(true);
  const ended = lanes([c("x", "a", "b", "d"), c("d"), c("b"), c("a")], null, { shown: 2 });
  expect(ended.map(({ pieces }) => pieces)).toEqual([
    [["bottom", 0, 0], ["bottom", 0, 1]], [["all", 0, 0], ["all", 1, 1], ["top", 1, 1]], [["all", 0, 0], ["top", 1, 1]], [["top", 0, 0]],
  ]);
});

test("lanes: lane 0 stays the default branch's with 200 lanes, and a row has a few pieces at most", () => {
  const rows = many(2000, (i) => c(`n${i}`, ...(i + 200 < 2000 ? [`n${i + 200}`] : [])));
  const drawn = expectFolded(rows, "n150", 8);
  expect(drawn.flatMap(({ at }, i) => (at === 0 ? [i] : []))).toEqual(many(10, (i) => 150 + 200 * i));
  expect(drawn.filter(({ more }) => more).length).toBeGreaterThan(1500);
  expect(widest(drawn)).toBeLessThanOrEqual(3 * 8);
  expect(joins(drawn)).toBe(true);
});

test("lanes: only a commit's first 64 different parents get lines", () => {
  const parents = many(1000, (i) => `p${i}`);
  const cut = [c("m", ...parents.slice(0, 64)), ...parents.map((oid) => c(oid))];
  const all = [c("m", "p0", "p0", ...parents), ...parents.map((oid) => c(oid))]; // a repeated parent counts once
  expect(lanes(all, null, { shown: ALL })).toEqual(lanes(cut, null, { shown: ALL }));
  expect(lanes(all, null, { shown: ALL })[0].pieces).toEqual(many(64, (i) => ["bottom", 0, i]));
  const drawn = expectFolded(all, null, 8);
  expect(drawn[0].pieces).toEqual(many(8, (i) => ["bottom", 0, i]));
  expect(drawn.slice(1, 65).map(({ at, more }) => [at, more])).toEqual(many(64, (i) => [Math.min(i, 7), i > 7]));
  expect(drawn.slice(65).every(({ at, pieces }) => at === 0 && pieces.length === 0)).toBe(true); // no line is made up
  expect(all[0].parents.length).toBe(1002);
  expect(joins(drawn)).toBe(true);
});

test("lanes: a commit with 20,000 missing parents has short lines only, and the next row isn't affected", () => {
  const drawn = expectFolded([c("a", "z"), c("m", ...many(20000, (i) => `gone${i}`)), c("b"), c("z")], null, 8);
  expect(drawn.map(({ at }) => at)).toEqual([0, 1, 1, 0]);
  expect(drawn[1].pieces).toEqual([["all", 0, 0], ...many(7, (i) => ["bottom", 1, i + 1])]);
  expect(drawn[2].pieces).toEqual([["all", 0, 0]]);
});

test("lanes: `shown` must be a whole number of at least 2, with or without lines", () => {
  for (const shown of [1, 0, -8, 2.5, NaN, Infinity, "8", null, {}]) {
    expect(() => lanes([c("a")], null, { shown })).toThrow(RangeError);
    expect(() => lanes([c("a")], null, { lines: false, shown })).toThrow(RangeError);
  }
  expect(lanes([c("a")], null, { shown: 2 })).toEqual([{ at: 0, pieces: [], more: false }]);
  expect(lanes([c("a")], null, { shown: undefined })).toEqual(lanes([c("a")], null));
});

test("lanes: the time and the pieces grow with the rows, not with the lanes that are open", () => {
  // Half the rows each hold a lane open. Each of the rest needs two free lanes: the lowest, and one past all of those.
  const busy = (half) => [
    c("first", "x"), ...many(half, (i) => c(`b${i}`, "root")), c("x"),
    ...many(half, (i) => c(`m${i}`, `gone${i}`, `also${i}`)), c("root"),
  ];
  const started = process.cpuUsage(); // its own processor time: a busy machine doesn't add to it
  const [small, large] = [lanes(busy(15000), null), lanes(busy(30000), null)];
  expect(process.cpuUsage(started).user / 1000).toBeLessThan(1000);
  expect(pieceCount(large) / pieceCount(small)).toBeCloseTo(2, 1);
  expect(Math.max(widest(small), widest(large))).toBeLessThanOrEqual(3 * 8);
});

test("overLimit: over 5,000 rows or 10,000 parents in all, and the rows are checked first", () => {
  expect([LINE_ROWS, LINE_PARENTS]).toEqual([5000, 10000]);
  const rows = (count, ...parents) => many(count, (i) => c(`n${i}`, ...parents));
  expect([overLimit([]), overLimit(rows(5000, "a", "b")), overLimit(rows(1, ...many(10000, String)))]).toEqual([null, null, null]);
  expect([overLimit(rows(5001)), overLimit(rows(5001, "a", "b"))]).toEqual(["rows", "rows"]);
  expect([overLimit(rows(1, ...many(10001, String))), overLimit([...rows(5000 - 1, "a", "b"), c("z", "a", "b", "d")])]).toEqual(["parents", "parents"]);
});
