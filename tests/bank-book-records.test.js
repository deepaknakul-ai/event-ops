import { describe, it, expect } from 'vitest';
import { bankBookEntries, parseBookRecordId, similarBookEntries } from '../src/utils/bankBookRecords.js';
import { reconcile } from '../src/utils/aiAccountant/reconcile.js';
import { buildAccountingSnapshot } from '../src/utils/accounting.js';

// Receipts, vendor payments, payouts and advances recorded in the app all go
// through the bank in the books. Bank reconciliation used to look at journal
// vouchers only, so their statement lines showed as "unmatched" and were booked
// a second time.
const receipt = { id: 'r1', client_id: 'c1', client_name: 'Acme Corp', amount: 50000, date: '2026-12-10', mode: 'Bank Transfer', reference: 'UTR123' };
const vendorPay = { id: 'v1', vendor_id: 'v9', vendor_name: 'SoundCo', amount: 20000, date: '2026-12-11', mode: 'UPI / Online', reference: '' };
const salary = { id: 's1', employee_id: 'e1', employee_name: 'Ramesh', amount: 30000, date: '2026-12-05', mode: 'Bank Transfer', payout_type: 'salary' };
const reimb = { id: 's2', employee_id: 'e1', employee_name: 'Ramesh', amount: 1200, date: '2026-12-06', mode: 'Bank Transfer', payout_type: 'reimbursement' };
const advance = { id: 'a1', employee_id: 'e1', employee_name: 'Ramesh', amount: 5000, date: '2026-12-07', mode: 'Bank Transfer' };
const cash = { id: 'r2', client_id: 'c1', client_name: 'Acme Corp', amount: 7000, date: '2026-12-10', mode: 'Cash' };
const all = { payments: [receipt, cash], vendorPayments: [vendorPay], payouts: [salary, reimb], advances: [advance] };

describe('bankBookEntries', () => {
  const entries = bankBookEntries(all);
  const byId = Object.fromEntries(entries.map((e) => [e.id, e]));

  it('turns a receipt into money coming into the bank', () => {
    expect(byId['payments:r1']).toMatchObject({
      date: '2026-12-10', voucher_no: 'Receipt', reconciled: false, bookRecord: { collection: 'payments', id: 'r1' },
      entries: [{ debitAccount: 'Bank', creditAccount: 'Party: Acme Corp', amount: 50000 }],
    });
    expect(byId['payments:r1'].narration).toContain('Acme Corp');
    expect(byId['payments:r1'].narration).toContain('UTR123');
  });

  it('turns vendor payments, payouts and advances into money going out', () => {
    expect(byId['vendor_payments:v1'].entries).toEqual([{ debitAccount: 'Party: SoundCo', creditAccount: 'Bank', amount: 20000 }]);
    expect(byId['payouts:s1'].entries).toEqual([{ debitAccount: 'Salary Expense', creditAccount: 'Bank', amount: 30000 }]);
    expect(byId['payouts:s2'].entries).toEqual([{ debitAccount: 'Employee: Ramesh', creditAccount: 'Bank', amount: 1200 }]);
    expect(byId['advances:a1'].entries).toEqual([{ debitAccount: 'Employee: Ramesh', creditAccount: 'Bank', amount: 5000 }]);
  });

  it('leaves out cash, which never reaches the bank', () => {
    expect(byId['payments:r2']).toBeUndefined();
    expect(entries).toHaveLength(5);
  });

  it('agrees with the books about what is in the bank', () => {
    const snap = buildAccountingSnapshot({ ...all, fyFilter: 'all' });
    const bank = snap.ledger.find((r) => r.account === 'Bank').balance;
    const fromEntries = entries.reduce((s, e) => s + e.entries.reduce((t, l) => t + (l.debitAccount === 'Bank' ? l.amount : -l.amount), 0), 0);
    expect(fromEntries).toBe(bank);
  });

  it('uses the chosen bank account name, so the matcher accepts the entries', () => {
    const hdfc = bankBookEntries({ payments: [receipt], bankAccountName: 'HDFC Bank' });
    expect(hdfc[0].entries[0].debitAccount).toBe('HDFC Bank');
  });

  it('carries the reconciled mark and skips unusable rows', () => {
    const out = bankBookEntries({ payments: [{ ...receipt, reconciled: true }, { ...receipt, id: 'x', amount: 0 }, { ...receipt, id: 'y', date: '' }, null] });
    expect(out).toHaveLength(1);
    expect(out[0].reconciled).toBe(true);
  });

  it('reads the collection and record back from an entry id', () => {
    expect(parseBookRecordId('payments:r1')).toEqual({ collection: 'payments', id: 'r1' });
    expect(parseBookRecordId('vendor_payments:v1')).toEqual({ collection: 'vendor_payments', id: 'v1' });
    expect(parseBookRecordId('JV-0001')).toBeNull();
    expect(parseBookRecordId('rec_r1_2026-10-01')).toBeNull();
    expect(parseBookRecordId('')).toBeNull();
  });
});

describe('reconciling a statement against the whole book', () => {
  const row = { id: 'row1', date: '2026-12-10', amount: 50000, direction: 'credit', description: 'NEFT ACME CORP', ref: 'UTR123' };
  const out = { id: 'row2', date: '2026-12-12', amount: 20000, direction: 'debit', description: 'UPI SOUNDCO', ref: '' };

  it('with journal vouchers only, the receipt\'s statement line has nothing to match (the old behaviour)', () => {
    const r = reconcile([row], [], {});
    expect(r.matches).toHaveLength(0);
    expect(r.unmatchedRows).toHaveLength(1);
  });

  it('matches the statement line to the receipt already recorded', () => {
    const r = reconcile([row, out], bankBookEntries(all), {});
    expect(r.unmatchedRows).toHaveLength(0);
    expect(r.matches.map((m) => [m.row.id, m.je.id]).sort()).toEqual([['row1', 'payments:r1'], ['row2', 'vendor_payments:v1']]);
  });

  it('still matches when one bank account is chosen', () => {
    const r = reconcile([row], bankBookEntries({ ...all, bankAccountName: 'HDFC Bank' }), { bankAccountName: 'HDFC Bank' });
    expect(r.matches).toHaveLength(1);
  });

  it('does not match money in against money out', () => {
    const r = reconcile([{ ...row, direction: 'debit' }], bankBookEntries({ payments: [receipt] }), {});
    expect(r.matches).toHaveLength(0);
  });
});

describe('similarBookEntries', () => {
  const entries = [
    ...bankBookEntries({ payments: [{ ...receipt, reconciled: true }], vendorPayments: [vendorPay] }),
    { id: 'jv1', date: '2026-12-20', voucher_no: 'JV-0001', narration: 'Receipt Acme', entries: [{ debitAccount: 'Bank', creditAccount: 'Party: Acme Corp', amount: 50000 }] },
  ];
  const row = { date: '2026-12-18', amount: 50000, direction: 'credit', description: 'NEFT ACME' };

  it('finds entries of the same amount and direction near the date, even ones already reconciled', () => {
    expect(similarBookEntries(row, entries).map((e) => e.id)).toEqual(['jv1', 'payments:r1']);
  });

  it('ignores other amounts, the other direction, and dates far away', () => {
    expect(similarBookEntries({ ...row, amount: 50001 }, entries)).toEqual([]);
    expect(similarBookEntries({ ...row, direction: 'debit' }, entries)).toEqual([]);
    expect(similarBookEntries({ ...row, date: '2027-02-01' }, entries)).toEqual([]);
  });

  it('respects the chosen bank account', () => {
    expect(similarBookEntries(row, entries, { bankAccountName: 'HDFC Bank' })).toEqual([]);
  });
});
