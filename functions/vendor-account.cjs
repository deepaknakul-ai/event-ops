/**
 * PORT of src/utils/vendorAccount.js. CommonJS so Cloud Functions can require it.
 *
 * WHY A PORT: the vendor portal (getPortalData) is pure backend and cannot import
 * the ESM client module, yet it must answer "what is this vendor owed?" exactly
 * as the Clients, Outsourcing and Finance screens, the public ledger link and the
 * books do:
 *
 *   invoiced     every vendor invoice in force, linked to a purchase order or not;
 *   notInvoiced  a purchase order with no vendor invoice, once its job is
 *                running or finished (owed, but not yet a cost);
 *   planned      a purchase order for a job that has not started, and an
 *                allocation with no purchase order. Shown, but NOT owed.
 *
 * KEEP IN SYNC with src/utils/vendorAccount.js. tests/vendor-account-parity.test.js
 * runs both on one fixture and fails if they drift (same guard as
 * books-digest.cjs and client-billing.cjs).
 */
const { getOutsourcingCost } = require('./books-digest.cjs');

// PORTED from src/utils/purchaseLinks.js
const isActivePurchaseInvoice = (status) => {
  const v = String(status || '').toLowerCase();
  return v !== 'rejected' && v !== 'cancelled' && v !== 'voided' && v !== 'void' && v !== 'draft';
};

const round2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// The books post a purchase order only for a job in one of these states.
const JOB_RUNNING = new Set(['Ongoing', 'Completed', 'Closed']);

/**
 * A vendor's opening balance as one signed number: positive = we owe them.
 * Only for a party that is ONLY a vendor. A party that is client and vendor has
 * one account, and its opening balance already sits on the client side.
 */
const vendorOpening = (party) => {
  if (!party || party.type !== 'Vendor') return 0;
  const ob = party.opening_balance;
  if (!ob || typeof ob !== 'object') return 0;
  const amount = round2(num(ob.amount));
  return String(ob.side || 'Dr').toUpperCase() === 'CR' ? amount : -amount;
};

/**
 * @param {object} input
 * @param {string} input.vendorId
 * @param {boolean} [input.anyVendor]  count every vendor, not one (vendorId is then ignored)
 * @param {object[]} input.projects
 * @param {object[]|null} input.purchaseInvoices  the vendor invoices this role can
 *        read. For an order whose invoice is not in the list (a manager does not
 *        receive the list), the stamp the invoice left on the order is used.
 * @param {number} [input.paid]      total paid to the vendor
 * @param {number} [input.opening]   signed opening balance (see vendorOpening)
 * @param {(row:object, project:object)=>boolean} [input.matches]  extra filter, e.g. one branch
 */
const vendorAccount = ({ vendorId, anyVendor = false, projects = [], purchaseInvoices = null, paid = 0, opening = 0, matches = null } = {}) => {
  // anyVendor: every vendor's lines at once (job profit needs a job's whole vendor cost).
  // With no vendor named nothing matches: an invoice that names no vendor must not
  // be handed to a caller that named none either.
  const isVendor = (id) => anyVendor || (vendorId != null && vendorId !== '' && id === vendorId);
  const allInvoices = Array.isArray(purchaseInvoices) ? purchaseInvoices.filter(Boolean) : [];
  const activeInvoices = allInvoices.filter((x) => isActivePurchaseInvoice(x.status));
  // Invoices we can actually see, in force or not: a seen invoice is the last word
  // on its order (a Rejected one must not be revived from the order's stamp).
  const seenIds = new Set(allInvoices.map((x) => x.id));
  const seenLinks = new Set(allInvoices.filter((x) => x.linked_po_id).map((x) => x.linked_po_id));

  // Which purchase order (and job) a link key points at.
  const byLinkKey = {};
  const projectById = {};
  (projects || []).forEach((p) => {
    if (!p) return;
    projectById[p.id] = p;
    (p.purchase_orders || []).forEach((po) => {
      if (!po) return;
      const hit = { po, project: p };
      if (po.po_no) byLinkKey[`${p.id}::${po.po_no}`] = hit;
      if (po.id) byLinkKey[po.id] = hit;
    });
  });
  const invoicedKeys = new Set(activeInvoices.filter((x) => x.linked_po_id).map((x) => x.linked_po_id));

  const lines = [];
  // `ref` says where the line came from and how a ledger should name it:
  // origin 'invoice' (a vendor invoice record), 'stamp' (the mark an invoice left
  // on its order), 'embedded' (an invoice kept on the order the old way), 'po' or
  // 'allocation'.
  const add = (kind, project, label, total, base, row, date, ref = {}) => {
    lines.push({
      kind, label, total: round2(total), base: round2(base), date: date || '',
      projectId: project ? project.id : '', projectName: project ? (project.project_name || '') : '',
      projectStatus: project ? (project.status || '') : '', projectStart: project ? (project.start_date || '') : '',
      origin: ref.origin || '', poNo: ref.poNo || '', invoiceNo: ref.invoiceNo || '', invoiceRef: ref.invoiceRef || '',
      invoiceStatus: ref.invoiceStatus || '', companyId: ref.companyId || '', about: ref.about || '',
      row,
    });
  };

  // 1. Vendor invoices in force.
  activeInvoices.forEach((inv) => {
    const link = (inv.linked_po_id && byLinkKey[inv.linked_po_id]) || null;
    const invVendor = inv.vendor_id || (link ? link.po.vendor_id : undefined);
    if (!isVendor(invVendor)) return;
    const project = link ? link.project : (projectById[inv.project_id] || null);
    if (matches && !matches(inv, project || {})) return;
    const base = round2(num(inv.amount));
    const total = round2(base + num(inv.gst_amount));
    add('invoice', project, `Vendor invoice ${inv.pi_no || inv.invoice_ref || ''}${link && link.po.po_no ? ` (PO ${link.po.po_no})` : ''}`.trim(), total, base, inv, inv.invoice_date, {
      origin: 'invoice', poNo: link ? link.po.po_no : '', invoiceNo: inv.pi_no || inv.invoice_ref, invoiceRef: inv.invoice_ref,
      invoiceStatus: inv.status, companyId: inv.party_company_id, about: inv.description,
    });
  });

  // 2. Purchase orders, and 3. allocations with no purchase order.
  (projects || []).forEach((p) => {
    if (!p) return;
    const running = JOB_RUNNING.has(p.status);
    (p.purchase_orders || []).forEach((po) => {
      if (!po || !isVendor(po.vendor_id) || po.status === 'Cancelled') return;
      if (matches && !matches(po, p)) return;
      const name = po.po_no ? `PO ${po.po_no}` : 'Purchase order';
      const ref = { poNo: po.po_no, companyId: po.party_company_id || p.party_company_id };
      // A vendor invoice linked to this order is already counted above.
      if ((po.id && invoicedKeys.has(po.id)) || invoicedKeys.has(`${p.id}::${po.po_no}`)) return;
      // The order's invoice is not in the list we were given: use the stamp the
      // invoice left on the order.
      const stamp = po.purchase_invoice_summary;
      const seen = (po.purchase_invoice_id && seenIds.has(po.purchase_invoice_id)) || (po.id && seenLinks.has(po.id)) || seenLinks.has(`${p.id}::${po.po_no}`);
      if (!seen && (po.purchase_invoice_id || po.purchase_invoice_no) && stamp && isActivePurchaseInvoice(stamp.status) && num(stamp.total) > 0) {
        const total = round2(num(stamp.total));
        const base = stamp.amount != null ? round2(num(stamp.amount)) : round2(total - num(stamp.gst_amount));
        add('invoice', p, `Vendor invoice ${po.purchase_invoice_no || ''} (${name})`.replace('  ', ' '), total, base, po, po.date, { ...ref, origin: 'stamp', invoiceNo: po.purchase_invoice_no, invoiceStatus: stamp.status });
        return;
      }
      const cost = getOutsourcingCost(po, null);
      if (!(cost.total > 0)) return;
      if (!running) return add('planned', p, `${name} (job not started)`, cost.total, cost.taxable, po, po.date, { ...ref, origin: 'po' });
      if (cost.source === 'vendor_invoice') {
        return add('invoice', p, `Vendor invoice ${po.vendor_invoice.invoice_no} (${name})`, cost.total, cost.taxable, po, po.vendor_invoice.invoice_date || po.date, {
          ...ref, origin: 'embedded', invoiceNo: po.vendor_invoice.invoice_no, invoiceRef: po.vendor_invoice.invoice_no, invoiceStatus: po.vendor_invoice.status,
        });
      }
      return add('po', p, `${name} (not yet invoiced)`, cost.total, cost.taxable, po, po.date, { ...ref, origin: 'po' });
    });
    (p.vendor_allocations || []).forEach((a) => {
      if (!a || !isVendor(a.vendor_id) || a.po_id) return; // covered by its purchase order
      if (matches && !matches(a, p)) return;
      const base = num(a.amount);
      const total = a.tax_amount != null ? num(a.tax_amount) : base;
      if (!(total > 0)) return;
      add('planned', p, `${a.description || a.item_name || 'Service'} (no purchase order yet)`, total, base, a, '', { origin: 'allocation', about: a.description || a.item_name || 'Service', companyId: p.party_company_id });
    });
  });

  const sum = (kind, key) => round2(lines.filter((l) => l.kind === kind).reduce((s, l) => s + l[key], 0));
  const invoiced = sum('invoice', 'total');
  const notInvoiced = sum('po', 'total');
  const owed = round2(invoiced + notInvoiced);
  const owedBase = round2(sum('invoice', 'base') + sum('po', 'base'));
  const openingAmount = round2(num(opening));
  const paidAmount = round2(num(paid));
  return {
    invoiced,
    notInvoiced,
    planned: sum('planned', 'total'),
    owed,
    owedBase,
    opening: openingAmount,
    paid: paidAmount,
    balance: round2(owed + openingAmount - paidAmount),
    lines,
  };
};

/** The lines grouped by job, newest job first; lines with no job come last. */
const vendorLinesByJob = (lines = []) => {
  const groups = {};
  lines.forEach((l) => {
    const key = l.projectId || '';
    if (!groups[key]) groups[key] = { projectId: key, project_name: l.projectName || 'Not linked to a job', project_status: l.projectStatus, project_start: l.projectStart, owed: 0, planned: 0, items: [] };
    if (l.kind === 'planned') groups[key].planned = round2(groups[key].planned + l.total);
    else groups[key].owed = round2(groups[key].owed + l.total);
    groups[key].items.push(l);
  });
  return Object.values(groups).sort((a, b) => {
    if (!a.projectId !== !b.projectId) return a.projectId ? -1 : 1;
    return new Date(b.project_start || 0) - new Date(a.project_start || 0);
  });
};

/**
 * The same lines as dated ledger rows, for a statement of the vendor's account
 * (public ledger link, Reports ledgers). `rows` are owed and go in the balance;
 * `planned` are shown apart and are not owed.
 */
const vendorLedgerRows = (lines = []) => {
  const rows = [];
  const planned = [];
  const join = (head, tail) => (tail ? `${head} — ${tail}` : head);
  lines.forEach((l) => {
    if (l.kind === 'planned') {
      const head = l.origin === 'allocation' ? l.about : `PO: ${l.poNo || ''}`.trim();
      planned.push({ origin: l.origin, date: l.date, desc: join(head, l.projectName), amount: l.total, party_company_id: l.companyId });
      return;
    }
    if (l.kind === 'invoice') {
      const head = `PI: ${l.invoiceNo}${l.poNo ? ` (PO ${l.poNo})` : ''}`;
      rows.push({
        kind: 'invoice', tag: 'PI', date: l.date, desc: join(head, l.about || l.projectName), amount: l.total,
        invoice_status: l.invoiceStatus || null, invoice_no: l.invoiceRef || l.invoiceNo || null, invoice_date: l.date || null,
        party_company_id: l.companyId,
      });
      return;
    }
    rows.push({
      kind: 'po', tag: 'PO', date: l.date, desc: `${join(`PO: ${l.poNo || ''}`.trim(), l.projectName)} (not yet invoiced)`, amount: l.total,
      invoice_status: null, invoice_no: null, invoice_date: null, party_company_id: l.companyId,
    });
  });
  return { rows, planned };
};

module.exports = { vendorAccount, vendorOpening, vendorLinesByJob, vendorLedgerRows, isActivePurchaseInvoice };
