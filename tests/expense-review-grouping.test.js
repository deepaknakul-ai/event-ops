import { describe, it, expect } from 'vitest';
import {
  GENERAL_KEY, resolveSubmitter, filterClaims, groupClaims, generalOpsBaseline,
} from '../src/utils/expenseReview/grouping.js';

const employees = [{ id: 'e1', name: 'Rahul' }, { id: 'e2', name: 'Asha' }];

describe('resolveSubmitter', () => {
  it('matches by employee id', () => {
    expect(resolveSubmitter('e1', { employees, user: null, currentEmpId: 'e2' }))
      .toMatchObject({ key: 'e1', id: 'e1', name: 'Rahul', linked: true });
  });
  it("maps the viewer's auth uid to the viewer's employee", () => {
    const r = resolveSubmitter('uid-9', { employees, user: { uid: 'uid-9' }, currentEmpId: 'e2' });
    expect(r.name).toBe('Asha');
    expect(r.linked).toBe(true);
  });
  it('labels an unknown id as unlinked', () => {
    expect(resolveSubmitter('abcdef123', { employees, user: { uid: 'x' }, currentEmpId: 'e2' }))
      .toEqual({ key: 'abcdef123', id: null, name: 'Unlinked submitter (abcdef…)', linked: false });
  });
});

describe('filterClaims', () => {
  const base = { employee: '', project: '', from: '', to: '', category: '', warningsOnly: false, ownedOnly: false };
  const ctx = {
    submitterKey: (c) => c.employee_id,
    warningsById: new Map([['c1', [{ code: 'W1', text: 't' }]], ['c2', []]]),
    ownedProjectIds: new Set(['mine']),
  };
  const claims = [
    { id: 'c1', employee_id: 'e1', project_id: 'mine', date: '2026-12-11', category: 'Food' },
    { id: 'c2', employee_id: 'e2', project_id: 'other', date: '2026-12-12', category: 'Fuel' },
    { id: 'c3', employee_id: 'e1', project_id: '', is_general: true, date: '2026-12-13', category: 'Food' },
    { id: 'c4', employee_id: 'e1', project_id: 'mine', date: '2026-12-14', category: 'Food' },
  ];
  const ids = (f) => filterClaims(claims, { ...base, ...f }, ctx).map((c) => c.id);

  it('ownedOnly keeps owned and General Ops, drops others', () => {
    expect(ids({ ownedOnly: true })).toEqual(['c1', 'c3', 'c4']);
  });
  it('project GENERAL_KEY keeps only General Ops', () => {
    expect(ids({ project: GENERAL_KEY })).toEqual(['c3']);
  });
  it('date range is inclusive at both ends', () => {
    expect(ids({ from: '2026-12-12', to: '2026-12-13' })).toEqual(['c2', 'c3']);
  });
  it('warningsOnly keeps claims with warnings', () => {
    expect(ids({ warningsOnly: true })).toEqual(['c1']);
  });
  it('employee and category filters', () => {
    expect(ids({ employee: 'e2' })).toEqual(['c2']);
    expect(ids({ category: 'Fuel' })).toEqual(['c2']);
  });
});

describe('groupClaims', () => {
  const projectsById = new Map([['A', { id: 'A', project_name: 'Alpha' }], ['B', { id: 'B', project_name: 'Beta' }]]);
  const submitterOf = (c) => ({ key: c.employee_id, name: c.employee_id === 'e1' ? 'Rahul' : 'Asha' });
  const ctx = { projectsById, submitterOf };
  const mk = (id, project_id, date, amount, extra = {}) => ({
    id, employee_id: 'e1', project_id, is_general: !project_id, date, amount, created_at: `${date}T10:00:00Z`, ...extra,
  });

  it('project view orders by oldest, then Unknown, then General Ops', () => {
    const claims = [
      mk('a2', 'A', '2026-12-14', '100'), mk('a1', 'A', '2026-12-12', '50'),
      mk('b1', 'B', '2026-12-10', 200),
      mk('z1', 'ZZ', '2026-12-01', 10),
      mk('g1', '', '2026-11-01', 5),
    ];
    const g = groupClaims(claims, 'project', ctx);
    expect(g.map((x) => x.title)).toEqual(['Beta', 'Alpha', 'Unknown project', 'General Ops (no project)']);
    expect(g.map((x) => x.kind)).toEqual(['project', 'project', 'missing-project', 'general']);
    expect(g[1].claims.map((c) => c.id)).toEqual(['a1', 'a2']);
    expect(g[1].total).toBe(150);
    expect(g[1].oldestDate).toBe('2026-12-12');
  });

  it('employee view counts distinct non-general projects', () => {
    const claims = [mk('1', 'p1', '2026-12-01', 1), mk('2', 'p1', '2026-12-02', 1), mk('3', 'p2', '2026-12-03', 1), mk('4', '', '2026-12-04', 1)];
    const g = groupClaims(claims, 'employee', ctx);
    expect(g).toHaveLength(1);
    expect(g[0].projectCount).toBe(2);
    expect(g[0].title).toBe('Rahul');
  });

  it('date view is oldest first; none is one group', () => {
    const claims = [mk('2', 'A', '2026-12-05', 1), mk('1', 'A', '2026-12-03', 1)];
    expect(groupClaims(claims, 'date', ctx).map((x) => x.key)).toEqual(['2026-12-03', '2026-12-05']);
    const none = groupClaims(claims, 'none', ctx);
    expect(none).toHaveLength(1);
    expect(none[0].kind).toBe('all');
  });
});

describe('generalOpsBaseline', () => {
  const g = (amount, date, status = 'Approved', extra = {}) => ({ is_general: true, project_id: '', amount, date, status, ...extra });
  it('computes month totals and 3-month average', () => {
    const r = generalOpsBaseline([
      g(3000, '2026-09-10'), g(6000, '2026-10-10'), g('9000', '2026-11-30'),
      g(100, '2026-12-02'), g(50, '2026-12-05', 'Clarification'),
      g(999, '2026-12-06', 'Rejected'),
      { is_general: false, project_id: 'p', amount: 777, date: '2026-12-07', status: 'Approved' },
      g(5000, '2026-08-31'),
    ], '2026-12-20');
    expect(r).toEqual({ monthApproved: 100, monthPending: 50, avg3: 6000 });
  });
  it('wraps across the year boundary', () => {
    expect(generalOpsBaseline([g(300, '2026-12-01'), g(600, '2026-11-01'), g(900, '2026-10-01')], '2027-01-15').avg3).toBe(600);
  });
});
