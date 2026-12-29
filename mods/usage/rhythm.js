// Usage's Rhythm tab: when you start work, agents at once, run lengths and weekdays.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { alpha } from "./charts.js";
import { levels, addDays, LONGEST } from "./lib.js";
import { WD, LEVEL, pct, date, mins, hh } from "./format.js";

export const rhythm = {
  // When runs start and how long they last, in a sentence; the rest as figures.
  rhythmHead(t, r) {
    const x = r.rhythm, hrs = r.punch.reduce((a, row) => a.map((n, i) => n + row[i]), Array(24).fill(0)), busy = Math.max(...hrs) ? hrs.indexOf(Math.max(...hrs)) : null;
    const start = busy == null ? "" : `Most runs start around *${hh(busy)}*`, typical = x.medianMin == null ? "" : `a typical one lasts *${mins(x.medianMin).replace(" ", "\u00a0")}*`;
    const line = start && typical ? `${start} and ${typical}.` : start || typical ? `${start || typical}.` : "No run started in this period.";
    return v_flex().flex_none().gap(6).child(this.say(t, line))
      .child(div().text_size(12).text_color(t.muted).child(`Usually ${x.typicalParallel} agent${x.typicalParallel === 1 ? "" : "s"} at once, ${x.peakParallel} at the most on one day.`))
      .child(this.tileRow(t, [
        ["Longest run", x.longestMin >= LONGEST ? "8h or more" : mins(x.longestMin), ""],
        ["Runs per active day", x.perDay.toFixed(1), `${pct(x.weekend)} on weekends`],
      ]));
  },

  // Horizontal bars stacked down the card: a label, the bar, the count.
  bars(t, title, sub, items) {
    const max = Math.max(1, ...items.map(([, n]) => n));
    return this.card(t, title, div().text_size(11).text_color(t.dim).child(sub), v_flex().gap(4).children(items.map(([label, n]) => h_flex().h(22).gap(8).items_center()
      .child(div().w(72).flex_none().text_size(11).text_color(t.muted).child(label))
      .child(div().flex_1().min_w(0).h(10).rounded(3).bg(t.raised).child(div().h(10).rounded(3).min_w(2).w(`${(n / max) * 100}%`).bg(alpha(t.done, 0.85))))
      .child(div().w(32).flex_none().text_right().text_size(11).text_color(t.dim).child(String(n))))));
  },

  // Days down, hours across; under it, the day split in four. Press or drag cells, a day (its name: every hour) or an
  // hour (its number: every day) to pick them.
  punch(t, r0, r) {
    const slots = this.sel?.kind === "slots", grid = (slots ? r0 : r).punch, lvl = levels(grid.flat()), x = this.hoverPunch;
    const hrs = r.punch.reduce((a, row) => a.map((n, i) => n + row[i]), Array(24).fill(0)), all = hrs.reduce((a, n) => a + n, 0) || 1;
    const parts = [["Night", 0], ["Morning", 6], ["Afternoon", 12], ["Evening", 18]].map(([label, h0]) => [label, hrs.slice(h0, h0 + 6).reduce((a, n) => a + n, 0) / all]);
    const pick = (el, at, onHover) => this.pick(el, "slots", at, onHover);
    const cw = Math.max(7, Math.floor((this.inner() - 34) / 24) - 2), hours = Array.from({ length: 24 }, (_, h) => h);
    const every = cw * 6 >= 72 ? 3 : 6; // an hour's label needs about 3 cells' width, more when they're thin
    return this.card(t, "When you start work", null, v_flex().gap(2)
      .child(h_flex().gap(2).pl(36).children(hours.map((h) => pick(div().id(`punch-h-${h}`).w(cw).h(14).flex_none().text_size(11).whitespace_nowrap().text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).child(h % every ? "" : String(h).padStart(2, "0")), [[0, 6], [h, h]]))))
      .children(WD.map((w, d) => h_flex().gap(2).items_center()
        .child(pick(div().id(`punch-d-${d}`).w(34).flex_none().text_size(11).text_color(t.muted).hover((s) => s.text_color(t.foreground)).child(w), [[d, d], [0, 23]]))
        // Hours not picked keep their level in grey (as the calendar's days): faded, a quiet hour would look empty.
        .children(grid[d].map((n, h) => pick(div().id(`punch-${d}-${h}`).w(cw).h(20).flex_none().rounded(3)
          .bg(n ? alpha(slots && !this.sel.keys.has(d * 24 + h) ? t.muted : t.done, LEVEL[lvl(n)]) : t.raised)
          .when(x?.d === d && x?.h === h, (el) => el.border(1).border_color(t.foreground)), [[d, d], [h, h]],
          (on) => { if (on) this.hoverPunch = { d, h, n }; else if (this.hoverPunch?.d === d && this.hoverPunch?.h === h) this.hoverPunch = null; })))))
      .child(div().h(20).pt(4).truncate().text_size(11).text_color(t.muted)
        .child(x ? `${WD[x.d]} ${hh(x.h)}: ${x.n} session${x.n === 1 ? "" : "s"}` : slots ? `${r.tiles.sessions} session${r.tiles.sessions === 1 ? "" : "s"} picked` : "drag to pick hours"))
      .child(h_flex().flex_wrap().gap_x(20).gap_y(4).pt(4).children(parts.map(([label, share]) => h_flex().gap(6).items_center().text_size(12)
        .child(div().text_color(t.muted).child(label)).child(div().child(pct(share)))))));
  },

  // The busiest moment of each day (each week, past 120 days, so bars never overflow): how many agents ran at once.
  parallel(t, r0, r) {
    const daily = (this.sel?.kind === "days" ? r0 : r).rhythm.daily, step = daily.length > 120 ? 7 : 1;
    const bins = [];
    for (let i = 0; i < daily.length; i += step) bins.push({ t: daily[i].t, n: Math.max(...daily.slice(i, i + step).map((d) => d.n)) });
    const max = Math.max(1, ...bins.map((d) => d.n)), x = bins.find((d) => d.t === this.hoverPeak);
    return this.card(t, "Agents at once", div().text_size(11).text_color(t.dim).child(`peak ${r.rhythm.peakParallel} · typical ${r.rhythm.typicalParallel} on active days`), v_flex().gap(6)
      .child(h_flex().h(56).gap(1).items_end().overflow_hidden().children(bins.map((d) => {
        const at = [d.t, step === 7 ? Math.min(addDays(d.t, 6), this.last) : d.t];
        return this.pick(div().id(`peak-${d.t}`).flex_1().min_w(0).h(56).flex().items_end().when(!this.lit(at), (el) => el.opacity(0.3)), "days", at,
          (on) => { if (on) this.hoverPeak = d.t; else if (this.hoverPeak === d.t) this.hoverPeak = null; })
          .child(div().w_full().rounded(2).h(d.n ? Math.max(3, (d.n / max) * 56) : 2).bg(d.n ? alpha(t.accent, this.hoverPeak === d.t ? 1 : 0.75) : t.raised));
      })))
      .child(h_flex().justify_between().text_size(11).text_color(t.dim)
        .child(date(bins[0]?.t ?? Date.now()))
        .child(div().text_color(t.muted).child(x ? `${step === 7 ? "Week of" : WD[(new Date(x.t).getDay() + 6) % 7]} ${date(x.t)}: ${x.n} at once` : "press or drag to pick days"))
        .child(date(bins.at(-1)?.t ?? Date.now()))), this.about(t, "parallel", r));
  },
};
