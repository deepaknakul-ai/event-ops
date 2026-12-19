import { describe, it, expect } from 'vitest';
import { pickLedgerFields } from '../functions/ledger-project.js';
import { buildClientBillingRows, summariseClientBilling } from '../functions/client-billing.cjs';

// The public ledger link gets tax invoices through a field whitelist. Every field
// the billing rules read must survive it, or the link and the portal disagree.
describe('public ledger link: invoice with reimbursables on it', () => {
  const project = {
    id: 'p1', client_id: 'c1', status: 'Completed', project_name: 'Expo', end_date: '2026-11-01',
    items: [{ amount: 100000, gst_rate: 18, gst_amount: 18000, total: 118000 }],
    reimbursable_expenses: [{ id: 'r1', amount: 8000, description: 'Hotel', date: '2026-11-01' }],
  };
  const invoice = {
    client_id: 'c1', invoice_no: 'GST/001', invoice_date: '2026-11-05', status: 'Active', project_ids: ['p1'],
    taxable: 106779.66, gst_amount: 19220.34, final_amount: 126000,
    reimbursables_included: true, reimbursable_amount: 8000, reimbursable_by_project: { p1: 8000 },
    remarks: 'internal note', created_by: 'u1',
  };
  const billed = (taxInvoices) => summariseClientBilling(buildClientBillingRows({ clientId: 'c1', projects: [project], taxInvoices }), []).billed;

  it('bills the reimbursable once, the same as the portal', () => {
    expect(billed([invoice])).toBe(126000); // portal: raw invoice
    expect(billed([pickLedgerFields(invoice)])).toBe(126000); // ledger link: whitelisted invoice
  });

  it('still drops fields the client should not see', () => {
    const row = pickLedgerFields(invoice);
    expect(row.remarks).toBeUndefined();
    expect(row.created_by).toBeUndefined();
    expect(row.invoice_no).toBe('GST/001');
  });
});
