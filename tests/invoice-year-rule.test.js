import { describe, it, expect } from 'vitest';
import { buildAccountingSnapshot as clientSnap } from '../src/utils/accounting.js';
import ported from '../functions/books-digest.cjs';
import { partyBalanceSplit } from '../src/utils/partyBalance.js';

// The owner's rule (20 Dec 2026), because clients take long credit:
//   1. An invoice is counted in the financial year in which it is RAISED
//      (its invoice date), whatever year the work was delivered in.
//   2. A party's account always shows what is billed AND what is still unbilled
//      (work delivered to a client, a purchase order not yet billed by a
//      vendor), and that balance is carried over into the next year.
//   3. Unbilled work is shown as due from the party, but it becomes INCOME only
//      when its invoice is raised (the owner chose this on 20 Dec 2026). So a
//      year's profit never changes because old work was invoiced later.
//   4. Purchase orders follow the same rule: a PO the vendor has not invoiced
//      is owed to the vendor and carried forward, but it becomes a COST (and
//      its input GST a credit) only when the vendor's invoice is entered.
// These tests hold both books engines to that rule.
const item = (amount) => ({ id: `i${amount}`, amount, gst_rate: 18, gst_amount: amount * 0.18, total: amount * 1.18 });
const clients = [{ id: 'c1', name: 'Acme' }];
const delivered = (id, amount, extra = {}) => ({ id, project_name: `Show ${id}`, client_id: 'c1', status: 'Completed', end_date: '2026-03-20', invoice_status: 'Not Invoiced', items: [item(amount)], ...extra });
const invoice = (id, pid, taxable, date, extra = {}) => ({ id, invoice_no: `INV-${id}`, invoice_date: date, created_at: `${date}T09:00:00.000Z`, client_id: 'c1', client_name: 'Acme', taxable, gst_amount: taxable * 0.18, final_amount: taxable * 1.18, status: 'Active', project_ids: [pid], ...extra });
const closing = (amount) => ({ fy: '2025-26', status: 'closed', date: '2026-03-31', closed_at: '2026-09-15T10:00:00.000Z', voucher_no: 'JV-CLOSE-2025-26', transferEntry: { debitAccount: 'Profit And Loss Closing', creditAccount: 'Retained Earnings', amount } });
const voucher = (amount) => ({ id: 'cv', date: '2026-03-31', status: 'posted', source: 'fy_closing', fy: '2025-26', voucher_no: 'JV-CLOSE-2025-26', entries: [{ debitAccount: 'Profit And Loss Closing', creditAccount: 'Retained Earnings', amount }] });

describe.each([['client engine', clientSnap], ['server copy', ported.buildAccountingSnapshot]])('%s', (_, build) => {
  const bal = (snap, account) => { const row = snap.ledger.find((r) => r.account === account); return row ? row.balance : 0; };

  describe('1. an invoice is counted in the year it is raised', () => {
    // Delivered in March 2026, invoiced in October 2026.
    const data = { clients, projects: [delivered('p1', 100000, { invoice_status: 'Invoiced', invoice_no: 'INV-a', tax_invoice_id: 'a' })], taxInvoices: [invoice('a', 'p1', 100000, '2026-10-05')] };

    it('the sale is in the year of the invoice date', () => {
      const s = build({ ...data, fyFilter: '2026-27' });
      expect(bal(s, 'Sales Revenue')).toBe(-100000);
      expect(bal(s, 'Output GST Payable')).toBe(-18000);
      expect(s.profitAndLoss.netProfit).toBe(100000);
    });

    it('and not in the year the work was delivered', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(bal(s, 'Sales Revenue')).toBe(0);
      expect(s.profitAndLoss.netProfit).toBe(0);
    });

    it('the same holds when the delivery year was closed before the invoice was raised', () => {
      const closed = { ...data, fiscalYearClosings: [closing(100000)], manualJournalEntries: [voucher(100000)] };
      const s = build({ ...closed, fyFilter: '2026-27' });
      expect(bal(s, 'Sales Revenue')).toBe(-100000);
      expect(bal(s, 'Party: Acme')).toBe(118000); // owed once, not twice
      expect(Math.abs(s.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
    });

    it('a vendor invoice is counted in the year of its own date too', () => {
      const po = { id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved', date: '2026-03-28', subtotal: 30000, gst_amount: 5400, amount: 35400 };
      const pi = { id: 'pi1', pi_no: 'PI-1', invoice_date: '2026-10-08', vendor_id: 'v1', vendor_name: 'VendorCo', amount: 30000, gst_amount: 5400, status: 'Verified', linked_po_id: 'po1' };
      const d = { clients, projects: [delivered('p1', 100000, { purchase_orders: [po] })], purchaseInvoices: [pi] };
      expect(bal(build({ ...d, fyFilter: '2026-27' }), 'Purchase Expense')).toBe(30000);
      expect(bal(build({ ...d, fyFilter: '2025-26' }), 'Purchase Expense')).toBe(0);
      expect(bal(build({ ...d, fyFilter: '2026-27' }), 'Party: VendorCo')).toBe(-35400);
    });
  });

  describe('2. a party account shows billed and unbilled, carried over', () => {
    // FY 2025-26: one invoice raised and unpaid (1,18,000), one show delivered and not yet invoiced (50,000).
    const data = {
      clients,
      projects: [delivered('p1', 100000, { end_date: '2026-02-10', invoice_status: 'Invoiced', invoice_no: 'INV-a', tax_invoice_id: 'a' }), delivered('p2', 50000)],
      taxInvoices: [invoice('a', 'p1', 100000, '2026-02-15')],
    };

    it('in its own year the client account holds the invoice and the unbilled work', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(bal(s, 'Party: Acme')).toBe(168000); // 1,18,000 billed + 50,000 unbilled
      expect(s.nonInvoicedSalesBook).toHaveLength(1);
    });

    it('the whole balance is carried over into the next year', () => {
      const s = build({ ...data, fyFilter: '2026-27' });
      expect(bal(s, 'Party: Acme')).toBe(168000);
      expect(s.balanceSheet.assets.accountsReceivable).toBe(168000);
    });

    it('it is carried over whether or not the old year has been closed', () => {
      const closed = { ...data, fiscalYearClosings: [closing(150000)], manualJournalEntries: [voucher(150000)] };
      expect(bal(build({ ...closed, fyFilter: '2026-27' }), 'Party: Acme')).toBe(168000);
    });

    it('a payment in the new year comes off the carried-over balance', () => {
      const paid = { ...data, payments: [{ id: 'r1', client_id: 'c1', client_name: 'Acme', amount: 118000, date: '2026-05-02', mode: 'Bank Transfer' }] };
      expect(bal(build({ ...paid, fyFilter: '2026-27' }), 'Party: Acme')).toBe(50000);
    });

    it('when the unbilled work is invoiced next year, the client owes the invoice in place of the unbilled amount', () => {
      const later = { ...data, projects: [data.projects[0], delivered('p2', 50000, { invoice_status: 'Invoiced', invoice_no: 'INV-b', tax_invoice_id: 'b' })], taxInvoices: [...data.taxInvoices, invoice('b', 'p2', 50000, '2026-06-01')] };
      const s = build({ ...later, fyFilter: '2026-27' });
      expect(bal(s, 'Party: Acme')).toBe(177000); // 1,18,000 + 59,000
      expect(s.nonInvoicedSalesBook).toEqual([]);
    });

    it('what we owe a vendor on a purchase order not yet billed is shown and carried over', () => {
      const po = { id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved', date: '2026-03-28', subtotal: 30000, gst_amount: 5400, amount: 35400 };
      const d = { clients, projects: [delivered('p2', 50000, { purchase_orders: [po] })] };
      expect(bal(build({ ...d, fyFilter: '2025-26' }), 'Party: VendorCo')).toBe(-35400);
      const next = build({ ...d, fyFilter: '2026-27' });
      expect(bal(next, 'Party: VendorCo')).toBe(-35400);
      expect(next.balanceSheet.liabilities.accountsPayable).toBe(35400);
    });

    it('the account says how much of the balance is billed and how much is unbilled', () => {
      for (const fyFilter of ['2025-26', '2026-27', 'all']) {
        const s = build({ ...data, fyFilter });
        const row = s.ledger.find((r) => r.account === 'Party: Acme');
        expect(partyBalanceSplit(row, s.unbilledByParty)).toEqual({ balance: 168000, billed: 118000, unbilled: 50000 });
      }
    });

    it('the unbilled part goes to nil once the work is invoiced', () => {
      const later = { ...data, projects: [data.projects[0], delivered('p2', 50000, { invoice_status: 'Invoiced', invoice_no: 'INV-b', tax_invoice_id: 'b' })], taxInvoices: [...data.taxInvoices, invoice('b', 'p2', 50000, '2026-06-01')] };
      const s = build({ ...later, fyFilter: '2026-27' });
      const row = s.ledger.find((r) => r.account === 'Party: Acme');
      expect(partyBalanceSplit(row, s.unbilledByParty)).toEqual({ balance: 177000, billed: 177000, unbilled: 0 });
    });

    it('a vendor account shows the purchase order not yet billed as unbilled, also next year', () => {
      const po = { id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved', date: '2026-03-28', subtotal: 30000, gst_amount: 5400, amount: 35400 };
      const pi = { id: 'pi0', pi_no: 'PI-0', invoice_date: '2026-03-05', vendor_id: 'v1', vendor_name: 'VendorCo', amount: 10000, gst_amount: 1800, status: 'Verified' };
      const d = { clients, projects: [delivered('p2', 50000, { purchase_orders: [po] })], purchaseInvoices: [pi] };
      for (const fyFilter of ['2025-26', '2026-27']) {
        const s = build({ ...d, fyFilter });
        const row = s.ledger.find((r) => r.account === 'Party: VendorCo');
        expect(partyBalanceSplit(row, s.unbilledByParty)).toEqual({ balance: -47200, billed: -11800, unbilled: -35400 });
      }
    });

    it('every view balances and agrees with the all-years view', () => {
      const all = build({ ...data, fyFilter: 'all' });
      const next = build({ ...data, fyFilter: '2026-27' });
      expect(bal(all, 'Party: Acme')).toBe(bal(next, 'Party: Acme'));
      for (const s of [all, next, build({ ...data, fyFilter: '2025-26' })]) expect(s.trialBalance.isBalanced).toBe(true);
    });
  });

  describe('3. unbilled work is due from the party, but is income only when invoiced', () => {
    const UNBILLED = 'Unbilled Work (Not Yet Invoiced)';
    // FY 2025-26: one invoice of 1,00,000 raised; one show of 50,000 delivered, not invoiced.
    const data = {
      clients,
      projects: [delivered('p1', 100000, { end_date: '2026-02-10', invoice_status: 'Invoiced', invoice_no: 'INV-a', tax_invoice_id: 'a' }), delivered('p2', 50000)],
      taxInvoices: [invoice('a', 'p1', 100000, '2026-02-15')],
    };
    const invoicedLater = { ...data, projects: [data.projects[0], delivered('p2', 50000, { invoice_status: 'Invoiced', invoice_no: 'INV-b', tax_invoice_id: 'b' })], taxInvoices: [...data.taxInvoices, invoice('b', 'p2', 50000, '2026-06-01')] };

    it('the year\'s profit counts the invoice only, not the unbilled work', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(s.profitAndLoss.netProfit).toBe(100000);
      expect(bal(s, 'Non-Invoiced Sales Revenue')).toBe(0);
    });

    it('the unbilled work is still due from the client, against a "not yet invoiced" account', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(bal(s, 'Party: Acme')).toBe(168000);
      expect(bal(s, UNBILLED)).toBe(-50000);
      expect(s.balanceSheet.assets.accountsReceivable).toBe(168000);
      expect(s.balanceSheet.liabilities.unbilledWork).toBe(50000);
      expect(Math.abs(s.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
      expect(s.trialBalance.isBalanced).toBe(true);
    });

    it('both sides are carried over into the next year', () => {
      const s = build({ ...data, fyFilter: '2026-27' });
      expect(bal(s, 'Party: Acme')).toBe(168000);
      expect(bal(s, UNBILLED)).toBe(-50000);
      expect(s.profitAndLoss.netProfit).toBe(0);
      expect(s.balanceSheet.equity.retainedEarnings).toBe(100000); // last year's profit: the invoice only
    });

    it('when the invoice is raised, the income is counted in that year', () => {
      const s = build({ ...invoicedLater, fyFilter: '2026-27' });
      expect(s.profitAndLoss.netProfit).toBe(50000);
      expect(bal(s, UNBILLED)).toBe(0);
      expect(bal(s, 'Party: Acme')).toBe(177000);
    });

    it('a closed year\'s profit does not change when its unbilled work is invoiced later', () => {
      const closed = { fiscalYearClosings: [closing(100000)], manualJournalEntries: [voucher(100000)] };
      const before = build({ ...data, ...closed, fyFilter: '2025-26' });
      const after = build({ ...invoicedLater, ...closed, fyFilter: '2025-26' });
      expect(before.profitAndLoss.netProfit).toBe(100000);
      expect(after.profitAndLoss.netProfit).toBe(100000);
      const next = build({ ...invoicedLater, ...closed, fyFilter: '2026-27' });
      expect(next.profitAndLoss.netProfit).toBe(50000);
      expect(next.balanceSheet.equity.retainedEarnings).toBe(100000);
      expect(Math.abs(next.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
    });

    it('all years together count each sale once', () => {
      expect(build({ ...data, fyFilter: 'all' }).profitAndLoss.netProfit).toBe(100000);
      expect(build({ ...invoicedLater, fyFilter: 'all' }).profitAndLoss.netProfit).toBe(150000);
    });
  });

  describe('4. a purchase order is owed to the vendor, but is a cost only when the vendor invoices', () => {
    const PENDING = 'Purchase Orders Not Yet Invoiced';
    const po = (extra = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved', date: '2026-03-28', subtotal: 30000, gst_amount: 5400, amount: 35400, ...extra });
    const pi = (extra = {}) => ({ id: 'pi1', pi_no: 'PI-1', invoice_date: '2026-06-08', vendor_id: 'v1', vendor_name: 'VendorCo', amount: 30000, gst_amount: 5400, status: 'Verified', linked_po_id: 'po1', ...extra });
    const inputGst = (s) => ['Input GST Credit', 'Input CGST', 'Input SGST', 'Input IGST'].reduce((t, a) => t + bal(s, a), 0);
    // Last year: a show invoiced at 1,00,000, with a PO of 30,000 + 5,400 GST the vendor has not invoiced.
    const data = {
      clients,
      projects: [delivered('p1', 100000, { end_date: '2026-03-20', invoice_status: 'Invoiced', invoice_no: 'INV-a', tax_invoice_id: 'a', purchase_orders: [po()] })],
      taxInvoices: [invoice('a', 'p1', 100000, '2026-03-25')],
    };
    const billed = { ...data, purchaseInvoices: [pi()] };

    it('the PO is owed to the vendor at once', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(bal(s, 'Party: VendorCo')).toBe(-35400);
      expect(s.balanceSheet.liabilities.accountsPayable).toBe(35400);
    });

    it('but it is not a cost yet, and no input GST is taken on it', () => {
      const s = build({ ...data, fyFilter: '2025-26' });
      expect(bal(s, 'Purchase Expense')).toBe(0);
      expect(inputGst(s)).toBe(0);
      expect(s.profitAndLoss.netProfit).toBe(100000);
      expect(bal(s, PENDING)).toBe(35400);
      expect(s.balanceSheet.assets.unbilledPurchases).toBe(35400);
      expect(Math.abs(s.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
      expect(s.trialBalance.isBalanced).toBe(true);
    });

    it('what we owe is carried over into the next year, still not a cost', () => {
      const s = build({ ...data, fyFilter: '2026-27' });
      expect(bal(s, 'Party: VendorCo')).toBe(-35400);
      expect(bal(s, PENDING)).toBe(35400);
      expect(bal(s, 'Purchase Expense')).toBe(0);
      expect(partyBalanceSplit(s.ledger.find((r) => r.account === 'Party: VendorCo'), s.unbilledByParty)).toEqual({ balance: -35400, billed: 0, unbilled: -35400 });
    });

    it('when the vendor invoices, the cost and its input GST fall in the year of that invoice', () => {
      const s = build({ ...billed, fyFilter: '2026-27' });
      expect(bal(s, 'Purchase Expense')).toBe(30000);
      expect(inputGst(s)).toBe(5400);
      expect(bal(s, 'Party: VendorCo')).toBe(-35400); // owed once
      expect(bal(s, PENDING)).toBe(0);
      expect(s.profitAndLoss.netProfit).toBe(-30000);
    });

    it('a closed year\'s profit does not change when the vendor invoices later', () => {
      const closed = { fiscalYearClosings: [closing(100000)], manualJournalEntries: [voucher(100000)] };
      expect(build({ ...data, ...closed, fyFilter: '2025-26' }).profitAndLoss.netProfit).toBe(100000);
      expect(build({ ...billed, ...closed, fyFilter: '2025-26' }).profitAndLoss.netProfit).toBe(100000);
      const next = build({ ...billed, ...closed, fyFilter: '2026-27' });
      expect(next.balanceSheet.equity.retainedEarnings).toBe(100000);
      expect(Math.abs(next.balanceSheet.unclassifiedDifference)).toBeLessThan(0.01);
    });

    it('a vendor invoice accepted on the PO itself is an invoice: it is a cost at once', () => {
      const accepted = po({ vendor_invoice: { invoice_no: 'VI-9', status: 'Accepted', base_amount: 30000, gst_amount: 5400, total_amount: 35400, invoice_date: '2026-03-29' } });
      const s = build({ ...data, projects: [{ ...data.projects[0], purchase_orders: [accepted] }], fyFilter: '2025-26' });
      expect(bal(s, 'Purchase Expense')).toBe(30000);
      expect(inputGst(s)).toBe(5400);
      expect(bal(s, PENDING)).toBe(0);
    });

    it('income and cost follow the same rule: unbilled work and its un-invoiced PO both stay out of profit', () => {
      const d = { clients, projects: [delivered('p9', 100000, { purchase_orders: [po()] })] };
      const s = build({ ...d, fyFilter: '2025-26' });
      expect(s.profitAndLoss.netProfit).toBe(0);
      expect(bal(s, 'Party: Acme')).toBe(100000);
      expect(bal(s, 'Party: VendorCo')).toBe(-35400);
    });

    it('all years together count the vendor invoice once', () => {
      const s = build({ ...billed, fyFilter: 'all' });
      expect(bal(s, 'Purchase Expense')).toBe(30000);
      expect(bal(s, 'Party: VendorCo')).toBe(-35400);
      expect(bal(s, PENDING)).toBe(0);
    });
  });
});
