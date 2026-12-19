import { describe, it, expect } from 'vitest';
import { buildProjectEditPayload, buildItemEdit } from '../src/utils/projectEdit.js';

const ORG = '07AAAAA0000A1Z5';
const form = {
  project_name: 'Expo', client_id: 'c1', start_date: '2026-12-20', end_date: '2026-12-22', setup_date: '2026-12-19', venue: 'Hall 5',
  site_lat: null, site_lng: null, status: 'Confirmed', invoice_status: 'Invoiced', invoice_no: 'GST/001', invoice_date: '2026-12-23',
  items: [], assigned_employees: [], logistics_costs: {}, package_cost: 0, package_cost_gst: 18,
  party_company_id: 'primary', party_company_name: '', party_company_gstin: '', party_company_address: '',
};
const client = { id: 'c1', name: 'Acme', gstin: '29BBBBB0000B1Z3', address: 'Bengaluru', owner_id: 'mgrA' };
const company = { id: 'primary', name: 'Acme', gstin: '29BBBBB0000B1Z3', address: 'Bengaluru' };

describe('buildProjectEditPayload', () => {
  it('for someone who cannot see the money or the client, saves only what the form edits', () => {
    const data = buildProjectEditPayload({ form: { ...form, venue: 'Hall 6' }, baseline: form, client: undefined, company: null, canSeeMoney: false, orgGstin: ORG });
    expect(data).toEqual({ project_name: 'Expo', client_id: 'c1', start_date: '2026-12-20', end_date: '2026-12-22', setup_date: '2026-12-19', venue: 'Hall 6', site_lat: null, site_lng: null });
  });

  it('never sends items, team, logistics, status or invoice fields from the form', () => {
    const data = buildProjectEditPayload({ form, baseline: form, client, company, canSeeMoney: true, orgGstin: ORG });
    for (const k of ['items', 'assigned_employees', 'logistics_costs', 'status', 'invoice_status', 'invoice_no', 'invoice_date']) expect(k in data).toBe(false);
  });

  it('does not send the package cost unless it was changed', () => {
    const same = buildProjectEditPayload({ form, baseline: form, client, company, canSeeMoney: true, orgGstin: ORG });
    expect('package_cost' in same).toBe(false);
    expect('package_cost_gst' in same).toBe(false);
    const changed = buildProjectEditPayload({ form: { ...form, package_cost: 250000 }, baseline: form, client, company, canSeeMoney: true, orgGstin: ORG });
    expect(changed.package_cost).toBe(250000);
    expect(changed.package_cost_gst).toBe(18);
  });

  it('ignores a package cost typed by someone who cannot see the money', () => {
    const data = buildProjectEditPayload({ form: { ...form, package_cost: 5 }, baseline: form, client, company, canSeeMoney: false, orgGstin: ORG });
    expect('package_cost' in data).toBe(false);
  });

  it('writes the client company, owner and GST type when the client is known', () => {
    const data = buildProjectEditPayload({ form, baseline: form, client, company, canSeeMoney: true, orgGstin: ORG });
    expect(data).toMatchObject({ party_company_id: 'primary', party_company_name: 'Acme', party_company_gstin: '29BBBBB0000B1Z3', party_company_address: 'Bengaluru', client_owner_id: 'mgrA', supply_type: 'IGST', place_of_supply: '29' });
  });

  it('contains no undefined values, which the database rejects', () => {
    const data = buildProjectEditPayload({ form: { ...form, venue: undefined }, baseline: form, client: { ...client, owner_id: undefined }, company, canSeeMoney: true, orgGstin: ORG });
    expect(Object.values(data)).not.toContain(undefined);
  });
});

describe('buildItemEdit', () => {
  const item = { id: 'a2', item_id: 'i2', item_name: 'LED', qty: 20, rate: 1000, days: 2, gst_rate: 18, amount: 40000, gst_amount: 7200, total: 47200, description: '' };
  const noMoney = { id: 'a2', item_id: 'i2', item_name: 'LED', qty: 20, days: 2, description: '' };

  it('re-prices the line for someone who can see prices', () => {
    expect(buildItemEdit({ ...item, qty: '22' }, true).item).toMatchObject({ qty: 22, rate: 1000, gst_rate: 18, amount: 44000, gst_amount: 7920, total: 51920 });
  });

  it('keeps a 0% GST rate', () => {
    expect(buildItemEdit({ ...item, gst_rate: 0, qty: 1, days: 1 }, true).item).toMatchObject({ gst_rate: 0, gst_amount: 0, total: 1000 });
  });

  it('sends no price at all for someone who cannot see prices', () => {
    const out = buildItemEdit({ ...noMoney, qty: '22', rate: '', description: 'front' }, false).item;
    expect(out).toEqual({ id: 'a2', item_id: 'i2', item_name: 'LED', qty: 22, days: 2, description: 'front' });
  });

  it('rejects a bad quantity, days or rate', () => {
    expect(buildItemEdit({ ...item, qty: 0 }, true).error).toMatch(/Quantity/);
    expect(buildItemEdit({ ...item, days: 0 }, true).error).toMatch(/days/i);
    expect(buildItemEdit({ ...item, rate: -1 }, true).error).toMatch(/rate/i);
    expect(buildItemEdit({ ...noMoney, days: 0 }, false).error).toMatch(/days/i);
  });
});
