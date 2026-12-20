import { sumLogisticsRecord } from '../helpers';
import { isExpenseExcludedStatus } from '../expenseMaster';
import { isGeneralClaim } from './grouping';

export const COST_HEADS = [
  { key: 'travel', label: 'Travel & transport', logistics: ['travel', 'transport'], categories: ['Travel', 'Fuel', 'Local Transport'] },
  { key: 'food', label: 'Food', logistics: ['food'], categories: ['Food'] },
  { key: 'lodging', label: 'Lodging', logistics: ['accommodation'], categories: ['Lodging'] },
  { key: 'labour', label: 'Labour', logistics: ['labour'], categories: ['Labour'] },
];

const num = (x) => Number(x) || 0;

export const costHeadOf = (category) =>
  COST_HEADS.find((h) => h.categories.includes(category))?.key || 'other';

export const isPackageProject = (project) => Number(project?.package_cost) > 0;

// What the job billed the client, before GST, per cost head.
export const billedByHead = (project) => {
  const out = {};
  COST_HEADS.forEach((h) => {
    out[h.key] = h.logistics.reduce(
      (sum, k) => sum + num(sumLogisticsRecord(project?.logistics_costs?.[k]).amount), 0);
  });
  (project?.reimbursable_expenses || []).forEach((e) => {
    const k = costHeadOf(e?.category);
    if (k !== 'other') out[k] += num(e?.amount);
  });
  return out;
};

export const projectMoneySummary = (project, expenses) => {
  const claims = (expenses || []).filter((e) =>
    e.project_id === project.id && !isGeneralClaim(e) && !isExpenseExcludedStatus(e.status));
  const zero = () => ({ approved: 0, pending: 0 });
  const by = { travel: zero(), food: zero(), lodging: zero(), labour: zero(), other: zero() };
  let approved = 0, pending = 0;
  claims.forEach((e) => {
    const amt = num(e.amount);
    const bucket = by[costHeadOf(e.category)];
    if (e.status === 'Approved') { bucket.approved += amt; approved += amt; }
    else if (e.status === 'Pending' || e.status === 'Clarification') { bucket.pending += amt; pending += amt; }
  });
  const isPackage = isPackageProject(project);
  const packagePrice = num(project?.package_cost);
  const packagePct = isPackage ? Math.round(((approved + pending) / packagePrice) * 100) : null;
  let heads = [];
  if (!isPackage) {
    const billed = billedByHead(project);
    heads = COST_HEADS.map((h) => {
      const { approved: a, pending: p } = by[h.key];
      const b = billed[h.key];
      return { key: h.key, label: h.label, billed: b, approved: a, pending: p,
        over: Math.max(0, a + p - b), notInQuote: b === 0 && a + p > 0 };
    });
    heads.push({ key: 'other', label: 'Other', billed: null, approved: by.other.approved,
      pending: by.other.pending, over: 0, notInQuote: false });
    heads = heads.filter((r) => (r.billed || 0) > 0 || r.approved + r.pending > 0);
  }
  return { approved, pending, isPackage, packagePrice, packagePct, heads };
};
