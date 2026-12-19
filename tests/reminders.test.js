import { describe, it, expect } from 'vitest';
import { planClientReminder, buildReminderEmail, activeJournalDocs } from '../functions/reminders.cjs';

const today = new Date('2026-12-19T06:00:00.000Z');
const inv = (invoice_no, date, amount, due_date = '') => ({ invoice_no, date, amount, due_date });
const plan = (over) => planClientReminder({ invoices: [], received: 0, journalRows: [], openingBalance: null, today, overdueDays: 7, ...over });

describe('planClientReminder', () => {
  it('chases an unpaid invoice that is overdue', () => {
    const p = plan({ invoices: [inv('GST/001', '2026-11-01', 118000)] });
    expect(p.send).toBe(true);
    expect(p.amount).toBe(118000);
    expect(p.invoices).toEqual([{ invoice_no: 'GST/001', invoice_date: '2026-11-01', due_date: '', amount: 118000, balance: 118000 }]);
  });

  it('does not list invoices that are already paid', () => {
    const p = plan({ invoices: [inv('GST/001', '2026-09-01', 118000), inv('GST/002', '2026-10-01', 236000), inv('GST/003', '2026-11-01', 59000)], received: 354000 });
    expect(p.invoices.map(i => i.invoice_no)).toEqual(['GST/003']);
    expect(p.amount).toBe(59000);
  });

  it('counts TDS, credit notes and receipts booked as journal vouchers as paid', () => {
    const p = plan({ invoices: [inv('GST/003', '2026-11-01', 118000)], received: 116000, journalRows: [{ date: '2026-11-20', debit: 0, credit: 2000 }] });
    expect(p.send).toBe(false);
    expect(p.invoices).toEqual([]);
  });

  it('counts a credit opening balance as paid', () => {
    const p = plan({ invoices: [inv('GST/001', '2026-11-01', 50000)], openingBalance: { date: '2026-04-01', debit: 0, credit: 50000 } });
    expect(p.send).toBe(false);
  });

  it('uses receipts for the older opening balance first, so the invoice is still due', () => {
    const p = plan({ invoices: [inv('GST/001', '2026-11-01', 50000)], received: 100000, openingBalance: { date: '2026-04-01', debit: 100000, credit: 0 } });
    expect(p.amount).toBe(50000);
    expect(p.invoices[0].balance).toBe(50000);
  });

  it('shows the part still due on a part-paid invoice', () => {
    const p = plan({ invoices: [inv('GST/001', '2026-11-01', 118000)], received: 100000 });
    expect(p.invoices[0]).toMatchObject({ amount: 118000, balance: 18000 });
    expect(p.amount).toBe(18000);
  });

  it('does not chase an invoice before its due date plus the waiting days', () => {
    // Net 30: raised 20 Nov, due 20 Dec. Today is 19 Dec.
    expect(plan({ invoices: [inv('GST/001', '2026-11-20', 118000, '2026-12-20')] }).send).toBe(false);
    // Due 10 Dec + 7 days = 17 Dec, which has passed.
    expect(plan({ invoices: [inv('GST/001', '2026-11-10', 118000, '2026-12-10')] }).send).toBe(true);
    // Due 12 Dec + 7 days = 19 Dec = today: not yet more than 7 days overdue.
    expect(plan({ invoices: [inv('GST/001', '2026-11-12', 118000, '2026-12-12')] }).send).toBe(false);
  });

  it('falls back to the invoice date when there is no due date', () => {
    expect(plan({ invoices: [inv('GST/001', '2026-12-15', 118000)] }).send).toBe(false);
    expect(plan({ invoices: [inv('GST/001', '2026-12-11', 118000)] }).send).toBe(true);
  });

  it('chases only the overdue invoice when a newer one is not yet due', () => {
    const p = plan({ invoices: [inv('OLD', '2026-10-01', 118000), inv('NEW', '2026-12-17', 59000)] });
    expect(p.invoices.map(i => i.invoice_no)).toEqual(['OLD']);
    expect(p.amount).toBe(118000);
  });

  it('ignores a difference of a rupee or less', () => {
    expect(plan({ invoices: [inv('GST/001', '2026-11-01', 118000)], received: 117999.5 }).send).toBe(false);
  });

  it('counts today in Indian time', () => {
    // 18:45 UTC on 18 Dec is already 19 Dec in India: an invoice due 11 Dec is 8 days overdue.
    const p = planClientReminder({ invoices: [inv('GST/001', '2026-11-11', 1000, '2026-12-11')], received: 0, today: new Date('2026-12-18T18:45:00.000Z'), overdueDays: 7 });
    expect(p.send).toBe(true);
  });
});

describe('planClientReminder — cases found in review', () => {
  it('does not treat our own payments to a party who is also a vendor as charges on them', () => {
    // We bought 50,000 from them: paid 49,000 by journal and deducted 1,000 TDS. Their sales invoice is fully paid.
    const p = plan({ partyType: 'Both', invoices: [inv('GST/010', '2026-11-01', 100000)], received: 100000,
      journalRows: [{ date: '2026-10-05', debit: 49000, credit: 0 }, { date: '2026-10-05', debit: 1000, credit: 0 }] });
    expect(p.send).toBe(false);
  });

  it('still counts TDS deducted by a party who is also a vendor', () => {
    const p = plan({ partyType: 'Both', invoices: [inv('GST/010', '2026-11-01', 118000)], received: 116000,
      journalRows: [{ date: '2026-11-20', debit: 0, credit: 2000 }, { date: '2026-10-05', debit: 49000, credit: 0 }] });
    expect(p.send).toBe(false);
  });

  it('chases in full when a cheque recorded as paid has bounced', () => {
    const p = plan({ invoices: [inv('GST/020', '2026-10-01', 118000)], received: 118000, journalRows: [{ date: '2026-10-25', debit: 118000, credit: 0 }] });
    expect(p.amount).toBe(118000);
  });

  it('chases in full when a receipt booked by journal was reversed', () => {
    const rows = [{ date: '2026-10-20', debit: 0, credit: 118000 }, { date: '2026-10-25', debit: 118000, credit: 0 }];
    expect(plan({ invoices: [inv('GST/020', '2026-10-01', 118000)], journalRows: rows }).amount).toBe(118000);
  });

  it('leaves reversed vouchers and their reversals out for every kind of party', () => {
    const docs = [{ id: 'a', reversed: true }, { id: 'b', is_reversal: true }, { id: 'c', reversed_by: 'JV-9' }, { id: 'd' }, { id: 'e', status: 'cancelled' }];
    expect(activeJournalDocs(docs).map(d => d.id)).toEqual(['d', 'e']);
  });

  it('puts a payment made against one invoice on that invoice, not the oldest', () => {
    const p = plan({ invoices: [inv('GST/002', '2026-10-01', 100000), inv('GST/005', '2026-11-01', 50000)], payments: [{ amount: 50000, invoice_no: 'GST/005' }] });
    expect(p.invoices).toEqual([{ invoice_no: 'GST/002', invoice_date: '2026-10-01', due_date: '', amount: 100000, balance: 100000 }]);
  });

  it('uses any extra paid against one invoice for the others', () => {
    const p = plan({ invoices: [inv('GST/002', '2026-10-01', 100000), inv('GST/005', '2026-11-01', 50000)], payments: [{ amount: 80000, invoice_no: 'GST/005' }, { amount: 10000 }] });
    expect(p.invoices.map(i => [i.invoice_no, i.balance])).toEqual([['GST/002', 60000]]);
  });

  it('never chases an invoice whose date cannot be read', () => {
    expect(plan({ invoices: [inv('GST/001', '18/12/2026', 118000)] }).send).toBe(false);
    const p = plan({ invoices: [inv('BAD', '18/12/2026', 1000), inv('GST/001', '2026-11-01', 5000)] });
    expect(p.invoices.map(i => i.invoice_no)).toEqual(['GST/001']);
  });
});

describe('buildReminderEmail', () => {
  const plan = { amount: 18000, invoices: [{ invoice_no: 'GST/001', invoice_date: '2026-11-01', due_date: '2026-12-01', amount: 118000, balance: 18000 }] };
  const mail = buildReminderEmail({ plan, clientName: 'A & B <Events>', orgName: 'Test Rentals' });

  it('states the overdue amount and each invoice with what is still due', () => {
    expect(mail.subject).toBe('Payment reminder — Rs. 18,000.00 overdue');
    expect(mail.html).toContain('<li>GST/001 dated 2026-11-01, due 2026-12-01 — Rs. 18,000.00 still due of Rs. 1,18,000.00</li>');
    expect(mail.text).toContain('Rs. 18,000.00');
  });

  it('does not let a name break the email', () => {
    expect(mail.html).toContain('Dear A &amp; B &lt;Events&gt;,');
  });
});
