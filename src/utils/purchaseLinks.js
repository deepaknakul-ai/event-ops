/**
 * Vendor (purchase) invoices linked to a purchase order.
 *
 * A link holds the order's own id; older links hold `${projectId}::${po_no}`.
 * "Active" is the same rule the books use (src/utils/accounting.js): an invoice
 * counts unless it is Rejected, Cancelled, Voided or still a Draft.
 */
export const isActivePurchaseInvoice = (status) => {
  const v = String(status || '').toLowerCase();
  return v !== 'rejected' && v !== 'cancelled' && v !== 'voided' && v !== 'void' && v !== 'draft';
};

export const linkedInvoicesForPO = (po, projectId, purchaseInvoices) => {
  if (!po) return [];
  const composite = `${projectId || ''}::${po.po_no}`;
  return (purchaseInvoices || []).filter((pi) => pi
    && isActivePurchaseInvoice(pi.status)
    && ((po.id && pi.linked_po_id === po.id) || pi.linked_po_id === composite));
};

/**
 * Why a purchase order may not be cancelled, or '' when it may.
 *
 * A recorded vendor invoice stays in the books whatever happens to its order, so
 * cancelling the order underneath it would leave the vendor's balance on the
 * Clients and Outsourcing pages (which skip cancelled orders) short of the books.
 */
export const poCancelBlocker = (po, projectId, purchaseInvoices) => {
  const linked = linkedInvoicesForPO(po, projectId, purchaseInvoices);
  if (!linked.length) return '';
  const names = linked.map((pi) => pi.pi_no || pi.invoice_ref || pi.id).join(', ');
  const one = linked.length === 1;
  return `${po.po_no || 'This PO'} has ${one ? 'a vendor invoice' : 'vendor invoices'} recorded against it (${names}). `
    + `Reject or delete ${one ? 'that invoice' : 'those invoices'} on the Purchases page first, then cancel the PO.`;
};
