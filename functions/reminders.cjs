/**
 * Payment reminders: which invoices to chase, and for how much. Pure and testable.
 *
 * A reminder names invoices as overdue, so it must not name one that is paid.
 * Everything the client has been credited (payments, plus TDS, credit notes and
 * receipts booked as journal vouchers, plus a credit opening balance) is set
 * against the invoices: a payment made against a named invoice goes to it, the
 * rest goes to the oldest charge first. Only invoices that still have a balance,
 * and are past their due date by the waiting days, are chased.
 */
const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
// Only YYYY-MM-DD dates can be compared; anything else counts as unknown.
const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : '');
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Journal vouchers that still stand: not reversed, and not the reversal of another. */
const activeJournalDocs = (docs) => (Array.isArray(docs) ? docs : [])
  .filter((d) => d && !d.reversed && !d.reversed_by && !d.is_reversal);

/**
 * @param {object} input
 * @param {Array<{invoice_no:string,date:string,due_date?:string,amount:number}>} input.invoices
 * @param {Array<{amount:number,invoice_no?:string}>} [input.payments]  the client's payments
 * @param {number} [input.received]     payments as one total (when not passed one by one)
 * @param {Array<{date:string,debit:number,credit:number}>} [input.journalRows]  the party's journal legs
 * @param {{date:string,debit:number,credit:number}|null} [input.openingBalance]
 * @param {string} [input.partyType]    'Client', 'Vendor' or 'Both'
 * @param {Date} input.today
 * @param {number} input.overdueDays    days past the due date before chasing
 */
function planClientReminder({ invoices = [], payments = [], received = 0, journalRows = [], openingBalance = null, partyType = 'Client', today, overdueDays = 7 }) {
  const rows = Array.isArray(journalRows) ? journalRows : [];
  const journalCredit = rows.reduce((s, j) => s + (Number(j && j.credit) || 0), 0);
  const journalDebit = rows.reduce((s, j) => s + (Number(j && j.debit) || 0), 0);
  // A journal debit on a plain client takes back a credit (bounced cheque, reversed
  // receipt or credit note). On a party who is also a vendor it is usually OUR
  // payment to them, which says nothing about what they owe, so it is left out.
  const takenBack = (!partyType || partyType === 'Client') ? journalDebit : 0;

  const list = (invoices || []).map((i) => ({ invoice: i, date: day(i.date), amount: round2(i.amount), paid: 0 }));
  // A payment made against a named invoice goes to that invoice first.
  let pool = round2(Number(received || 0) + journalCredit + (openingBalance ? Number(openingBalance.credit) || 0 : 0) - takenBack);
  (payments || []).forEach((p) => {
    const amount = Number(p && p.amount) || 0;
    const target = p && p.invoice_no ? list.find((c) => c.invoice.invoice_no === p.invoice_no) : null;
    const used = target ? Math.min(amount, round2(target.amount - target.paid)) : 0;
    if (target) target.paid = round2(target.paid + used);
    pool = round2(pool + amount - used);
  });
  // More taken back than the free credit: undo payments against invoices, newest first.
  for (let i = list.length - 1; i >= 0 && pool < 0; i -= 1) {
    const undo = Math.min(-pool, list[i].paid);
    list[i].paid = round2(list[i].paid - undo);
    pool = round2(pool + undo);
  }
  pool = Math.max(0, pool);

  // The rest settles the oldest charge first: an opening balance owed, then invoices by date.
  if (openingBalance && Number(openingBalance.debit) > 0) pool = round2(pool - Math.min(pool, round2(openingBalance.debit)));
  [...list].sort((a, b) => a.date.localeCompare(b.date)).forEach((c) => {
    const used = Math.min(pool, round2(c.amount - c.paid));
    pool = round2(pool - used);
    c.paid = round2(c.paid + used);
  });

  // The last day an invoice may be due and still count as overdue long enough.
  const cutoff = new Date(today.getTime() + IST_OFFSET_MS - overdueDays * 86400000).toISOString().slice(0, 10);
  const overdue = list
    .map((c) => ({ ...c, balance: round2(c.amount - c.paid), due: day(c.invoice.due_date) || c.date }))
    .filter((c) => c.balance > 1 && c.due && c.due < cutoff)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((c) => ({ invoice_no: c.invoice.invoice_no || '', invoice_date: c.date, due_date: day(c.invoice.due_date), amount: c.amount, balance: c.balance }));
  const amount = round2(overdue.reduce((s, i) => s + i.balance, 0));
  return { send: overdue.length > 0 && amount > 1, amount, invoices: overdue };
}

const escapeHtml = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rupees = (n) => 'Rs. ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The email for a plan from planClientReminder. */
function buildReminderEmail({ plan, clientName, orgName }) {
  const name = clientName || 'Customer';
  const list = plan.invoices.map((i) => `<li>${escapeHtml(i.invoice_no)} dated ${i.invoice_date}${i.due_date ? `, due ${i.due_date}` : ''} — ${rupees(i.balance)}${i.balance < i.amount ? ` still due of ${rupees(i.amount)}` : ''}</li>`).join('');
  return {
    subject: `Payment reminder — ${rupees(plan.amount)} overdue`,
    html: `<p>Dear ${escapeHtml(name)},</p><p>This is a gentle reminder that the following invoice(s) are overdue, with a total overdue balance of <b>${rupees(plan.amount)}</b>:</p><ul>${list}</ul><p>If you have already paid, please ignore this message or send us the payment details.</p><p>We would appreciate it if you could arrange payment at your earliest convenience.</p><p>Regards,<br>${escapeHtml(orgName || '')}</p>`,
    text: `Dear ${name}, your overdue balance is ${rupees(plan.amount)}. Please arrange payment.`,
  };
}

module.exports = { planClientReminder, buildReminderEmail, activeJournalDocs };
