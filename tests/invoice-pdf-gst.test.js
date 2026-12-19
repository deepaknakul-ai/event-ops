import { describe, it, expect } from 'vitest';
import { rebucketGstItem } from '../src/utils/pdf/taxInvoicePdf.js';
import { getProjectGSTBreakdown, round2 } from '../src/utils/helpers.js';

// The invoice PDFs (classic + Vyapar-style GST format) print per-line tax from
// getProjectGSTBreakdown, whose CGST/SGST-vs-IGST direction is inferred from
// GSTINs at PRINT time. When that inference disagreed with the STORED invoice
// direction, every line printed 0% / ₹0.00 tax — worst on the 0%/5% logistics
// charges (transport, accommodation, travel, food). rebucketGstItem forces each
// line's split into the invoice's stored direction, preserving the line's
// statutory rate and its total tax to the paise.

const project = {
  id: 'p1', client_id: 'c1', status: 'Completed',
  items: [
    { item_name: 'LED Wall', amount: 100000, gst_rate: 18, total: 118000 },
    { item_name: 'Projector', amount: 20000, gst_rate: 28, total: 25600 },
  ],
  logistics_costs: {
    transport: { amount: 15000, gst: 0 },          // exempt transport
    accommodation: { amount: 6000, gst: 12 },
    food: { lines: [{ amount: 4000, gst: 5 }, { amount: 1000, gst: 0 }] },
    travel: { amount: 2500, gst: 5 },
  },
};

const totalGstOf = (items) => round2(items.reduce((s, it) => s + (it.cgstAmt || 0) + (it.sgstAmt || 0) + (it.igstAmt || 0), 0));

describe('rebucketGstItem — split follows the STORED direction', () => {
  // Breakdown computed as INTRA (same-state GSTINs)…
  const intraItems = getProjectGSTBreakdown(project, '07AAA0000A1Z5', '07BBB0000B1Z5').items;
  // …and as INTER (different states).
  const interItems = getProjectGSTBreakdown(project, '07AAA0000A1Z5', '29BBB0000B1Z5').items;

  it('fixture sanity: both directions carry the same total tax', () => {
    expect(totalGstOf(intraItems)).toBeCloseTo(totalGstOf(interItems), 2);
    expect(totalGstOf(intraItems)).toBeGreaterThan(0);
  });

  it('intra-computed items forced to IGST: nothing prints as 0%', () => {
    const out = intraItems.map(it => rebucketGstItem(it, true));
    out.forEach((it, i) => {
      expect(it.cgstAmt).toBe(0);
      expect(it.sgstAmt).toBe(0);
      expect(it.igstRate).toBe(intraItems[i].gstRate); // the line's true rate survives
      expect(round2(it.igstAmt)).toBeCloseTo(round2((intraItems[i].cgstAmt || 0) + (intraItems[i].sgstAmt || 0)), 2);
    });
    expect(totalGstOf(out)).toBeCloseTo(totalGstOf(intraItems), 2);
  });

  it('inter-computed items forced to CGST+SGST: halves carry the tax, rate survives', () => {
    const out = interItems.map(it => rebucketGstItem(it, false));
    out.forEach((it, i) => {
      expect(it.igstAmt).toBe(0);
      expect(it.cgstRate).toBe(interItems[i].gstRate / 2);
      expect(it.sgstRate).toBe(interItems[i].gstRate / 2);
      expect(round2(it.cgstAmt + it.sgstAmt)).toBeCloseTo(round2(interItems[i].igstAmt || 0), 2);
    });
    expect(totalGstOf(out)).toBeCloseTo(totalGstOf(interItems), 2);
  });

  it('logistics lines keep their OWN statutory rates (the reported bug)', () => {
    const out = intraItems.map(it => rebucketGstItem(it, true));
    const find = (needle) => out.find(it => (it.description || '').toLowerCase().includes(needle));
    expect(find('transport').igstRate).toBe(0);       // exempt stays 0%, not blank/18
    expect(find('transport').igstAmt).toBe(0);
    expect(find('accommodation').igstRate).toBe(12);
    expect(round2(find('accommodation').igstAmt)).toBeCloseTo(720, 2);   // 6,000 × 12%
    expect(find('travel').igstRate).toBe(5);
    expect(round2(find('travel').igstAmt)).toBeCloseTo(125, 2);          // 2,500 × 5%
  });

  it('split food lines each keep their own rate (5% and 0%)', () => {
    const out = intraItems.map(it => rebucketGstItem(it, false));
    const foods = out.filter(it => (it.description || '').toLowerCase().includes('food'));
    const rates = foods.map(f => (f.cgstRate || 0) + (f.sgstRate || 0)).sort((a, b) => a - b);
    expect(rates).toEqual([0, 5]);
    const taxed = foods.find(f => (f.cgstRate || 0) + (f.sgstRate || 0) === 5);
    expect(round2(taxed.cgstAmt + taxed.sgstAmt)).toBeCloseTo(200, 2);   // 4,000 × 5%
  });

  it('odd-paise tax halves without losing a paisa (SGST absorbs the remainder)', () => {
    const it = { gstRate: 18, cgstAmt: 0, sgstAmt: 0, igstAmt: 100.01, taxable: 555.61, total: 655.62 };
    const out = rebucketGstItem(it, false);
    expect(round2(out.cgstAmt + out.sgstAmt)).toBe(100.01);
  });

  it('a line with no gstRate field falls back to rate 0 without NaN', () => {
    const out = rebucketGstItem({ cgstAmt: 9, sgstAmt: 9, igstAmt: 0 }, true);
    expect(out.igstRate).toBe(0);
    expect(out.igstAmt).toBe(18);
    expect(Number.isNaN(out.cgstRate)).toBe(false);
  });
});

// ── The PDF must show the figures the invoice STORED (what the books and GSTR-1 use) ──
import { fitItemsToInvoice, generateClassicInvoicePDF, generateGSTFormatInvoicePDF } from '../src/utils/pdf/taxInvoicePdf.js';
import { printedText } from './helpers/pdfLayout.js';
import { makeFixtures } from './helpers/pdfFixtures.js';

const line = (taxable, rate, extra = {}) => ({ description: 'Item', hsn: '998599', qty: 1, days: 1, rate: taxable, taxable, gstRate: rate, cgstRate: rate / 2, sgstRate: rate / 2, igstRate: 0, cgstAmt: taxable * rate / 200, sgstAmt: taxable * rate / 200, igstAmt: 0, total: taxable * (1 + rate / 100), ...extra });
const sumOf = (lines, key) => round2(lines.reduce((s, l) => s + (l[key] || 0), 0));

describe('fitItemsToInvoice', () => {
  // 1,00,000 @18% agreed at 1,10,000 including GST: this is what TaxInvoices saves.
  const agreed = { taxable: 93220.34, gst_amount: 16779.66, cgst_amount: 8389.83, sgst_amount: 8389.83, igst_amount: 0, final_amount: 110000, supply_type: 'CGST_SGST' };

  it('leaves the lines alone when the invoice equals its items', () => {
    const inv = { taxable: 100000, gst_amount: 18000, cgst_amount: 9000, sgst_amount: 9000, igst_amount: 0, final_amount: 118000 };
    const f = fitItemsToInvoice(inv, [line(100000, 18)], false);
    expect(f.adjusted).toBe(false);
    expect(f.lines[0]).toMatchObject({ taxable: 100000, cgstAmt: 9000, sgstAmt: 9000, total: 118000 });
    expect(f.totals).toEqual({ taxable: 100000, cgst: 9000, sgst: 9000, igst: 0, gst: 18000, total: 118000 });
  });

  it('scales the lines to an agreed amount so they add up to the stored figures', () => {
    const f = fitItemsToInvoice(agreed, [line(60000, 18), line(40000, 18)], false);
    expect(f.adjusted).toBe(true);
    expect(sumOf(f.lines, 'taxable')).toBe(93220.34);
    expect(sumOf(f.lines, 'cgstAmt')).toBe(8389.83);
    expect(sumOf(f.lines, 'sgstAmt')).toBe(8389.83);
    expect(sumOf(f.lines, 'total')).toBe(110000);
    expect(f.totals).toEqual({ taxable: 93220.34, cgst: 8389.83, sgst: 8389.83, igst: 0, gst: 16779.66, total: 110000 });
    f.lines.forEach(l => expect(round2(l.taxable + l.cgstAmt + l.sgstAmt + l.igstAmt)).toBe(l.total));
  });

  it('keeps IGST invoices on the IGST head', () => {
    const inv = { taxable: 93220.34, gst_amount: 16779.66, cgst_amount: 0, sgst_amount: 0, igst_amount: 16779.66, final_amount: 110000 };
    const f = fitItemsToInvoice(inv, [line(100000, 18)], true);
    expect(f.lines[0]).toMatchObject({ taxable: 93220.34, igstAmt: 16779.66, cgstAmt: 0, sgstAmt: 0 });
  });

  it('shows reimbursables put on the invoice as their own line, with items at their own value', () => {
    // 1,00,000 @18% plus 8,000 reimbursables: stored at 1,26,000, scaled by 126000/118000.
    const inv = { taxable: 106779.66, gst_amount: 19220.34, cgst_amount: 9610.17, sgst_amount: 9610.17, igst_amount: 0, final_amount: 126000, reimbursables_included: true, reimbursable_amount: 8000 };
    const f = fitItemsToInvoice(inv, [line(100000, 18)], false);
    expect(f.adjusted).toBe(false);
    expect(f.lines[0]).toMatchObject({ taxable: 100000, total: 118000 });
    expect(f.lines[1]).toMatchObject({ description: 'Client reimbursable expenses', taxable: 6779.66, total: 8000 });
    expect(sumOf(f.lines, 'total')).toBe(126000);
    expect(sumOf(f.lines, 'cgstAmt')).toBe(9610.17);
  });

  it('falls back to the item figures for an old invoice with nothing stored', () => {
    const f = fitItemsToInvoice({ final_amount: 110000 }, [line(100000, 18)], false);
    expect(f.fromItems).toBe(true);
    expect(f.totals).toMatchObject({ taxable: 100000, gst: 18000, total: 118000 });
  });
});

describe('tax invoice PDF with an agreed final amount', () => {
  const build = () => {
    const f = makeFixtures(false);
    f.project.items = [f.project.items[0]]; // 48 x 450 x 3 = 64,800 @18% = 76,464
    const invoice = { ...f.invoice, taxable: 59322.03, gst_amount: 10677.97, cgst_amount: 5338.99, sgst_amount: 5338.98, final_amount: 70000, gst_breakup: [{ rate: 18, taxable: 59322.03, cgst: 5338.99, sgst: 5338.98, igst: 0 }] };
    return { f, invoice };
  };

  it('classic format prints the stored taxable value and GST, with no separate adjustment', async () => {
    const { f, invoice } = build();
    const t = printedText((await generateClassicInvoicePDF(invoice, f.ctx())).doc);
    expect(t).toContain('Rs. 59,322.03');
    expect(t).toContain('Rs. 5,338.99');
    expect(t).toContain('Rs. 5,338.98');
    expect(t).toContain('Rs. 70,000.00');
    expect(t).not.toContain('Rs. 64,800.00');
    expect(t).not.toContain('Adjustment');
    expect(t).toContain('agreed invoice amount');
  });

  it('GST format prints the same GST in the item table as in the tax table', async () => {
    const { f, invoice } = build();
    const t = printedText((await generateGSTFormatInvoicePDF(invoice, f.ctx())).doc);
    expect(t).toContain('Rs. 10,677.97');
    expect(t).not.toContain('Rs. 11,664.00'); // 18% of the un-adjusted 64,800
    expect(t).toContain('agreed invoice amount');
    expect(t).not.toContain('Adjustment');
  });
});

describe('GST format: balance when a payment is linked to the invoice', () => {
  const balances = async (payment) => {
    const f = makeFixtures(false);
    const t = printedText((await generateGSTFormatInvoicePDF(f.invoice, f.ctx({ payments: [payment], taxInvoices: [f.invoice] }))).doc).split('\n');
    const after = (label) => t[t.indexOf(label) + 1];
    return { received: after('Received'), balance: after('Balance'), current: after('Current Balance') };
  };

  it('counts an online payment against the invoice once, not twice', async () => {
    expect(await balances({ client_id: 'c1', amount: 114174, invoice_id: 'inv1' })).toEqual({ received: 'Rs. 1,14,174.00', balance: 'Rs. 0.00', current: 'Rs. 0.00' });
  });

  it('still nets a payment that is not linked to any invoice', async () => {
    expect(await balances({ client_id: 'c1', amount: 114174 })).toEqual({ received: 'Rs. 0.00', balance: 'Rs. 1,14,174.00', current: 'Rs. 0.00' });
  });
});

describe('fitItemsToInvoice — cases found in review', () => {
  const zero = (taxable) => line(taxable, 0);
  const stored18 = { taxable: 100000, gst_amount: 18000, cgst_amount: 9000, sgst_amount: 9000, igst_amount: 0, final_amount: 118000 };

  it('never puts GST on a 0% line', () => {
    // 60,000 @18% + 40,000 @0% agreed at 1,00,000 including GST.
    const inv = { taxable: 90252.71, gst_amount: 9747.29, cgst_amount: 4873.65, sgst_amount: 4873.64, igst_amount: 0, final_amount: 100000 };
    const f = fitItemsToInvoice(inv, [line(60000, 18), zero(40000)], false);
    expect(f.lines[1]).toMatchObject({ cgstAmt: 0, sgstAmt: 0, igstAmt: 0 });
    expect(f.lines[1].total).toBe(f.lines[1].taxable);
    expect(sumOf(f.lines, 'taxable')).toBe(90252.71);
    expect(sumOf(f.lines, 'cgstAmt')).toBe(4873.65);
    expect(sumOf(f.lines, 'sgstAmt')).toBe(4873.64);
    f.lines.forEach(l => { expect(l.cgstAmt).toBeGreaterThanOrEqual(0); expect(l.sgstAmt).toBeGreaterThanOrEqual(0); });
  });

  it('does not rewrite the lines when the project was changed after the invoice was issued', () => {
    // Invoiced 1,00,000 @18%; a 10,000 transport line at 0% was added to the project later.
    const f = fitItemsToInvoice(stored18, [line(100000, 18), zero(10000)], false);
    expect(f.changedSinceIssue).toBe(true);
    expect(f.lines.map(l => l.taxable)).toEqual([100000, 10000]);
    expect(f.lines[1].cgstAmt).toBe(0);
    expect(f.totals).toMatchObject({ taxable: 100000, gst: 18000, total: 118000 });
  });

  it('prints reimbursables at the invoice\'s own GST rates', () => {
    // 60,000 @18% + 40,000 @0% + 8,000 reimbursables: saved scaled by 118800/110800.
    const inv = { taxable: 107220.22, gst_amount: 11579.78, cgst_amount: 5789.89, sgst_amount: 5789.89, igst_amount: 0, final_amount: 118800, reimbursables_included: true, reimbursable_amount: 8000 };
    const f = fitItemsToInvoice(inv, [line(60000, 18), zero(40000)], false);
    expect(f.lines.map(l => [l.description, l.gstRate, l.taxable])).toEqual([
      ['Item', 18, 60000], ['Item', 0, 40000],
      ['Client reimbursable expenses', 18, 4332.13], ['Client reimbursable expenses', 0, 2888.09],
    ]);
    expect(f.lines[2].cgstRate).toBe(9);
    expect(sumOf(f.lines, 'total')).toBe(118800);
    expect(sumOf(f.lines, 'cgstAmt')).toBe(5789.89);
  });

  it('prints only the stored totals when the projects of the invoice are gone', () => {
    const inv = { ...stored18, final_amount: 126000, taxable: 106779.66, gst_amount: 19220.34, cgst_amount: 9610.17, sgst_amount: 9610.17, reimbursables_included: true, reimbursable_amount: 8000 };
    const f = fitItemsToInvoice(inv, [], false);
    expect(f.lines).toEqual([]);
    expect(f.totals.total).toBe(126000);
  });
});

describe('tax invoice PDF for a project changed after the invoice was issued', () => {
  it('prints the lines as they are and says the totals are as invoiced', async () => {
    const f = makeFixtures(false);
    const invoice = { ...f.invoice, taxable: 50000, gst_amount: 9000, cgst_amount: 4500, sgst_amount: 4500, final_amount: 59000, gst_breakup: [{ rate: 18, taxable: 50000, cgst: 4500, sgst: 4500, igst: 0 }] };
    for (const make of [generateClassicInvoicePDF, generateGSTFormatInvoicePDF]) {
      const t = printedText((await make(invoice, f.ctx())).doc);
      expect(t).toContain('changed since this invoice was issued');
      expect(t).toContain('Rs. 59,000.00');
      expect(t).not.toContain('agreed invoice amount');
    }
  });
});
