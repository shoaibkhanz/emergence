// Tickets on disk: <appHome>/data/tickets/T<number>.json, each { v, events } (lib.js works the ticket out). Only Emergence
// writes them; an agent hands in with a note in its own folder. Several windows may write at once, so every write is
// compare-and-swap: when the file changed meanwhile it's read again, and what was to happen is asked about again.
import { appHome, checking, exec, readTextFile, writeTextFile } from "herdr";
import { oneLine, refuses, replay } from "./lib.js";

const VERSION = 1, TRIES = 4;
const ID = /^T([1-9]\d{0,6})$/;
export const dir = () => `${appHome()}/data/tickets`;
const path = (id) => { if (!ID.test(id)) throw new Error("That isn't a ticket's number."); return `${dir()}/${id}.json`; };

// A ticket's file as its events. Throws, in words for the person, when it isn't one this version can read.
function parse(raw, id) {
  let doc = null;
  try { doc = JSON.parse(raw); } catch { /* said below */ }
  if (doc?.v > VERSION) throw new Error("A newer Emergence made this ticket.");
  try { const t = replay(doc.events); if (t.id === id) return t; } catch { /* said below */ }
  throw new Error("This ticket's file can't be read.");
}

/** Makes the folder, so it can be watched before the first ticket. (herdr-app check runs in your real one: not then.) */
export const makeFolder = () => (checking() ? null : exec("mkdir", ["-p", dir()]));
async function numbers() {
  const r = await exec("sh", ["-c", '[ -d "$1" ] || exit 0; ls "$1"', "tickets", dir()]);
  if (r.code !== 0) throw new Error(`Couldn't open the tickets folder: ${(r.stderr || "").trim()}`);
  return r.stdout.split("\n").map((f) => ID.exec(f.replace(/\.json$/, ""))).filter(Boolean).map((m) => Number(m[1]));
}

/** Every ticket, the newest first. One whose file can't be read is { id, unreadable: why }. */
export async function readTickets() {
  const ids = (await numbers()).sort((a, b) => b - a).map((n) => `T${n}`);
  const all = await Promise.all(ids.map(async (id) => {
    try { const raw = await readTextFile(path(id)); return raw === null ? null : parse(raw, id); } catch (e) { return { id, unreadable: e.message }; }
  }));
  return all.filter(Boolean);
}

/** The ticket as it is now, or null. Throws when its file can't be read. */
export async function readTicket(id) { const raw = await readTextFile(path(id)); return raw === null ? null : parse(raw, id); }

const save = (id, events, was) => writeTextFile(path(id), `${JSON.stringify({ v: VERSION, events }, null, 1)}\n`, was);

/** Writes down a new ticket: { title, repo (its main checkout), from (the branch it starts from), branch (its own, if you named it), asked, h, rev, how (the model and effort picked for each: lib.js), named (false: its title is only a link's) }. Gives the ticket. */
export async function createTicket({ title, repo, from = null, branch = null, asked, h, rev, how = null, named = true, kind = null, pull = null, skills = null }) {
  for (const [name, value] of Object.entries({ title, repo, asked, h, rev })) if (typeof value !== "string" || !value.trim()) throw new Error(`A ticket needs a ${name}.`);
  await makeFolder();
  for (let tries = 1; ; tries++) {
    const id = `T${Math.max(0, ...(await numbers())) + 1}`, events = [{ type: "created", at: Date.now(), id, title: oneLine(title), repo, from, asked: asked.trim(), h, rev, ...(branch ? { branch } : {}), ...(kind ? { kind } : {}), ...(skills?.length ? { skills } : {}), ...(pull ? { pull } : {}), ...(how ? { how } : {}), ...(named ? {} : { named: false }) }];
    try { await save(id, events, null); return replay(events); } catch (e) { if (tries >= TRIES) throw e; } // another window took the number
  }
}

/** Adds what happened to a ticket, and gives the ticket. Throws, saying why, when it can't have happened. */
export async function addEvent(id, event) {
  for (let tries = 1; ; tries++) {
    const was = await readTextFile(path(id)), t = was === null ? null : parse(was, id), why = refuses(t, event);
    if (why) throw new Error(why);
    const events = [...t.events, { ...event, at: Date.now() }];
    try { await save(id, events, was); return replay(events); } catch (e) { if (tries >= TRIES) throw e; } // changed meanwhile
  }
}
