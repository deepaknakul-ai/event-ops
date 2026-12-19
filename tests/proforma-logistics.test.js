import { describe, it, expect } from 'vitest';
import { generateProformaInvoicePDF } from '../src/utils/pdf/projectPdf.js';
import { getProjectGrandTotal } from '../src/utils/helpers.js';
import { invoiceForProjectPdf } from '../src/utils/projectInvoiceLink.js';
import { makeFixtures } from './helpers/pdfFixtures.js';
import { printedText } from './helpers/pdfLayout.js';

// Transport and other logistics can be entered as several lines. The proforma
// read only the old single-amount field, so those lines were left off and the
// client was asked for too little.
const item = { id: 'i1', item_id: 'i1', item_name: 'Speaker', qty: 1, rate: 10000, days: 1, gst_rate: 18, amount: 10000, gst_amount: 1800, total: 11800 };
const print = async (logistics) => {
  const f = makeFixtures(false);
  const pi = { pi_no: 'PI/2026-27/0001', date: '2026-12-16', items_snapshot: [item], logistics_snapshot: logistics };
  const out = await generateProformaInvoicePDF(pi, f.ctx({ selectedProject: { ...f.project, items: [item], logistics_costs: logistics } }));
  return printedText(out.doc);
};

describe('proforma invoice: logistics', () => {
  it('prints logistics entered as split lines, and the full total', async () => {
    const logistics = { transport: { lines: [{ id: 'l1', description: 'Truck to venue', amount: 8000, gst: 18 }, { id: 'l2', description: 'Return trip', amount: 4000, gst: 18 }] } };
    expect(getProjectGrandTotal({ items: [item], logistics_costs: logistics })).toBe(25960);
    const text = await print(logistics);
    expect(text).toContain('Truck to venue');
    expect(text).toContain('Return trip');
    expect(text).toContain('25,960.00');
    expect(text).toContain('22,000.00'); // subtotal 10,000 + 12,000
    expect(text).toContain('3,960.00'); // GST
  });

  it('uses the split lines, not the old amount kept beside them', async () => {
    // A record split from an old single amount keeps amount/gst next to its lines.
    const logistics = { transport: { amount: 5000, gst: 18, lines: [{ id: 'l1', description: 'Truck', amount: 6000, gst: 18 }, { id: 'l2', description: 'Loader', amount: 3000, gst: 18 }] } };
    const text = await print(logistics);
    expect(text).toContain('22,420.00'); // 11,800 + 9,000 * 1.18
    expect(text).not.toContain('17,700.00');
  });

  it('still prints logistics entered the old way, as one amount', async () => {
    const text = await print({ transport: { amount: 5000, gst: 18 } });
    expect(text).toContain('17,700.00');
    expect(text).toContain('Transport');
  });

  it('keeps a 0% line at 0%', async () => {
    const text = await print({ transport: { lines: [{ id: 'l1', description: 'Exempt haulage', amount: 2000, gst: 0 }] } });
    expect(text).toContain('13,800.00');
    expect(text).toContain('0%');
  });
});

describe('invoiceForProjectPdf', () => {
  const inv = { id: 'inv1', invoice_no: 'INV-1', status: 'Active', project_ids: ['p1'], final_amount: 110000 };
  const project = { id: 'p1', invoice_no: 'INV-1', tax_invoice_id: 'inv1' };

  it('gives the stored tax invoice, so the project page prints the same document', () => {
    expect(invoiceForProjectPdf(project, [inv])).toEqual({ invoice: inv, blocked: '' });
  });

  it('refuses to print a look-alike when the linked invoice is not available', () => {
    const out = invoiceForProjectPdf(project, []);
    expect(out.invoice).toBeNull();
    expect(out.blocked).toMatch(/Tax Invoices page/);
  });

  it('refuses when the linked invoice has been cancelled', () => {
    expect(invoiceForProjectPdf(project, [{ ...inv, status: 'Cancelled' }]).blocked).toMatch(/cancelled/i);
  });

  it('leaves a project that was only marked invoiced by hand to the project print', () => {
    expect(invoiceForProjectPdf({ id: 'p2', invoice_no: 'OLD/7', tax_invoice_id: '' }, [inv])).toEqual({ invoice: null, blocked: '' });
  });
});
