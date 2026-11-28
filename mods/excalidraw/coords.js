// herdr-mods: Herdr's units for this canvas (docs/platform-notes.md). Divs and PathBuilder paths are in logical px:
// Herdr applies its zoom to both. Pointer positions and on_size_change are in real px (its zoom applied). So the
// canvas draws its shapes at the view's zoom, like its words, and reads the pointer at the view's zoom times
// Herdr's. The copied bundle drew paths at the pointer's scale, so at a Herdr zoom other than 1 every shape sat
// that much further from its label (upstream herdr-orca does the same; SOURCE.md).
export const pathScale = (vz) => vz;
export const pointerScale = (vz, herdrZoom) => vz * herdrZoom;
