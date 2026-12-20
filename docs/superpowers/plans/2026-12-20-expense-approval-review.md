# Expense Approval Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Expenses → Approvals so the approver can filter, group (by project, employee, date or none), and see the claimant's attendance, the job's money context and warnings for every claim, and so bulk approval runs the same checks as single approval.

**Architecture:** All judgement logic lives in small pure modules under `src/utils/expenseReview/`, with no React, no Firebase and no `constants.js`, each tested with vitest. A new component folder `src/components/expenses/` renders the screen. `Expenses.jsx` keeps the database handlers and hands them to the component. `App.jsx` passes the already-loaded `timeLogs`.

**Tech Stack:** React 18 + Vite, Firebase/Firestore, Tailwind, lucide-react icons, vitest (pure-module tests only; there's no component-test setup in this repo).

**Spec:** `docs/superpowers/specs/2026-12-20-expense-approval-review-design.md`. Read it first. Section numbers (§) below refer to it.

## Global Constraints

- Don't change `firestore.rules`, `src/utils/permissions.js` (who may approve), or how an approved claim posts to the books.
- The working tree has unrelated uncommitted changes (`package-lock.json`, `.firebase/hosting.ZGlzdA.cache`). **Stage only the files the task names.** Never use `git add -A` or `git add .`.
- Run vitest from `C:/app/temp/aiaccount` with an **uppercase** `C:` (`cd "C:/app/temp/aiaccount" && npx vitest run ...`). A lowercase `c:` breaks vitest.
- Modules in `src/utils/expenseReview/` may import from `src/utils/helpers.js`, `fyLock.js`, `partnership.js`, `permissions.js` and `expenseMaster.js`, never from React, Firebase or `src/utils/constants.js`.
- Dates and times: use `localDateKey` and `localTimeHM` (Task 1) everywhere. Never slice an ISO string for a date or time.
- Project money (billed amounts, package price, project value, warning W6) is shown only when `canSeeProjectMoney(project, viewer)` (Task 2) is true, **never** because the data happens to be present.
- Warning codes and texts are exactly those in §6.5. Partner badge texts are exactly those in §6.3.
- "Excluded" claims are those where `isExpenseExcludedStatus(status)` is true (`'Rejected'` or `'Disapproved'`, from `src/utils/expenseMaster.js`). "Pending money" means status `'Pending'` or `'Clarification'`.
- End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A manager on a project they don't own.** They must see attendance, claims and the claims-so-far totals, but no billed table, package line, project value or W6. Tests: Task 2 (`canSeeProjectMoney`) and Task 3 (`canSeeMoney:false` gives no `over-billed`). Manual check: Task 6.
2. **A claim whose project was deleted** (`project_id` points to no project). It must still appear, under "Unknown project", with no project-based warnings and no crash. Tests: Task 3 and Task 5.
3. **Amounts stored as strings** (`'1200'`). Totals, repeat detection and the package percentage must use numbers. Tests: Task 2 and Task 3.
4. **Legacy statuses.** `'Rejected'` must be excluded exactly like `'Disapproved'`, both from billed-vs-claimed and from repeat detection. Tests: Task 2 and Task 3.
5. **Bad attendance data:** a check-out earlier than the check-in, a log open for weeks, a log spanning many days. Building the index must not loop or crash. A day's coverage is capped. Test: Task 1.

---

### Task 1: Local dates and attendance

**Files:**
- Create: `src/utils/expenseReview/attendance.js`
- Modify: `src/pages/Expenses.jsx:38` and `:353`; `src/pages/Projects.jsx:2324` (the claim-form date defaults only, §4)
- Test: `tests/expense-review-attendance.test.js`
- Also commit: the spec and this plan

**Interfaces:**
- Produces:
  - `localDateKey(value: Date|string|null) → string` gives `'YYYY-MM-DD'` in local time. A plain `'YYYY-MM-DD'` input is returned unchanged. A falsy or invalid input gives `''`.
  - `localTimeHM(value) → string` gives `'HH:MM'` (24-hour, local time), or `''`.
  - `addDaysKey(ymd: string, n: number) → string`
  - `buildAttendanceIndex(timeLogs: object[]) → AttendanceIndex`, where:
    - `AttendanceIndex = { hasAny: boolean, byEmpDay: Map<string, object[]>, byDate: Map<string, object[]>, daysByEmp: Map<string, string[]> }`
    - `byEmpDay` is keyed by `` `${employeeId}|${ymd}` ``.
    - `daysByEmp` holds sorted, unique **check-in** days.
  - `attendanceFor(index, employeeId: string|null, ymd: string, opts?: { companyUsesAttendance?: boolean, today?: string }) → Attendance`, where:
    - `Attendance = { state: 'company-off'|'unlinked'|'present'|'not-used'|'none', segments: Segment[] }`
    - `Segment = { employeeId, in: 'HH:MM', out: 'HH:MM'|null, noCheckout: boolean, location: string, projectId: string|null, projectName: string|null, autoClosed: boolean, corrected: boolean }`
  - `rosterFor(index, ymd: string, opts?: { projectId?: string, today?: string }) → Segment[]`: every segment that day, or with `projectId` only Site segments at that project. Sorted by `in`.
  - `NOT_USED_WINDOW_DAYS = 60`
  - `MAX_LOG_SPAN_DAYS = 3`

- [ ] **Step 1: Write the failing tests.** Build times with local-time constructors so the tests pass in any time zone.

```js
import { describe, it, expect } from 'vitest';
import { localDateKey, localTimeHM, addDaysKey, buildAttendanceIndex, attendanceFor, rosterFor } from '../src/utils/expenseReview/attendance.js';
const iso = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const log = (o) => ({ employeeId: 'e1', location: 'HQ', checkOut: null, project_id: null, project_name: null, ...o });

describe('local dates', () => {
  it('counts an early-morning check-in for its local date', () => {
    expect(localDateKey(iso(2026, 12, 13, 1, 0))).toBe('2026-12-13');
    expect(localTimeHM(iso(2026, 12, 13, 1, 5))).toBe('01:05');
  });
  it('reads shift-request times that carry no zone as local', () => {
    expect(localDateKey('2026-12-13T09:00')).toBe('2026-12-13');
    expect(localTimeHM('2026-12-13T09:00')).toBe('09:00');
  });
  it('returns plain dates unchanged and rejects junk', () => {
    expect(localDateKey('2026-12-13')).toBe('2026-12-13');
    expect(localDateKey('')).toBe('');
    expect(localDateKey('not a date')).toBe('');
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysKey('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('attendanceFor', () => {
  const today = '2026-12-20';
  it('shows an overnight shift on both days', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 13, 20), checkOut: iso(2026, 12, 14, 2), location: 'Site', project_id: 'p1', project_name: 'Sharma Wedding' })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today }).state).toBe('present');
    const d14 = attendanceFor(idx, 'e1', '2026-12-14', { today });
    expect(d14.state).toBe('present');
    expect(d14.segments[0]).toMatchObject({ in: '20:00', out: '02:00', location: 'Site', projectId: 'p1', projectName: 'Sharma Wedding' });
  });
  it('an open log covers only its check-in day and says no check-out once that day is past', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 10, 9, 10) })]);
    expect(attendanceFor(idx, 'e1', '2026-12-10', { today }).segments[0]).toMatchObject({ in: '09:10', out: null, noCheckout: true });
    expect(attendanceFor(idx, 'e1', '2026-12-11', { today }).state).toBe('none');
  });
  it('an open log today is not "no check-out"', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 20, 9) })]);
    expect(attendanceFor(idx, 'e1', today, { today }).segments[0].noCheckout).toBe(false);
  });
  it('flags auto-closed and corrected logs', () => {
    const idx = buildAttendanceIndex([
      log({ checkIn: iso(2026, 12, 12, 9), checkOut: iso(2026, 12, 12, 18), autoClosed: true }),
      log({ checkIn: '2026-12-12T19:00', checkOut: '2026-12-12T21:00', source: 'SR' }),
    ]);
    const segs = attendanceFor(idx, 'e1', '2026-12-12', { today }).segments;
    expect(segs.map((s) => [s.autoClosed, s.corrected])).toEqual([[true, false], [false, true]]);
  });
  it('separates "never uses attendance" from "missed this day"', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 10, 1, 9), checkOut: iso(2026, 10, 1, 18) }), log({ employeeId: 'e2', checkIn: iso(2026, 12, 1, 9), checkOut: iso(2026, 12, 1, 18) })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today }).state).toBe('not-used'); // last check-in 73 days earlier
    expect(attendanceFor(idx, 'e2', '2026-12-13', { today }).state).toBe('none');
  });
  it('company-off and unlinked come first', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 13, 9), checkOut: iso(2026, 12, 13, 18) })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today, companyUsesAttendance: false }).state).toBe('company-off');
    expect(attendanceFor(idx, null, '2026-12-13', { today }).state).toBe('unlinked');
    expect(buildAttendanceIndex([]).hasAny).toBe(false);
  });
  it('survives bad data: check-out before check-in, and very long spans', () => {
    const idx = buildAttendanceIndex([
      log({ checkIn: iso(2026, 12, 5, 9), checkOut: iso(2026, 12, 4, 9) }),
      log({ employeeId: 'e3', checkIn: iso(2026, 11, 1, 9), checkOut: iso(2026, 12, 1, 9) }),
    ]);
    expect(attendanceFor(idx, 'e1', '2026-12-05', { today }).state).toBe('present');
    expect(attendanceFor(idx, 'e1', '2026-12-04', { today }).state).not.toBe('present');
    expect(attendanceFor(idx, 'e3', '2026-11-03', { today }).state).toBe('present'); // inside the 3-day cap
    expect(attendanceFor(idx, 'e3', '2026-11-04', { today }).state).not.toBe('present');
  });
  it('rosterFor lists who was on site at one project that day', () => {
    const idx = buildAttendanceIndex([
      log({ employeeId: 'a', checkIn: iso(2026, 12, 13, 9), checkOut: iso(2026, 12, 13, 21), location: 'Site', project_id: 'p1' }),
      log({ employeeId: 'b', checkIn: iso(2026, 12, 13, 8), checkOut: iso(2026, 12, 13, 17), location: 'HQ' }),
    ]);
    expect(rosterFor(idx, '2026-12-13', { today }).map((s) => s.employeeId)).toEqual(['b', 'a']);
    expect(rosterFor(idx, '2026-12-13', { projectId: 'p1', today }).map((s) => s.employeeId)).toEqual(['a']);
  });
});
```

- [ ] **Step 2: Run the tests to make sure they fail.** Run `cd "C:/app/temp/aiaccount" && npx vitest run tests/expense-review-attendance.test.js`. Expected: FAIL, the module can't be resolved.

- [ ] **Step 3: Implement `attendance.js`** with the interfaces above. Parse with `new Date(value)` and read local getters. A plain `'YYYY-MM-DD'` must short-circuit, because `new Date('2026-12-13')` is UTC midnight.

  How a log covers days:
  - A **closed** log covers each local day from its check-in day to its check-out day, at most `MAX_LOG_SPAN_DAYS` days.
  - An **open** log, or one whose check-out comes before its check-in, covers only its check-in day.

  `noCheckout` is true when `checkOut` is empty and the check-in day is before `opts.today` (default: `localDateKey(new Date())`). `corrected` is `log.adminAdjusted === true || log.source === 'SR'`.

  State order:
  1. `company-off` when `companyUsesAttendance === false`
  2. `unlinked` when `!employeeId`
  3. `present` when there are segments
  4. `not-used` when `daysByEmp` has no day in `[addDaysKey(ymd, -60), ymd]`
  5. otherwise `none`

  Segments are sorted by `in`.

- [ ] **Step 4: Make the claim forms default to the local date.**
  - Replace `new Date().toISOString().split('T')[0]` with `localDateKey(new Date())` at `Expenses.jsx:38` and `:353`, and in the quick-expense button at `Projects.jsx:2324`.
  - Import `localDateKey` from `../utils/expenseReview/attendance`.
  - Leave every other `toISOString().split` in those files alone. They aren't claim forms.

- [ ] **Step 5: Run the tests and make sure they pass.** Same command as Step 2. Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/expenseReview/attendance.js tests/expense-review-attendance.test.js src/pages/Expenses.jsx src/pages/Projects.jsx docs/superpowers/specs/2026-12-20-expense-approval-review-design.md docs/superpowers/plans/2026-12-20-expense-approval-review.md
git commit -m "feat(expenses): attendance lookup by local date for approval review; claim forms default to local date"
```

---

### Task 2: Project money and who may see it

**Files:**
- Create: `src/utils/expenseReview/money.js`, `src/utils/projectAccess.js`
- Modify: `src/pages/Projects.jsx:284-289` (`projectFinanceVisible` calls the shared helper; same behaviour)
- Test: `tests/expense-review-money.test.js`

**Interfaces:**
- Produces, in `projectAccess.js`:
  - `isProjectOwner(project, empId) → boolean`: true when `empId` is set and equals `project.client_owner_id` or `project.created_by`.
  - `canSeeProjectMoney(project, { role, currentEmpId }) → boolean`: true for admin and accountant; otherwise `can(role, 'projects', 'view_rates') && isProjectOwner(project, currentEmpId)`.
- Produces, in `money.js`:
  - `COST_HEADS`, an ordered array of four heads, each `{ key, label, logistics: string[], categories: string[] }`, copied from §6.7:
    - `travel` · "Travel & transport" · logistics `travel`, `transport` · categories Travel, Fuel, Local Transport
    - `food` · "Food" · logistics `food` · category Food
    - `lodging` · "Lodging" · logistics `accommodation` · category Lodging
    - `labour` · "Labour" · logistics `labour` · category Labour
  - `costHeadOf(category) → 'travel'|'food'|'lodging'|'labour'|'other'`
  - `isPackageProject(project) → boolean`: `Number(project?.package_cost) > 0`
  - `billedByHead(project) → { travel, food, lodging, labour }`: `sumLogisticsRecord(record).amount` (before GST) per head, **plus** the `Number(amount)` of each `project.reimbursable_expenses` entry, by `costHeadOf(entry.category)`.
  - `projectMoneySummary(project, expenses) → MoneySummary`:
    - Uses claims where `project_id === project.id`, `!is_general`, and the claim isn't excluded.
    - `MoneySummary = { approved, pending, isPackage, packagePrice, packagePct, heads: HeadRow[] }`
    - `packagePrice` is `Number(package_cost)`. `packagePct` is `Math.round((approved+pending)/packagePrice*100)`, or `null` when this isn't a package job.
    - `heads` is `[]` for package jobs. Otherwise, rows in the order travel, food, lodging, labour, other, keeping only rows where billed > 0 or claimed > 0.
    - `HeadRow = { key, label, billed: number|null, approved, pending, over, notInQuote }`. The "Other" row has `label: 'Other'`, `billed: null`, `over: 0` and `notInQuote: false`. `over = max(0, approved+pending-billed)`. `notInQuote = billed === 0 && approved+pending > 0`.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run the tests to make sure they fail.** Run `cd "C:/app/temp/aiaccount" && npx vitest run tests/expense-review-money.test.js`. Expected: FAIL, the module can't be resolved.

- [ ] **Step 3: Implement `projectAccess.js` and `money.js`** with the interfaces above. Add up amounts with `Number(x) || 0`.

- [ ] **Step 4: Point `Projects.jsx` at the shared rule.** Replace the body of `projectFinanceVisible` (`Projects.jsx:286-289`) with `canSeeProjectMoney(proj, { role, currentEmpId })`. Keep the name `projectFinanceVisible` so its 9 call sites don't change. Remove `seesAllProjectFinance` only if nothing else uses it.

- [ ] **Step 5: Run the tests and make sure they pass.** Run the same command, then `npx vitest run` (the full suite). Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/expenseReview/money.js src/utils/projectAccess.js src/pages/Projects.jsx tests/expense-review-money.test.js
git commit -m "feat(expenses): billed-vs-claimed by cost head; shared project-money visibility rule"
```

---

### Task 3: Warnings

**Files:**
- Create: `src/utils/expenseReview/warnings.js`
- Test: `tests/expense-review-warnings.test.js`

**Interfaces:**
- Consumes:
  - `Attendance`, `Segment` and `addDaysKey` (Task 1)
  - `MoneySummary` and `costHeadOf` (Task 2)
  - `projectOccupancyWindow`, `fmtDate` and `formatCurrency` from `helpers.js`
  - `isExpenseExcludedStatus` from `expenseMaster.js`
- Produces:
  - `TRAVEL_DAY_ALLOWANCE = 1`
  - `reviewWarnings(claim, ctx) → Warning[]`, where:
    - `ctx = { project: object|null, employeeId: string|null /* resolved; null = unlinked */, attendance: Attendance, expenses: object[], canSeeMoney: boolean, money: MoneySummary|null }`
    - `Warning = { code, text }`
    - Codes come in the order `no-checkin`, `elsewhere`, `outside-dates`, `not-on-team`, `repeat`, `over-billed`, `general-on-site`. Rules and texts are exactly as in §6.5.

  Rules the spec leaves to this task:
  - Attendance warnings (`no-checkin`, `elsewhere`, `general-on-site`) fire only when `attendance.state` is `'none'` or `'present'`.
  - `elsewhere`, `outside-dates`, `not-on-team` and `over-billed` also need `!claim.is_general && project`. A claim whose project is missing gets none of them. `no-checkin` doesn't need a project.
  - `not-on-team` also needs `ctx.employeeId`.
  - `repeat` takes the earliest matching other claim (by date). Amounts are compared with `Number()`. An empty `proof_url` never matches.
  - The over-billed texts are `` `${row.label} isn't in the quote` `` and `` `${row.label} over what was billed by ${formatCurrency(row.over)}` ``.

- [ ] **Step 1: Write the failing tests.** Use one table-driven `describe` per code, each with a firing case and a must-not-fire case. Required cases:

```js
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
```

  Already confirmed: `formatCurrency(200)` returns `'₹200.00'`, and `fmtDate('2026-12-11')` returns `'11-12-2026'`.

- [ ] **Step 2: Run the tests to make sure they fail.** Run `cd "C:/app/temp/aiaccount" && npx vitest run tests/expense-review-warnings.test.js`. Expected: FAIL, the module can't be resolved.

- [ ] **Step 3: Implement `warnings.js`** with the interface above. Get W3's window from `projectOccupancyWindow(project)`, widened by `TRAVEL_DAY_ALLOWANCE` using `addDaysKey`. If the window is `null`, there's no W3.

- [ ] **Step 4: Run the tests and make sure they pass.** Same command as Step 2. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/expenseReview/warnings.js tests/expense-review-warnings.test.js
git commit -m "feat(expenses): approval-review warnings W1-W7"
```

---

### Task 4: One set of approval checks for single and bulk approval

**Files:**
- Create: `src/utils/expenseReview/approvalChecks.js`
- Modify: `src/pages/Expenses.jsx`: `handleApprove` (`:249-260`), `handleBulkApprove`, `handleBulkClarify` and `handleBulkDisapprove` (`:298-334`)
- Test: `tests/expense-review-approval-checks.test.js`

**Interfaces:**
- Consumes:
  - `isFYLocked` from `fyLock.js`
  - `needsPartnerApproval` from `partnership.js`
  - `getFYFromDate` from `helpers.js`
- Produces:
  - `approvalBlockReason(claim, { lockedFYs, currentEmpId, orgSettings, partnership }) → null | { code, text }`. Checked in order:
    1. `fy-locked`: `` `Financial year ${fy} is closed or locked` ``
    2. When `needsPartnerApproval(claim.amount, orgSettings, partnership)` and `claim.partner_approval_status !== 'approved'`:
       - `partner-pending` when the status is `'pending'`: "Needs partner approval first"
       - `partner-rejected` when the status is `'rejected'`: "Rejected by a partner"
       - `partner-not-sent` otherwise: "Above the partner limit, not sent to partners"
    3. `own-claim` when `orgSettings?.firm_type === 'partnership' && claim.employee_id === currentEmpId`: "You cannot approve your own claim"
  - `bulkApprovalReport({ approved: number, skipped: string[] /* codes */, failed: number }) → string`. Example: `'Approved 7. Skipped 2: 1 in a closed year, 1 awaiting partner approval.'` Skip labels by code:
    - `fy-locked`: "in a closed year"
    - `partner-pending`: "awaiting partner approval"
    - `partner-rejected`: "rejected by a partner"
    - `partner-not-sent`: "not sent to partners"
    - `own-claim`: "your own claim"

    Add `' N could not be saved.'` when `failed > 0`. Leave out the "Skipped" part when nothing was skipped.
  - `Expenses.jsx` handler signatures that the component in Task 6 relies on:
    - `handleBulkApprove(ids: string[]) → Promise<string[]>` returns the ids it approved.
    - `handleBulkClarify(ids: string[]) → Promise<string[]>` and `handleBulkDisapprove(ids: string[]) → Promise<string[]>` return the ids they changed.

- [ ] **Step 1: Write the failing tests**

```js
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
  it('blocks your own claim in a partnership firm', () => expect(approvalBlockReason(claim({ employee_id: 'me' }), ctx).code).toBe('own-claim'));
});

describe('bulkApprovalReport', () => {
  it('summarises', () => {
    expect(bulkApprovalReport({ approved: 7, skipped: ['fy-locked', 'partner-pending'], failed: 0 })).toBe('Approved 7. Skipped 2: 1 in a closed year, 1 awaiting partner approval.');
    expect(bulkApprovalReport({ approved: 3, skipped: [], failed: 1 })).toBe('Approved 3. 1 could not be saved.');
  });
});
```

  Already confirmed: `getFYFromDate('2026-12-13')` returns `'2026-27'`, and `isFYLocked('2026-12-13', ['2026-27'])` is true.

- [ ] **Step 2: Run the tests to make sure they fail.** Run `cd "C:/app/temp/aiaccount" && npx vitest run tests/expense-review-approval-checks.test.js`. Expected: FAIL, the module can't be resolved.

- [ ] **Step 3: Implement `approvalChecks.js`.**

- [ ] **Step 4: Rewire the handlers in `Expenses.jsx`.**
  - `handleApprove`: replace the three inline checks with `const block = approvalBlockReason(exp, { lockedFYs, currentEmpId, orgSettings, partnership }); if (block) return notify(block.text, 'error');`.
  - `handleBulkApprove(ids)`:
    1. Split `ids` into approvable and blocked.
    2. If none is approvable, `notify` the report and stop.
    3. Confirm with `` `Approve ${n} expense(s) · ${formatCurrency(total)}?` ``, adding `` ` ${k} will be skipped.` `` when k > 0.
    4. Write with `Promise.allSettled`. Call `logAction` for fulfilled writes only.
    5. `notify(bulkApprovalReport(...))` and return the approved ids.
  - `handleBulkClarify(ids)` and `handleBulkDisapprove(ids)`: same prompts as today, using `Promise.allSettled`, logging successes only, and returning the changed ids.
  - Don't delete the old approvals state yet. Task 6 removes it. Until then, have the old bulk buttons call the handlers with `selectedApprovalIds`, so the page keeps working between commits.

- [ ] **Step 5: Run the tests and make sure they pass.** Run the same command, then the full suite (`npx vitest run`). Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/expenseReview/approvalChecks.js tests/expense-review-approval-checks.test.js src/pages/Expenses.jsx
git commit -m "fix(expenses): bulk approval runs the same checks as single approval and reports skips"
```

---

### Task 5: Submitters, filters, grouping and the General Ops baseline

**Files:**
- Create: `src/utils/expenseReview/grouping.js`
- Test: `tests/expense-review-grouping.test.js`

**Interfaces:**
- Consumes:
  - `Warning` (Task 3)
  - `isExpenseExcludedStatus` and `localDateKey` (Task 1)
- Produces:
  - `resolveSubmitter(employeeId, { employees, user, currentEmpId }) → { key: string, id: string|null, name: string, linked: boolean }`. Lookup order:
    1. match by employee id
    2. History's fallback: when `employeeId === user?.uid`, use the viewer's own employee (`currentEmpId`)
    3. otherwise unlinked, with `name` `` `Unlinked submitter (${String(employeeId).slice(0, 6)}…)` ``

    `key` is `id ?? String(employeeId)`.
  - `GENERAL_KEY = '__general__'`
  - `filterClaims(claims, filters, ctx) → claims`, where:
    - `filters = { employee: string /* submitter key or '' */, project: string /* id, GENERAL_KEY or '' */, from: string, to: string, category: string, warningsOnly: boolean, ownedOnly: boolean }`
    - `ctx = { submitterKey: (claim) => string, warningsById: Map<string, Warning[]>, ownedProjectIds: Set<string> }`
    - With `ownedOnly`, General Ops claims stay and claims on projects not in `ownedProjectIds` go (§6.2).
  - `groupClaims(claims, by: 'project'|'employee'|'date'|'none', ctx) → Group[]`, where:
    - `ctx = { projectsById: Map, submitterOf: (claim) => {key, name} }`
    - `Group = { key, kind: 'project'|'general'|'missing-project'|'employee'|'date'|'all', title, claims, total, oldestDate, projectCount }`
    - Claims within each group are sorted oldest first (ties by `created_at`).
    - **Project view:** groups are ordered by `oldestDate`, then title. A claim whose project id isn't in `projectsById` goes into one group, `kind: 'missing-project'`, title "Unknown project", ordered just before General Ops. General Ops (`kind: 'general'`, title "General Ops (no project)") is always last.
    - **Employee view:** groups are ordered by `name` (`localeCompare`). `projectCount` is the number of distinct non-general project ids.
    - **Date view:** groups are ordered by date, oldest first.
    - **None:** one group, `kind: 'all'`.
  - `generalOpsBaseline(expenses, today: string) → { monthApproved: number, monthPending: number, avg3: number }`:
    - Uses General Ops claims that aren't excluded.
    - "Month" is `today`'s calendar month.
    - `avg3` is the approved total over the 3 complete calendar months before it, divided by 3 and rounded to the rupee.

- [ ] **Step 1: Write the failing tests.** The required assertions:
  - `resolveSubmitter`: a known id returns its name. A uid equal to `user.uid` returns the viewer's employee name. An unknown id `'abcdef123'` returns `{ linked: false, name: 'Unlinked submitter (abcdef…)', key: 'abcdef123' }`.
  - `filterClaims` with `ownedOnly: true` keeps an owned-project claim and a General Ops claim, and drops another person's project claim.
  - `filterClaims` with `project: GENERAL_KEY` keeps only General Ops claims.
  - `filterClaims` with `from: '2026-12-12'` and `to: '2026-12-13'` is inclusive at both ends.
  - `filterClaims` with `warningsOnly: true` keeps only claims whose `warningsById` entry isn't empty.
  - `groupClaims` with `'project'`:
    - Two projects whose oldest claims are 10 Dec (B) and 12 Dec (A) come out B, A, then "Unknown project", then "General Ops (no project)".
    - Each group's claims are oldest first, and `total` adds string amounts as numbers.
  - `groupClaims` with `'employee'` sets `projectCount` to 2 for a person with claims on p1, p1, p2 and General Ops.
  - `generalOpsBaseline(expenses, '2026-12-20')`:
    - Approved General Ops claims of ₹3,000 in September, ₹6,000 in October and ₹9,000 in November give `avg3: 6000`.
    - An approved ₹100 in December goes to `monthApproved`, and a ₹50 Clarification claim in December to `monthPending`.
    - A Rejected December claim and a project (non-general) claim are ignored.

- [ ] **Step 2: Run the tests to make sure they fail.** Run `cd "C:/app/temp/aiaccount" && npx vitest run tests/expense-review-grouping.test.js`. Expected: FAIL, the module can't be resolved.

- [ ] **Step 3: Implement `grouping.js`.**

- [ ] **Step 4: Run the tests and make sure they pass.** Same command as Step 2. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/expenseReview/grouping.js tests/expense-review-grouping.test.js
git commit -m "feat(expenses): approval-review filters, grouping and General Ops baseline"
```

---

### Task 6: The Approvals screen

**Files:**
- Create:
  - `src/components/expenses/ExpenseApprovalReview.jsx`: the container. It holds the status tab, filters, group-by choice, ticked claims and the memos.
  - `src/components/expenses/ApprovalGroupHeader.jsx`: one header per group `kind`.
  - `src/components/expenses/ApprovalClaimRow.jsx`: one claim. A table row on `md+` and a card below that.
- Modify:
  - `src/pages/Expenses.jsx`: replace the `viewMode === 'approvals'` block (`:876-1055`) with `<ExpenseApprovalReview …/>`. Delete the old approvals-only state and memos (`approvalsPage`, `approvalFilters`, `selectedApprovalIds`, `approvalsStatusTab`, `approvalsExpenses`, `paginatedApprovals`, `approvalPageIds`, `allPageSelected`, `toggleSelectAllOnPage`, `toggleSelectOne`: `:69-74` and `:498-535`). Add the `timeLogs = []` prop.
  - `src/App.jsx:2399`: pass `timeLogs={timeLogs}` to `<Expenses>`.

**Interfaces:**
- Consumes everything from Tasks 1–5, plus `buildExpenseMaster` (`expenseMaster.js`), `getProjectGrandTotal`, `formatCurrency` and `fmtDate` (`helpers.js`), `featureOn` (`src/utils/entitlements.js`), and `can` (`permissions.js`).
- `ExpenseApprovalReview` props:

```
{ expenses, projects, employees, timeLogs, advances, payouts, role, user, currentEmpId,
  orgSettings, partnership, lockedFYs,
  onApprove(id), onClarify(id), onReject(id),
  onBulkApprove(ids) → Promise<string[]>, onBulkClarify(ids) → Promise<string[]>, onBulkReject(ids) → Promise<string[]> }
```

What the screen must do. Each item points to its spec section; that section holds the details.

- [ ] **Step 1: Pass the data in.**
  - Add `timeLogs` to the `<Expenses>` route in `App.jsx` and to the `Expenses` props.
  - Render `<ExpenseApprovalReview>` in place of the old block, wiring `onApprove` → `handleApprove`, `onClarify` → `handleRequestClarification`, `onReject` → `handleDisapprove`, and the three bulk handlers from Task 4.
  - Remove the old approvals state and memos listed under Files. Grep each removed name to confirm nothing else uses it.

- [ ] **Step 2: Build the container (`ExpenseApprovalReview.jsx`).**
  - **Status tabs:** Pending, Clarification and Disapproved, as today.
  - **Memos:**
    - the attendance index: `buildAttendanceIndex(timeLogs)`
    - `companyUsesAttendance = featureOn('hr_module') && index.hasAny`
    - `projectsById`
    - the current tab's claims
    - a submitter for each claim (`resolveSubmitter`)
    - attendance for each claim
    - `projectMoneySummary` for each project in the current tab, computed over **all** claims (§6.2: context ignores filters)
    - `canSeeProjectMoney` for each project
    - `warningsById` (`reviewWarnings`)
    - `ownedProjectIds` (`isProjectOwner`)
    - `filterClaims` → `groupClaims`
  - **Filter bar (§6.2):**
    - Employee, Project (with "General Ops (no project)" = `GENERAL_KEY`), From and To dates, and Category. Options come from the current tab's claims.
    - The "Only with warnings" checkbox.
    - The "Projects I own" checkbox, shown only when `ownedProjectIds.size > 0`. It's off by default and remembered in `localStorage` under `` `expenseApprovals.ownedOnly.${currentEmpId}` ``.
    - The "Group by" switch: Project (default), Employee, Date, None.
  - **When the company doesn't use attendance:** if `!companyUsesAttendance`, show one line above the list: "Attendance isn't recorded, so claims aren't checked against check-ins."
  - **Ticked claims:**
    - Clear them when the tab, any filter or the grouping changes.
    - On the Pending tab, the bulk bar works on the ticked ids, and each handler's returned ids are removed from the ticked set.
  - **Group approve (§6.8):** on the Pending tab, a group with clean claims shows "Approve N without warnings · ₹total". Clean means no warnings and `approvalBlockReason` is null. It calls `onBulkApprove(cleanIdsOfThisGroupOnly)` and leaves other ticks alone.
  - **The None view:** 20 per page, oldest first (§6.6).
  - **Performance:** stays responsive with about 500 claims in a tab. Keep the work in the memos above; don't recompute per row.

- [ ] **Step 3: Build `ApprovalGroupHeader.jsx` (§6.6), one layout per `kind`.**
  - **`project`:**
    - name, venue, `fmtDate` of the setup or start date and the end date, status, and the owner's name (`client_owner_id`, else `created_by`, resolved through `employees`)
    - claims so far: `money.approved` and `money.pending`, shown to every approver
    - when the viewer may see this project's money: the value (`getProjectGrandTotal`), and either the cost-head table (rows from `money.heads`, with ⚠ on `over > 0` or `notInQuote`) or, for package jobs, "Claims so far ₹X = Y% of the package price"
  - **Date sub-headers inside a project group:** `rosterFor(index, ymd, { projectId })` as "13 Dec — on site: Ravi 08:55–21:10 · Amit 09:20–21:05".
  - **`missing-project`:** "Unknown project", with totals only.
  - **`general`:** `generalOpsBaseline(expenses, localDateKey(new Date()))` as "This month: approved ₹… + pending ₹… · average of last 3 months ₹… a month".
  - **`employee`:**
    - total, the number of jobs, and the name
    - if `can(role, 'expenses', 'view_payments')`: find the employee's row in `buildExpenseMaster({ expenses, advances, payouts, employees })` by id, and show "Holds ₹X unspent advance" (balance > 0) or "Owed ₹X" (balance < 0). Show nothing when there's no row.
  - **`date`:** `rosterFor(index, ymd)` (who was where), plus that day's total.

- [ ] **Step 4: Build `ApprovalClaimRow.jsx` (§6.3, §6.4).**
  - Show the date, the submitter's name, category, amount, note (`remarks || notes`), proof link or "no bill", the existing clarification and disapproval lines, and the warnings (amber, ⚠ + text).
  - **Attendance chip, by `attendance.state`:**
    - `present`: one segment per log, `In {in} – Out {out}` · `Site: {projectName}` / `HQ` / `Remote` / `Site (no project recorded)`
      - no check-out on a past day: "no check-out"; open today: "still in"
      - add "(auto-closed)" or "(corrected)" where they apply
      - `✓` when the claim is on this project and the segment is a Site log at it
    - `none`: "No check-in that day"
    - `not-used`: "Doesn't use attendance"
    - `unlinked`: "Can't match attendance: submitter isn't linked to an employee"
    - `company-off`: no chip
  - **Blocked claims:** when `approvalBlockReason(...)` returns a partner code, show the badge text and disable Approve with that text as the `title`.
  - **Action buttons:** the same per-tab buttons and handlers as today's table and cards.

- [ ] **Step 5: Check it builds and the tests still pass.** Run `cd "C:/app/temp/aiaccount" && npx vitest run && npm run lint && npm run build`. Expected: all tests pass, no new lint errors in the touched files, and the build succeeds.

- [ ] **Step 6: Check it in the running app** (use the `run` skill, `npm run dev`). With test data covering a project you own, a project you don't, a General Ops claim, a claim with no check-in, and a package job:
  - **As admin:** Group by Project, Employee, Date and None all render.
  - **As admin:** the billed table shows on a normal job and the percentage line on a package job.
  - **As admin:** "Approve N without warnings" approves only that group's clean claims, and the report toast appears.
  - **As admin:** a claim above the partner limit shows its badge and its Approve button is disabled. Skip this when the data has no partnership firm, and say so in the hand-back.
  - **As a manager who owns one project and not another:** on the project they don't own, there's no billed table, no value and no W6, but attendance and claims-so-far are shown.
  - **As that manager:** "Projects I own" hides the other project's claims and keeps General Ops claims.
  - **On a narrow (mobile) width:** the cards render with the same content.

- [ ] **Step 7: Commit**

```bash
git add src/components/expenses/ExpenseApprovalReview.jsx src/components/expenses/ApprovalGroupHeader.jsx src/components/expenses/ApprovalClaimRow.jsx src/pages/Expenses.jsx src/App.jsx
git commit -m "feat(expenses): approval review screen with grouping, attendance, job money context and warnings"
```
