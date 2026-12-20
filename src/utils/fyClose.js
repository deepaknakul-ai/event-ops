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

// ── Closing a year also locks it ─────────────────────────────────────────────
// The lock list (settings/organization.locked_fys) is what EVERY staff member,
// the database rules and the nightly jobs see. The list of closed years is
// readable by finance users only, so a year that was closed but not locked
// could still be saved into by a manager or technician.
const asList = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

/**
 * The lock settings after closing the given years. A year is added to
 * `locked_fys`, and to `fys_locked_by_close` so that undoing the close can take
 * the lock off again. A year the owner locked by hand already is left as it is.
 * `settings` is settings/organization (or just its two lists).
 */
export const lockOnClose = (settings, fys) => {
  const locked = asList(settings && settings.locked_fys);
  const byClose = asList(settings && settings.fys_locked_by_close);
  const added = asList(fys).filter((fy) => !locked.includes(fy)).sort();
  return {
    locked_fys: [...new Set([...locked, ...added])].sort(),
    fys_locked_by_close: [...new Set([...byClose, ...added])].sort(),
    added,
  };
};

/**
 * What undoing the close of `fy` must do about the lock.
 *   unlock   take the year off the list first (the close put it there)
 *   blocker  the year was locked by hand: the owner has to unlock it first
 * A locked year refuses changes to its vouchers, so the lock has to come off
 * BEFORE the closing voucher can be deleted.
 */
export const lockOnUndo = (settings, fy) => {
  const locked = asList(settings && settings.locked_fys);
  const byClose = asList(settings && settings.fys_locked_by_close);
  if (!locked.includes(fy)) return { unlock: false, locked_fys: locked, fys_locked_by_close: byClose, blocker: '' };
  if (byClose.includes(fy)) {
    return { unlock: true, locked_fys: locked.filter((y) => y !== fy), fys_locked_by_close: byClose.filter((y) => y !== fy), blocker: '' };
  }
  return { unlock: false, locked_fys: locked, fys_locked_by_close: byClose, blocker: `Financial year ${fy} is also locked in Admin Tools → FY Locking. Unlock it there first, then undo the close.` };
};

/** Closed years that are not on the lock list (so non-finance staff can still save into them). */
export const closedButUnlocked = (closings, lockedFYs) => {
  const list = asList(lockedFYs);
  return (closings || []).filter((row) => row && row.status === 'closed' && row.fy && !list.includes(row.fy)).map((row) => row.fy).sort();
};

