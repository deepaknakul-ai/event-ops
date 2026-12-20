import { describe, it, expect } from 'vitest';
import { buildGstReturnData, poInvoicesNotice } from '../src/utils/gstReturnData.js';
import { dateRangeFilter, gstMonthlyRows, gstRatewiseRows, itcRegisterRows } from '../src/utils/gstReportViews.js';
import { buildAccountingSnapshot } from '../src/utils/accounting.js';

// Audit finding 30 (and the rest of 16): net GST for one period was worked out
// four different ways. The GST tab in Accounting is what gets filed, so every
// GST view on the Reports page is now built from the SAME data as that tab:
//   - output GST comes from tax invoices raised (less credit notes);
//   - input GST comes from vendor invoices entered (less debit notes);
//   - a purchase order the vendor has not invoiced gives no input credit
//     (owner's rule 4), and delivered work not yet invoiced gives no output GST.
const ORG = '07AAAAA0000A1Z5';
const VENDOR_DELHI = '07VVVVV0000V1Z1';
const VENDOR_UP = '09UUUUU0000U1Z9';

const clients = [
  { id: 'c1', name: 'Acme', gstin: '07BBBBB0000B1Z3' },
  { id: 'v1', name: 'VendorCo', gstin: VENDOR_DELHI },
  { id: 'v2', name: 'FarVendor', gstin: VENDOR_UP },
];
const item = (amount, rate = 18) => ({ id: `i${amount}`, amount, gst_rate: rate, gst_amount: amount * rate / 100, total: amount * (1 + rate / 100) });
const sale = (over = {}) => ({ id: 'ti1', invoice_no: 'SI-1', invoice_date: '2026-06-10', client_id: 'c1', client_name: 'Acme', taxable: 100000, gst_amount: 18000, cgst_amount: 9000, sgst_amount: 9000, final_amount: 118000, status: 'Active', supply_type: 'CGST_SGST', project_ids: ['p1'], ...over });
const bill = (over = {}) => ({ id: 'pi1', pi_no: 'PI-1', invoice_ref: 'V/77', invoice_date: '2026-06-15', vendor_id: 'v1', vendor_name: 'VendorCo', amount: 20000, gst_amount: 3600, status: 'Verified', include_in_ledger: false, ...over });
const order = (over = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'VendorCo', status: 'Approved', date: '2026-06-18', subtotal: 30000, gst_amount: 5400, amount: 35400, ...over });

// The audit's own example for June.
const invoiced = { id: 'p1', project_name: 'Show 1', client_id: 'c1', status: 'Completed', end_date: '2026-06-08', invoice_status: 'Invoiced', invoice_no: 'SI-1', tax_invoice_id: 'ti1', items: [item(100000)] };
const unbilled = { id: 'p2', project_name: 'Show 2', client_id: 'c1', status: 'Completed', end_date: '2026-06-20', invoice_status: 'Not Invoiced', items: [item(50000)], purchase_orders: [order()] };
const june = { clients, projects: [invoiced, unbilled], taxInvoices: [sale()], purchaseInvoices: [bill()], manualJournalEntries: [], orgGstin: ORG };

const build = (over = {}, range = ['2026-06-01', '2026-06-30']) => buildGstReturnData({ ...june, ...over, inPeriod: dateRangeFilter(...range) });
const totalOf = (rows) => rows.find((r) => r._isTotal);
const body = (rows) => rows.filter((r) => !r._isTotal);

describe('date range', () => {
  it('keeps the first and last day, and everything when no dates are chosen', () => {
    const f = dateRangeFilter('2026-06-01', '2026-06-30');
    expect(['2026-05-31', '2026-06-01', '2026-06-30', '2026-06-30T18:40:00.000Z', '2026-07-01'].map(f)).toEqual([false, true, true, true, false]);
    expect(dateRangeFilter('', '')('2019-01-01')).toBe(true);
    expect(dateRangeFilter('2026-06-01', '')('2030-01-01')).toBe(true);
    expect(dateRangeFilter('', '2026-06-30')('2026-07-01')).toBe(false);
    expect(dateRangeFilter('', '')('')).toBe(false); // a record with no date is in no period
  });
});

describe('the figures that are filed', () => {
  it('June: output 18,000 less input 3,600 = 14,400', () => {
    const d = build();
    expect(d.gstr3b.outputTotal).toBe(18000);
    expect(d.gstr3b.inputTotal).toBe(3600);
    expect(d.gstr3b.netPayable).toBe(14400);
  });

  it('a vendor invoice the books leave out gives no credit either (draft, voided, rejected, cancelled)', () => {
    const others = ['Draft', 'Voided', 'Rejected', 'Cancelled'].map((status, i) => bill({ id: `x${i}`, pi_no: `PI-X${i}`, status }));
    expect(build({ purchaseInvoices: [bill(), ...others] }).gstr3b.inputTotal).toBe(3600);
  });

  it('agrees with the books for the same month', () => {
    const d = build();
    const snap = buildAccountingSnapshot({ clients, projects: june.projects, taxInvoices: june.taxInvoices, purchaseInvoices: june.purchaseInvoices, fyFilter: '2026-27' });
    expect(snap.balanceSheet.assets.inputGstCredit).toBe(d.gstr3b.inputTotal);
    expect(snap.balanceSheet.liabilities.gstPayableGross).toBe(d.gstr3b.outputTotal);
  });

  it('lists vendor invoices kept on a purchase order the old way, which the return does not hold', () => {
    const old = order({ id: 'po2', po_no: 'PO-2', vendor_invoice: { invoice_no: 'V/90', invoice_date: '2026-06-22', status: 'Verified', base_amount: 10000, gst_amount: 1800, total_amount: 11800 } });
    const d = build({ projects: [invoiced, { ...unbilled, purchase_orders: [order(), old] }] });
    expect(d.gstr3b.inputTotal).toBe(3600); // the filed figure does not move
    expect(d.poInvoicesNotInReturn).toEqual([{ poNo: 'PO-2', invoiceNo: 'V/90', date: '2026-06-22', vendorName: 'VendorCo', projectName: 'Show 2', taxable: 10000, gst: 1800 }]);
  });

  it('does not list one that is outside the period, not accepted, cancelled or already entered as a purchase invoice', () => {
    const vi = (over) => ({ invoice_no: 'V/90', invoice_date: '2026-06-22', status: 'Verified', base_amount: 10000, gst_amount: 1800, total_amount: 11800, ...over });
    const pos = [
      order({ id: 'a', po_no: 'PO-A', vendor_invoice: vi({ invoice_date: '2026-07-02' }) }),
      order({ id: 'b', po_no: 'PO-B', vendor_invoice: vi({ status: 'Pending' }) }),
      order({ id: 'c', po_no: 'PO-C', status: 'Cancelled', vendor_invoice: vi() }),
      order({ id: 'd', po_no: 'PO-D', vendor_invoice: vi() }),
    ];
    const d = build({ projects: [{ ...unbilled, purchase_orders: pos }], purchaseInvoices: [bill({ linked_po_id: 'd' })] });
    expect(d.poInvoicesNotInReturn).toEqual([]);
  });
});

describe('Reports > GST Report (monthly)', () => {
  it('June net is the filed 14,400: no purchase-order GST, and the vendor invoice is counted', () => {
    const rows = gstMonthlyRows(build());
    expect(body(rows)).toEqual([{ Month: 'Jun 2026', 'Output GST': 18000, 'Input GST (vendor invoices)': 3600, 'Net GST Liability': 14400, 'Invoices Count': 1 }]);
  });

  it('a credit note lowers its own month\'s output and a debit note its month\'s input', () => {
    const notes = [
      { id: 'cn', source: 'credit_note', status: 'posted', date: '2026-07-05', voucher_no: 'CN-1', party_name: 'Acme', original_invoice: 'SI-1', taxable_amount: 10000, gst_amount: 1800, entries: [] },
      { id: 'dn', source: 'debit_note', status: 'posted', date: '2026-07-09', voucher_no: 'DN-1', party_name: 'VendorCo', taxable_amount: 5000, gst_amount: 900, supply_type: 'intra', entries: [] },
    ];
    const d = build({ manualJournalEntries: notes }, ['2026-04-01', '2027-03-31']);
    const rows = gstMonthlyRows(d);
    expect(body(rows).map((r) => [r.Month, r['Output GST'], r['Input GST (vendor invoices)'], r['Net GST Liability']])).toEqual([
      ['Jun 2026', 18000, 3600, 14400],
      ['Jul 2026', -1800, -900, -900],
    ]);
    expect(totalOf(rows)['Net GST Liability']).toBe(d.gstr3b.netPayable);
  });

  it('the total row equals the filed figures', () => {
    const more = [sale({ id: 'ti2', invoice_no: 'SI-2', invoice_date: '2026-08-03', taxable: 40000, gst_amount: 7200, cgst_amount: 3600, sgst_amount: 3600, final_amount: 47200 })];
    const d = build({ taxInvoices: [sale(), ...more], purchaseInvoices: [bill(), bill({ id: 'pi2', pi_no: 'PI-2', invoice_date: '2026-08-11', amount: 10000, gst_amount: 500 })] }, ['', '']);
    const t = totalOf(gstMonthlyRows(d));
    expect([t['Output GST'], t['Input GST (vendor invoices)'], t['Net GST Liability'], t['Invoices Count']]).toEqual([d.gstr3b.outputTotal, d.gstr3b.inputTotal, d.gstr3b.netPayable, 2]);
  });

  it('is empty when the period holds nothing', () => {
    expect(gstMonthlyRows(build({}, ['2025-04-01', '2025-04-30']))).toEqual([]);
  });
});

describe('Reports > GST Rate-wise', () => {
  it('June: delivered work that is not invoiced adds no output GST; net is the filed 14,400', () => {
    const rows = gstRatewiseRows(build());
    expect(body(rows)).toEqual([{ 'GST Rate': '18%', 'Output Taxable': 100000, 'Output GST': 18000, 'Input Taxable': 20000, 'Input GST (ITC)': 3600, 'Net GST Payable': 14400 }]);
    expect(totalOf(rows)['Net GST Payable']).toBe(14400);
  });

  it('puts each rate of a mixed-rate invoice on its own row', () => {
    const mixed = sale({ taxable: 150000, gst_amount: 20500, cgst_amount: 10250, sgst_amount: 10250, final_amount: 170500, gst_breakup: [{ rate: 18, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0 }, { rate: 5, taxable: 50000, cgst: 1250, sgst: 1250, igst: 0 }] });
    const rows = gstRatewiseRows(build({ taxInvoices: [mixed], purchaseInvoices: [bill({ amount: 10000, gst_amount: 500 })] }));
    expect(body(rows).map((r) => [r['GST Rate'], r['Output Taxable'], r['Output GST'], r['Input Taxable'], r['Input GST (ITC)']])).toEqual([
      ['5%', 50000, 2500, 10000, 500],
      ['18%', 100000, 18000, 0, 0],
    ]);
  });

  it('takes notes off the rate they belong to, and the total equals the filed figures', () => {
    const notes = [
      { id: 'cn', source: 'credit_note', status: 'posted', date: '2026-06-25', voucher_no: 'CN-1', party_name: 'Acme', original_invoice: 'SI-1', taxable_amount: 10000, gst_amount: 1800, entries: [] },
      { id: 'dn', source: 'debit_note', status: 'posted', date: '2026-06-26', voucher_no: 'DN-1', party_name: 'VendorCo', taxable_amount: 5000, gst_amount: 900, supply_type: 'intra', entries: [] },
    ];
    const d = build({ manualJournalEntries: notes });
    const rows = gstRatewiseRows(d);
    expect(body(rows)).toEqual([{ 'GST Rate': '18%', 'Output Taxable': 90000, 'Output GST': 16200, 'Input Taxable': 15000, 'Input GST (ITC)': 2700, 'Net GST Payable': 13500 }]);
    const t = totalOf(rows);
    expect([t['Output Taxable'], t['Output GST'], t['Input Taxable'], t['Input GST (ITC)'], t['Net GST Payable']]).toEqual([d.gstr3b.outputTaxable, d.gstr3b.outputTotal, d.gstr3b.inputTaxable, d.gstr3b.inputTotal, d.gstr3b.netPayable]);
  });

  it('when an invoice\'s stored tax differs from its rate breakup by paise, the total still equals the filed figure', () => {
    const odd = sale({ taxable: 150000, gst_amount: 20500.02, cgst_amount: 10250.01, sgst_amount: 10250.01, final_amount: 170500.02, gst_breakup: [{ rate: 18, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0 }, { rate: 5, taxable: 50000, cgst: 1250, sgst: 1250, igst: 0 }] });
    const d = build({ taxInvoices: [odd] });
    expect(totalOf(gstRatewiseRows(d))['Output GST']).toBe(d.gstr3b.outputTotal);
  });
});

describe('Reports > ITC Register', () => {
  it('lists vendor invoices only: a purchase order with no vendor invoice is not a credit', () => {
    const rows = itcRegisterRows(build());
    expect(body(rows).map((r) => [r.Source, r['Doc No'], r['GST (Input)']])).toEqual([['Purchase Invoice', 'PI-1', 3600]]);
  });

  it('credit depends on the invoice being in force, not on the "Take in Ledger" tick', () => {
    const [row] = itcRegisterRows(build());
    expect(row['Eligible ITC']).toBe('Yes');
    expect(row).toMatchObject({ Date: '2026-06-15', 'Vendor Inv Ref': 'V/77', Vendor: 'VendorCo', 'Vendor GSTIN': VENDOR_DELHI, 'Taxable Amount': 20000, Total: 23600, Status: 'Verified' });
  });

  it('splits the tax by head the same way as the return (same state: CGST + SGST; other state: IGST)', () => {
    const rows = itcRegisterRows(build({ purchaseInvoices: [bill(), bill({ id: 'pi2', pi_no: 'PI-2', vendor_id: 'v2', vendor_name: 'FarVendor', amount: 10000, gst_amount: 1800 })] }));
    expect(body(rows).map((r) => [r['Doc No'], r.CGST, r.SGST, r.IGST])).toEqual([['PI-1', 1800, 1800, 0], ['PI-2', 0, 0, 1800]]);
  });

  it('shows a debit note as a credit given back, and the total equals the filed input credit', () => {
    const notes = [{ id: 'dn', source: 'debit_note', status: 'posted', date: '2026-06-26', voucher_no: 'DN-1', party_name: 'VendorCo', taxable_amount: 5000, gst_amount: 900, supply_type: 'intra', entries: [] }];
    const d = build({ manualJournalEntries: notes });
    const rows = itcRegisterRows(d);
    expect(body(rows)[1]).toMatchObject({ Source: 'Debit Note', 'Doc No': 'DN-1', 'Taxable Amount': -5000, 'GST (Input)': -900, CGST: -450, SGST: -450, IGST: 0, Total: -5900, 'Eligible ITC': 'Reversed' });
    const t = totalOf(rows);
    expect([t['Taxable Amount'], t['GST (Input)'], t.CGST, t.SGST, t.IGST]).toEqual([d.gstr3b.inputTaxable, d.gstr3b.inputTotal, d.gstr3b.inputCgst, d.gstr3b.inputSgst, d.gstr3b.inputIgst]);
    expect(t['Eligible ITC']).toBe('Net ITC: ₹2,700');
  });

  it('is empty when the period holds nothing', () => {
    expect(itcRegisterRows(build({}, ['2025-04-01', '2025-04-30']))).toEqual([]);
  });
});

describe('notice about vendor invoices kept on purchase orders the old way', () => {
  it('says nothing when there are none', () => {
    expect(poInvoicesNotice([])).toBe('');
    expect(poInvoicesNotice(undefined)).toBe('');
  });

  it('names the invoice, its order and the credit, and says what to do', () => {
    expect(poInvoicesNotice([{ poNo: 'PO-2', invoiceNo: 'V/90', gst: 1800 }]))
      .toBe('1 vendor invoice saved on a purchase order the old way is not in these figures: V/90 on PO-2. Its GST of ₹1,800 is not in this return. To claim it, open the order on the Outsourcing page and press "Convert to PI".');
  });

  it('adds up several and keeps the list short', () => {
    const list = [1, 2, 3, 4, 5].map((n) => ({ poNo: `PO-${n}`, invoiceNo: `V/${n}`, gst: 100.5 }));
    expect(poInvoicesNotice(list))
      .toBe('5 vendor invoices saved on purchase orders the old way are not in these figures: V/1 on PO-1, V/2 on PO-2, V/3 on PO-3 and 2 more. Their GST of ₹502.5 is not in this return. To claim it, open each order on the Outsourcing page and press "Convert to PI".');
  });
});
