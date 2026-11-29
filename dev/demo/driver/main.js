// The demo's driver, dev only: linked into the demo's home by dev/demo, never installed. `demo-driver.go` runs the steps
// in <app>/data/demo.json, in order: ["shared", key, value], ["open", openOverlay's argument], ["run", command, args],
// ["close"] (the overlays it opened, newest first). It does nothing in a home that isn't the demo's.
import { View, div } from "gpui-kit";
import { appHome, closeOverlay, nextCommand, openOverlay, readTextFile, run, setShared } from "herdr";

export default class Driver extends View {
  init(_props, cx) {
    this.opened = [];
    cx.spawn(async () => {
      for (;;) {
        if ((await nextCommand()) !== "go" || !appHome().includes("emdemo")) continue;
        for (const [what, a, b] of JSON.parse(await readTextFile(`${appHome()}/data/demo.json`))) {
          if (what === "shared") setShared(a, b);
          else if (what === "open") this.opened = [...this.opened, openOverlay(a)];
          else if (what === "run") run(a, b ?? {});
          else if (what === "close") { for (const id of this.opened.toReversed()) closeOverlay(id); this.opened = []; }
        }
      }
    });
  }

  render() { return div(); }
}
