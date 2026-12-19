/**
 * Year close, undo and voucher reversal: the checks and the list of what an undo
 * removes. Pure and testable; Accounting.jsx does the database writes.
 */
const isLive = (row) => row && row.status !== 'cancelled';

/** Why this year cannot be closed now, or '' when it can. */
export const closeBlocker = ({ fy, closings = [], journals = [], today = '' }) => {
  if (closings.some((row) => row.fy === fy && row.status === 'closed')) return `${fy} is already closed.`;
  // An earlier close that was undone before this fix left this voucher behind;
  // closing again would credit the partners a second time.
  if (journals.some((row) => isLive(row) && row.source === 'fy_appropriation' && row.fy === fy)) {
    return `A partners' profit-share voucher for ${fy} is still in the books. Delete it (All Entries) before closing the year again.`;
  }
  const lastDay = `${parseInt(String(fy).slice(0, 4), 10) + 1}-03-31`;
  if (today && today <= lastDay) return `${fy} has not ended yet. It can be closed from 1 April.`;
  return '';
};

/**
 * What undoing a close removes: the closing voucher, the partners' profit-share
 * voucher, and the balances saved for the next year.
 */
export const planUndoClose = (closingRow, journals = [], openings = []) => ({
  journalIds: journals
    .filter((row) => (row.source === 'fy_closing' && (closingRow.voucher_no ? row.voucher_no === closingRow.voucher_no : row.fy === closingRow.fy))
      || (row.source === 'fy_appropriation' && row.fy === closingRow.fy))
    .map((row) => row.id),
  openingIds: openings.filter((row) => row.source === 'fy_rollover' && row.closed_from_fy === closingRow.fy).map((row) => row.id),
});

/** Why this voucher cannot be reversed, or '' when it can. */
export const reversalBlocker = (entry, journals = []) => {
  if (!entry || !Array.isArray(entry.entries) || entry.entries.length === 0) return 'Nothing to reverse on this voucher.';
  if (entry.source === 'fy_closing' || entry.source === 'fy_appropriation') return 'Year-closing vouchers cannot be reversed one by one. Use Undo Close on the Year Close tab.';
  // Also look for the reversal itself: its link is saved even if the flag on the
  // original could not be.
  if (entry.reversed || entry.reversed_by || journals.some((row) => isLive(row) && row.reverses_voucher_id === entry.id)) return 'This voucher has already been reversed.';
  return '';
};

/**
 * The lines of a reversal: debit and credit swapped. Only fields the original line
 * has are copied; a blank value is refused by the database, which used to make the
 * reversal of any voucher without foreign-currency details fail.
 */
export const reversalLines = (entries = []) => entries.map((line) => {
  const out = { debitAccount: line.creditAccount, creditAccount: line.debitAccount, amount: line.amount };
  if (line.original_amount !== undefined) out.original_amount = line.original_amount;
  if (line.currency !== undefined) out.currency = line.currency;
  return out;
});
