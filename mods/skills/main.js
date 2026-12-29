// Library: every agent skill on this machine (and in the focused repo), plus installed Claude Code plugins
// and the skills they ship; searchable, readable. Palette popup (mod.open:skills) and side panel.
// Window role (props.role === "window"): SKILL.md, references and scripts of one skill (or a plugin's files).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, Editor, ScrollHandle } from "gpui-base";
import { codeView } from "./code-view.js";
import { fileList, fileTree, fileOrder, listShown, showFiles, LIST as FILE_LIST } from "./file-list.js";
import { readImage, dropPictures, pictureSize, imageFacts, BACKDROP } from "./file-image.js";
import { exec, home, appHome, focused, spaces, theme, props, layout, run, openOverlay, closeOverlay, readTextFile, nextCommand, shared, setShared } from "herdr";
import { holder } from "./keyboard.js";
import { parseFrontMatter, mergeSkills, pickPlugins, rankSkills, groupSkills, byWho, fileKind, parseListing, resolveLink, formatSize } from "./lib.js";
import { windowSize, centerAt, zoom } from "./window-fit.js";
import { tilde } from "./tilde.js";

const ORDER = ["Agents", "Claude", "OpenCode", "Codex", "Project"];
const MAX = 1048576; // readTextFile's limit
const PICTURES = "data/skills/pictures"; // where its pictures are copied for Herdr to draw (file-image.js)
const icon = (name) => svg(`mods/skills/${name}.svg`);
const stop = (_e, cx) => cx.stop_propagation();
const WHO = [["all", "All"], ["claude", "Claude Code"], ["others", "Codex and others"]];

// One line per SKILL.md found under each source: label, folder as found, real folder.
const SCAN = 'while [ $# -gt 1 ]; do l=$1; s=$2; shift 2; find -L "$s" -maxdepth 4 -name SKILL.md -type f 2>/dev/null | while IFS= read -r f; do d=${f%/SKILL.md}; printf "%s\\t%s\\t%s\\n" "$l" "$d" "$(cd -P "$d" 2>/dev/null && pwd -P)"; done; done';
// ponytail: first 500 files of a skill, hidden files and node_modules skipped.
const LIST = 'cd "$1" && find -L . -type f ! -path "*/.*" ! -path "*/node_modules/*" 2>/dev/null | head -500 | tr "\\n" "\\0" | xargs -0 wc -c';
const EXISTS = 'for d in "$@"; do [ -d "$d" ] && printf "%s\\n" "$d"; done';

// Shared by every copy and kept after the palette closes, so reopening is instant (⌘R rescans).
let cache = null;
const listings = new Map();

const rows = (stdout) => stdout.split("\n").filter(Boolean).map((l) => { const [source, dir, real] = l.split("\t"); return { source, dir, real }; });

// SKILL.md front matter names and describes each skill; its body is the preview.
async function describe(skills) {
  await Promise.all(skills.map(async (s) => {
    let text = null;
    try { text = await readTextFile(`${s.real}/SKILL.md`); } catch {}
    const { meta, body } = parseFrontMatter(text ?? "");
    s.name = meta.name || s.real.split("/").pop();
    s.description = meta.description ?? "";
    s.body = text === null ? null : body;
  }));
  return skills;
}

async function scan(repo) {
  const h = home();
  const src = [["Agents", `${h}/.agents/skills`], ["Claude", `${h}/.claude/skills`], ["OpenCode", `${h}/.config/opencode/skills`], ["Codex", `${h}/.codex/skills`]];
  if (repo && repo !== h) src.push(["Project", `${repo}/.agents/skills`], ["Project", `${repo}/.claude/skills`]);
  const r = await exec("sh", ["-c", SCAN, "skills", ...src.flat()], { timeout: 20000 });
  return describe(mergeSkills(rows(r.stdout), ORDER));
}

// Installed Claude Code plugins, each with the skills it ships (many add only hooks, MCP or language servers).
async function scanPlugins() {
  let installed;
  try { installed = JSON.parse(await readTextFile(`${home()}/.claude/plugins/installed_plugins.json`)).plugins; } catch { return []; }
  const paths = Object.values(installed ?? {}).flat().map((e) => e?.installPath).filter(Boolean);
  const found = new Set((await exec("sh", ["-c", EXISTS, "skills", ...paths])).stdout.split("\n"));
  const plugins = pickPlugins(installed, (p) => found.has(p));
  const r = await exec("sh", ["-c", SCAN, "skills", ...plugins.flatMap((p) => [p.id, `${p.real}/skills`])], { timeout: 20000 });
  const skills = await describe(mergeSkills(rows(r.stdout), plugins.map((p) => p.id)));
  await Promise.all(plugins.map(async (p) => {
    let meta = {};
    try { meta = JSON.parse(await readTextFile(`${p.real}/.claude-plugin/plugin.json`)) ?? {}; } catch {} // a missing file reads as null
    p.description = meta.description ?? "";
    p.version = meta.version || p.version;
    p.sources = [p.marketplace].filter(Boolean); // the skill window's chips when it opens the plugin's own folder
    p.skills = skills.filter((s) => s.sources[0] === p.id).map((s) => ({ ...s, sources: [p.name] }));
  }));
  return plugins;
}

// Resolved listings only: a window never awaits work the (closing) palette started; a window refetches its own.
async function listing(dir) {
  if (!listings.has(dir)) listings.set(dir, parseListing((await exec("sh", ["-c", LIST, "skills", dir])).stdout, "."));
  return listings.get(dir);
}

// The one skill window: opening another skill (or a size pick) replaces it. Unkeyed, so it opens centred
// (a keyed window reopens where it was last dropped). Frameless and as big as its content: the view sets its
// size, the last hand-dragged size (shared by every copy) else the Bigger/Smaller preset, never past the screen.
function winSize() {
  const { width: vw, height: vh } = windowSize();
  const [w, h] = shared("skills.wsize") ?? (shared("skills.big") === true ? [vw * 0.94, vh * 0.9] : [760, vh * 0.8]);
  return [Math.max(520, Math.round(Math.min(w, vw))), Math.max(360, Math.round(Math.min(h, vh)))];
}
function openWindow(p) {
  const [w, h] = winSize(), prev = shared("skills.window");
  if (prev) closeOverlay(prev);
  setShared("skills.window", openOverlay({ kind: "window", mod: "skills", frame: "none", props: { role: "window", ...p },
    at: centerAt({ width: w, height: h }) }));
}

function chips(t, sources) {
  return h_flex().flex_none().gap(4).children(sources.map((s) =>
    h_flex().h(20).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.raised).text_size(11).text_color(t.muted).child(s)));
}

function quiet(t, text) {
  return div().p(16).text_center().text_size(13).text_color(t.muted).child(text);
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
// The panel copy lives on while its column is hidden or another panel is in front.
// A shown panel node has no `hidden` key at all, so test for falsy, not `=== false`.
const shown = () => { const p = find(layout(), "panel"); return !!p && !p.hidden && find(layout(), "panel-body")?.active === "skills"; };

export default class Skills extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.overlay = props()?.overlay;
    if (props()?.role === "window") return this.initWindow(props(), cx);
    // Panel role (props.panel): a side panel in the layout's `panel` column; scans on show, follows the focused repo.
    this.panel = props()?.panel === true;
    this.query = "";
    this.at = 0;
    this.tab = localStorage.getItem("tab") === "plugins" ? "plugins" : "skills";
    this.plugin = null; // id of the plugin whose skills are listed (Plugins tab)
    this.lists = new Map();
    this.who = "all"; // which harnesses' skills are listed
    this.reading = false; // narrow panel: the picked one's page, over the list
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search…" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; this.reading = false; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", (_e, cx) => { this.open(this.results()[this.at]); cx.notify(); });
    if (this.panel) { // the keyboard is the search box's: opened, windows closing, dialogs, pane.go's focus (shared/keyboard.js)
      // held: never — the search box doesn't report losing focus to the terminal, so no dialog-return here (none before)
      this.kb = holder({ id: "skills", panel: true, focus: () => this.input.focus(), held: () => false, shown });
      cx.spawn(async () => { for (;;) this.kb.command(await nextCommand()); });
      return;
    }
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    this.cwd = focused()?.cwd ?? null;
    this.load(cx, false);
  }

  load(cx, fresh) {
    if (fresh) { listings.clear(); this.lists.clear(); }
    this.error = null;
    this.loading = true;
    cx.spawn(async (cx) => {
      await cx.sleep(16); // the panel scans from its first render; host calls before a copy's first frame never resolve
      try {
        const machine = spaces().find((s) => s.active)?.machine ?? null;
        // ponytail: project skills only for local panes; remote spaces would need `on:` reads everywhere.
        const top = this.cwd && !machine ? await exec("git", ["rev-parse", "--show-toplevel"], { cwd: this.cwd }).catch(() => null) : null;
        const repo = top?.code === 0 ? top.stdout.trim() : null;
        if (fresh || !cache || cache.repo !== repo) { const [skills, plugins] = await Promise.all([scan(repo), scanPlugins()]); cache = { repo, skills, plugins }; }
      } catch (e) {
        this.error = `Couldn't read your skills: ${e?.message ?? e}`;
      }
      this.loading = false;
      cx.notify();
    });
  }

  // What the list shows. Skills tab: every skill. Plugins tab: the plugins, or one plugin's skills once opened.
  pool() {
    return !cache ? [] : this.tab === "skills" ? byWho(cache.skills, this.who) : this.openPlugin()?.skills ?? cache.plugins;
  }

  // In the order drawn (↑/↓ walk it): best match first while something is typed, else by the folder they're in.
  results() {
    const list = rankSkills(this.pool(), this.query);
    return this.tab === "skills" && !this.query ? groupSkills(list, ORDER).flatMap((g) => g.skills) : list;
  }

  openPlugin() { return this.plugin ? cache?.plugins.find((p) => p.id === this.plugin) : null; } // set only on the Plugins tab

  // Moves between tabs and into / out of a plugin; the search starts over at each place.
  goto(tab, plugin) {
    const from = this.plugin;
    if (tab !== this.tab) localStorage.setItem("tab", tab);
    this.tab = tab;
    this.plugin = plugin;
    this.reading = false;
    this.query = "";
    this.input.set_value(""); // doesn't fire "change"
    this.at = from && !plugin ? Math.max(0, this.results().findIndex((p) => p.id === from)) : 0; // back lands on the plugin
    this.scroll.scroll_to_item(this.childOf?.[this.at] ?? this.at);
  }

  // A plugin with skills lists them; one without (hooks, MCP, LSP only) opens its own folder; a skill opens its window.
  open(item) {
    if (item?.skills?.length) this.goto("plugins", item.id);
    else this.popOut(item);
  }

  popOut(s, file) {
    if (!s) return;
    openWindow({ path: s.real, name: s.name, sources: s.sources, file });
    if (this.overlay) closeOverlay(this.overlay);
  }

  render(cx) {
    return this.dir ? this.renderWindow(cx) : this.renderPalette(cx);
  }

  renderPalette(cx) {
    const panel = this.panel, width = this.width ?? 0, wide = !panel || width >= 600;
    if (panel && shown()) this.kb.tick(cx); // the keyboard (shared/keyboard.js)
    if (panel && shown() && !this.loading) {
      // Like Changes: follow the focused terminal's folder (a focused mod has none). this.cwd starts undefined, so the first show scans.
      const f = focused(), cwd = f?.terminal ? (f.cwd ?? null) : (this.cwd ?? null);
      if (cwd !== this.cwd) { this.cwd = cwd; this.load(cx, false); }
    }
    const t = theme(), list = this.results(), plugin = this.openPlugin();
    this.at = Math.max(0, Math.min(this.at, list.length - 1));
    const reading = !wide && this.reading && !!list.length;
    const sel = wide || reading ? list[this.at] : null;
    if (sel && !this.lists.has(sel.real)) {
      this.lists.set(sel.real, null);
      cx.spawn(async (cx) => { await cx.sleep(16); this.lists.set(sel.real, await listing(sel.real).catch(() => [])); cx.notify(); });
    }
    const files = sel ? this.lists.get(sel.real) : null;
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

    // One row for a skill or a plugin: a click selects (narrow: shows its page); a double click always opens.
    const row = (s, i) => {
      const d = s.description.replace(/\s+/g, " ").trim(), on = wide && i === this.at;
      return v_flex().id(`sk-${s.real}`).mx(8).px(10).py(8).gap(2).rounded(9).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((st) => st.bg(t.hover)))
        .on_click((e, cx) => { this.at = i; if (e.click_count === 2) this.open(s); else if (!wide) this.reading = true; cx.notify(); })
        // The name has the line; the tags go under it when both don't fit.
        .child(h_flex().flex_wrap().gap_x(8).gap_y(4).items_center().justify_between()
          .child(h_flex().min_w(0).gap(8).items_center()
            .when(Boolean(s.skills), (el) => el.child(icon("plugin").size(14).flex_none().text_color(t.muted)))
            .child(div().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(s.name)))
          .child(chips(t, s.skills ? [s.skills.length ? plural(s.skills.length, "skill") : "no skills"] : plugin ? [] : s.sources)))
        .when(Boolean(d), (el) => el.child(div().max_h(34).overflow_hidden().text_size(12).line_height("17px").text_color(t.muted).child(d.length > 104 ? `${d.slice(0, 100).trimEnd()}…` : d)))
        .when(Boolean(s.skills), (el) => el.child(div().truncate().text_size(11).text_color(t.dim)
          .child([/^\d/.test(s.version) ? `v${s.version}` : s.version, s.marketplace].filter(Boolean).join(", "))));
    };
    const heading = (g) => v_flex().px(18).pt(12).pb(6).gap(2)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(g.title))
      .child(div().truncate().font_family("Geist Mono").text_size(11).text_color(t.dim).child(g.path));
    // The list's children in order, with where each row landed: scroll_to_item counts headings too.
    const items = [];
    this.childOf = [];
    let i = 0;
    for (const g of reading ? [] : this.tab === "skills" && !this.query ? groupSkills(list, ORDER) : [{ skills: list }]) {
      if (g.title) items.push(heading(g));
      for (const s of g.skills) { this.childOf[i] = items.length; items.push(row(s, i++)); }
    }
    const move = (d, cx) => { this.at = Math.max(0, Math.min(this.at + d, list.length - 1)); this.scroll.scroll_to_item(this.childOf[this.at] ?? 0); cx.notify(); };

    const pad = width >= 900 || !panel ? 28 : 18;
    const skillBody = (s) => s.body === null ? quiet(t, "SKILL.md is unreadable or larger than 1 MB.") :
      div().text_size(13).text_color(t.foreground).child(TextView.markdown(`pv-${s.real}`, s.body).selectable(true).on_link_click((url, cx) => {
        const f = resolveLink(url, (files ?? []).map((x) => x.path), "SKILL.md");
        if (f) this.popOut(s, f); else cx.open_url(url);
      }));
    const pluginBody = (p) => v_flex().gap(12)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child(p.skills.length ? "Skills" : "No skills"))
      .when(!p.skills.length, (el) => el.child(div().text_size(13).text_color(t.muted).child("This plugin adds hooks, MCP or language servers. Open browses its files.")))
      .child(v_flex().gap(2).children(p.skills.map((s) => v_flex().id(`pls-${s.real}`).px(8).py(6).gap(2).rounded(8).cursor_pointer()
        .hover((st) => st.bg(t.hover)).on_click(() => this.popOut(s))
        .child(h_flex().gap(8).items_center().child(icon("doc").size(14).flex_none().text_color(t.dim)).child(div().min_w(0).truncate().text_size(13).text_color(t.foreground).child(s.name)))
        .child(div().truncate().text_size(12).text_color(t.muted).child(s.description.replace(/\s+/g, " "))))));
    const action = (id, label, main, press) => h_flex().id(id).flex_none().h(30).px(12).items_center().rounded(8).cursor_pointer().text_size(12)
      .map((el) => main ? el.bg(t.solid).text_color(t.solid_foreground).hover((st) => st.opacity(0.9))
        : el.border_1().border_color(t.border).text_color(t.foreground).hover((st) => st.bg(t.hover)))
      .on_click(press).child(label);
    const fact = (label, value) => v_flex().gap(4).child(div().text_size(12).text_color(t.muted).child(label)).child(value);
    // Its other files, else (a plugin) its skills or folder: never the page already beside the list (Enter opens that).
    const others = files ? files.length - (files.some((f) => f.path === "SKILL.md") ? 1 : 0) : 0;
    const opens = !sel ? null : sel.skills ? (sel.skills.length ? `See its ${plural(sel.skills.length, "skill")}` : "Open its files")
      : others ? `Open its ${others === 1 ? "other file" : `${others} other files`}` : null;
    const description = sel?.description.replace(/\s+/g, " ").trim();
    const page = !sel ? v_flex().flex_1() : v_flex().id(`sk-page-${sel.real}`).flex_1().min_w(0).min_h(0).overflow_y_scrollbar().px(pad).py(20).gap(20)
      .when(reading, (el) => el.child(h_flex().id("sk-back").w(96).h(26).gap(4).items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.reading = false; cx.notify(); })
        .child(icon("back").size(14)).child(sel.skills ? "All plugins" : "All skills")))
      .child(h_flex().flex_wrap().gap(14).items_start()
        .child(v_flex().flex_1().min_w(220).gap(4)
          .child(div().text_size(20).line_height("26px").font_semibold().text_color(t.foreground).child(sel.name))
          .when(Boolean(description), (el) => el.child(div().text_size(13).line_height("19px").text_color(t.muted).child(description))))
        .child(h_flex().flex_wrap().gap(8)
          .child(action("sk-copy", this.copied === sel.real ? "Copied" : "Copy path", false, (_e, cx) => {
            cx.write_to_clipboard(`${tilde(sel.dir ?? sel.real, home())}${sel.skills ? "" : "/SKILL.md"}`); this.copied = sel.real; cx.notify(); }))
          .when(Boolean(opens), (el) => el.child(action("sk-open", opens, true, (_e, cx) => { this.open(sel); cx.notify(); })))))
      .child(h_flex().flex_wrap().gap_x(40).gap_y(12)
        .child(fact(sel.skills ? "From" : "Found in", chips(t, sel.sources)))
        .child(fact("Files", div().text_size(13).text_color(t.foreground).child(files ? plural(files.length, "file") : "…")))
        .child(fact("Folder", div().max_w(320).text_ellipsis_start().whitespace_nowrap().overflow_hidden().font_family("Geist Mono").text_size(12)
          .text_color(t.muted).child(tilde(sel.real, home())))))
      .child(sel.skills ? pluginBody(sel) : skillBody(sel));

    const seg = (id, options, on, pick) => h_flex().h(28).p(2).gap(2).flex_none().items_center().rounded(8).bg(t.raised)
      .children(options.map(([k, label, n]) => h_flex().id(`${id}-${k}`).h_full().px(10).gap(6).items_center().rounded(6).text_size(12).cursor_pointer()
        .when(on === k, (el) => el.bg(t.background).text_color(t.foreground).font_medium())
        .when(on !== k, (el) => el.text_color(t.muted).hover((x) => x.text_color(t.foreground)))
        .on_click((_e, cx) => { pick(k); cx.notify(); })
        .child(label).when(n != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(n))))));
    const filters = h_flex().flex_none().flex_wrap().px(14).py(8).gap(8).border_b(1).border_color(t.border)
      .child(seg("tab", [["skills", "Skills", cache?.skills.length], ["plugins", "Plugins", cache?.plugins.length]], this.tab,
        (k) => { if (this.tab !== k || this.plugin) this.goto(k, null); }))
      .when(this.tab === "skills", (el) => el.child(seg("who", WHO, this.who, (k) => { this.who = k; this.at = 0; this.reading = false; this.scroll.scroll_to_item(0); })));
    const crumbs = plugin && h_flex().h(36).flex_none().px(8).gap(4).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(h_flex().id("pl-back").h(26).px(6).gap(4).items_center().rounded(6).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.goto("plugins", null); cx.notify(); })
        .child(icon("back").size(14)).child("Plugins"))
      .child(div().text_color(t.dim).child("/"))
      .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(plugin.name))
      .child(h_flex().id("pl-files").h(26).px(8).gap(6).items_center().rounded(6).cursor_pointer().text_color(t.muted).tooltip("The plugin's own files")
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.popOut(plugin))
        .child(icon("doc").size(13)).child("Files"));

    const empty = this.error ?? (this.loading && !cache ? "Scanning…" : this.query ? `Nothing matches “${this.query}”.`
      : this.tab === "skills" ? (this.who !== "all" && cache?.skills.length ? "No skills there." : "No skills in ~/.agents, ~/.claude, ~/.config/opencode or ~/.codex.")
      : "No Claude Code plugins installed.");
    const key = (k) => div().px(5).h(18).flex().items_center().rounded(4).border_1().border_color(t.border).text_size(11).text_color(t.muted).child(k);
    const keys = (e, cx) => {
      const k = e.keystroke; // exact chords: ⇧↑ and ⇧↓ stay the search box's, ⌘⇧R isn't a rescan
      if (k === "escape" && reading) { this.reading = false; cx.notify(); }
      else if (k === "escape" && this.plugin) { this.goto("plugins", null); cx.notify(); }
      else if (k === "escape") panel ? run("tabs-plus.back") : closeOverlay(this.overlay); // the panel: back to the terminal
      else if (k === "down") move(1, cx);
      else if (k === "up") move(-1, cx);
      // ← / →: Skills ↔ Plugins (out of an open plugin), as every panel's arrows walk its tabs; with text in the
      // search box they move its caret instead.
      else if ((k === "left" || k === "right") && !this.input.value()) { this.goto(this.plugin || this.tab === "skills" ? "plugins" : "skills", null); cx.notify(); }
      else if (k === "cmd-r") this.load(cx, true);
      else return;
      cx.stop_propagation();
    };
    const body = h_flex().flex_1().min_h(0).items_stretch()
      .when(!reading, (el) => el.child(v_flex().id("sk-list").when(wide, (l) => l.w(panel && width < 900 ? 264 : 300).flex_none().border_r(1).border_color(t.border))
        .when(!wide, (l) => l.flex_1().min_w(0)).min_h(0).pb(16).gap(2).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(list.length ? items : [quiet(t, empty)])))
      .when(wide || reading, (el) => el.child(page));
    const count = cache && this.query ? `${list.length} of ${this.pool().length}` : "";
    const search = (grow) => h_flex().flex_1().min_w(0).when(!grow, (el) => el.max_w(320)).h(30).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.input)
      .child(icon("search").size(14).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground))
      .when(Boolean(count), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(count)));

    if (panel) {
      const button = (id, name, tip, onClick) => h_flex().id(id).flex_none().size(24).items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(onClick)
        .child(icon(name).size(14).when(name === "refresh" && this.loading, (el) => el.spin(900)));
      // Keys are read with the search box focused (↵ is its submit), so a press anywhere in the panel focuses it.
      return v_flex().id("skills").track_focus(this.handle).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
        .text_color(t.foreground).text_size(13).on_key_down(keys).on_mouse_down("left", () => this.input.focus())
        .on_size_change((size, cx) => { this.width = size.width / zoom(); cx.notify(); })
        .child(h_flex().h(46).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
          .child(div().flex_none().text_size(15).font_semibold().child("Library"))
          .child(search(false))
          .child(div().flex_1())
          .child(button("sk-rescan", "refresh", "Rescan  ⌘R", (_e, cx) => this.load(cx, true)))
          .child(button("sk-expand", "expand", "Open as palette", () => run("mod.open", { name: "skills" }))))
        .child(filters)
        .when(Boolean(crumbs), (el) => el.child(crumbs))
        .child(body);
    }

    // A popup sizes to its content (up to mod.json's height), so ask for that height outright.
    const h = Math.floor(windowSize().height * 0.78);
    return v_flex().id("skills").track_focus(this.handle).w_full().h(h).min_h(0).bg(t.surface).text_color(t.foreground)
      .on_key_down(keys)
      .child(h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().text_size(15).font_semibold().child("Library"))
        .child(search(true))
        .child(div().id("sk-esc").flex_none().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((x) => x.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => closeOverlay(this.overlay)).child("Esc")))
      .child(filters)
      .when(Boolean(crumbs), (el) => el.child(crumbs))
      .child(body)
      .child(h_flex().h(32).flex_none().px(16).gap(16).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(h_flex().gap(6).items_center().child(key("↑")).child(key("↓")).child("move"))
        .child(h_flex().gap(6).items_center().child(key("↵")).child("open"))
        .child(h_flex().gap(6).items_center().child(key("⌘R")).child(this.loading && cache ? "rescanning…" : "rescan"))
        .child(div().flex_1())
        .when(Boolean(cache?.repo), (el) => el.child(div().truncate().child(`+ ${tilde(cache.repo, home())}`))));
  }

  // ── Window role ────────────────────────────────────────────────────────────

  // Closing (by hand, ⌘W or a replacing open) frees the shared slot this window held; closed for good (not replaced),
  // the keyboard goes back to the side panel showing (emergence.back, as every panel's window or popup does).
  async close() {
    this.closed = true;
    await this.dropCopies();
    if (this.dir && shared("skills.window") === this.overlay) { setShared("skills.window", null); setShared("emergence.back", Date.now()); }
  }

  initWindow(p, cx) {
    this.dir = p.path;
    this.name = p.name ?? p.path.split("/").pop();
    this.sources = p.sources ?? [];
    this.files = null;
    this.fileScroll = ScrollHandle.new();
    [this.W, this.H] = winSize();
    cx.timer.after(50, () => this.handle.focus());
    // `herdr-app do skills.close` closes the skill window (scripts, agents).
    cx.spawn(async () => { for (;;) if ((await nextCommand()) === "close") closeOverlay(this.overlay); });
    cx.spawn(async (cx) => {
      await cx.sleep(16); // host reads started before the window's first frame never resolve (seen live)
      try { listings.delete(this.dir); this.files = await listing(this.dir); } catch (e) { this.listError = `Couldn't list this skill: ${e?.message ?? e}`; }
      const has = (f) => f && this.files?.some((x) => x.path === f);
      await this.read([p.file, "SKILL.md", "README.md"].find(has) ?? this.files?.find((x) => fileKind(x.path) === "md")?.path ?? "SKILL.md");
      cx.notify();
    });
  }

  // A link in the shown markdown: a file of this skill switches the view; anything else opens outside.
  follow(url, cx) {
    const f = resolveLink(url, (this.files ?? []).map((x) => x.path), this.view?.path ?? "SKILL.md");
    if (f) this.show(f, cx); else cx.open_url(url);
  }

  show(path, cx) {
    cx.spawn(async (cx) => { await this.read(path); cx.notify(); });
  }

  // Makes `path` the shown file and loads it; a newer pick wins over a slower read.
  async read(path) {
    const f = this.files?.find((x) => x.path === path), kind = fileKind(path);
    this.code?.release();
    this.code = null;
    const view = (this.view = { path, text: null, note: null });
    await this.dropCopies();
    if (!f) return void (view.note = "This file is gone.");
    if (kind === "image") {
      const pic = await readImage(`${this.dir}/${path}`, exec, appHome(), PICTURES);
      if (pic?.image?.copy) this.copies.push(pic.image.copy);
      if (this.closed) return this.dropCopies();
      if (this.view !== view) return; // another file picked meanwhile: its copy goes with the next pick or the window
      if (pic.error) return void (view.note = pic.image ? `${imageFacts(pic.image)} · ${pic.error}` : pic.error);
      return void (view.image = pic.image);
    }
    if (kind === "asset") return void (view.note = `${formatSize(f.size)} · binary asset, not previewed.`);
    if (f.size > MAX) return void (view.note = `${formatSize(f.size)} · larger than 1 MB, not shown.`);
    let text = null;
    try { text = await readTextFile(`${this.dir}/${path}`); } catch {}
    if (this.view !== view) return;
    if (text === null) view.note = "This file couldn't be read.";
    else if (text.includes("\0")) view.note = `${formatSize(f.size)} · binary file, not previewed.`;
    else if (kind === "md") { const fm = parseFrontMatter(text); view.text = fm.body; view.meta = fm.meta; }
    else this.code = codeView(text, path);
  }

  // Deletes the pictures this window copied: only its own (another window may be showing its).
  async dropCopies() {
    const gone = this.copies ?? [];
    this.copies = [];
    await dropPictures(exec, gone);
  }

  // The window's right and bottom edges, as in pr-review: ax / ay is 1 when that edge moves.
  grip(id, ax, ay, place) {
    return place(div().id(id).absolute())[ax && ay ? "cursor_nwse_resize" : ax ? "cursor_ew_resize" : "cursor_ns_resize"]()
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.handle.focus(); this.rs = { x: e.position.x, y: e.position.y, w: this.W, h: this.H, ax, ay }; cx.notify(); });
  }

  resizeMove(e, cx) {
    const r = this.rs, z = zoom();
    if (!r) return;
    if (r.ax) this.W = Math.max(520, Math.round(r.w + (r.ax * (e.position.x - r.x)) / z));
    if (r.ay) this.H = Math.max(360, Math.round(r.h + (r.ay * (e.position.y - r.y)) / z));
    cx.notify();
  }

  resizeEnd(cx) {
    if (!this.rs) return;
    this.rs = null;
    setShared("skills.wsize", [this.W, this.H]);
    cx.notify();
  }

  renderWindow(cx) {
    const t = theme(), files = this.files ?? [], cur = this.view?.path;
    const close = () => closeOverlay(this.overlay), big = shared("skills.big") === true;
    const order = fileOrder(files), rows = fileTree(files), at = files.findIndex((f) => f.path === cur);
    const step = (d, cx) => {
      const next = files[order[Math.max(0, Math.min(order.indexOf(at) + d, order.length - 1))]];
      if (!next || next.path === cur) return;
      this.show(next.path, cx);
      this.fileScroll?.scroll_to_item(rows.findIndex((r) => r.fi === files.indexOf(next)));
      cx.notify();
    };
    // Every viewer's list: beside the file, above it in a narrow window, or hidden (one choice for all of them).
    const listed = files.length > 0 && listShown(), stacked = this.W < FILE_LIST.stackAt;
    const list = listed && fileList(t, { files, on: at, scroll: this.fileScroll, place: stacked ? "top" : "side",
      pick: (fi, cx) => this.show(files[fi].path, cx),
      look: (f) => ({ tail: ["asset", "image"].includes(fileKind(f.path)) ? [div().flex_none().text_size(11).text_color(t.dim).child(formatSize(f.size))] : [] }) });

    const v = this.view, fileInfo = files[at];
    const name = cur?.split("/").pop(), folder = cur?.includes("/") ? cur.slice(0, cur.lastIndexOf("/")) : "";
    const head = v && h_flex().min_h(36).flex_none().px(16).py(4).gap(8).items_center().border_b(1).border_color(t.border)
      .when(!listed && files.length > 0, (el) => el.child(showFiles(t, files.length)))
      .child(h_flex().flex_1().min_w(0).gap(8).items_center()
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(name ?? ""))
        .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(folder)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(v.image ? imageFacts(v.image) : fileInfo ? formatSize(fileInfo.size) : ""))
      .child(h_flex().id("skw-copy").flex_none().h(26).px(10).items_center().rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground)
        .cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.write_to_clipboard(`${tilde(this.dir, home())}/${cur}`); this.copied = cur; cx.notify(); })
        .child(this.copied === cur && cur ? "Copied" : "Copy path"));
    let body;
    if (this.listError) body = quiet(t, this.listError);
    else if (!v) body = quiet(t, "Loading skill…");
    else if (v.note) body = v_flex().flex_1().items_center().justify_center().px(16).child(div().text_size(13).text_color(t.muted).child(v.note));
    else if (v.image) {
      const fit = pictureSize(v.image, Math.max(120, this.W - (listed && !stacked ? FILE_LIST.w : 0) - 48), Math.max(120, this.H - 40 - 36 - (listed && stacked ? FILE_LIST.stackH : 0) - 48));
      body = v_flex().id(`sk-pic-${cur}`).flex_1().min_h(0).items_center().justify_center().p(24)
        .child(div().w(fit.width).h(fit.height).flex_none().rounded(4).overflow_hidden().bg(BACKDROP).child(image(v.image.src).w(fit.width).h(fit.height)));
    }
    else if (this.code) body = Editor.new(this.code).flex_1().min_h(0);
    else if (v.text === null) body = quiet(t, "Loading…");
    else {
      const skillMd = cur === "SKILL.md", desc = skillMd ? v.meta?.description : null;
      body = v_flex().id(`md-scroll-${cur}`).flex_1().min_w(0).min_h(0).overflow_y_scrollbar()
        .child(v_flex().w_full().max_w(720).px(24).py(20).gap(16)
          .when(skillMd, (el) => el.child(v_flex().gap(6)
            .when(Boolean(desc), (d) => d.child(div().text_size(13).line_height("20px").text_color(t.muted).child(desc)))
            .child(h_flex().gap(8).items_center().text_size(11).text_color(t.dim)
              .child(div().min_w(0).text_ellipsis_start().whitespace_nowrap().overflow_hidden().font_family("Geist Mono").child(tilde(this.dir, home())))
              .child(div().flex_none().child(`${files.length} file${files.length === 1 ? "" : "s"}`)))))
          .child(div().text_size(13).text_color(t.foreground).child(TextView.markdown(`md-${this.dir}/${cur}`, v.text).selectable(true)
            .on_link_click((url, cx) => this.follow(url, cx)))));
    }
    const content = v_flex().flex_1().min_w(0).min_h(0).when(Boolean(head), (el) => el.child(head)).child(body);

    const ui = v_flex().id("skill-window").track_focus(this.handle).relative().w(this.W).h(this.H).min_h(0).bg(t.background).text_color(t.foreground)
      .rounded(10).overflow_hidden().border_1().border_color(t.border).shadow_lg()
      .on_key_down((e, cx) => {
        if (e.keystroke === "escape") close();
        else if (e.keystroke === "down") step(1, cx);
        else if (e.keystroke === "up") step(-1, cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().h(40).flex_none().pl(16).pr(8).gap(10).items_center().border_b(1).border_color(t.border).bg(t.surface)
        .child(div().min_w(0).truncate().text_size(15).font_semibold().child(this.name))
        .child(chips(t, this.sources))
        .child(div().flex_1())
        .child(h_flex().id("skw-size").flex_none().size(24).items_center().justify_center().rounded(6).cursor_pointer().text_color(t.dim)
          .tooltip(big ? "Smaller window" : "Bigger window").hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
          .on_click(() => { setShared("skills.big", !big); setShared("skills.wsize", null); openWindow({ path: this.dir, name: this.name, sources: this.sources, file: cur }); })
          .child(icon(big ? "shrink" : "expand").size(14)))
        .child(h_flex().id("skw-close").flex_none().size(24).items_center().justify_center().rounded(6).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click(close)
          .child(icon("close").size(14))))
      .child(div().flex().flex_1().min_h(0).items_stretch().map((el) => (stacked ? el.flex_col() : el)).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.handle.focus(); })
        .when(!this.files, (el) => el.child(div().w(FILE_LIST.w).flex_none().child(quiet(t, this.listError ? "" : "Loading files…"))))
        .when(Boolean(list), (el) => el.child(list))
        .child(content))
      .child(this.grip("grip-r", 1, 0, (g) => g.top(14).bottom(14).right(0).w(4)))
      .child(this.grip("grip-b", 0, 1, (g) => g.left(14).right(14).bottom(0).h(4)))
      .child(this.grip("grip-rb", 1, 1, (g) => g.right(0).bottom(0).size(14)));
    // While an edge is held a transparent halo grows the window to the screen's edges so the pointer stays on it.
    // ponytail: a release outside Herdr is missed; the next press anywhere ends the resize instead.
    return div().when(Boolean(this.rs), (el) => el.pr(4000).pb(4000).cursor_nwse_resize()
      .on_mouse_move((e, cx) => this.resizeMove(e, cx))
      .on_mouse_up("left", (_e, cx) => this.resizeEnd(cx))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.resizeEnd(cx); }))
      .child(ui);
  }
}
