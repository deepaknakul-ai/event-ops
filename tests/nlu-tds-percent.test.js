import { describe, it, expect } from 'vitest';
import { parseMessage } from '../src/utils/aiAccountant/nlu.js';
import { extractTDSBreakdown, extractClientTDSReceipt } from '../src/utils/aiAccountant/extract.js';

// "TDS 2%" is a rate, not two rupees. The chat used to book Rs 2 of TDS on a
// payment of 1,00,000 (bank 99,998), or drop the TDS altogether.
const CTX = { partyNames: ['Zenith Corp', 'Acme Consulting', 'Sharma Traders'], employeeNames: ['Rahul'], date: '2026-05-10' };
const legBy = (tx, cr) => (tx.entries || []).find((e) => e.creditAccount === cr);

describe('extractTDSBreakdown: a percentage', () => {
  it.each([
    ['paid Sharma Traders 100000 by bank tds 2% deducted', 100000, 2000, 98000],
    ['paid Acme Consulting 50000 by bank TDS @ 10% u/s 194J', 50000, 5000, 45000],
    ['salary 50000 to Rahul by bank TDS 10% deducted', 50000, 5000, 45000],
    ['paid Sharma Traders 100000 by bank less 2% TDS', 100000, 2000, 98000],
    ['paid Sharma Traders 1 lakh, 1.5 % tds', 100000, 1500, 98500],
  ])('"%s"', (text, gross, tds, net) => {
    expect(extractTDSBreakdown(text)).toMatchObject({ gross, tds, net });
  });

  it('uses the stated rupee amount when both a rate and an amount are given', () => {
    expect(extractTDSBreakdown('paid vendor 1,00,000 less 2% TDS 2000')).toMatchObject({ gross: 100000, tds: 2000, net: 98000 });
  });

  it('treats the figure as the NET paid when the wording says so', () => {
    expect(extractTDSBreakdown('paid Sharma Traders 98000 by bank after deducting TDS 2000')).toMatchObject({ gross: 100000, tds: 2000, net: 98000 });
    expect(extractTDSBreakdown('paid Sharma Traders 98000 by bank after deducting 2% TDS')).toMatchObject({ gross: 100000, tds: 2000, net: 98000 });
    expect(extractTDSBreakdown('paid Sharma Traders 98000 net of TDS 2000')).toMatchObject({ gross: 100000, tds: 2000, net: 98000 });
  });

  it('keeps the existing reading of a plain gross and TDS amount', () => {
    expect(extractTDSBreakdown('paid Acme Consulting 50000, TDS 5000 deducted')).toMatchObject({ gross: 50000, tds: 5000, net: 45000 });
    expect(extractTDSBreakdown('salary 50000 to Rahul, TDS 5000 deducted, paid 45000 by bank')).toMatchObject({ gross: 50000, tds: 5000, net: 45000 });
  });

  it('ignores a rate that cannot be a TDS rate', () => {
    expect(extractTDSBreakdown('paid Sharma Traders 100000 by bank tds 150% deducted')).toBeNull();
    expect(extractTDSBreakdown('paid Sharma Traders 100000 by bank tds 0% deducted')).toBeNull();
  });
});

describe('extractClientTDSReceipt: a percentage', () => {
  it('works the TDS out from the rate on what the client paid us', () => {
    expect(extractClientTDSReceipt('received 98000 from Zenith Corp after deducting 2% TDS')).toMatchObject({ net: 98000, tds: 2000, gross: 100000 });
    expect(extractClientTDSReceipt('received 90000 from Zenith Corp, TDS 10% deducted')).toMatchObject({ net: 90000, tds: 10000, gross: 100000 });
  });

  it('keeps the existing reading of a rupee amount', () => {
    expect(extractClientTDSReceipt('received 90000 from Zenith Corp, TDS 10000 deducted')).toMatchObject({ net: 90000, tds: 10000, gross: 100000 });
  });
});

describe('chat entries', () => {
  it('"paid Sharma Traders 100000 by bank tds 2% deducted" → bank 98,000 and TDS 2,000', () => {
    const tx = parseMessage('paid Sharma Traders 100000 by bank tds 2% deducted', CTX);
    expect(legBy(tx, 'Bank')).toMatchObject({ debitAccount: 'Party: Sharma Traders', amount: 98000 });
    expect(legBy(tx, 'TDS Payable')).toMatchObject({ amount: 2000 });
    expect(tx.meta.gross).toBe(100000);
  });

  it('"paid Sharma Traders 100000 by bank less 2% TDS" no longer drops the TDS', () => {
    const tx = parseMessage('paid Sharma Traders 100000 by bank less 2% TDS', CTX);
    expect(legBy(tx, 'Bank')).toMatchObject({ amount: 98000 });
    expect(legBy(tx, 'TDS Payable')).toMatchObject({ amount: 2000 });
  });

  it('"salary 50000 to Rahul by bank TDS 10% deducted" → bank 45,000 and TDS 5,000', () => {
    const tx = parseMessage('salary 50000 to Rahul by bank TDS 10% deducted', CTX);
    expect(legBy(tx, 'Bank')).toMatchObject({ debitAccount: 'Salary Expense', amount: 45000 });
    expect(legBy(tx, 'TDS Payable')).toMatchObject({ amount: 5000 });
  });
});
