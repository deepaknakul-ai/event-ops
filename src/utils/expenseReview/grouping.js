// Submitter resolution, approver filters, grouping and the General Ops baseline
// for the Expenses -> Approvals review screen. Pure: no React, no Firebase.
import { isExpenseExcludedStatus } from '../expenseMaster.js';
import { localDateKey } from './attendance.js';

export const GENERAL_KEY = '__general__';

// The one definition of a General Ops claim: flagged general, or no project at all.
export const isGeneralClaim = (claim) => claim?.is_general === true || !claim?.project_id;
const isGeneral = isGeneralClaim;
const num = (v) => Number(v) || 0;
const dateOf = (c) => localDateKey(c.date);

export function resolveSubmitter(employeeId, { employees = [], user = null, currentEmpId = null } = {}) {
  const byId = employees.find((e) => String(e.id) === String(employeeId));
  if (byId) return { key: String(byId.id), id: byId.id, name: byId.name, linked: true };
  // Project "quick expenses" store the creator's auth uid, not an employee doc id.
  if (user && String(employeeId) === String(user.uid)) {
    const own = employees.find((e) => String(e.id) === String(currentEmpId));
    return {
      key: own ? String(own.id) : String(employeeId),
      id: own ? own.id : null,
      name: own?.name || user.displayName || user.email || '',
      linked: !!own,
    };
  }
  return {
    key: String(employeeId),
    id: null,
    name: `Unlinked submitter (${String(employeeId).slice(0, 6)}…)`,
    linked: false,
  };
}

export function filterClaims(claims, f, ctx) {
  return claims.filter((c) => {
    if (f.employee && ctx.submitterKey(c) !== f.employee) return false;
    if (f.project) {
      if (f.project === GENERAL_KEY ? !isGeneral(c) : (isGeneral(c) || c.project_id !== f.project)) return false;
    }
    const d = dateOf(c);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.category && c.category !== f.category) return false;
    if (f.warningsOnly && !(ctx.warningsById.get(c.id)?.length > 0)) return false;
    if (f.ownedOnly && !isGeneral(c) && !ctx.ownedProjectIds.has(c.project_id)) return false;
    return true;
  });
}

const byAge = (a, b) =>
  dateOf(a).localeCompare(dateOf(b)) || String(a.created_at || '').localeCompare(String(b.created_at || ''));

function makeGroup(key, kind, title, claims) {
  const sorted = [...claims].sort(byAge);
  return {
    key, kind, title, claims: sorted,
    total: sorted.reduce((s, c) => s + num(c.amount), 0),
    oldestDate: sorted.length ? dateOf(sorted[0]) : '',
    projectCount: new Set(sorted.filter((c) => !isGeneral(c)).map((c) => c.project_id)).size,
  };
}

const bucket = (claims, keyFn) => {
  const m = new Map();
  for (const c of claims) {
    const k = keyFn(c);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return m;
};

export function groupClaims(claims, by, ctx) {
  if (by === 'none') return [makeGroup('all', 'all', 'All claims', claims)];
  if (by === 'date') {
    return [...bucket(claims, dateOf)].map(([k, v]) => makeGroup(k, 'date', k, v))
      .sort((a, b) => a.key.localeCompare(b.key));
  }
  if (by === 'employee') {
    return [...bucket(claims, (c) => ctx.submitterOf(c).key)]
      .map(([k, v]) => makeGroup(k, 'employee', ctx.submitterOf(v[0]).name, v))
      .sort((a, b) => a.title.localeCompare(b.title));
  }
  // project view
  const general = [];
  const missing = [];
  const known = new Map();
  for (const c of claims) {
    if (isGeneral(c)) general.push(c);
    else if (!ctx.projectsById.has(c.project_id)) missing.push(c);
    else {
      if (!known.has(c.project_id)) known.set(c.project_id, []);
      known.get(c.project_id).push(c);
    }
  }
  const groups = [...known].map(([id, v]) => {
    const p = ctx.projectsById.get(id);
    return makeGroup(id, 'project', p.project_name || p.name || p.title || id, v);
  }).sort((a, b) => a.oldestDate.localeCompare(b.oldestDate) || a.title.localeCompare(b.title));
  if (missing.length) groups.push(makeGroup('__missing__', 'missing-project', 'Unknown project', missing));
  if (general.length) groups.push(makeGroup(GENERAL_KEY, 'general', 'General Ops (no project)', general));
  return groups;
}

export function generalOpsBaseline(expenses, today) {
  const t = localDateKey(today);
  const [y, m] = t.split('-').map(Number);
  const ym = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
  const thisMonth = ym(y, m);
  const prev = new Set();
  for (let i = 1; i <= 3; i++) {
    const idx = y * 12 + (m - 1) - i;
    prev.add(ym(Math.floor(idx / 12), (idx % 12) + 1));
  }
  let monthApproved = 0, monthPending = 0, prevApproved = 0;
  for (const c of expenses) {
    if (!isGeneral(c) || isExpenseExcludedStatus(c.status)) continue;
    const month = dateOf(c).slice(0, 7);
    if (month === thisMonth) {
      if (c.status === 'Approved') monthApproved += num(c.amount);
      else if (c.status === 'Pending' || c.status === 'Clarification') monthPending += num(c.amount);
    } else if (prev.has(month) && c.status === 'Approved') prevApproved += num(c.amount);
  }
  return { monthApproved, monthPending, avg3: Math.round(prevApproved / 3) };
}
