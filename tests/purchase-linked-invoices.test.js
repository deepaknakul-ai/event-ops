import { describe, it, expect } from 'vitest';
import { buildAccountingSnapshot as clientSnap } from '../src/utils/accounting.js';
import ported from '../functions/books-digest.cjs';

// A vendor's invoice is a real bill: once it is recorded it must reach the books,
// whatever happens to the purchase order it was linked to. The purchase order is
// only an estimate, used until a bill arrives. Runs against the client engine and
// its server copy.
const po = (extra = {}) => ({
  id: 'po1', po_no: 'PO-001', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved',
  date: '2026-05-01', subtotal: 300000, gst_amount: 54000, amount: 354000, ...extra,
});
const project = (extra = {}) => ({
  id: 'p1', project_name: 'Show', client_id: 'c1', status: 'Ongoing', end_date: '2026-05-20',
  purchase_orders: [po()], ...extra,
});
const pi = (id, amount, gst, extra = {}) => ({
  id, pi_no: `PI-${id}`, invoice_date: '2026-05-10', vendor_id: 'v1', vendor_name: 'VendorCo',
  amount, gst_amount: gst, status: 'Verified', linked_po_id: 'po1', linked_po_no: 'PO-001', ...extra,
});

describe.each([['client engine', clientSnap], ['server copy', ported.buildAccountingSnapshot]])('%s', (_, build) => {
  const books = (data) => build({ fyFilter: 'all', ...data });
  const bal = (snap, account) => { const row = snap.ledger.find((r) => r.account === account); return row ? row.balance : 0; };
  const inputGst = (snap) => ['Input GST Credit', 'Input CGST', 'Input SGST', 'Input IGST'].reduce((s, a) => s + bal(snap, a), 0);

  // The owner's rule (20 Dec 2026): a purchase order is owed to the vendor at
  // once, but it is a cost only when the vendor's invoice is entered.
  it('shows the purchase order as owed, not yet as a cost, while no vendor invoice has arrived', () => {
    const s = books({ projects: [project()] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(bal(s, 'Party: VendorCo')).toBe(-354000);
    expect(bal(s, 'Purchase Expense')).toBe(0);
    expect(inputGst(s)).toBe(0);
    expect(bal(s, 'Purchase Orders Not Yet Invoiced')).toBe(354000);
  });

  it('replaces the purchase order with the vendor invoice once it is linked', () => {
    const s = books({ projects: [project()], purchaseInvoices: [pi('a', 280000, 50400)] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(s.purchaseBook[0].invoiceNo).toBe('PI-a');
    expect(s.purchaseBook[0].projectId).toBe('p1');
    expect(bal(s, 'Purchase Expense')).toBe(280000);
    expect(inputGst(s)).toBe(50400);
    expect(bal(s, 'Party: VendorCo')).toBe(-330400);
  });

  it('counts both invoices when the vendor bills one purchase order in two parts', () => {
    const s = books({ projects: [project()], purchaseInvoices: [pi('a', 100000, 18000), pi('b', 200000, 36000, { invoice_date: '2026-06-02' })] });
    expect(s.purchaseBook.map((r) => r.invoiceNo)).toEqual(['PI-a', 'PI-b']);
    expect(bal(s, 'Purchase Expense')).toBe(300000);
    expect(inputGst(s)).toBe(54000);
    expect(bal(s, 'Party: VendorCo')).toBe(-354000);
  });

  it.each(['Quoted', 'Confirmed', 'Settled', 'Cancelled'])('keeps the vendor invoice when the project is %s', (status) => {
    const s = books({ projects: [project({ status })], purchaseInvoices: [pi('a', 50000, 9000)] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(bal(s, 'Purchase Expense')).toBe(50000);
    expect(inputGst(s)).toBe(9000);
    expect(bal(s, 'Party: VendorCo')).toBe(-59000);
  });

  it('shows a paid vendor as settled, not as someone who owes us', () => {
    const s = books({
      projects: [project({ status: 'Confirmed' })],
      purchaseInvoices: [pi('a', 50000, 9000)],
      vendorPayments: [{ id: 'vp1', date: '2026-05-15', vendor_id: 'v1', vendor_name: 'VendorCo', amount: 59000, mode: 'Bank' }],
    });
    expect(bal(s, 'Party: VendorCo')).toBe(0);
  });

  it('keeps the vendor invoice when its purchase order is cancelled', () => {
    const s = books({ projects: [project({ purchase_orders: [po({ status: 'Cancelled' })] })], purchaseInvoices: [pi('a', 100000, 18000)] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(bal(s, 'Purchase Expense')).toBe(100000);
    expect(bal(s, 'Party: VendorCo')).toBe(-118000);
  });

  it('keeps the vendor invoice when its purchase order no longer exists', () => {
    const s = books({ projects: [project({ purchase_orders: [] })], purchaseInvoices: [pi('a', 100000, 18000)] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(bal(s, 'Party: VendorCo')).toBe(-118000);
  });

  it('matches a vendor invoice linked the old way (project id and PO number)', () => {
    const s = books({ projects: [project()], purchaseInvoices: [pi('a', 280000, 50400, { linked_po_id: 'p1::PO-001' })] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(s.purchaseBook[0].projectId).toBe('p1');
    expect(bal(s, 'Purchase Expense')).toBe(280000);
  });

  it('goes back to the purchase order when the linked invoice is rejected', () => {
    const s = books({ projects: [project()], purchaseInvoices: [pi('a', 280000, 50400, { status: 'Rejected' })] });
    expect(s.purchaseBook).toHaveLength(1);
    expect(s.purchaseBook[0].invoiceNo).toBe('PO-001');
    expect(bal(s, 'Party: VendorCo')).toBe(-354000);
    expect(bal(s, 'Purchase Expense')).toBe(0); // owed again, but not a cost without an invoice
    expect(bal(s, 'Purchase Orders Not Yet Invoiced')).toBe(354000);
  });

  it('puts the GST of a linked invoice under CGST and SGST when the supply is within the state', () => {
    const s = books({ projects: [project()], purchaseInvoices: [pi('a', 100000, 18000, { supply_type: 'intra' })] });
    expect(bal(s, 'Input CGST')).toBe(9000);
    expect(bal(s, 'Input SGST')).toBe(9000);
    expect(bal(s, 'Input GST Credit')).toBe(0);
  });

  it('books each invoice in the year of its own date', () => {
    const data = { projects: [project({ purchase_orders: [po({ date: '2026-03-28' })] })], purchaseInvoices: [pi('a', 200000, 36000)] };
    expect(build({ ...data, fyFilter: '2025-26' }).purchaseBook).toHaveLength(0);
    const next = build({ ...data, fyFilter: '2026-27' });
    expect(next.purchaseBook).toHaveLength(1);
    expect(bal(next, 'Party: VendorCo')).toBe(-236000);
  });
});
