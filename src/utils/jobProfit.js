/**
 * The profit of one job, worked out ONE way for the Reports page and the
 * Business Report (audit findings 135, 137, 138). Pure and testable.
 *
 * The owner's decisions (2026-12-24):
 *   - Show the WHOLE job. Income and vendor cost are each split into "invoiced"
 *     and "not yet invoiced", so the invoiced part is what the books hold
 *     (owner's rules 3 and 4: work is income, and a vendor order is a cost, only
 *     once invoiced) and the total is what the job earns in the end.
 *   - Transport and other logistics charged to the client are INCOME. Their real
 *     cost comes in through expense claims and vendor orders; the charge is not
 *     also taken off as a cost.
 *   - Only APPROVED expense claims are a cost. Pending ones are shown apart.
 *   - Everything is without GST: GST collected and paid is not income or cost.
 *
 * Vendor cost uses the vendor rule (./vendorAccount), with one difference of
 * purpose: planned vendor work (an order for a job not started, an allocation
 * with no order) is not OWED yet, but it IS part of what the job will cost, so
 * it is in the job's cost on a line of its own.
 *
 * Client reimbursables are money the client repays on top of the job. They are
 * not income here; what is still to recover is reported apart.
 */
import { getProjectRevenue } from './accounting';
import { vendorAccount } from './vendorAccount';
import { isActiveTaxInvoice, isProjectInvoiced, getProjectUnbilledReimbursable, toNum } from './helpers';

const round2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
// A job that is running or finished. Same set the books use for vendor orders.
const STARTED = new Set(['Ongoing', 'Completed', 'Closed']);
const isRefusedClaim = (status) => status === 'Rejected' || status === 'Disapproved';

const emptyJobProfit = () => ({
  income: { invoiced: 0, notInvoiced: 0, total: 0 },
  outsourcing: { invoiced: 0, notInvoiced: 0, planned: 0, total: 0 },
  expenses: { approved: 0, pending: 0 },
  reimbursableToRecover: 0,
  cost: 0,
  profit: 0,
  marginPct: 0,
  booked: { income: 0, cost: 0, profit: 0 },
});

const invoiceProjectIds = (inv) => {
  const ids = Array.isArray(inv.project_ids) && inv.project_ids.length ? inv.project_ids : (inv.project_id ? [inv.project_id] : []);
  return [...new Set(ids.filter(Boolean))];
};

/**
 * Invoiced income (without GST) per job. An invoice for several jobs is shared
 * between them by job value (plus any reimbursable the invoice took in for that
 * job); the last job takes the remainder so the shares add up to the invoice.
 */
const invoicedIncomeByJob = (projects, taxInvoices) => {
  const valueOf = {};
  projects.forEach((p) => { if (p) valueOf[p.id] = getProjectRevenue(p, null).taxable; });
  const out = {};
  (taxInvoices || []).forEach((inv) => {
    if (!inv || !isActiveTaxInvoice(inv.status)) return;
    const ids = invoiceProjectIds(inv);
    if (!ids.length) return;
    const taxable = round2(inv.taxable);
    const weights = ids.map((id) => (valueOf[id] || 0) + toNum(inv.reimbursable_by_project && inv.reimbursable_by_project[id]));
    const weightSum = weights.reduce((s, w) => s + w, 0);
    let left = taxable;
    ids.forEach((id, i) => {
      const share = i === ids.length - 1 ? round2(left) : round2(weightSum > 0 ? (taxable * weights[i]) / weightSum : taxable / ids.length);
      left = round2(left - share);
      out[id] = round2((out[id] || 0) + share);
    });
  });
  return out;
};

/**
 * @param {object} input
 * @param {object[]} input.projects
 * @param {object[]} [input.expenses]          staff expense claims
 * @param {object[]} [input.purchaseInvoices]  vendor invoices this role can read
 * @param {object[]} [input.taxInvoices]       tax invoices this role can read
 * @returns {Object<string, object>} job profit keyed by project id
 */
export const buildJobProfits = ({ projects = [], expenses = [], purchaseInvoices = [], taxInvoices = [] } = {}) => {
  const jobs = (projects || []).filter(Boolean);
  const invoiced = invoicedIncomeByJob(jobs, taxInvoices);

  // Vendor cost of every job in one pass, without GST.
  const vendorCost = {};
  vendorAccount({ anyVendor: true, projects: jobs, purchaseInvoices: purchaseInvoices || [] }).lines.forEach((l) => {
    if (!l.projectId) return; // a vendor invoice that names no job is not a job cost
    const c = vendorCost[l.projectId] || (vendorCost[l.projectId] = { invoiced: 0, notInvoiced: 0, planned: 0 });
    if (l.kind === 'invoice') c.invoiced += l.base;
    else if (l.kind === 'po') c.notInvoiced += l.base;
    else c.planned += l.base;
  });

  const claims = {};
  (expenses || []).forEach((e) => {
    if (!e || !e.project_id || isRefusedClaim(e.status)) return;
    const c = claims[e.project_id] || (claims[e.project_id] = { approved: 0, pending: 0 });
    if (e.status === 'Approved') c.approved += toNum(e.amount);
    else c.pending += toNum(e.amount);
  });

  const out = {};
  jobs.forEach((p) => {
    const jp = emptyJobProfit();
    const own = getProjectRevenue(p, null).taxable;
    if (invoiced[p.id] != null) jp.income.invoiced = invoiced[p.id];
    else if (isProjectInvoiced(p.invoice_status)) jp.income.invoiced = round2(own); // number stamped on the job, no invoice record
    else jp.income.notInvoiced = round2(own);
    jp.income.total = round2(jp.income.invoiced + jp.income.notInvoiced);

    const vc = vendorCost[p.id] || { invoiced: 0, notInvoiced: 0, planned: 0 };
    jp.outsourcing = { invoiced: round2(vc.invoiced), notInvoiced: round2(vc.notInvoiced), planned: round2(vc.planned), total: round2(vc.invoiced + vc.notInvoiced + vc.planned) };

    const cl = claims[p.id] || { approved: 0, pending: 0 };
    jp.expenses = { approved: round2(cl.approved), pending: round2(cl.pending) };
    jp.reimbursableToRecover = getProjectUnbilledReimbursable(p, taxInvoices || []);

    jp.cost = round2(jp.outsourcing.total + jp.expenses.approved);
    jp.profit = round2(jp.income.total - jp.cost);
    jp.marginPct = jp.income.total > 0 ? Math.round((jp.profit / jp.income.total) * 1000) / 10 : 0;
    const bookedCost = round2(jp.outsourcing.invoiced + jp.expenses.approved);
    jp.booked = { income: jp.income.invoiced, cost: bookedCost, profit: round2(jp.income.invoiced - bookedCost) };
    out[p.id] = jp;
  });
  return out;
};

/** Rows of Reports > Project Profit & Loss for one job. Costs are negative. */
export const jobProfitRows = (jp) => {
  if (!jp) return [];
  const INCOME = 'INCOME (without GST)';
  const COSTS = 'COSTS (without GST)';
  const rows = [
    { Section: INCOME, Item: 'Invoiced', Amount: jp.income.invoiced },
    { Section: INCOME, Item: 'Not yet invoiced', Amount: jp.income.notInvoiced },
    { Section: INCOME, Item: 'Total job income', Amount: jp.income.total, _isTotal: true },
    { Section: COSTS, Item: 'Vendor invoices', Amount: round2(0 - jp.outsourcing.invoiced) },
    { Section: COSTS, Item: 'Vendor orders not yet invoiced', Amount: round2(0 - jp.outsourcing.notInvoiced) },
    { Section: COSTS, Item: 'Planned vendor work (no order yet, or job not started)', Amount: round2(0 - jp.outsourcing.planned) },
    { Section: COSTS, Item: 'Staff expense claims (approved)', Amount: round2(0 - jp.expenses.approved) },
    { Section: COSTS, Item: 'Total job costs', Amount: round2(0 - jp.cost), _isTotal: true },
    { Section: 'PROFIT', Item: 'Job profit / loss', Amount: jp.profit, _isTotal: true },
    { Section: 'PROFIT', Item: 'Of which already in the books (invoiced income less vendor invoices and approved claims)', Amount: jp.booked.profit },
  ];
  if (jp.expenses.pending > 0) rows.push({ Section: 'NOT COUNTED', Item: 'Expense claims awaiting approval', Amount: jp.expenses.pending });
  if (jp.reimbursableToRecover > 0) rows.push({ Section: 'NOT COUNTED', Item: 'Client reimbursables still to recover', Amount: jp.reimbursableToRecover });
  return rows;
};

// A date-only string is that calendar day here, whatever the time zone.
const toDay = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
};

/**
 * Section 1 of the Business Report: every job that touches the period is listed
 * (the equipment and staff sections are built from this list), but its money is
 * counted ONCE: only for a job that has started, in the period it ends in. A
 * quote is not income, and a job that runs across two periods was counted in both.
 */
export const businessReportJobs = ({ projects = [], clients = [], profits = {}, start = null, end = null } = {}) => {
  const totals = { revenue: 0, invoiced: 0, directCosts: 0, outsourcingCosts: 0, netProfit: 0, bookedProfit: 0, pendingClaims: 0, jobs: 0 };
  if (!start || !end) return { rows: [], totals };
  const clientName = {};
  (clients || []).forEach((c) => { if (c) clientName[c.id] = c.name; });
  const rows = (projects || [])
    .filter((p) => p && p.status !== 'Cancelled')
    .filter((p) => toDay(p.end_date) >= start && toDay(p.start_date) <= end)
    .sort((a, b) => toDay(a.start_date) - toDay(b.start_date))
    .map((p) => {
      const jp = profits[p.id] || emptyJobProfit();
      const started = STARTED.has(p.status);
      const endsHere = toDay(p.end_date) >= start && toDay(p.end_date) <= end;
      const counted = started && endsHere;
      return {
        id: p.id,
        name: p.project_name,
        client: clientName[p.client_id] || '—',
        status: p.status,
        startDate: p.start_date,
        endDate: p.end_date,
        venue: p.venue || '—',
        revenue: jp.income.total,
        invoiced: jp.income.invoiced,
        directCosts: jp.expenses.approved,
        outsourcingCosts: jp.outsourcing.total,
        netProfit: jp.profit,
        margin: jp.income.total > 0 ? ((jp.profit / jp.income.total) * 100).toFixed(1) : '0.0',
        bookedProfit: jp.booked.profit,
        pendingClaims: jp.expenses.pending,
        counted,
        note: counted ? '' : (!started ? 'Not started: not in the totals' : 'Ends in another period: counted there'),
      };
    });
  rows.filter((r) => r.counted).forEach((r) => {
    totals.revenue += r.revenue;
    totals.invoiced += r.invoiced;
    totals.directCosts += r.directCosts;
    totals.outsourcingCosts += r.outsourcingCosts;
    totals.netProfit += r.netProfit;
    totals.bookedProfit += r.bookedProfit;
    totals.pendingClaims += r.pendingClaims;
    totals.jobs += 1;
  });
  Object.keys(totals).forEach((k) => { totals[k] = round2(totals[k]); });
  return { rows, totals };
};

/**
 * Section 5 of the Business Report: what was spent in the period, by category.
 * Approved expense claims dated in the period (job claims and general ones),
 * plus the vendor cost of the jobs counted in the period (`outsourcing`, without
 * GST). Claims awaiting approval are reported apart. Transport and the like
 * charged to a client are income, so they are not listed here as spending.
 */
export const businessReportExpenses = ({ expenses = [], outsourcing = 0, start = null, end = null } = {}) => {
  if (!start || !end) return { rows: [], total: 0, awaitingApproval: 0 };
  const byCategory = {};
  let awaitingApproval = 0;
  (expenses || []).forEach((e) => {
    if (!e || isRefusedClaim(e.status)) return;
    const when = toDay(e.date || e.created_at);
    if (!(when >= start && when <= end)) return;
    if (e.status !== 'Approved') { awaitingApproval += toNum(e.amount); return; }
    const category = e.category || 'Misc';
    byCategory[category] = (byCategory[category] || 0) + toNum(e.amount);
  });
  if (toNum(outsourcing) > 0) byCategory['Outsourcing / Sub-contractors'] = (byCategory['Outsourcing / Sub-contractors'] || 0) + toNum(outsourcing);
  const rows = Object.entries(byCategory)
    .map(([category, total]) => ({ category, total: round2(total) }))
    .sort((a, b) => b.total - a.total);
  return { rows, total: round2(rows.reduce((s, r) => s + r.total, 0)), awaitingApproval: round2(awaitingApproval) };
};
