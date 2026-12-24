import { describe, it, expect } from 'vitest';
import authz from '../functions/authz.cjs';

const { makeAuthz, employeeSessionPlan, pickOwnerEmployee, makeStaffSweep } = authz;

// Security review of 2026-12-24.
//   Finding 2: the server's admin check accepted a `userRoles/{uid}` record, a
//     collection any staff member could write.
//   Finding 11: it also trusted the role written into the session at sign-in,
//     so a demoted, disabled or deleted admin kept admin powers for as long as
//     the session lived.
// The checks now read the caller's CURRENT record in that company, every time.
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const APP = 'TERMS 1.0.0';
const fakeDb = (docs) => ({
  reads: [],
  doc(path) { const self = this; return { get: async () => { self.reads.push(path); return { exists: path in docs, data: () => docs[path] }; } }; },
});
const base = `artifacts/${APP}/public/data`;
const session = (uid, claims = {}) => ({ uid, token: { appId: APP, firebase: { sign_in_provider: 'custom' }, ...claims } });
const setup = (docs, now) => { const db = fakeDb(docs); return { db, ...makeAuthz({ db, HttpsError, now: now || (() => new Date('2026-12-24T10:00:00Z')) }) }; };
const code = async (p) => { try { await p; return 'ok'; } catch (e) { return e.code; } };

describe('who the server accepts as admin', () => {
  it('an employee whose record says admin', async () => {
    const { assertAdmin } = setup({ [`${base}/employees/a1`]: { role: 'admin', status: 'Active' } });
    expect(await code(assertAdmin(session('a1', { role: 'admin' }), APP))).toBe('ok');
  });

  it('NOT a technician who wrote themselves a userRoles record', async () => {
    const { assertAdmin, db } = setup({ [`${base}/employees/t1`]: { role: 'tech', status: 'Active' }, [`${base}/userRoles/t1`]: { role: 'admin' } });
    expect(await code(assertAdmin(session('t1', { role: 'tech' }), APP))).toBe('permission-denied');
    expect(db.reads.some((p) => p.includes('userRoles'))).toBe(false);
  });

  it('NOT someone whose session still says admin after they were demoted', async () => {
    const { assertAdmin } = setup({ [`${base}/employees/a1`]: { role: 'tech', status: 'Active' }, [`${base}/users/a1`]: { role: 'tech' } });
    expect(await code(assertAdmin(session('a1', { role: 'admin' }), APP))).toBe('permission-denied');
  });

  it('NOT an admin who has been disabled or deactivated', async () => {
    for (const status of ['Disabled', 'Deactivated']) {
      const { assertAdmin } = setup({ [`${base}/employees/a1`]: { role: 'admin', status }, [`${base}/users/a1`]: { role: 'admin' } });
      expect(await code(assertAdmin(session('a1', { role: 'admin' }), APP))).toBe('permission-denied');
    }
  });

  it('NOT an admin whose record was deleted, even if a stale session record remains marked disabled', async () => {
    expect(await code(setup({}).assertAdmin(session('a1', { role: 'admin' }), APP))).toBe('permission-denied');
    expect(await code(setup({ [`${base}/users/a1`]: { role: 'disabled' } }).assertAdmin(session('a1', { role: 'admin' }), APP))).toBe('permission-denied');
  });

  it('the owner sign-in that has no employee record, through its server-written session record', async () => {
    const { assertAdmin } = setup({ [`${base}/users/admin_${APP}`]: { role: 'admin', employee_id: `admin_${APP}` } });
    expect(await code(assertAdmin(session(`admin_${APP}`, { role: 'admin' }), APP))).toBe('ok');
  });

  it('a platform support session until its time runs out, and not after', async () => {
    const docs = { [`${base}/users/support_s1`]: { role: 'admin', support: true, support_expires_at: '2026-12-24T12:00:00.000Z' } };
    expect(await code(setup(docs, () => new Date('2026-12-24T11:59:00Z')).assertAdmin(session('support_s1', { role: 'admin', support: true }), APP))).toBe('ok');
    expect(await code(setup(docs, () => new Date('2026-12-24T12:01:00Z')).assertAdmin(session('support_s1', { role: 'admin', support: true }), APP))).toBe('permission-denied');
  });

  it('NOT a session of another company, a signed-out caller or an anonymous session', async () => {
    const { assertAdmin } = setup({ [`${base}/employees/a1`]: { role: 'admin', status: 'Active' } });
    expect(await code(assertAdmin({ uid: 'a1', token: { appId: 'otherco', role: 'admin' } }, APP))).toBe('permission-denied');
    expect(await code(assertAdmin(null, APP))).toBe('unauthenticated');
    expect(await code(assertAdmin({ uid: 'a1', token: { appId: APP, role: 'admin', firebase: { sign_in_provider: 'anonymous' } } }, APP))).toBe('permission-denied');
    expect(await code(assertAdmin(session('a1', { role: 'admin' }), ''))).toBe('invalid-argument');
  });

  it('a session with no company in its token is judged by its record in the company named', async () => {
    const { assertAdmin } = setup({ [`${base}/employees/a1`]: { role: 'admin', status: 'Active' } });
    expect(await code(assertAdmin({ uid: 'a1', token: {} }, APP))).toBe('ok');
    expect(await code(assertAdmin({ uid: 'stranger', token: {} }, APP))).toBe('permission-denied');
  });
});

describe('role checks for finance and messaging functions', () => {
  const docs = {
    [`${base}/employees/acct1`]: { role: 'accountant', status: 'Active' },
    [`${base}/employees/t1`]: { role: 'tech', status: 'Active' },
    [`${base}/employees/gone1`]: { role: 'accountant', status: 'Disabled' },
    [`${base}/userRoles/t1`]: { role: 'accountant' },
  };

  it('assertRole returns the current role when it is allowed', async () => {
    expect(await setup(docs).assertRole(session('acct1', { role: 'accountant' }), APP, ['admin', 'accountant'])).toBe('accountant');
  });

  it('assertRole refuses a role that is not allowed, a userRoles record, a stale claim and a disabled employee', async () => {
    const { assertRole } = setup(docs);
    expect(await code(assertRole(session('t1', { role: 'tech' }), APP, ['admin', 'accountant']))).toBe('permission-denied');
    expect(await code(assertRole(session('t1', { role: 'accountant' }), APP, ['admin', 'accountant']))).toBe('permission-denied');
    expect(await code(assertRole(session('gone1', { role: 'accountant' }), APP, ['admin', 'accountant']))).toBe('permission-denied');
  });

  it('assertAppUser accepts any current staff member and nobody else', async () => {
    const { assertAppUser } = setup(docs);
    expect(await code(assertAppUser(session('t1', { role: 'tech' }), APP))).toBe('ok');
    expect(await code(assertAppUser(session('gone1', { role: 'accountant' }), APP))).toBe('permission-denied');
    expect(await code(assertAppUser(session('stranger', { role: 'admin' }), APP))).toBe('permission-denied');
    expect(await code(assertAppUser({ uid: 't1', token: { appId: APP, firebase: { sign_in_provider: 'anonymous' } } }, APP))).toBe('permission-denied');
  });
});

// What the staff-record trigger must do to the person's open sessions.
describe('what happens to open sessions when a staff record changes', () => {
  const emp = (over = {}) => ({ role: 'tech', status: 'Active', name: 'T', ...over });

  it('deleted: the session record is removed and sessions are ended', () => {
    expect(employeeSessionPlan(emp(), null)).toEqual({ mirror: 'delete', revoke: true });
  });

  it('disabled or deactivated: the session record is marked disabled (created if missing) and sessions are ended', () => {
    expect(employeeSessionPlan(emp(), emp({ status: 'Disabled' }))).toEqual({ mirror: 'set', role: 'disabled', evenIfMissing: true, revoke: true });
    expect(employeeSessionPlan(emp(), emp({ status: 'Deactivated' }))).toEqual({ mirror: 'set', role: 'disabled', evenIfMissing: true, revoke: true });
  });

  it('still disabled, something else edited: stays marked, nothing ended twice', () => {
    expect(employeeSessionPlan(emp({ status: 'Disabled' }), emp({ status: 'Disabled', name: 'X' }))).toEqual({ mirror: 'set', role: 'disabled', evenIfMissing: true, revoke: false });
  });

  it('created already disabled: marked, nothing to end', () => {
    expect(employeeSessionPlan(null, emp({ status: 'Disabled' }))).toEqual({ mirror: 'set', role: 'disabled', evenIfMissing: true, revoke: false });
  });

  it('switched back on: the real role is restored where a session record exists', () => {
    expect(employeeSessionPlan(emp({ status: 'Disabled' }), emp({ role: 'tech' }))).toEqual({ mirror: 'set', role: 'tech', evenIfMissing: false, revoke: false });
  });

  it('role changed: the session record follows and sessions are ended so the person signs in again with the new role', () => {
    expect(employeeSessionPlan(emp(), emp({ role: 'manager' }))).toEqual({ mirror: 'set', role: 'manager', evenIfMissing: false, revoke: true });
    expect(employeeSessionPlan(emp({ role: 'admin' }), emp({ role: 'tech' }))).toEqual({ mirror: 'set', role: 'tech', evenIfMissing: false, revoke: true });
  });

  it('a new employee: an existing session record is brought in line, nothing is ended', () => {
    expect(employeeSessionPlan(null, emp())).toEqual({ mirror: 'set', role: 'tech', evenIfMissing: false, revoke: false });
  });

  it('an edit that touches neither role nor status: nothing', () => {
    expect(employeeSessionPlan(emp(), emp({ name: 'New name', password: 'v3:x', is_locked: true }))).toEqual({ mirror: 'none', revoke: false });
  });
});

// The shared owner sign-in ("admin" + the admin password) acts as one of the
// admin employees. It used to take whichever came first, even a disabled one.
describe('which employee the owner sign-in acts as', () => {
  const d = (id, data) => ({ id, data: () => data });

  it('the first admin employee who is in service', () => {
    const docs = [d('old', { role: 'admin', status: 'Disabled' }), d('gone', { role: 'admin', status: 'Deactivated' }), d('boss', { role: 'admin', status: 'Active', name: 'Boss' }), d('second', { role: 'admin' })];
    expect(pickOwnerEmployee(docs)).toEqual({ id: 'boss', role: 'admin', status: 'Active', name: 'Boss' });
  });

  it('an admin record with no status counts as in service', () => {
    expect(pickOwnerEmployee([d('a', { role: 'admin' })])).toEqual({ id: 'a', role: 'admin' });
  });

  it('nobody when every admin employee is out of service, or there is none', () => {
    expect(pickOwnerEmployee([d('old', { role: 'admin', status: 'Disabled' })])).toBe(null);
    expect(pickOwnerEmployee([])).toBe(null);
    expect(pickOwnerEmployee(undefined)).toBe(null);
  });
});

// Employees disabled BEFORE the trigger learned to close sessions (or while it
// failed) still have a session record carrying their real role. The sweep finds
// them: it runs nightly for every company and whenever the owner signs in.
describe('sweep of staff who are disabled but not yet shut out', () => {
  const base = 'artifacts/acme/public/data';
  const world = (employees, mirrors = {}) => {
    const docs = {};
    Object.entries(mirrors).forEach(([id, m]) => { docs[`${base}/users/${id}`] = m; });
    const writes = [];
    const revoked = [];
    const db = {
      collection: (path) => ({ where: (field, op, values) => ({ get: async () => {
        expect([path, field, op]).toEqual([`${base}/employees`, 'status', 'in']);
        return { docs: Object.entries(employees).filter(([, e]) => values.includes(e.status)).map(([id, e]) => ({ id, data: () => e })) };
      } }) }),
      doc: (path) => ({
        get: async () => ({ exists: path in docs, data: () => docs[path] }),
        set: async (data) => { writes.push(path); docs[path] = { ...(docs[path] || {}), ...data }; },
      }),
    };
    const auth = { revokeRefreshTokens: async (uid) => { if (uid === 'never-signed-in') throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); revoked.push(uid); } };
    return { docs, writes, revoked, sweep: makeStaffSweep({ db, auth, logger: { info() {}, warn() {} } }) };
  };

  it('marks every disabled employee\'s session record and ends their sessions', async () => {
    const w = world(
      { gone1: { status: 'Disabled', role: 'tech' }, gone2: { status: 'Deactivated', role: 'admin' }, here: { status: 'Active', role: 'tech' }, 'never-signed-in': { status: 'Disabled', role: 'user' } },
      { gone1: { role: 'tech' }, gone2: { role: 'admin' }, here: { role: 'tech' } },
    );
    expect(await w.sweep('acme')).toEqual({ checked: 3, closed: 3 });
    expect(w.docs[`${base}/users/gone1`].role).toBe('disabled');
    expect(w.docs[`${base}/users/gone2`].role).toBe('disabled');
    expect(w.docs[`${base}/users/never-signed-in`]).toMatchObject({ role: 'disabled', employee_id: 'never-signed-in' });
    expect(w.docs[`${base}/users/here`].role).toBe('tech');
    expect(w.revoked.sort()).toEqual(['gone1', 'gone2']);
  });

  it('does nothing the second time: nobody is signed out twice', async () => {
    const w = world({ gone1: { status: 'Disabled', role: 'tech' } }, { gone1: { role: 'disabled' } });
    expect(await w.sweep('acme')).toEqual({ checked: 1, closed: 0 });
    expect(w.writes).toEqual([]);
    expect(w.revoked).toEqual([]);
  });

  it('copes with a company that has no disabled staff, and with no company', async () => {
    expect(await world({ here: { status: 'Active', role: 'tech' } }).sweep('acme')).toEqual({ checked: 0, closed: 0 });
    expect(await world({}).sweep('')).toEqual({ checked: 0, closed: 0 });
  });
});
