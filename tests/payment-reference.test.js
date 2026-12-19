import { describe, it, expect } from 'vitest';
import { parsePaymentReference, resolvePaymentTarget } from '../functions/payment-reference.cjs';

describe('parsePaymentReference', () => {
  it('reads invoice, project and client references', () => {
    expect(parsePaymentReference('inv:abc123:m4x9k2')).toEqual({ kind: 'invoice', id: 'abc123' });
    expect(parsePaymentReference('inv:abc123')).toEqual({ kind: 'invoice', id: 'abc123' });
    expect(parsePaymentReference('proj:p1')).toEqual({ kind: 'project', id: 'p1' });
    expect(parsePaymentReference('client:c1')).toEqual({ kind: 'client', id: 'c1' });
  });

  it('treats the old broken reference and anything else as unknown', () => {
    for (const bad of ['proj:undefined', 'proj:null', 'proj:', 'inv:', '', null, undefined, 'xyz']) {
      expect(parsePaymentReference(bad)).toEqual({ kind: 'unknown', id: '' });
    }
  });
});

describe('resolvePaymentTarget', () => {
  const invoices = { i1: { client_id: 'c1', invoice_no: 'GST/001', project_ids: ['p1'] }, i2: { client_id: 'c2', invoice_no: 'GST/002', project_ids: ['p2', 'p3'] } };
  const projects = { p9: { client_id: 'c9' } };
  const load = {
    loadInvoice: async (id) => invoices[id] || null,
    loadProject: async (id) => projects[id] || null,
    findInvoicesByNo: async (no) => Object.entries(invoices).filter(([, v]) => v.invoice_no === no).map(([id, v]) => ({ id, ...v })),
  };
  const resolve = (reference, description = '') => resolvePaymentTarget({ reference, description, ...load });

  it('posts a payment from an invoice link to that invoice and its client', async () => {
    expect(await resolve('inv:i1:m4x9k2')).toEqual({ client_id: 'c1', project_id: 'p1', invoice_id: 'i1', invoice_no: 'GST/001' });
  });

  it('leaves the project empty when the invoice covers several', async () => {
    expect(await resolve('inv:i2:zz')).toEqual({ client_id: 'c2', project_id: null, invoice_id: 'i2', invoice_no: 'GST/002' });
  });

  it('still handles project and client links', async () => {
    expect(await resolve('proj:p9')).toEqual({ client_id: 'c9', project_id: 'p9', invoice_id: null, invoice_no: '' });
    expect(await resolve('client:c5')).toEqual({ client_id: 'c5', project_id: null, invoice_id: null, invoice_no: '' });
  });

  it('finds the invoice from the link description for links sent before the fix', async () => {
    expect(await resolve('proj:undefined', 'Invoice GST/001')).toEqual({ client_id: 'c1', project_id: 'p1', invoice_id: 'i1', invoice_no: 'GST/001' });
  });

  it('gives no client when nothing matches, and never a project called "undefined"', async () => {
    expect(await resolve('proj:undefined', 'Payment')).toEqual({ client_id: null, project_id: null, invoice_id: null, invoice_no: '' });
    expect(await resolve('inv:missing:zz')).toEqual({ client_id: null, project_id: null, invoice_id: null, invoice_no: '' });
  });

  it('does not guess when two invoices share a number', async () => {
    invoices.i3 = { client_id: 'c3', invoice_no: 'GST/001', project_ids: [] };
    expect((await resolve('proj:undefined', 'Invoice GST/001')).client_id).toBe(null);
    delete invoices.i3;
  });
});
