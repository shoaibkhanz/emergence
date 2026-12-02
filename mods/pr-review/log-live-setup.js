// What the Git log tab's tests share (log-tab.test.js, log-live.test.js), on top of tabs-setup.js: something
// half-written in Pull requests, and every key. Not a test.
import { expect } from "bun:test";
import { view } from "./changes-setup.js";
import { byId } from "../sidebar-setup.js";
import { ONE_COMMIT, go, draw, show, press, pick } from "./tabs-setup.js";

export const KEYS = [["enter"], ["enter", { platform: true }], ["up"], ["down"], ["left"], ["right"], ["a"], ["f"], ["/"], ["["], ["]"],
  ["f", { platform: true }], ["\\", { platform: true }], ["escape"], ["escape"], ["escape"], ["escape"]];

// PR 7, with a line comment, a Conversation comment, a selected line, and a reply or an edit (as tabs-third.test.js has).
const note = { id: "c1", databaseId: 1, body: "Why?", author: { login: "ann" }, createdAt: "2026-12-01T10:00:00Z", viewerCanUpdate: true };
const THREAD = { "api graphql": { data: { repository: { pullRequest: { headRefOid: "head", body: "", createdAt: note.createdAt, author: note.author,
  comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [{ id: "t1", path: "a.js", diffSide: "RIGHT", line: 2, comments: { nodes: [note] } }] } } } } } };
// `button` opens the reply ("reply-t1") or the edit ("edit-1"). Returns what's kept, and how it is now.
export async function writing(button, more) {
  await go({ gh: { ...ONE_COMMIT, ...THREAD }, ...more });
  await press("rail-1");
  view.diffH = 2000;
  await press(button);
  view.draft.state.set_value("half a draft");
  view.composer.set_value("half a comment");
  view.talkBox.set_value("half a note");
  Object.assign(view, { tag: "nit", talkTag: "major" });
  view.cur.sel = { fi: 0, anchor: 1, focus: 2 };
  await show();
  const { draft, cur } = view;
  const kept = () => { const d = cur.diffs.get(7); return structuredClone([view.cur === cur, view.draft === draft, draft.state.value(), cur.entry, cur.level, cur.sel, cur.state, cur.cursor, cur.parked,
    d.fi, d.view, d.pane, d.commit, view.tag, view.talkTag, view.finding, view.railOpen, view.confirm, [view.composer, view.talkBox, view.findQ, view.search].map((box) => [box.value(), box.log.length])]); };
  return [kept, kept()];
}
// Everything's still drawn on Pull requests, once it's back.
export async function isBack(kept, was, button) {
  await pick("prs");
  expect(kept()).toEqual(was);
  expect(["composer", "compose-post", "r-0-1", button.startsWith("reply") ? "reply-send-t1" : "edit-save-1"].filter((id) => !byId(draw(), id))).toEqual([]);
}
