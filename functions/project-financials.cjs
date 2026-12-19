/**
 * Project money and its gated copy. Pure and testable.
 *
 * A project doc is read operationally by every role, so it carries NO prices. The
 * prices (item rates and totals, package cost, logistics, POs, ...) live in the
 * project_financials sibling ("fin"), readable only by finance roles and the
 * project's owner. Clients still WRITE prices onto the project doc; the
 * onProjectWritten trigger moves them to the sibling and strips them from the doc.
 *
 * Someone who cannot see prices also edits projects (quantities, removing an item).
 * Their writes carry no prices, so the sibling is brought in step by item id:
 * a removed item is removed, a changed quantity is re-priced at the stored rate.
 */
const PROJECT_FINANCIAL_FIELDS = ['package_cost', 'package_cost_gst', 'logistics_costs',
  'vendor_allocations', 'purchase_orders', 'reimbursable_expenses', 'proforma_invoices', 'challan_values',
  'total_value', 'total', 'grand_total', 'margin', 'advance_committed', 'direct_expense_total'];
// direct_expense_total is intentionally NOT stripped: coordinators (who cannot read
// project_financials) need it on the base doc for their own referral-commission
// calc, and it is a single derived aggregate, not pricing.
const PROJECT_MONEY_SCALARS_STRIP = PROJECT_FINANCIAL_FIELDS.filter((k) => k !== 'direct_expense_total');
const ITEM_MONEY_FIELDS = ['rate', 'amount', 'gst_rate', 'gst_amount', 'total'];
/** Marks a field to delete from the base doc (the caller swaps in the database's own marker). */
const DELETE_FIELD = '__delete__';

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const hasMoney = (it) => !!it && typeof it === 'object' && ITEM_MONEY_FIELDS.some((f) => it[f] !== undefined);
const itemsHaveMoney = (data) => Array.isArray(data && data.items) && data.items.some(hasMoney);

/** True if the base doc still carries prices (excludes direct_expense_total). */
const projectHasEmbeddedMoney = (data) => PROJECT_MONEY_SCALARS_STRIP.some((k) => data[k] !== undefined) || itemsHaveMoney(data);

const stripItemMoney = (it) => {
  if (!it || typeof it !== 'object') return it;
  const clean = {};
  for (const k of Object.keys(it)) { if (!ITEM_MONEY_FIELDS.includes(k)) clean[k] = it[k]; }
  return clean;
};

/**
 * The sibling's items for the base doc's items, matched by id.
 * - an item that arrives with prices: those prices win;
 * - an item without prices: its stored prices, re-priced at the stored rate if
 *   its quantity or days changed;
 * - a stored item that is no longer on the project: dropped.
 */
function reconcileItems(baseItems, prevFinItems) {
  const prevById = new Map((Array.isArray(prevFinItems) ? prevFinItems : []).filter((it) => it && it.id !== undefined).map((it) => [it.id, it]));
  return (Array.isArray(baseItems) ? baseItems : []).map((it) => {
    if (!it || typeof it !== 'object' || hasMoney(it)) return it;
    const prev = prevById.get(it.id);
    if (!prev || !hasMoney(prev)) return it;
    const out = { ...it };
    for (const f of ITEM_MONEY_FIELDS) { if (prev[f] !== undefined) out[f] = prev[f]; }
    const resized = Number(it.qty) !== Number(prev.qty) || Number(it.days) !== Number(prev.days);
    if (resized && prev.rate !== undefined) {
      out.amount = round2(Number(it.qty) * Number(prev.rate) * Number(it.days));
      out.gst_amount = round2(out.amount * ((Number(prev.gst_rate) || 0) / 100));
      out.total = round2(out.amount + out.gst_amount);
    }
    return out;
  });
}

const itemShape = (data) => (Array.isArray(data && data.items) ? JSON.stringify(data.items.map((it) => [it && it.id, Number(it && it.qty), Number(it && it.days)])) : null);
/** Did this write add, remove, re-order or re-size an item? */
const itemsChanged = (before, after) => itemShape(after) !== null && itemShape(before) !== itemShape(after);

const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/**
 * What to write for a project doc as it stands now.
 * @param {object} base      the project doc
 * @param {object|null} prevFin  the sibling as it stands
 * @param {{itemsChanged?:boolean}} opts
 * @returns {{fin: object|null, strip: object|null}}  fin: fields to merge into the
 *   sibling; strip: fields to update on the base doc (DELETE_FIELD = delete it)
 */
function planProjectMirror(base, prevFin, opts = {}) {
  const money = projectHasEmbeddedMoney(base);
  const fin = {};
  if (money) {
    fin.client_owner_id = base.client_owner_id || '';
    fin.created_by = base.created_by || '';
    for (const k of PROJECT_FINANCIAL_FIELDS) { if (base[k] !== undefined) fin[k] = base[k]; }
  }
  if (Array.isArray(base.items) && (itemsHaveMoney(base) || opts.itemsChanged)) {
    const items = reconcileItems(base.items, prevFin && prevFin.items);
    if (stable(items) !== stable((prevFin && prevFin.items) || null)) fin.items = items;
  }
  const strip = {};
  for (const k of PROJECT_MONEY_SCALARS_STRIP) { if (base[k] !== undefined) strip[k] = DELETE_FIELD; }
  if (itemsHaveMoney(base)) strip.items = base.items.map(stripItemMoney);
  return { fin: Object.keys(fin).length ? fin : null, strip: Object.keys(strip).length ? strip : null };
}

/** Full sibling for a base doc that still carries its prices (backfill). */
function buildProjectFin(data, prevFin = null) {
  const fin = { client_owner_id: data.client_owner_id || '', created_by: data.created_by || '' };
  for (const k of PROJECT_FINANCIAL_FIELDS) { if (data[k] !== undefined) fin[k] = data[k]; }
  if (itemsHaveMoney(data)) fin.items = reconcileItems(data.items, prevFin && prevFin.items);
  return fin;
}

module.exports = {
  PROJECT_FINANCIAL_FIELDS, PROJECT_MONEY_SCALARS_STRIP, ITEM_MONEY_FIELDS, DELETE_FIELD,
  itemsHaveMoney, projectHasEmbeddedMoney, stripItemMoney, reconcileItems, itemsChanged, planProjectMirror, buildProjectFin,
};
