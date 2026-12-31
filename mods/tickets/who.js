// Picks who does a part of a ticket: the agent, its model and its effort. One for each part (building, reviewing), all alike.
// Left alone, model and effort are the agent's own defaults.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { exec } from "herdr";
import { HARNESS, effortName } from "./programs.js";
import { mark, segments } from "./marks.js";
import { matching, menu } from "./menu.js";

const LISTING = 60_000; // ms
const lists = {}; // h -> its models, once they've come: a window that closes takes its question with it
// shortcut: a model added later shows after a reload of Herdr; ask again after a while if that bites.
async function ask(h) {
  if (lists[h]) return lists[h];
  const { models } = HARNESS[h], r = await exec(models.ask[0], models.ask.slice(1), { timeout: LISTING });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").at(-1) || "It gave no list.");
  return lists[h] = models.read(r.stdout);
}

export class Who {
  /** id: of its controls; get, set: the { h, model, effort } it picks, kept by the window. */
  constructor({ id, get, set }) {
    this.id = id; this.get = get; this.set = set;
    this.open = null; // "model" | "effort"
    this.found = {}; // h -> its models, or the words why there are none
    this.search = InputState.new({ placeholder: "Filter" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.search.on("submit", (_e, cx) => { const [first] = matching(this.models(), this.search.value()); if (first) { this.pickModel(first.i); this.open = null; cx.notify(); } });
  }

  ask(cx) {
    const { h } = this.get();
    if (!h || Array.isArray(this.known(h))) return;
    cx.spawn(async (cx) => {
      const found = await ask(h).catch((e) => `Couldn't read ${HARNESS[h].name}'s models. ${e.message}`);
      this.found = { ...this.found, [h]: found };
      cx.notify();
    });
  }

  known(h) { return this.found[h] ?? HARNESS[h].models; }
  list() { const found = this.known(this.get().h); return Array.isArray(found) ? found : []; }
  models() { return [["Default", "as you set it"], ...this.list().map((m) => [m.name, m.from, m.id])]; }
  efforts() { const { h, model } = this.get(); return (model && this.list().find((m) => m.id === model)?.efforts) || HARNESS[h].efforts; }

  pickModel(i) {
    const now = this.get(), model = this.list()[i - 1] ?? null, takes = (model ?? HARNESS[now.h]).efforts;
    this.set({ ...now, model: model?.id ?? null, effort: takes.includes(now.effort) ? now.effort : null });
  }

  /** installed: the agents on this Mac. */
  render(t, installed) {
    const now = this.get(), { h, model, effort } = now, efforts = this.efforts(), list = this.list(), why = typeof this.found[h] === "string" ? this.found[h] : null;
    const opens = (which) => (on, cx) => { this.open = on ? which : null; if (on) this.ask(cx); if (on && which === "model") { this.search.set_value(""); this.search.focus(); } };
    return v_flex().flex_none().gap(6).items_end()
      .child(segments(t, this.id, installed.map((x) => [x, h_flex().gap(6).items_center().child(mark(t, x, 14)).child(HARNESS[x].name)]), h, (x) => { if (x !== h) this.set({ h: x, model: null, effort: null }); }))
      .child(h_flex().gap(6)
        .child(menu(t, { id: `${this.id}-model`, tip: "Which model it uses", label: model ? list.find((m) => m.id === model)?.name ?? model : "Default model", anchor: "top_right", open: this.open === "model", onOpen: opens("model"),
          choices: this.models(), chosen: model ? list.findIndex((m) => m.id === model) + 1 : 0, pick: (i) => this.pickModel(i), search: this.search, says: why ?? (list.length ? null : "Looking for its models…") }))
        .when(efforts.length > 0, (el) => el.child(menu(t, { id: `${this.id}-effort`, tip: "How hard it thinks", label: effort ? `${effortName(effort)} effort` : "Default effort", anchor: "top_right", open: this.open === "effort", onOpen: opens("effort"),
          choices: [["Default", "as you set it"], ...efforts.map((e) => [effortName(e), ""])], chosen: efforts.indexOf(effort) + 1, pick: (i) => this.set({ ...now, effort: efforts[i - 1] ?? null }) }))));
  }
}
