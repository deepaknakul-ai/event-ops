import { describe, it, expect } from 'vitest';
import { buildMergedSnapshot, findPartyRow } from '../src/utils/reportSnapshot.js';

const je = (date, lines) => ({ id: `${date}-${lines[0].amount}`, date, status: 'posted', entries: lines });
const clients = [{ id: 'c1', name: 'Acme', type: 'Client' }];
const invoice = (date, total, no) => ({ id: no, client_id: 'c1', client_name: 'Acme', invoice_no: no, invoice_date: date, status: 'Active', project_ids: [], taxable: total, gst_amount: 0, final_amount: total });
const data = {
  clients,
  taxInvoices: [invoice('2025-06-01', 100000, 'A'), invoice('2026-06-01', 50000, 'B')],
  payments: [{ id: 'p', client_id: 'c1', amount: 30000, date: '2026-07-01', mode: 'Bank' }],
};
const owed = (fyList) => findPartyRow(buildMergedSnapshot({ fyList, ...data }), clients[0])?.balance;

describe('Reports: what each party owes', () => {
  it('with no date range is the balance over all years (it used to be zero)', () => {
    expect(owed([])).toBe(120000);
  });

  it('for one year is the balance at the end of that year', () => {
    expect(owed(['2025-26'])).toBe(100000);
    expect(owed(['2026-27'])).toBe(120000);
  });

  it('for a range of years is not counted once per year', () => {
    expect(owed(['2025-26', '2026-27'])).toBe(120000);
  });

  it('is found by the party\'s id, so the ageing report is no longer empty', () => {
    const snap = buildMergedSnapshot({ fyList: [], ...data });
    const row = findPartyRow(snap, clients[0]);
    expect(row.balance).toBe(120000);
    expect([...new Set(row.entries.filter(e => e.side === 'Dr').map(e => e.date))]).toEqual(['2025-06-01', '2026-06-01']); // real dates, for ageing
    expect(findPartyRow(snap, { id: 'zz', name: 'Nobody' })).toBe(null);
  });

  it('finds a party that only has journal entries, by name', () => {
    const snap = buildMergedSnapshot({ fyList: [], manualJournalEntries: [je('2026-05-01', [{ debitAccount: 'Party: Beta', creditAccount: 'Sales Revenue', amount: 500 }])] });
    expect(findPartyRow(snap, { id: 'b1', name: 'Beta' }).balance).toBe(500);
  });

  it('adds up profit for the years in the range', () => {
    expect(buildMergedSnapshot({ fyList: ['2025-26', '2026-27'], ...data }).profitAndLoss.revenue).toBe(150000);
    expect(buildMergedSnapshot({ fyList: [], ...data }).profitAndLoss.revenue).toBe(150000);
    expect(buildMergedSnapshot({ fyList: ['2026-27'], ...data }).profitAndLoss.revenue).toBe(50000);
  });
});
