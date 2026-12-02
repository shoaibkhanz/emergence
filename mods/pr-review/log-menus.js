// The Git log's filters: the bar above the list, and its Branch, Author, Date and Path menus. Methods of PrReview, which
// log-view.js adds. Each filter is set with setLog (log-live.js), which reads again; a ref that's gone stays in the
// filter, so the read fails and says so, and the log never shows more than was asked for.
import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { BLANK } from "./log-live.js";
import { shown } from "./log-draw.js";
import { field, icon } from "./ui.js";

const MOST = 200; // items listed in a menu: typing narrows it
const DAY = 86400000;
const DATES = [["Today", 0], ["Last 7 days", 7], ["Last 30 days", 30], ["Last year", 365]];
const short = (ref) => ref.replace(/^refs\/(heads|remotes|tags)\//, "");
const folderName = (path) => path.split("/").filter(Boolean).pop() ?? path;
const pad = (n) => String(Math.abs(n)).padStart(2, "0");

// A time as ISO with this computer's time zone: local midnight for Today, else that many days before now.
export function sinceOf(days, now = Date.now()) {
  const d = new Date(days ? now - days * DAY : now);
  if (!days) d.setHours(0, 0, 0, 0);
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${off < 0 ? "-" : "+"}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

export const logMenus = {
  // Changes some of the filter, and closes the menu.
  logFilter(changes, cx) {
    this.logUi.menu = null;
    this.setLog({ filter: { ...this.log.filter, ...changes } }, cx);
  },

  logClear(cx) {
    Object.assign(this.logUi, { menu: null, goto: null, error: null });
    this.logUi.query.set_value("");
    this.setLog({ filter: BLANK }, cx);
  },

  logOpenMenu(name) {
    const lu = this.logUi;
    lu.searching = false;
    lu.menu = lu.menu === name ? null : name;
    if (!lu.menu) return;
    lu.menuQ.set_value(name === "path" ? this.log.filter.path ?? "" : "");
    if (name !== "date") lu.menuQ.focus();
    else this.handle.focus(); // it has no box, but takes the keyboard from the search box
  },

  // The bar: a button for each menu (saying what it's set to), the search box, Go to, and Clear filters.
  logBar(t, log) {
    const f = log.filter, lu = this.logUi, set = JSON.stringify(f) !== JSON.stringify(BLANK);
    const branch = f.refs.length === 1 ? shown(short(f.refs[0])) : f.refs.length ? `${f.refs.length} branches` : "Branch";
    const author = f.agent ? "With an agent" : f.author ? shown(f.author) : "Author";
    const btn = (name, iconName, text, on) => h_flex().id(`log-filter-${name}`).h(26).px(8).gap(6).flex_none().max_w(160).items_center().rounded(6).cursor_pointer()
      .text_size(12).bg(lu.menu === name ? t.selected : t.raised).text_color(on ? t.foreground : t.muted).hover((x) => x.bg(t.hover))
      .on_mouse_down("left", field).on_click((_e, cx) => { this.logOpenMenu(name); cx.notify(); })
      .child(icon(iconName).size(13).flex_none()).child(div().min_w(0).truncate().child(text)).child(icon("chevron-down").size(12).flex_none());
    return h_flex().flex_none().px(12).py(8).gap(6).items_center().flex_wrap().border_b(1).border_color(t.border)
      .child(btn("branch", "git-branch", branch, f.refs.length > 0))
      .child(btn("author", "user-round", author, Boolean(f.author || f.agent)))
      .child(btn("date", "calendar", f.since ? `Since ${f.since.slice(0, 10)}` : "Date", Boolean(f.since)))
      .child(btn("path", "file", f.path ? shown(f.path) : "Path", Boolean(f.path)))
      .child(h_flex().id("log-search").flex_1().min_w(120).h(26).px(8).gap(6).items_center().rounded(6).bg(t.background).border_1()
        .border_color(lu.searching ? t.accent : t.input).on_mouse_down("left", field)
        .child(icon("search").size(13).flex_none().text_color(t.dim))
        .child(Input.new(lu.query).id("log-query").flex_1().h_full().text_size(12)))
      .child(this.link(t, "log-goto", "Go to", (cx) => { lu.seq++; this.logSearch(cx); }))
      .when(set, (el) => el.child(this.link(t, "log-clear", "Clear filters", (cx) => this.logClear(cx))));
  },

  // The open menu's items: [{ group, text, detail, on, pick(cx) }], as many as MOST, matching what's typed.
  logItems(name, log) {
    const f = log.filter, typed = this.logUi.menuQ.value().toLowerCase(), data = log.data;
    const refItem = (group, ref, text, detail) => ({ group, text, detail, on: f.refs.includes(ref),
      pick: (cx) => this.logFilter({ refs: f.refs.includes(ref) ? f.refs.filter((r) => r !== ref) : [...f.refs, ref] }, cx) });
    const items = name === "branch" ? [
      // Unknown worktrees are left out: their HEAD could be another repo's. A detached one is its whole commit ID.
      ...(data.worktrees ?? []).filter(({ files, ref, head }) => files !== null && (ref || head))
        .map(({ path, ref, head, files }) => refItem("Worktrees", ref ?? head, folderName(path), `${ref ? short(ref) : "detached"} · ${files ? `${files} file${files === 1 ? "" : "s"}` : "No changes"}`)),
      ...[["branch", "Branches"], ["remote", "Remotes"], ["tag", "Tags"]].flatMap(([kind, group]) => (data.branches ?? [])
        .filter((b) => b.kind === kind).map((b) => refItem(group, b.ref, b.name))),
    ] : name === "author" ? [
      { group: "", text: "With an agent", on: f.agent, pick: (cx) => this.logFilter({ agent: !f.agent }, cx) },
      ...[...new Set(data.rows.filter((r) => !r.uncommitted).map((r) => r.author))]
        .map((a) => ({ group: "", text: a, on: f.author === a, pick: (cx) => this.logFilter({ author: f.author === a ? null : a }, cx) })),
    ] : name === "date" ? [{ text: "Any time", days: null }, ...DATES.map(([text, days]) => ({ text, days }))]
      .map(({ text, days }) => ({ group: "", text, on: false, pick: (cx) => this.logFilter({ since: days === null ? null : sinceOf(days) }, cx) }))
      : f.path ? [{ group: "", text: "Any path", on: false, pick: (cx) => this.logFilter({ path: null }, cx) }] : [];
    return (name === "date" || name === "path" ? items : items.filter(({ text }) => text.toLowerCase().includes(typed))).slice(0, MOST);
  },

  // Enter in a menu's box: Path and Author take what's typed (an author's matches part of a name), Branch the first item.
  logMenuEnter(cx) {
    const lu = this.logUi, typed = lu.menuQ.value(), log = this.log;
    if (!lu.menu || !log?.data) return;
    if (lu.menu === "path") this.logFilter({ path: typed || null }, cx);
    else if (lu.menu === "author" && typed) this.logFilter({ author: typed }, cx);
    else this.logItems(lu.menu, log)[0]?.pick(cx);
  },

  logMenu(t, log) {
    const name = this.logUi.menu, items = this.logItems(name, log);
    const hint = { author: "Matches part of a name or email, ignoring case.", path: "A path from the worktree's top, exactly as typed. Enter sets it.",
      branch: log.data.branches ? null : log.data.branchError ?? "Branches show once the log is read again." }[name];
    const rows = items.flatMap((it, i) => [
      ...(it.group && it.group !== items[i - 1]?.group ? [div().px(12).pt(8).pb(2).text_size(11).text_color(t.dim).child(it.group)] : []),
      h_flex().id(`log-menu-${i}`).h(28).mx(4).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer().hover((x) => x.bg(t.hover))
        .on_click((_e, cx) => { it.pick(cx); cx.notify(); })
        .child(div().w(12).flex_none().text_size(12).text_color(t.accent).child(it.on ? "✓" : ""))
        .child(div().min_w(0).truncate().child(shown(it.text)))
        .when(Boolean(it.detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(shown(it.detail)))),
    ]);
    return v_flex().id("log-menu").flex_none().mx(12).mt(4).max_w(420).rounded(8).overflow_hidden().bg(t.surface).border_1().border_color(t.border).shadow_lg()
      .on_mouse_down("left", field)
      .when(name !== "date", (el) => el.child(div().m(6).h(28).px(8).rounded(6).bg(t.background).border_1().border_color(t.input)
        .child(Input.new(this.logUi.menuQ).id("log-menu-input").size_full().text_size(12))))
      .when(Boolean(hint), (el) => el.child(div().px(12).py(4).text_size(11).text_color(t.muted).child(hint)))
      .when(name === "author" && log.data.stopped, (el) => el.child(div().px(12).py(4).text_size(11).text_color(t.muted)
        .child("It searched the newest 10,000 commits, and there are more.")))
      .child(v_flex().id("log-menu-items").max_h(300).pb(6).overflow_y_scrollbar().children(rows));
  },
};
