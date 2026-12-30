// The sub-agents each ticket's agent started, read the way the Agents panel does (agent-graph's subagents.py), while the
// board shows: through its agent's terminal, and once that agent has ended by its session, which the Agents panel keeps.
import { appHome, exec, shared, terminals } from "herdr";
import { agentOf } from "./worker.js";

const WAIT = 20_000, SENT_AT_ONCE = 6, ANSWERS_IN = 60_000; // ms; sub-agents whose instruction is read in one look; ms after its end in which its answer is written
const ask = async (flag, what) => JSON.parse((await exec("python3", ["-B", `${appHome()}/mods/agent-graph/subagents.py`, flag, JSON.stringify(what)], { timeout: WAIT })).stdout);

/** { T7: [{ key, from (its agent's terminal, "ended:…" once that's gone), ask (what reads all of it), id, title, running, action, edited, startedAt, updatedAt, finishedAt }] },
 *  or null when it couldn't be read (keep the last). */
export async function readKids(tickets) {
  const all = terminals() ?? [], known = Object.values(shared("agent-graph.ended") ?? {});
  const asked = tickets.filter((t) => !t.unreadable && t.place).flatMap((t) => {
    const address = agentOf(t)?.terminal, x = all.find((y) => y.address === address), pid = x?.foreground?.pid ?? x?.pid ?? null, top = t.place.path;
    const over = known.filter((e) => e.endedAt != null && e.top === top).map((e) => ({ id: t.id, address: `ended:${e.session}`, session: e.session, harness: e.harness, top, kind: e.kind ?? null }));
    return [...over, ...(address && pid ? [{ id: t.id, address, pid, harness: t.h, top, cwd: top,
      ...(t.h === "pi" && { taken: known.filter((e) => e.harness === "pi" && e.address !== address).map((e) => e.session) }) }] : [])]; // a pi's session is found by its folder
  });
  if (!asked.length) return {};
  const { agents } = await ask("--json", asked.map(({ id, ...a }) => a));
  if (!agents) return null;
  const kids = asked.map(({ id, address, pid, harness, top, cwd }) => {
    const { session, subagents = [] } = agents[address] ?? {};
    const by = pid ? { pid, harness, top, cwd, ...(harness === "pi" && session && { session }) } : { session: address.slice(6), harness, top };
    return [id, subagents.map((k) => ({ ...k, key: `${address}.${k.id}`, from: address, ask: { ...by, id: k.id } }))];
  });
  return Object.fromEntries(tickets.map((t) => [t.id, kids.filter(([id]) => id === t.id).flatMap(([, k]) => k)]));
}

/** What each was told and, once it's finished, what came back, by its key: { task, result, end, over }. A few at a time, those not read since they last finished: one can be sent more work. */
export async function readSent(kids, sent) {
  const endOf = (k) => (k.running ? null : k.finishedAt ?? k.updatedAt ?? 0), ended = (k, result) => !k.running && (Boolean(result) || Date.now() - endOf(k) > ANSWERS_IN);
  const next = kids.filter((k) => !sent[k.key] || (!k.running && (!sent[k.key].over || sent[k.key].end !== endOf(k)))).slice(0, SENT_AT_ONCE);
  const found = await Promise.all(next.map((k) => ask("--detail", k.ask).then((r) => [k.key, r.detail?.task && { task: r.detail.task, result: k.running ? null : r.detail.result ?? null, end: endOf(k), over: ended(k, r.detail.result) }], () => [k.key, null])));
  return Object.fromEntries(found.filter(([, told]) => told));
}
