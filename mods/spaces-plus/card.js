// The card beside a row: draws what cardParts or unreadParts (git-hover.js) says, or spaceParts (space-card.js) for a
// space that isn't a Git repo, and nothing more. Pure, and not clickable:
// no id, tooltip, key handling or shortcut. Text that doesn't fit is cut with an ellipsis, but "1 to push" never is.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { CARD_W } from "./lib.js";

const LINE = 22, ICON = 14, GAP = 8, PUSH_ICON = 12;

const icon = (name, color, size = ICON) => svg(`mods/spaces-plus/${name}.svg`).size(size).flex_none().text_color(color);
const text = (s, color) => div().flex_1().min_w(0).truncate().line_height(`${LINE}px`).text_color(color).child(String(s));
const label = (s, color) => div().flex_none().whitespace_nowrap().line_height(`${LINE}px`).text_color(color).child(s);
const line = (picture, words) => h_flex().h(LINE).flex_none().gap(GAP).items_center().child(picture).child(words);

// "1 to push" wins over "2 to pull"; neither is drawn at 0.
function tail(parts, t) {
  if (parts.push > 0) return h_flex().flex_none().gap(4).items_center().child(icon("arrow-up", t.ansi2, PUSH_ICON)).child(label(`${parts.push} to push`, t.foreground));
  return parts.pull > 0 ? label(`${parts.pull} to pull`, t.muted) : null;
}

const branch = (parts, t) => {
  const row = line(icon("git-branch", t.dim), text(parts.branch, t.foreground));
  const end = tail(parts, t);
  return end ? row.child(end) : row;
};

// A files or main line: a problem is red with a warning triangle, a todo is foreground, anything else is quiet.
function status(part, calm, t) {
  const color = part.kind === "problem" ? t.blocked : part.kind === "todo" ? t.foreground : t.muted;
  return line(icon(part.kind === "problem" ? "triangle-alert" : calm, color), text(part.text, color));
}

const latest = (part, t, logo) => line(part.kind === "task" ? logo ?? icon("bot", t.dim) : icon("git-commit-horizontal", t.dim), text(part.text, t.dim));

// `logo` is the working agent's logo, already drawn at 14 px; a task without one gets a bot. A space's card (spaceParts)
// has its folder where the branch goes, its agents, and its note last.
export function card(parts, t, logo = null) {
  const lines = [
    "folder" in parts ? line(icon("folder", t.dim), text(parts.folder, t.foreground)) : branch(parts, t),
    parts.agents && line(icon("bot", t.dim), text(parts.agents, t.foreground)),
    parts.files && status(parts.files, "pencil", t),
    parts.main && status(parts.main, "git-merge", t),
    parts.latest && latest(parts.latest, t, logo),
    parts.note && status(parts.note, "folder-git-2", t),
  ].filter(Boolean);
  return v_flex().w(CARD_W).flex_none().px(12).py(8).bg(t.raised).border_1().border_color(t.border).rounded(10).shadow_lg().text_size(12).children(lines);
}
