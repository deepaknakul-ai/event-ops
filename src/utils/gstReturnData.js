/**
 * The GST figures that get filed: GSTR-1 (sales), GSTR-2 (purchases), the
 * GSTR-3B summary, credit and debit notes, and the HSN summary. Pure and testable.
 *
 * ONE place works these out. The GST tab in Accounting and every GST view on the
 * Reports page read from here, so they cannot disagree (audit findings 16, 30).
 *
 * The rule:
 *   - output GST comes from tax invoices raised (less credit notes);
 *   - input GST comes from vendor invoices entered (less debit notes) — the same
 *     invoices the books post (isActivePurchaseInvoice);
 *   - a purchase order the vendor has not invoiced gives no input credit, and
 *     delivered work not yet invoiced gives no output GST.
 *
 * `inPeriod(dateStr)` says whether a date belongs to the period asked for. A
 * record with no date belongs to no period.
 */
import { getProjectGSTBreakdown, isActiveTaxInvoice } from './helpers';
import { resolvePurchaseGst, resolvePurchaseSupplyType } from './gstSupply';
import { isActivePurchaseInvoice } from './purchaseLinks';

const round2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;

/**
 * Vendor invoices kept on a purchase order the old way (po.vendor_invoice,
 * Accepted or Verified) that were never entered as a purchase invoice. The books
 * count them, the return does not, so the screens name them for the user to
 * convert on the Outsourcing page.
 */
const findPoInvoicesNotInReturn = ({ projects, purchaseInvoices, inPeriod }) => {
  const linked = new Set();
  purchaseInvoices.forEach((pi) => { if (pi && pi.linked_po_id && isActivePurchaseInvoice(pi.status)) linked.add(pi.linked_po_id); });
  const out = [];
  projects.forEach((project) => {
    (project.purchase_orders || []).forEach((po) => {
      if (!po || po.status === 'Cancelled') return;
      const inv = po.vendor_invoice;
      if (!inv || !inv.invoice_no || (inv.status !== 'Accepted' && inv.status !== 'Verified')) return;
      if ((po.id && linked.has(po.id)) || linked.has(`${project.id}::${po.po_no}`)) return;
      const date = inv.invoice_date || inv.received_date || po.date || '';
      if (!inPeriod(date)) return;
      const gst = round2(inv.gst_amount);
      const taxable = round2(inv.base_amount);
      if (!(taxable + gst > 0)) return;
      out.push({ poNo: po.po_no || '', invoiceNo: inv.invoice_no, date, vendorName: po.vendor_name || '', projectName: project.project_name || '', taxable, gst });
    });
  });
  return out.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
};

export const buildGstReturnData = ({
  taxInvoices = [],
  purchaseInvoices = [],
  projects = [],
  clients = [],
  manualJournalEntries = [],
  orgGstin = '',
  inPeriod: inPeriodRaw,
}) => {
  const inPeriod = (dateStr) => !!dateStr && (inPeriodRaw ? !!inPeriodRaw(dateStr) : true);
  const clientById = {};
  (clients || []).forEach((c) => { if (c) clientById[c.id] = c; });

  // ── GSTR-1: Outward supplies (sales) ──
  const gstr1 = [];
  // From tax invoices ONLY (authoritative). Cancelled excluded; supply-type + the
  // CGST/SGST/IGST split are read from the STORED invoice — we do NOT re-derive
  // place-of-supply from live GSTINs (that flipped a B2C CGST+SGST supply to IGST).
  // No project-derived rows: a tax invoice already covers its project(s), so
  // re-adding "Project Invoice" rows double-counted output tax (~2x).
  taxInvoices
    .filter((inv) => isActiveTaxInvoice(inv.status) && inPeriod(inv.invoice_date))
    .forEach((inv) => {
      const client = clientById[inv.client_id];
      const isIGST = (inv.supply_type || '') === 'IGST';
      const taxable = parseFloat(inv.taxable || 0);
      const gstAmt = parseFloat(inv.gst_amount || 0);
      const cgst = isIGST ? 0 : (inv.cgst_amount != null ? parseFloat(inv.cgst_amount) : gstAmt / 2);
      const sgst = isIGST ? 0 : (inv.sgst_amount != null ? parseFloat(inv.sgst_amount) : gstAmt / 2);
      const igst = isIGST ? (inv.igst_amount != null ? parseFloat(inv.igst_amount) : gstAmt) : 0;
      const posCode = ((inv.place_of_supply || '').toString().substring(0, 2))
        || ((inv.bill_to_gstin_at_issue || inv.sale_company_gstin || client?.gstin || '').substring(0, 2))
        || (orgGstin || '').substring(0, 2);
      gstr1.push({
        date: inv.invoice_date,
        invoiceNo: inv.invoice_no,
        clientName: inv.sale_company_name || inv.client_name || client?.name || '',
        clientGstin: inv.bill_to_gstin_at_issue || inv.sale_company_gstin || client?.gstin || '',
        placeOfSupply: posCode,
        supplyType: isIGST ? 'Inter-State' : 'Intra-State',
        taxable,
        cgst, sgst, igst,
        total: parseFloat(inv.final_amount || inv.computed_total || (taxable + gstAmt)),
        gst_breakup: Array.isArray(inv.gst_breakup) && inv.gst_breakup.length ? inv.gst_breakup : null,
        source: 'Tax Invoice',
      });
    });
  gstr1.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  // ── GSTR-2: Inward supplies (purchases) ──
  // The same vendor invoices the books post: not Rejected, Cancelled, Voided or Draft.
  const gstr2 = purchaseInvoices
    .filter((pi) => pi && isActivePurchaseInvoice(pi.status) && inPeriod(pi.invoice_date))
    .map((pi) => {
      const vendor = clientById[pi.vendor_id];
      const vendorGstin = pi.vendor_company_gstin || vendor?.gstin || '';
      // Purchases use their OWN supply-type vocabulary ('intra'/'inter'/'unknown'
      // with the split under gst_cgst/gst_sgst/gst_igst) — NOT the sales one
      // ('IGST'/'CGST_SGST' with cgst_amount/...). Resolved centrally in
      // src/utils/gstSupply.js so the two can never be crossed again.
      const { isIntra, taxable, gst: gstAmt, cgst, sgst, igst } = resolvePurchaseGst(pi, orgGstin, vendorGstin);
      return {
        date: pi.invoice_date,
        piNo: pi.pi_no,
        invoiceRef: pi.invoice_ref || '',
        vendorName: pi.vendor_name || vendor?.name || '',
        vendorGstin,
        type: pi.type || 'Service',
        placeOfSupply: (vendorGstin || '').substring(0, 2) || (orgGstin || '').substring(0, 2),
        supplyType: isIntra ? 'Intra-State' : 'Inter-State',
        taxable,
        cgst, sgst, igst,
        total: taxable + gstAmt,
        status: pi.status || '',
        description: pi.description || '',
      };
    })
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  // ── GSTR-3B Summary ──
  const totalOutputCgst = gstr1.reduce((s, r) => s + r.cgst, 0);
  const totalOutputSgst = gstr1.reduce((s, r) => s + r.sgst, 0);
  const totalOutputIgst = gstr1.reduce((s, r) => s + r.igst, 0);
  const totalInputCgst = gstr2.reduce((s, r) => s + r.cgst, 0);
  const totalInputSgst = gstr2.reduce((s, r) => s + r.sgst, 0);
  const totalInputIgst = gstr2.reduce((s, r) => s + r.igst, 0);

  // ── Credit / Debit notes → return rows ──────────────────────────────────
  // Credit notes (to clients) reduce OUTPUT tax; debit notes (to vendors) reverse
  // ITC (reduce INPUT tax).
  // Notes issued from here on carry their place-of-supply metadata AT ISSUE
  // (supply_type / place_of_supply / party_gstin_at_issue / taxable / gst).
  // LEGACY notes predate that, so fall back to reading the posted journal legs
  // and re-deriving the supply type from the party's GSTIN. The leg scan must
  // recognise EVERY input-GST head: debit notes used to credit the single
  // 'Input GST Credit', and now credit Input CGST/SGST or Input IGST.
  const INPUT_GST_HEADS = new Set(['Input GST Credit', 'Input CGST', 'Input SGST', 'Input IGST']);
  const gstNotes = (manualJournalEntries || [])
    // A reversed note is no longer in force (its reversal is a separate voucher).
    .filter((r) => (r.source === 'credit_note' || r.source === 'debit_note') && r.status !== 'cancelled' && !r.reversed && inPeriod(r.date))
    .map((r) => {
      const isCN = r.source === 'credit_note';
      const legs = Array.isArray(r.entries) ? r.entries : [];
      const legGst = legs
        .filter((e) => (isCN ? e.debitAccount === 'Output GST Payable' : INPUT_GST_HEADS.has(e.creditAccount)))
        .reduce((s2, e) => s2 + (Number(e.amount) || 0), 0);
      const legTaxable = legs
        .filter((e) => (isCN ? e.debitAccount === 'Sales Revenue' : e.creditAccount === 'Purchase Expense'))
        .reduce((s2, e) => s2 + (Number(e.amount) || 0), 0);
      const gst = r.gst_amount != null ? (Number(r.gst_amount) || 0) : legGst;
      const taxable = r.taxable_amount != null ? (Number(r.taxable_amount) || 0) : legTaxable;

      const partyAcc = legs.map((e) => e.debitAccount).concat(legs.map((e) => e.creditAccount)).find((a) => a && a.startsWith('Party: '));
      const partyName = r.party_name || (partyAcc || '').replace('Party: ', '');
      const partyDoc = (clients || []).find((c) => c && c.name === partyName);
      // A credit note follows the invoice it corrects: the same GSTIN, place of
      // supply and tax head. A client can have several GSTINs, and the party's main
      // one is not always the one that was billed. (Any year: a note is often
      // raised in a later period than its invoice.)
      const original = isCN && r.original_invoice
        ? taxInvoices.find((inv) => inv.invoice_no === r.original_invoice && isActiveTaxInvoice(inv.status))
        : null;
      // Same GSTIN the invoice row itself is reported under (see gstr1 above).
      const partyGstin = original
        ? (original.bill_to_gstin_at_issue || original.sale_company_gstin || clientById[original.client_id]?.gstin || '')
        : (r.party_gstin_at_issue || partyDoc?.gstin || '');
      // Otherwise the stored classification wins — it is what the tax was POSTED on.
      const stored = String(r.supply_type || '').toLowerCase();
      const supplyType = original?.supply_type
        ? (original.supply_type === 'IGST' ? 'inter' : 'intra')
        : (stored === 'intra' || stored === 'inter')
          ? stored
          : resolvePurchaseSupplyType(undefined, orgGstin, partyGstin);
      const isIntra = supplyType === 'intra';
      const half = Math.round((gst / 2) * 100) / 100;
      return {
        id: r.id,
        kind: isCN ? 'credit_note' : 'debit_note',
        noteNo: r.voucher_no || r.id,
        date: r.date,
        partyName,
        partyGstin,
        registered: !!partyGstin,
        placeOfSupply: String(original?.place_of_supply || '').substring(0, 2) || r.place_of_supply || (partyGstin || orgGstin || '').substring(0, 2),
        originalInvoice: r.original_invoice || '',
        originalInvoiceTotal: original ? parseFloat(original.final_amount || original.computed_total || 0) || 0 : 0,
        originalInvoiceDate: original?.invoice_date || '',
        originalBreakup: Array.isArray(original?.gst_breakup) ? original.gst_breakup : null,
        supplyType: isIntra ? 'Intra-State' : 'Inter-State',
        taxable,
        gst,
        cgst: isIntra ? half : 0,
        sgst: isIntra ? Math.round((gst - half) * 100) / 100 : 0,
        igst: isIntra ? 0 : gst,
        total: taxable + gst,
        // GSTN CDNR (registered counterparty) vs CDNUR (unregistered).
        returnTable: partyGstin ? 'CDNR' : 'CDNUR',
      };
    });

  // Credit notes reduce OUTPUT tax; debit notes reverse ITC (reduce INPUT tax).
  const noteAdj = { outCgst: 0, outSgst: 0, outIgst: 0, outTaxable: 0, inCgst: 0, inSgst: 0, inIgst: 0, inTaxable: 0 };
  gstNotes.forEach((n) => {
    if (n.kind === 'credit_note') {
      noteAdj.outTaxable += n.taxable; noteAdj.outCgst += n.cgst; noteAdj.outSgst += n.sgst; noteAdj.outIgst += n.igst;
    } else {
      noteAdj.inTaxable += n.taxable; noteAdj.inCgst += n.cgst; noteAdj.inSgst += n.sgst; noteAdj.inIgst += n.igst;
    }
  });
  const netOutCgst = totalOutputCgst - noteAdj.outCgst;
  const netOutSgst = totalOutputSgst - noteAdj.outSgst;
  const netOutIgst = totalOutputIgst - noteAdj.outIgst;
  const netInCgst = totalInputCgst - noteAdj.inCgst;
  const netInSgst = totalInputSgst - noteAdj.inSgst;
  const netInIgst = totalInputIgst - noteAdj.inIgst;
  const gstr3b = {
    outputTaxable: gstr1.reduce((s, r) => s + r.taxable, 0) - noteAdj.outTaxable,
    outputCgst: netOutCgst,
    outputSgst: netOutSgst,
    outputIgst: netOutIgst,
    outputTotal: netOutCgst + netOutSgst + netOutIgst,
    inputTaxable: gstr2.reduce((s, r) => s + r.taxable, 0) - noteAdj.inTaxable,
    inputCgst: netInCgst,
    inputSgst: netInSgst,
    inputIgst: netInIgst,
    inputTotal: netInCgst + netInSgst + netInIgst,
    netCgst: netOutCgst - netInCgst,
    netSgst: netOutSgst - netInSgst,
    netIgst: netOutIgst - netInIgst,
    netPayable: (netOutCgst + netOutSgst + netOutIgst) - (netInCgst + netInSgst + netInIgst),
  };

  // ── HSN Summary ──
  const hsnMap = {};
  // Sales HSN — iterate the invoice's project_ids (array); the old code read the
  // singular inv.project_id, which modern invoices never set → the HSN sales table
  // was always blank. Cancelled excluded.
  taxInvoices.filter((inv) => isActiveTaxInvoice(inv.status) && inPeriod(inv.invoice_date)).forEach((inv) => {
    const ids = Array.isArray(inv.project_ids) ? inv.project_ids : (inv.project_id ? [inv.project_id] : []);
    ids.forEach((pid) => {
      const proj = projects.find((p) => p.id === pid);
      if (!proj) return;
      const client = clientById[proj.client_id];
      const bd = getProjectGSTBreakdown(proj, orgGstin, client?.gstin || '');
      bd.items.forEach((item) => {
        const rate = item.gstRate ?? 18;
        const key = `${item.hsn || '998599'}_${rate}`;
        if (!hsnMap[key]) hsnMap[key] = { hsn: item.hsn || '998599', gstRate: rate, salesTaxable: 0, salesGst: 0, purchaseTaxable: 0, purchaseGst: 0 };
        hsnMap[key].salesTaxable += item.taxable;
        hsnMap[key].salesGst += (item.cgstAmt + item.sgstAmt + item.igstAmt);
      });
    });
  });
  // Purchase HSN (default SAC 998599 for services, 998431 for assets); bucket by the
  // PI's ACTUAL rate rather than a hardcoded 18% so 0/5/12/28% purchases file correctly.
  gstr2.forEach((pi) => {
    const hsn = pi.type === 'Asset' ? '998431' : '998599';
    const rate = pi.taxable > 0 ? Math.round(((pi.cgst + pi.sgst + pi.igst) / pi.taxable) * 100) : 0;
    const key = `${hsn}_${rate}`;
    if (!hsnMap[key]) hsnMap[key] = { hsn, gstRate: rate, salesTaxable: 0, salesGst: 0, purchaseTaxable: 0, purchaseGst: 0 };
    hsnMap[key].purchaseTaxable += pi.taxable;
    hsnMap[key].purchaseGst += (pi.cgst + pi.sgst + pi.igst);
  });
  const hsnSummary = Object.values(hsnMap).sort((a, b) => a.hsn.localeCompare(b.hsn));

  const poInvoicesNotInReturn = findPoInvoicesNotInReturn({ projects, purchaseInvoices, inPeriod });

  return { gstr1, gstr2, gstr3b, hsnSummary, gstNotes, poInvoicesNotInReturn };
};

/** Words for the screens about `poInvoicesNotInReturn`; '' when there are none. */
export const poInvoicesNotice = (list) => {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return '';
  const one = items.length === 1;
  const names = items.slice(0, 3).map((x) => `${x.invoiceNo} on ${x.poNo}`).join(', ');
  const more = items.length > 3 ? ` and ${items.length - 3} more` : '';
  const gst = round2(items.reduce((s, x) => s + (Number(x.gst) || 0), 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return `${items.length} vendor ${one ? 'invoice' : 'invoices'} saved on ${one ? 'a purchase order' : 'purchase orders'} the old way ${one ? 'is' : 'are'} not in these figures: ${names}${more}. `
    + `${one ? 'Its' : 'Their'} GST of ₹${gst} is not in this return. `
    + `To claim it, open ${one ? 'the order' : 'each order'} on the Outsourcing page and press "Convert to PI".`;
};
