import { describe, it, expect } from 'vitest';
import {
  buildRecurringRows, postableDue, isTemplateRule, scheduleText,
  recurringRunId, recurringVoucher, rulePostBlocker,
} from '../src/utils/recurringView.js';

const TODAY = '2026-12-19';
const rent = { id: 'r1', name: 'Office Rent', frequency: 'monthly', interval: 1, dayOfMonth: 1, startDate: '2026-10-01', active: true, template: { narration: 'Office rent', debitAccount: 'Rent Expense', creditAccount: 'Bank', amount: 50000 } };
const later = { ...rent, id: 'r2', name: 'AMC', startDate: '2027-02-10' };
const paused = { ...rent, id: 'r3', name: 'Old EMI', active: false };
const ended = { ...rent, id: 'r4', name: 'Short Lease', startDate: '2026-04-01', endDate: '2026-06-30', lastRunDate: '2026-06-01' };
const fromTemplate = { id: 'r5', name: 'Recurring · Salary', frequency: 'monthly', interval: 1, startDate: '2026-11-05', active: true, template_id: 't1' };

describe('buildRecurringRows', () => {
  it('gives the page the rule itself, with the dates that are due', () => {
    const { due } = buildRecurringRows([rent], TODAY);
    expect(due).toHaveLength(1);
    expect(due[0].rule).toBe(rent);
    expect(due[0].rule.name).toBe('Office Rent');
    expect(due[0].runs).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(due[0].next).toBe('2027-01-01');
  });

  it('lists a rule that is not due yet under upcoming, with its next date', () => {
    const { due, upcoming } = buildRecurringRows([later], TODAY);
    expect(due).toHaveLength(0);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0].next).toBe('2027-02-10');
  });

  it('still lists paused and finished rules, so they can be resumed or deleted', () => {
    const { due, upcoming, idle } = buildRecurringRows([paused, ended], TODAY);
    expect(due).toHaveLength(0);
    expect(upcoming).toHaveLength(0);
    expect(idle.map((r) => [r.rule.id, r.reason])).toEqual([['r3', 'paused'], ['r4', 'ended']]);
  });

  it('puts every rule in exactly one list', () => {
    const rules = [rent, later, paused, ended, fromTemplate];
    const { due, upcoming, idle } = buildRecurringRows(rules, TODAY);
    expect([...due, ...upcoming, ...idle].map((r) => r.rule.id).sort()).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
  });

  it('marks a schedule made from a template as automatic', () => {
    const { due } = buildRecurringRows([fromTemplate], TODAY);
    expect(due[0].auto).toBe(true);
    expect(isTemplateRule(fromTemplate)).toBe(true);
    expect(isTemplateRule(rent)).toBe(false);
  });

  it('copes with no rules', () => {
    expect(buildRecurringRows(undefined, TODAY)).toEqual({ due: [], upcoming: [], idle: [] });
  });
});

describe('postableDue', () => {
  it('counts only rules a person has to post; template schedules are drafted by the server', () => {
    expect(postableDue([rent, fromTemplate, later, paused], TODAY).map((r) => r.rule.id)).toEqual(['r1']);
  });
});

describe('scheduleText', () => {
  it('names the day the runs really fall on: the day of the start date', () => {
    expect(scheduleText({ frequency: 'monthly', interval: 1, dayOfMonth: 1, startDate: '2026-03-20' })).toBe('every month on day 20');
    expect(scheduleText({ frequency: 'monthly', interval: 3, startDate: '2026-03-20' })).toBe('every 3 months on day 20');
    expect(scheduleText({ frequency: 'quarterly', interval: 1, startDate: '2026-04-01' })).toBe('every quarter on day 1');
  });

  it('says what happens in shorter months', () => {
    expect(scheduleText({ frequency: 'monthly', interval: 1, startDate: '2026-01-31' })).toBe('every month on day 31 (earlier in shorter months)');
  });

  it('names the weekday of the start date for a weekly rule', () => {
    expect(scheduleText({ frequency: 'weekly', interval: 1, dayOfWeek: 1, startDate: '2026-12-17' })).toBe('every week on Thu');
    expect(scheduleText({ frequency: 'weekly', interval: 2, startDate: '2026-12-14' })).toBe('every 2 weeks on Mon');
  });

  it('covers daily and yearly', () => {
    expect(scheduleText({ frequency: 'daily', interval: 1, startDate: '2026-12-01' })).toBe('every day');
    expect(scheduleText({ frequency: 'daily', interval: 2, startDate: '2026-12-01' })).toBe('every 2 days');
    expect(scheduleText({ frequency: 'yearly', interval: 1, startDate: '2026-04-01' })).toBe('every year on 1 Apr');
  });
});

describe('posting a run', () => {
  it('gives each run of a rule one fixed voucher id, so it cannot be saved twice', () => {
    expect(recurringRunId('r1', '2026-10-01')).toBe('rec_r1_2026-10-01');
    expect(recurringRunId('r1', '2026-10-01')).toBe(recurringRunId('r1', '2026-10-01'));
    expect(recurringRunId('r1', '2026-11-01')).not.toBe(recurringRunId('r1', '2026-10-01'));
  });

  it('builds the voucher for a run', () => {
    expect(recurringVoucher(rent, '2026-10-01', { voucherNo: 'JV-0007-2026-27', uid: 'u1', now: '2026-12-19T10:00:00.000Z' })).toEqual({
      voucher_no: 'JV-0007-2026-27', fy: '2026-27', date: '2026-10-01', narration: 'Office rent', source: 'recurring_rule', status: 'posted',
      entries: [{ debitAccount: 'Rent Expense', creditAccount: 'Bank', amount: 50000 }],
      recurring_rule_id: 'r1', recurring_run_date: '2026-10-01', created_by: 'u1', created_at: '2026-12-19T10:00:00.000Z',
    });
  });

  it('falls back to the rule name for the narration', () => {
    const v = recurringVoucher({ ...rent, template: { ...rent.template, narration: '' } }, '2026-10-01', { voucherNo: 'X', uid: '', now: 'n' });
    expect(v.narration).toBe('Office Rent');
  });

  it('refuses a rule that cannot make a proper voucher', () => {
    expect(rulePostBlocker(rent)).toBe('');
    expect(rulePostBlocker({ ...rent, template: { ...rent.template, amount: 0 } })).toMatch(/amount/i);
    expect(rulePostBlocker({ ...rent, template: { ...rent.template, creditAccount: '' } })).toMatch(/account/i);
    expect(rulePostBlocker({ ...rent, template: { ...rent.template, creditAccount: 'Rent Expense' } })).toMatch(/differ/i);
    expect(rulePostBlocker({ ...rent, template: undefined })).toMatch(/account/i);
    expect(rulePostBlocker(fromTemplate)).toMatch(/automatic/i);
  });
});
