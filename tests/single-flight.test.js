import { describe, it, expect } from 'vitest';
import { createSingleFlight, SKIPPED } from '../src/utils/singleFlight.js';

// A save button pressed twice must save once. The second press arrives while
// the first save is still on its way to the server.
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

describe('createSingleFlight', () => {
  it('runs the save once when it is called twice in a row', async () => {
    const run = createSingleFlight();
    const gate = deferred();
    let saves = 0;
    const save = async () => { saves += 1; await gate.promise; return 'saved'; };
    const first = run(save);
    const second = run(save);
    gate.resolve();
    expect(await first).toBe('saved');
    expect(await second).toBe(SKIPPED);
    expect(saves).toBe(1);
  });

  it('is free again once the save has finished', async () => {
    const run = createSingleFlight();
    let saves = 0;
    await run(async () => { saves += 1; });
    await run(async () => { saves += 1; });
    expect(saves).toBe(2);
  });

  it('is free again after a save that failed, and passes the error on', async () => {
    const run = createSingleFlight();
    await expect(run(async () => { throw new Error('network'); })).rejects.toThrow('network');
    expect(await run(async () => 'ok')).toBe('ok');
  });

  it('says whether a save is running', async () => {
    const run = createSingleFlight();
    const gate = deferred();
    expect(run.busy()).toBe(false);
    const p = run(() => gate.promise);
    expect(run.busy()).toBe(true);
    gate.resolve();
    await p;
    expect(run.busy()).toBe(false);
  });

  it('keeps separate forms apart', async () => {
    const a = createSingleFlight(); const b = createSingleFlight();
    const gate = deferred();
    const pa = a(() => gate.promise);
    expect(await b(async () => 'b')).toBe('b');
    gate.resolve(); await pa;
  });
});
