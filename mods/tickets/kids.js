// The sub-agents each ticket's agent started, read the way the Agents panel does (agent-graph's subagents.py), while the
// board shows. Only while that agent runs: it's read through its terminal.
import { appHome, exec, shared, terminals } from "herdr";
import { agentOf } from "./worker.js";

const WAIT = 20_000; // ms

/** { T7: [{ id, title, running, action, startedAt, updatedAt, finishedAt }] }, or null when it couldn't be read (keep the last). */
export async function readKids(tickets) {
  const live = tickets.filter((t) => !t.unreadable && t.place).map((t) => ({ t, address: agentOf(t)?.terminal })).filter((x) => x.address);
  const all = terminals() ?? [], known = Object.values(shared("agent-graph.ended") ?? {});
  const asked = live.map(({ t, address }) => {
    const x = all.find((y) => y.address === address);
    return { address, pid: x?.foreground?.pid ?? x?.pid ?? null, harness: t.h, top: t.place.path, cwd: t.place.path,
      ...(t.h === "pi" && { taken: known.filter((e) => e.harness === "pi" && e.address !== address).map((e) => e.session) }) }; // a pi's session is found by its folder
  }).filter((x) => x.pid);
  if (!asked.length) return {};
  const r = await exec("python3", ["-B", `${appHome()}/mods/agent-graph/subagents.py`, "--json", JSON.stringify(asked)], { timeout: WAIT });
  const { agents } = JSON.parse(r.stdout);
  return agents ? Object.fromEntries(live.map(({ t, address }) => [t.id, agents[address]?.subagents ?? []])) : null;
}
