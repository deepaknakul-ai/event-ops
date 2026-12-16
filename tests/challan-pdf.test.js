import { describe, it, expect, vi } from 'vitest';
import { printChallanPDF, generateProformaInvoicePDF, buildEWayBillData } from '../src/utils/pdf/projectPdf.js';

const org = {
  name: 'Test Rentals', address: 'Delhi', gstin: '07AAA0000A1Z5',
  bank_accounts: [
    { id: 'b1', bank_name: 'First Bank', account_name: 'Test Rentals', account_no: '111', ifsc: 'FRST0000001' },
    { id: 'b2', bank_name: 'Second Bank', account_name: 'Test Rentals', account_no: '222333', ifsc: 'SCND0000002', upi_id: 'test@upi' },
  ],
  default_bank_id: 'b2',
};
const speakers = { id: 'a1', item_id: 'i1', item_name: 'Speaker', qty: 10, rate: 500, days: 2, gst_rate: 18, amount: 10000, gst_amount: 1800, total: 11800 };
const carpet = { id: 'a2', item_id: 'i2', item_name: 'Carpet', qty: 4, rate: 250, days: 1, gst_rate: 5, amount: 1000, gst_amount: 50, total: 1050 };
const project = { id: 'p1', project_name: 'Expo', venue: 'Hall 1', client_id: 'c1', items: [speakers, carpet] };
const clients = [{ id: 'c1', name: 'Acme', address: 'Delhi', gstin: '07BBB0000B1Z5' }];
const inventory = [{ id: 'i1', hsn_code: '8518' }, { id: 'i2', hsn_code: '5703' }];

const challan = (over = {}) => ({
  id: 'ch1', challan_no: '2026-27/0001', type: 'delivery', date: '2026-12-16',
  transport: { mode: 'Road', dispatch_address: 'Gate 4' },
  items: [{ ...speakers, qty: 4, returnable: true }, { ...carpet, returnable: false }], ...over,
});
const textOf = (doc) => [...doc.output().matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m => m[1].replace(/\\([()\\])/g, '$1')).join('\n');
const render = async (c, ctx = {}) => {
  const out = await printChallanPDF(c, { getOrgSettings: async () => org, clients, selectedProject: project, inventory, canViewAmounts: true, deliver: true, ...ctx });
  return textOf(out.doc);
};

describe('challan PDF', () => {
  it('prints GST for each item and a total for each GST rate', async () => {
    const t = await render(challan());
    expect(t).toContain('GST %');
    expect(t).toContain('18%');
    expect(t).toContain('5%');
    expect(t).toContain('CGST');
    expect(t).toContain('4,000.00'); // 4 of 10 sent
    expect(t).toContain('360.00');   // CGST 9% of 4,000
    expect(t).not.toContain('10,000.00');
    expect(t).toContain('5,770.00'); // 4,720 + 1,050
  });

  it('prints IGST for a client in another state', async () => {
    const t = await render(challan(), { clients: [{ ...clients[0], gstin: '29BBB0000B1Z5' }] });
    expect(t).toContain('IGST');
    expect(t).not.toContain('CGST');
  });

  it('prints the entered total instead of the item prices', async () => {
    const t = await render(challan(), { selectedProject: { ...project, challan_values: { ch1: { override: 2500, reason: '' } } } });
    expect(t).toContain('2,500.00');
    expect(t).not.toContain('4,000.00');
  });

  it('marks each item and words the declaration to match', async () => {
    const t = await render(challan());
    expect(t).toContain('Returnable (on rent)');
    expect(t).toContain('Not returnable');
    expect(t).toContain('Items marked "Returnable" will be returned');
  });

  it('does not promise a return when nothing is returnable', async () => {
    const t = await render(challan({ items: [{ ...carpet, returnable: false }] }));
    expect(t).not.toMatch(/will be returned to the consignor/);
  });

  it('hides every amount from staff who may not see prices', async () => {
    const t = await render(challan(), { canViewAmounts: false });
    expect(t).not.toContain('GST %');
    expect(t).not.toContain('4,000.00');
    expect(t).toContain('Speaker');
  });

  it('prints the dispatch address saved on the challan', async () => {
    expect(await render(challan())).toContain('Dispatch To: Gate 4');
  });
});

describe('e-way bill data', () => {
  it('carries the same values and GST rates as the challan', () => {
    const d = buildEWayBillData({ org, client: clients[0], project, items: challan().items, transport: { mode: 'Road' }, inventory });
    expect(d.itemList[0]).toMatchObject({ quantity: 4, taxableAmount: 4000, cgstRate: 9, sgstRate: 9, igstRate: 0 });
  });

  it('sends Train (the name used in the form) as rail transport', () => {
    const mode = (m) => buildEWayBillData({ org, client: clients[0], project, items: challan().items, transport: { mode: m }, inventory }).transMode;
    expect([mode('Road'), mode('Train'), mode('Air')]).toEqual([1, 2, 3]);
  });
});

describe('proforma invoice bank details', () => {
  const pi = { pi_no: 'PI/2026-27/0001', date: '2026-12-16', items_snapshot: [speakers], logistics_snapshot: {} };
  const ctx = (o, addToast = vi.fn()) => ({ canManageProjectInvoices: true, addToast, getOrgSettings: async () => o, clients, selectedProject: project, deliver: true });

  it('prints the default bank account', async () => {
    const t = textOf((await generateProformaInvoicePDF(pi, ctx(org))).doc);
    expect(t).toContain('Second Bank');
    expect(t).toContain('222333');
    expect(t).toContain('SCND0000002');
    expect(t).toContain('test@upi');
  });

  it('tells the user when no bank account is saved', async () => {
    const addToast = vi.fn();
    await generateProformaInvoicePDF(pi, ctx({ ...org, bank_accounts: [] }, addToast));
    expect(addToast).toHaveBeenCalledWith(expect.stringContaining('No bank account'), 'info');
  });
});
