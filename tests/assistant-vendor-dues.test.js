import { describe, it, expect } from 'vitest';
import { executeAssistantIntent } from '../src/utils/assistant/executor.js';
import { vendorAccount } from '../src/utils/vendorAccount.js';

// The assistant's "vendor dues" answer used a rule of its own: only vendor
// invoices, only those with "Take in Ledger" not switched off, rejected ones
// included, purchase orders ignored. It now gives the same figure as the
// Clients, Outsourcing and Finance screens (audit finding 75).
const V = 'v1';
const clients = [
  { id: V, name: 'SoundCo', type: 'Vendor', opening_balance: { amount: 10000, side: 'Cr' } },
  { id: 'v2', name: 'LightCo', type: 'Both' },
  { id: 'c1', name: 'Acme', type: 'Client' },
];
const po = (over = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: V, status: 'Approved', date: '2026-06-18', subtotal: 300000, gst_amount: 54000, amount: 354000, ...over });
const pi = (over = {}) => ({ id: 'pi1', pi_no: 'PI-1', vendor_id: V, invoice_date: '2026-06-20', amount: 200000, gst_amount: 36000, status: 'Verified', ...over });
const ctx = {
  clients,
  projects: [
    { id: 'p1', project_name: 'Show 1', status: 'Ongoing', purchase_orders: [po(), po({ id: 'po2', po_no: 'PO-2', vendor_id: 'v2', subtotal: 100000, gst_amount: 18000, amount: 118000 })], vendor_allocations: [{ vendor_id: V, item_name: 'Lights', amount: 50000, tax_amount: 59000 }] },
    { id: 'p2', project_name: 'Show 2', status: 'Confirmed', purchase_orders: [po({ id: 'po3', po_no: 'PO-3', vendor_id: 'v2' })] },
  ],
  purchaseInvoices: [
    pi({ status: 'Pending', linked_po_id: 'po1' }),
    pi({ id: 'pi2', pi_no: 'PI-2', amount: 50000, gst_amount: 9000, include_in_ledger: false }),
    pi({ id: 'pi3', pi_no: 'PI-3', amount: 70000, gst_amount: 12600, status: 'Rejected', include_in_ledger: true }),
  ],
  vendorPayments: [{ vendor_id: V, amount: 100000 }, { vendor_id: 'c1', amount: 5 }],
};
const ask = () => executeAssistantIntent({ intent: 'vendor.payments', entities: {}, issues: [] }, ctx);

describe('assistant: vendor dues', () => {
  it('gives each vendor the same figure as the vendor account', () => {
    const res = ask();
    const rows = Object.fromEntries(res.rows.map((r) => [r.name, r]));
    // 2,36,000 (Pending invoice on PO-1) + 59,000 (invoice with the tick off); the
    // rejected invoice and the allocation are out. Opening 10,000, paid 1,00,000.
    expect(rows.SoundCo).toMatchObject({ billed: 295000, paid: 100000, due: 205000 });
    // A purchase order not yet invoiced on a running job is owed; the one on a
    // job that has not started is not.
    expect(rows.LightCo).toMatchObject({ billed: 118000, paid: 0, due: 118000 });
    expect(res.rows.map((r) => r.name)).toEqual(['SoundCo', 'LightCo']);
    for (const c of clients.slice(0, 2)) {
      const acc = vendorAccount({ vendorId: c.id, projects: ctx.projects, purchaseInvoices: ctx.purchaseInvoices, paid: c.id === V ? 100000 : 0, opening: c.id === V ? 10000 : 0 });
      expect(rows[c.name].due).toBe(acc.balance);
    }
    expect(res.subtitle).toContain('3,23,000');
  });

  it('lists only vendors we still owe', () => {
    const res = executeAssistantIntent({ intent: 'finance.payables', entities: {}, issues: [] }, { ...ctx, vendorPayments: [{ vendor_id: V, amount: 305000 }] });
    expect(res.rows.map((r) => r.name)).toEqual(['LightCo']);
  });
});
