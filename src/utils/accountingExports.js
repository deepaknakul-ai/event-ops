// Accounting report / GST / AI export builders — extracted from Accounting.jsx.
import * as XLSX from "@e965/xlsx";
import { gstPeriodLabel, gstReturnPeriod } from './gstPeriod';

export const exportReport = (type, ctx) => {
  const { fyFilter, snapshot, ageingData, addToast } = ctx;
    const wb = XLSX.utils.book_new();
    const fy = fyFilter === 'all' ? 'All' : fyFilter;
    if (type === 'sales' || type === 'all') {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(snapshot.salesBook.map(r => ({ Date: r.date, 'Invoice No': r.invoiceNo, Client: r.clientName, Mode: r.mode, 'Taxable': r.taxable, 'GST': r.gst, 'Total': r.total }))), 'Sales Book');
    }
    if (type === 'non_invoiced' || type === 'all') {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((snapshot.nonInvoicedSalesBook || []).map(r => ({ Date: r.date, Project: r.projectName, Client: r.clientName, 'Taxable': r.taxable, 'GST': r.gst, 'Total': r.total }))), 'Unbilled Work');
    }
    if (type === 'purchase' || type === 'all') {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(snapshot.purchaseBook.map(r => ({ Date: r.date, 'PI/PO No': r.invoiceNo, Vendor: r.vendorName, Mode: r.mode, 'Taxable': r.taxable, 'GST': r.gst, 'Total': r.total }))), 'Purchase Book');
    }
    if (type === 'trial' || type === 'all') {
      const rows = snapshot.trialBalance.rows.map(r => ({ Account: r.account, Debit: r.debit, Credit: r.credit, Balance: Math.abs(r.balance), Side: r.balanceType }));
      rows.push({ Account: 'TOTAL', Debit: snapshot.trialBalance.totalDebit, Credit: snapshot.trialBalance.totalCredit });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Trial Balance');
    }
    if (type === 'ledger' || type === 'all') {
      snapshot.ledger.forEach(l => {
        let running = 0;
        const rows = l.entries.map(e => { running += e.side === 'Dr' ? e.amount : -e.amount; return { Date: e.date, Type: e.source, Ref: e.refNo, Narration: e.remarks, Debit: e.side === 'Dr' ? e.amount : '', Credit: e.side === 'Cr' ? e.amount : '', Balance: Math.abs(running), Side: running >= 0 ? 'Dr' : 'Cr' }; });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), l.account.substring(0, 31).replace(/[*?:/\\[\]]/g, '_'));
      });
    }
    if (type === 'ageing' || type === 'all') {
      const rr = ageingData.receivable.map(r => ({ Party: r.name, '0-30 Days': r['0_30'], '31-60 Days': r['31_60'], '61-90 Days': r['61_90'], '90+ Days': r['90_plus'], Total: r.total }));
      rr.push({ Party: 'TOTAL', '0-30 Days': ageingData.receivableTotals['0_30'], '31-60 Days': ageingData.receivableTotals['31_60'], '61-90 Days': ageingData.receivableTotals['61_90'], '90+ Days': ageingData.receivableTotals['90_plus'], Total: ageingData.receivableTotals.total });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rr), 'Receivable Ageing');
      const pr = ageingData.payable.map(r => ({ Party: r.name, '0-30 Days': r['0_30'], '31-60 Days': r['31_60'], '61-90 Days': r['61_90'], '90+ Days': r['90_plus'], Total: r.total }));
      pr.push({ Party: 'TOTAL', '0-30 Days': ageingData.payableTotals['0_30'], '31-60 Days': ageingData.payableTotals['31_60'], '61-90 Days': ageingData.payableTotals['61_90'], '90+ Days': ageingData.payableTotals['90_plus'], Total: ageingData.payableTotals.total });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pr), 'Payable Ageing');
    }
    if (type === 'journal' || type === 'all') {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(snapshot.journal.map(r => ({ Date: r.date, Source: r.source, Ref: r.refNo, 'Debit Account': r.debitAccount, 'Credit Account': r.creditAccount, Amount: r.amount, Narration: r.remarks }))), 'Journal');
    }
    if (type === 'tally' || type === 'all') {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(snapshot.journal.map(r => ({ 'Voucher Date': r.date, 'Voucher Type': r.source === 'sales_invoice' ? 'Sales' : r.source === 'purchase_invoice' ? 'Purchase' : r.source === 'receipt' ? 'Receipt' : r.source === 'vendor_payment' ? 'Payment' : 'Journal', 'Voucher No': r.refNo, 'Ledger (Dr)': r.debitAccount, 'Ledger (Cr)': r.creditAccount, Amount: r.amount, Narration: r.remarks }))), 'Tally Import');
    }
    const label = type === 'all' ? 'Full_Export' : type === 'tally' ? 'Tally_Export' : type.charAt(0).toUpperCase() + type.slice(1);
    XLSX.writeFile(wb, `Accounting_${label}_${fy}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    addToast(`${label} exported to Excel`, 'success');
  };

export const exportGstToExcel = (reportType, ctx) => {
  const { fyFilter, gstData, addToast, period } = ctx;
    const wb = XLSX.utils.book_new();
    const fy = fyFilter === 'all' ? 'All' : fyFilter;
    const noteRows = (kind) => (gstData.gstNotes || []).filter(n => n.kind === kind).map(n => ({
      'Date': n.date, 'Note No': n.noteNo, 'Party': n.partyName, 'Party GSTIN': n.partyGstin, 'Against Invoice': n.originalInvoice,
      'Place of Supply': n.placeOfSupply, 'Supply Type': n.supplyType, 'Taxable (₹)': n.taxable,
      'CGST (₹)': n.cgst, 'SGST (₹)': n.sgst, 'IGST (₹)': n.igst, 'Total (₹)': n.total,
    }));

    if (reportType === 'gstr1' || reportType === 'all') {
      const rows = gstData.gstr1.map(r => ({
        'Date': r.date, 'Invoice No': r.invoiceNo, 'Client': r.clientName, 'Client GSTIN': r.clientGstin,
        'Place of Supply': r.placeOfSupply, 'Supply Type': r.supplyType, 'Taxable (₹)': r.taxable,
        'CGST (₹)': r.cgst, 'SGST (₹)': r.sgst, 'IGST (₹)': r.igst, 'Total (₹)': r.total, 'Source': r.source,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'GSTR-1 Sales');
      const credits = noteRows('credit_note');
      if (credits.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(credits), 'GSTR-1 Credit Notes');
    }
    if (reportType === 'gstr2' || reportType === 'all') {
      const rows = gstData.gstr2.map(r => ({
        'Date': r.date, 'PI No': r.piNo, 'Invoice Ref': r.invoiceRef, 'Vendor': r.vendorName, 'Vendor GSTIN': r.vendorGstin,
        'Type': r.type, 'Place of Supply': r.placeOfSupply, 'Supply Type': r.supplyType, 'Taxable (₹)': r.taxable,
        'CGST (₹)': r.cgst, 'SGST (₹)': r.sgst, 'IGST (₹)': r.igst, 'Total (₹)': r.total,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'GSTR-2 Purchases');
      const debits = noteRows('debit_note');
      if (debits.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(debits), 'GSTR-2 Debit Notes');
    }
    if (reportType === 'gstr3b' || reportType === 'all') {
      const s = gstData.gstr3b;
      const rows = [
        { 'Head': 'OUTPUT TAX (Sales)', 'Taxable': s.outputTaxable, 'CGST': s.outputCgst, 'SGST': s.outputSgst, 'IGST': s.outputIgst, 'Total GST': s.outputTotal },
        { 'Head': 'INPUT TAX CREDIT (Purchases)', 'Taxable': s.inputTaxable, 'CGST': s.inputCgst, 'SGST': s.inputSgst, 'IGST': s.inputIgst, 'Total GST': s.inputTotal },
        { 'Head': 'NET GST PAYABLE', 'Taxable': '', 'CGST': s.netCgst, 'SGST': s.netSgst, 'IGST': s.netIgst, 'Total GST': s.netPayable },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'GSTR-3B Summary');
    }
    if (reportType === 'hsn' || reportType === 'all') {
      const rows = gstData.hsnSummary.map(r => ({
        'HSN/SAC': r.hsn, 'GST Rate (%)': r.gstRate,
        'Sales Taxable (₹)': r.salesTaxable, 'Sales GST (₹)': r.salesGst,
        'Purchase Taxable (₹)': r.purchaseTaxable, 'Purchase GST (₹)': r.purchaseGst,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'HSN Summary');
    }

    XLSX.writeFile(wb, `GST_Reports_${fy}${gstReturnPeriod(period) ? `_${gstReturnPeriod(period)}` : ''}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    addToast('GST report exported to Excel', 'success');
  };

// B2C invoices to another state above this value are reported one by one (B2C Large).
// Rs 1 lakh for invoices from 1 August 2024, Rs 2.5 lakh before.
const b2clLimit = (date) => (String(date || '').slice(0, 10) < '2024-08-01' ? 250000 : 100000);

// GST rates a return accepts. A rate worked out from typed amounts is only ever
// approximately one of these (paise rounding), so it is matched to the nearest.
const GST_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
export const standardRate = (rate) => GST_RATES.find((r) => Math.abs(r - rate) <= 0.5 && (r > 0) === (rate > 0));

const paise = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const portalDate = (d) => {
  const s = String(d || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}` : '';
};
// 15 chars: 2-digit state, 10-char PAN, entity char, 'Z', check char.
const isRegisteredGstin = (gstin) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstin || '').trim().toUpperCase());
export const rateOf = (taxable, tax) => (Number(taxable) > 0 && Number(tax) > 0 ? +((Number(tax) / Number(taxable)) * 100).toFixed(2) : 0);

/**
 * A credit note as one slab per GST rate. Notes store amounts only, not a rate:
 * - the amounts fit a standard rate: one slab at that rate;
 * - otherwise, against a mixed-rate invoice: split across that invoice's rates;
 * - otherwise one slab at the worked-out rate, marked `odd` for the user to check.
 */
export const noteSlabs = (n) => {
  const heads = { igst: Number(n.igst || 0), cgst: Number(n.cgst || 0), sgst: Number(n.sgst || 0) };
  const worked = rateOf(n.taxable, n.gst);
  const rate = Number(n.gst || 0) > 0 && !(Number(n.taxable) > 0) ? undefined : standardRate(worked);
  if (rate !== undefined) return [{ rt: rate, txval: paise(n.taxable), iamt: paise(heads.igst), camt: paise(heads.cgst), samt: paise(heads.sgst) }];
  const base = (Array.isArray(n.originalBreakup) ? n.originalBreakup : []).filter((s) => Number(s.taxable) > 0);
  const baseTaxable = base.reduce((s, b) => s + Number(b.taxable), 0);
  const baseTax = base.reduce((s, b) => s + Number(b.cgst || 0) + Number(b.sgst || 0) + Number(b.igst || 0), 0);
  if (base.length < 2 || !(baseTax > 0)) return [{ rt: worked, txval: paise(n.taxable), iamt: paise(heads.igst), camt: paise(heads.cgst), samt: paise(heads.sgst), odd: true }];
  const left = { txval: paise(n.taxable), ...Object.fromEntries(Object.entries(heads).map(([k, v]) => [k, paise(v)])) };
  return base.map((b, i) => {
    const last = i === base.length - 1;
    const taxShare = (Number(b.cgst || 0) + Number(b.sgst || 0) + Number(b.igst || 0)) / baseTax;
    const part = (key, share) => { const v = last ? paise(left[key]) : paise((key === 'txval' ? Number(n.taxable) : heads[key]) * share); left[key] = paise(left[key] - v); return v; };
    return { rt: Number(b.rate || 0), txval: part('txval', Number(b.taxable) / baseTaxable), iamt: part('igst', taxShare), camt: part('cgst', taxShare), samt: part('sgst', taxShare) };
  });
};

/** Things in this period's data that the GST portal is likely to reject. */
export const findGstr1Issues = (gstData) => (gstData.gstNotes || [])
  .filter((n) => n.kind === 'credit_note' && noteSlabs(n).some((s) => s.odd))
  .map((n) => `Credit note ${n.noteNo || ''}: GST of ${rateOf(n.taxable, n.gst)}% of the taxable value is not a standard GST rate.`);

/**
 * GSTR-1 file for ONE return period. `gstData` must already hold only that
 * period's rows; `fp` is the period (MMYYYY) chosen by the user.
 */
export const buildGstr1Json = (gstData, { orgGstin, fp }) => {
  const stateCode = (orgGstin || '').slice(0, 2) || '00';
  const b2bMap = new Map();
  const b2cl = [];
  const b2csMap = new Map(); // B2C small, added up by rate and place of supply
  const b2csBucket = (rt, pos, isInter) => {
    const key = `${rt}|${pos}|${isInter ? 'INTER' : 'INTRA'}`;
    if (!b2csMap.has(key)) b2csMap.set(key, { sply_ty: isInter ? 'INTER' : 'INTRA', rt, typ: 'OE', pos, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
    return b2csMap.get(key);
  };

  (gstData.gstr1 || []).forEach((r) => {
    const pos = (r.placeOfSupply || '').slice(0, 2) || stateCode;
    const isInter = pos !== stateCode;
    // One slab per GST rate when the invoice stored a breakup, else one blended slab.
    const slabs = (Array.isArray(r.gst_breakup) && r.gst_breakup.length)
      ? r.gst_breakup.map((s) => ({ rt: Number(s.rate || 0), txval: paise(s.taxable), iamt: paise(s.igst), camt: paise(s.cgst), samt: paise(s.sgst) }))
      : [{ rt: rateOf(r.taxable, Number(r.cgst || 0) + Number(r.sgst || 0) + Number(r.igst || 0)), txval: paise(r.taxable), iamt: paise(r.igst), camt: paise(r.cgst), samt: paise(r.sgst) }];
    const itms = slabs.map((s, i) => ({ num: i + 1, itm_det: { txval: s.txval, rt: s.rt, iamt: s.iamt, camt: s.camt, samt: s.samt, csamt: 0 } }));
    const inv = { inum: r.invoiceNo || '', idt: portalDate(r.date), val: paise(r.total), pos, rchrg: 'N', inv_typ: 'R', itms };
    if (isRegisteredGstin(r.clientGstin)) {
      if (!b2bMap.has(r.clientGstin)) b2bMap.set(r.clientGstin, { ctin: r.clientGstin, inv: [] });
      b2bMap.get(r.clientGstin).inv.push(inv);
    } else if (isInter && Number(r.total || 0) > b2clLimit(r.date)) {
      b2cl.push({ pos, inv: [{ inum: inv.inum, idt: inv.idt, val: inv.val, itms }] });
    } else {
      slabs.forEach((s) => {
        const bucket = b2csBucket(s.rt, pos, isInter);
        bucket.txval += s.txval; bucket.iamt += s.iamt; bucket.camt += s.camt; bucket.samt += s.samt;
      });
    }
  });

  // Credit notes to clients. Registered client: listed under cdnr. Unregistered:
  // listed under cdnur only when the original invoice was B2C Large; otherwise the
  // portal expects the B2C small total to be reduced.
  const cdnrMap = new Map();
  const cdnur = [];
  (gstData.gstNotes || []).filter((n) => n.kind === 'credit_note').forEach((n) => {
    const pos = (n.placeOfSupply || '').slice(0, 2) || stateCode;
    const isInter = pos !== stateCode;
    const slabs = noteSlabs(n);
    const head = { ntty: 'C', nt_num: n.noteNo || '', nt_dt: portalDate(n.date), val: paise(n.total) };
    if (isRegisteredGstin(n.partyGstin)) {
      if (!cdnrMap.has(n.partyGstin)) cdnrMap.set(n.partyGstin, { ctin: n.partyGstin, nt: [] });
      cdnrMap.get(n.partyGstin).nt.push({ ...head, pos, rchrg: 'N', inv_typ: 'R',
        itms: slabs.map((s, i) => ({ num: i + 1, itm_det: { txval: s.txval, rt: s.rt, iamt: s.iamt, camt: s.camt, samt: s.samt, csamt: 0 } })) });
    } else if (isInter && Number(n.originalInvoiceTotal || 0) > b2clLimit(n.originalInvoiceDate || n.date)) {
      cdnur.push({ ...head, typ: 'B2CL', pos, itms: slabs.map((s, i) => ({ num: i + 1, itm_det: { txval: s.txval, rt: s.rt, iamt: s.iamt, csamt: 0 } })) });
    } else {
      slabs.forEach((s) => {
        const bucket = b2csBucket(s.rt, pos, isInter);
        bucket.txval -= s.txval; bucket.iamt -= s.iamt; bucket.camt -= s.camt; bucket.samt -= s.samt;
      });
    }
  });

  const hsn = (gstData.hsnSummary || []).map((h, i) => ({
    num: i + 1, hsn_sc: h.hsn || '', uqc: 'NOS', qty: 0, txval: paise(h.salesTaxable), iamt: 0, camt: 0, samt: 0, csamt: 0, rt: Number(h.gstRate || 0),
  }));
  return {
    gstin: orgGstin || '',
    fp,
    gt: 0,
    cur_gt: 0,
    b2b: Array.from(b2bMap.values()),
    b2cl,
    b2cs: Array.from(b2csMap.values()).map((b) => ({ ...b, txval: paise(b.txval), iamt: paise(b.iamt), camt: paise(b.camt), samt: paise(b.samt) })),
    cdnr: Array.from(cdnrMap.values()),
    cdnur,
    hsn: { data: hsn },
  };
};

/** GSTR-3B file for ONE return period (see buildGstr1Json). */
export const buildGstr3bJson = (gstData, { orgGstin, fp }) => {
  const stateCode = (orgGstin || '').slice(0, 2) || '00';
  const s = gstData.gstr3b || {};
  // Inter-state supplies to unregistered buyers, by place of supply.
  const unregMap = new Map();
  (gstData.gstr1 || []).forEach((r) => {
    const pos = (r.placeOfSupply || '').slice(0, 2);
    if (!pos || pos === stateCode || isRegisteredGstin(r.clientGstin)) return;
    if (!unregMap.has(pos)) unregMap.set(pos, { pos, txval: 0, iamt: 0 });
    const b = unregMap.get(pos);
    b.txval += Number(r.taxable || 0);
    b.iamt += Number(r.igst || 0);
  });
  let inwardInter = 0;
  let inwardIntra = 0;
  (gstData.gstr2 || []).forEach((r) => {
    if (Number(r.igst || 0) > 0) inwardInter += Number(r.taxable || 0);
    else inwardIntra += Number(r.taxable || 0);
  });
  const itc = { iamt: paise(s.inputIgst), camt: paise(s.inputCgst), samt: paise(s.inputSgst), csamt: 0 };
  const none = { iamt: 0, camt: 0, samt: 0, csamt: 0 };
  return {
    gstin: orgGstin || '',
    ret_period: fp,
    sup_details: {
      osup_det: { txval: paise(s.outputTaxable), iamt: paise(s.outputIgst), camt: paise(s.outputCgst), samt: paise(s.outputSgst), csamt: 0 },
      osup_zero: { txval: 0, iamt: 0, csamt: 0 },
      osup_nil_exmp: { txval: 0 },
      isup_rev: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      osup_nongst: { txval: 0 },
    },
    inter_sup: {
      unreg_details: Array.from(unregMap.values()).map((v) => ({ pos: v.pos, txval: paise(v.txval), iamt: paise(v.iamt) })),
      comp_details: [],
      uin_details: [],
    },
    itc_elg: {
      itc_avl: [{ ty: 'IMPG', ...none }, { ty: 'IMPS', ...none }, { ty: 'ISRC', ...none }, { ty: 'ISD', ...none }, { ty: 'OTH', ...itc }],
      itc_rev: [],
      itc_net: itc,
      itc_inelg: [],
    },
    inward_sup: {
      isup_details: [
        { ty: 'GST', inter: paise(inwardInter), intra: paise(inwardIntra) },
        { ty: 'NONGST', inter: 0, intra: 0 },
      ],
    },
  };
};

export const exportGstrJson = (kind, ctx) => {
  const { gstData, orgGstin, addToast, period } = ctx;
    // A return is filed for one month or quarter. A whole year (or all years) in one
    // file would be stamped with a single month's period, so refuse it.
    const fp = gstReturnPeriod(period);
    if (!fp) return addToast('Choose a month or a quarter first. A GST return file is for one return period, not the whole year.', 'error');
    let payload;
    if (kind === 'gstr1') payload = buildGstr1Json(gstData, { orgGstin, fp });
    else if (kind === 'gstr3b') payload = buildGstr3bJson(gstData, { orgGstin, fp });
    else return;
    const filename = `${kind === 'gstr1' ? 'GSTR1' : 'GSTR3B'}_${orgGstin || 'NA'}_${fp}.json`;

    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      addToast(`${kind.toUpperCase()} JSON for ${gstPeriodLabel(period)} downloaded`, 'success');
      if (kind === 'gstr1') findGstr1Issues(gstData).forEach((issue) => addToast(`Check before uploading. ${issue}`, 'info'));
    } catch (err) {
      console.error(err);
      addToast(`Failed to export ${kind.toUpperCase()} JSON`, 'error');
    }
  };

export const exportAiEntries = (ctx) => {
  const { aiEntries, addToast, fyFilter } = ctx;
    if (!aiEntries.length) return addToast('No AI entries to export', 'info');
    const rows = aiEntries.map((e) => ({
      Date: e.date || '',
      'Voucher No': e.voucher_no || '',
      'User Message': e.ai_prompt || '',
      Narration: e.narration || '',
      Intent: e.ai_intent || '',
      Confidence: typeof e.ai_confidence === 'number' ? `${Math.round(e.ai_confidence * 100)}%` : '',
      Model: e.ai_model || '',
      Entries: (e.entries || []).map((l) => `Dr ${l.debitAccount} / Cr ${l.creditAccount} = ${l.amount}`).join(' ; '),
      Amount: (e.entries || []).reduce((s, l) => s + (parseFloat(l.amount) || 0), 0),
      Issues: (e.ai_issues || []).map((i) => `${i.level}: ${i.message}`).join(' | '),
      'Created By': e.created_by || '',
      Reviewed: e.ai_reviewed ? `Yes (${e.ai_reviewed_by_name || e.ai_reviewed_by || ''} ${e.ai_reviewed_at ? e.ai_reviewed_at.slice(0, 10) : ''})` : 'No',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'AI Entries');
    XLSX.writeFile(wb, `AI_Entries_${fyFilter === 'all' ? 'all' : fyFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
