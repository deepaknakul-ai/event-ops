// c:\APP\temp\rental-ops\src\utils\fyLock.js
// C-2 fix: Centralized FY-lock enforcement so every write path validates,
// not just Finance.jsx. Wire into TaxInvoices, Expenses, PurchaseInvoices,
// Accounting JV post, RecurringEntries, Projects vendor invoices, and
// Projects reimbursable expenses.
//
// Shape of lockedFYs: array of FY strings like '2024-25' (matches getFYFromDate format).

import { getFYFromDate } from './helpers';
import { notify } from './toast';

/**
 * Returns true when the given date falls inside a locked FY.
 */
export const isFYLocked = (dateStr, lockedFYs = []) => {
  if (!dateStr || !Array.isArray(lockedFYs) || lockedFYs.length === 0) return false;
  const fy = getFYFromDate(dateStr);
  return lockedFYs.includes(fy);
};

/**
 * Throws (or returns false + alerts) when the date is in a locked FY.
 * Use as: `if (!assertFYNotLocked(date, lockedFYs)) return;`
 */
export const assertFYNotLocked = (dateStr, lockedFYs = [], opts = {}) => {
  const { alertFn = (msg) => { if (typeof alert === 'function') notify(msg, 'info'); } } = opts;
  if (!isFYLocked(dateStr, lockedFYs)) return true;
  const fy = getFYFromDate(dateStr);
  alertFn(`Cannot save: financial year ${fy} is closed or locked. To change it, undo the year close (Accounting → Year Close) or unlock it (Admin → FY Locking).`);
  return false;
};

/**
 * The years nothing may be saved into: those the owner locked by hand, plus every
 * closed year. Closing a year fixes its profit and what the next year opens with,
 * so a closed year must not change until its close is undone.
 */
export const effectiveLockedFYs = (lockedFYs = [], fiscalYearClosings = []) => {
  const closed = (fiscalYearClosings || []).filter((row) => row && row.status === 'closed').map((row) => row.fy);
  return [...new Set([...(Array.isArray(lockedFYs) ? lockedFYs : []), ...closed])].filter(Boolean).sort();
};
