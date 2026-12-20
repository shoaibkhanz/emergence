import { test, expect } from "bun:test";
import { tilde } from "./tilde.js";

test("tilde: home and what's in it start with ~; another folder whose name only starts the same doesn't", () => {
  for (const [path, shown] of [["/Users/me", "~"], ["/Users/me/code/x", "~/code/x"], ["/Users/me2/code", "/Users/me2/code"], ["/srv/api", "/srv/api"]]) {
    expect(tilde(path, "/Users/me")).toBe(shown);
  }
});

test("tilde: no path is empty, and with no home (another machine's) a path stays as it is", () => {
  for (const none of [null, undefined, ""]) expect(tilde(none, "/Users/me")).toBe("");
  for (const home of [null, undefined, ""]) expect(tilde("/Users/me/x", home)).toBe("/Users/me/x");
});
