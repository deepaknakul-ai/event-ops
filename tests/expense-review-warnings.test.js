import { describe, it, expect } from 'vitest';
import { reviewWarnings } from '../src/utils/expenseReview/warnings.js';
const seg = (o) => ({ employeeId: 'e1', in: '09:00', out: '18:00', noCheckout: false, location: 'Site', projectId: 'p1', projectName: 'Sharma Wedding', autoClosed: false, corrected: false, ...o });
const project = { id: 'p1', setup_date: '2026-12-11', start_date: '2026-12-12', end_date: '2026-12-15', assigned_employees: ['e1'] };
const claim = (o) => ({ id: 'x1', employee_id: 'e1', project_id: 'p1', is_general: false, date: '2026-12-13', category: 'Food', amount: 1200, status: 'Pending', proof_url: '', ...o });
const base = (o = {}) => ({ project, employeeId: 'e1', attendance: { state: 'present', segments: [seg()] }, expenses: [], canSeeMoney: true, money: { isPackage: false, heads: [] }, ...o });
const codes = (c, ctx) => reviewWarnings(c, ctx).map((w) => w.code);

describe('reviewWarnings', () => {
  it('a clean claim has no warnings', () => expect(codes(claim(), base())).toEqual([]));
  it('W1 no check-in, but not when attendance is not used or the submitter is unlinked', () => {
    expect(reviewWarnings(claim(), base({ attendance: { state: 'none', segments: [] } }))[0]).toEqual({ code: 'no-checkin', text: 'No check-in that day' });
    for (const state of ['not-used', 'company-off', 'unlinked']) expect(codes(claim(), base({ attendance: { state, segments: [] } }))).toEqual([]);
  });
  it('W2 elsewhere: HQ, remote, other project; silent on a site log with no project', () => {
    const w = (s) => reviewWarnings(claim(), base({ attendance: { state: 'present', segments: [seg(s)] } })).find((x) => x.code === 'elsewhere');
    expect(w({ location: 'HQ', projectId: null, projectName: null }).text).toBe('Checked in at HQ that day');
    expect(w({ location: 'Remote', projectId: null, projectName: null }).text).toBe('Worked remote that day');
    expect(w({ projectId: 'p9', projectName: 'Mehta Expo' }).text).toBe('Checked in at Mehta Expo that day');
    expect(w({ projectId: null, projectName: null })).toBeUndefined();
  });
  it('W2 and W7 never print null when a site log has a project id but no name', () => {
    const nameless = [seg({ projectId: 'p9', projectName: null })];
    const att = { state: 'present', segments: nameless };
    expect(reviewWarnings(claim(), base({ attendance: att })).find((x) => x.code === 'elsewhere').text).toBe('Checked in at another job that day');
    expect(reviewWarnings(claim({ is_general: true, project_id: '' }), base({ project: null, attendance: att }))[0].text).toBe('Checked in at another job that day. Should this go to that job?');
    const projectsById = new Map([['p9', { project_name: 'Mehta Expo' }]]);
    expect(reviewWarnings(claim(), base({ attendance: att, projectsById })).find((x) => x.code === 'elsewhere').text).toBe('Checked in at Mehta Expo that day');
    expect(reviewWarnings(claim({ is_general: true, project_id: '' }), base({ project: null, attendance: att, projectsById }))[0].text).toBe('Checked in at Mehta Expo that day. Should this go to that job?');
  });
  it('W2 names the other job in preference to an earlier HQ log', () => {
    const att = { state: 'present', segments: [seg({ location: 'HQ', projectId: null, projectName: null }), seg({ projectId: 'p9', projectName: 'Mehta Expo' })] };
    expect(reviewWarnings(claim(), base({ attendance: att })).find((x) => x.code === 'elsewhere').text).toBe('Checked in at Mehta Expo that day');
  });
  it('a claim with an empty project_id and is_general false is General Ops (W7)', () => {
    const g = claim({ project_id: '', is_general: false });
    expect(codes(g, base({ project: null }))).toEqual(['general-on-site']);
  });
  it('W3 allows one travel day either side', () => {
    expect(codes(claim({ date: '2026-12-10' }), base())).toEqual([]);
    expect(codes(claim({ date: '2026-12-16' }), base())).toEqual([]);
    expect(reviewWarnings(claim({ date: '2026-12-09' }), base({ attendance: { state: 'not-used', segments: [] } }))[0])
      .toEqual({ code: 'outside-dates', text: "Claim date is outside the job's dates (11-12-2026 – 15-12-2026)" });
  });
  it('W4 only when a team list exists and the submitter is linked', () => {
    expect(codes(claim(), base({ project: { ...project, assigned_employees: ['e2'] } }))).toContain('not-on-team');
    expect(codes(claim(), base({ project: { ...project, assigned_employees: [] } }))).not.toContain('not-on-team');
    expect(codes(claim(), base({ project: { ...project, assigned_employees: ['e2'] }, employeeId: null }))).not.toContain('not-on-team');
  });
  it('W5 repeats: same person, date, category and amount (string or number), or the same bill; excluded claims do not count', () => {
    const twin = { ...claim(), id: 'x0', amount: '1200', status: 'Approved' };
    expect(reviewWarnings(claim(), base({ expenses: [twin] })).find((w) => w.code === 'repeat').text).toBe('Possible repeat of a claim on 13-12-2026 (Approved)');
    expect(codes(claim(), base({ expenses: [{ ...twin, status: 'Rejected' }] }))).not.toContain('repeat');
    expect(codes(claim({ proof_url: 'u1' }), base({ expenses: [{ ...claim({ proof_url: 'u1', amount: 50, category: 'Fuel' }), id: 'x0' }] }))).toContain('repeat');
    expect(codes(claim(), base({ expenses: [{ ...claim({ amount: 50, category: 'Fuel' }), id: 'x0' }] }))).not.toContain('repeat');
  });
  it('W6 needs money visibility, a non-package job and a billed head', () => {
    const money = { isPackage: false, heads: [{ key: 'food', label: 'Food', billed: 1000, approved: 0, pending: 1200, over: 200, notInQuote: false }] };
    expect(reviewWarnings(claim(), base({ money })).find((w) => w.code === 'over-billed').text).toBe('Food over what was billed by ₹200.00');
    expect(codes(claim(), base({ money, canSeeMoney: false }))).not.toContain('over-billed');
    expect(codes(claim(), base({ money: { ...money, isPackage: true } }))).not.toContain('over-billed');
    const lodging = { isPackage: false, heads: [{ key: 'lodging', label: 'Lodging', billed: 0, approved: 0, pending: 3000, over: 3000, notInQuote: true }] };
    expect(reviewWarnings(claim({ category: 'Lodging' }), base({ money: lodging })).find((w) => w.code === 'over-billed').text).toBe("Lodging isn't in the quote");
  });
  it('W7 General Ops claim while on a job site', () => {
    const g = claim({ is_general: true, project_id: '' });
    expect(reviewWarnings(g, base({ project: null }))).toEqual([{ code: 'general-on-site', text: 'Checked in at Sharma Wedding that day. Should this go to that job?' }]);
    expect(codes(g, base({ project: null, attendance: { state: 'present', segments: [seg({ projectId: null, projectName: null })] } }))).toEqual([]);
  });
  it('a claim whose project no longer exists gets no project warnings and does not throw', () => {
    expect(codes(claim(), base({ project: null }))).toEqual([]);
  });
});
