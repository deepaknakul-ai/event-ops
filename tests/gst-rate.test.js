import { describe, it, expect } from 'vitest';
import { gstRateOr } from '../src/utils/gstRate.js';

// 0% is a real GST rate (exempt goods, an unregistered vendor). Only a rate that
// was never filled in may fall back to the default.
describe('gstRateOr', () => {
  it('keeps a 0% rate as 0%', () => {
    expect(gstRateOr(0)).toBe(0);
    expect(gstRateOr('0')).toBe(0);
  });

  it('keeps any other stored rate', () => {
    expect(gstRateOr(5)).toBe(5);
    expect(gstRateOr('12')).toBe(12);
    expect(gstRateOr(18)).toBe(18);
  });

  it('uses 18% only when no rate was stored', () => {
    expect(gstRateOr(undefined)).toBe(18);
    expect(gstRateOr(null)).toBe(18);
    expect(gstRateOr('')).toBe(18);
    expect(gstRateOr('abc')).toBe(18);
  });

  it('takes a different default when asked', () => {
    expect(gstRateOr(undefined, 0)).toBe(0);
    expect(gstRateOr(0, 5)).toBe(0);
  });
});
