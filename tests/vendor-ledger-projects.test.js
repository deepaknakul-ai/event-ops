import { describe, it, expect } from 'vitest';
import ledger from '../functions/ledger-project.js';

const { vendorLedgerProjects } = ledger;

// The public ledger link works out what a vendor is owed in the browser, with
// the same rule as the in-app screens. That rule needs each job's STATUS (an
// order counts as owed only once its job is running or finished), which the
// link did not receive before.
const doc = (id, data) => ({ id, data });
const VID = 'vendor-9';
const projectDocs = [
  doc('projA', { project_name: 'Expo', client_id: 'c1', status: 'Ongoing', venue: 'Hall 5', owner_id: 'u1', remarks: 'internal' }),
  doc('projB', { project_name: 'Wedding', client_id: 'c2', status: 'Confirmed' }),
  doc('projOld', { project_name: 'Old Show', client_id: 'c3', status: 'Closed', purchase_orders: [{ id: 'po5', po_no: 'PO-5', vendor_id: VID, amount: 5000 }] }),
  doc('projOwn', { project_name: 'Own Job', client_id: VID, status: 'Ongoing' }),
  doc('projNone', { project_name: 'No orders', client_id: 'c4', status: 'Ongoing' }),
];
const finDocs = [
  doc('projA', { package_cost: 500000, items: [{ rate: 1000 }], margin: 99999, purchase_orders: [
    { id: 'po1', po_no: 'PO-1', vendor_id: VID, amount: 10000 },
    { id: 'po2', po_no: 'PO-2', vendor_id: 'vendor-7', amount: 8000 },
  ], vendor_allocations: [{ vendor_id: VID, item_name: 'Truss', amount: 7000 }] }),
  doc('projB', { purchase_orders: [{ id: 'po3', po_no: 'PO-3', vendor_id: VID, amount: 3000 }] }),
  doc('projOwn', { purchase_orders: [{ id: 'po4', po_no: 'PO-4', vendor_id: VID, amount: 4000 }] }),
];

describe('vendorLedgerProjects', () => {
  it('gives each job the vendor has an order on, with its name and status', () => {
    const out = vendorLedgerProjects(projectDocs, finDocs, VID, new Set(['projOwn']));
    expect(out).toEqual([
      { id: 'projA', project_name: 'Expo', status: 'Ongoing', party_company_id: '', purchase_orders: [{ id: 'po1', po_no: 'PO-1', vendor_id: VID, amount: 10000 }] },
      { id: 'projB', project_name: 'Wedding', status: 'Confirmed', party_company_id: '', purchase_orders: [{ id: 'po3', po_no: 'PO-3', vendor_id: VID, amount: 3000 }] },
      { id: 'projOld', project_name: 'Old Show', status: 'Closed', party_company_id: '', purchase_orders: [{ id: 'po5', po_no: 'PO-5', vendor_id: VID, amount: 5000 }] },
    ]);
  });

  it('leaves out jobs the party owns as a client: those come through the client path', () => {
    const out = vendorLedgerProjects(projectDocs, finDocs, VID, ['projOwn']);
    expect(out.map((p) => p.id)).not.toContain('projOwn');
  });

  it('sends nothing else from the owning client\'s job', () => {
    const out = vendorLedgerProjects(projectDocs, finDocs, VID, new Set());
    out.forEach((p) => expect(Object.keys(p).sort()).toEqual(['id', 'party_company_id', 'project_name', 'purchase_orders', 'status']));
    const blob = JSON.stringify(out);
    for (const secret of ['500000', '99999', 'Hall 5', 'internal', 'u1', 'Truss', 'vendor-7', 'c1']) expect(blob).not.toContain(secret);
  });

  it('copes with nothing', () => {
    expect(vendorLedgerProjects(undefined, undefined, VID, undefined)).toEqual([]);
    expect(vendorLedgerProjects([doc('p', null)], [], VID, [])).toEqual([]);
  });
});
