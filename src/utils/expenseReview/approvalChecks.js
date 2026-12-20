// One set of checks for approving a claim, shared by single and bulk approval (spec §6.8).
import { isFYLocked } from '../fyLock.js';
import { needsPartnerApproval } from '../partnership.js';
import { getFYFromDate } from '../helpers.js';

const SKIP_LABELS = {
  'fy-locked': 'in a closed year',
  'partner-pending': 'awaiting partner approval',
  'partner-rejected': 'rejected by a partner',
  'partner-not-sent': 'not sent to partners',
  'own-claim': 'your own claim',
};

// Returns null when the claim may be approved, else { code, text }.
export function approvalBlockReason(claim, { lockedFYs, currentEmpId, orgSettings, partnership }) {
  if (isFYLocked(claim.date, lockedFYs)) {
    return { code: 'fy-locked', text: `Financial year ${getFYFromDate(claim.date)} is closed or locked` };
  }
  if (needsPartnerApproval(claim.amount, orgSettings, partnership) && claim.partner_approval_status !== 'approved') {
    if (claim.partner_approval_status === 'pending') return { code: 'partner-pending', text: 'Needs partner approval first' };
    if (claim.partner_approval_status === 'rejected') return { code: 'partner-rejected', text: 'Rejected by a partner' };
    return { code: 'partner-not-sent', text: 'Above the partner limit, not sent to partners' };
  }
  if (orgSettings?.firm_type === 'partnership' && claim.employee_id === currentEmpId) {
    return { code: 'own-claim', text: 'You cannot approve your own claim' };
  }
  return null;
}

export function bulkApprovalReport({ approved, skipped, failed }) {
  let text = `Approved ${approved}.`;
  if (skipped.length > 0) {
    const parts = Object.keys(SKIP_LABELS)
      .map((code) => [code, skipped.filter((c) => c === code).length])
      .filter(([, n]) => n > 0)
      .map(([code, n]) => `${n} ${SKIP_LABELS[code]}`);
    text += ` Skipped ${skipped.length}: ${parts.join(', ')}.`;
  }
  if (failed > 0) text += ` ${failed} could not be saved.`;
  return text;
}
