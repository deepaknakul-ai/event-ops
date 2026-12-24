// Parity guard: functions/vendor-account.cjs is a VERBATIM port of
// src/utils/vendorAccount.js. The server cannot import the ESM module, yet the
// vendor portal (getPortalData) must answer "what is this vendor owed?" exactly
// as the Clients, Outsourcing and Finance screens and the public ledger link do.
// If this test fails, the client source moved and the port must follow.
import { describe, expect, it } from 'vitest';
import { vendorAccount as orig, vendorLedgerRows as origRows, vendorLinesByJob as origByJob, vendorOpening as origOpening } from '../src/utils/vendorAccount.js';
import ported from '../functions/vendor-account.cjs';

const { vendorAccount: port, vendorLedgerRows: portRows, vendorLinesByJob: portByJob, vendorOpening: portOpening } = ported;

const po = (over = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: 'v1', status: 'Approved', date: '2026-06-18', subtotal: 300000, gst_amount: 54000, amount: 354000, ...over });
const pi = (over = {}) => ({ id: 'pi1', pi_no: 'PI-1', vendor_id: 'v1', invoice_date: '2026-06-20', amount: 200000, gst_amount: 36000, status: 'Verified', ...over });

// Every branch of the rule, on two vendors.
const projects = [
  { id: 'p1', project_name: 'Show 1', status: 'Ongoing', start_date: '2026-06-15', party_company_id: 'b1', purchase_orders: [
    po(),
    po({ id: 'po2', po_no: 'PO-2', amount: 118000, subtotal: 100000, gst_amount: 18000 }),
    po({ id: 'po3', po_no: 'PO-3', status: 'Cancelled' }),
    po({ id: 'po4', po_no: 'PO-4', package_cost: 50000, package_cost_gst: 18, gst_amount: 0, amount: 0 }),
    po({ id: 'po5', po_no: 'PO-5', vendor_invoice: { invoice_no: 'V/90', invoice_date: '2026-06-22', status: 'Verified', base_amount: 250000, gst_amount: 45000, total_amount: 295000 } }),
    po({ id: 'po6', po_no: 'PO-6', purchase_invoice_id: 'gone', purchase_invoice_no: 'PI-9', purchase_invoice_summary: { status: 'Verified', total: 106200, amount: 90000, gst_amount: 16200 } }),
    po({ id: 'po7', po_no: 'PO-7', vendor_id: 'v2', amount: 59000, subtotal: 50000, gst_amount: 9000 }),
    po({ id: 'po8', po_no: 'PO-8', purchase_invoice_id: 'pi5', purchase_invoice_no: 'PI-5', purchase_invoice_summary: { status: 'Verified', total: 70800 } }),
  ], vendor_allocations: [
    { id: 'a1', vendor_id: 'v1', item_name: 'Lights', amount: 50000, tax_amount: 59000 },
    { id: 'a2', vendor_id: 'v1', item_name: 'Linked', amount: 5000, tax_amount: 5900, po_id: 'po1' },
    { id: 'a3', vendor_id: 'v2', description: 'Truss', amount: 7000 },
  ] },
  { id: 'p2', project_name: 'Show 2', status: 'Confirmed', start_date: '2026-08-01', purchase_orders: [po({ id: 'po20', po_no: 'PO-20' })] },
  { id: 'p3', project_name: 'Show 3', status: 'Completed', start_date: '2026-05-01', purchase_orders: [po({ id: '', po_no: 'PO-30' })] },
  null,
];
const purchaseInvoices = [
  pi({ status: 'Pending', linked_po_id: 'po1' }),
  pi({ id: 'pi2', pi_no: 'PI-2', amount: 100000, gst_amount: 18000, linked_po_id: 'p1::PO-1', invoice_ref: 'SC/77', description: 'Second bill' }),
  pi({ id: 'pi3', pi_no: 'PI-3', amount: 50000, gst_amount: 9000, project_id: 'p1', party_company_id: 'b2' }),
  pi({ id: 'pi4', pi_no: 'PI-4', status: 'Rejected', linked_po_id: 'po2' }),
  pi({ id: 'pi5', pi_no: 'PI-5', status: 'Cancelled', linked_po_id: 'po8', amount: 60000, gst_amount: 10800 }),
  pi({ id: 'pi6', pi_no: 'PI-6', vendor_id: '', linked_po_id: 'p3::PO-30', amount: 10000, gst_amount: 1800 }),
  pi({ id: 'pi7', pi_no: 'PI-7', vendor_id: 'v2', amount: 20000, gst_amount: 3600 }),
  null,
];

describe('vendor-account.cjs ↔ vendorAccount.js parity', () => {
  for (const vendorId of ['v1', 'v2', 'nobody']) {
    it(`gives the same account for ${vendorId}`, () => {
      const args = { vendorId, projects, purchaseInvoices, paid: 123456.789, opening: -5000 };
      const a = orig(args);
      if (vendorId === 'v1') expect(new Set(a.lines.map((l) => l.origin))).toEqual(new Set(['invoice', 'stamp', 'embedded', 'po', 'allocation']));
      expect(port(args)).toEqual(a);
    });
  }

  it('gives the same account when the invoice list is missing or empty', () => {
    for (const list of [null, undefined, []]) {
      expect(port({ vendorId: 'v1', projects, purchaseInvoices: list })).toEqual(orig({ vendorId: 'v1', projects, purchaseInvoices: list }));
    }
  });

  it('gives the same account with a branch filter', () => {
    const matches = (row, project) => (row.party_company_id || project.party_company_id) === 'b1';
    const args = { vendorId: 'v1', projects, purchaseInvoices, matches };
    expect(port(args)).toEqual(orig(args));
  });

  it('gives the same lines for every vendor at once', () => {
    const args = { anyVendor: true, projects, purchaseInvoices };
    expect(orig(args).lines.length).toBeGreaterThan(8);
    expect(port(args)).toEqual(orig(args));
  });

  it('copes with nothing, the same way', () => {
    expect(port()).toEqual(orig());
  });

  it('the helpers built on the account agree too', () => {
    const lines = orig({ vendorId: 'v1', projects, purchaseInvoices }).lines;
    expect(origRows(lines).rows.length).toBeGreaterThan(3);
    expect(portRows(lines)).toEqual(origRows(lines));
    expect(portByJob(lines)).toEqual(origByJob(lines));
    for (const party of [null, { type: 'Both', opening_balance: { amount: 5, side: 'Cr' } }, { type: 'Vendor', opening_balance: { amount: 30000, side: 'Cr' } }, { type: 'Vendor', opening_balance: { amount: '1200.555', side: 'dr' } }]) {
      expect(portOpening(party)).toBe(origOpening(party));
    }
  });
});
