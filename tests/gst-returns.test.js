import { describe, it, expect } from 'vitest';
import { getGstPeriodOptions, inGstPeriod, gstReturnPeriod, gstPeriodLabel } from '../src/utils/gstPeriod.js';
import { buildGstr1Json, buildGstr3bJson, findGstr1Issues } from '../src/utils/accountingExports.js';

const ORG = '07AAAAA0000A1Z5';
const B2B = '07BBBBB0000B1Z3';

describe('GST return period', () => {
  it('offers the 12 months and 4 quarters of the financial year', () => {
    const o = getGstPeriodOptions('2026-27');
    expect(o.filter(p => p.kind === 'month').map(p => p.label)).toEqual([
      'April 2026', 'May 2026', 'June 2026', 'July 2026', 'August 2026', 'September 2026',
      'October 2026', 'November 2026', 'December 2026', 'January 2027', 'February 2027', 'March 2027']);
    expect(o.filter(p => p.kind === 'quarter').map(p => p.label)).toEqual([
      'Apr - Jun 2026', 'Jul - Sep 2026', 'Oct - Dec 2026', 'Jan - Mar 2027']);
    expect(getGstPeriodOptions('all')).toEqual([]);
  });

  it('keeps only dates inside the chosen month', () => {
    const dec = getGstPeriodOptions('2026-27').find(p => p.label === 'December 2026').value;
    expect(inGstPeriod('2026-12-01', dec)).toBe(true);
    expect(inGstPeriod('2026-12-31', dec)).toBe(true);
    expect(inGstPeriod('2026-12-31T18:45:00.000Z', dec)).toBe(true);
    expect(inGstPeriod('2026-11-30', dec)).toBe(false);
    expect(inGstPeriod('2027-01-01', dec)).toBe(false);
    expect(inGstPeriod('', dec)).toBe(false);
  });

  it('keeps only dates inside the chosen quarter', () => {
    const q4 = getGstPeriodOptions('2026-27').find(p => p.label === 'Jan - Mar 2027').value;
    expect(['2026-12-31', '2027-01-01', '2027-03-31', '2027-04-01'].map(d => inGstPeriod(d, q4))).toEqual([false, true, true, false]);
  });

  it('whole year keeps every date', () => {
    expect(inGstPeriod('2026-04-05', '')).toBe(true);
  });

  it('gives the return period the portal expects, and none for a whole year', () => {
    const o = getGstPeriodOptions('2026-27');
    expect(gstReturnPeriod(o.find(p => p.label === 'April 2026').value)).toBe('042026');
    expect(gstReturnPeriod(o.find(p => p.label === 'January 2027').value)).toBe('012027');
    expect(gstReturnPeriod(o.find(p => p.label === 'Apr - Jun 2026').value)).toBe('062026'); // quarter files under its last month
    expect(gstReturnPeriod(o.find(p => p.label === 'Jan - Mar 2027').value)).toBe('032027');
    expect(gstReturnPeriod('')).toBe('');
    expect(gstPeriodLabel(o[0].value)).toBe('April 2026');
    expect(gstPeriodLabel('')).toBe('Whole year');
  });
});

const sale = (over = {}) => ({ date: '2026-12-10', invoiceNo: 'SI-1', clientName: 'Acme', clientGstin: B2B, placeOfSupply: '07', taxable: 100000, cgst: 9000, sgst: 9000, igst: 0, total: 118000, gst_breakup: [{ rate: 18, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0 }], ...over });
const note = (over = {}) => ({ kind: 'credit_note', noteNo: 'CN-1', date: '2026-12-20', partyName: 'Acme', partyGstin: B2B, registered: true, placeOfSupply: '07', taxable: 10000, gst: 1800, cgst: 900, sgst: 900, igst: 0, total: 11800, originalInvoice: 'SI-1', originalInvoiceTotal: 118000, ...over });
const data = (over = {}) => ({ gstr1: [sale()], gstr2: [], gstNotes: [], hsnSummary: [], gstr3b: {}, ...over });

describe('GSTR-1 JSON', () => {
  it('is stamped with the period it was asked for, not a date found in the data', () => {
    const j = buildGstr1Json(data({ gstr2: [{ date: '2027-01-15', taxable: 1, cgst: 0, sgst: 0, igst: 0 }] }), { orgGstin: ORG, fp: '122026' });
    expect(j.fp).toBe('122026');
    expect(j.gstin).toBe(ORG);
    expect(j.b2b[0].inv[0]).toMatchObject({ inum: 'SI-1', idt: '10-12-2026', val: 118000 });
  });

  it('lists a credit note to a registered client under cdnr', () => {
    const j = buildGstr1Json(data({ gstNotes: [note()] }), { orgGstin: ORG, fp: '122026' });
    expect(j.cdnr).toEqual([{ ctin: B2B, nt: [{ ntty: 'C', nt_num: 'CN-1', nt_dt: '20-12-2026', val: 11800, pos: '07', rchrg: 'N', inv_typ: 'R',
      itms: [{ num: 1, itm_det: { txval: 10000, rt: 18, iamt: 0, camt: 900, samt: 900, csamt: 0 } }] }] }]);
    expect(j.b2b[0].inv[0].itms[0].itm_det.txval).toBe(100000); // the invoice itself is not reduced
  });

  it('takes a credit note to an unregistered client off the B2C total', () => {
    const j = buildGstr1Json(data({ gstr1: [sale({ clientGstin: '' })], gstNotes: [note({ partyGstin: '', registered: false })] }), { orgGstin: ORG, fp: '122026' });
    expect(j.cdnr).toEqual([]);
    expect(j.cdnur).toEqual([]);
    expect(j.b2cs).toEqual([{ sply_ty: 'INTRA', rt: 18, typ: 'OE', pos: '07', txval: 90000, iamt: 0, camt: 8100, samt: 8100, csamt: 0 }]);
  });

  it('lists a credit note against a large inter-state B2C invoice under cdnur', () => {
    const big = sale({ clientGstin: '', placeOfSupply: '29', cgst: 0, sgst: 0, igst: 18000, gst_breakup: [{ rate: 18, taxable: 100000, cgst: 0, sgst: 0, igst: 18000 }] });
    const n = note({ partyGstin: '', registered: false, placeOfSupply: '29', cgst: 0, sgst: 0, igst: 1800 });
    const j = buildGstr1Json(data({ gstr1: [big], gstNotes: [n] }), { orgGstin: ORG, fp: '122026' });
    expect(j.b2cl).toHaveLength(1); // 1,18,000 is above the Rs 1 lakh B2C-large limit
    expect(j.cdnur).toEqual([{ ntty: 'C', nt_num: 'CN-1', nt_dt: '20-12-2026', val: 11800, typ: 'B2CL', pos: '29',
      itms: [{ num: 1, itm_det: { txval: 10000, rt: 18, iamt: 1800, csamt: 0 } }] }]);
  });

  it('leaves debit notes to vendors out of GSTR-1', () => {
    const j = buildGstr1Json(data({ gstNotes: [note({ kind: 'debit_note' })] }), { orgGstin: ORG, fp: '122026' });
    expect(j.cdnr).toEqual([]);
  });

  it('rounds added-up amounts to paise', () => {
    const rows = [0.1, 0.2].map((t, i) => sale({ invoiceNo: `S${i}`, clientGstin: '', taxable: t, cgst: t, sgst: t, total: t, gst_breakup: [{ rate: 18, taxable: t, cgst: t, sgst: t, igst: 0 }] }));
    expect(buildGstr1Json(data({ gstr1: rows }), { orgGstin: ORG, fp: '122026' }).b2cs[0]).toMatchObject({ txval: 0.3, camt: 0.3, samt: 0.3 });
  });
});

describe('GSTR-1 JSON: credit note rates', () => {
  const mixed = [{ rate: 18, taxable: 50000, cgst: 4500, sgst: 4500, igst: 0 }, { rate: 12, taxable: 50000, cgst: 3000, sgst: 3000, igst: 0 }];
  const fullNote = (over = {}) => note({ taxable: 100000, gst: 15000, cgst: 7500, sgst: 7500, total: 115000, originalBreakup: mixed, ...over });
  const build = (d) => buildGstr1Json(data(d), { orgGstin: ORG, fp: '122026' });

  it('splits a note against a mixed-rate invoice across that invoice\'s rates', () => {
    const items = build({ gstNotes: [fullNote()] }).cdnr[0].nt[0].itms.map(i => i.itm_det);
    expect(items).toEqual([
      { txval: 50000, rt: 18, iamt: 0, camt: 4500, samt: 4500, csamt: 0 },
      { txval: 50000, rt: 12, iamt: 0, camt: 3000, samt: 3000, csamt: 0 },
    ]);
  });

  it('takes a B2C note off the right rate rows', () => {
    const j = build({ gstr1: [sale({ clientGstin: '', gst_breakup: mixed, cgst: 7500, sgst: 7500, total: 115000 })], gstNotes: [fullNote({ partyGstin: '', registered: false })] });
    expect(j.b2cs.map(b => [b.rt, b.txval, b.camt])).toEqual([[18, 0, 0], [12, 0, 0]]);
  });

  it('reads a small note as the standard rate it is', () => {
    const rate = (taxable, gst) => build({ gstNotes: [note({ taxable, gst, cgst: gst / 2, sgst: gst / 2, total: taxable + gst })] }).cdnr[0].nt[0].itms[0].itm_det.rt;
    expect([rate(84.75, 15.25), rate(42.37, 7.63), rate(55.08, 9.92), rate(10000, 1800), rate(1000, 50)]).toEqual([18, 18, 18, 18, 5]);
  });

  it('reports a note whose GST fits no standard rate', () => {
    expect(findGstr1Issues(data({ gstNotes: [note()] }))).toEqual([]);
    expect(findGstr1Issues(data({ gstNotes: [fullNote()] }))).toEqual([]);
    expect(findGstr1Issues(data({ gstNotes: [note({ noteNo: 'CN-7', taxable: 100000, gst: 15000 })] }))).toEqual(['Credit note CN-7: GST of 15% of the taxable value is not a standard GST rate.']);
    expect(findGstr1Issues(data({ gstNotes: [note({ noteNo: 'CN-8', taxable: 0, gst: 900 })] }))[0]).toContain('CN-8');
  });
});

describe('GSTR-1 JSON: B2C Large limit', () => {
  const inter = (date, total) => sale({ date, clientGstin: '', placeOfSupply: '29', cgst: 0, sgst: 0, igst: 1, total, gst_breakup: null });
  const large = (date, total) => buildGstr1Json(data({ gstr1: [inter(date, total)] }), { orgGstin: ORG, fp: 'x' }).b2cl.length;

  it('is Rs 1 lakh from 1 August 2024 and Rs 2.5 lakh before', () => {
    expect([large('2026-12-10', 100000), large('2026-12-10', 100001), large('2024-07-31', 200000), large('2024-07-31', 250001), large('2024-08-01', 200000)]).toEqual([0, 1, 0, 1, 1]);
  });
});

describe('GSTR-3B JSON', () => {
  it('is stamped with the period it was asked for and carries the net figures', () => {
    const gstr3b = { outputTaxable: 90000, outputCgst: 8100, outputSgst: 8100, outputIgst: 0, inputCgst: 100, inputSgst: 100, inputIgst: 0 };
    const j = buildGstr3bJson(data({ gstr3b }), { orgGstin: ORG, fp: '122026' });
    expect(j.ret_period).toBe('122026');
    expect(j.sup_details.osup_det).toEqual({ txval: 90000, iamt: 0, camt: 8100, samt: 8100, csamt: 0 });
  });
});

describe('GSTR-1 and GSTR-3B agree', () => {
  it('output tax in GSTR-1 less its credit notes equals GSTR-3B', () => {
    const d = data({ gstNotes: [note()], gstr3b: { outputTaxable: 90000, outputCgst: 8100, outputSgst: 8100, outputIgst: 0 } });
    const g1 = buildGstr1Json(d, { orgGstin: ORG, fp: '122026' });
    const tax = (itms) => itms.reduce((s, i) => s + i.itm_det.camt + i.itm_det.samt + i.itm_det.iamt, 0);
    const invoices = g1.b2b.flatMap(b => b.inv).reduce((s, i) => s + tax(i.itms), 0);
    const notes = g1.cdnr.flatMap(c => c.nt).reduce((s, n) => s + tax(n.itms), 0);
    const g3 = buildGstr3bJson(d, { orgGstin: ORG, fp: '122026' }).sup_details.osup_det;
    expect(invoices - notes).toBe(g3.camt + g3.samt + g3.iamt);
  });
});
