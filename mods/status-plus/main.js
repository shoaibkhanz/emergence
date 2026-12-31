// status-plus: the status bar (bar.js) in the layout, the System popup (popup.js) when the bar opens this mod as a
// popup with props { popup: true, tab }, and the context popup (context-popup.js) with { popup: "context", answer } and the model card (model-popup.js) with { popup: "model", answer }.
// One mod for them all, so they share lib.js.

import { View } from "gpui-kit";
import { props } from "herdr";
import { Bar } from "./bar.js";
import { Popup } from "./popup.js";
import { ContextPopup } from "./context-popup.js";
import { ModelPopup } from "./model-popup.js";

export default class StatusPlus extends View {
  init(_props, cx) {
    const popup = props()?.popup;
    this.face = popup === "context" ? new ContextPopup(cx) : popup === "model" ? new ModelPopup(cx) : popup ? new Popup(cx) : new Bar(cx);
  }

  render(cx) {
    return this.face.render(cx);
  }

  async close(cx) {
    await this.face.close?.(cx); // a popup gives the keyboard back; the bar has none
  }
}
