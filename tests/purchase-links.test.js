import { describe, it, expect } from 'vitest';
import { linkedInvoicesForPO, poCancelBlocker } from '../src/utils/purchaseLinks.js';

const po = { id: 'po1', po_no: 'PO-001' };
const pi = (id, extra = {}) => ({ id, pi_no: `PI-${id}`, status: 'Verified', linked_po_id: 'po1', ...extra });

describe('linkedInvoicesForPO', () => {
  it('finds invoices linked by the order id', () => {
    expect(linkedInvoicesForPO(po, 'p1', [pi('a'), pi('b', { linked_po_id: 'other' })]).map((x) => x.id)).toEqual(['a']);
  });

  it('finds invoices linked the old way, by project id and PO number', () => {
    expect(linkedInvoicesForPO(po, 'p1', [pi('a', { linked_po_id: 'p1::PO-001' }), pi('b', { linked_po_id: 'p2::PO-001' })]).map((x) => x.id)).toEqual(['a']);
  });

  it.each(['Rejected', 'Cancelled', 'Voided', 'Void', 'Draft'])('leaves out a %s invoice', (status) => {
    expect(linkedInvoicesForPO(po, 'p1', [pi('a', { status })])).toEqual([]);
  });

  it('copes with nothing to look through', () => {
    expect(linkedInvoicesForPO(po, 'p1', undefined)).toEqual([]);
    expect(linkedInvoicesForPO(null, 'p1', [pi('a')])).toEqual([]);
  });
});

describe('poCancelBlocker', () => {
  it('lets a purchase order with no vendor invoice be cancelled', () => {
    expect(poCancelBlocker(po, 'p1', [])).toBe('');
    expect(poCancelBlocker(po, 'p1', [pi('a', { status: 'Rejected' })])).toBe('');
  });

  it('stops the cancel and names the invoice when one is linked', () => {
    const msg = poCancelBlocker(po, 'p1', [pi('a')]);
    expect(msg).toContain('PO-001');
    expect(msg).toContain('PI-a');
  });

  it('names every linked invoice', () => {
    const msg = poCancelBlocker(po, 'p1', [pi('a'), pi('b')]);
    expect(msg).toContain('PI-a');
    expect(msg).toContain('PI-b');
  });
});
