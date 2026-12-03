// status-plus: the status bar (bar.js) in the layout, the System popup (popup.js) when the bar opens this mod as a
// popup with props { popup: true, tab }, and the context popup (context-popup.js) with { popup: "context", answer }.
// One mod for all three, so they share lib.js.

import { View } from "gpui-kit";
import { props } from "herdr";
import { Bar } from "./bar.js";
import { Popup } from "./popup.js";
import { ContextPopup } from "./context-popup.js";

export default class StatusPlus extends View {
  init(_props, cx) {
    const popup = props()?.popup;
    this.face = popup === "context" ? new ContextPopup(cx) : popup ? new Popup(cx) : new Bar(cx);
  }

  render(cx) {
    return this.face.render(cx);
  }

  async close(cx) {
    await this.face.close?.(cx); // a popup gives the keyboard back; the bar has none
  }
}
