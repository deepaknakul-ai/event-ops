import { describe, it, expect } from 'vitest';
import { approvalBlockReason, bulkApprovalReport } from '../src/utils/expenseReview/approvalChecks.js';
const firm = { firm_type: 'partnership' };
const partnership = { enabled: true, approval_threshold: 10000, partners: { a: { active: true }, b: { active: true } } };
const ctx = { lockedFYs: [], currentEmpId: 'me', orgSettings: firm, partnership };
const claim = (o) => ({ employee_id: 'e1', date: '2026-12-13', amount: 500, ...o });

describe('approvalBlockReason', () => {
  it('lets an ordinary claim through', () => expect(approvalBlockReason(claim(), ctx)).toBeNull());
  it('blocks a locked year first', () => expect(approvalBlockReason(claim({ amount: 50000 }), { ...ctx, lockedFYs: ['2026-27'] }).code).toBe('fy-locked'));
  it('follows the partner rule above the threshold', () => {
    expect(approvalBlockReason(claim({ amount: 20000, partner_approval_status: 'pending' }), ctx).text).toBe('Needs partner approval first');
    expect(approvalBlockReason(claim({ amount: 20000, partner_approval_status: 'rejected' }), ctx).text).toBe('Rejected by a partner');
    expect(approvalBlockReason(claim({ amount: 20000 }), ctx).text).toBe('Above the partner limit, not sent to partners');
    expect(approvalBlockReason(claim({ amount: 20000, partner_approval_status: 'approved' }), ctx)).toBeNull();
    expect(approvalBlockReason(claim({ amount: 20000 }), { ...ctx, orgSettings: { firm_type: 'proprietorship' } })).toBeNull();
  });
  it('does not block below the threshold, or when pending, rejected or missing status', () => {
    for (const status of ['pending', 'rejected', undefined]) {
      expect(approvalBlockReason(claim({ amount: 500, partner_approval_status: status }), ctx)).toBeNull();
    }
    expect(approvalBlockReason(claim({ amount: 10000, partner_approval_status: 'pending' }), ctx)).toBeNull();
  });
  it('blocks your own claim in a partnership firm', () => expect(approvalBlockReason(claim({ employee_id: 'me' }), ctx).code).toBe('own-claim'));
});

describe('bulkApprovalReport', () => {
  it('summarises', () => {
    expect(bulkApprovalReport({ approved: 7, skipped: ['fy-locked', 'partner-pending'], failed: 0 })).toBe('Approved 7. Skipped 2: 1 in a closed year, 1 awaiting partner approval.');
    expect(bulkApprovalReport({ approved: 3, skipped: [], failed: 1 })).toBe('Approved 3. 1 could not be saved.');
  });
});
