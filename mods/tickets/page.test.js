// How much room a ticket's page gets, and what a drag may do to it.
import { expect, test } from "bun:test";
import "../stand-ins.js";
const { pageSizes } = await import("./page.js");

test("half and a bit of a panel, a set width in a roomy one, and more than half of a narrow panel's height", () => {
  expect(pageSizes({}, 1000, 800).w).toBe(560);
  expect(pageSizes({}, 1650, 900).w).toBe(480);
  expect(pageSizes({}, 500, 846).h).toBe(480);
});
test("a drag always leaves the board and the page room, however the window changes later", () => {
  expect([pageSizes({ w: 5000 }, 1000, 800).w, pageSizes({ w: 10 }, 1000, 800).w]).toEqual([710, 340]);
  expect([pageSizes({ h: 5000 }, 500, 800).h, pageSizes({ h: 10 }, 500, 800).h]).toEqual([594, 160]);
  expect(pageSizes({ w: "x", h: null }, 1000, 800)).toEqual(pageSizes({}, 1000, 800)); // junk kept by something else
});
