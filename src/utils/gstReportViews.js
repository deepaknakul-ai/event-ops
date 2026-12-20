/**
 * The GST views on the Reports page (monthly, rate-wise, ITC register), built
 * from the SAME data as the GST tab in Accounting (buildGstReturnData), so each
 * view's total is the figure that gets filed. Pure and testable.
 */
import { noteSlabs, rateOf, standardRate } from './accountingExports';

const round2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 0 - x, not -x: a nil amount must stay 0, never the '-0' that prints as a minus.
const minus = (v) => round2(0 - (Number(v) || 0));
const taxOf = (r) => (Number(r.cgst) || 0) + (Number(r.sgst) || 0) + (Number(r.igst) || 0);

/**
 * A period test for a From / To date pair ('YYYY-MM-DD', either may be empty).
 * Compares the date part as text, the way the GST tab reads dates, so a time or
 * time zone on the record cannot move it across a day boundary.
 */
export const dateRangeFilter = (startDate, endDate) => {
  const from = String(startDate || '').slice(0, 10);
  const to = String(endDate || '').slice(0, 10);
  return (dateStr) => {
    const d = String(dateStr || '').slice(0, 10);
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  };
};

/** Month by month: output GST, input GST and the net, with a total row. */
export const gstMonthlyRows = (gstData) => {
  const byMonth = {};
  const at = (date) => {
    const key = String(date || '').slice(0, 7);
    if (!byMonth[key]) byMonth[key] = { out: 0, inp: 0, invoices: 0 };
    return byMonth[key];
  };
  (gstData.gstr1 || []).forEach((r) => { const m = at(r.date); m.out += taxOf(r); m.invoices += 1; });
  (gstData.gstr2 || []).forEach((r) => { at(r.date).inp += taxOf(r); });
  (gstData.gstNotes || []).forEach((n) => {
    if (n.kind === 'credit_note') at(n.date).out -= taxOf(n);
    else at(n.date).inp -= taxOf(n);
  });

  const rows = Object.keys(byMonth).sort().map((key) => {
    const m = byMonth[key];
    const out = round2(m.out);
    const inp = round2(m.inp);
    return {
      Month: `${MONTHS[Number(key.slice(5, 7)) - 1] || key} ${key.slice(0, 4)}`,
      'Output GST': out,
      'Input GST (vendor invoices)': inp,
      'Net GST Liability': round2(out - inp),
      'Invoices Count': m.invoices,
    };
  });
  if (!rows.length) return rows;
  const sum = (k) => round2(rows.reduce((s, r) => s + r[k], 0));
  rows.push({
    Month: 'TOTAL',
    'Output GST': sum('Output GST'),
    'Input GST (vendor invoices)': sum('Input GST (vendor invoices)'),
    'Net GST Liability': round2(sum('Output GST') - sum('Input GST (vendor invoices)')),
    'Invoices Count': rows.reduce((s, r) => s + r['Invoices Count'], 0),
    _isTotal: true,
  });
  return rows;
};

// The rate a line belongs under: the standard GST rate its amounts fit, else the
// worked-out rate (a vendor invoice holding several rates has only one total).
const bucketRate = (taxable, tax) => {
  const worked = rateOf(taxable, tax);
  const std = standardRate(worked);
  return std !== undefined ? std : worked;
};

/**
 * An invoice as one part per GST rate. The parts add up to the invoice's own
 * stored taxable value and tax (the filed figures), with any paise left over put
 * on the largest part.
 */
const invoiceSlabs = (r) => {
  const tax = taxOf(r);
  const taxable = Number(r.taxable) || 0;
  const slabs = (Array.isArray(r.gst_breakup) ? r.gst_breakup : []).filter((b) => b && (Number(b.taxable) > 0 || taxOf(b) > 0));
  if (!slabs.length) return [{ rate: bucketRate(taxable, tax), taxable, tax }];
  const slabTax = slabs.reduce((s, b) => s + taxOf(b), 0);
  const slabTaxable = slabs.reduce((s, b) => s + (Number(b.taxable) || 0), 0);
  const parts = slabs.map((b) => ({
    rate: Number(b.rate) || 0,
    taxable: slabTaxable > 0 ? round2(taxable * (Number(b.taxable) || 0) / slabTaxable) : 0,
    tax: slabTax > 0 ? round2(tax * taxOf(b) / slabTax) : 0,
  }));
  const largest = (key) => parts.reduce((best, p) => (p[key] > best[key] ? p : best), parts[0]);
  largest('tax').tax = round2(largest('tax').tax + tax - parts.reduce((s, p) => s + p.tax, 0));
  largest('taxable').taxable = round2(largest('taxable').taxable + taxable - parts.reduce((s, p) => s + p.taxable, 0));
  return parts;
};

/** Rate by rate: output and input taxable value and GST, and the net, with a total row. */
export const gstRatewiseRows = (gstData) => {
  const buckets = {};
  const at = (rate) => {
    const key = String(rate);
    if (!buckets[key]) buckets[key] = { rate: Number(rate), outTaxable: 0, outGst: 0, inTaxable: 0, inGst: 0 };
    return buckets[key];
  };
  (gstData.gstr1 || []).forEach((r) => invoiceSlabs(r).forEach((p) => { const b = at(p.rate); b.outTaxable += p.taxable; b.outGst += p.tax; }));
  (gstData.gstr2 || []).forEach((r) => { const b = at(bucketRate(r.taxable, taxOf(r))); b.inTaxable += Number(r.taxable) || 0; b.inGst += taxOf(r); });
  (gstData.gstNotes || []).forEach((n) => {
    if (n.kind === 'credit_note') {
      noteSlabs(n).forEach((s) => { const b = at(s.rt); b.outTaxable -= s.txval; b.outGst -= (s.iamt + s.camt + s.samt); });
    } else {
      const b = at(bucketRate(n.taxable, taxOf(n)));
      b.inTaxable -= Number(n.taxable) || 0;
      b.inGst -= taxOf(n);
    }
  });

  const rows = Object.values(buckets).sort((a, b) => a.rate - b.rate).map((b) => ({
    'GST Rate': `${b.rate}%`,
    'Output Taxable': round2(b.outTaxable),
    'Output GST': round2(b.outGst),
    'Input Taxable': round2(b.inTaxable),
    'Input GST (ITC)': round2(b.inGst),
    'Net GST Payable': round2(round2(b.outGst) - round2(b.inGst)),
  }));
  if (!rows.length) return rows;
  const sum = (k) => round2(rows.reduce((s, r) => s + r[k], 0));
  rows.push({
    'GST Rate': 'TOTAL',
    'Output Taxable': sum('Output Taxable'),
    'Output GST': sum('Output GST'),
    'Input Taxable': sum('Input Taxable'),
    'Input GST (ITC)': sum('Input GST (ITC)'),
    'Net GST Payable': round2(sum('Output GST') - sum('Input GST (ITC)')),
    _isTotal: true,
  });
  return rows;
};

/**
 * Input tax credit, document by document: every vendor invoice in force, and
 * each debit note as a credit given back. A purchase order the vendor has not
 * invoiced is not a credit, so it is not listed.
 */
export const itcRegisterRows = (gstData) => {
  const rows = [];
  (gstData.gstr2 || []).forEach((r) => {
    const gst = round2(taxOf(r));
    rows.push({
      Date: r.date || '—',
      Source: 'Purchase Invoice',
      'Doc No': r.piNo || '—',
      'Vendor Inv Ref': r.invoiceRef || '—',
      Vendor: r.vendorName || '—',
      'Vendor GSTIN': r.vendorGstin || '—',
      Description: r.description || r.piNo || '—',
      'Taxable Amount': round2(r.taxable),
      'GST (Input)': gst,
      CGST: round2(r.cgst),
      SGST: round2(r.sgst),
      IGST: round2(r.igst),
      Total: round2((Number(r.taxable) || 0) + gst),
      Status: r.status || 'Active',
      'Eligible ITC': 'Yes',
    });
  });
  (gstData.gstNotes || []).filter((n) => n.kind === 'debit_note').forEach((n) => {
    const gst = round2(taxOf(n));
    rows.push({
      Date: n.date || '—',
      Source: 'Debit Note',
      'Doc No': n.noteNo || '—',
      'Vendor Inv Ref': '—',
      Vendor: n.partyName || '—',
      'Vendor GSTIN': n.partyGstin || '—',
      Description: 'Debit note to vendor (credit given back)',
      'Taxable Amount': minus(n.taxable),
      'GST (Input)': minus(gst),
      CGST: minus(n.cgst),
      SGST: minus(n.sgst),
      IGST: minus(n.igst),
      Total: minus((Number(n.taxable) || 0) + gst),
      Status: 'Posted',
      'Eligible ITC': 'Reversed',
    });
  });
  if (!rows.length) return rows;
  rows.sort((a, b) => String(a.Date).localeCompare(String(b.Date)));

  const sum = (k) => round2(rows.reduce((s, r) => s + r[k], 0));
  const net = sum('GST (Input)');
  rows.push({
    Date: '—', Source: 'TOTAL', 'Doc No': '', 'Vendor Inv Ref': '', Vendor: '', 'Vendor GSTIN': '',
    Description: `${rows.length} entries`,
    'Taxable Amount': sum('Taxable Amount'),
    'GST (Input)': net,
    CGST: sum('CGST'),
    SGST: sum('SGST'),
    IGST: sum('IGST'),
    Total: sum('Total'),
    Status: '',
    'Eligible ITC': `Net ITC: ₹${net.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
    _isTotal: true,
  });
  return rows;
};
