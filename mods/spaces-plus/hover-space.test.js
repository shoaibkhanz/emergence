// The card of a space that isn't a Git repo (notes, in hover-setup.js): it opens at the open wait and reads nothing.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { LIMIT, OPEN_AFTER, arrive, booked, card, cx, draw, key, open, pass, reads, view, world, start, stop } from "./hover-setup.js";

beforeEach(async () => { await start(); stand.herdr.home = () => "/r"; });
afterEach(stop);

test("a plain folder's card opens once the open wait is up, with no Git command, and closes as a Git card does", async () => {
  arrive("notes");
  await pass(OPEN_AFTER - 1);
  draw();
  expect(card()).toBe(null);
  await pass(1);
  draw();
  expect([card(), booked(), world.execs]).toEqual([["~/notes", "Not a Git repo"], [LIMIT], []]);
  await pass(LIMIT);
  draw();
  expect([card(), world.execs]).toEqual([null, []]);
});

test("its agents, most urgent first, and the most urgent one's task; other spaces' agents aren't counted", async () => {
  const agent = (status, space, title) => ({ status, space, title, pane: `p-${title}`, tab: `t-${space}`, program: { name: "Claude Code", key: "claude" } });
  world.crew = [agent("working", "notes", "Fix the tax"), agent("blocked", "notes", "Add a search"), agent("blocked", "shop", "Elsewhere")];
  await open("notes");
  expect([card(), world.execs]).toEqual([["~/notes", "1 needs you · 1 working", "Add a search", "Not a Git repo"], []]);
});

test("no 'Not a Git repo' while Git's answer isn't known: couldn't ask, or not asked yet", async () => {
  view.unsure.add(key("/r/notes"));
  draw();
  await open("notes");
  expect(card()).toEqual(["~/notes"]);
  view.unsure.clear();
  delete view.git[key("/r/notes")];
  draw();
  expect(card()).toEqual(["~/notes"]);
  expect(world.execs).toEqual([]);
});

test("no 'Not a Git repo' while Git is asked again about a place it couldn't answer for", async () => {
  view.unsure.add(key("/r/notes"));
  stand.herdr.exec = () => new Promise(() => {});
  view.check(key("/r/notes"), cx);
  draw();
  await open("notes");
  expect(card()).toEqual(["~/notes"]);
});

test("from the plain card to a Git row: that row reads and opens as before", async () => {
  await open("notes");
  await open("shop");
  expect([reads(), card()]).toEqual([["/r/shop"], ["on-/r/shop", "1 to push", "Nothing to commit", "last in /r/shop, 1h ago"]]);
});
