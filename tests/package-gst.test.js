import { describe, it, expect } from 'vitest';
import { getPackageGstSummary, getProjectGrandTotal, getProjectGST } from '../src/utils/helpers.js';
import { buildAccountingSnapshot as clientSnap } from '../src/utils/accounting.js';
import ported from '../functions/books-digest.cjs';
import billing from '../functions/client-billing.cjs';
import { generateProformaInvoicePDF } from '../src/utils/pdf/projectPdf.js';
import { makeFixtures } from './helpers/pdfFixtures.js';
import { printedText } from './helpers/pdfLayout.js';

// A package price has ONE GST figure: the price split over the GST rates of the
// items and logistics underneath it, which is what the tax invoice is raised for.
// The flat "package GST %" applies only when there is nothing underneath.
const item = (amount, rate) => ({ id: `i${amount}`, item_name: 'Kit', qty: 1, rate: amount, days: 1, amount, gst_rate: rate, gst_amount: amount * rate / 100, total: amount * (1 + rate / 100) });
const mixed = {
  id: 'p1', project_name: 'Show', client_id: 'c1', status: 'Completed', end_date: '2026-05-20',
  package_cost: 100000, package_cost_gst: 18,
  items: [item(60000, 18)], logistics_costs: { transport: { amount: 40000, gst: 0 } },
};
const lump = { id: 'p2', project_name: 'Lump', client_id: 'c1', status: 'Completed', end_date: '2026-05-20', package_cost: 100000, package_cost_gst: 18, items: [] };

describe.each([['app', getPackageGstSummary], ['server copy', billing.getPackageGstSummary]])('getPackageGstSummary (%s)', (_, summary) => {
  it('splits a package over the GST rates underneath it', () => {
    const s = summary(mixed);
    expect(s.taxable).toBe(100000);
    expect(s.gst).toBe(10800);
    expect(s.total).toBe(110800);
    expect(s.slabs).toEqual([{ rate: 18, taxable: 60000, gst: 10800 }, { rate: 0, taxable: 40000, gst: 0 }]);
    expect(s.label).toBe('GST (rate-wise)');
  });

  it('uses the package GST % when nothing sits underneath', () => {
    const s = summary(lump);
    expect(s.gst).toBe(18000);
    expect(s.total).toBe(118000);
    expect(s.label).toBe('GST (18%)');
  });

  it('keeps a 0% package at 0%', () => {
    const s = summary({ ...lump, package_cost_gst: 0 });
    expect(s.gst).toBe(0);
    expect(s.total).toBe(100000);
    expect(s.label).toBe('GST (0%)');
  });

  it('is empty for a project without a package price', () => {
    expect(summary({ items: [item(1000, 18)] })).toEqual({ taxable: 0, gst: 0, total: 0, slabs: [], label: 'GST' });
    expect(summary(null)).toEqual({ taxable: 0, gst: 0, total: 0, slabs: [], label: 'GST' });
  });
});

it('agrees with the project grand total and GST shown elsewhere', () => {
  for (const p of [mixed, lump, { ...mixed, items: [item(33333.33, 5), item(1234.56, 28)] }]) {
    const s = getPackageGstSummary(p);
    expect(s.total).toBe(getProjectGrandTotal(p));
    expect(s.gst).toBe(getProjectGST(p));
  }
});

describe.each([['client engine', clientSnap], ['server copy', ported.buildAccountingSnapshot]])('books (%s)', (_, build) => {
  // Invoice number stamped on the project, no tax invoice document behind it.
  const stamped = (p) => ({ ...p, invoice_status: 'Invoiced', invoice_no: 'GST/26-27/001', invoice_date: '2026-05-21' });
  const bal = (snap, account) => { const row = snap.ledger.find((r) => r.account === account); return row ? row.balance : 0; };

  it('books a mixed-rate package at the invoice figure, not the flat package rate', () => {
    const s = build({ clients: [{ id: 'c1', name: 'Acme' }], projects: [stamped(mixed)], fyFilter: 'all' });
    expect(bal(s, 'Party: Acme')).toBe(110800);
    expect(bal(s, 'Output GST Payable')).toBe(-10800);
    expect(bal(s, 'Party: Acme')).toBe(getProjectGrandTotal(mixed));
  });

  it('still books a plain lump-sum package at its own GST %', () => {
    const s = build({ clients: [{ id: 'c1', name: 'Acme' }], projects: [stamped(lump)], fyFilter: 'all' });
    expect(bal(s, 'Party: Acme')).toBe(118000);
    expect(bal(s, 'Output GST Payable')).toBe(-18000);
  });
});

describe('proforma invoice PDF', () => {
  const print = async (project) => {
    const f = makeFixtures(false);
    const pi = { pi_no: 'PI/2026-27/0001', date: '2026-12-16', items_snapshot: project.items, logistics_snapshot: project.logistics_costs || {}, package_cost: project.package_cost, package_cost_gst: project.package_cost_gst };
    const out = await generateProformaInvoicePDF(pi, f.ctx({ selectedProject: { ...f.project, ...project } }));
    return printedText(out.doc);
  };

  it('prints the same total the tax invoice will carry', async () => {
    const text = await print(mixed);
    expect(text).toContain('1,10,800.00');
    expect(text).not.toContain('1,18,000.00');
    expect(text).toContain('GST (rate-wise)');
  });

  it('prints the flat rate for a plain lump sum', async () => {
    const text = await print(lump);
    expect(text).toContain('1,18,000.00');
    expect(text).toContain('GST (18%)');
  });
});
