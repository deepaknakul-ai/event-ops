import { describe, it, expect } from 'vitest';
import { reconcileItems, itemsChanged, planProjectMirror, projectHasEmbeddedMoney } from '../functions/project-financials.cjs';

// The base project doc is readable by everyone and carries NO prices; the prices
// live in the project_financials sibling ("fin"). These rules keep the two in step.
const speaker = { id: 'a1', item_name: 'Speaker', qty: 10, days: 2 };
const led = { id: 'a2', item_name: 'LED', qty: 20, days: 2 };
const priced = (item, rate, gst_rate = 18) => {
  const amount = item.qty * rate * item.days; const gst_amount = amount * gst_rate / 100;
  return { ...item, rate, gst_rate, amount, gst_amount, total: amount + gst_amount };
};
const fin = { client_owner_id: 'mgrA', created_by: 'mgrA', package_cost: 250000, package_cost_gst: 18, logistics_costs: { transport: { amount: 8000, gst: 0 } }, items: [priced(speaker, 500), priced(led, 1000)] };

describe('reconcileItems', () => {
  it('gives an unpriced item its stored price back', () => {
    expect(reconcileItems([speaker, led], fin.items)).toEqual(fin.items);
  });

  it('re-prices at the stored rate when someone who cannot see prices changes the quantity', () => {
    const out = reconcileItems([speaker, { ...led, qty: 22 }], fin.items);
    expect(out[1]).toMatchObject({ qty: 22, rate: 1000, gst_rate: 18, amount: 44000, gst_amount: 7920, total: 51920 });
    expect(out[0]).toEqual(fin.items[0]);
  });

  it('re-prices when the days change', () => {
    expect(reconcileItems([{ ...speaker, days: 3 }], fin.items)[0]).toMatchObject({ days: 3, amount: 15000, total: 17700 });
  });

  it('drops an item that was removed from the project', () => {
    expect(reconcileItems([speaker], fin.items)).toEqual([fin.items[0]]);
    expect(reconcileItems([], fin.items)).toEqual([]);
  });

  it('takes new prices when the item arrives with prices', () => {
    const repriced = priced({ ...led, qty: 5 }, 900);
    expect(reconcileItems([speaker, repriced], fin.items)[1]).toEqual(repriced);
  });

  it('keeps a new item that has no stored price as it is', () => {
    const extra = { id: 'a3', item_name: 'Cable', qty: 1, days: 1 };
    expect(reconcileItems([extra], fin.items)).toEqual([extra]);
  });

  it('keeps a 0% GST rate at 0%', () => {
    const zero = priced(speaker, 500, 0);
    expect(reconcileItems([{ ...speaker, qty: 4 }], [zero])[0]).toMatchObject({ gst_rate: 0, amount: 4000, gst_amount: 0, total: 4000 });
  });
});

describe('itemsChanged', () => {
  it('sees an added, removed, re-ordered or re-sized item', () => {
    expect(itemsChanged({ items: [speaker, led] }, { items: [speaker, led] })).toBe(false);
    expect(itemsChanged({ items: [speaker, led] }, { items: [speaker] })).toBe(true);
    expect(itemsChanged({ items: [speaker] }, { items: [{ ...speaker, qty: 11 }] })).toBe(true);
    expect(itemsChanged({ items: [speaker] }, { items: [{ ...speaker, days: 5 }] })).toBe(true);
    expect(itemsChanged({ items: [speaker] }, { items: [] })).toBe(true);
    expect(itemsChanged(null, { items: [speaker] })).toBe(true);
  });

  it('ignores a change of other fields, and prices being stripped', () => {
    expect(itemsChanged({ items: [priced(speaker, 500)] }, { items: [speaker] })).toBe(false);
    expect(itemsChanged({ items: [speaker], venue: 'A' }, { items: [speaker], venue: 'B' })).toBe(false);
    expect(itemsChanged({}, { venue: 'B' })).toBe(false);
  });
});

describe('planProjectMirror', () => {
  it('does nothing for a write that carries no prices and changes no items', () => {
    expect(planProjectMirror({ venue: 'B', items: [speaker, led] }, fin, { itemsChanged: false })).toEqual({ fin: null, strip: null });
  });

  it('mirrors prices written on the base doc and strips them from it', () => {
    const plan = planProjectMirror({ created_by: 'mgrA', client_owner_id: 'mgrA', package_cost: 300000, items: [speaker, led] }, fin, { itemsChanged: false });
    expect(plan.fin.package_cost).toBe(300000);
    expect(plan.fin.items).toBeUndefined(); // items untouched, so the stored ones stay
    expect(Object.keys(plan.strip)).toEqual(['package_cost']);
  });

  it('removes an item from the stored prices when it is removed without prices', () => {
    const plan = planProjectMirror({ created_by: 'mgrA', client_owner_id: 'mgrA', items: [speaker] }, fin, { itemsChanged: true });
    expect(plan.fin.items).toEqual([fin.items[0]]);
    expect(plan.fin.package_cost).toBeUndefined(); // other prices are not touched
    expect(plan.strip).toBe(null);
  });

  it('empties the stored items when the last one is removed', () => {
    expect(planProjectMirror({ items: [] }, fin, { itemsChanged: true }).fin.items).toEqual([]);
  });

  it('writes nothing when the stored items already match', () => {
    expect(planProjectMirror({ items: [speaker, led] }, fin, { itemsChanged: true })).toEqual({ fin: null, strip: null });
  });

  it('does not blank the owner on an items-only change', () => {
    const plan = planProjectMirror({ items: [speaker] }, fin, { itemsChanged: true });
    expect(plan.fin.client_owner_id).toBeUndefined();
    expect(plan.fin.created_by).toBeUndefined();
  });

  it('still treats a zero package cost as a price to mirror', () => {
    expect(projectHasEmbeddedMoney({ package_cost: 0 })).toBe(true);
    expect(projectHasEmbeddedMoney({ items: [speaker] })).toBe(false);
  });
});
