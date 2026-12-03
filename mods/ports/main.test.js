// The System popup's port chip (shared "ports.open") with the sidebar open or hidden. Ports' real init(), draws and
// 250 ms timer, with stand-ins for Herdr's modules (mods/stand-ins.js). As in Herdr, a hidden Ports isn't drawn.
import { describe, test, expect, beforeEach } from "bun:test";
import { stand } from "../stand-ins.js";
import { live, SECTIONS, tick } from "../sidebar-setup.js";

let s, hidden, opened; // hidden: what layout() says. opened: each card's mod and port
const { rows } = SECTIONS.ports.has, KEY = rows[0].key, CARD = ["port-card", KEY];
const start = async (saved, has) => {
  s = await live("ports", { saved, has });
  opened = [];
  const { layout } = stand.herdr;
  stand.herdr.layout = () => ({ ...layout(), children: layout().children.map((n) => (n.id === "sidebar" ? { ...n, hidden } : n)) });
  stand.herdr.openOverlay = (o) => opened.push([o.mod, o.props.server.key]);
};
const set = (key, value) => { s.state = { ...s.state, [key]: value }; };
const chip = (at = 1000, key = KEY) => set("ports.open", { key, at });
const check = () => s.cx.every(250);
const cards = () => { s.fire(); return opened; }; // once the timers booked so far have fired
beforeEach(async () => {
  hidden = true;
  await start({ "ports.open": { key: KEY, at: 900 } }); // one from before this copy loaded
});

describe("a port chip pressed in the System popup opens its card once", () => {
  test("with the sidebar hidden: 150 ms after the next check, with no redraw, command or keyboard move", () => {
    chip();
    check();
    expect(s.afters.map((t) => t.ms)).toEqual([150]);
    expect([cards(), s.ran, s.took, s.cx.notified]).toEqual([[CARD], [], [], 0]);
    for (let i = 0; i < 3; i++) check();
    s.draw();
    expect(cards()).toEqual([CARD]);
  });
  test("when the sidebar is hidden after the click, before a draw sees it or after", () => {
    for (const [at, seen] of [[1000, false], [1001, true]]) {
      hidden = false;
      chip(at);
      if (seen) s.draw();
      hidden = true;
      check();
      check();
    }
    expect(cards()).toEqual([CARD, CARD]);
  });
  test("when the sidebar is shown straight after the click, whether a check or a draw sees it first", () => {
    chip(1000);
    check();
    hidden = false;
    s.draw();
    expect(cards()).toEqual([CARD]);
    chip(1001);
    s.draw();
    hidden = true; // hidden again, or layout() is behind
    check();
    expect(cards()).toEqual([CARD, CARD]);
  });
  test("when layout() is behind: it waits for a check that knows it's hidden", () => {
    hidden = false;
    chip();
    check();
    expect(cards()).toEqual([]);
    hidden = true;
    check();
    check();
    expect(cards()).toEqual([CARD]);
  });
  test("when shared() is behind, even if it says the last request again, in a draw or a check", () => {
    const draw = () => { s.draw(); };
    let at = 1000;
    for (const [first, second] of [[check, draw], [draw, check], [check, check], [draw, draw]]) {
      const last = s.state["ports.open"];
      opened = [];
      first();
      second();
      expect(cards()).toEqual([]);
      chip(++at);
      first();
      set("ports.open", last);
      second();
      chip(at);
      second();
      first();
      expect(cards()).toEqual([CARD]);
    }
  });
  test("when the clock has been set back since the last one", () => {
    for (const at of [1000, 500]) { chip(at); check(); }
    expect(cards()).toEqual([CARD, CARD]);
  });
  test("with the sidebar open, where only a draw looks, as before", () => {
    hidden = false;
    chip();
    check();
    expect(cards()).toEqual([]);
    s.draw();
    expect(cards()).toEqual([CARD]);
  });
  test("with Ports folded and the sidebar hidden, and it stays folded", () => {
    set("sidebar.folds", { ports: true });
    chip();
    check();
    expect([cards(), s.folds()]).toEqual([[CARD], []]);
  });
  test("when its agent has gone since Ports last looked: the card is named by what's left", () => {
    let who;
    stand.herdr.openOverlay = (o) => { who = o.props.who; };
    s.view.rows = [{ ...rows[0], owner: { kind: "sure", address: "t9" } }];
    chip();
    check();
    s.fire();
    expect(who).toMatchObject({ label: "t9", task: "", agent: false, address: "t9", program: null });
  });
});

describe("a port chip opens nothing", () => {
  test("from before this copy loaded, hidden or shown", () => {
    check();
    hidden = false;
    s.draw();
    expect(cards()).toEqual([]);
  });
  test("for a port with no row, nor later when it has one", () => {
    chip(1000, "9:9");
    check();
    s.view.rows = [{ ...rows[0], key: "9:9" }];
    check();
    s.draw();
    expect(cards()).toEqual([]);
  });
  test("with Ports switched off while hidden (no draw has emptied its rows), nor once it's back on or shown", () => {
    set("sidebar.off", { ports: true });
    chip();
    check();
    expect(cards()).toEqual([]);
    set("sidebar.off", {});
    check();
    hidden = false;
    s.draw();
    expect(cards()).toEqual([]);
  });
});

// shared "ports.rows" outlives a copy, and a new one looks for no ports until the sidebar is shown.
test("loaded with the sidebar hidden, it takes back the last copy's chips until it has looked itself", async () => {
  await start({ "ports.rows": ["7:5173"] }, { rows: [] });
  stand.herdr.exec = async (cmd, args) => ({ code: 0, stderr: "", stdout: cmd === "ps" ? "    7     1 01:00 /usr/bin/node\n"
    : args.includes("cwd") ? "p7\nn/h/shop\n" : "p7\ncnode\nn127.0.0.1:5173\n" });
  const looked = async () => { s.cx.every(5000); await tick(); return [s.state["ports.rows"], s.view.rows.map((r) => r.key)]; };
  expect(await looked()).toEqual([[], []]);
  hidden = false;
  expect(await looked()).toEqual([["7:5173"], ["7:5173"]]);
});
