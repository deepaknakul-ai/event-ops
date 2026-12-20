// Approval-review warnings (spec §6.5). Warnings only inform; they never block a claim.
import { projectOccupancyWindow, fmtDate, formatCurrency } from '../helpers.js';
import { isExpenseExcludedStatus } from '../expenseMaster.js';
import { addDaysKey } from './attendance.js';
import { costHeadOf } from './money.js';
import { isGeneralClaim } from './grouping.js';

export const TRAVEL_DAY_ALLOWANCE = 1;

const jobName = (s, ctx) => s.projectName || ctx?.projectsById?.get(s.projectId)?.project_name || 'another job';

const elsewhereText = (segments, projectId, ctx) => {
  const onSite = (s) => s.location === 'Site';
  // On the job, or a site log with no project (could have been this job): nothing to flag.
  if (segments.some((s) => onSite(s) && (!s.projectId || s.projectId === projectId))) return null;
  // Prefer a Site log at another job over HQ or Remote when the day has several logs.
  const s = segments.find(onSite) || segments[0];
  if (!s) return null;
  if (s.location === 'HQ') return 'Checked in at HQ that day';
  if (s.location === 'Remote') return 'Worked remote that day';
  return `Checked in at ${jobName(s, ctx)} that day`;
};

const findRepeat = (claim, expenses) => {
  const matches = (expenses || [])
    .filter((o) => o.id !== claim.id && !isExpenseExcludedStatus(o.status))
    .filter((o) => {
      const sameClaim = o.employee_id === claim.employee_id && o.date === claim.date
        && o.category === claim.category && Number(o.amount) === Number(claim.amount);
      const sameBill = !!claim.proof_url && o.proof_url === claim.proof_url;
      return sameClaim || sameBill;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return matches[0] || null;
};

export const reviewWarnings = (claim, ctx) => {
  const { project, employeeId, attendance, expenses, canSeeMoney, money } = ctx;
  const out = [];
  const add = (code, text) => out.push({ code, text });
  const general = isGeneralClaim(claim);
  const forProject = !general && !!project;
  const state = attendance?.state;
  const checkable = state === 'none' || state === 'present';
  const segments = attendance?.segments || [];

  if (checkable && state === 'none') add('no-checkin', 'No check-in that day');

  if (checkable && forProject && state === 'present') {
    const text = elsewhereText(segments, project.id, ctx);
    if (text) add('elsewhere', text);
  }

  if (forProject) {
    const win = projectOccupancyWindow(project);
    if (win && (claim.date < addDaysKey(win.start, -TRAVEL_DAY_ALLOWANCE) || claim.date > addDaysKey(win.end, TRAVEL_DAY_ALLOWANCE))) {
      add('outside-dates', `Claim date is outside the job's dates (${fmtDate(win.start)} – ${fmtDate(win.end)})`);
    }
    const team = project.assigned_employees || [];
    if (employeeId && team.length > 0 && !team.includes(employeeId)) add('not-on-team', "Not on this job's team list");
  }

  const twin = findRepeat(claim, expenses);
  if (twin) add('repeat', `Possible repeat of a claim on ${fmtDate(twin.date)} (${twin.status})`);

  if (forProject && canSeeMoney && money && !money.isPackage) {
    const head = costHeadOf(claim.category);
    const row = head === 'other' ? null : (money.heads || []).find((h) => h.key === head);
    if (row?.notInQuote) add('over-billed', `${row.label} isn't in the quote`);
    else if (row && row.billed != null && row.over > 0) add('over-billed', `${row.label} over what was billed by ${formatCurrency(row.over)}`);
  }

  if (checkable && general) {
    const s = segments.find((x) => x.location === 'Site' && x.projectId);
    if (s) add('general-on-site', `Checked in at ${jobName(s, ctx)} that day. Should this go to that job?`);
  }

  return out;
};
