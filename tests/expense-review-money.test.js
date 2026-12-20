import { describe, it, expect } from 'vitest';
import { costHeadOf, billedByHead, projectMoneySummary } from '../src/utils/expenseReview/money.js';
import { canSeeProjectMoney } from '../src/utils/projectAccess.js';

const project = {
  id: 'p1', client_owner_id: 'm1', created_by: 'x',
  logistics_costs: { travel: { amount: 5000, gst: 18 }, transport: { lines: [{ amount: 3000, gst: 18 }] }, food: { amount: 12000, gst: 5 } },
  reimbursable_expenses: [{ category: 'Lodging', amount: 2000 }],
};
const c = (o) => ({ project_id: 'p1', status: 'Pending', ...o });

describe('cost heads', () => {
  it('maps categories, including unknown ones, to "other"', () => {
    expect(['Travel', 'Fuel', 'Local Transport', 'Food', 'Lodging', 'Labour', 'Consumables', 'Misc', 'Stage hire'].map(costHeadOf))
      .toEqual(['travel', 'travel', 'travel', 'food', 'lodging', 'labour', 'other', 'other', 'other']);
  });
  it('billed amounts are before GST and include costs billed at actuals', () => {
    expect(billedByHead(project)).toEqual({ travel: 8000, food: 12000, lodging: 2000, labour: 0 });
  });
});

describe('projectMoneySummary', () => {
  const expenses = [
    c({ category: 'Travel', amount: '6900', status: 'Approved' }),   // string amount
    c({ category: 'Fuel', amount: 1950 }),
    c({ category: 'Lodging', amount: 3000, status: 'Clarification' }),
    c({ category: 'Labour', amount: 500 }),
    c({ category: 'Misc', amount: 400 }),
    c({ category: 'Food', amount: 9999, status: 'Rejected' }),      // legacy excluded status
    c({ category: 'Food', amount: 9999, status: 'Disapproved' }),
    c({ category: 'Food', amount: 9999, is_general: true }),
    c({ category: 'Food', amount: 9999, project_id: 'p2' }),
  ];
  it('ignores a claim with an empty project_id even when is_general is false', () => {
    const s = projectMoneySummary({ ...project, id: '' }, [c({ project_id: '', is_general: false, category: 'Food', amount: 500, status: 'Approved' })]);
    expect(s).toMatchObject({ approved: 0, pending: 0 });
  });
  it('builds the billed-vs-claimed rows', () => {
    const s = projectMoneySummary(project, expenses);
    expect(s).toMatchObject({ approved: 6900, pending: 5850, isPackage: false, packagePct: null });
    expect(s.heads).toEqual([
      { key: 'travel', label: 'Travel & transport', billed: 8000, approved: 6900, pending: 1950, over: 850, notInQuote: false },
      { key: 'food', label: 'Food', billed: 12000, approved: 0, pending: 0, over: 0, notInQuote: false },
      { key: 'lodging', label: 'Lodging', billed: 2000, approved: 0, pending: 3000, over: 1000, notInQuote: false },
      { key: 'labour', label: 'Labour', billed: 0, approved: 0, pending: 500, over: 500, notInQuote: true },
      { key: 'other', label: 'Other', billed: null, approved: 0, pending: 400, over: 0, notInQuote: false },
    ]);
  });
  it('package jobs get a percentage and no rows', () => {
    const s = projectMoneySummary({ ...project, package_cost: '100000' }, expenses);
    expect(s).toMatchObject({ isPackage: true, packagePrice: 100000, packagePct: 13, heads: [] });
  });
});

describe('canSeeProjectMoney', () => {
  it('admin and accountant always; a manager only on a project they own', () => {
    expect(canSeeProjectMoney(project, { role: 'admin', currentEmpId: 'z' })).toBe(true);
    expect(canSeeProjectMoney(project, { role: 'accountant', currentEmpId: 'z' })).toBe(true);
    expect(canSeeProjectMoney(project, { role: 'manager', currentEmpId: 'm1' })).toBe(true);
    expect(canSeeProjectMoney(project, { role: 'manager', currentEmpId: 'm2' })).toBe(false);
    expect(canSeeProjectMoney(project, { role: 'tech', currentEmpId: 'm1' })).toBe(false);
  });
});
