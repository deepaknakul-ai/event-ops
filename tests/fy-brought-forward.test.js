import { describe, it, expect } from 'vitest';
import { buildAccountingSnapshot as clientSnap } from '../src/utils/accounting.js';
import ported from '../functions/books-digest.cjs';

// A financial-year view = that year's entries + balances BROUGHT FORWARD from all
// earlier entries. The brought-forward figures are worked out fresh every time, so
// they are right whether or not the earlier year has been closed, and they cannot
// go stale. Runs against the client engine and its server copy.
const je = (date, lines, extra = {}) => ({ id: `${date}-${lines[0].debitAccount}`, date, status: 'posted', entries: lines, ...extra });
const sale = (date, party = 'Acme') => je(date, [
  { debitAccount: `Party: ${party}`, creditAccount: 'Sales Revenue', amount: 100000 },
  { debitAccount: `Party: ${party}`, creditAccount: 'Output GST Payable', amount: 18000 },
]);
const receipt = (date, amount = 118000, party = 'Acme') => je(date, [{ debitAccount: 'Bank', creditAccount: `Party: ${party}`, amount }]);
const closing = (fy, amount) => ({ fy, status: 'closed', date: `${Number(fy.slice(0, 4)) + 1}-03-31`, voucher_no: `JV-CLOSE-${fy}`, transferEntry: { debitAccount: 'Profit And Loss Closing', creditAccount: 'Retained Earnings', amount } });
const closingVoucher = (fy, amount) => je(`${Number(fy.slice(0, 4)) + 1}-03-31`, [{ debitAccount: 'Profit And Loss Closing', creditAccount: 'Retained Earnings', amount }], { source: 'fy_closing', voucher_no: `JV-CLOSE-${fy}`, fy });

describe.each([['client engine', clientSnap], ['server copy', ported.buildAccountingSnapshot]])('%s', (_, build) => {
  const view = (data, fyFilter) => build({ ...data, fyFilter });
  const bal = (snap, account) => { const row = snap.ledger.find((r) => r.account === account); return row ? row.balance : 0; };

  describe('a new year before the old one is closed', () => {
    const data = { manualJournalEntries: [sale('2026-03-31'), receipt('2026-04-10')] };

    it('brings forward what the client owed, the GST due and last year\'s profit', () => {
      const s = view(data, '2026-27');
      expect(bal(s, 'Party: Acme')).toBe(0); // 1,18,000 brought forward, paid in April
      expect(bal(s, 'Output GST Payable')).toBe(-18000);
      expect(bal(s, 'Bank')).toBe(118000);
      expect(s.balanceSheet.assets.accountsReceivable).toBe(0);
      expect(s.balanceSheet.liabilities.accountsPayable).toBe(0);
      expect(s.balanceSheet.equity.retainedEarnings).toBe(100000);
      expect(s.profitAndLoss.netProfit).toBe(0); // the sale belongs to last year
    });

    it('balances, and agrees with the all-years view', () => {
      const s = view(data, '2026-27'); const all = view(data, 'all');
      expect(Math.abs(s.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
      expect(s.balanceSheet.assets.total).toBe(all.balanceSheet.assets.total);
      expect(s.balanceSheet.liabilities.total).toBe(all.balanceSheet.liabilities.total);
      expect(s.balanceSheet.equity.total).toBe(all.balanceSheet.equity.total);
    });

    it('leaves the first year as it was', () => {
      const s = view(data, '2025-26');
      expect(bal(s, 'Party: Acme')).toBe(118000);
      expect(s.profitAndLoss.netProfit).toBe(100000);
    });
  });

  describe('a closed year', () => {
    const data = { manualJournalEntries: [sale('2026-03-31'), closingVoucher('2025-26', 100000)], fiscalYearClosings: [closing('2025-26', 100000)] };

    it('posts the closing transfer once, not twice', () => {
      for (const fy of ['2025-26', 'all']) {
        const s = view(data, fy);
        expect(bal(s, 'Retained Earnings')).toBe(-100000);
        expect(bal(s, 'Profit And Loss Closing')).toBe(100000);
      }
    });

    it('still posts the transfer for an old closing that has no voucher', () => {
      const s = view({ manualJournalEntries: [sale('2026-03-31')], fiscalYearClosings: [closing('2025-26', 100000)] }, '2025-26');
      expect(bal(s, 'Retained Earnings')).toBe(-100000);
    });

    it('carries the profit into the next year once', () => {
      const s = view(data, '2026-27');
      expect(s.balanceSheet.equity.retainedEarnings).toBe(100000);
      expect(bal(s, 'Profit And Loss Closing')).toBe(0);
      expect(bal(s, 'Party: Acme')).toBe(118000);
    });

    it('ignores saved carried-forward rows, which can be out of date', () => {
      const stale = [{ id: 'x', fy: '2026-27', source: 'fy_rollover', closed_from_fy: '2025-26', account_name: 'Party: Acme', side: 'Dr', amount: 999999 }];
      expect(bal(view({ ...data, openingBalances: stale }, '2026-27'), 'Party: Acme')).toBe(118000);
      expect(bal(view({ ...data, openingBalances: stale }, 'all'), 'Party: Acme')).toBe(118000);
    });

    it('picks up an entry added to the closed year afterwards', () => {
      const late = je('2026-03-20', [{ debitAccount: 'Purchase Expense', creditAccount: 'Party: VendorCo', amount: 50000 }]);
      const s = view({ ...data, manualJournalEntries: [...data.manualJournalEntries, late] }, '2026-27');
      expect(bal(s, 'Party: VendorCo')).toBe(-50000);
      expect(s.balanceSheet.equity.retainedEarnings).toBe(50000);
    });
  });

  describe('work finished in March, invoiced in April, after the year was closed', () => {
    const project = { id: 'p1', project_name: 'Expo', client_id: 'c1', status: 'Completed', end_date: '2026-03-20', items: [{ amount: 100000, gst_rate: 18, gst_amount: 18000, total: 118000 }] };
    const base = { clients: [{ id: 'c1', name: 'Acme' }], fiscalYearClosings: [closing('2025-26', 100000)], manualJournalEntries: [closingVoucher('2025-26', 100000)] };
    const invoice = { id: 'i1', client_id: 'c1', client_name: 'Acme', invoice_no: 'GST/001', invoice_date: '2026-04-05', status: 'Active', project_ids: ['p1'], taxable: 100000, gst_amount: 18000, final_amount: 118000 };
    const owed = (s) => s.balanceSheet.assets.accountsReceivable;

    it('before the invoice: the client owes the unbilled amount, carried forward', () => {
      expect(owed(view({ ...base, projects: [project] }, '2026-27'))).toBe(100000);
    });

    it('after the invoice: the client owes the invoice once, not the invoice plus the carried amount', () => {
      const s = view({ ...base, projects: [{ ...project, invoice_status: 'Invoiced' }], taxInvoices: [invoice] }, '2026-27');
      expect(owed(s)).toBe(118000);
      expect(s.profitAndLoss.revenue).toBe(100000);
      expect(owed(view({ ...base, projects: [{ ...project, invoice_status: 'Invoiced' }], taxInvoices: [invoice] }, 'all'))).toBe(118000);
    });
  });

  describe('opening balances typed in by hand', () => {
    const ob = (fy, account, side, amount) => ({ id: `${fy}-${account}`, fy, date: `${fy.slice(0, 4)}-04-01`, account_name: account, side, amount });

    it('carry into later years and count once', () => {
      const data = { openingBalances: [ob('2025-26', 'Bank', 'Dr', 50000)], manualJournalEntries: [receipt('2026-05-01', 1000, 'Zed')] };
      expect(bal(view(data, '2025-26'), 'Bank')).toBe(50000);
      expect(bal(view(data, '2026-27'), 'Bank')).toBe(51000);
      expect(bal(view(data, 'all'), 'Bank')).toBe(51000);
    });

    it('for the year being viewed are still counted', () => {
      expect(bal(view({ openingBalances: [ob('2026-27', 'Bank', 'Dr', 70000)] }, '2026-27'), 'Bank')).toBe(70000);
    });
  });

  it('carries partner capital and a loss correctly', () => {
    const data = { manualJournalEntries: [
      je('2025-06-01', [{ debitAccount: 'Bank', creditAccount: 'Capital — A', amount: 600000 }]),
      je('2025-09-01', [{ debitAccount: 'Rent Expense', creditAccount: 'Bank', amount: 40000 }]), // a loss of 40,000
      je('2026-03-31', [{ debitAccount: 'Capital — A', creditAccount: 'Retained Earnings', amount: 40000 }], { source: 'fy_appropriation' }),
    ] };
    const s = view(data, '2026-27');
    expect(bal(s, 'Capital — A')).toBe(-560000);
    expect(bal(s, 'Retained Earnings')).toBe(0); // loss of 40,000 charged to the partner
    expect(bal(s, 'Bank')).toBe(560000);
    expect(Math.abs(s.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
  });

  it('does not fail when asked for something that is not a financial year', () => {
    const data = { manualJournalEntries: [sale('2026-03-31')] };
    for (const odd of [null, undefined, '', 'ALL']) expect(() => view(data, odd)).not.toThrow();
  });

  it('for three years in a row, each year opens where the last one closed', () => {
    const data = { manualJournalEntries: [sale('2024-06-01'), receipt('2025-06-01', 100000), receipt('2026-06-01', 18000)] };
    expect([view(data, '2024-25'), view(data, '2025-26'), view(data, '2026-27')].map((s) => bal(s, 'Party: Acme'))).toEqual([118000, 18000, 0]);
    expect(view(data, '2026-27').balanceSheet.equity.retainedEarnings).toBe(100000);
  });
});
