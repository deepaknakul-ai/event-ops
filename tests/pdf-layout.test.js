import { describe, it, expect, vi } from 'vitest';
import jsPDF from 'jspdf';
import { findLayoutFaults, printedText } from './helpers/pdfLayout.js';
import { makeFixtures, ORG_GSTIN, CLIENT_GSTIN } from './helpers/pdfFixtures.js';
import { generateQuotationPDF, generateTaxInvoicePDF, generateProformaInvoicePDF, generateFinalReportPDF, generateManagementReportPDF, printChallanPDF } from '../src/utils/pdf/projectPdf.js';
import { generateClassicInvoicePDF, generateGSTFormatInvoicePDF } from '../src/utils/pdf/taxInvoicePdf.js';
import { generateClientManagementReportPDF } from '../src/utils/pdf/clientPdf.js';
import { generatePurchaseOrderPDF, generateVendorAllocationPDF } from '../src/utils/pdf/purchaseOrderPdf.js';
import { getProjectGSTBreakdown } from '../src/utils/helpers.js';

const TOTALS = { equipment: 97000, logistics: 0, outsourcing: 0, direct_expense: 0, reimbursable: 0, gst_output: 17174, gst_input: 0, gst_payable: 17174, total_revenue: 114174, total_cost: 0, total_client_payable: 114174, package_cost: 0, use_package_cost: false };
const challan = (f, type) => ({ id: 'ch1', challan_no: '2026-27/0001', type, date: '2026-12-19', items: f.project.items, transport: { mode: 'Road', vehicle_no: 'DL 01 AB 1234', driver_name: f.client.name, driver_mobile: '9800000000', eway_bill: '123456789012', dispatch_address: f.project.venue } });
const proforma = (f) => ({ pi_no: 'PI/2026-27/0001', date: '2026-12-16', items_snapshot: f.project.items, logistics_snapshot: {}, notes: f.project.invoice_remarks });

// Documents that name both the biller and the client.
const BILLING = {
  'delivery challan': (f, c) => printChallanPDF(challan(f, 'delivery'), f.ctx(c)),
  'delivery challan without prices': (f, c) => printChallanPDF(challan(f, 'delivery'), f.ctx({ canViewAmounts: false, ...c })),
  'return challan': (f, c) => printChallanPDF(challan(f, 'return'), f.ctx(c)),
  'proforma invoice': (f, c) => generateProformaInvoicePDF(proforma(f), f.ctx(c)),
  quotation: (f, c) => generateQuotationPDF(f.ctx({ calculateProjectTotals: () => TOTALS, stateName: (s) => s, getProjectSalesGST: (p) => getProjectGSTBreakdown(p, ORG_GSTIN, CLIENT_GSTIN), ...c })),
  'project tax invoice': (f, c) => generateTaxInvoicePDF(f.ctx(c)),
  'classic tax invoice': (f, c) => generateClassicInvoicePDF(f.invoice, f.ctx(c)),
  'GST format tax invoice': (f, c) => generateGSTFormatInvoicePDF(f.invoice, f.ctx(c)),
};
const purchaseOrder = (f) => ({ id: 'po1', vendor_id: 'c1', po_no: 'PO/2026-27/0001', date: '2026-12-16', subject: f.project.project_name, items: f.project.items.map((i) => ({ ...i, gst: i.gst_rate, tax_amount: i.total })), gst_amount: 17174, subtotal: 97000, amount: 114174, terms: 'As agreed.' });
const VENDOR = {
  'purchase order': (f, c) => generatePurchaseOrderPDF(purchaseOrder(f), f.ctx(c)),
  'vendor allocation summary': (f, c) => generateVendorAllocationPDF(f.ctx({ showAmounts: true, groups: [{ id: 'c1', name: f.client.name, items: f.project.items, totalBase: 97000, totalGst: 17174, totalAmount: 114174 }], ...c })),
};
const REPORTS = {
  'final project report': (f) => generateFinalReportPDF(f.ctx({ calculateProjectTotals: () => TOTALS, outsourcingRows: [], expenseDateRows: [], expenseByEmployeeCategory: [] })),
  'project management report': (f) => generateManagementReportPDF(f.ctx({ calculateProjectTotals: () => TOTALS, outsourcingRows: [], expenseByEmployeeCategory: [], timeLogs: [], employees: [], lifecycle: null })),
  'client management report': (f) => generateClientManagementReportPDF(f.ctx({ dashData: { rootClient: f.client, clientProjects: [f.project], completed: [f.project] } })),
};

describe('the layout checker itself', () => {
  it('finds text over text, over a box edge and off the page', () => {
    const doc = new jsPDF();
    doc.text('First line', 20, 20); doc.text('On top', 22, 21);
    doc.rect(20, 40, 30, 10); doc.text('Wider than its box by far', 22, 46);
    doc.text('Far right', 200, 80);
    const faults = findLayoutFaults(doc).join('\n');
    expect(faults).toContain('"First line" over "On top"');
    expect(faults).toContain('"Wider than its box by far" crosses a line');
    expect(faults).toContain('"Far right" runs off the page');
  });

  it('accepts text with normal line spacing inside a box', () => {
    const doc = new jsPDF();
    doc.setFontSize(8); doc.rect(20, 20, 60, 12); doc.text('One', 22, 25); doc.text('Two', 22, 29);
    expect(findLayoutFaults(doc)).toEqual([]);
  });
});

describe.each([['normal', false], ['very long', true]])('with %s names and addresses', (_, long) => {
  it.each(Object.entries({ ...BILLING, ...VENDOR, ...REPORTS }))('%s has no overlapping or cut-off text', async (__, make) => {
    const { doc } = await make(makeFixtures(long));
    expect(findLayoutFaults(doc)).toEqual([]);
  });

  it.each(Object.entries({ ...BILLING, ...VENDOR }))('%s prints both GSTINs', async (__, make) => {
    const text = printedText((await make(makeFixtures(long))).doc);
    expect(text).toContain(`GSTIN: ${ORG_GSTIN}`);
    expect(text).toContain(`GSTIN: ${CLIENT_GSTIN}`);
  });
});

describe('with an item list longer than one page', () => {
  it.each(Object.entries(BILLING))('%s has no overlapping or cut-off text', async (_, make) => {
    const f = makeFixtures(true);
    const items = Array.from({ length: 45 }, (__, i) => ({ ...f.project.items[i % 3], id: `x${i}` }));
    const project = { ...f.project, items };
    const { doc } = await make({ ...f, project }, { selectedProject: project, projects: [project] });
    expect(doc.internal.getNumberOfPages()).toBeGreaterThan(1);
    expect(findLayoutFaults(doc)).toEqual([]);
  });
});

it.each(['proforma invoice', 'quotation'])('%s keeps each amount on one line', async (name) => {
  const text = printedText((await BILLING[name](makeFixtures(true))).doc).split('\n');
  expect(text).toContain('Rs. 76,464.00');
  expect(text).not.toContain('Rs.');
});

describe('GSTIN line', () => {
  it.each(Object.entries(BILLING))('%s keeps the line when a GSTIN is missing', async (_, make) => {
    const f = makeFixtures(false);
    const text = printedText((await make(f, { getOrgSettings: async () => ({ ...f.org, gstin: '' }), clients: [{ ...f.client, gstin: '' }] })).doc);
    expect(text.match(/GSTIN: Not provided/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('comes from the company picked on the project, not only the main client', async () => {
    const f = makeFixtures(false);
    const selectedProject = { ...f.project, party_company_gstin: '29CCCCC0000C1Z1', party_company_name: 'Acme South', party_company_address: 'Bengaluru' };
    for (const name of ['proforma invoice', 'quotation', 'project tax invoice', 'delivery challan']) {
      const text = printedText((await BILLING[name](f, { selectedProject })).doc);
      expect(text, name).toContain('GSTIN: 29CCCCC0000C1Z1');
      expect(text, name).toContain('Acme South');
    }
  });

  it('tells the user which GSTIN is missing on a proforma', async () => {
    const f = makeFixtures(false); const addToast = vi.fn();
    await BILLING['proforma invoice'](f, { addToast, clients: [{ ...f.client, gstin: '' }] });
    expect(addToast).toHaveBeenCalledWith(expect.stringMatching(/client.*GSTIN/i), 'info');
  });
});

describe('bank details on tax invoices', () => {
  it.each(['project tax invoice', 'classic tax invoice', 'GST format tax invoice'])('%s prints the account number', async (name) => {
    expect(printedText((await BILLING[name](makeFixtures(false))).doc)).toContain('000123456789');
  });

  it('a saved classic invoice keeps its issue-time company details and still has bank details and terms', async () => {
    const f = makeFixtures(false);
    const invoice = { ...f.invoice, org_snapshot: { name: 'Old Company Name', gstin: ORG_GSTIN, address: 'Old address' } };
    const text = printedText((await generateClassicInvoicePDF(invoice, f.ctx())).doc);
    expect(text).toContain('Old Company Name');
    expect(text).not.toContain('Test Rentals');
    expect(text).toContain('000123456789');
    expect(text).toContain('Interest at 18%');
  });
});
