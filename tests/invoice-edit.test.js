import { describe, it, expect } from 'vitest';
import { invoiceEditBlocker, lockedChanges, buildInvoiceEditPayload, formFromInvoice } from '../src/utils/invoiceEdit.js';

// An issued tax invoice keeps its money as issued: client, projects, amount and
// GST have gone to the customer and into GSTR-1 (the database rules already
// refuse a changed GST amount). Editing may only change the details around it.
// To change the money: cancel the invoice and issue a new one.
const stored = {
  id: 'inv1', invoice_no: 'GST/001', invoice_date: '2026-11-10', due_date: '2026-12-10', status: 'Active',
  client_id: 'A', sale_company_id: 'primary', project_ids: ['p1'], final_amount: 118000, taxable: 100000, gst_amount: 18000,
  cgst_amount: 9000, sgst_amount: 9000, igst_amount: 0, reimbursables_included: false, remarks: 'Thanks', sale_mode: 'Credit',
  po_number: '', po_date: '', transport_name: '', vehicle_number: '', delivery_date: '', delivery_location: '',
};
const form = (over = {}) => ({ ...formFromInvoice(stored, '2026-12-19'), ...over });

describe('formFromInvoice', () => {
  it('fills the form from the stored invoice', () => {
    expect(form()).toMatchObject({ client_id: 'A', project_ids: ['p1'], invoice_no: 'GST/001', invoice_date: '2026-11-10', final_amount: '118000', include_reimbursables: false, sale_company_id: 'primary' });
  });
});

describe('invoiceEditBlocker', () => {
  it('lets an active invoice be edited', () => {
    expect(invoiceEditBlocker(stored)).toBe('');
    expect(invoiceEditBlocker({ ...stored, status: undefined })).toBe(''); // old invoices have no status
  });

  it.each(['Cancelled', 'cancelled', 'Voided', 'Rejected'])('refuses a %s invoice', (status) => {
    expect(invoiceEditBlocker({ ...stored, status })).toMatch(/cannot be edited/i);
  });

  it('refuses an invoice that is gone', () => {
    expect(invoiceEditBlocker(null)).toMatch(/no longer exists/i);
  });
});

describe('lockedChanges', () => {
  it('finds nothing when only the details changed', () => {
    expect(lockedChanges(form({ remarks: 'New note', due_date: '2026-12-31', po_number: 'PO-9' }), stored, { isAdmin: false })).toEqual([]);
  });

  it('names an added or removed project', () => {
    expect(lockedChanges(form({ project_ids: ['p1', 'p2'] }), stored, {})).toEqual(['the projects']);
    expect(lockedChanges(form({ project_ids: [] }), stored, {})).toEqual(['the projects']);
  });

  it('names a changed amount, but not the same amount typed differently', () => {
    expect(lockedChanges(form({ final_amount: '120000' }), stored, {})).toEqual(['the final amount']);
    expect(lockedChanges(form({ final_amount: '' }), stored, {})).toEqual(['the final amount']);
    expect(lockedChanges(form({ final_amount: '118000.00' }), stored, {})).toEqual([]);
  });

  it('names the reimbursable box, the client, the bill-to company and the number', () => {
    expect(lockedChanges(form({ include_reimbursables: true }), stored, {})).toEqual(['the reimbursable expenses']);
    expect(lockedChanges(form({ client_id: 'B' }), stored, {})).toEqual(['the client']);
    expect(lockedChanges(form({ sale_company_id: 'branch2' }), stored, {})).toEqual(['the bill-to company']);
    expect(lockedChanges(form({ invoice_no: 'GST/002' }), stored, {})).toEqual(['the invoice number']);
  });

  it('lets only an admin change the invoice date', () => {
    expect(lockedChanges(form({ invoice_date: '2026-11-12' }), stored, { isAdmin: false })).toEqual(['the invoice date']);
    expect(lockedChanges(form({ invoice_date: '2026-11-12' }), stored, { isAdmin: true })).toEqual([]);
  });
});

describe('buildInvoiceEditPayload', () => {
  const now = '2026-12-19T10:00:00.000Z';

  it('writes only the details, never money, projects, client or status', () => {
    const { data } = buildInvoiceEditPayload({ form: form({ remarks: 'New note', due_date: '2026-12-31', po_number: 'PO-9', sale_mode: 'Cash' }), stored, isAdmin: false, now });
    expect(data).toEqual({
      due_date: '2026-12-31', remarks: 'New note', sale_mode: 'Cash', po_number: 'PO-9', po_date: '',
      transport_name: '', vehicle_number: '', delivery_date: '', delivery_location: '', updated_at: now,
    });
    for (const k of ['status', 'final_amount', 'taxable', 'gst_amount', 'cgst_amount', 'project_ids', 'client_id', 'invoice_no', 'org_snapshot', 'reimbursables_included']) expect(data).not.toHaveProperty(k);
  });

  it('includes a new date only for an admin', () => {
    expect(buildInvoiceEditPayload({ form: form({ invoice_date: '2026-11-12' }), stored, isAdmin: true, now }).data.invoice_date).toBe('2026-11-12');
    expect(buildInvoiceEditPayload({ form: form({ invoice_date: '2026-11-12' }), stored, isAdmin: false, now }).data).not.toHaveProperty('invoice_date');
    expect(buildInvoiceEditPayload({ form: form(), stored, isAdmin: true, now }).data).not.toHaveProperty('invoice_date');
  });

  it('keeps the dates and remarks on the invoice\'s projects in step', () => {
    const projects = [{ id: 'p1', tax_invoice_id: 'inv1' }, { id: 'p2', tax_invoice_id: 'other' }];
    const out = buildInvoiceEditPayload({ form: form({ remarks: 'New note', due_date: '2026-12-31' }), stored: { ...stored, project_ids: ['p1', 'p2', 'gone'] }, isAdmin: false, now, projects });
    expect(out.projectStamp).toEqual({ invoice_date: '2026-11-10', invoice_due_date: '2026-12-31', invoice_remarks: 'New note' });
    expect(out.projectIds).toEqual(['p1']); // p2 has moved to another invoice; 'gone' no longer exists
  });
});
