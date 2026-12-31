// Usage's Skills tab.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { HARNESS, pct, usd, num } from "./format.js";

const NARROW = 600;
// The figures a skill is compared on: a row's (skillStats) value, how it's written, and whether more of it is better.
const METRICS = {
  perCommit: { short: "Per commit", name: "Cost of a commit", of: (x) => x.perCommit, show: usd, more: false, less: "less" },
  costMed: { short: "Per session", name: "Median cost of a session", of: (x) => x.costMed, show: usd, more: false, less: "less" },
  smooth: { short: "Smooth", name: "Smooth runs", of: (x) => x.smooth?.p, show: pct, more: true, less: "fewer" },
  commitsMed: { short: "Commits", name: "Median commits", of: (x) => x.commitsMed, show: num, more: true, less: "fewer" },
};

export const skills = {
  // ---- Skills, compared ----

  // Each skill (or category) against the same harnesses' sessions without it: for the figure picked, a dot with it and
  // a ring without it on one scale, and the difference in words. A row opens every figure, by harness and by model.
  // Correlation, not cause.
  skillsView(t, sk, p) {
    const { rows, tiles } = sk ?? { rows: [], tiles: {} };
    if (!tiles.sessions) return [div().p(12).text_center().text_size(13).text_color(t.muted).child(`No sessions in ${p.label} for the harnesses shown.`)];
    const by = this.skillBy ?? "skill", metric = this.skillMetric ?? "perCommit", sort = this.skillSort ?? "n";
    const head = v_flex().flex_none().gap(8)
      .child(this.say(t, `*${tiles.skilled}* of ${tiles.sessions} session${tiles.sessions === 1 ? "" : "s"} used a skill, *${pct(tiles.skilled / tiles.sessions)}* of them.`))
      .child(this.tileRow(t, [
        ["Skills used", String(tiles.distinct), tiles.top ? `most used: ${tiles.top}` : "none yet"],
        ["Median cost with a skill", tiles.costSkilled == null ? "–" : `${usd(tiles.costSkilled)} a session`, `without: ${usd(tiles.costUnskilled)} a session`],
        ["Categories", String(new Set(rows.map((x) => x.category)).size), by === "category" ? "grouped by category" : "switch to Categories to group"],
      ]));
    if (!rows.length) return [head, div().p(12).text_center().text_size(13).text_color(t.muted).child(`No skills used in ${p.label}. A skill counts when Claude Code calls it, or another harness's agent reads its SKILL.md.`)];
    const M = METRICS[metric];
    // How much better than without it; last, those whose difference isn't told (verdict).
    const worth = (x) => { const w = M.of(x), o = M.of(x.base); return w == null || o == null || x.few ? -Infinity : M.more ? w - o : o - w; };
    const sorted = [...rows].sort((a, b) => (sort === "value" ? Math.sign(worth(b) - worth(a)) : 0) || b.n - a.n || a.key.localeCompare(b.key));
    const max = Math.max(1e-9, ...rows.flatMap((x) => [M.of(x) ?? 0, M.of(x.base) ?? 0]));
    // The difference, only where it's real (20%+) and the sample isn't tiny; smooth runs are two rates, never a verdict.
    const verdict = (x) => {
      const w = M.of(x), o = M.of(x.base);
      if (w == null || o == null) return { text: "No figure" };
      if (x.few) return { text: "Too few to tell" };
      if (metric === "smooth") return { text: `${pct(w)} with, ${pct(o)} without` };
      if (!o || Math.abs(w - o) / Math.abs(o) < 0.2) return { text: "About the same" };
      const good = (w > o) === M.more;
      return { text: `${M.show(Math.abs(w - o))} ${w > o ? "more" : M.less}`, ink: good ? t.done : t.blocked };
    };
    const narrow = this.inner() < NARROW, track = narrow ? this.inner() - 16 : this.inner() - 190 - 60 - 130 - 36 - 16;
    const dumbbell = (x, v) => {
      const w = M.of(x), o = M.of(x.base), X = (n) => Math.max(0, Math.min(track - 9, (n / max) * track - 4.5));
      return div().relative().w(track).h(14).flex_none()
        .child(div().absolute().top(7).left(0).w(track).h(1).bg(t.border))
        .when(w != null && o != null, (el) => el.child(div().absolute().top(6).h(3).left(X(Math.min(w, o)) + 4).w(Math.max(1, X(Math.max(w, o)) - X(Math.min(w, o)))).bg(v.ink ?? t.input)))
        .when(o != null, (el) => el.child(div().absolute().top(2.5).size(9).rounded_full().left(X(o)).bg(t.background).border_2().border_color(t.muted)))
        .when(w != null, (el) => el.child(div().absolute().top(2.5).size(9).rounded_full().left(X(w)).bg(t.foreground)));
    };
    const sorts = (id, key, label) => div().id(`sk-h-${id}`).cursor_pointer().text_color(sort === key ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.skillSort = key; cx.notify(); }).child(label + (sort === key ? " ↓" : ""));
    const legend = h_flex().gap(12).items_center().text_size(11).text_color(t.muted)
      .child(h_flex().gap(5).items_center().child(div().size(9).rounded_full().bg(t.foreground)).child("With"))
      .child(h_flex().gap(5).items_center().child(div().size(9).rounded_full().border_2().border_color(t.muted)).child("Without"));
    const first = by === "category" ? "Category" : "Skill";
    const header = narrow
      ? h_flex().flex_wrap().gap_x(12).gap_y(4).text_size(11).items_center().child(div().text_color(t.dim).child("Sort by")).child(sorts("n", "n", "Sessions")).child(sorts("value", "value", "Difference")).child(div().flex_1()).child(legend)
      : h_flex().min_h(28).gap(12).items_center().text_size(11).border_b(1).border_color(t.border)
        .child(div().w(190).flex_none().text_color(t.dim).child(first))
        .child(div().w(60).flex_none().flex().justify_end().child(sorts("n", "n", "Sessions")))
        .child(h_flex().w(track).flex_none().justify_between().items_center().child(div().text_color(t.dim).child(M.show(0))).child(legend).child(div().text_color(t.dim).child(M.show(max))))
        .child(div().w(130).flex_none().flex().justify_end().child(sorts("value", "value", "Difference")));
    // An open row's figures: all four, with and without, then by harness and by model; names have room, figures wrap.
    const breakdown = (x) => {
      const line = (name, figures, color) => h_flex().flex_wrap().min_h(22).gap_x(10).gap_y(2).items_center().text_size(12)
        .when(Boolean(color), (el) => el.child(div().size(8).flex_none().rounded(2).bg(color)))
        .child(div().flex_1().min_w(120).truncate().child(name))
        .children(figures.map((f) => div().text_color(t.muted).child(f)));
      const table = (title, list, label, color) => v_flex().gap(4).child(div().text_size(11.5).font_medium().text_color(t.muted).child(title))
        .children(list.map((g) => line(label(g.key), [`${g.n} run${g.n === 1 ? "" : "s"}`, `${num(g.commitsMed)} commits`, g.perCommit == null ? "–" : `${usd(g.perCommit)} / commit`, usd(g.costMed)], color(g.key))));
      return v_flex().mx(8).px(12).py(10).gap(10).bg(alpha(t.background, 0.35)).rounded(6)
        .child(v_flex().gap(4).children(Object.values(METRICS).map((m) => line(m.name, [`${m.show(m.of(x))} with`, `${m.show(m.of(x.base))} without`]))))
        .child(div().text_size(11).text_color(t.dim).child(`${x.base.n} sessions without it. Smooth runs likely ${x.smooth ? `${pct(x.smooth.lo)}–${pct(x.smooth.hi)}` : "–"}.`))
        .child(table("By harness", x.harnesses, (h) => HARNESS[h]?.name ?? h, (h) => HARNESS[h]?.color ?? t.dim))
        .child(table("By model", x.models, (m) => m, () => t.dim));
    };
    // A skill's line, pressed to open it: across where there's room, stacked where there isn't.
    const line = (x, v, parts) => (narrow ? v_flex().py(6).px(6).gap(4) : h_flex().min_h(44).gap(12).items_center()).id(`sk-${x.key}`).rounded(8).cursor_pointer()
      .when(this.skillSel !== x.key, (el) => el.hover((s) => s.bg(t.hover))).when(x.few, (el) => el.opacity(0.85))
      .when(x.few, (el) => el.tooltip(`Only ${x.n} session${x.n === 1 ? "" : "s"}: too few to tell`))
      .on_click((_e, cx) => { this.skillSel = this.skillSel === x.key ? null : x.key; cx.notify(); })
      .children(parts);
    const row = (x) => {
      const on = this.skillSel === x.key, v = verdict(x);
      const name = div().min_w(0).truncate().text_size(13).child(x.key), sub = by === "skill" ? x.category : "";
      const difference = div().text_size(12).text_color(v.ink ?? t.dim).child(v.text);
      return v_flex().rounded(8).border(1).border_color(on ? alpha(t.accent, 0.5) : alpha(t.border, 0))
        .when(on, (el) => el.bg(t.selected).pb(8).my(4))
        .child(line(x, v, narrow ? [name, div().text_size(11).text_color(t.dim).child(`${x.n} session${x.n === 1 ? "" : "s"}${sub ? `, ${sub}` : ""}`), dumbbell(x, v), difference]
          : [v_flex().w(190).flex_none().gap(2).child(name).child(div().truncate().text_size(11).text_color(t.dim).child(sub)),
            div().w(60).flex_none().text_right().text_size(13).child(String(x.n)), dumbbell(x, v), difference.w(130).flex_none().text_right()]))
        .when(on, (el) => el.child(breakdown(x)));
    };
    const switches = h_flex().flex_wrap().gap(8)
      .child(this.segmented(t, "sk-of", Object.entries(METRICS).map(([k, m]) => [k, m.short]), metric, (v) => { this.skillMetric = v; }))
      .child(this.segmented(t, "sk-by", [["skill", "Skills"], ["category", "Categories"]], by, (v) => { this.skillBy = v; this.skillSel = null; }));
    const caveat = div().text_size(12).text_color(t.muted).child("Each is compared with the same harnesses' sessions without it. A difference isn't proof the skill caused it.");
    return [head, this.card(t, "With the skill and without", switches, v_flex().gap(4).child(caveat).child(header).children(sorted.map(row)), this.about(t, "skills"))];
  },
};
