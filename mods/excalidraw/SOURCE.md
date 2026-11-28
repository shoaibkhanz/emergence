# Where this mod comes from

`main.js`, `icons/` and `fonts/` are copied from the Excalidraw mod in
[VladTemp27/herdr-orca](https://github.com/VladTemp27/herdr-orca/tree/4e3c9ea921f2f5c8ef8ee09b4925adee31a9c799/mods/excalidraw)
at commit `4e3c9ea`. The mod is © 2026 coyaSONG, MIT (`LICENSE`); it bundles Excalidraw's `@excalidraw/math`,
`@excalidraw/common` and `@excalidraw/element` (MIT, `LICENSE-excalidraw.txt`) and the Excalifont font (OFL, `fonts/OFL.txt`).

Our changes are kept out of the copied bundle where we can: the theme (`theme.js`) and the agent handoff
(`handoff.js`) and the SVG/PNG export (`export.js`) are our own files, called from a few lines in `main.js` marked
`// herdr-mods:`.

Herdr's zoom (`coords.js`): the copied bundle drew its shapes (PathBuilder paths) at the pointer's scale, the view's
zoom times Herdr's. Herdr zooms paths itself, as it does divs (docs/platform-notes.md), so at any Herdr zoom other
than 1 every shape and arrow sat that factor further from the origin than its words: labels out of their boxes. Our
`main.js` draws shapes, the live layer and the background at the view's zoom (`pathScale`) and keeps the pointer and
the canvas size at the view's zoom times Herdr's (`scale()`, `pointerScale`). Upstream at `4e3c9ea` and its current
`main` still have the bug. Exports were never affected: they draw at scale 1.

