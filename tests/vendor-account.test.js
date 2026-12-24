import { describe, it, expect } from 'vitest';
import { vendorAccount, vendorOpening, vendorLinesByJob, vendorLedgerRows } from '../src/utils/vendorAccount.js';
import { buildAccountingSnapshot } from '../src/utils/accounting.js';

// Audit finding 75: what a vendor is owed was worked out differently on the
// Clients page, the Outsourcing page, the Finance page and in the books. One
// helper now gives the in-app screens the books' own rule (owner's rule 4):
//   - every vendor invoice in force counts, linked to a purchase order or not,
//     and however many there are on one order;
//   - a purchase order with no vendor invoice counts as "not yet invoiced" once
//     its job is running or finished;
//   - a purchase order for a job that has not started, and an allocation with no
//     purchase order, are plans: shown, but not owed.
const V = 'v1';
const po = (over = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: V, vendor_name: 'SoundCo', status: 'Approved', date: '2026-06-18', subtotal: 300000, gst_amount: 54000, amount: 354000, ...over });
const pi = (over = {}) => ({ id: 'pi1', pi_no: 'PI-1', vendor_id: V, vendor_name: 'SoundCo', invoice_date: '2026-06-20', amount: 200000, gst_amount: 36000, status: 'Verified', ...over });
const job = (over = {}) => ({ id: 'p1', project_name: 'Show 1', client_id: 'c1', status: 'Ongoing', start_date: '2026-06-15', end_date: '2026-06-25', items: [], ...over });
const alloc = (over = {}) => ({ id: 'a1', vendor_id: V, item_name: 'Lights', amount: 50000, tax_amount: 59000, ...over });
const kinds = (acc) => acc.lines.map((l) => [l.kind, l.label, l.total]);

describe('what a vendor is owed', () => {
  it('a purchase order with no vendor invoice is owed, as not yet invoiced', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [], paid: 100000 });
    expect(acc).toMatchObject({ invoiced: 0, notInvoiced: 354000, owed: 354000, owedBase: 300000, planned: 0, paid: 100000, balance: 254000 });
    expect(kinds(acc)).toEqual([['po', 'PO PO-1 (not yet invoiced)', 354000]]);
  });

  it('a vendor invoice replaces its purchase order, even while it is still Pending', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [pi({ status: 'Pending', linked_po_id: 'po1' })], paid: 0 });
    expect(acc).toMatchObject({ invoiced: 236000, notInvoiced: 0, owed: 236000, owedBase: 200000, balance: 236000 });
    expect(kinds(acc)).toEqual([['invoice', 'Vendor invoice PI-1 (PO PO-1)', 236000]]);
  });

  it('counts every vendor invoice on one purchase order, not just the first', () => {
    const invoices = [pi({ linked_po_id: 'po1' }), pi({ id: 'pi2', pi_no: 'PI-2', amount: 100000, gst_amount: 18000, linked_po_id: 'p1::PO-1' })];
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: invoices, paid: 0 });
    expect(acc.invoiced).toBe(354000);
    expect(acc.lines.map((l) => l.label)).toEqual(['Vendor invoice PI-1 (PO PO-1)', 'Vendor invoice PI-2 (PO PO-1)']);
  });

  it('counts a vendor invoice that is not linked to any purchase order', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job()], purchaseInvoices: [pi({ amount: 50000, gst_amount: 9000 })], paid: 0 });
    expect(acc).toMatchObject({ invoiced: 59000, owed: 59000, balance: 59000 });
    expect(acc.lines[0]).toMatchObject({ kind: 'invoice', label: 'Vendor invoice PI-1', projectId: '', projectName: '' });
  });

  it('puts an unlinked vendor invoice under its job when the invoice names one', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job()], purchaseInvoices: [pi({ project_id: 'p1' })], paid: 0 });
    expect(acc.lines[0]).toMatchObject({ projectId: 'p1', projectName: 'Show 1' });
  });

  it('leaves out a rejected, cancelled, voided or draft vendor invoice, and its order counts again', () => {
    for (const status of ['Rejected', 'Cancelled', 'Voided', 'Draft']) {
      const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [pi({ status, linked_po_id: 'po1' })], paid: 0 });
      expect([status, acc.invoiced, acc.notInvoiced]).toEqual([status, 0, 354000]);
    }
  });

  it('leaves out a cancelled purchase order and other vendors', () => {
    const projects = [job({ purchase_orders: [po({ status: 'Cancelled' }), po({ id: 'po9', po_no: 'PO-9', vendor_id: 'other' })] })];
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices: [pi({ id: 'x', vendor_id: 'other' })], paid: 0 });
    expect(acc).toMatchObject({ owed: 0, planned: 0, balance: 0, lines: [] });
  });

  it('a vendor invoice kept on the order the old way counts as invoiced', () => {
    const old = po({ vendor_invoice: { invoice_no: 'V/90', invoice_date: '2026-06-22', status: 'Verified', base_amount: 250000, gst_amount: 45000, total_amount: 295000 } });
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [old] })], purchaseInvoices: [], paid: 0 });
    expect(acc).toMatchObject({ invoiced: 295000, notInvoiced: 0 });
    expect(acc.lines[0].label).toBe('Vendor invoice V/90 (PO PO-1)');
  });
});

describe('plans are shown but are not owed', () => {
  it('a purchase order for a job that has not started', () => {
    for (const status of ['Quoted', 'Confirmed']) {
      const acc = vendorAccount({ vendorId: V, projects: [job({ status, purchase_orders: [po()] })], purchaseInvoices: [], paid: 0 });
      expect([status, acc.owed, acc.planned, acc.balance]).toEqual([status, 0, 354000, 0]);
      expect(kinds(acc)).toEqual([['planned', 'PO PO-1 (job not started)', 354000]]);
    }
  });

  it('but a vendor invoice on such a job is owed all the same', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job({ status: 'Confirmed', purchase_orders: [po()] })], purchaseInvoices: [pi({ linked_po_id: 'po1' })], paid: 0 });
    expect(acc).toMatchObject({ invoiced: 236000, planned: 0, balance: 236000 });
  });

  it('an allocation with no purchase order', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job({ vendor_allocations: [alloc(), alloc({ id: 'a2', po_id: 'po1' })], purchase_orders: [po()] })], purchaseInvoices: [], paid: 0 });
    expect(acc).toMatchObject({ notInvoiced: 354000, planned: 59000, owed: 354000 });
    expect(kinds(acc)).toEqual([['po', 'PO PO-1 (not yet invoiced)', 354000], ['planned', 'Lights (no purchase order yet)', 59000]]);
  });
});

describe('paid, opening balance and advance', () => {
  it('a vendor paid more than is owed shows a negative balance (an advance)', () => {
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [], paid: 400000 });
    expect(acc.balance).toBe(-46000);
  });

  it('adds an opening balance we owe, and takes off one the vendor owes us', () => {
    const base = { vendorId: V, projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [], paid: 0 };
    expect(vendorAccount({ ...base, opening: 50000 })).toMatchObject({ opening: 50000, balance: 404000 });
    expect(vendorAccount({ ...base, opening: -4000 })).toMatchObject({ opening: -4000, balance: 350000 });
  });

  it('reads the opening balance of a party that is only a vendor', () => {
    expect(vendorOpening({ type: 'Vendor', opening_balance: { amount: 50000, side: 'Cr' } })).toBe(50000);
    expect(vendorOpening({ type: 'Vendor', opening_balance: { amount: '4000', side: 'Dr' } })).toBe(-4000);
    expect(vendorOpening({ type: 'Vendor' })).toBe(0);
    // A party that is client and vendor has ONE account; its opening balance is
    // already on the client side and must not be counted twice.
    expect(vendorOpening({ type: 'Both', opening_balance: { amount: 50000, side: 'Cr' } })).toBe(0);
    expect(vendorOpening(null)).toBe(0);
  });
});

describe('a role that cannot read vendor invoices', () => {
  // Managers do not receive the purchase-invoice list. The order carries a small
  // stamp of its invoice, so the screen can still use the invoiced figure.
  it('uses the invoice stamp saved on the purchase order', () => {
    const stamped = po({ purchase_invoice_id: 'pi1', purchase_invoice_no: 'PI-1', purchase_invoice_summary: { status: 'Pending', total: 236000, amount: 200000, gst_amount: 36000 } });
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [stamped] })], purchaseInvoices: null, paid: 0 });
    expect(acc).toMatchObject({ invoiced: 236000, owedBase: 200000, notInvoiced: 0 });
    expect(acc.lines[0].label).toBe('Vendor invoice PI-1 (PO PO-1)');
  });

  it('uses the stamp too when the list is empty rather than missing', () => {
    const stamped = po({ purchase_invoice_id: 'pi1', purchase_invoice_no: 'PI-1', purchase_invoice_summary: { status: 'Verified', total: 236000, amount: 200000, gst_amount: 36000 } });
    expect(vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [stamped] })], purchaseInvoices: [], paid: 0 }).invoiced).toBe(236000);
  });

  it('but an invoice we can see is the last word: a rejected one is not revived from an old stamp', () => {
    const stamped = po({ purchase_invoice_id: 'pi1', purchase_invoice_no: 'PI-1', purchase_invoice_summary: { status: 'Verified', total: 236000 } });
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [stamped] })], purchaseInvoices: [pi({ status: 'Rejected', linked_po_id: 'po1' })], paid: 0 });
    expect(acc).toMatchObject({ invoiced: 0, notInvoiced: 354000 });
  });

  it('falls back to the order when the stamp says the invoice was rejected', () => {
    const stamped = po({ purchase_invoice_id: 'pi1', purchase_invoice_summary: { status: 'Rejected', total: 236000 } });
    const acc = vendorAccount({ vendorId: V, projects: [job({ purchase_orders: [stamped] })], purchaseInvoices: null, paid: 0 });
    expect(acc).toMatchObject({ invoiced: 0, notInvoiced: 354000 });
  });
});

describe('branch filter', () => {
  it('keeps only the rows the caller asks for', () => {
    const projects = [job({ party_company_id: 'north', purchase_orders: [po()] }), job({ id: 'p2', project_name: 'Show 2', purchase_orders: [po({ id: 'po2', po_no: 'PO-2', subtotal: 100000, gst_amount: 18000, amount: 118000 })] })];
    const north = (row, project) => (row.party_company_id || project.party_company_id || 'primary') === 'north';
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices: [pi({ amount: 1000, gst_amount: 180 })], paid: 0, matches: north });
    expect(acc.owed).toBe(354000); // the other branch's order and the head-office invoice are left out
  });
});

describe('agrees with the books', () => {
  // The audit's own example (finding 75).
  it('PO 3,54,000 with a Pending invoice of 2,36,000, a separate invoice of 59,000 and an allocation of 59,000: 2,95,000', () => {
    const projects = [job({ purchase_orders: [po()], vendor_allocations: [alloc()] })];
    const purchaseInvoices = [pi({ status: 'Pending', linked_po_id: 'po1' }), pi({ id: 'pi2', pi_no: 'PI-2', amount: 50000, gst_amount: 9000, include_in_ledger: false })];
    const vendorPayments = [{ id: 'vp1', vendor_id: V, vendor_name: 'SoundCo', date: '2026-06-28', amount: 100000, mode: 'Bank' }];
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices, paid: 100000 });
    expect(acc).toMatchObject({ invoiced: 295000, notInvoiced: 0, planned: 59000, owed: 295000, balance: 195000 });

    const snap = buildAccountingSnapshot({ clients: [{ id: V, name: 'SoundCo', type: 'Vendor' }], projects, purchaseInvoices, vendorPayments, fyFilter: 'all' });
    const party = snap.ledger.find((r) => r.account === 'Party: SoundCo');
    expect(-party.balance).toBe(acc.balance);
  });

  it('a purchase order not yet invoiced on a running job, and one on a job not started', () => {
    const projects = [job({ purchase_orders: [po()] }), job({ id: 'p2', project_name: 'Show 2', status: 'Confirmed', purchase_orders: [po({ id: 'po2', po_no: 'PO-2' })] })];
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices: [], paid: 0 });
    const snap = buildAccountingSnapshot({ clients: [{ id: V, name: 'SoundCo', type: 'Vendor' }], projects, purchaseInvoices: [], fyFilter: 'all' });
    expect(-snap.ledger.find((r) => r.account === 'Party: SoundCo').balance).toBe(acc.balance);
    expect(acc).toMatchObject({ notInvoiced: 354000, planned: 354000, balance: 354000 });
  });
});

describe('lines grouped by job', () => {
  it('newest job first, owed and planned added up apart, and unlinked invoices last', () => {
    const projects = [
      job({ purchase_orders: [po()], vendor_allocations: [alloc()] }),
      job({ id: 'p2', project_name: 'Show 2', start_date: '2026-08-01', status: 'Confirmed', purchase_orders: [po({ id: 'po2', po_no: 'PO-2' })] }),
    ];
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices: [pi({ amount: 50000, gst_amount: 9000 })], paid: 0 });
    const groups = vendorLinesByJob(acc.lines);
    expect(groups.map((g) => [g.project_name, g.project_status, g.owed, g.planned, g.items.length])).toEqual([
      ['Show 2', 'Confirmed', 0, 354000, 1],
      ['Show 1', 'Ongoing', 354000, 59000, 2],
      ['Not linked to a job', '', 59000, 0, 1],
    ]);
    expect(groups.reduce((s, g) => s + g.owed, 0)).toBe(acc.owed);
    expect(groups.reduce((s, g) => s + g.planned, 0)).toBe(acc.planned);
  });
});

// The public ledger link, the vendor portal and the Reports ledgers used a rule of
// their own: a vendor invoice counted only when "Take in Ledger" was ticked, and
// every purchase order counted, started job or not. They now print the same
// lines the account above is made of.
describe('ledger rows for a vendor', () => {
  const rowsOf = (input) => vendorLedgerRows(vendorAccount({ vendorId: V, paid: 0, ...input }).lines);

  it('a vendor invoice is a row whether or not "Take in Ledger" was ticked', () => {
    const { rows } = rowsOf({ projects: [job()], purchaseInvoices: [pi({ amount: 50000, gst_amount: 9000, include_in_ledger: false, invoice_ref: 'SC/77', description: 'Extra speakers', party_company_id: 'b2' })] });
    expect(rows).toEqual([{ kind: 'invoice', tag: 'PI', date: '2026-06-20', desc: 'PI: PI-1 — Extra speakers', amount: 59000, invoice_status: 'Verified', invoice_no: 'SC/77', invoice_date: '2026-06-20', party_company_id: 'b2' }]);
  });

  it('a linked vendor invoice names its purchase order and takes its place', () => {
    const { rows } = rowsOf({ projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [pi({ status: 'Pending', linked_po_id: 'po1' })] });
    expect(rows.map((r) => [r.tag, r.desc, r.amount, r.invoice_status, r.invoice_no])).toEqual([['PI', 'PI: PI-1 (PO PO-1) — Show 1', 236000, 'Pending', 'PI-1']]);
  });

  it('a purchase order not yet invoiced on a running job is a row, dated as the order', () => {
    const { rows, planned } = rowsOf({ projects: [job({ party_company_id: 'b1', purchase_orders: [po()] })], purchaseInvoices: [] });
    expect(rows).toEqual([{ kind: 'po', tag: 'PO', date: '2026-06-18', desc: 'PO: PO-1 — Show 1 (not yet invoiced)', amount: 354000, invoice_status: null, invoice_no: null, invoice_date: null, party_company_id: 'b1' }]);
    expect(planned).toEqual([]);
  });

  it('a purchase order for a job not started, and an allocation with no order, are kept apart as plans', () => {
    const projects = [job({ status: 'Confirmed', party_company_id: 'b1', purchase_orders: [po()], vendor_allocations: [alloc()] })];
    const { rows, planned } = rowsOf({ projects, purchaseInvoices: [] });
    expect(rows).toEqual([]);
    expect(planned).toEqual([
      { origin: 'po', date: '2026-06-18', desc: 'PO: PO-1 — Show 1', amount: 354000, party_company_id: 'b1' },
      { origin: 'allocation', date: '', desc: 'Lights — Show 1', amount: 59000, party_company_id: 'b1' },
    ]);
  });

  it('an invoice kept on the order the old way is a row under its own number and date', () => {
    const old = po({ vendor_invoice: { invoice_no: 'V/90', invoice_date: '2026-06-22', status: 'Verified', base_amount: 250000, gst_amount: 45000, total_amount: 295000 } });
    const { rows } = rowsOf({ projects: [job({ purchase_orders: [old] })], purchaseInvoices: [] });
    expect(rows.map((r) => [r.tag, r.date, r.desc, r.amount, r.invoice_no])).toEqual([['PI', '2026-06-22', 'PI: V/90 (PO PO-1) — Show 1', 295000, 'V/90']]);
  });

  it('the rows add up to what is owed', () => {
    const projects = [job({ purchase_orders: [po(), po({ id: 'po3', po_no: 'PO-3', amount: 118000, subtotal: 100000, gst_amount: 18000 })], vendor_allocations: [alloc()] })];
    const acc = vendorAccount({ vendorId: V, projects, purchaseInvoices: [pi({ linked_po_id: 'po1' }), pi({ id: 'pi2', pi_no: 'PI-2', amount: 50000, gst_amount: 9000 })], paid: 0 });
    const { rows, planned } = vendorLedgerRows(acc.lines);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(acc.owed);
    expect(planned.reduce((s, r) => s + r.amount, 0)).toBe(acc.planned);
  });
});

// Job profit needs every vendor's lines on a job, not one vendor's.
describe('every vendor at once', () => {
  it('anyVendor gives the lines of all vendors; without it a missing vendor still gives nothing', () => {
    const projects = [job({ purchase_orders: [po(), po({ id: 'po9', po_no: 'PO-9', vendor_id: 'other', amount: 118000, subtotal: 100000, gst_amount: 18000 })], vendor_allocations: [alloc({ vendor_id: 'third' })] })];
    const invoices = [pi({ id: 'x', pi_no: 'PI-X', vendor_id: 'fourth', amount: 10000, gst_amount: 1800, project_id: 'p1' }), pi({ id: 'n', pi_no: 'PI-N', vendor_id: '', amount: 5000, gst_amount: 900, project_id: 'p1' })];
    const all = vendorAccount({ anyVendor: true, projects, purchaseInvoices: invoices });
    expect(all.lines.map((l) => [l.kind, l.label, l.base])).toEqual([
      ['invoice', 'Vendor invoice PI-X', 10000],
      ['invoice', 'Vendor invoice PI-N', 5000],
      ['po', 'PO PO-1 (not yet invoiced)', 300000],
      ['po', 'PO PO-9 (not yet invoiced)', 100000],
      ['planned', 'Lights (no purchase order yet)', 50000],
    ]);
    expect(vendorAccount({ projects, purchaseInvoices: invoices }).lines).toEqual([]);
    expect(vendorAccount({ vendorId: null, projects, purchaseInvoices: invoices }).lines).toEqual([]);
  });
});
