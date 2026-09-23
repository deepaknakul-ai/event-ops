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
