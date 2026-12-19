import { describe, it, expect } from 'vitest';
import { projectsForParty, withParty, projectIdForSave, findSameEntry } from '../src/utils/financeForm.js';

const projects = [
  { id: 'a1', client_id: 'A', project_name: 'A one' },
  { id: 'a2', client_id: 'A', project_name: 'A two', purchase_orders: [{ id: 'po1', vendor_id: 'V', status: 'Approved' }] },
  { id: 'b1', client_id: 'B', project_name: 'B one', purchase_orders: [{ id: 'po2', vendor_id: 'V', status: 'Cancelled' }], vendor_allocations: [{ vendor_id: 'W' }] },
];

describe('projectsForParty', () => {
  it('lists a client\'s own projects', () => {
    expect(projectsForParty(projects, 'A', 'client').map((p) => p.id)).toEqual(['a1', 'a2']);
    expect(projectsForParty(projects, 'B', 'client').map((p) => p.id)).toEqual(['b1']);
  });

  it('lists the projects a vendor has a live order or allocation on', () => {
    expect(projectsForParty(projects, 'V', 'vendor').map((p) => p.id)).toEqual(['a2']);
    expect(projectsForParty(projects, 'W', 'vendor').map((p) => p.id)).toEqual(['b1']);
  });

  it('lists nothing when no party is picked', () => {
    expect(projectsForParty(projects, '', 'client')).toEqual([]);
    expect(projectsForParty(undefined, 'A', 'client')).toEqual([]);
  });
});

describe('withParty', () => {
  const form = { entity_id: 'A', party_company_id: 'primary', project_id: 'a1', amount: '', date: '2026-12-19' };

  it('drops the project when a different party is picked', () => {
    expect(withParty(form, { entity_id: 'B', party_company_id: 'primary' })).toEqual({ ...form, entity_id: 'B', party_company_id: 'primary', project_id: '' });
  });

  it('keeps the project when only the branch of the same party changes', () => {
    expect(withParty(form, { entity_id: 'A', party_company_id: 'branch2' }).project_id).toBe('a1');
  });

  it('drops the project when the party is cleared', () => {
    expect(withParty(form, { entity_id: '', party_company_id: 'primary' }).project_id).toBe('');
  });
});

describe('projectIdForSave', () => {
  it('saves the project when it belongs to the party', () => {
    expect(projectIdForSave({ projectId: 'a1', partyId: 'A', kind: 'client', projects })).toBe('a1');
    expect(projectIdForSave({ projectId: 'a2', partyId: 'V', kind: 'vendor', projects })).toBe('a2');
  });

  it('saves "general" for a project that belongs to someone else', () => {
    expect(projectIdForSave({ projectId: 'a1', partyId: 'B', kind: 'client', projects })).toBe('general');
    expect(projectIdForSave({ projectId: 'b1', partyId: 'V', kind: 'vendor', projects })).toBe('general');
  });

  it('saves "general" when no project is picked', () => {
    expect(projectIdForSave({ projectId: '', partyId: 'A', kind: 'client', projects })).toBe('general');
    expect(projectIdForSave({ projectId: 'general', partyId: 'A', kind: 'client', projects })).toBe('general');
  });

  it('leaves an old record\'s project alone when it is edited without changing party or project', () => {
    const original = { entity_id: 'V', project_id: 'b1' };
    expect(projectIdForSave({ projectId: 'b1', partyId: 'V', kind: 'vendor', projects, original })).toBe('b1');
    expect(projectIdForSave({ projectId: 'b1', partyId: 'W', kind: 'vendor', projects, original })).toBe('b1'); // W has an allocation on b1
    expect(projectIdForSave({ projectId: 'b1', partyId: 'A', kind: 'client', projects, original })).toBe('general');
  });
});

describe('findSameEntry', () => {
  const rows = [
    { id: 'p1', client_id: 'A', amount: 118000, date: '2026-12-19' },
    { id: 'p2', client_id: 'A', amount: '50000', date: '2026-12-18' },
    { id: 'p3', client_id: 'B', amount: 118000, date: '2026-12-19' },
  ];

  it('finds an entry for the same party, date and amount', () => {
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: '118000', date: '2026-12-19' })).toBe(rows[0]);
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: 50000, date: '2026-12-18' })).toBe(rows[1]);
  });

  it('finds nothing when the party, date or amount differs', () => {
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: 118000, date: '2026-12-20' })).toBeNull();
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: 118001, date: '2026-12-19' })).toBeNull();
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'C', amount: 118000, date: '2026-12-19' })).toBeNull();
  });

  it('does not count the record being edited', () => {
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: 118000, date: '2026-12-19', excludeId: 'p1' })).toBeNull();
  });

  it('copes with nothing to check', () => {
    expect(findSameEntry(undefined, { partyField: 'client_id', partyId: 'A', amount: 1, date: '2026-12-19' })).toBeNull();
    expect(findSameEntry(rows, { partyField: 'client_id', partyId: 'A', amount: 0, date: '2026-12-19' })).toBeNull();
  });
});
