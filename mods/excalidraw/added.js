// herdr-mods: what was added to a drawing from outside the canvas since you last looked: element ids, kept per drawing
// in <drawings>/.seen/<name>.json. Nothing in a file says who wrote it, so the card says "An agent". What you draw is
// never counted: everything on the canvas that isn't waiting for "Got it" is seen.
import * as fs from "fs/promises";
import { dir } from "./store.js";
import { seenTarget } from "./library.js";

// Connectors and a shape's own label aren't counted or outlined.
export const shapeIds = (elements) => elements.filter((e) => e && !e.isDeleted && e.type !== "arrow" && e.type !== "line" && !(e.type === "text" && e.containerId)).map((e) => e.id);
export const unseenIds = (elements, seen) => (seen ? shapeIds(elements).filter((id) => !seen.has(id)) : []);
export const seenOf = (elements, fresh) => { const wait = new Set(fresh); return new Set(shapeIds(elements).filter((id) => !wait.has(id))); };
export const addedText = (n) => `An agent added ${n} shape${n === 1 ? "" : "s"}`;

const file = (path) => { const name = seenTarget(path, dir()); return name ? `${dir()}/.seen/${name}.json` : null; };
export async function readSeen(path) {
  const at = file(path);
  try { const ids = at && JSON.parse(await fs.readFile(at, "utf8")); return Array.isArray(ids) ? new Set(ids) : null; }
  catch { return null; } // never looked at, or unreadable: nothing is claimed
}
export async function writeSeen(path, ids) {
  const at = file(path);
  if (!at) return;
  await fs.mkdir(`${dir()}/.seen`, { recursive: true });
  await fs.writeFile(at, JSON.stringify([...ids]));
}
