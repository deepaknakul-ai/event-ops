import { describe, it, expect } from 'vitest';
import { buildJobProfits, jobProfitRows, businessReportJobs, businessReportExpenses } from '../src/utils/jobProfit.js';
import { buildAccountingSnapshot } from '../src/utils/accounting.js';

// Audit findings 135, 137 and 138: a job's profit was worked out differently on
// the Reports page, the Business Report, the project page and in the books. The
// owner's decisions (2026-12-24):
//   - show the whole job, with income and vendor cost each split into "invoiced"
//     and "not yet invoiced", so the invoiced part matches the books;
//   - transport charged to the client is income (its real cost comes in through
//     expense claims and vendor orders), not also a cost of the same amount;
//   - only approved expense claims reduce profit; pending ones are shown apart;
//   - everything without GST.
const item = (amount, rate = 18) => ({ item_name: 'Line array', amount, gst_rate: rate, gst_amount: amount * rate / 100, total: amount * (1 + rate / 100) });
const job = (over = {}) => ({
  id: 'p1', project_name: 'Show 1', client_id: 'c1', status: 'Completed', start_date: '2026-06-15', end_date: '2026-06-18',
  items: [item(100000)], logistics_costs: { transport: { amount: 20000, gst: 18 } }, ...over,
});
const po = (over = {}) => ({ id: 'po1', po_no: 'PO-1', vendor_id: 'v1', vendor_name: 'SoundCo', status: 'Approved', date: '2026-06-16', subtotal: 30000, gst_amount: 5400, amount: 35400, ...over });
const pi = (over = {}) => ({ id: 'pi1', pi_no: 'PI-1', vendor_id: 'v1', vendor_name: 'SoundCo', invoice_date: '2026-06-20', amount: 32000, gst_amount: 5760, status: 'Verified', linked_po_id: 'po1', ...over });
const claim = (over = {}) => ({ id: 'e1', project_id: 'p1', employee_id: 'emp1', employee_name: 'Ravi', date: '2026-06-17', category: 'Food', amount: 4000, status: 'Approved', ...over });
const invoice = (over = {}) => ({ id: 'ti1', invoice_no: 'GST/001', invoice_date: '2026-06-25', client_id: 'c1', client_name: 'Acme', project_ids: ['p1'], taxable: 120000, gst_amount: 21600, final_amount: 141600, ...over });
const one = (input) => buildJobProfits({ expenses: [], purchaseInvoices: [], taxInvoices: [], ...input })[input.projects[0].id];

describe('profit of one job', () => {
  it('the audit example: nothing invoiced yet, on either side', () => {
    const jp = one({
      projects: [job({ purchase_orders: [po()], reimbursable_expenses: [{ amount: 5000 }] })],
      expenses: [claim(), claim({ id: 'e2', amount: 1000, status: 'Pending' })],
    });
    expect(jp.income).toEqual({ invoiced: 0, notInvoiced: 120000, total: 120000 });
    expect(jp.outsourcing).toEqual({ invoiced: 0, notInvoiced: 30000, planned: 0, total: 30000 });
    expect(jp.expenses).toEqual({ approved: 4000, pending: 1000 });
    expect(jp.reimbursableToRecover).toBe(5000);
    expect(jp).toMatchObject({ cost: 34000, profit: 86000, marginPct: 71.7 });
    // Only the approved claim is in the books so far.
    expect(jp.booked).toEqual({ income: 0, cost: 4000, profit: -4000 });
  });

  it('transport charged to the client is income and is not also taken off as a cost', () => {
    const jp = one({ projects: [job()] });
    expect(jp.income.total).toBe(120000);
    expect(jp.cost).toBe(0);
    expect(jp.profit).toBe(120000);
  });

  it('GST is left out on both sides', () => {
    const jp = one({ projects: [job({ purchase_orders: [po()] })] });
    expect(jp.income.total).toBe(120000); // not 1,41,600
    expect(jp.outsourcing.total).toBe(30000); // not 35,400
  });

  it('a tax invoice makes the income invoiced, at the invoice figure', () => {
    const jp = one({ projects: [job({ invoice_status: 'Invoiced' })], taxInvoices: [invoice({ taxable: 115000, gst_amount: 20700, final_amount: 135700 })] });
    expect(jp.income).toEqual({ invoiced: 115000, notInvoiced: 0, total: 115000 });
  });

  it('a cancelled tax invoice does not count: the job is not invoiced again', () => {
    const jp = one({ projects: [job()], taxInvoices: [invoice({ status: 'Cancelled' })] });
    expect(jp.income).toEqual({ invoiced: 0, notInvoiced: 120000, total: 120000 });
  });

  it('an invoice number stamped on the job (no invoice record) counts as invoiced at the job value', () => {
    const jp = one({ projects: [job({ invoice_status: 'Invoiced', invoice_no: 'GST/009', invoice_date: '2026-06-25' })] });
    expect(jp.income).toEqual({ invoiced: 120000, notInvoiced: 0, total: 120000 });
  });

  it('one invoice for two jobs is shared between them by job value, to the paisa', () => {
    const profits = buildJobProfits({
      projects: [job(), job({ id: 'p2', project_name: 'Show 2', items: [item(60000)], logistics_costs: {} })],
      taxInvoices: [invoice({ project_ids: ['p1', 'p2'], taxable: 170000.01, gst_amount: 30600, final_amount: 200600.01 })],
      expenses: [], purchaseInvoices: [],
    });
    expect(profits.p1.income.invoiced).toBe(113333.34);
    expect(profits.p2.income.invoiced).toBe(56666.67);
    expect(Math.round((profits.p1.income.invoiced + profits.p2.income.invoiced) * 100) / 100).toBe(170000.01);
  });

  it('a package job counts at its package price', () => {
    const jp = one({ projects: [job({ package_cost: 90000, package_cost_gst: 18 })] });
    expect(jp.income.total).toBe(90000);
  });
});

describe('vendor cost of a job', () => {
  it('a vendor invoice takes the place of its order, at the invoice figure, even while Pending', () => {
    const jp = one({ projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [pi({ status: 'Pending' })] });
    expect(jp.outsourcing).toEqual({ invoiced: 32000, notInvoiced: 0, planned: 0, total: 32000 });
  });

  it('a vendor invoice with no order counts when it names the job', () => {
    const jp = one({ projects: [job()], purchaseInvoices: [pi({ linked_po_id: '', project_id: 'p1', amount: 7000, gst_amount: 1260 }), pi({ id: 'x', linked_po_id: '', project_id: 'other', amount: 999 }), pi({ id: 'y', linked_po_id: '', amount: 888 })] });
    expect(jp.outsourcing.invoiced).toBe(7000);
  });

  it('a rejected vendor invoice does not count, and its order counts again', () => {
    const jp = one({ projects: [job({ purchase_orders: [po()] })], purchaseInvoices: [pi({ status: 'Rejected' })] });
    expect(jp.outsourcing).toEqual({ invoiced: 0, notInvoiced: 30000, planned: 0, total: 30000 });
  });

  it('planned vendor work is part of the whole job cost, on its own line', () => {
    const upcoming = one({ projects: [job({ status: 'Confirmed', purchase_orders: [po()], vendor_allocations: [{ vendor_id: 'v2', item_name: 'Lights', amount: 8000, tax_amount: 9440 }] })] });
    expect(upcoming.outsourcing).toEqual({ invoiced: 0, notInvoiced: 0, planned: 38000, total: 38000 });
    expect(upcoming.profit).toBe(82000);
    const running = one({ projects: [job({ purchase_orders: [po()], vendor_allocations: [{ vendor_id: 'v2', item_name: 'Lights', amount: 8000, tax_amount: 9440 }] })] });
    expect(running.outsourcing).toEqual({ invoiced: 0, notInvoiced: 30000, planned: 8000, total: 38000 });
  });

  it('a cancelled order and another job\'s order are left out', () => {
    const profits = buildJobProfits({ projects: [job({ purchase_orders: [po({ status: 'Cancelled' })] }), job({ id: 'p2', purchase_orders: [po({ id: 'po2', po_no: 'PO-2' })] })], expenses: [], purchaseInvoices: [], taxInvoices: [] });
    expect(profits.p1.outsourcing.total).toBe(0);
    expect(profits.p2.outsourcing.total).toBe(30000);
  });

  it('a role that does not receive vendor invoices gets the figure stamped on the order', () => {
    const stamped = po({ purchase_invoice_id: 'pi1', purchase_invoice_no: 'PI-1', purchase_invoice_summary: { status: 'Verified', total: 37760, amount: 32000, gst_amount: 5760 } });
    const jp = one({ projects: [job({ purchase_orders: [stamped] })], purchaseInvoices: [] });
    expect(jp.outsourcing).toEqual({ invoiced: 32000, notInvoiced: 0, planned: 0, total: 32000 });
  });
});

describe('expense claims on a job', () => {
  it('only approved claims are a cost; pending and clarification are shown apart; rejected are nowhere', () => {
    const jp = one({ projects: [job()], expenses: [
      claim(), claim({ id: 'e2', amount: 1000, status: 'Pending' }), claim({ id: 'e3', amount: 500, status: 'Clarification' }),
      claim({ id: 'e4', amount: 700, status: 'Rejected' }), claim({ id: 'e5', amount: 300, status: 'Disapproved' }), claim({ id: 'e6', amount: 9000, project_id: 'other' }),
    ] });
    expect(jp.expenses).toEqual({ approved: 4000, pending: 1500 });
    expect(jp.cost).toBe(4000);
  });

  it('amounts stored as text are read as numbers', () => {
    const jp = one({ projects: [job()], expenses: [claim({ amount: '4,000' }), claim({ id: 'e2', amount: '250.50' })] });
    expect(jp.expenses.approved).toBe(4250.5);
  });
});

describe('agrees with the books', () => {
  it('a job fully invoiced, with its vendor invoice in: the job profit is the books\' net profit', () => {
    const projects = [job({ invoice_status: 'Invoiced', purchase_orders: [po()], reimbursable_expenses: [{ amount: 5000 }] })];
    const taxInvoices = [invoice()];
    const purchaseInvoices = [pi()];
    const expenses = [claim(), claim({ id: 'e2', amount: 1000, status: 'Pending' })];
    const jp = one({ projects, taxInvoices, purchaseInvoices, expenses });
    const snap = buildAccountingSnapshot({ clients: [{ id: 'c1', name: 'Acme', type: 'Client' }, { id: 'v1', name: 'SoundCo', type: 'Vendor' }], projects, taxInvoices, purchaseInvoices, expenses, fyFilter: 'all' });
    expect(jp).toMatchObject({ profit: 84000, booked: { income: 120000, cost: 36000, profit: 84000 } });
    expect(snap.profitAndLoss.netProfit).toBe(jp.booked.profit);
  });

  it('a finished job not yet invoiced, vendor not yet invoiced: the books show only the approved claim', () => {
    const projects = [job({ purchase_orders: [po()] })];
    const expenses = [claim()];
    const jp = one({ projects, expenses });
    const snap = buildAccountingSnapshot({ clients: [{ id: 'c1', name: 'Acme', type: 'Client' }, { id: 'v1', name: 'SoundCo', type: 'Vendor' }], projects, expenses, fyFilter: 'all' });
    expect(jp.profit).toBe(86000);
    expect(snap.profitAndLoss.netProfit).toBe(jp.booked.profit);
    expect(jp.booked.profit).toBe(-4000);
  });
});

describe('Reports > Project Profit & Loss rows', () => {
  it('lists income, costs and profit with the invoiced part named, and what is left out', () => {
    const jp = one({
      projects: [job({ purchase_orders: [po(), po({ id: 'po2', po_no: 'PO-2', subtotal: 10000, gst_amount: 1800, amount: 11800 })], vendor_allocations: [{ vendor_id: 'v2', item_name: 'Lights', amount: 8000, tax_amount: 9440 }], reimbursable_expenses: [{ amount: 5000 }] })],
      taxInvoices: [invoice()], purchaseInvoices: [pi()],
      expenses: [claim(), claim({ id: 'e2', amount: 1000, status: 'Pending' })],
    });
    expect(jobProfitRows(jp)).toEqual([
      { Section: 'INCOME (without GST)', Item: 'Invoiced', Amount: 120000 },
      { Section: 'INCOME (without GST)', Item: 'Not yet invoiced', Amount: 0 },
      { Section: 'INCOME (without GST)', Item: 'Total job income', Amount: 120000, _isTotal: true },
      { Section: 'COSTS (without GST)', Item: 'Vendor invoices', Amount: -32000 },
      { Section: 'COSTS (without GST)', Item: 'Vendor orders not yet invoiced', Amount: -10000 },
      { Section: 'COSTS (without GST)', Item: 'Planned vendor work (no order yet, or job not started)', Amount: -8000 },
      { Section: 'COSTS (without GST)', Item: 'Staff expense claims (approved)', Amount: -4000 },
      { Section: 'COSTS (without GST)', Item: 'Total job costs', Amount: -54000, _isTotal: true },
      { Section: 'PROFIT', Item: 'Job profit / loss', Amount: 66000, _isTotal: true },
      { Section: 'PROFIT', Item: 'Of which already in the books (invoiced income less vendor invoices and approved claims)', Amount: 84000 },
      { Section: 'NOT COUNTED', Item: 'Expense claims awaiting approval', Amount: 1000 },
      { Section: 'NOT COUNTED', Item: 'Client reimbursables still to recover', Amount: 5000 },
    ]);
  });

  it('leaves out the "not counted" lines when there is nothing in them', () => {
    const rows = jobProfitRows(one({ projects: [job()] }));
    expect(rows.some((r) => r.Section === 'NOT COUNTED')).toBe(false);
    expect(rows.find((r) => r.Item === 'Job profit / loss').Amount).toBe(120000);
  });
});

describe('Business Report job list', () => {
  const clients = [{ id: 'c1', name: 'Acme' }];
  const projects = [
    job(),
    job({ id: 'p2', project_name: 'Quote only', status: 'Quoted', start_date: '2026-06-20', end_date: '2026-06-21', items: [item(500000)], logistics_costs: {} }),
    job({ id: 'p3', project_name: 'Spans two months', status: 'Completed', start_date: '2026-06-29', end_date: '2026-07-02', items: [item(50000)], logistics_costs: {} }),
    job({ id: 'p4', project_name: 'Cancelled', status: 'Cancelled' }),
    job({ id: 'p5', project_name: 'Running', status: 'Ongoing', start_date: '2026-06-28', end_date: '2026-06-30', items: [item(40000)], logistics_costs: {}, purchase_orders: [po({ id: 'po5', po_no: 'PO-5', subtotal: 10000, gst_amount: 1800, amount: 11800 })] }),
  ];
  const profits = buildJobProfits({ projects, expenses: [claim()], purchaseInvoices: [], taxInvoices: [invoice()] });
  const june = { start: new Date(2026, 5, 1), end: new Date(2026, 5, 30, 23, 59, 59, 999) };
  const july = { start: new Date(2026, 6, 1), end: new Date(2026, 6, 31, 23, 59, 59, 999) };

  it('lists every job that touches the period, but counts money only for jobs that have started and end in it', () => {
    const { rows } = businessReportJobs({ projects, clients, profits, ...june });
    expect(rows.map((r) => [r.name, r.counted, r.note])).toEqual([
      ['Show 1', true, ''],
      ['Quote only', false, 'Not started: not in the totals'],
      ['Running', true, ''],
      ['Spans two months', false, 'Ends in another period: counted there'],
    ]);
  });

  it('totals add up the counted jobs only, without GST', () => {
    const { rows, totals } = businessReportJobs({ projects, clients, profits, ...june });
    expect(rows[0]).toMatchObject({ client: 'Acme', revenue: 120000, invoiced: 120000, directCosts: 4000, outsourcingCosts: 0, netProfit: 116000, margin: '96.7' });
    expect(totals).toEqual({ revenue: 160000, invoiced: 120000, directCosts: 4000, outsourcingCosts: 10000, netProfit: 146000, bookedProfit: 116000, pendingClaims: 0, jobs: 2 });
  });

  it('a job that spans two periods is counted once, in the period it ends in', () => {
    const inJuly = businessReportJobs({ projects, clients, profits, ...july });
    expect(inJuly.rows.map((r) => [r.name, r.counted])).toEqual([['Spans two months', true]]);
    expect(inJuly.totals.revenue).toBe(50000);
  });

  it('copes with no period and no jobs', () => {
    expect(businessReportJobs({ projects, clients, profits, start: null, end: null })).toEqual({ rows: [], totals: { revenue: 0, invoiced: 0, directCosts: 0, outsourcingCosts: 0, netProfit: 0, bookedProfit: 0, pendingClaims: 0, jobs: 0 } });
  });
});

// Section 5 of the Business Report. It used to add the transport, food and stay
// charged to the client as expenses of the same amount, and to count claims not
// yet approved. Transport charged to a client is income (owner's decision), so
// spending is now: approved claims dated in the period, plus the vendor cost of
// the jobs counted in the period.
describe('Business Report spending by category', () => {
  const june = { start: new Date(2026, 5, 1), end: new Date(2026, 5, 30, 23, 59, 59, 999) };
  const expenses = [
    claim({ category: 'Food', amount: 4000 }),
    claim({ id: 'e2', category: 'Food', amount: '1,000', date: '2026-06-30' }),
    claim({ id: 'e3', category: 'Fuel', amount: 2500, project_id: '', is_general: true }),
    claim({ id: 'e4', category: 'Fuel', amount: 900, status: 'Pending' }),
    claim({ id: 'e5', category: 'Fuel', amount: 300, status: 'Clarification' }),
    claim({ id: 'e6', category: 'Fuel', amount: 700, status: 'Rejected' }),
    claim({ id: 'e7', category: 'Food', amount: 6000, date: '2026-07-01' }),
    claim({ id: 'e8', category: '', amount: 50, date: '', created_at: '2026-06-10T09:00:00.000Z' }),
  ];

  it('adds approved claims by category and the vendor cost, largest first', () => {
    const out = businessReportExpenses({ expenses, outsourcing: 30000, ...june });
    expect(out.rows).toEqual([
      { category: 'Outsourcing / Sub-contractors', total: 30000 },
      { category: 'Food', total: 5000 },
      { category: 'Fuel', total: 2500 },
      { category: 'Misc', total: 50 },
    ]);
    expect(out.total).toBe(37550);
  });

  it('keeps claims awaiting approval apart, and leaves rejected ones out', () => {
    expect(businessReportExpenses({ expenses, outsourcing: 0, ...june }).awaitingApproval).toBe(1200);
  });

  it('has no row for transport charged to the client, and none for vendors when there is no vendor cost', () => {
    const out = businessReportExpenses({ expenses: [], outsourcing: 0, ...june });
    expect(out).toEqual({ rows: [], total: 0, awaitingApproval: 0 });
  });

  it('copes with no period', () => {
    expect(businessReportExpenses({ expenses, outsourcing: 5, start: null, end: null })).toEqual({ rows: [], total: 0, awaitingApproval: 0 });
  });
});
