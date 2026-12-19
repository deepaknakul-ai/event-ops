// A project and the tax invoice that lists it.
//
// The books and GSTR-1 are built from the tax invoice. Moving an invoiced
// project back to Ongoing (or cancelling it) used to clear the invoice number
// off the PROJECT and leave the invoice active: the project then appeared under
// "pending invoices" and was invoiced a second time, both invoices counting.
import { isActiveTaxInvoice } from './helpers.js';

const DELIVERED = ['Completed', 'Closed'];

/** Active tax invoices that list this project. */
export const activeInvoicesForProject = (projectId, taxInvoices) => (taxInvoices || []).filter((inv) => {
  if (!inv || !isActiveTaxInvoice(inv.status)) return false;
  const ids = Array.isArray(inv.project_ids) && inv.project_ids.length ? inv.project_ids : (inv.project_id ? [inv.project_id] : []);
  return ids.includes(projectId);
});

/**
 * Why this project's status may not change, or '' when it may.
 * A move that un-delivers or cancels the project is stopped while an active tax
 * invoice lists it: the invoice has to be cancelled first. A project that was
 * only marked invoiced by hand has no invoice document and is not stopped.
 */
export const statusChangeBlocker = (project, newStatus, taxInvoices) => {
  if (!project || DELIVERED.includes(newStatus)) return '';
  const active = activeInvoicesForProject(project.id, taxInvoices);
  const linkedId = project.tax_invoice_id || '';
  const linkedKnown = linkedId ? (taxInvoices || []).some((inv) => inv && inv.id === linkedId) : false;
  // Linked to an invoice this user's list does not hold (e.g. another manager's
  // client): treat the link on the project as live.
  const linkedUnseen = !!linkedId && !linkedKnown;
  if (active.length === 0 && !linkedUnseen) return '';
  const numbers = active.length ? active.map((inv) => inv.invoice_no || inv.id).join(', ') : (project.invoice_no || 'its tax invoice');
  return `${project.project_name || 'This project'} is on tax invoice ${numbers}, which is still active. Cancel that invoice on the Tax Invoices page first, then change the status to ${newStatus}.`;
};

/**
 * Which document the project page's "Tax Invoice PDF" button should print.
 *   { invoice }  the stored tax invoice: print it with the Tax Invoices page's
 *                own generator, so there is ONE document per invoice number.
 *   { blocked }  a tax invoice is linked but cannot be printed from here.
 *   neither      no tax invoice document (marked invoiced by hand): the
 *                project's own print is the only one there is.
 * The project page used to build its own "TAX INVOICE" from the project's live
 * figures, which differed from the stored invoice whenever that had an agreed
 * amount, reimbursables or more than one project.
 */
export const invoiceForProjectPdf = (project, taxInvoices) => {
  const linkedId = (project && project.tax_invoice_id) || '';
  if (!linkedId) return { invoice: null, blocked: '' };
  const invoice = (taxInvoices || []).find((inv) => inv && inv.id === linkedId) || null;
  if (!invoice) return { invoice: null, blocked: 'This project is on a tax invoice you cannot open from here. Print it from the Tax Invoices page.' };
  if (!isActiveTaxInvoice(invoice.status)) return { invoice: null, blocked: `Tax invoice ${invoice.invoice_no || ''} has been cancelled. Issue a new invoice from the Tax Invoices page.` };
  return { invoice, blocked: '' };
};
