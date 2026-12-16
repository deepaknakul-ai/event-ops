/**
 * Challan rules — quantities, value, GST and e-way bill check. Pure and testable.
 *
 * Shared by the challan form on a project, the Challan Manager, the challan PDF
 * and the e-way bill export, so all four always show the same figures.
 */
import { round2, toNum, getProjectGSTBreakdown } from './helpers';

/** An e-way bill is needed when the consignment value, INCLUDING GST, is above this. */
export const EWAY_LIMIT = 50000;

const MONEY_FIELDS = ['rate', 'gst_rate', 'amount', 'gst_amount', 'total'];

/** Fill in prices the item lacks. Field staff load projects without prices. */
const withPrices = (item, source) => {
  if (!source) return item;
  const out = { ...item };
  MONEY_FIELDS.forEach((f) => { if (out[f] === undefined && source[f] !== undefined) out[f] = source[f]; });
  return out;
};

const gstRateOf = (item) => (item.gst_rate != null ? toNum(item.gst_rate) : 18);

// A challan line copies the project allocation, whose `amount` is for the WHOLE
// allocated quantity. Always price the challan's own quantity instead.
const itemTaxable = (item) => (item.rate != null
  ? round2(toNum(item.rate) * toNum(item.qty) * (toNum(item.days) || 1))
  : round2(toNum(item.amount)));

/** The entered challan total (before GST), or null when none was entered. */
export const parseOverride = (value) => {
  const n = round2(toNum(value));
  return n > 0 ? n : null;
};

// Share `total` across `weights`. The last weighted line takes the rounding
// difference so the lines always add up to the total exactly.
const shareOut = (total, weights) => {
  const sum = weights.reduce((a, b) => a + b, 0);
  const last = weights.reduce((at, w, i) => (w > 0 ? i : at), -1);
  let used = 0;
  return weights.map((w, i) => {
    if (w <= 0) return 0;
    const part = i === last ? round2(total - used) : round2(total * (w / sum));
    used = round2(used + part);
    return part;
  });
};

/**
 * Value of a challan: per item, per GST rate, and in total.
 * `override` is the entered total before GST; it replaces the item prices and is
 * shared across the items so each one still shows its own GST.
 */
export const computeChallanValue = ({ items = [], projectItems = [], override = null, orgGstin = '', clientGstin = '' }) => {
  const isIntra = getProjectGSTBreakdown({}, orgGstin, clientGstin).supplyType === 'CGST_SGST';
  const priced = items.map((it) => withPrices(it, projectItems.find((p) => p.id === it.id)));
  const own = priced.map(itemTaxable);
  const ownGst = priced.map((it, i) => round2(own[i] * (gstRateOf(it) / 100)));
  const entered = parseOverride(override);

  let taxables = own;
  if (entered !== null) {
    const weights = own.some((a) => a > 0) ? own : priced.map((it) => toNum(it.qty));
    taxables = shareOut(entered, weights);
  }

  const lines = priced.map((it, i) => {
    const gstRate = gstRateOf(it);
    const gstAmt = round2(taxables[i] * (gstRate / 100));
    return { ...it, taxable: taxables[i], gstRate, gstAmt, total: round2(taxables[i] + gstAmt) };
  });

  const rates = [...new Set(lines.map((l) => l.gstRate))].sort((a, b) => b - a);
  const byRate = rates.map((rate) => {
    const group = lines.filter((l) => l.gstRate === rate);
    const taxable = round2(group.reduce((s, l) => s + l.taxable, 0));
    const gst = round2(group.reduce((s, l) => s + l.gstAmt, 0));
    const cgst = isIntra ? round2(gst / 2) : 0;
    return { rate, taxable, cgst, sgst: isIntra ? round2(gst - cgst) : 0, igst: isIntra ? 0 : gst, gst, total: round2(taxable + gst) };
  });

  const sum = (key) => round2(byRate.reduce((s, r) => s + r[key], 0));
  const itemsTaxable = round2(own.reduce((a, b) => a + b, 0));
  return {
    isIntra,
    lines,
    byRate,
    totals: { taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), gst: sum('gst'), total: sum('total') },
    overridden: entered !== null,
    itemsTaxable,
    itemsTotal: round2(itemsTaxable + ownGst.reduce((a, b) => a + b, 0)),
    hasUnpriced: own.some((a) => a <= 0),
  };
};

/**
 * Does this challan's value call for an e-way bill?
 *   'required'     — above the limit
 *   'check'        — only below the limit because a lower total was entered
 *   'unknown'      — some items have no price
 *   'not_required' — at or below the limit
 */
export const getEwayStatus = (value) => {
  if (value.totals.total > EWAY_LIMIT) return 'required';
  if (value.overridden && value.itemsTotal > EWAY_LIMIT) return 'check';
  if (!value.overridden && value.hasUnpriced) return 'unknown';
  return 'not_required';
};

/** Older challans have no mark; they were all issued as returnable. */
export const isReturnable = (item, inventoryItem = null) =>
  (typeof item?.returnable === 'boolean' ? item.returnable : inventoryItem?.item_type !== 'Service');

/** Quantity already on challans of this type, and the most that can still be added. */
export const getChallanLimits = (project, item, type, excludeChallanId = null) => {
  const qtyOn = (challanType, excludeId, counts = () => true) => (project?.challans || [])
    .filter((c) => c.type === challanType && c.id !== excludeId)
    .reduce((sum, c) => {
      const line = (c.items || []).find((i) => i.id === item.id);
      return sum + (line && counts(line) ? (parseInt(line.qty) || 0) : 0);
    }, 0);

  const done = qtyOn(type, excludeChallanId);
  const allowed = type === 'delivery' ? (parseInt(item.qty) || 0) : qtyOn('delivery', null, (line) => isReturnable(line));
  return { done, maxQty: Math.max(0, allowed - done) };
};

/** The item lines to save on a challan, priced for the quantity on the challan. */
export const buildChallanItems = ({ projectItems = [], selection = {}, serials = {}, returnable = {}, existingItems = [] }) =>
  projectItems
    .filter((item) => (parseInt(selection[item.id]) || 0) > 0)
    .map((item) => {
      const saved = existingItems.find((i) => i.id === item.id);
      const line = { ...withPrices(item, saved), qty: parseInt(selection[item.id]), serial_numbers: serials[item.id] || [] };
      if (typeof returnable[item.id] === 'boolean') line.returnable = returnable[item.id];
      if (line.rate !== undefined) {
        line.amount = itemTaxable(line);
        line.gst_amount = round2(line.amount * (gstRateOf(line) / 100));
        line.total = round2(line.amount + line.gst_amount);
      }
      return line;
    });

/**
 * Entered totals live on the project as `challan_values[challanId]`, not on the
 * challan: challans are readable by field staff, and this can be the whole
 * project's price. onProjectWritten moves it to project_financials.
 */
export const getChallanOverride = (project, challan) => {
  const saved = project?.challan_values?.[challan?.id];
  return { override: parseOverride(saved?.override), reason: saved?.reason || '' };
};

/** Project fields to write when the entered total should also be the Package Cost. */
export const packageCostUpdate = (value) => {
  if (!value.overridden) return {};
  const update = { package_cost: value.totals.taxable };
  if (value.byRate.length === 1) update.package_cost_gst = value.byRate[0].rate;
  return update;
};

/** Who the challan is made out to: the client, or its company picked on the project. */
export const getConsignee = (project, client) => {
  const picked = project?.party_company_gstin;
  if (picked && picked !== client?.gstin) {
    return { name: project.party_company_name || client?.name || '', address: project.party_company_address || client?.address || '', gstin: picked };
  }
  return { name: client?.name || '', address: client?.address || '', gstin: client?.gstin || '' };
};

/** Why this value cannot be saved yet, or '' when it can. */
export const challanValueError = (value, reason) =>
  (getEwayStatus(value) === 'check' && !String(reason || '').trim()
    ? 'Enter a reason for the lower total. The item prices are above the e-way bill limit.'
    : '');

/** Project fields that store (or clear) the entered total of one challan. */
export const challanValueUpdate = (challanId, value, reason, { uid = '', now, hadOverride = false }) => {
  if (!value.overridden && !hadOverride) return {};
  return {
    [`challan_values.${challanId}`]: {
      override: value.overridden ? value.totals.taxable : null,
      reason: value.overridden ? String(reason || '').trim() : '',
      items_value: value.itemsTaxable,
      set_by: uid,
      set_at: now,
    },
  };
};
