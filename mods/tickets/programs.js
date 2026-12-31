// Everything Tickets knows about each agent program, in one place: its name and mark, the models and effort it can be given,
// and the command that starts it. A new one is one entry here. Nothing else asks which program it is.
//
// Who does a part of a ticket is { h, model, effort }: the program, and what you picked for it. null is the program's own
// default, whatever you set there, so nothing is said about it when it starts.

const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const flags = (model, effort) => (who) => [...(who.model ? [model, who.model] : []), ...(who.effort ? [effort, who.effort] : [])];

// Codex may write only in its folder, and a worktree's commits are kept in the main checkout's .git. This is what a commit
// on a ticket's branch writes. Hooks, config and every other branch stay closed, and so does the rest of the worktree's own
// part: its commondir says where Git finds the config, so a changed one would have our next `git status` run a program.
const OWN = ["index", "HEAD", "ORIG_HEAD", "AUTO_MERGE"].flatMap((f) => [f, `${f}.lock`]).concat("COMMIT_EDITMSG", "logs");
// shortcut: of a branch you named, only that one is open. If Git packs its branches meanwhile, a folder in its name goes and
// Codex can't commit until it's started again (startAgent makes the folder); keep it there from the worker if that bites.
const refs = (branch) => (branch && !branch.startsWith("ticket/") ? [branch, `${branch}.lock`] : ["ticket"]);
const codexMay = ({ common, own, branch }) => `sandbox_workspace_write.writable_roots=${JSON.stringify([...OWN.map((f) => `${own}/${f}`), `${common}/objects`, ...refs(branch).map((r) => `${common}/refs/heads/${r}`), `${common}/logs/refs/heads/${refs(branch)[0]}`])}`;

// What each program lists: { id (as it's asked for), name, from (who serves it), efforts }.
const codexModels = (out) => JSON.parse(out).models.filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, name: m.display_name ?? m.slug, from: "", efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort) }));
const ompModels = (out) => JSON.parse(out).models.map((m) => ({ id: m.selector, name: m.name ?? m.id, from: m.provider, efforts: m.thinking ?? [] }));
// A table: provider, model, context, max-out, thinking (yes or no), images.
const piModels = (out) => out.trim().split("\n").slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c.length === 6)
  .map(([from, id, , , thinks]) => ({ id: `${from}/${id}`, name: id, from, efforts: thinks === "yes" ? ["off", "minimal", ...LEVELS] : [] }));

// Reads and answers, with nothing that writes, runs a program of its own accord or stops to ask. It reads what's in a folder.
const READS = "Read this folder's review.md, and do what it says.";

/** name; icon, tint (a one-colour icon, inked like the text); start(place): its command, with its usual permission prompts;
 *  read: its command to read and answer once, without a terminal;
 *  picked(who): the flags for what you picked; efforts: those of its default model; models: a list, or { ask: its command, read }. */
export const HARNESS = {
  claude: { name: "Claude Code", icon: "icons/claude.svg", start: () => ["claude"], read: ["claude", "-p", "--tools", "Read,Grep,Glob", "--strict-mcp-config", "--no-session-persistence"], picked: flags("--model", "--effort"), efforts: LEVELS,
    // It has no command that lists them. These names always mean the newest of each.
    models: ["fable", "opus", "sonnet", "haiku"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), from: "the newest", efforts: LEVELS })) },
  codex: { name: "Codex", icon: "icons/codex.svg", start: (place) => ["codex", "--no-daemon", "-c", codexMay(place)], read: ["codex", "exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only"], efforts: LEVELS,
    picked: ({ model, effort }) => [...(model ? ["-m", model] : []), ...(effort ? ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`] : [])], models: { ask: ["codex", "debug", "models"], read: codexModels } },
  pi: { name: "pi", icon: "icons/pi.svg", tint: true, start: () => ["pi"], read: ["pi", "-p", "--no-session", "--no-extensions", "--no-mcp", "--tools", "read,grep,find,ls"], picked: flags("--model", "--thinking"), efforts: ["off", "minimal", ...LEVELS], models: { ask: ["pi", "--list-models"], read: piModels } },
  omp: { name: "omp", icon: "mods/inbox/omp.svg", start: () => ["omp"], read: ["omp", "-p", "--no-session", "--no-tools", "--tools=read,grep,glob"], picked: flags("--model", "--thinking"), efforts: ["off", "minimal", ...LEVELS], models: { ask: ["omp", "models", "--json"], read: ompModels } },
};
export const nameOf = (h, otherwise = h) => HARNESS[h]?.name ?? otherwise;

/** The command that starts who, or null. place: { common: the repository's .git, own: the worktree's part of it, branch }. */
export const argvOf = (who, place) => { const h = HARNESS[who.h]; return h ? [...h.start(place), ...h.picked(who)] : null; };

/** The command that has who read a change (run_review.py), or null. */
export const readerOf = (who) => { const h = HARNESS[who.h]; return h ? [...h.read, ...h.picked(who), READS] : null; };

const EFFORT = { xhigh: "Extra high" };
export const effortName = (e) => EFFORT[e] ?? e[0].toUpperCase() + e.slice(1);
/** What was picked for who, in words, or null when it's all as set in the program. */
export const pickedWords = ({ model, effort }) => [model?.split("/").at(-1), effort && `${effortName(effort).toLowerCase()} effort`].filter(Boolean).join(", ") || null;
