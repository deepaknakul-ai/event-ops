/**
 * Online payment links: which client, invoice and project a received payment
 * belongs to. Pure and testable; the database lookups are passed in.
 *
 * A link carries a reference: 'inv:<invoiceId>:<suffix>' (the suffix only keeps it
 * unique, because the payment provider refuses a repeated reference),
 * 'proj:<projectId>' or 'client:<clientId>'.
 */
const KINDS = { inv: 'invoice', proj: 'project', client: 'client' };

function parsePaymentReference(reference) {
  const [prefix, id] = String(reference || '').split(':');
  const kind = KINDS[prefix];
  if (!kind || !id || id === 'undefined' || id === 'null') return { kind: 'unknown', id: '' };
  return { kind, id };
}

const NONE = { client_id: null, project_id: null, invoice_id: null, invoice_no: '' };
const fromInvoice = (id, inv) => {
  const projects = Array.isArray(inv.project_ids) ? inv.project_ids : [];
  return { client_id: inv.client_id || null, project_id: projects.length === 1 ? projects[0] : null, invoice_id: id, invoice_no: inv.invoice_no || '' };
};

/**
 * @param {object} input
 * @param {string} input.reference    the link's reference
 * @param {string} [input.description] the link's description ('Invoice <number>')
 * @param {(id:string)=>Promise<object|null>} input.loadInvoice
 * @param {(id:string)=>Promise<object|null>} input.loadProject
 * @param {(invoiceNo:string)=>Promise<Array<object>>} input.findInvoicesByNo  each with its id
 */
async function resolvePaymentTarget({ reference, description = '', loadInvoice, loadProject, findInvoicesByNo }) {
  const ref = parsePaymentReference(reference);
  if (ref.kind === 'invoice') {
    const inv = await loadInvoice(ref.id);
    if (inv) return fromInvoice(ref.id, inv);
  } else if (ref.kind === 'project') {
    const project = await loadProject(ref.id);
    return { ...NONE, client_id: project ? project.client_id || null : null, project_id: ref.id };
  } else if (ref.kind === 'client') {
    return { ...NONE, client_id: ref.id };
  }
  // Links sent before invoices carried their own reference: the description names
  // the invoice. Use it only when exactly one invoice has that number.
  const named = /^Invoice\s+(.+)$/.exec(String(description || '').trim());
  if (named) {
    const matches = await findInvoicesByNo(named[1].trim());
    if (matches.length === 1) return fromInvoice(matches[0].id, matches[0]);
  }
  return { ...NONE };
}

module.exports = { parsePaymentReference, resolvePaymentTarget };
