import { describe, it, expect } from 'vitest';
import { canEditStaffRecord } from '../src/utils/permissions.js';

// Security review 2026-12-24, finding 1. The database rules now decide whose
// staff record a person may change. The Employees page asks the same question
// first, so a manager gets a clear message instead of a silent failure.
describe('whose staff record a role may change', () => {
  it('an admin may change anyone\'s', () => {
    for (const target of ['admin', 'accountant', 'manager', 'partner', 'tech', 'user', undefined]) expect(canEditStaffRecord('admin', target)).toBe(true);
  });

  it('a manager may change a Field Tech\'s or a Coordinator\'s, and nobody else\'s', () => {
    expect(canEditStaffRecord('manager', 'tech')).toBe(true);
    expect(canEditStaffRecord('manager', 'user')).toBe(true);
    for (const target of ['admin', 'accountant', 'manager', 'partner', '', undefined]) expect(canEditStaffRecord('manager', target)).toBe(false);
  });

  it('no other role may change a staff record', () => {
    for (const role of ['accountant', 'partner', 'tech', 'user', '', undefined]) {
      for (const target of ['tech', 'user', 'admin']) expect(canEditStaffRecord(role, target)).toBe(false);
    }
  });
});
