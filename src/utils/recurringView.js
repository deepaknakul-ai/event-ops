// What the Recurring Entries page shows and posts. Kept apart from the page so
// it can be tested: the page once handed its tables the wrong objects, which
// left every row blank and every button dead, and no test noticed.
import { dueRuns, computeNextRun } from './aiAccountant/recurring.js';
import { getFYFromDate } from './helpers.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A schedule made from a journal template. The server turns its runs into
 *  drafts every night; it carries no accounts or amount of its own. */
export const isTemplateRule = (rule) => !!(rule && rule.template_id);

/**
 * Sort the rules into the page's three lists. Every rule lands in exactly one,
 * so a paused or finished rule can still be resumed, edited or deleted.
 * Each row is { rule, runs, next, auto } — `rule` is the saved rule itself.
 */
export const buildRecurringRows = (rules, today) => {
  const due = []; const upcoming = []; const idle = [];
  (rules || []).forEach((rule) => {
    if (!rule) return;
    const runs = dueRuns(rule, today);
    const next = computeNextRun(rule, today);
    const row = { rule, runs, next, auto: isTemplateRule(rule) };
    if (runs.length) due.push(row);
    else if (next) upcoming.push(row);
    else idle.push({ ...row, reason: rule.active === false ? 'paused' : 'ended' });
  });
  return { due, upcoming, idle };
};

/** Due rules a person has to post (template schedules are drafted by the server). */
export const postableDue = (rules, today) => buildRecurringRows(rules, today).due.filter((row) => !row.auto);

/**
 * The schedule in words. Runs fall on the day of the START DATE (the engine
 * steps forward from it), so that is the day named here — not the separate
 * "day of month / day of week" fields, which the engine has never used.
 */
export const scheduleText = (rule) => {
  const n = Math.max(1, Number(rule && rule.interval) || 1);
  const [y, m, d] = String((rule && rule.startDate) || '').split('-').map(Number);
  const start = y && m && d ? new Date(y, m - 1, d) : null;
  const every = (one, many) => (n > 1 ? `every ${n} ${many}` : `every ${one}`);
  const day = start ? ` on day ${d}${d > 28 ? ' (earlier in shorter months)' : ''}` : '';
  switch (rule && rule.frequency) {
    case 'daily': return every('day', 'days');
    case 'weekly': return every('week', 'weeks') + (start ? ` on ${WEEKDAYS[start.getDay()]}` : '');
    case 'monthly': return every('month', 'months') + day;
    case 'quarterly': return every('quarter', 'quarters') + day;
    case 'yearly': return every('year', 'years') + (start ? ` on ${d} ${MONTHS[m - 1]}` : '');
    default: return String((rule && rule.frequency) || '');
  }
};

/** One fixed voucher id per rule per run date: the same run cannot be saved twice. */
export const recurringRunId = (ruleId, runDate) => `rec_${ruleId}_${runDate}`;

/** The journal voucher for one run of a rule. */
export const recurringVoucher = (rule, runDate, { voucherNo, uid, now }) => ({
  voucher_no: voucherNo,
  fy: getFYFromDate(runDate),
  date: runDate,
  narration: rule.template?.narration || rule.name || 'Recurring entry',
  source: 'recurring_rule',
  status: 'posted',
  entries: [{
    debitAccount: rule.template.debitAccount,
    creditAccount: rule.template.creditAccount,
    amount: Number(rule.template.amount),
  }],
  recurring_rule_id: rule.id,
  recurring_run_date: runDate,
  created_by: uid || '',
  created_at: now,
});

/** Why a rule cannot be posted from the page, or '' when it can. */
export const rulePostBlocker = (rule) => {
  if (isTemplateRule(rule)) return 'This schedule is automatic: the server makes its drafts every night.';
  const t = (rule && rule.template) || {};
  if (!t.debitAccount || !t.creditAccount) return 'This rule has no debit or credit account. Edit the rule first.';
  if (t.debitAccount === t.creditAccount) return 'Debit and credit accounts must differ. Edit the rule first.';
  if (!(Number(t.amount) > 0)) return 'This rule has no amount. Edit the rule first.';
  return '';
};
