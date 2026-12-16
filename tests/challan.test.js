import { describe, it, expect } from 'vitest';
import {
  EWAY_LIMIT, computeChallanValue, getEwayStatus, getChallanLimits, buildChallanItems,
  isReturnable, getChallanOverride, packageCostUpdate, parseOverride, getConsignee, challanValueUpdate, challanValueError,
} from '../src/utils/challan.js';

const ORG = '07AAA0000A1Z5';
const SAME_STATE = '07BBB0000B1Z5';
const OTHER_STATE = '29BBB0000B1Z5';

// A project allocation: 10 speakers at 500/day for 2 days, 18% GST.
const speakers = { id: 'a1', item_id: 'i1', item_name: 'Speaker', qty: 10, rate: 500, days: 2, gst_rate: 18, amount: 10000, gst_amount: 1800, total: 11800 };
const carpet = { id: 'a2', item_id: 'i2', item_name: 'Carpet', qty: 4, rate: 250, days: 1, gst_rate: 5, amount: 1000, gst_amount: 50, total: 1050 };
// The same item as field staff load it: without any prices.
const noMoney = { id: 'a1', item_id: 'i1', item_name: 'Speaker', qty: 10, days: 2 };

describe('computeChallanValue — value follows the quantity on the challan', () => {
  it('prices only the quantity sent, not the whole allocation', () => {
    // Saved challans keep the allocation's amount (10,000 for 10) beside qty 4.
    const v = computeChallanValue({ items: [{ ...speakers, qty: 4 }], orgGstin: ORG, clientGstin: SAME_STATE });
    expect(v.lines[0].taxable).toBe(4000);
    expect(v.lines[0].gstAmt).toBe(720);
    expect(v.lines[0].total).toBe(4720);
    expect(v.totals.total).toBe(4720);
  });

  it('groups GST by rate, highest first, and adds up to the lines', () => {
    const v = computeChallanValue({ items: [carpet, speakers], orgGstin: ORG, clientGstin: SAME_STATE });
    expect(v.byRate).toEqual([
      { rate: 18, taxable: 10000, cgst: 900, sgst: 900, igst: 0, gst: 1800, total: 11800 },
      { rate: 5, taxable: 1000, cgst: 25, sgst: 25, igst: 0, gst: 50, total: 1050 },
    ]);
    expect(v.totals).toEqual({ taxable: 11000, cgst: 925, sgst: 925, igst: 0, gst: 1850, total: 12850 });
  });

  it('charges IGST when the client is in another state', () => {
    const v = computeChallanValue({ items: [speakers], orgGstin: ORG, clientGstin: OTHER_STATE });
    expect(v.byRate[0]).toMatchObject({ cgst: 0, sgst: 0, igst: 1800 });
  });

  it('keeps a 0% item at 0%', () => {
    const v = computeChallanValue({ items: [{ ...speakers, gst_rate: 0 }], orgGstin: ORG, clientGstin: SAME_STATE });
    expect(v.totals.gst).toBe(0);
    expect(v.byRate[0].rate).toBe(0);
  });

  it('takes missing prices from the project (challan made by staff who cannot see rates)', () => {
    const v = computeChallanValue({ items: [{ ...noMoney, qty: 4 }], projectItems: [speakers], orgGstin: ORG, clientGstin: SAME_STATE });
    expect(v.totals.taxable).toBe(4000);
  });
});

describe('computeChallanValue — entered total', () => {
  const run = (override, items = [speakers, carpet]) =>
    computeChallanValue({ items, override, orgGstin: ORG, clientGstin: SAME_STATE });

  it('replaces the item value and shares it across items by their own value', () => {
    const v = run(5500);
    expect(v.overridden).toBe(true);
    expect(v.lines.map(l => l.taxable)).toEqual([5000, 500]);
    expect(v.totals).toMatchObject({ taxable: 5500, gst: 925, total: 6425 });
    expect(v.itemsTaxable).toBe(11000);
    expect(v.itemsTotal).toBe(12850);
  });

  it('adds up to the entered total exactly when it does not divide evenly', () => {
    const three = ['x', 'y', 'z'].map(id => ({ ...speakers, id }));
    const v = run(100, three);
    expect(v.lines.reduce((s, l) => s + Math.round(l.taxable * 100), 0)).toBe(10000);
    expect(v.totals.taxable).toBe(100);
  });

  it('shares by quantity when the items have no price', () => {
    const free = [{ ...speakers, rate: 0, amount: 0, qty: 3 }, { ...carpet, rate: 0, amount: 0, qty: 1 }];
    expect(run(1000, free).lines.map(l => l.taxable)).toEqual([750, 250]);
  });

  it('is ignored when blank, zero, negative or not a number', () => {
    for (const bad of ['', null, undefined, 0, '0', -5, 'abc']) {
      expect(parseOverride(bad)).toBe(null);
      expect(run(bad).totals.taxable).toBe(11000);
      expect(run(bad).overridden).toBe(false);
    }
    expect(parseOverride('1234.567')).toBe(1234.57);
  });
});

describe('getEwayStatus — by value including GST', () => {
  const at = (rate, override) => computeChallanValue({
    items: [{ ...speakers, qty: 1, days: 1, gst_rate: 0, rate }], override, orgGstin: ORG, clientGstin: SAME_STATE,
  });

  it('is needed only above the limit', () => {
    expect(getEwayStatus(at(EWAY_LIMIT))).toBe('not_required');
    expect(getEwayStatus(at(EWAY_LIMIT + 0.01))).toBe('required');
  });

  it('counts GST towards the limit', () => {
    const v = computeChallanValue({ items: [{ ...speakers, qty: 1, days: 1, rate: 45000 }], orgGstin: ORG, clientGstin: SAME_STATE });
    expect(getEwayStatus(v)).toBe('required'); // 45,000 + 18% = 53,100
  });

  it('asks for a check when an entered total takes the value below the limit', () => {
    expect(getEwayStatus(at(80000, 40000))).toBe('check');
  });

  it('does not ask for a check when the items were already below the limit', () => {
    expect(getEwayStatus(at(30000, 20000))).toBe('not_required');
  });

  it('is required when the entered total is above the limit', () => {
    expect(getEwayStatus(at(30000, 60000))).toBe('required');
  });

  it('is unknown when an item has no price, unless a total was entered', () => {
    expect(getEwayStatus(at(0))).toBe('unknown');
    expect(getEwayStatus(at(0, 20000))).toBe('not_required');
  });
});

describe('returnable items', () => {
  const project = {
    items: [speakers, carpet],
    challans: [
      { id: 'd1', type: 'delivery', items: [{ ...speakers, qty: 6 }, { ...carpet, qty: 4, returnable: false }] },
      { id: 'r1', type: 'return', items: [{ ...speakers, qty: 2 }] },
    ],
  };

  it('treats older challans and equipment as returnable, and services as not', () => {
    expect(isReturnable(speakers)).toBe(true);
    expect(isReturnable({ ...speakers, returnable: false })).toBe(false);
    expect(isReturnable(speakers, { item_type: 'Service' })).toBe(false);
    expect(isReturnable({ ...speakers, returnable: true }, { item_type: 'Service' })).toBe(true);
  });

  it('limits a delivery to what is left to send', () => {
    expect(getChallanLimits(project, speakers, 'delivery')).toEqual({ done: 6, maxQty: 4 });
    expect(getChallanLimits(project, speakers, 'delivery', 'd1')).toEqual({ done: 0, maxQty: 10 });
  });

  it('limits a return to what was delivered and not yet returned', () => {
    expect(getChallanLimits(project, speakers, 'return')).toEqual({ done: 2, maxQty: 4 });
  });

  it('does not offer a not-returnable delivery on a return challan', () => {
    expect(getChallanLimits(project, carpet, 'return')).toEqual({ done: 0, maxQty: 0 });
  });

  it('never goes below zero', () => {
    const p = { ...project, challans: [{ ...project.challans[0], items: [{ ...speakers, qty: 6, returnable: false }] }, project.challans[1]] };
    expect(getChallanLimits(p, speakers, 'return').maxQty).toBe(0);
  });
});

describe('buildChallanItems — what gets saved', () => {
  it('saves amounts for the quantity sent, with serials and returnable', () => {
    const out = buildChallanItems({ projectItems: [speakers, carpet], selection: { a1: 4, a2: 0 }, serials: { a1: ['S1'] }, returnable: { a1: false } });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'a1', qty: 4, amount: 4000, gst_amount: 720, total: 4720, serial_numbers: ['S1'], returnable: false });
  });

  it('keeps the saved price when the person editing cannot see rates', () => {
    const out = buildChallanItems({ projectItems: [noMoney], selection: { a1: 5 }, existingItems: [{ ...speakers, qty: 4 }] });
    expect(out[0]).toMatchObject({ qty: 5, rate: 500, gst_rate: 18, amount: 5000 });
  });

  it('never saves undefined, which the database rejects', () => {
    const out = buildChallanItems({ projectItems: [noMoney], selection: { a1: 5 } });
    expect(Object.values(out[0])).not.toContain(undefined);
    expect(out[0].amount).toBeUndefined();
    expect('amount' in out[0]).toBe(false);
  });
});

describe('entered total on the project', () => {
  it('is read from the project by challan id', () => {
    const project = { challan_values: { c1: { override: 5000, reason: 'Agreed' }, c2: { override: null } } };
    expect(getChallanOverride(project, { id: 'c1' })).toEqual({ override: 5000, reason: 'Agreed' });
    expect(getChallanOverride(project, { id: 'c2' })).toEqual({ override: null, reason: '' });
    expect(getChallanOverride({}, { id: 'c1' })).toEqual({ override: null, reason: '' });
  });

  it('becomes the package cost before GST, with the GST rate when there is only one', () => {
    const one = computeChallanValue({ items: [speakers], override: 9000, orgGstin: ORG, clientGstin: SAME_STATE });
    expect(packageCostUpdate(one)).toEqual({ package_cost: 9000, package_cost_gst: 18 });
    const mixed = computeChallanValue({ items: [speakers, carpet], override: 9000, orgGstin: ORG, clientGstin: SAME_STATE });
    expect(packageCostUpdate(mixed)).toEqual({ package_cost: 9000 });
  });

  it('does not touch the package cost when no total was entered', () => {
    expect(packageCostUpdate(computeChallanValue({ items: [speakers], orgGstin: ORG }))).toEqual({});
  });
});

describe('getConsignee — who the challan is made out to', () => {
  const client = { name: 'Acme', address: 'Delhi', gstin: SAME_STATE };

  it('is the client', () => {
    expect(getConsignee({ party_company_gstin: SAME_STATE }, client)).toEqual({ name: 'Acme', address: 'Delhi', gstin: SAME_STATE });
    expect(getConsignee({}, undefined)).toEqual({ name: '', address: '', gstin: '' });
  });

  it('is the client company chosen on the project when that is a different GSTIN', () => {
    const project = { party_company_name: 'Acme South', party_company_address: 'Bengaluru', party_company_gstin: OTHER_STATE };
    expect(getConsignee(project, client)).toEqual({ name: 'Acme South', address: 'Bengaluru', gstin: OTHER_STATE });
  });
});

describe('saving an entered total', () => {
  const at = (rate, override) => computeChallanValue({
    items: [{ ...speakers, qty: 1, days: 1, gst_rate: 0, rate }], override, orgGstin: ORG, clientGstin: SAME_STATE,
  });

  it('needs a reason when it takes the value below the e-way limit', () => {
    expect(challanValueError(at(80000, 40000), '  ')).toMatch(/reason/i);
    expect(challanValueError(at(80000, 40000), 'Package price agreed')).toBe('');
    expect(challanValueError(at(30000, 20000), '')).toBe('');
    expect(challanValueError(at(80000), '')).toBe('');
  });

  it('records the total, the reason, the item value and who entered it', () => {
    const u = challanValueUpdate('c9', at(80000, 40000), ' Agreed ', { uid: 'u1', now: '2026-12-16T00:00:00.000Z' });
    expect(u).toEqual({ 'challan_values.c9': { override: 40000, reason: 'Agreed', items_value: 80000, set_by: 'u1', set_at: '2026-12-16T00:00:00.000Z' } });
  });

  it('clears a saved total when it is removed, and writes nothing when there was none', () => {
    const none = at(80000);
    expect(challanValueUpdate('c9', none, '', { uid: 'u1', now: 'n', hadOverride: true })['challan_values.c9'].override).toBe(null);
    expect(challanValueUpdate('c9', none, '', { uid: 'u1', now: 'n' })).toEqual({});
  });
});
