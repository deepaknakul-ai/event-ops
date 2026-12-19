// Bank reconciliation: everything in the books that goes through the bank.
//
// The books post receipts, vendor payments, payouts and advances to the bank
// (see buildAccountingSnapshot) as well as journal vouchers. Reconciliation
// matched statement lines against journal vouchers only, so a receipt recorded
// in Finance showed its statement line as "unmatched", and "Book entry" then
// put the same money into the books a second time.
//
// These records are given the same shape as a journal voucher so the matcher
// (aiAccountant/reconcile.js) can use them unchanged.
import { makeBankMatcher } from './aiAccountant/reconcile.js';

const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
const DAY = 86400000;

// Same rule as the books: only a mode of exactly "Cash" stays out of the bank.
const isCash = (mode) => String(mode || '').trim().toLowerCase() === 'cash';
const party = (name, id) => `Party: ${name || id || 'Unknown Party'}`;
const employee = (name, id) => `Employee: ${name || id || 'Unknown Employee'}`;

const SEP = ':';
const COLLECTIONS = ['payments', 'vendor_payments', 'payouts', 'advances'];

/** 'payments:abc' → { collection: 'payments', id: 'abc' }; a journal voucher id → null. */
export const parseBookRecordId = (entryId) => {
  const s = String(entryId || '');
  const i = s.indexOf(SEP);
  if (i <= 0) return null;
  const collection = s.slice(0, i);
  const id = s.slice(i + 1);
  return COLLECTIONS.includes(collection) && id ? { collection, id } : null;
};

/**
 * Receipts, vendor payments, payouts and advances as voucher-shaped entries.
 * `bankAccountName` is the account being reconciled; these records do not say
 * which bank they used, so they are offered for whichever one is chosen.
 */
export const bankBookEntries = ({ payments = [], vendorPayments = [], payouts = [], advances = [], bankAccountName = '' } = {}) => {
  const bank = (bankAccountName || '').trim() || 'Bank';
  const out = [];
  const push = (collection, row, label, who, line) => {
    if (!row || !row.id || !row.date || isCash(row.mode)) return;
    const amount = round2(row.amount);
    if (!(amount > 0)) return;
    out.push({
      id: `${collection}${SEP}${row.id}`,
      bookRecord: { collection, id: row.id },
      date: row.date,
      voucher_no: label,
      narration: [`${label} — ${who}`, row.reference ? `ref ${row.reference}` : '', row.remarks || ''].filter(Boolean).join(' · '),
      reconciled: !!row.reconciled,
      entries: [{ ...line, amount }],
    });
  };
  (payments || []).forEach((r) => r && push('payments', r, 'Receipt', r.client_name || r.client_id || '',
    { debitAccount: bank, creditAccount: party(r.client_name, r.client_id) }));
  (vendorPayments || []).forEach((r) => r && push('vendor_payments', r, 'Vendor payment', r.vendor_name || r.vendor_id || '',
    { debitAccount: party(r.vendor_name, r.vendor_id), creditAccount: bank }));
  (payouts || []).forEach((r) => {
    if (!r) return;
    const t = String(r.payout_type || '').toLowerCase();
    const toEmployee = t === 'reimbursement' || t === 'advance_settlement' || t === 'advance';
    push('payouts', r, toEmployee ? 'Employee payment' : 'Salary payout', r.employee_name || r.employee_id || '',
      { debitAccount: toEmployee ? employee(r.employee_name, r.employee_id) : 'Salary Expense', creditAccount: bank });
  });
  (advances || []).forEach((r) => r && push('advances', r, 'Employee advance', r.employee_name || r.employee_id || '',
    { debitAccount: employee(r.employee_name, r.employee_id), creditAccount: bank }));
  return out;
};

/**
 * Entries already in the books that look like this statement line: same
 * direction through the bank, same amount, within `days` of its date. Nearest
 * date first. Used to ask "book another?" before a line is booked as new, and
 * looks at reconciled entries too.
 */
export const similarBookEntries = (row, entries, { bankAccountName = '', days = 15 } = {}) => {
  const isBank = makeBankMatcher(bankAccountName);
  const at = new Date(row.date).getTime();
  const amount = round2(row.amount);
  const gap = (e) => Math.abs(new Date(e.date).getTime() - at);
  return (entries || [])
    .filter((e) => {
      if (!e || !e.date || !(gap(e) <= days * DAY)) return false;
      const lines = e.entries || [];
      const through = lines.some((l) => (row.direction === 'credit' ? isBank(l.debitAccount || '') : isBank(l.creditAccount || '')));
      const total = round2(lines.reduce((s, l) => s + Number(l.amount || 0), 0));
      return through && Math.abs(total - amount) <= 0.5;
    })
    .sort((a, b) => gap(a) - gap(b));
};
