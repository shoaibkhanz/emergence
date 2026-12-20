// What became of the agents' work (outcomes.py), kept for every copy of Usage: the last good answer, why the last run
// failed, and the run going on now. The first run can take minutes, later ones seconds. Pure (tested).
export const EVERY_MS = 15 * 60000; // on the timer (quick), at most this often

export function keepOutcomes(run, now = Date.now) {
  let pieces = null, error = null, going = null, ended = 0;
  return {
    get pieces() { return pieces; },
    get error() { return error; },
    // Settles when the run does, and never throws: a failure is in `error` until a run succeeds.
    ask(quick) {
      if (going) return going;
      if (quick && now() - ended <= EVERY_MS) return Promise.resolve();
      going = run().then((p) => { pieces = p; error = null; }, (e) => { error = String(e?.message ?? e); })
        .finally(() => { ended = now(); going = null; });
      return going;
    },
  };
}
