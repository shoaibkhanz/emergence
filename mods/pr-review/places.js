// Where the Git panel's clicks and half-written text belong: the tab, repo and PR a button was drawn on, and what a
// repo that doesn't show has parked.
import { TALK } from "./ui.js";

// Asked when a button or link is clicked: whether the tab it was drawn on still shows and, on Pull requests, the same
// repo and PR. If not, the click does nothing. (Changes' Try again is its worktree's, whatever Pull requests has.)
export function sameShows(view) {
  const { tab, cur: s } = view, n = s?.entry;
  return () => view.tab === tab && (tab !== "prs" || (view.cur === s && s?.entry === n));
}

// The same as the view's dropWork, for a repo that doesn't show (the boxes are another repo's): what's parked there. A review
// thread is on one PR, so its error stays.
export function dropParked(s) {
  const { draft, actError } = s.parked;
  s.parked = { composer: "", talk: "", tag: null, talkTag: null, draft: null, composeError: null, talkError: null,
    actError: actError?.thread === TALK.id ? null : actError };
  draft?.state.release();
}
