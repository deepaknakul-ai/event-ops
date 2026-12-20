/**
 * The vendor side of the self-service portal (getPortalData in index.js).
 *
 * A vendor's purchase orders are embedded in OTHER parties' projects, and since
 * the field-split they sit in the gated project_financials sibling. The portal
 * used to look only at projects where the party was the CLIENT, so a vendor saw
 * "Job Value 0" and a negative balance. Pure functions, no Firestore.
 */
const { vendorAccount } = require('./vendor-account.cjs');

const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;

/**
 * Every project reduced to what a vendor's account is worked out from: its id
 * and status (an order counts as owed only once the job is running or finished)
 * and the two lists the vendor's jobs come from. Money is read from the sibling
 * when it has it, else from the (not yet scrubbed) base doc. NOTHING else from
 * the owning client's project is carried through, and none of this leaves the
 * server: only buildVendorPortal's result does.
 * @param {Array<{id:string, data:object}>} projectDocs
 * @param {Array<{id:string, data:object}>} finDocs  project_financials siblings
 */
function vendorProjectsFrom(projectDocs, finDocs) {
  const finById = new Map((finDocs || []).map((d) => [d.id, d.data || {}]));
  return (projectDocs || []).map((d) => {
    const base = d.data || {};
    const sib = finById.get(d.id) || {};
    return {
      id: d.id,
      project_name: base.project_name || '',
      status: base.status || '',
      purchase_orders: sib.purchase_orders || base.purchase_orders || [],
      vendor_allocations: sib.vendor_allocations || base.vendor_allocations || [],
    };
  });
}

/** How one line of the vendor's account reads to the vendor. */
function jobFromLine(l) {
  const po = l.poNo ? `PO ${l.poNo}` : 'Purchase order';
  let item;
  let state;
  if (l.kind === 'invoice') {
    item = `Invoice ${l.invoiceRef || l.invoiceNo}${l.poNo ? ` (PO ${l.poNo})` : ''}`.replace('  ', ' ').trim();
    state = 'invoiced';
  } else if (l.kind === 'po') {
    item = `${po} (not yet invoiced)`;
    state = 'not_invoiced';
  } else if (l.origin === 'allocation') {
    item = `${l.about} (planned, no purchase order yet)`;
    state = 'planned';
  } else {
    item = `${po} (job not started, not payable yet)`;
    state = 'planned';
  }
  return { project: l.projectName || '', item, amount: l.total, state };
}

/**
 * The vendor block of the portal: jobs, what is owed, paid and the balance.
 *
 * What is owed follows the books' rule (functions/vendor-account.cjs, the port
 * of src/utils/vendorAccount.js), the same one the Clients, Outsourcing and
 * Finance screens and the public ledger link use:
 *   - every vendor invoice in force, linked to a purchase order or not;
 *   - a purchase order with no vendor invoice, once its job is running or done;
 *   - an order for a job not started, and an allocation with no order, are
 *     listed as planned and are NOT in `billed` or `balance`.
 *
 * `foldLedger` adds the party's opening balance and journal entries (a credit
 * means we owe the vendor more, a debit less). Pass it for a party that is ONLY
 * a vendor. A party that is both client and vendor has ONE account, and the
 * portal already nets those entries on the client side; folding them here too
 * would count them twice.
 *
 * @param {{projects:Array, purchaseInvoices?:Array, vendorId:string, paid?:number, journalRows?:Array, openingBalance?:object|null, foldLedger?:boolean}} input
 */
function buildVendorPortal({ projects = [], purchaseInvoices = [], vendorId, paid = 0, journalRows = [], openingBalance = null, foldLedger = false } = {}) {
  const acc = vendorAccount({ vendorId, projects: projects || [], purchaseInvoices: purchaseInvoices || [], paid });

  let credit = 0;
  let debit = 0;
  if (foldLedger) {
    if (openingBalance) { credit += Number(openingBalance.credit) || 0; debit += Number(openingBalance.debit) || 0; }
    (journalRows || []).forEach((j) => { credit += Number(j && j.credit) || 0; debit += Number(j && j.debit) || 0; });
  }
  return {
    jobs: acc.lines.map(jobFromLine),
    billed: acc.owed,
    invoiced: acc.invoiced,
    notInvoiced: acc.notInvoiced,
    planned: acc.planned,
    paid: acc.paid,
    balance: round2(acc.owed - acc.paid + credit - debit),
    adjustments: { credit: round2(credit), debit: round2(debit) },
  };
}

module.exports = { vendorProjectsFrom, buildVendorPortal };
