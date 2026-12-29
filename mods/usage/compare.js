// Usage's Compare tab: smooth runs against cost, and work that held up, per harness x model, and by kind of work; cost anatomy.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { radar, alpha } from "./charts.js";
import { KINDS } from "./lib.js";
import { columnsOf } from "./columns.js";
import { thousands, HARNESS, MIX, short, pct } from "./format.js";

const NARROW = 560, WIDE = 920; // px: under NARROW a row is a name and its figures; columns stop growing at WIDE

export const compare = {
  // Model comparison, after Artificial Analysis' success-vs-cost charts, but of smooth runs (too little
  // work is tested per pair to plot what held up): their rate up, cost of one smooth run across (log), one dot per harness x main model sized by runs, its 95% interval as a line.
  compare(t, r) {
    const chip = (id, label, n) => {
      const on = this.kind === id;
      return h_flex().id(`kind-${id ?? "all"}`).h(24).px(8).gap(5).flex_none().items_center().rounded(6).cursor_pointer().border(1)
        .border_color(on ? t.accent : t.border).when(on, (el) => el.bg(alpha(t.accent, 0.1))).text_size(12).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.kind = id; cx.notify(); })
        .child(label).child(div().text_size(11).text_color(t.dim).child(String(n)));
    };
    const same = h_flex().id("score-same").h(24).px(8).gap(6).flex_none().items_center().rounded(6).cursor_pointer().border(1)
      .border_color(this.same ? t.accent : t.border).text_size(12).text_color(this.same ? t.foreground : t.muted)
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.same = !this.same; cx.notify(); })
      .child(div().size(10).rounded(3).border(1).border_color(this.same ? t.accent : t.input).when(this.same, (el) => el.bg(t.accent))).child("Same repos only");
    const total = Object.values(r.kinds).reduce((a, n) => a + n, 0);
    const kinds = h_flex().flex_wrap().gap(6).items_center().child(chip(null, "All work", total))
      .children(KINDS.filter(([k]) => r.kinds[k]).map(([k, label]) => chip(k, label, r.kinds[k]))).child(div().flex_1()).child(same);

    const rows = r.score, byCost = rows.some((x) => x.cps != null);
    const xOf = (x) => (byCost ? x.cps : x.tps), money = (v) => (byCost ? `$${v < 10 ? v.toFixed(2) : thousands(v)}` : short(v));
    const plotted = rows.filter((x) => xOf(x) > 0); // log scale: a zero would put every dot at NaN
    const W = Math.max(240, this.inner()), H = 210, L = 40, B = 22, PW = W - L - 12, PH = H - B - 10;
    let chart = null;
    if (plotted.length) {
      const vs = plotted.map(xOf), lo = Math.min(...vs) / 1.6, hi = Math.max(...vs) * 1.6;
      const ymin = Math.max(0, Math.floor(Math.min(...plotted.map((x) => x.smooth.lo)) * 10) / 10);
      const X = (v) => L + ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * PW, Y = (p) => 10 + (1 - (p - ymin) / (1 - ymin || 1)) * PH;
      const maxN = Math.max(...plotted.map((x) => x.n));
      const ticks = [ymin, (ymin + 1) / 2, 1];
      chart = div().relative().w(W).h(H)
        .children(ticks.map((p) => div().absolute().left(L).top(Y(p)).w(PW).h(1).bg(t.border)))
        .children(ticks.map((p) => div().absolute().left(0).top(Y(p) - 7).w(L - 8).text_size(10).text_color(t.dim).child(pct(p))))
        // each tick under its own value (the range is padded past the cheapest and dearest, so the ends aren't them)
        .children([lo * 1.6, Math.sqrt(lo * hi), hi / 1.6].map((v) => div().absolute().top(H - B + 6).left(Math.max(L, Math.min(L + PW - 48, X(v) - 24))).w(48).text_center().text_size(10).text_color(t.dim).child(money(v))))
        .children(plotted.map((x) => {
          const key = `${x.h}|${x.model}`, s = 10 + 14 * Math.sqrt(x.n / maxN), cx_ = X(xOf(x)), on = this.hoverRow === key;
          return div().absolute().left(0).top(0).size_full()
            .child(div().absolute().left(cx_ - 1).top(Y(x.smooth.hi)).w(2).h(Math.max(2, Y(x.smooth.lo) - Y(x.smooth.hi))).bg(alpha(HARNESS[x.h].color, 0.45)))
            .child(div().id(`dot-${key}`).absolute().left(cx_ - s / 2).top(Y(x.smooth.p) - s / 2).size(s).rounded(s).bg(HARNESS[x.h].color)
              .border(2).border_color(on ? t.foreground : t.surface).cursor_pointer()
              .on_hover((h, cx) => { if (h) this.hoverRow = key; else if (this.hoverRow === key) this.hoverRow = null; cx.notify(); }));
        }));
    }
    const focus = rows.find((x) => `${x.h}|${x.model}` === this.hoverRow) ?? rows[0];
    const readout = !focus ? null : h_flex().flex_wrap().min_h(20).gap_x(8).gap_y(2).items_center().text_size(12)
      .child(this.icon(t, focus.h, 14)).child(div().font_semibold().child(`${HARNESS[focus.h].name} · ${focus.model}`))
      .child(div().text_color(t.muted).child(`${pct(focus.smooth.p)} smooth (${pct(focus.smooth.lo)}–${pct(focus.smooth.hi)}) · ${xOf(focus) != null ? `${money(xOf(focus))} per smooth run` : "no cost recorded"} · ${focus.loops} tool loops per run · ${focus.n} runs`));

    const narrow = this.inner() < NARROW, cols = columnsOf("compare", Math.min(this.width, WIDE));
    const held = (x) => (x.lasted?.rate ? this.ci(t, x.lasted.rate, t.done)
      : div().w(108).flex_none().text_size(11).text_color(t.dim).child(x.lasted?.tested ? `${x.lasted.held} of ${x.lasted.tested}, too few` : x.lasted ? "None tested" : "Not read yet"));
    const costName = byCost ? "Per smooth run" : "Tokens per smooth run", cost = (x) => (xOf(x) != null ? money(xOf(x)) : "Not recorded");
    // Each column: its id (columns.js), name, width, what it sorts by (higher first) if it sorts, and a row's cell.
    const all = [["runs", "Runs", 36, (x) => x.n, (x) => div().w(36).flex_none().text_size(12).child(String(x.n))],
      ["smooth", "Ran smoothly", 108, (x) => x.smooth.p, (x) => this.ci(t, x.smooth, t.done)],
      ["held", "Still there later", 108, (x) => x.lasted?.rate?.p ?? -1, held],
      ["cost", costName, 104, (x) => -(xOf(x) ?? Infinity), (x) => div().w(104).flex_none().text_size(12).when(xOf(x) == null, (el) => el.text_color(t.dim)).child(cost(x))],
      ["loops", "Tool loops", 64, null, (x) => div().w(64).flex_none().text_size(12).child(String(x.loops))],
      ["commit", "Led to a commit", 108, null, (x) => this.ci(t, x.commit, t.accent)]];
    const by = all.find(([id]) => id === (this.sortBy ?? "runs"))[3];
    const sorted = [...rows].sort((a, b) => by(b) - by(a)); // equal (or unknown) stay most used first
    const sorts = (id, label) => div().id(`cmp-h-${id}`).cursor_pointer().text_color(this.sortBy === id || (!this.sortBy && id === "runs") ? t.foreground : t.dim)
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.sortBy = id; cx.notify(); }).child(label + ((this.sortBy ?? "runs") === id ? " ↓" : ""));
    const hover = (el, x) => el.when(this.hoverRow === `${x.h}|${x.model}`, (e) => e.bg(t.hover))
      .on_hover((h, cx) => { const key = `${x.h}|${x.model}`; if (h) this.hoverRow = key; else if (this.hoverRow === key) this.hoverRow = null; cx.notify(); });
    const who = (x) => h_flex().min_w(0).gap(6).items_center().child(div().size(8).rounded(4).flex_none().bg(HARNESS[x.h].color)).child(this.icon(t, x.h, 14))
      .child(div().flex_none().text_size(12).child(HARNESS[x.h].name)).child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(x.model));
    // Narrow: the name has its line, and every figure is under it, in words.
    const rate = (w) => `${pct(w.p)} (likely ${pct(w.lo)}–${pct(w.hi)})`;
    const words = (x) => [`${x.n} run${x.n === 1 ? "" : "s"}`, `Ran smoothly ${rate(x.smooth)}`,
      x.lasted?.rate ? `Still there later ${rate(x.lasted.rate)}` : x.lasted?.tested ? `Still there later: ${x.lasted.held} of ${x.lasted.tested}, too few` : x.lasted ? "Still there later: none tested" : "Still there later: not read yet",
      `${costName}: ${cost(x)}`, `${x.loops} tool loops`, x.commit ? `Led to a commit ${rate(x.commit)}` : "Led to a commit: unknown"];
    const table = narrow
      ? v_flex().gap(4).child(h_flex().flex_wrap().gap_x(12).text_size(11).child(div().text_color(t.dim).child("Sort by"))
          .children(all.filter(([, , , key]) => key).map(([id, label]) => sorts(id, label))))
        .children(sorted.map((x) => hover(v_flex().id(`score-${x.h}-${x.model}`), x).py(6).gap(3).border_b(1).border_color(t.border).child(who(x))
          .child(h_flex().flex_wrap().gap_x(12).gap_y(2).text_size(11).text_color(t.muted).children(words(x).map((w) => div().child(w))))))
      : v_flex().gap(2)
        .child(h_flex().h(24).gap(8).items_center().text_size(11).border_b(1).border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child("Harness and model"))
          .children(all.filter(([id]) => cols.has(id)).map(([id, label, w, key]) => div().w(w).flex_none().child(key ? sorts(id, label) : div().text_color(t.dim).child(label)))))
        .children(sorted.map((x) => hover(h_flex().id(`score-${x.h}-${x.model}`), x).h(30).gap(8).items_center().rounded(6).child(who(x).flex_1())
          .children(all.filter(([id]) => cols.has(id)).map(([, , , , cell]) => cell(x)))));
    const verdict = !rows.length ? "Not enough runs here yet: a harness × model needs 3 or more."
      : "Smooth isn't the same as good. Still there later is closer: work still there after its project changed on 7 more days. It shows counts until 5 pieces are tested.";
    return v_flex().flex_none().gap(30)
      .child(v_flex().gap(16).child(kinds).child(this.card(t, "Model comparison", null, v_flex().gap(10).child(table)
        .when(Boolean(verdict), (el) => el.child(div().text_size(12).text_color(t.muted).child(verdict))), this.about(t, "models", r))))
      .child(this.card(t, "Smooth runs against cost", div().text_size(11).text_color(t.dim).child(`Smoother and cheaper is up and left. Across: ${byCost ? "cost of one smooth run" : "tokens per smooth run"}, log scale`), v_flex().gap(8)
        .child(chart ?? div().text_center().text_size(12).text_color(t.dim).child("Nothing to plot: no harness × model has 3 runs here."))
        .when(Boolean(readout), (el) => el.child(readout))))
      .when(rows.length > 0, (el) => el.child(this.anatomy(t, r)));
  },

  // Where each harness and model runs smoothly, two ways. A grid first, pairs by kind of work, for "who gets
  // through Build without trouble?": each cell's smooth-run rate as its tint, the smoothest in each column
  // outlined. Then a radar per pair (10+
  // sessions, the six busiest) with each kind's numbers beside it, two to a row, for each pair's shape. A kind needs 5+
  // runs to be measured; smoothest and roughest go by the low end of the rate's interval.
  strengthsCard(t, r) {
    const W = this.inner(), list = r.strengths, name = (k) => KINDS.find(([x]) => x === k)[1];
    const color = (x) => HARNESS[x.h]?.color ?? t.accent, rate = (v) => `${pct(v.smooth)} (${v.ok}/${v.n})`;
    // Hovering a cell or row: its numbers in a readout, in the card's own type (Herdr's tooltips are one plain line).
    const key = (x, k) => `${x.h}|${x.model}|${k}`, hovered = this.strHover;
    const hover = (el, x, k) => el.on_hover((on, cx) => {
      if (on) this.strHover = key(x, k); else if (this.strHover === key(x, k)) this.strHover = null;
      cx.notify();
    });
    const detail = (x, k, label, v, withPair) => h_flex().flex_wrap().gap_x(6).gap_y(2).items_baseline().text_size(12)
      .when(withPair, (el) => el.child(div().font_medium().child(`${HARNESS[x.h]?.name ?? x.h} · ${x.model}`)))
      .child(div().font_medium().text_color(withPair ? t.muted : t.foreground).child(label))
      .child(div().text_color(t.foreground).child(v.smooth == null ? `${v.n} run${v.n === 1 ? "" : "s"}: under the 5 needed to score it`
        : `${v.ok} of ${v.n} runs smooth (${pct(v.smooth)})`));
    const at = hovered ? list.flatMap((x) => KINDS.map(([k, label]) => ({ x, k, label }))).find((c) => key(c.x, c.k) === hovered) : null;
    const best = Object.fromEntries(KINDS.map(([k]) => {
      const m = list.filter((x) => x.kinds[k].smooth != null).sort((a, b) => b.kinds[k].lo - a.kinds[k].lo);
      return [k, m.length > 1 ? m[0] : null];
    }));
    const who = (x) => h_flex().w(Math.min(300, W * 0.3)).flex_none().gap(6).items_center().text_size(12)
      .child(this.icon(t, x.h, 14)).child(div().flex_none().font_medium().child(HARNESS[x.h]?.name ?? x.h))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(x.model));
    const over = W < NARROW, names = over ? 0 : Math.min(300, W * 0.3);
    const tight = (W - names) / KINDS.length - 4 < 44; // no room for "37 runs" in a cell: the number alone
    const grid = v_flex().gap(4)
      .child(h_flex().gap(4).when(!over, (el) => el.child(div().w(names).flex_none()))
        .children(KINDS.map(([, label]) => div().flex_1().min_w(0).truncate().text_center().text_size(11).text_color(t.dim).child(label))))
      .children(list.map((x) => (over ? v_flex().gap(4).child(who(x).w(W)) : h_flex().gap(4).items_center().child(who(x))).child(h_flex().flex_1().gap(4).children(KINDS.map(([k, label]) => {
        const v = x.kinds[k], on = best[k] === x;
        const lit = hovered === key(x, k);
        return hover(v_flex().id(`str-${x.h}-${x.model}-${k}`), x, k).flex_1().min_w(0).h(40).items_center().justify_center().rounded(6)
          .bg(v.smooth == null ? t.raised : alpha(t.done, 0.12 + 0.55 * v.smooth))
          .border(1).border_color(lit ? t.accent : on ? t.foreground : alpha(t.border, 0))
          .child(div().text_size(12).font_medium().text_color(v.smooth == null ? t.dim : t.foreground).child(v.smooth == null ? "" : pct(v.smooth)))
          .child(div().text_size(11).text_color(v.smooth == null ? t.dim : t.muted).child(!v.n ? "" : tight ? String(v.n) : `${v.n} run${v.n === 1 ? "" : "s"}`));
      })))));
    // two to a row from 900pt; a tile from 440pt carries its table beside a 190pt radar
    const cols = W >= 900 ? Math.min(2, list.length) : 1, tw = (W - 12 * (cols - 1)) / cols, wide = tw >= 440;
    const size = wide ? 190 : Math.min(230, tw - 20);
    const table = (x) => v_flex().flex_1().min_w(0).gap(6).justify_center().children(KINDS.map(([k, label]) => {
      const v = x.kinds[k];
      return hover(h_flex().id(`strow-${x.h}-${x.model}-${k}`), x, k).h(20).px(4).gap(8).items_center().rounded(4).text_size(12)
        .when(hovered === key(x, k), (el) => el.bg(t.hover))
        .child(div().w(84).flex_none().text_color(v.smooth == null ? t.dim : t.foreground).child(label))
        .child(div().flex_1().h(6).rounded(3).bg(t.raised).child(div().h(6).rounded(3).w(`${Math.round((v.smooth ?? 0) * 100)}%`).bg(color(x))))
        .child(div().w(40).flex_none().text_right().text_color(v.smooth == null ? t.dim : t.foreground).child(v.smooth == null ? "–" : pct(v.smooth)))
        .child(div().w(52).flex_none().text_right().text_size(11).text_color(t.dim).child(`${v.n} run${v.n === 1 ? "" : "s"}`));
    }));
    const tile = (x) => v_flex().flex_1().min_w(0).p(12).gap(6).rounded(8).border(1).border_color(t.border)
      .child(h_flex().w_full().gap(8).items_center().child(who(x).flex_1()).child(div().flex_none().text_size(11).text_color(t.dim).child(`${x.n} runs`)))
      .child(h_flex().w_full().gap(16).items_center().justify_center()
        .child(radar(t, { size, labels: KINDS.map(([, label]) => label), values: KINDS.map(([k]) => x.kinds[k].smooth), color: color(x) }))
        .when(wide, (el) => el.child(table(x))))
      // the footer: the hovered row's numbers while one is, else smoothest and roughest
      .child(at && at.x === x // two lines tall either way, for the same reason as the grid's readout
        ? div().h(34).overflow_hidden().child(detail(x, at.k, at.label, x.kinds[at.k], false))
        : h_flex().w_full().h(34).items_start().gap(8).justify_between().text_size(11)
          .child(div().truncate().text_color(t.done).child(x.best ? `Smoothest: ${name(x.best)} ${rate(x.kinds[x.best])}` : "Too few runs of any one kind"))
          .child(div().truncate().text_color(t.muted).child(x.worst ? `Roughest: ${name(x.worst)} ${rate(x.kinds[x.worst])}` : "")));
    const rows = [];
    for (let i = 0; i < list.length; i += cols) rows.push(h_flex().gap(12).items_stretch().children(list.slice(i, i + cols).map(tile)));
    // under the grid: the hovered cell's numbers, else what hovering gives. Two lines tall whatever it says, so a long
    // detail that wraps doesn't push the radars down and slide another cell under the pointer.
    const readout = div().h(36).overflow_hidden().child(at
      ? detail(at.x, at.k, at.label, at.x.kinds[at.k], true)
      : div().text_size(12).text_color(t.dim).child("Hover a cell for its runs."));
    return this.card(t, "Smooth runs by kind of work", div().text_size(11).text_color(t.dim).child("A kind needs 5 runs. Outlined: smoothest in its column"),
      v_flex().gap(16).children(list.length > 1 ? [v_flex().gap(8).child(grid).child(readout)] : []).children(rows));
  },

  // What the spend is made of, per harness x main model: the token mix and what a token, an output token and a
  // run that led to a commit cost. Agent loops re-read their context every step, so read per written dominates.
  anatomy(t, r) {
    // The names give way before the token bar does: 122 to 210 wide beside a bar of 80 or more.
    const rows = r.score, W = this.inner(), cols = columnsOf("anatomy", Math.min(this.width, WIDE)), left = W - cols.size * 80 - 8;
    const name = Math.max(122, Math.min(210, left - 80)), bar = left - name;
    const head = (label, w) => div().w(w).flex_none().text_size(11).text_color(t.dim).child(label);
    const usd = (v, d = 2) => (v == null ? "–" : `$${v < 10 ? v.toFixed(d) : thousands(v)}`);
    const legend = h_flex().flex_wrap().pt(6).gap(12).items_center().children(MIX.map(([, label, ink]) => h_flex().gap(5).items_center().text_size(11).text_color(t.muted).child(div().size(10).rounded(2).bg(ink)).child(label)));
    const info = this.about(t, "anatomy", r);
    if (W < NARROW) {
      return this.card(t, "Cost anatomy", null, v_flex().gap(4).children(rows.map((x) => v_flex().id(`anat-${x.h}-${x.model}`).py(6).gap(4).border_b(1).border_color(t.border)
        .child(h_flex().gap(6).items_center().child(div().size(8).rounded(4).flex_none().bg(HARNESS[x.h].color)).child(this.icon(t, x.h, 14)).child(div().min_w(0).truncate().text_size(12).child(x.model)))
        .child(this.stack(t, x.mix, W, 12))
        .child(h_flex().flex_wrap().gap_x(12).text_size(11).text_color(t.muted).children([`$ / 1M tok ${usd(x.per1M)}`, `$ / 1K out ${usd(x.per1kOut, 3)}`,
          `Read : write ${x.readPerOut == null ? "–" : `${Math.round(x.readPerOut)} : 1`}`, `$ / commit ${usd(x.perCommit)}`].map((w) => div().child(w)))))).child(legend), info);
    }
    return this.card(t, "Cost anatomy", null, v_flex().gap(4)
      .child(h_flex().h(20).gap(8).items_center().child(div().w(name).flex_none().truncate().text_size(11).text_color(t.dim).child("Harness · main model"))
        .child(head("Token mix", bar)).child(head("$ / 1M tok", 72)).when(cols.has("per1kOut"), (el) => el.child(head("$ / 1K out", 72)))
        .when(cols.has("readPerOut"), (el) => el.child(head("Read : write", 72))).when(cols.has("perCommit"), (el) => el.child(head("$ / commit", 72))))
      .children(rows.map((x) => h_flex().id(`anat-${x.h}-${x.model}`).h(28).gap(8).items_center()
        .child(h_flex().w(name).flex_none().min_w(0).gap(6).items_center().child(div().size(8).rounded(4).flex_none().bg(HARNESS[x.h].color)).child(this.icon(t, x.h, 14))
          .child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(x.model)))
        .child(this.stack(t, x.mix, bar, 12))
        .child(div().w(72).flex_none().text_size(12).child(usd(x.per1M)))
        .when(cols.has("per1kOut"), (el) => el.child(div().w(72).flex_none().text_size(12).child(usd(x.per1kOut, 3))))
        .when(cols.has("readPerOut"), (el) => el.child(div().w(72).flex_none().text_size(12).child(x.readPerOut == null ? "–" : `${Math.round(x.readPerOut)} : 1`)))
        .when(cols.has("perCommit"), (el) => el.child(div().w(72).flex_none().text_size(12).child(usd(x.perCommit))))))
      .child(legend), info);
  },
  // The rate as a dot on the range it likely lies in (95%): a long line, few runs.
  ci(t, w, color) {
    const W = 64;
    if (!w) return div().w(W + 44).text_size(11).text_color(t.dim).child("–");
    return h_flex().w(W + 44).gap(6).items_center()
      .child(div().relative().w(W).h(12)
        .child(div().absolute().top(6).left(0).w(W).h(1).bg(t.border))
        .child(div().absolute().top(5).h(3).rounded(2).left(w.lo * W).w(Math.max(2, (w.hi - w.lo) * W)).bg(alpha(color, 0.45)))
        .child(div().absolute().top(2).size(8).rounded_full().left(Math.max(0, Math.min(W - 8, w.p * W - 4))).bg(color)))
      .child(div().text_size(12).child(pct(w.p)));
  },
};
