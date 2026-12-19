/**
 * The vendor side of the self-service portal (getPortalData in index.js).
 *
 * A vendor's purchase orders are embedded in OTHER parties' projects, and since
 * the field-split they sit in the gated project_financials sibling. The portal
 * used to look only at projects where the party was the CLIENT, so a vendor saw
 * "Job Value 0" and a negative balance. Pure functions, no Firestore.
 */
const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;

/**
 * Every project reduced to the two lists a vendor's jobs come from. Money is
 * read from the sibling when it has it, else from the (not yet scrubbed) base
 * doc. NOTHING else from the owning client's project is carried through.
 * @param {Array<{id:string, data:object}>} projectDocs
 * @param {Array<{id:string, data:object}>} finDocs  project_financials siblings
 */
function vendorProjectsFrom(projectDocs, finDocs) {
  const finById = new Map((finDocs || []).map((d) => [d.id, d.data || {}]));
  return (projectDocs || []).map((d) => {
    const base = d.data || {};
    const sib = finById.get(d.id) || {};
    return {
      project_name: base.project_name || '',
      purchase_orders: sib.purchase_orders || base.purchase_orders || [],
      vendor_allocations: sib.vendor_allocations || base.vendor_allocations || [],
    };
  });
}

/** What one purchase order comes to. Mirrors helpers.getEffectivePOCost: an
 *  Accepted/Verified vendor invoice wins over the committed PO price. */
function poAmount(po) {
  const pis = po.purchase_invoice_summary;
  if (pis && (pis.status === 'Verified' || pis.status === 'Accepted') && Number(pis.total || 0) > 0) return Number(pis.total);
  const inv = po.vendor_invoice;
  if (inv && (inv.status === 'Accepted' || inv.status === 'Verified') && Number(inv.total_amount || 0) > 0) return Number(inv.total_amount);
  if (Number(po.package_cost || 0) > 0) {
    const base = Number(po.package_cost);
    const gst = po.gst_amount != null ? Number(po.gst_amount) : base * (Number(po.package_cost_gst != null ? po.package_cost_gst : 0) / 100);
    return base + gst;
  }
  return Number(po.amount || 0);
}

/**
 * The vendor block of the portal: jobs, job value, paid and what is still owed.
 *
 * `foldLedger` adds the party's opening balance and journal entries (a credit
 * means we owe the vendor more, a debit less). Pass it for a party that is ONLY
 * a vendor. A party that is both client and vendor has ONE account, and the
 * portal already nets those entries on the client side; folding them here too
 * would count them twice.
 *
 * @param {{projects:Array, vendorId:string, paid?:number, journalRows?:Array, openingBalance?:object|null, foldLedger?:boolean}} input
 */
function buildVendorPortal({ projects = [], vendorId, paid = 0, journalRows = [], openingBalance = null, foldLedger = false } = {}) {
  const jobs = [];
  let billed = 0;
  (projects || []).forEach((p) => {
    if (!p) return;
    (p.purchase_orders || []).forEach((po) => {
      if (!po || po.vendor_id !== vendorId || po.status === 'Cancelled') return;
      const amount = round2(poAmount(po));
      jobs.push({ project: p.project_name || '', item: po.po_no ? `PO ${po.po_no}` : 'Purchase Order', amount });
      billed += amount;
    });
    (p.vendor_allocations || []).forEach((a) => {
      if (!a || a.vendor_id !== vendorId || a.po_id) return; // PO-linked: counted above
      const amount = round2(a.tax_amount != null ? a.tax_amount : (a.amount || 0));
      jobs.push({ project: p.project_name || '', item: a.item_name || '', amount });
      billed += amount;
    });
  });

  let credit = 0;
  let debit = 0;
  if (foldLedger) {
    if (openingBalance) { credit += Number(openingBalance.credit) || 0; debit += Number(openingBalance.debit) || 0; }
    (journalRows || []).forEach((j) => { credit += Number(j && j.credit) || 0; debit += Number(j && j.debit) || 0; });
  }
  billed = round2(billed);
  return {
    jobs,
    billed,
    paid: round2(paid),
    balance: round2(billed - Number(paid || 0) + credit - debit),
    adjustments: { credit: round2(credit), debit: round2(debit) },
  };
}

module.exports = { vendorProjectsFrom, buildVendorPortal, poAmount };
