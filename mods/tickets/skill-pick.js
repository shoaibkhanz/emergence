// Picks the skills an agent should work with: from a list of those on this Mac, or by writing /name in what you want done.
import { div, svg } from "gpui-kit";
import { h_flex, InputState } from "gpui-base";
import { matching, menu } from "./menu.js";
import { scan, scanPlugins } from "./skill-scan.js";

/** The skills written as /name in a text: { name, path }. A path such as src/tdd names none. */
export function mentioned(text, skills) {
  const said = new Set([...text.matchAll(/(?<![^\s(])\/([a-z0-9][a-z0-9:_-]*)(?=[\s.,;:!?)]|$)/gi)].map((m) => m[1].replace(/:$/, "").toLowerCase()));
  return skills.filter((s) => said.has(s.name.toLowerCase()));
}

export class SkillPick {
  /** get, set: the skills picked, kept by the window; text: what's written so far. */
  constructor({ get, set, text }) {
    this.get = get; this.set = set; this.text = text;
    this.open = false;
    this.all = null; // looking
    this.repo = undefined;
    this.search = InputState.new({ placeholder: "Filter" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.search.on("submit", (_e, cx) => { const [first] = matching(this.choices(), this.search.value()); if (first) { this.pick(first.i); this.open = false; cx.notify(); } });
  }

  // Those of the repository you're in too, so again when it changes.
  look(repo, cx) {
    if (repo === this.repo) return;
    this.repo = repo;
    cx.spawn(async (cx) => {
      const [own, plugins] = await Promise.all([scan(repo).catch(() => []), scanPlugins().catch(() => [])]);
      if (repo !== this.repo) return;
      const all = [...own.map((s) => ({ name: s.name, path: s.real, from: s.sources[0] === "Project" ? "this repository" : "" })), ...plugins.flatMap((p) => p.skills.map((s) => ({ name: `${p.name}:${s.name}`, path: s.real, from: "" })))];
      this.all = all.toSorted((a, b) => a.name.localeCompare(b.name));
      this.set(this.get().filter((s) => this.all.some((x) => x.path === s.path)));
      cx.notify();
    });
  }

  choices() { return (this.all ?? []).map((s) => [s.name, s.from]); }
  pick(i) { const { name, path } = this.all[i]; if (!this.chosen().some((s) => s.path === path)) this.set([...this.get(), { name, path }]); }
  /** Picked and written, each once. */
  chosen() {
    const written = mentioned(this.text(), this.all ?? []).map(({ name, path }) => ({ name, path }));
    return [...this.get(), ...written.filter((s) => !this.get().some((x) => x.path === s.path))];
  }

  render(t) {
    const chip = (s) => { const by = this.get().some((x) => x.path === s.path); return h_flex().id(`nt-skill-${s.path}`).h(26).max_w(220).px(8).gap(6).items_center().rounded(7).bg(t.raised).text_size(12)
      .child(div().min_w(0).truncate().child(s.name)).when(by, (el) => el.cursor_pointer().role("button").accessibility_label(`Leave out ${s.name}`).tooltip("Leave it out").hover((h) => h.bg(t.hover))
        .on_click((_e, cx) => { this.set(this.get().filter((x) => x.path !== s.path)); cx.notify(); }).child(svg("mods/pr-review/x.svg").size(10).flex_none().text_color(t.dim))); };
    return h_flex().flex_1().min_w(0).gap(6).flex_wrap().justify_end().children(this.chosen().map(chip))
      .child(menu(t, { id: "nt-skills", tip: "Name a skill it should use", label: "Add a skill", boxed: true, anchor: "top_right", open: this.open, onOpen: (on) => { this.open = on; if (on) { this.search.set_value(""); this.search.focus(); } },
        choices: this.choices(), chosen: -1, pick: (i) => this.pick(i), search: this.search, says: !this.all ? "Looking for your skills…" : this.all.length ? null : "No skills on this Mac." }));
  }
}
