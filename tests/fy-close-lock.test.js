import { describe, it, expect } from 'vitest';
import { lockOnClose, lockOnUndo, closedButUnlocked } from '../src/utils/fyClose.js';

// Closing a year must stop EVERY staff member saving into it. The list of
// locked years is the one thing all staff (and the database rules, and the
// nightly jobs) can see; the list of closed years is visible to finance only.
// So closing a year also puts it on the lock list, and remembers that the
// close did it, so that undoing the close can take it off again.
describe('lockOnClose', () => {
  it('adds the closed year to the lock list and remembers the close did it', () => {
    expect(lockOnClose({ locked_fys: ['2023-24'] }, ['2025-26'])).toEqual({ locked_fys: ['2023-24', '2025-26'], fys_locked_by_close: ['2025-26'], added: ['2025-26'] });
    expect(lockOnClose(undefined, ['2025-26'])).toEqual({ locked_fys: ['2025-26'], fys_locked_by_close: ['2025-26'], added: ['2025-26'] });
  });

  it('leaves a year that was locked by hand as locked by hand', () => {
    expect(lockOnClose({ locked_fys: ['2025-26'] }, ['2025-26'])).toEqual({ locked_fys: ['2025-26'], fys_locked_by_close: [], added: [] });
  });

  it('can lock several closed years at once', () => {
    const out = lockOnClose({ locked_fys: ['2024-25'], fys_locked_by_close: ['2022-23'] }, ['2024-25', '2025-26', '2023-24']);
    expect(out.locked_fys).toEqual(['2023-24', '2024-25', '2025-26']);
    expect(out.fys_locked_by_close).toEqual(['2022-23', '2023-24', '2025-26']);
    expect(out.added).toEqual(['2023-24', '2025-26']);
  });
});

describe('lockOnUndo', () => {
  it('takes the lock off again when the close put it on', () => {
    expect(lockOnUndo({ locked_fys: ['2023-24', '2025-26'], fys_locked_by_close: ['2025-26'] }, '2025-26'))
      .toEqual({ unlock: true, locked_fys: ['2023-24'], fys_locked_by_close: [], blocker: '' });
  });

  it('stops the undo when the year was locked by hand: the owner must unlock it first', () => {
    const out = lockOnUndo({ locked_fys: ['2025-26'], fys_locked_by_close: [] }, '2025-26');
    expect(out.unlock).toBe(false);
    expect(out.blocker).toMatch(/FY Locking/);
    expect(lockOnUndo({ locked_fys: ['2025-26'] }, '2025-26').blocker).toMatch(/FY Locking/);
  });

  it('has nothing to do when the year is not on the lock list', () => {
    expect(lockOnUndo({ locked_fys: ['2023-24'], fys_locked_by_close: ['2025-26'] }, '2025-26')).toMatchObject({ unlock: false, blocker: '' });
    expect(lockOnUndo(undefined, '2025-26')).toMatchObject({ unlock: false, blocker: '' });
  });
});

describe('closedButUnlocked', () => {
  const closings = [{ fy: '2024-25', status: 'closed' }, { fy: '2025-26', status: 'closed' }, { fy: '2026-27', status: 'open' }];

  it('lists closed years that other staff can still save into', () => {
    expect(closedButUnlocked(closings, ['2024-25'])).toEqual(['2025-26']);
    expect(closedButUnlocked(closings, [])).toEqual(['2024-25', '2025-26']);
  });

  it('is empty when every closed year is locked', () => {
    expect(closedButUnlocked(closings, ['2024-25', '2025-26'])).toEqual([]);
    expect(closedButUnlocked(undefined, undefined)).toEqual([]);
  });
});
