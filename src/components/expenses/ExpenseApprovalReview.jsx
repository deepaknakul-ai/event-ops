import React, { useCallback, useMemo, useState } from 'react';
import { featureOn } from '../../utils/entitlements';
import { can } from '../../utils/permissions';
import { buildExpenseMaster } from '../../utils/expenseMaster';
import { getProjectGrandTotal } from '../../utils/helpers';
import { useSingleFlight } from '../../utils/useSingleFlight';
import { isProjectOwner, canSeeProjectMoney } from '../../utils/projectAccess';
import { buildAttendanceIndex, attendanceFor, rosterFor, localDateKey } from '../../utils/expenseReview/attendance';
import { projectMoneySummary } from '../../utils/expenseReview/money';
import { reviewWarnings } from '../../utils/expenseReview/warnings';
import { approvalBlockReason } from '../../utils/expenseReview/approvalChecks';
import { GENERAL_KEY, isGeneralClaim as isGeneral, resolveSubmitter, filterClaims, groupClaims, generalOpsBaseline } from '../../utils/expenseReview/grouping';
import ApprovalGroupHeader, { ApprovalDateLine } from './ApprovalGroupHeader';
import ApprovalClaimRow from './ApprovalClaimRow';

// Expenses → Approvals (spec §6). Everything heavy is worked out once in the memos
// below; rows and headers only format what they are given.

const TABS = ['Pending', 'Clarification', 'Disapproved'];
const GROUP_BY = [['project', 'Project'], ['employee', 'Employee'], ['date', 'Date'], ['none', 'None']];
const EMPTY_FILTERS = { employee: '', project: '', from: '', to: '', category: '', warningsOnly: false };
const CLAIMS_PER_PAGE = 20; // None view, as today
const GROUPS_PER_PAGE = 10; // grouped views page through groups
const NO_WARNINGS = [];

const num = (v) => Number(v) || 0;
const projectTitle = (p, id) => (p ? (p.project_name || p.name || p.title || id) : 'Unknown project');

const readFlag = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* storage unavailable */ } };

// Keep a chosen filter value in its dropdown even when this tab has no claim for it.
const withSelected = (options, value, label) =>
  (!value || options.some((o) => o.value === value) ? options : [...options, { value, label }]);

// W5 (repeat) only matches claims with the same submitter and date, or the same bill.
// Hand reviewWarnings just those, so each of ~500 claims doesn't scan every expense.
const repeatCandidates = (expenses) => {
  const byEmpDate = new Map();
  const byProof = new Map();
  const add = (m, k, e) => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
  expenses.forEach((e) => {
    add(byEmpDate, `${e.employee_id}|${e.date}`, e);
    if (e.proof_url) add(byProof, e.proof_url, e);
  });
  return (c) => {
    const same = byEmpDate.get(`${c.employee_id}|${c.date}`) || [];
    const bill = c.proof_url ? (byProof.get(c.proof_url) || []) : [];
    return bill.length ? [...new Set([...same, ...bill])] : same;
  };
};

const selectCls = 'w-full rounded border p-2 text-sm text-black';
const labelCls = 'block text-xs font-medium text-slate-500 mb-1';

function FilterSelect({ label, value, onChange, allLabel, options }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function ClaimGroup({ entry, isList, showProject, rowProps, nameOf, busy, onApproveClean }) {
  const colSpan = showProject ? 9 : 8;
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      {!isList && (
        <ApprovalGroupHeader group={entry.group} info={entry.info} nameOf={nameOf}
          clean={entry.clean} onApproveClean={onApproveClean} busy={busy} />
      )}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-sm">
          {isList && (
            <thead className="bg-slate-50 text-slate-700 font-semibold">
              <tr>
                <th className="p-3 w-10" />
                <th className="p-3">Date</th>
                <th className="p-3">Employee</th>
                {showProject && <th className="p-3">Project / Type</th>}
                <th className="p-3">Category</th>
                <th className="p-3">Attendance</th>
                <th className="p-3 text-center">Proof</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3 text-center">Actions</th>
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-slate-100">
            {entry.sections.map((sec) => (
              <React.Fragment key={sec.key}>
                {sec.ymd && <ApprovalDateLine variant="row" ymd={sec.ymd} segments={sec.roster} nameOf={nameOf} colSpan={colSpan} />}
                {sec.claims.map((c) => <ApprovalClaimRow key={c.id} variant="row" {...rowProps(c)} />)}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="md:hidden divide-y divide-slate-100">
        {entry.sections.map((sec) => (
          <React.Fragment key={sec.key}>
            {sec.ymd && <ApprovalDateLine variant="card" ymd={sec.ymd} segments={sec.roster} nameOf={nameOf} />}
            {sec.claims.map((c) => <ApprovalClaimRow key={c.id} variant="card" {...rowProps(c)} />)}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

export default function ExpenseApprovalReview({
  expenses, projects, employees, timeLogs, advances, payouts, role, user, currentEmpId,
  orgSettings, partnership, lockedFYs,
  onApprove, onClarify, onReject, onBulkApprove, onBulkClarify, onBulkReject,
}) {
  const [tab, setTab] = useState('Pending');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [groupBy, setGroupBy] = useState('project');
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState(() => new Set());
  const [busy, runFlight] = useSingleFlight();

  // "Projects I own": off by default, remembered per user (spec §6.2).
  const ownedKey = `expenseApprovals.ownedOnly.${currentEmpId}`;
  const storedOwnedOnly = useMemo(() => readFlag(ownedKey), [ownedKey]);
  const [ownedChoice, setOwnedChoice] = useState(null);
  const ownedOnlyChecked = ownedChoice?.key === ownedKey ? ownedChoice.on : storedOwnedOnly;

  const today = localDateKey(new Date());
  const canViewPayments = can(role, 'expenses', 'view_payments');

  // Changing the tab, a filter, the grouping or the page clears the ticks.
  const resetView = () => { setTicked(new Set()); setPage(1); };
  const changeTab = (t) => { setTab(t); resetView(); };
  const changeFilter = (patch) => { setFilters((f) => ({ ...f, ...patch })); resetView(); };
  const changeGroupBy = (g) => { setGroupBy(g); resetView(); };
  const changeOwnedOnly = (on) => { writeFlag(ownedKey, on); setOwnedChoice({ key: ownedKey, on }); resetView(); };
  const changePage = (p) => { setPage(p); setTicked(new Set()); };

  const index = useMemo(() => buildAttendanceIndex(timeLogs, { today }), [timeLogs, today]);
  const companyUsesAttendance = featureOn('hr_module') && index.hasAny;
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const employeesById = useMemo(() => new Map(employees.map((e) => [String(e.id), e])), [employees]);
  const nameOf = useCallback((id) => employeesById.get(String(id))?.name || 'Unknown', [employeesById]);
  const tabClaims = useMemo(() => expenses.filter((e) => e.status === tab), [expenses, tab]);

  // One submitter per employee_id; a blank name falls back to the unlinked label (§6.3).
  const submitterByEmpId = useMemo(() => {
    const m = new Map();
    expenses.forEach((e) => {
      const k = String(e.employee_id);
      if (m.has(k)) return;
      const s = resolveSubmitter(e.employee_id, { employees, user, currentEmpId });
      m.set(k, s.name ? s : { ...s, name: s.linked ? 'Unnamed employee' : `Unlinked submitter (${k.slice(0, 6)}…)` });
    });
    return m;
  }, [expenses, employees, user, currentEmpId]);
  const submitterOf = useCallback((c) => submitterByEmpId.get(String(c.employee_id)), [submitterByEmpId]);

  const attendanceById = useMemo(() => {
    const m = new Map();
    tabClaims.forEach((c) => {
      const s = submitterOf(c);
      m.set(c.id, attendanceFor(index, s.linked ? s.id : null, localDateKey(c.date), { companyUsesAttendance, today }));
    });
    return m;
  }, [tabClaims, submitterOf, index, companyUsesAttendance, today]);

  // Per project in this tab: money context from ALL its claims (filters never narrow it),
  // and whether this viewer may see its money.
  const projectInfo = useMemo(() => {
    const claimsByProject = new Map();
    expenses.forEach((e) => {
      if (isGeneral(e)) return;
      const l = claimsByProject.get(e.project_id);
      if (l) l.push(e); else claimsByProject.set(e.project_id, [e]);
    });
    const m = new Map();
    tabClaims.forEach((c) => {
      if (isGeneral(c) || m.has(c.project_id)) return;
      const project = projectsById.get(c.project_id);
      if (!project) return;
      m.set(c.project_id, {
        project,
        money: projectMoneySummary(project, claimsByProject.get(c.project_id) || []),
        canSeeMoney: canSeeProjectMoney(project, { role, currentEmpId }),
      });
    });
    return m;
  }, [expenses, tabClaims, projectsById, role, currentEmpId]);

  const warningsById = useMemo(() => {
    const candidatesOf = repeatCandidates(expenses);
    const m = new Map();
    tabClaims.forEach((c) => {
      const s = submitterOf(c);
      const info = isGeneral(c) ? null : projectInfo.get(c.project_id);
      m.set(c.id, reviewWarnings(c, {
        project: info?.project || null,
        employeeId: s.linked ? s.id : null,
        attendance: attendanceById.get(c.id),
        expenses: candidatesOf(c),
        canSeeMoney: !!info?.canSeeMoney,
        money: info?.money || null,
        projectsById,
      }));
    });
    return m;
  }, [expenses, tabClaims, submitterOf, projectInfo, attendanceById, projectsById]);

  const blockById = useMemo(() => new Map(tabClaims.map((c) => [c.id,
    approvalBlockReason(c, { lockedFYs, currentEmpId, orgSettings, partnership })])),
  [tabClaims, lockedFYs, currentEmpId, orgSettings, partnership]);

  const ownedProjectIds = useMemo(
    () => new Set(projects.filter((p) => isProjectOwner(p, currentEmpId)).map((p) => p.id)),
    [projects, currentEmpId]);
  const ownedOnly = ownedOnlyChecked && ownedProjectIds.size > 0;

  const filtered = useMemo(() => filterClaims(tabClaims, { ...filters, ownedOnly }, {
    submitterKey: (c) => submitterOf(c).key, warningsById, ownedProjectIds,
  }), [tabClaims, filters, ownedOnly, submitterOf, warningsById, ownedProjectIds]);

  const groups = useMemo(
    () => groupClaims(filtered, groupBy, { projectsById, submitterOf }),
    [filtered, groupBy, projectsById, submitterOf]);

  const options = useMemo(() => {
    const emp = new Map();
    const proj = new Map();
    const cat = new Set();
    tabClaims.forEach((c) => {
      const s = submitterOf(c);
      emp.set(s.key, s.name);
      if (!isGeneral(c)) proj.set(c.project_id, projectTitle(projectsById.get(c.project_id), c.project_id));
      if (c.category) cat.add(c.category);
    });
    const byLabel = (a, b) => a.label.localeCompare(b.label);
    return {
      employees: [...emp].map(([value, label]) => ({ value, label })).sort(byLabel),
      projects: [...proj].map(([value, label]) => ({ value, label })).sort(byLabel),
      categories: [...cat].sort().map((c) => ({ value: c, label: c })),
    };
  }, [tabClaims, submitterOf, projectsById]);

  // Advance balance per employee, for roles that may see payroll data (§4).
  const balanceById = useMemo(() => (canViewPayments
    ? new Map(buildExpenseMaster({ expenses, advances, payouts, employees }).map((r) => [String(r.id), r.balance]))
    : null), [canViewPayments, expenses, advances, payouts, employees]);

  const baseline = useMemo(() => generalOpsBaseline(expenses, today), [expenses, today]);

  const isList = groupBy === 'none';
  const pageSize = isList ? CLAIMS_PER_PAGE : GROUPS_PER_PAGE;
  const itemCount = isList ? filtered.length : groups.length;
  const pageCount = Math.max(1, Math.ceil(itemCount / pageSize));
  const safePage = Math.min(page, pageCount);

  const pageEntries = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    if (isList) {
      const claims = (groups[0]?.claims || []).slice(start, start + pageSize);
      return [{ group: groups[0], sections: [{ key: 'all', ymd: null, roster: null, claims }] }];
    }
    const cleanOf = (claims) => {
      const ids = [];
      let total = 0;
      claims.forEach((c) => {
        if (!(warningsById.get(c.id)?.length) && !blockById.get(c.id)) { ids.push(c.id); total += num(c.amount); }
      });
      return { ids, total };
    };
    const infoOf = (group) => {
      if (group.kind === 'project') {
        const { project, money, canSeeMoney } = projectInfo.get(group.key);
        const ownerName = employeesById.get(String(project.client_owner_id))?.name
          || employeesById.get(String(project.created_by))?.name || '';
        return { project, money, canSeeMoney, ownerName, value: canSeeMoney ? getProjectGrandTotal(project) : null };
      }
      if (group.kind === 'general') return { baseline };
      if (group.kind === 'employee') {
        const s = submitterOf(group.claims[0]);
        return { balance: balanceById && s.linked ? (balanceById.get(String(s.id)) ?? null) : null };
      }
      if (group.kind === 'date') return { roster: companyUsesAttendance ? rosterFor(index, group.key, { today }) : null };
      return {};
    };
    const sectionsOf = (group) => {
      if (group.kind !== 'project') return [{ key: 'all', ymd: null, roster: null, claims: group.claims }];
      const secs = [];
      group.claims.forEach((c) => { // already oldest first
        const ymd = localDateKey(c.date);
        let last = secs[secs.length - 1];
        if (!last || last.ymd !== ymd) {
          last = { key: ymd, ymd, claims: [], roster: companyUsesAttendance ? rosterFor(index, ymd, { projectId: group.key, today }) : null };
          secs.push(last);
        }
        last.claims.push(c);
      });
      return secs;
    };
    return groups.slice(start, start + pageSize).map((group) => ({
      group,
      info: infoOf(group),
      clean: tab === 'Pending' ? cleanOf(group.claims) : null,
      sections: sectionsOf(group),
    }));
  }, [safePage, pageSize, isList, groups, warningsById, blockById, projectInfo, employeesById, baseline,
    submitterOf, balanceById, companyUsesAttendance, index, today, tab]);

  const shownIds = useMemo(
    () => pageEntries.flatMap((e) => e.sections.flatMap((s) => s.claims.map((c) => c.id))),
    [pageEntries]);
  // Only unique ids of claims in this (Pending) tab and view reach the bulk handlers.
  const selectedIds = useMemo(
    () => (tab === 'Pending' ? filtered.filter((c) => ticked.has(c.id)).map((c) => c.id) : []),
    [tab, filtered, ticked]);
  const allShownTicked = shownIds.length > 0 && shownIds.every((id) => ticked.has(id));

  const onToggle = useCallback((id) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const toggleAllShown = () => setTicked((prev) => {
    const next = new Set(prev);
    shownIds.forEach((id) => (allShownTicked ? next.delete(id) : next.add(id)));
    return next;
  });
  const runBulk = (handler, ids) => runFlight(async () => {
    const done = (await handler(ids)) || [];
    if (done.length === 0) return;
    setTicked((prev) => {
      const next = new Set(prev);
      done.forEach((id) => next.delete(id));
      return next;
    });
  });
  // Group button: only that group's clean claims; ticks elsewhere stay as they are.
  const approveClean = (ids) => runBulk(onBulkApprove, ids);

  const showProject = groupBy !== 'project';
  const rowProps = (c) => ({
    claim: c,
    tab,
    submitterName: submitterOf(c).name,
    projectLabel: showProject ? (isGeneral(c) ? 'General Ops' : projectTitle(projectsById.get(c.project_id), c.project_id)) : null,
    attendance: attendanceById.get(c.id),
    warnings: warningsById.get(c.id) || NO_WARNINGS,
    block: blockById.get(c.id) || null,
    ticked: ticked.has(c.id),
    onToggle, onApprove, onClarify, onReject,
  });

  const employeeLabel = [...submitterByEmpId.values()].find((s) => s.key === filters.employee)?.name || filters.employee;
  const projectLabel = filters.project === GENERAL_KEY ? 'General Ops (no project)'
    : projectTitle(projectsById.get(filters.project), filters.project);
  const tabBtn = (active) => `px-3 py-1 text-sm rounded border ${active ? 'bg-indigo-100 text-indigo-700 border-indigo-200 font-medium' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`;

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-slate-700 text-lg">{tab} Expenses</h3>
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => <button key={t} onClick={() => changeTab(t)} className={tabBtn(tab === t)}>{t}</button>)}
      </div>

      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <FilterSelect label="Employee" allLabel="All Employees" value={filters.employee}
            onChange={(v) => changeFilter({ employee: v })}
            options={withSelected(options.employees, filters.employee, employeeLabel)} />
          <FilterSelect label="Project" allLabel="All Projects" value={filters.project}
            onChange={(v) => changeFilter({ project: v })}
            options={[{ value: GENERAL_KEY, label: 'General Ops (no project)' }, ...withSelected(options.projects, filters.project === GENERAL_KEY ? '' : filters.project, projectLabel)]} />
          <div>
            <label className={labelCls}>From</label>
            <input type="date" className={selectCls} value={filters.from} onChange={(e) => changeFilter({ from: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>To</label>
            <input type="date" className={selectCls} value={filters.to} onChange={(e) => changeFilter({ to: e.target.value })} />
          </div>
          <FilterSelect label="Category" allLabel="All Categories" value={filters.category}
            onChange={(v) => changeFilter({ category: v })}
            options={withSelected(options.categories, filters.category, filters.category)} />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={filters.warningsOnly} onChange={(e) => changeFilter({ warningsOnly: e.target.checked })} />
            Only with warnings
          </label>
          {ownedProjectIds.size > 0 && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={ownedOnlyChecked} onChange={(e) => changeOwnedOnly(e.target.checked)} />
              Projects I own
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Group by:</span>
            {GROUP_BY.map(([k, label]) => <button key={k} onClick={() => changeGroupBy(k)} className={tabBtn(groupBy === k)}>{label}</button>)}
          </div>
        </div>
      </div>

      {!companyUsesAttendance && (
        <div className="text-sm text-slate-500">Attendance isn't recorded, so claims aren't checked against check-ins.</div>
      )}

      {tab === 'Pending' && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
            <input type="checkbox" checked={allShownTicked} onChange={toggleAllShown} disabled={shownIds.length === 0} />
            Tick all shown
          </label>
          <div className="text-sm text-slate-600">Selected: {selectedIds.length}</div>
          <button onClick={() => runBulk(onBulkApprove, selectedIds)} disabled={busy} className="rounded bg-green-600 px-3 py-1.5 text-sm text-white hover:bg-green-700 disabled:opacity-50">Approve Selected</button>
          <button onClick={() => runBulk(onBulkClarify, selectedIds)} disabled={busy} className="rounded bg-amber-600 px-3 py-1.5 text-sm text-white hover:bg-amber-700 disabled:opacity-50">Clarify Selected</button>
          <button onClick={() => runBulk(onBulkReject, selectedIds)} disabled={busy} className="rounded bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-700 disabled:opacity-50">Disapprove Selected</button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center text-slate-400">No expenses found.</div>
      ) : pageEntries.map((entry) => (
        <ClaimGroup key={entry.group.key} entry={entry} isList={isList} showProject={showProject}
          rowProps={rowProps} nameOf={nameOf} busy={busy} onApproveClean={approveClean} />
      ))}

      {itemCount > pageSize && (
        <div className="flex items-center justify-between p-4 rounded-xl border bg-white border-slate-200">
          <div className="text-sm text-slate-500">
            Showing {(safePage - 1) * pageSize + 1} to {Math.min(safePage * pageSize, itemCount)} of {itemCount} {isList ? 'claims' : 'groups'}
          </div>
          <div className="flex gap-2">
            <button onClick={() => changePage(safePage - 1)} disabled={safePage === 1} className="px-3 py-1 rounded border bg-indigo-600 text-white hover:bg-indigo-700 border-indigo-600 disabled:opacity-50 text-sm">Previous</button>
            <button onClick={() => changePage(safePage + 1)} disabled={safePage === pageCount} className="px-3 py-1 rounded border bg-indigo-600 text-white hover:bg-indigo-700 border-indigo-600 disabled:opacity-50 text-sm">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
