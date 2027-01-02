// Usage's building blocks, used by every tab: icons, segmented controls, cards, tiles, layout.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { HARNESS, MIX } from "./format.js";
import { infoDot } from "./info-dot.js"; // shared/info-dot.js
import { INFO } from "./metric-info.js";
import { PARTS } from "./thin-bar.js"; // shared/thin-bar.js

const PAGE = 880; // the page's column, centred in a wide panel

export const widgets = {
  icon(t, h, size) {
    const x = HARNESS[h];
    return x.tint ? svg(x.icon).size(size).flex_none().text_color(t.foreground) : image(x.icon).w(size).h(size).flex_none().rounded(4);
  },

  segmented(t, id, options, on, pick) {
    return h_flex().h(24).p(2).gap(2).flex_none().items_center().rounded(7).bg(t.raised).children(options.map(([v, label]) =>
      div().id(`${id}-${v}`).h(20).px(8).flex().items_center().rounded(5).text_size(12).cursor_pointer()
        .text_color(v === on ? t.foreground : t.muted).when(v === on, (el) => el.bg(t.background))
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { pick(v); cx.notify(); }).child(label)));
  },

  // The ⓘ of one of metric-info.js's cards, with this period's figures in it; one is open at a time.
  about(t, id, ...figures) {
    return infoDot(t, { mod: "usage", id, info: INFO[id](...figures), open: this.info === id, onOpen: (open, cx) => { this.info = open ? id : null; cx.notify(); } });
  },

  // The room a section has: the panel's width less the page's padding, and never wider than the page's column.
  inner() {
    return Math.min(this.width, PAGE + 40) - 40;
  },

  // A section: its title (with an ⓘ from about()), what sits at the right of it, the body. Space sets sections apart,
  // no box; in a narrow panel the right side goes under the title rather than being cut.
  card(t, title, right, body, about = null) {
    return v_flex().flex_none().gap(12)
      .child(h_flex().flex_wrap().min_h(28).gap_x(12).gap_y(6).items_center()
        .child(h_flex().gap(4).items_center().child(div().text_size(15).font_semibold().child(title)).when(Boolean(about), (el) => el.child(about)))
        .child(div().flex_1())
        .when(Boolean(right), (el) => el.child(div().max_w(this.inner()).child(right))))
      .child(body);
  },

  // The sentence a tab is about: *starred* words are its figures. Words wrap one by one.
  say(t, text) {
    return h_flex().flex_none().flex_wrap().gap_x(6).items_baseline().children(text.split(" ").map((w) => {
      const figure = /^\*(.+)\*([.,]?)$/.exec(w);
      return div().text_size(20).line_height("28px").text_color(figure ? t.foreground : t.muted).when(Boolean(figure), (el) => el.font_semibold())
        .child(figure ? figure[1] + figure[2] : w);
    }));
  },

  // Plain figures side by side: [label, value, sub, an ⓘ from about() or none] each, wrapping where there's no room.
  tileRow(t, specs) {
    return h_flex().flex_none().flex_wrap().gap_x(36).gap_y(14).items_start().children(specs.map(([label, value, sub, about]) => v_flex().gap(2).max_w(this.inner())
      .child(h_flex().gap(2).items_center().child(div().text_size(12).text_color(t.muted).child(label)).when(Boolean(about), (el) => el.child(about)))
      .child(div().text_size(15).font_semibold().child(value))
      .child(div().text_size(11).text_color(t.dim).child(sub))));
  },

  // A 100% bar of the token kinds, with a gap between parts.
  stack(t, m, w) {
    const tot = MIX.reduce((a, [k]) => a + (m[k] ?? 0), 0) || 1;
    return h_flex().w(w).h(PARTS).gap(1).rounded(PARTS / 2).overflow_hidden().bg(t.raised)
      .children(MIX.filter(([k]) => m[k]).map(([k, , ink]) => div().h(PARTS).w(Math.max(2, (m[k] / tot) * w - 1)).bg(ink)));
  },
};
