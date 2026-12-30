// A ticket's number beside its branch, wherever a mod draws one (Spaces, Git, Agents): a press opens the ticket. The
// Tickets worker keeps them (shared "tickets.on": { branch or worktree folder: id }); a ticket's branch holds its number,
// so no two are the same. Source of truth: shared/; copies are made by scripts/sync-shared.sh and checked in CI. Don't edit a copy.
import { div } from "gpui-kit";
import { layout, run, setShared, shared } from "herdr";

/** The ticket a branch or worktree on this computer is for ("T7"), or null. machine: where that is, null here. */
export const ticketOn = (place, machine = null) => (machine || !place || shared("panels.off")?.tickets ? null : shared("tickets.on")?.[place] ?? null);

const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
/** Shows that ticket's page in the Tickets panel, opening the panel when it isn't showing. */
export function openTicket(id) {
  setShared("tickets.open", { id, at: Date.now() });
  const root = layout();
  if (find(root, "panel")?.hidden || find(root, "panel-body")?.active !== "tickets") run("tabs-plus.tickets");
}

/** The number itself, to put after the branch's name. z: how much the view is zoomed. */
export const ticketChip = (t, id, z = 1) => div().id(`ticket-${id}`).flex_none().px(5 * z).rounded(4 * z).bg(t.raised).text_size(11 * z).text_color(t.muted).cursor_pointer().tooltip(`Open ticket ${id}`)
  .role("button").accessibility_label(`Open ticket ${id}`).hover((s) => s.text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_mouse_up("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); openTicket(id); }).child(id);
