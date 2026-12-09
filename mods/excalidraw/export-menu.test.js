// The Export menu's contents (export-menu.js menuModel): the PNG's size and when it says small text blurs.
import { test, expect } from "bun:test";
import { menuModel, isExportKey } from "./export-menu.js";

const BIG = { width: 955, height: 4096, scale: 4096 / 10730 };

test("menuModel: the PNG's size, and a warning when it's below the drawn size", () => {
  const m = menuModel({ sizes: { whole: BIG }, scope: "whole", look: "canvas", exporting: null });
  expect(m.png.label).toBe("955 × 4096 px");
  expect(m.png.warning).toBe("38% of drawn size: small text blurs. Export a selection for full size.");
  expect(m.svg).toEqual({ label: "Save vector SVG", note: "Opens with zoom in a browser; GitHub and chats show it flat" });
});

test("menuModel: a selection at full size has no warning; scopes only when something is selected", () => {
  const sizes = { whole: BIG, selection: { width: 400, height: 200, scale: 2 } };
  const m = menuModel({ sizes, scope: "selection", look: "paper", exporting: null });
  expect(m.scopes).toEqual(["whole", "selection"]);
  expect(m.png).toEqual({ label: "400 × 200 px", warning: null });
  expect(m.look).toBe("paper");
  const none = menuModel({ sizes: { whole: BIG }, scope: "selection", look: "canvas", exporting: null });
  expect(none.scopes).toBe(null);
  expect(none.scope).toBe("whole");
});

test("menuModel: a selection below the drawn size warns without the selection hint", () => {
  const sizes = { whole: BIG, selection: { width: 4096, height: 2000, scale: 0.5 } };
  expect(menuModel({ sizes, scope: "selection", look: "canvas", exporting: null }).png.warning).toBe("50% of drawn size: small text blurs.");
});

test("menuModel: busy names the row that's running, so only it says Saving… (Copy and Save PNG are both PNGs)", () => {
  const at = (exporting) => menuModel({ sizes: { whole: BIG }, scope: "whole", look: "canvas", exporting });
  expect(at("copy").busy).toBe("copy");
  expect(at("png").busy).toBe("png");
  expect(at(null).busy).toBe(null);
  expect(at("copy").rows.map((r) => r.label)).toEqual(["Copying…", "Save PNG", "Save vector SVG"]);
  expect(at("svg").rows.map((r) => r.label)).toEqual(["Copy as PNG", "Save PNG", "Saving…"]);
  expect(at("svg").rows.map((r) => r.dim)).toEqual([true, true, false]);
});

test("menuModel: the last result stays in the menu, a reason in the warning colour", () => {
  const at = (done) => menuModel({ sizes: { whole: BIG }, scope: "whole", look: "canvas", exporting: null, done });
  expect(at({ text: "Saved checkout.svg to Downloads" }).status).toEqual({ text: "Saved checkout.svg to Downloads", error: false });
  expect(at({ text: "Not a directory", error: true }).status).toEqual({ text: "Not a directory", error: true });
  expect(at(null).status).toBe(null);
});

test("isExportKey: ⌥⌘E by its modifiers, whatever order the keystroke spells them in", () => {
  const m = (o) => ({ shift: false, control: false, alt: false, platform: false, function: false, ...o });
  expect(isExportKey({ key: "e", keystroke: "alt-cmd-e", modifiers: m({ alt: true, platform: true }) })).toBe(true);
  expect(isExportKey({ key: "e", keystroke: "cmd-e", modifiers: m({ platform: true }) })).toBe(false); // Jump
  expect(isExportKey({ key: "e", keystroke: "cmd-shift-e", modifiers: m({ platform: true, shift: true }) })).toBe(false); // the Excalidraw tab
  expect(isExportKey({ key: "e", keystroke: "alt-cmd-shift-e", modifiers: m({ alt: true, platform: true, shift: true }) })).toBe(false);
});
