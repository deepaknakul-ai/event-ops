import { describe, it, expect } from 'vitest';
import portal from '../functions/portal-vendor.cjs';

const { vendorProjectsFrom, buildVendorPortal } = portal;

// A vendor's purchase orders sit on OTHER clients' projects. The portal used to
// look only at projects where the vendor was the client, so it found none: job
// value 0 and a negative balance.
const po = (extra = {}) => ({ id: 'po1', po_no: 'PO-001', vendor_id: 'v1', vendor_name: 'SoundCo', status: 'Approved', subtotal: 100000, gst_amount: 18000, amount: 118000, ...extra });
const doc = (id, data) => ({ id, data });

describe('vendorProjectsFrom', () => {
  it('takes purchase orders from the money copy of each project, else from the project', () => {
    const out = vendorProjectsFrom(
      [doc('p1', { project_name: 'Expo', client_id: 'c9', status: 'Ongoing' }), doc('p2', { project_name: 'Old Show', client_id: 'c8', purchase_orders: [po({ id: 'po2', po_no: 'PO-002' })] })],
      [doc('p1', { purchase_orders: [po()], package_cost: 500000 })],
    );
    expect(out).toEqual([
      { id: 'p1', project_name: 'Expo', status: 'Ongoing', purchase_orders: [po()], vendor_allocations: [] },
      { id: 'p2', project_name: 'Old Show', status: '', purchase_orders: [po({ id: 'po2', po_no: 'PO-002' })], vendor_allocations: [] },
    ]);
  });

  it('carries nothing else from the owning client\'s project', () => {
    const out = vendorProjectsFrom([doc('p1', { project_name: 'Expo', client_id: 'c9', venue: 'Hall 5' })], [doc('p1', { purchase_orders: [po()], package_cost: 500000, items: [{ rate: 1 }] })]);
    expect(Object.keys(out[0]).sort()).toEqual(['id', 'project_name', 'purchase_orders', 'status', 'vendor_allocations']);
  });
});

// The portal now uses the books' rule for what a vendor is owed (the same one
// as the Clients, Outsourcing and Finance screens): vendor invoices in force,
// plus purchase orders not yet invoiced on jobs that are running or finished.
// An order for a job not started, and an allocation with no order, are plans.
describe('buildVendorPortal', () => {
  const expo = (extra = {}) => ({ id: 'p1', project_name: 'Expo', status: 'Ongoing', purchase_orders: [po(), po({ id: 'x', po_no: 'PO-OTHER', vendor_id: 'v2', amount: 999 })], vendor_allocations: [], ...extra });
  const pi = (extra = {}) => ({ id: 'pi1', pi_no: 'PI-1', vendor_id: 'v1', invoice_date: '2026-06-20', amount: 90000, gst_amount: 16200, status: 'Verified', ...extra });
  const projects = [expo()];

  it('finds the vendor\'s purchase order on another client\'s project', () => {
    const v = buildVendorPortal({ projects, vendorId: 'v1', paid: 50000 });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'PO PO-001 (not yet invoiced)', amount: 118000, state: 'not_invoiced' }]);
    expect(v).toMatchObject({ billed: 118000, invoiced: 0, notInvoiced: 118000, planned: 0, paid: 50000, balance: 68000 });
  });

  it('a vendor invoice takes the place of its purchase order, even while Pending', () => {
    const v = buildVendorPortal({ projects, purchaseInvoices: [pi({ status: 'Pending', linked_po_id: 'po1', invoice_ref: 'SC/77' })], vendorId: 'v1' });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'Invoice SC/77 (PO PO-001)', amount: 106200, state: 'invoiced' }]);
    expect(v).toMatchObject({ billed: 106200, invoiced: 106200, notInvoiced: 0, balance: 106200 });
  });

  it('counts a vendor invoice that has no purchase order', () => {
    const v = buildVendorPortal({ projects: [], purchaseInvoices: [pi({ amount: 50000, gst_amount: 9000 }), pi({ id: 'o', vendor_id: 'v2' })], vendorId: 'v1' });
    expect(v.jobs).toEqual([{ project: '', item: 'Invoice PI-1', amount: 59000, state: 'invoiced' }]);
    expect(v.billed).toBe(59000);
  });

  it('a rejected vendor invoice does not count, and its order counts again', () => {
    const v = buildVendorPortal({ projects, purchaseInvoices: [pi({ status: 'Rejected', linked_po_id: 'po1' })], vendorId: 'v1' });
    expect(v).toMatchObject({ billed: 118000, invoiced: 0, notInvoiced: 118000 });
  });

  it('an order for a job that has not started is listed as planned and is not in the balance', () => {
    const v = buildVendorPortal({ projects: [expo({ status: 'Confirmed' })], vendorId: 'v1', paid: 10000 });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'PO PO-001 (job not started, not payable yet)', amount: 118000, state: 'planned' }]);
    expect(v).toMatchObject({ billed: 0, planned: 118000, paid: 10000, balance: -10000 });
  });

  it('adds what we already owed (credit opening balance) for a vendor', () => {
    const v = buildVendorPortal({ projects, vendorId: 'v1', paid: 50000, foldLedger: true, openingBalance: { debit: 0, credit: 30000 } });
    expect(v.balance).toBe(98000);
    expect(v.adjustments).toEqual({ credit: 30000, debit: 0 });
  });

  it('takes journal entries on the vendor\'s account into the balance', () => {
    const v = buildVendorPortal({ projects, vendorId: 'v1', paid: 0, foldLedger: true, journalRows: [{ debit: 2000, credit: 0 }, { debit: 0, credit: 500 }] });
    expect(v.balance).toBe(116500); // 1,18,000 - 2,000 TDS + 500 debit note
    expect(v.adjustments).toEqual({ credit: 500, debit: 2000 });
  });

  it('leaves the ledger entries out when they are already counted on the client side', () => {
    const v = buildVendorPortal({ projects, vendorId: 'v1', paid: 50000, foldLedger: false, openingBalance: { debit: 0, credit: 30000 }, journalRows: [{ debit: 1, credit: 0 }] });
    expect(v.balance).toBe(68000);
    expect(v.adjustments).toEqual({ credit: 0, debit: 0 });
  });

  it('uses an invoice kept on the order the old way in place of the PO price', () => {
    const embedded = [expo({ purchase_orders: [po({ vendor_invoice: { invoice_no: 'V/90', status: 'Accepted', total_amount: 110000 } })] })];
    const v = buildVendorPortal({ projects: embedded, vendorId: 'v1' });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'Invoice V/90 (PO PO-001)', amount: 110000, state: 'invoiced' }]);
  });

  it('prices a package PO, keeping a stored 0 GST', () => {
    const pkg = [expo({ purchase_orders: [po({ package_cost: 50000, package_cost_gst: 18, gst_amount: 0, amount: 0 }), po({ id: 'b', po_no: 'B', package_cost: 10000, package_cost_gst: 18, gst_amount: undefined })] })];
    expect(buildVendorPortal({ projects: pkg, vendorId: 'v1' }).billed).toBe(61800);
  });

  it('skips cancelled orders; an allocation with no PO is listed as planned, not owed', () => {
    const mixed = [expo({ purchase_orders: [po({ status: 'Cancelled' })], vendor_allocations: [
      { vendor_id: 'v1', item_name: 'Truss', amount: 10000, tax_amount: 11800 },
      { vendor_id: 'v1', item_name: 'Linked', amount: 5000, tax_amount: 5900, po_id: 'po1' },
      { vendor_id: 'v2', item_name: 'Other', amount: 7000 },
    ] })];
    const v = buildVendorPortal({ projects: mixed, vendorId: 'v1' });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'Truss (planned, no purchase order yet)', amount: 11800, state: 'planned' }]);
    expect(v).toMatchObject({ billed: 0, planned: 11800, balance: 0 });
  });

  it('gives the audit\'s example the books\' answer: 2,95,000', () => {
    const example = [expo({ purchase_orders: [po({ subtotal: 300000, gst_amount: 54000, amount: 354000 })], vendor_allocations: [{ vendor_id: 'v1', item_name: 'Lights', amount: 50000, tax_amount: 59000 }] })];
    const invoices = [pi({ status: 'Pending', linked_po_id: 'po1', amount: 200000, gst_amount: 36000 }), pi({ id: 'pi2', pi_no: 'PI-2', amount: 50000, gst_amount: 9000, include_in_ledger: false })];
    const v = buildVendorPortal({ projects: example, purchaseInvoices: invoices, vendorId: 'v1' });
    expect(v).toMatchObject({ billed: 295000, planned: 59000, balance: 295000 });
  });

  it('copes with nothing', () => {
    expect(buildVendorPortal({ projects: [], vendorId: 'v1' })).toEqual({ jobs: [], billed: 0, invoiced: 0, notInvoiced: 0, planned: 0, paid: 0, balance: 0, adjustments: { credit: 0, debit: 0 } });
  });
});
