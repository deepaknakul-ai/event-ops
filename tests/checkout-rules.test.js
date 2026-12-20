import { describe, it, expect } from 'vitest';
import { decideCheckout } from '../src/utils/checkoutRules.js';

// The same rules must apply wherever a shift is checked out. They used to live
// only on the Dashboard, so checking out from the HR Portal skipped the
// max-shift block and the late / night flags.
const at = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const shift = { id: 'l1', checkIn: at(2026, 6, 10, 9) };

describe('decideCheckout', () => {
  it('saves a normal day shift with no flags', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 10, 18), settings: { maxShiftHours: 12 } });
    expect(out.action).toBe('save');
    expect(out.hours).toBe(9);
    expect(out.flags).toEqual({ lateCheckout: false, lateCheckoutHours: null, suspiciousNightCheckout: false, checkoutHour: 18 });
  });

  it('blocks a shift beyond the maximum when blocking is on', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 13, 9), settings: { maxShiftHours: 12, enforceMaxShift: true } });
    expect(out.action).toBe('block');
    expect(out.message).toMatch(/exceeds 12h/);
  });

  it('flags a shift beyond the maximum when blocking is off', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 10, 23, 30), settings: { maxShiftHours: 12, suspiciousCheckoutHour: 24 } });
    expect(out.action).toBe('save');
    expect(out.flags.lateCheckout).toBe(true);
    expect(out.flags.lateCheckoutHours).toBe(14.5);
  });

  it('asks for a reason for a long shift when that is switched on', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 10, 21, 30), settings: { maxShiftHours: 12, requireLateReason: true } });
    expect(out.action).toBe('reason');
    expect(out.flags.lateCheckout).toBe(true);
  });

  it('asks for a reason for a checkout late at night', () => {
    const out = decideCheckout({ shift: { id: 'l2', checkIn: at(2026, 6, 10, 14) }, now: at(2026, 6, 10, 22, 30), settings: { maxShiftHours: 12 } });
    expect(out.action).toBe('reason');
    expect(out.flags.suspiciousNightCheckout).toBe(true);
    expect(out.flags.lateCheckout).toBe(false);
  });

  it('treats the small hours as night too (02:00 is later than 22:00)', () => {
    const out = decideCheckout({ shift: { id: 'l3', checkIn: at(2026, 6, 10, 18) }, now: at(2026, 6, 11, 2), settings: { maxShiftHours: 12 } });
    expect(out.action).toBe('reason');
    expect(out.flags.suspiciousNightCheckout).toBe(true);
    expect(out.flags.checkoutHour).toBe(2);
  });

  it('has no maximum when none is set', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 10, 20), settings: {} });
    expect(out.action).toBe('save');
    expect(out.flags.lateCheckout).toBe(false);
  });

  it('counts the geofence penalty the same way payroll does', () => {
    const out = decideCheckout({ shift: { ...shift, geoPenaltyMinutes: 60 }, now: at(2026, 6, 10, 18), settings: {} });
    expect(out.hours).toBe(8);
  });

  it('the block wins over the reason prompt', () => {
    const out = decideCheckout({ shift, now: at(2026, 6, 11, 2), settings: { maxShiftHours: 12, enforceMaxShift: true, requireLateReason: true } });
    expect(out.action).toBe('block');
  });
});
