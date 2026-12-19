// Rules for the Finance payment form (receipts, vendor payments, payouts).
// Pure, so they can be tested; the page only wires them up.

const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/**
 * Projects a payment for this party may be recorded against.
 *  - client: the party's own projects.
 *  - vendor: projects where the vendor has a live purchase order or an
 *    allocation. (A vendor's jobs sit on OTHER clients' projects; listing only
 *    projects where the vendor was the client offered them none.)
 */
export const projectsForParty = (projects, partyId, kind) => {
  if (!partyId) return [];
  return (projects || []).filter((p) => {
    if (!p) return false;
    if (kind === 'vendor') {
      return (p.purchase_orders || []).some((po) => po && po.vendor_id === partyId && po.status !== 'Cancelled')
        || (p.vendor_allocations || []).some((a) => a && a.vendor_id === partyId);
    }
    return p.client_id === partyId;
  });
};

/**
 * The form after a party is picked. Picking a DIFFERENT party drops the chosen
 * project: it belonged to the party before. The form keeps its party between
 * saves, so without this the next receipt, for another client, was saved
 * against the first client's project while the box showed "General".
 */
export const withParty = (form, { entity_id, party_company_id }) => ({
  ...form,
  entity_id: entity_id || '',
  party_company_id: party_company_id || 'primary',
  project_id: (entity_id || '') === (form.entity_id || '') ? form.project_id : '',
});

/**
 * The project id to save: the chosen project if it belongs to the party,
 * otherwise 'general'. When an existing record is edited and neither its
 * project nor its party's link to it is in doubt, the stored project is kept.
 */
export const projectIdForSave = ({ projectId, partyId, kind, projects, original = null }) => {
  if (!projectId || projectId === 'general') return 'general';
  if (projectsForParty(projects, partyId, kind).some((p) => p.id === projectId)) return projectId;
  if (original && original.project_id === projectId && original.entity_id === partyId) return projectId;
  return 'general';
};

/**
 * An entry already saved for the same party, date and amount, or null. Used to
 * ask "save another?" before a likely second copy of the same payment.
 */
export const findSameEntry = (records, { partyField, partyId, amount, date, excludeId = null }) => {
  if (!partyId || !date || !(Number(amount) > 0)) return null;
  return (records || []).find((r) => r
    && r.id !== excludeId
    && r[partyField] === partyId
    && r.date === date
    && sameAmount(r.amount, amount)) || null;
};
