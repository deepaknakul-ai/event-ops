/**
 * What an edit of a project, or of one of its items, may write. Pure and testable.
 *
 * Project prices are hidden from people who do not own the project (they load it
 * without prices, and often without the client record). Saving "the whole form"
 * from such a view wrote blanks over the real values. So an edit writes only the
 * fields its form changes, and prices only from someone who can see them.
 */
import { getProjectGSTBreakdown, round2 } from './helpers';

// The fields the Edit Project form has inputs for.
const FORM_FIELDS = ['project_name', 'client_id', 'start_date', 'end_date', 'setup_date', 'venue', 'site_lat', 'site_lng'];
const ITEM_MONEY_FIELDS = ['rate', 'gst_rate', 'amount', 'gst_amount', 'total'];

/**
 * @param {object} input
 * @param {object} input.form        the form as it is now
 * @param {object} input.baseline    the form as it was opened
 * @param {object} [input.client]    the client record, when the editor can see it
 * @param {object|null} input.company  the client company picked on the form
 * @param {boolean} input.canSeeMoney  the editor can see this project's prices
 * @param {string} input.orgGstin
 */
export const buildProjectEditPayload = ({ form, baseline, client, company, canSeeMoney, orgGstin }) => {
  const data = {};
  FORM_FIELDS.forEach((k) => { if (form[k] !== undefined) data[k] = form[k]; });
  if (client) {
    data.party_company_id = company?.id || '';
    data.party_company_name = company?.name || '';
    data.party_company_gstin = company?.gstin || '';
    data.party_company_address = company?.address || '';
    // Denormalised owner of the project's client — drives owner-scoped reads.
    data.client_owner_id = client.owner_id || '';
    // GST type, decided from the client GSTIN and our own state.
    const bd = getProjectGSTBreakdown({}, orgGstin, company?.gstin || '');
    data.supply_type = bd.supplyType;
    data.place_of_supply = bd.placeOfSupply;
  }
  // Only a changed package cost is written: an unchanged form must never write a
  // price, because the form may have been opened before the prices had loaded.
  if (canSeeMoney && (form.package_cost !== baseline?.package_cost || form.package_cost_gst !== baseline?.package_cost_gst)) {
    data.package_cost = form.package_cost;
    data.package_cost_gst = form.package_cost_gst;
  }
  return data;
};

/**
 * The item to save after editing its quantity, days, rate or description.
 * Without price access the item is saved with NO price fields, and the server
 * re-prices it at the stored rate.
 * @returns {{item?: object, error?: string}}
 */
export const buildItemEdit = (edited, canSeeMoney) => {
  const qty = parseInt(edited.qty) || 0;
  const days = parseInt(edited.days) || 0;
  if (qty <= 0) return { error: 'Quantity must be greater than zero.' };
  if (days <= 0) return { error: 'Invalid days.' };
  if (!canSeeMoney) {
    const item = {};
    Object.keys(edited).forEach((k) => { if (!ITEM_MONEY_FIELDS.includes(k) && edited[k] !== undefined) item[k] = edited[k]; });
    return { item: { ...item, qty, days } };
  }
  const rate = parseFloat(edited.rate) || 0;
  const gst_rate = parseFloat(edited.gst_rate) || 0;
  if (rate < 0 || gst_rate < 0) return { error: 'Invalid rate or GST rate.' };
  const amount = round2(qty * rate * days);
  const gst_amount = round2(amount * (gst_rate / 100));
  return { item: { ...edited, qty, rate, days, gst_rate, amount, gst_amount, total: round2(amount + gst_amount) } };
};
