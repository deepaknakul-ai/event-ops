import { describe, it, expect } from 'vitest';
import { activeInvoicesForProject, statusChangeBlocker } from '../src/utils/projectInvoiceLink.js';

// Moving an invoiced project back to Ongoing (or cancelling it) used to wipe
// the invoice number off the project while its tax invoice stayed active. The
// project then showed under "pending invoices" and was invoiced a second time.
const inv = (id, extra = {}) => ({ id, invoice_no: `INV-${id}`, status: 'Active', project_ids: ['p1'], ...extra });
const project = { id: 'p1', project_name: 'Show A', status: 'Completed', invoice_status: 'Invoiced', invoice_no: 'INV-20', tax_invoice_id: '20' };

describe('activeInvoicesForProject', () => {
  it('finds the active invoices that list the project', () => {
    const list = [inv('20'), inv('21', { project_ids: ['p2'] }), inv('22', { status: 'Cancelled' }), inv('23', { project_ids: undefined, project_id: 'p1' })];
    expect(activeInvoicesForProject('p1', list).map((i) => i.id)).toEqual(['20', '23']);
  });

  it('copes with no invoices', () => {
    expect(activeInvoicesForProject('p1', undefined)).toEqual([]);
  });
});

describe('statusChangeBlocker', () => {
  it('stops an invoiced project going back to Ongoing, naming the invoice', () => {
    const msg = statusChangeBlocker(project, 'Ongoing', [inv('20', { invoice_no: 'INV-20' })]);
    expect(msg).toContain('INV-20');
    expect(msg).toMatch(/cancel that invoice/i);
  });

  it('stops an invoiced project being cancelled', () => {
    expect(statusChangeBlocker({ ...project, status: 'Ongoing' }, 'Cancelled', [inv('20')])).not.toBe('');
  });

  it('allows moves that keep the project delivered', () => {
    expect(statusChangeBlocker(project, 'Closed', [inv('20')])).toBe('');
    expect(statusChangeBlocker({ ...project, status: 'Closed' }, 'Completed', [inv('20')])).toBe('');
  });

  it('allows the move once the invoice is cancelled', () => {
    expect(statusChangeBlocker(project, 'Ongoing', [inv('20', { status: 'Cancelled' })])).toBe('');
  });

  it('allows a project that was only marked invoiced by hand (no tax invoice behind it)', () => {
    expect(statusChangeBlocker({ ...project, tax_invoice_id: '' }, 'Ongoing', [])).toBe('');
  });

  it('still stops the move when the invoice is linked but not visible to this user', () => {
    expect(statusChangeBlocker(project, 'Ongoing', [])).toMatch(/INV-20/);
  });

  it('allows a project with no invoice at all', () => {
    expect(statusChangeBlocker({ id: 'p9', status: 'Completed', invoice_status: 'Not Invoiced' }, 'Ongoing', [inv('20')])).toBe('');
    expect(statusChangeBlocker(null, 'Ongoing', [])).toBe('');
  });
});
