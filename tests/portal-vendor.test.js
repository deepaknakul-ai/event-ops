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
      [doc('p1', { project_name: 'Expo', client_id: 'c9' }), doc('p2', { project_name: 'Old Show', client_id: 'c8', purchase_orders: [po({ id: 'po2', po_no: 'PO-002' })] })],
      [doc('p1', { purchase_orders: [po()], package_cost: 500000 })],
    );
    expect(out).toEqual([
      { project_name: 'Expo', purchase_orders: [po()], vendor_allocations: [] },
      { project_name: 'Old Show', purchase_orders: [po({ id: 'po2', po_no: 'PO-002' })], vendor_allocations: [] },
    ]);
  });

  it('carries nothing else from the owning client\'s project', () => {
    const out = vendorProjectsFrom([doc('p1', { project_name: 'Expo', client_id: 'c9', venue: 'Hall 5' })], [doc('p1', { purchase_orders: [po()], package_cost: 500000, items: [{ rate: 1 }] })]);
    expect(Object.keys(out[0]).sort()).toEqual(['project_name', 'purchase_orders', 'vendor_allocations']);
  });
});

describe('buildVendorPortal', () => {
  const projects = [{ project_name: 'Expo', purchase_orders: [po(), po({ id: 'x', po_no: 'PO-OTHER', vendor_id: 'v2', amount: 999 })], vendor_allocations: [] }];

  it('finds the vendor\'s purchase order on another client\'s project', () => {
    const v = buildVendorPortal({ projects, vendorId: 'v1', paid: 50000 });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'PO PO-001', amount: 118000 }]);
    expect(v.billed).toBe(118000);
    expect(v.paid).toBe(50000);
    expect(v.balance).toBe(68000);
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

  it('uses a verified vendor invoice in place of the PO price', () => {
    const withInvoice = [{ project_name: 'Expo', purchase_orders: [po({ purchase_invoice_summary: { status: 'Verified', total: 106200 } })] }];
    expect(buildVendorPortal({ projects: withInvoice, vendorId: 'v1' }).billed).toBe(106200);
    const pending = [{ project_name: 'Expo', purchase_orders: [po({ purchase_invoice_summary: { status: 'Pending', total: 106200 } })] }];
    expect(buildVendorPortal({ projects: pending, vendorId: 'v1' }).billed).toBe(118000);
    const embedded = [{ project_name: 'Expo', purchase_orders: [po({ vendor_invoice: { status: 'Accepted', total_amount: 110000 } })] }];
    expect(buildVendorPortal({ projects: embedded, vendorId: 'v1' }).billed).toBe(110000);
  });

  it('prices a package PO, keeping a stored 0 GST', () => {
    const pkg = [{ project_name: 'Expo', purchase_orders: [po({ package_cost: 50000, package_cost_gst: 18, gst_amount: 0, amount: 0 }), po({ id: 'b', po_no: 'B', package_cost: 10000, package_cost_gst: 18, gst_amount: undefined })] }];
    expect(buildVendorPortal({ projects: pkg, vendorId: 'v1' }).billed).toBe(61800);
  });

  it('skips cancelled orders and counts allocations that have no PO yet', () => {
    const mixed = [{ project_name: 'Expo', purchase_orders: [po({ status: 'Cancelled' })], vendor_allocations: [
      { vendor_id: 'v1', item_name: 'Truss', amount: 10000, tax_amount: 11800 },
      { vendor_id: 'v1', item_name: 'Linked', amount: 5000, tax_amount: 5900, po_id: 'po1' },
      { vendor_id: 'v2', item_name: 'Other', amount: 7000 },
    ] }];
    const v = buildVendorPortal({ projects: mixed, vendorId: 'v1' });
    expect(v.jobs).toEqual([{ project: 'Expo', item: 'Truss', amount: 11800 }]);
    expect(v.billed).toBe(11800);
  });

  it('copes with nothing', () => {
    expect(buildVendorPortal({ projects: [], vendorId: 'v1' })).toEqual({ jobs: [], billed: 0, paid: 0, balance: 0, adjustments: { credit: 0, debit: 0 } });
  });
});
