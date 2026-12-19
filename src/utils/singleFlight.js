/**
 * One save at a time.
 *
 * A second press of a save button arrives while the first save is still on its
 * way to the server, with the form still full, and writes the same payment,
 * payout or advance again. `run(fn)` runs fn unless one is already running; in
 * that case it does nothing and resolves to SKIPPED. The lock is plain state,
 * not React state, so it holds even before the screen has redrawn.
 */
export const SKIPPED = Symbol('skipped: a save was already running');

export const createSingleFlight = () => {
  let busy = false;
  const run = async (fn) => {
    if (busy) return SKIPPED;
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  };
  run.busy = () => busy;
  return run;
};
