import { describe, it, expect } from 'vitest';
import { effectiveLockedFYs, isFYLocked } from '../src/utils/fyLock.js';
import { planUndoClose, closeBlocker, reversalBlocker, reversalLines } from '../src/utils/fyClose.js';

describe('a closed year is treated as locked', () => {
  const closings = [{ fy: '2024-25', status: 'closed' }, { fy: '2025-26', status: 'reopened' }];

  it('adds closed years to the years the owner locked by hand', () => {
    expect(effectiveLockedFYs(['2023-24'], closings)).toEqual(['2023-24', '2024-25']);
    expect(effectiveLockedFYs([], closings)).toEqual(['2024-25']);
    expect(effectiveLockedFYs(['2024-25'], closings)).toEqual(['2024-25']);
    expect(effectiveLockedFYs(undefined, undefined)).toEqual([]);
  });

  it('so a date in a closed year is refused and one in an open year is not', () => {
    const locked = effectiveLockedFYs([], closings);
    expect(isFYLocked('2025-03-31', locked)).toBe(true);
    expect(isFYLocked('2025-04-01', locked)).toBe(false);
  });
});

describe('undoing a year close', () => {
  const closing = { fy: '2025-26', next_fy: '2026-27', voucher_no: 'JV-0100-2025-26', status: 'closed' };
  const journals = [
    { id: 'j1', source: 'fy_closing', voucher_no: 'JV-0100-2025-26', fy: '2025-26' },
    { id: 'j2', source: 'fy_appropriation', voucher_no: 'AP-2025-26', fy: '2025-26' },
    { id: 'j3', source: 'fy_appropriation', voucher_no: 'AP-2024-25', fy: '2024-25' },
    { id: 'j4', source: 'manual_journal', voucher_no: 'JV-0001-2025-26', fy: '2025-26' },
    { id: 'j5', source: 'fy_closing', voucher_no: 'JV-0090-2024-25', fy: '2024-25' },
  ];
  const openings = [
    { id: 'o1', source: 'fy_rollover', closed_from_fy: '2025-26' },
    { id: 'o2', source: 'fy_rollover', closed_from_fy: '2024-25' },
    { id: 'o3', fy: '2026-27' },
  ];

  it('removes the closing voucher, the partners\' profit-share voucher and the saved balances of that year only', () => {
    expect(planUndoClose(closing, journals, openings)).toEqual({ journalIds: ['j1', 'j2'], openingIds: ['o1'] });
  });

  it('finds the closing voucher by year when the record has no voucher number', () => {
    expect(planUndoClose({ ...closing, voucher_no: '' }, journals, openings).journalIds).toEqual(['j1', 'j2']);
  });
});

describe('closing a year', () => {
  it('is refused when the year is already closed', () => {
    expect(closeBlocker({ fy: '2025-26', closings: [{ fy: '2025-26', status: 'closed' }], journals: [] })).toMatch(/already closed/);
  });

  it('is refused when a profit-share voucher for that year is still in the books', () => {
    expect(closeBlocker({ fy: '2025-26', closings: [], journals: [{ source: 'fy_appropriation', fy: '2025-26', status: 'posted' }] })).toMatch(/profit-share voucher/);
    expect(closeBlocker({ fy: '2025-26', closings: [], journals: [{ source: 'fy_appropriation', fy: '2025-26', status: 'cancelled' }] })).toBe('');
  });

  it('is refused before the year has ended', () => {
    expect(closeBlocker({ fy: '2026-27', closings: [], journals: [], today: '2026-12-19' })).toMatch(/has not ended/);
    expect(closeBlocker({ fy: '2025-26', closings: [], journals: [], today: '2026-04-01' })).toBe('');
  });
});

describe('reversing a voucher', () => {
  const entry = { id: 'j4', voucher_no: 'JV-1', entries: [{ debitAccount: 'A', creditAccount: 'B', amount: 1 }] };

  it('is refused for a voucher that is already reversed, even if its flag was never saved', () => {
    expect(reversalBlocker(entry, [])).toBe('');
    expect(reversalBlocker({ ...entry, reversed: true }, [])).toMatch(/already been reversed/);
    expect(reversalBlocker(entry, [{ id: 'r1', reverses_voucher_id: 'j4', status: 'posted' }])).toMatch(/already been reversed/);
    expect(reversalBlocker(entry, [{ id: 'r1', reverses_voucher_id: 'j4', status: 'cancelled' }])).toBe('');
  });

  it('is refused for year-closing and profit-share vouchers', () => {
    expect(reversalBlocker({ ...entry, source: 'fy_closing' }, [])).toMatch(/Undo/);
    expect(reversalBlocker({ ...entry, source: 'fy_appropriation' }, [])).toMatch(/Undo/);
  });

  it('is refused for an empty voucher', () => {
    expect(reversalBlocker({ id: 'x', entries: [] }, [])).toMatch(/Nothing to reverse/);
  });
});

describe('the lines of a reversal voucher', () => {
  it('swap debit and credit and keep the amount', () => {
    expect(reversalLines([{ debitAccount: 'Rent Expense', creditAccount: 'Bank', amount: 25000 }])).toEqual([{ debitAccount: 'Bank', creditAccount: 'Rent Expense', amount: 25000 }]);
  });

  it('keep the foreign-currency details when the voucher has them', () => {
    expect(reversalLines([{ debitAccount: 'A', creditAccount: 'B', amount: 8300, original_amount: 100, currency: 'USD' }])).toEqual([{ debitAccount: 'B', creditAccount: 'A', amount: 8300, original_amount: 100, currency: 'USD' }]);
  });

  it('never contain an empty value, which the database refuses', () => {
    const lines = reversalLines([{ debitAccount: 'A', creditAccount: 'B', amount: 1, original_amount: undefined, currency: undefined }]);
    expect(Object.values(lines[0])).not.toContain(undefined);
  });
});
