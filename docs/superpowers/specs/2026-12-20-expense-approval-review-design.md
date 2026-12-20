# Expense approval review — design

Date: 2026-12-20 · Status: approved by the owner on 2026-12-20 · Screen: Expenses → Approvals

## 1. Why

The person approving expense claims today sees a flat list of employee, date, project, category, amount and proof link. Nothing on the screen helps them judge whether a claim makes sense for the job. They can't see whether the employee was actually working that day, how much the job has already cost in claims, or whether the job still covers what was billed to the client.

The goal is a screen that **helps whoever approves to decide**, whether that's the owner of a small company or a manager, accountant or finance head in a larger one. Who approves is the organisation's choice. The screen doesn't decide for them. It puts the facts in front of them.

## 2. Who uses it

Anyone with the `expenses.approve` permission, which today means admin, accountant and manager. This permission is locked in code (`LOCKED_PERMISSIONS` in `src/utils/permissions.js`), and this work does not change it.

Approvers work in different ways:
- **Project owner or manager:** goes job by job. Were my people on site? Is the job still within what we billed?
- **Accountant or finance head:** goes person by person (what does this person already hold as an advance?) or date by date.

"Project owner" already exists in the app. It's the employee whose id is in the project's `client_owner_id` or `created_by`. The app uses the same pair to decide who may see a project's money (`projectFinanceVisible` in `src/pages/Projects.jsx`).

## 3. Goals, non-goals, anti-goals

**Goals**
1. Filter claims by employee, project (including General Ops), date range and category, plus "only claims with warnings" and "projects I own".
2. Switch the grouping between **Project** (the default), **Employee**, **Date** and **None** (a plain list).
3. Show the employee's **attendance for the claim date** on every claim line: in time, out time, HQ or Site, and which project.
4. Give each group a **header with the context that matters for that grouping** (section 6.6).
5. Raise **warnings** that point to claims worth a second look (section 6.5).
6. Let the approver **approve all claims without warnings in a group** in one step, so their time goes to the flagged ones.
7. Make bulk approval run the same checks as single approval (section 6.8). Today it doesn't.

**Non-goals (this round)**
- Changing who can approve, or naming a specific approver per company or per project.
- A two-step approval (a manager confirms the work happened, then finance approves).
- Changing approval itself, how an approved claim posts to the books, or the database access rules.
- Moving a General Ops claim onto a project from this screen. The approver uses Clarify to ask the employee instead.
- Spending limits per person per day, or checking travel claims against distance.

**Anti-goals (failure even if it works)**
- A warning that rejects or blocks a claim by itself. Warnings only inform, because people forget to check in.
- Slowing down clean claims. A group with no warnings must be quick to clear.
- Leaking project money (amounts billed to the client, project value) to a manager who isn't allowed to see it on that project.

## 4. Constraints

- **The data is already in the browser.** `expenses` (every claim, for approver roles), `projects`, `employees`, `advances` and `payouts` already reach `Expenses.jsx`. `timeLogs` is loaded app-wide in `App.jsx` but isn't passed to Expenses yet, so add it to the `<Expenses>` props. No new database reads.
- **Money visibility is per project.** Admin and accountant see every project's money. A manager sees it only on projects they own (`client_owner_id` or `created_by` equals their employee id). Base project documents may still carry money fields until the field-split scrub finishes, so **show or hide by the rule, never by whether the data happens to be present**. This covers the billed-vs-claimed table and the project value. `logistics_costs` counts as project money (`functions/project-financials.cjs`).
- **Advance balances are payroll data.** Show them only to roles with `expenses.view_payments` (admin, accountant, partner).
- **Dates and times.**
  - Expense dates are `YYYY-MM-DD` strings.
  - Attendance times come in two forms. Normal check-ins are UTC ISO strings (`2026-12-13T03:25:00.000Z`). Logs created by approving a shift request hold local time with no zone (`2026-12-13T09:00`, from `src/utils/shiftApproval.js:57-58`).
  - Always parse with `new Date(...)` and compare on the **local** calendar date. Never slice the string. A 01:00 IST check-in is the previous day in UTC and must count for the IST date.
  - No local-date helper exists yet.
- **The claim forms default the date to the UTC date.** `new Date().toISOString().split('T')[0]` at `Expenses.jsx:38`, and the quick-expense form in `Projects.jsx`. A claim entered between 00:00 and 05:30 IST without touching the date therefore carries the previous day, and would get false attendance warnings. *My call:* fix both defaults to the local date as part of this work.
- **Employee ids don't always match.** Claims made through a project's "quick expense" store `employee_id = user.uid`, which may not match an employee record. Attendance stores `employeeId` as the employee record's id. A claim must never drop out of the screen because its submitter can't be resolved (section 6.3).
- **Two field names for the note.** Claims from the Expenses page use `remarks`. Quick expenses use `notes`. Show whichever is present.
- **`Expenses.jsx` is already about 1,700 lines.** New logic goes in a pure module and the new screen in its own component (section 7).

## 5. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | One view: claims grouped by job, day by day | Ideal for project owners. Awkward for an accountant clearing one person's claims across several jobs. |
| B | A plain list with a details panel per claim | Works for every style, but you judge one claim at a time and never see the job or the person as a whole. |
| **C** | **A "Group by" switch (Project / Employee / Date / None) with the same filters, attendance and warnings in every view** | Supports every way of working. More to build than A or B. |

**Chosen: C.** It fits the requirement that the approver and their way of working vary from one organisation to another. It also gives the employee, date and project filtering first asked for. A serves only project owners. B loses the whole-job picture, which was the reason for this work. Approving from inside each project's page was also considered and dropped: the approver would have to go project by project to clear the queue.

## 6. The design

### 6.1 Layout

The status tabs **Pending / Clarification / Disapproved** stay as they are. Below them:

```
[Employee ▾] [Project ▾] [From ▭] [To ▭] [Category ▾]  ☐ Only with warnings  ☐ Projects I own
Group by:  (Project)  Employee  Date  None
────────────────────────────────────────────────────────────────────────────────────
▼ Sharma Wedding · Jaipur · setup 11 Dec · 12–15 Dec · Ongoing · Owner: Anil   Value ₹4,20,000
  Billed to client vs claimed (before GST)
    Travel & transport  billed ₹8,000  │ approved ₹6,900 + pending ₹1,950 = ₹8,850  ⚠ ₹850 over
    Food                billed ₹12,000 │ approved ₹7,400 + pending ₹2,400 = ₹9,800
    Lodging             not in quote   │ pending ₹3,000                              ⚠
  13 Dec — on site: Ravi 08:55–21:10 · Amit 09:20–21:05
    ☐ Ravi    Food    ₹2,400  [bill]  In 08:55–Out 21:10 · Site ✓   "lunch+dinner, 3 crew"
    ☐ Suresh  Travel  ₹1,200  [bill]  ⚠ No check-in that day
  [Approve 3 without warnings · ₹4,350]                    [Approve] [Clarify] [Reject] per line
▼ General Ops (no project)
  This month: approved ₹14,200 + pending ₹3,100 · average of last 3 months ₹12,800 a month
    ☐ 13 Dec  Ravi  Fuel ₹900  In 08:55–Out 21:10 · Site: Sharma Wedding
       ⚠ Checked in at Sharma Wedding that day. Should this go to that job?
```

On mobile the same content stacks into cards, as the current mobile layout does.

### 6.2 Filters

All filters apply before grouping and work together.

| Filter | Behaviour |
|---|---|
| Employee | Lists everyone with a claim in the current tab, including unresolved submitters (section 6.3). |
| Project | Projects with a claim in the current tab, plus a **General Ops (no project)** option. |
| From / To | Compared with the claim's `date`, inclusive. |
| Category | The categories present in the current tab. |
| Only with warnings | Keeps only claims that have at least one warning. |
| Projects I own | Hides claims on projects someone else owns. **General Ops claims stay visible**, because they have no owner and any approver may clear them. Shown only when the viewer owns at least one project. **Off by default for everyone**, so nothing is hidden unless the approver asks. The choice is remembered per user in `localStorage`. The label is deliberately not "My projects": the Projects page already uses that for projects you're *assigned to*. *(My call.)* |

**Filters narrow the claims you see, never the context.** Billed vs claimed, "claims so far", the people on site and the employee's balance are always worked out from all of that project's or person's claims and attendance, not just the filtered ones.

Changing any filter, the grouping or the tab clears the ticked claims (the same as today's page-change behaviour).

### 6.3 Claim line

Each claim shows:
- date, employee, category, amount
- the note (`remarks` or `notes`)
- a proof link, or "no bill"
- the attendance chip (section 6.4)
- warnings (section 6.5)
- the existing badges: clarification question and answer, reason for disapproval
- a partner-approval badge, following the **database rule** rather than the stored field alone (`firestore.rules:665-669`). In a partnership firm with a threshold above 0, a claim above the threshold can be approved only when `partner_approval_status === 'approved'`. Otherwise, Approve is disabled on that line, with the reason in a tooltip:
  - `'pending'`: "Needs partner approval first"
  - `'rejected'`: "Rejected by a partner"
  - field missing (quick expenses never set it): "Above the partner limit, not sent to partners"

**Employee name.** Look up `employee_id` among the employees. If that fails, use the same fallback as History's `empName` (the viewer's own uid). If it still doesn't resolve, show **"Unlinked submitter (abc123…)"** with the first 6 characters of the id. These claims still appear, can still be filtered and grouped, and get the attendance note "Can't match attendance: submitter isn't linked to an employee". That note is information, not a warning.

### 6.4 Attendance chip

For a claim by employee E on date D, the chip shows **every** time log of E that overlaps local day D, meaning check-in before the end of D and check-out (or "now", if still open) after the start of D. This covers overnight shifts. One segment per log:

- `In 08:55 – Out 21:10 · Site: <project_name>`, `· HQ` or `· Remote`
- A Site log with no project (shift-request logs often have none) → `· Site (no project recorded)`
- No check-out on a past date → `In 09:10 – no check-out`
- `autoClosed` → add "(auto-closed)". `adminAdjusted`, or `source === 'SR'` (corrected through a shift request) → add "(corrected)".
- On a project claim, add `✓` when a segment is a Site log at the claim's project (matched on `project_id`).

Times are local time in 24-hour `HH:MM`. With no overlapping logs the chip reads "No check-in that day", which is also warning W1.

**When attendance isn't in use** *(my call)*:
- **For the whole company:** when there are no time logs at all, or the `hr_module` plan feature is off, hide the attendance chip, never raise W1, W2 or W7, and show one line above the list: "Attendance isn't recorded, so claims aren't checked against check-ins."
- **For one person:** when an employee has no time logs in the 60 days before the claim date, the chip reads "Doesn't use attendance". W1, W2 and W7 aren't raised for that claim. This stops a person who never checks in from flagging every claim. The approver still sees the gap.

### 6.5 Warnings

Warnings never block anything. Each has a fixed code (for tests) and a plain sentence.

| Code | When | Text |
|---|---|---|
| W1 no-checkin | The employee resolves, but has no time log overlapping the claim date. | No check-in that day |
| W2 elsewhere | Project claim; the employee has logs that day, but none is a Site log at this project. Not raised when one of the day's logs is a Site log with no project recorded (it may have been this job). | Checked in at HQ that day / Worked remote that day / Checked in at {other project} that day |
| W3 outside-dates | Project claim dated more than 1 day before the earliest of setup/start, or more than 1 day after the end (`projectOccupancyWindow`). The 1-day allowance for travel is a named constant. | Claim date is outside the job's dates ({setup} – {end}) |
| W4 not-on-team | Project claim; the project's `assigned_employees` isn't empty and doesn't include the employee. Skipped when the team list is empty. | Not on this job's team list |
| W5 repeat | Another claim that wasn't rejected or disapproved (in any status, including already approved) has the same employee, date, category and amount, **or** the same `proof_url`. | Possible repeat of a claim on {date} ({status}) |
| W6 over-billed | Only for viewers who may see this project's money, and never on package-priced jobs (section 6.7). Approved, pending and clarification claims in this claim's cost head (section 6.7), including this one, exceed the amount billed before GST, **or** the head was billed nothing. Not raised for the "Other" head. | Travel & transport over what was billed by ₹850 / Lodging isn't in the quote |
| W7 general-on-site | General Ops claim; the employee has a Site log at a project that day. | Checked in at {project} that day. Should this go to that job? |

W7 needs a Site log that names a project. A Site log with no project doesn't raise it.

W1, W2 and W7 aren't raised for unlinked submitters, or when attendance isn't in use (section 6.4). A viewer who can't see a project's money never gets W6, so "without warnings" can mean slightly different things for different viewers. That's acceptable.

### 6.6 Group headers

**Project** (the default). Groups are ordered by their oldest pending claim, oldest first, with General Ops last. Header:
- project name, venue, setup/start–end dates, status, owner's name. Client name if it's easily available; this is the builder's call.
- **If the viewer may see this project's money:** the project value (`getProjectGrandTotal`) and the billed-vs-claimed table (section 6.7).
- **For every approver:** claims so far on the project: approved total, plus pending and clarification total.

Inside the group, claims are sub-grouped by date (oldest first). Each date line shows who had a Site log at **this** project that day, with their times.

**General Ops (no project).** Header: this calendar month's approved and pending totals (by claim date), and the average approved per month over the last 3 complete calendar months.

**Employee.** Ordered by name. Header:
- total in the current tab
- the number of different jobs the claims cover
- for viewers with `expenses.view_payments` only: the open balance. `buildExpenseMaster(...)` returns one row per employee with activity, so find the row by id. Show "Holds ₹X unspent advance" when positive, "Owed ₹X" when negative, and nothing when there's no row (including unlinked submitters).

**Date.** Oldest first. Header: everyone who checked in that day, with where and when, plus the total claimed that day in this view.

**None.** Today's table with an attendance column and warnings under each line. It keeps today's 20-per-page paging. Sorting changes on purpose from today's newest-first to **oldest first**, matching the other views, so the claims that have waited longest come up first *(my call)*.

The builder decides whether the grouped views page through groups or collapse them. They must stay responsive with about 500 claims in a tab.

### 6.7 Billed vs claimed: cost heads

Claim categories map to the project's billed logistics (`logistics_costs`, summed with `sumLogisticsRecord`, **amount before GST**):

| Cost head | Billed from `logistics_costs` | Claim categories |
|---|---|---|
| Travel & transport | `travel` + `transport` | Travel, Fuel, Local Transport |
| Food | `food` | Food |
| Lodging | `accommodation` | Lodging |
| Labour | `labour` | Labour |
| Other | (nothing billed) | Consumables, Misc, and any custom category |

The comparison uses the amount before GST because the GST charged to the client isn't the company's money. The "Other" head shows claimed totals only, with no billed column and no W6. A head appears in the table when either its billed amount or its claimed amount is above zero.

**Decided by the owner on 2026-12-20.** Two kinds of project are handled differently:
- **Package-priced jobs** (`package_cost > 0`). The package price replaces the itemised prices (`getProjectGrandTotal`, `helpers.js:113`), so `logistics_costs` may be empty or only part of the package. Show no per-head table and no W6. Instead, one line, shown only to viewers who may see this project's money: "Claims so far ₹X = Y% of the package price".
- **Costs billed to the client at actuals** (`reimbursable_expenses`, the "Client Actuals" list on a project, which uses the same categories as claims). Add them to the billed amount of the matching head, so lodging billed at actuals isn't flagged "not in the quote".

### 6.8 Actions

- **Per claim:** Approve, Clarify and Reject, exactly as today, through the same handlers.
- **Ticked claims:** the existing bulk bar (Approve, Clarify or Disapprove the selected claims) stays on the Pending tab.
- **Per group, on the Pending tab:** **"Approve N without warnings · ₹total"**. It acts on **only that group's** pending claims that have no warnings and aren't blocked. Claims ticked in other groups are ignored and stay ticked. A confirmation shows the count and total, then the same checked approval runs as for ticked claims.
- **Bulk approval runs single approval's checks.** Move the existing checks from `handleApprove` into one shared function that returns why a claim can't be approved, or nothing if it can:
  - the claim's financial year is locked (`assertFYNotLocked`)
  - the claim can't yet be approved under the partner rule (section 6.3)
  - it's the approver's own claim in a partnership firm

  Known gap, not fixed here: managers don't load `fiscalYearClosings` (`App.jsx`), and the database rule for expenses doesn't check the year. For a manager, a year that was closed but not locked by hand won't show as closed, so they can approve into it, today and after this work. See section 11.

  Single and bulk approval both call it. Bulk approval skips blocked claims and reports them ("Approved 7. Skipped 2: 1 in a closed year, 1 awaiting partner approval"). It writes with `Promise.allSettled`, logs only the writes that succeeded, and reports the ones that failed. Today `handleBulkApprove` runs none of these checks, and with `Promise.all` one rejected write hides the others' results.

## 7. Code shape

- `src/utils/expenseReview.js`: a new pure module with no React or Firebase, like `expenseMaster.js`. Suggested functions: `localDateKey`, `buildAttendanceIndex(timeLogs)`, `attendanceFor`, `costHeadOf(category)`, `billedByHead(project)`, `claimedByHead(expenses)`, `reviewWarnings(...)`, `groupClaims(claims, by, ctx)`, `generalOpsBaseline(expenses, today)` and `approvalBlockReason(claim, ctx)`. The builder may rename or split them.
- `src/components/expenses/ExpenseApprovalReview.jsx`: the new screen. It receives data, permissions and the action handlers from `Expenses.jsx`.
- `src/pages/Expenses.jsx`: replace the `viewMode === 'approvals'` block with the new component and route the bulk handlers through `approvalBlockReason`.
- `src/App.jsx`: pass `timeLogs` to `<Expenses>`.
- The project-money rule: extract `projectFinanceVisible` from `Projects.jsx` into a shared helper so both pages use the same rule. This is the builder's call, but the rule must be the same.

## 8. Testing

- Add `tests/expense-review.test.js` (vitest) for the pure module:
  - local-date matching, including a 01:00 IST check-in, an overnight shift, and a shift-request log in the no-zone form (`2026-12-13T09:00`). Build test times with local-time constructors so the tests pass in any timezone.
  - Remote logs, Site logs with no project, and "attendance isn't in use" (for the whole company and for one person)
  - the partner rule: pending, rejected and missing field, each above and below the threshold
  - each warning W1–W7, both when it fires and when it must not
  - cost-head mapping and billed-vs-claimed, before GST, with split `lines`
  - grouping order
  - the General Ops baseline
  - `approvalBlockReason`
- Run the full test suite.
- Check in the running app as **admin** and as a **manager** who owns one project and not another. On the project they don't own, the manager must see attendance and claims but no billed or project-value figures and no W6.

## 9. Calls made while writing this (for the owner to check)

1. "Projects I own" is off by default and never hides General Ops claims.
2. When attendance isn't used, by the whole company or by one person (no check-ins in 60 days), attendance warnings are switched off rather than raised on every claim.
3. Remote logs and Site logs with no project count as checked in. A Site log with no project doesn't trigger "elsewhere".
4. Claims up to 1 day before setup or after the job's end count as inside the job's dates (travel days).
5. Billed-vs-claimed uses the amount before GST.
6. The partner block follows the database rule, including claims rejected by a partner and quick expenses that never reached the partners.
7. Every view, including the plain list, is sorted oldest first.
8. The claim forms' default date is fixed to the local date.
9. A group's "Approve without warnings" touches only that group.

## 10. Left to the builder

The visual styling (match the page as it is today); whether groups collapse; paging in grouped views; exact wording beyond the warning texts above; and whether to extract `projectFinanceVisible`, as long as the rule stays the same.

## 11. Later, not now

- Naming a specific approver per company or per project.
- Two-step approval.
- A "move to project" action for General Ops claims.
- Spending limits per person per day.
- Checking travel claims against distance using the site's and HQ's coordinates.
- **Managers can approve into a closed financial year.** This gap exists today. It needs the closing records made readable for managers, or a year check in the expense database rule.
- **Quick expenses above the partner limit never reach the partners.** The quick-expense form doesn't set `partner_approval_status: 'pending'` the way the Expenses page does, so such a claim can't be approved and isn't on the Partnership page either. This screen will show it as blocked (section 6.3). The form itself needs fixing.
