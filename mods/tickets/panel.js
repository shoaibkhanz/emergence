// The side panel, from any mod: is it showing this block, and show it. Source of truth: shared/; copies are made by
// scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { layout, run } from "herdr";

/** The layout node with this id, at or under `node`; null when there's none. */
export const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((got, c) => got ?? find(c, id), null));
/** The panel is open, and on this block ("prs", "graph", "tickets"…). */
export const panelShows = (id) => { const panel = find(layout(), "panel"); return Boolean(panel) && !panel.hidden && find(panel, "panel-body")?.active === id; };
/** Opens the panel on this block. Its tabs-plus command is a toggle, so it's only run when that isn't showing. */
export const showPanel = (id) => { if (!panelShows(id)) run(`tabs-plus.${id}`); };
