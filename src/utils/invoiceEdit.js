// Editing an issued tax invoice (Tax Invoices page).
//
// The money on an issued invoice stays as issued: client, bill-to company,
// projects, amount and GST have gone to the customer and into GSTR-1, and the
// database rules refuse a changed GST amount. The edit form used to let the
// projects and the reimbursable box change while keeping the old amount (an
// added project was then billed at zero), and it wrote status 'Active' on
// every save, which brought a cancelled invoice back to life.
//
// So an edit changes only the details around the money. To change the money:
// cancel the invoice and issue a new one.
import { isActiveTaxInvoice } from './helpers.js';

/** Fields an edit may write. Everything else on the invoice is left alone. */
export const AFTER_ISSUE_FIELDS = [
  'due_date', 'remarks', 'sale_mode',
  'po_number', 'po_date', 'transport_name', 'vehicle_number', 'delivery_date', 'delivery_location',
];

/** The edit form for a stored invoice. */
export const formFromInvoice = (inv, today) => ({
  client_id: inv.client_id || '',
  project_ids: inv.project_ids || [],
  invoice_no: inv.invoice_no || '',
  invoice_date: inv.invoice_date || today,
  due_date: inv.due_date || '',
  remarks: inv.remarks || '',
  final_amount: inv.final_amount != null ? String(inv.final_amount) : '',
  include_reimbursables: !!inv.reimbursables_included,
  sale_mode: inv.sale_mode || 'Credit',
  sale_company_id: inv.sale_company_id || 'primary',
  sale_company_name: inv.sale_company_name || '',
  sale_company_gstin: inv.sale_company_gstin || '',
  sale_company_address: inv.sale_company_address || '',
  po_number: inv.po_number || '', po_date: inv.po_date || '',
  transport_name: inv.transport_name || '', vehicle_number: inv.vehicle_number || '',
  delivery_date: inv.delivery_date || '', delivery_location: inv.delivery_location || '',
});

/** Why this invoice cannot be edited at all, or '' when it can. */
export const invoiceEditBlocker = (stored) => {
  if (!stored) return 'This invoice no longer exists.';
  if (!isActiveTaxInvoice(stored.status)) {
    return `Invoice ${stored.invoice_no || ''} is ${String(stored.status).toLowerCase()} and cannot be edited. Issue a new invoice instead.`;
  }
  return '';
};

const sameSet = (a, b) => {
  const x = [...new Set(a || [])].sort(); const y = [...new Set(b || [])].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** The parts of the form that differ from the issued invoice but may not. */
export const lockedChanges = (form, stored, { isAdmin = false } = {}) => {
  const out = [];
  if ((form.client_id || '') !== (stored.client_id || '')) out.push('the client');
  if ((form.sale_company_id || 'primary') !== (stored.sale_company_id || 'primary')) out.push('the bill-to company');
  if (!sameSet(form.project_ids, stored.project_ids)) out.push('the projects');
  const storedAmount = stored.final_amount != null ? Number(stored.final_amount) : null;
  const formAmount = form.final_amount === '' || form.final_amount == null ? null : Number(form.final_amount);
  if (formAmount === null ? storedAmount !== null : (storedAmount === null || Math.abs(formAmount - storedAmount) >= 0.005)) out.push('the final amount');
  if (!!form.include_reimbursables !== !!stored.reimbursables_included) out.push('the reimbursable expenses');
  if (String(form.invoice_no || '').trim() !== String(stored.invoice_no || '').trim()) out.push('the invoice number');
  if (!isAdmin && (form.invoice_date || '') !== (stored.invoice_date || '')) out.push('the invoice date');
  return out;
};

/**
 * What an edit writes:
 *   data          the invoice fields to update (details only)
 *   projectStamp  the copy of date / due date / remarks kept on each project
 *   projectIds    the invoice's projects that still point at this invoice
 */
export const buildInvoiceEditPayload = ({ form, stored, isAdmin = false, now, projects = [] }) => {
  const data = {};
  AFTER_ISSUE_FIELDS.forEach((k) => { data[k] = form[k] != null ? form[k] : ''; });
  data.sale_mode = form.sale_mode || 'Credit';
  if (isAdmin && form.invoice_date && form.invoice_date !== stored.invoice_date) data.invoice_date = form.invoice_date;
  data.updated_at = now;
  const onInvoice = new Set((projects || []).filter((p) => p && p.tax_invoice_id === stored.id).map((p) => p.id));
  return {
    data,
    projectStamp: { invoice_date: data.invoice_date || stored.invoice_date || '', invoice_due_date: data.due_date, invoice_remarks: data.remarks },
    projectIds: (stored.project_ids || []).filter((id) => onInvoice.has(id)),
  };
};
