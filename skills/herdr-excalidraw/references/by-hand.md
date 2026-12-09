# Drawing by hand

For a small change, or a look the converter can't make. The layout rules in SKILL.md hold here too, and `--check` tests them.

## The file

- **The file is shared.** Keep every element you didn't add, change only yours, and write the whole file back in one write. If the user had unsaved strokes, the panel keeps them in its undo.
- **Elements** need `id` (unique), `type` (`rectangle`, `ellipse`, `diamond`, `text`, `arrow`, `line`), `x`, `y`, `width`, `height`; give `strokeColor`, `backgroundColor` (`"transparent"` or a palette fill), `fillStyle: "solid"`, `strokeWidth: 2`, `roughness: 1`, and `roundness: {"type": 3}` on rectangles. The panel fills in the rest.
- **Words in a shape** are a `text` element with `containerId` set to the shape's id, `textAlign: "center"`, `verticalAlign: "middle"`, `fontSize: 16`, `fontFamily: 5`, and the shape lists it in `boundElements` as `{"id": <text id>, "type": "text"}`. Make the shape big enough: width at least characters × 8.8 + 40, height at least lines × 20 + 28.
- **An arrow** has `x`, `y` at its start and `points` relative to that, the first `[0, 0]`. It binds with `startBinding` / `endBinding` = `{"elementId": <shape id>, "focus": 0, "gap": 6}`, its last point at least 50px from the one before (SKILL.md, heads at full size); each bound shape lists `{"id": <arrow id>, "type": "arrow"}` in `boundElements`. Its label is a free `text` element (`containerId: null`, `fontSize: 14`) beside its middle, sharing a `groupIds` entry with the arrow.
- **Its repo:** the converter files a drawing under the repo you ran it in (`appState.herdr_repos`, comma separated, `~` paths). Making one by hand, set that yourself, e.g. `"appState": {"viewBackgroundColor": "#ffffff", "herdr_repos": "~/code/shop"}`.
- **Its title:** set `"appState.herdr_title"` to a short human title (e.g. `"What are AI agents? · Lecture 1"`); the drawings window shows it instead of the file name until the person renames it.

## Every property, free to use by SKILL.md's "Teach with it"

- **Shapes:** `rectangle` (rounded with `roundness: {"type": 3}`, square with `null`), `ellipse`, `diamond`, `text`, `arrow`, `line` (an open path), `freedraw` (a pen stroke).
- **Lines:** `strokeColor` `#1e1e1e` (the default), `#e03131` red, `#2f9e44` green, `#1971c2` blue, `#f08c00` orange; `strokeStyle` `solid`, `dashed`, `dotted`; `strokeWidth` 1 thin, 2 bold, 4 extra bold; `roughness` 0 neat, 1 sketched, 2 rough.
- **Fills:** `backgroundColor` a light palette fill (`#ffc9c9`, `#b2f2bb`, `#a5d8ff`, `#ffec99`) or `"transparent"`; `fillStyle` `solid`, `hachure`, `cross-hatch`; `opacity` 0–100 to push something back.
- **Arrows:** `endArrowhead` and `startArrowhead` (both for two-way): `arrow`, `triangle`, `triangle_outline`, `bar`, `dot`, `circle`, `circle_outline`, `diamond`, `diamond_outline`, `crowfoot_one`, `crowfoot_many`, `crowfoot_one_or_many`, or `null`. A head draws at most half the arrow's last segment (`arrow` 25px, crow's feet 20, `diamond` 12, the rest 15).
- **Text:** `fontSize` 16 for words, 20, 28 or 36 for headings; `fontFamily` 5 (Excalifont, the one font the panel ships).
- **Through the converter:** DOT `color` (line colour), `style=dashed` or `dotted`, `style=filled` with `fillcolor`, `fontcolor`, `shape`. For anything else, convert, then edit the JSON.

The file format: <https://docs.excalidraw.com/docs/codebase/json-schema>.
