import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import authz from '../functions/authz.cjs';

// Security review of 2026-12-24: the REAL bodies of two Cloud Functions, run
// against an in-memory database. functions/index.js cannot be imported in a
// test (it starts firebase-admin), so the function's own source is cut out of
// the file and evaluated with stand-ins for its surroundings.
const src = readFileSync('functions/index.js', 'utf8').replace(/\r\n/g, '\n');
const cut = (startMarker, endMarker) => {
  const a = src.indexOf(startMarker);
  if (a < 0) throw new Error(`not found: ${startMarker}`);
  const b = src.indexOf(endMarker, a);
  if (b < 0) throw new Error(`end not found for: ${startMarker}`);
  return src.slice(a, b + endMarker.length);
};
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const memoryDb = (docs = {}) => {
  const writes = [];
  return {
    docs, writes,
    doc: (path) => ({
      get: async () => ({ exists: path in docs, data: () => docs[path] }),
      set: async (data, opts) => { writes.push(['set', path, data]); docs[path] = opts && opts.merge ? { ...(docs[path] || {}), ...data } : data; },
      update: async (data) => { writes.push(['update', path, data]); docs[path] = { ...(docs[path] || {}), ...data }; },
      delete: async () => { writes.push(['delete', path]); delete docs[path]; },
    }),
  };
};
const load = (code, ctx) => { const exportsObj = {}; new Function('exports', ...Object.keys(ctx), code)(exportsObj, ...Object.values(ctx)); return exportsObj; };
const logger = { info() {}, warn() {}, error() {} };

// Finding 3: resetAdminPassword is public. Its "first-time setup" branch let
// anyone create an admin for a made-up company code and sign in.
describe('resetAdminPassword', () => {
  const fn = (db) => load(cut('exports.resetAdminPassword = onCall(', '\n  }\n);'), {
    db, HttpsError, logger, onCall: (_opts, handler) => handler,
    hashPasswordNode: async (p) => `hashed:${p}`,
    verifyPasswordNode: async () => false,
    admin: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
  }).resetAdminPassword;

  it('does NOT create an admin for a company code that has no security record', async () => {
    const db = memoryDb();
    let error = null;
    try { await fn(db)({ data: { appId: 'made-up-co', recoveryKey: 'anything', newPassword: 'longenough1' } }); } catch (e) { error = e; }
    expect(error && error.code).toBe('failed-precondition');
    expect(db.writes).toEqual([]);
    expect(Object.keys(db.docs)).toEqual([]);
  });

  it('still refuses a call with missing or short input before touching the database', async () => {
    const db = memoryDb();
    for (const data of [{}, { appId: 'x', recoveryKey: 'k' }, { appId: 'x', recoveryKey: 'k', newPassword: 'short' }]) {
      let error = null;
      try { await fn(db)({ data }); } catch (e) { error = e; }
      expect(error && error.code).toBe('invalid-argument');
    }
    expect(db.writes).toEqual([]);
  });
});

// Finding 11: disabling, demoting or deleting an employee did not end the
// session they already had open.
describe('onEmployeeWritten', () => {
  const base = 'artifacts/acme/public/data';
  const run = async ({ before, after, docs = {}, revokeError = null }) => {
    const db = memoryDb(docs);
    const revoked = [];
    const trigger = load(cut('exports.onEmployeeWritten = onDocumentWritten(', '\n  },\n);'), {
      db, logger, employeeSessionPlan: authz.employeeSessionPlan,
      onDocumentWritten: (_opts, handler) => handler,
      admin: { auth: () => ({ revokeRefreshTokens: async (uid) => { if (revokeError) throw revokeError; revoked.push(uid); } }) },
    }).onEmployeeWritten;
    const snap = (d) => ({ exists: !!d, data: () => d });
    await trigger({ params: { appId: 'acme', eid: 'e1' }, data: { before: snap(before), after: snap(after) } });
    return { db, revoked };
  };
  const emp = (over = {}) => ({ role: 'tech', status: 'Active', name: 'T', ...over });

  it('disabling an employee marks their session record disabled and ends their sessions', async () => {
    const { db, revoked } = await run({ before: emp(), after: emp({ status: 'Disabled' }), docs: { [`${base}/users/e1`]: { role: 'tech' } } });
    expect(db.docs[`${base}/users/e1`].role).toBe('disabled');
    expect(revoked).toEqual(['e1']);
  });

  it('it does so even when they have no session record yet', async () => {
    const { db, revoked } = await run({ before: emp(), after: emp({ status: 'Disabled' }) });
    expect(db.docs[`${base}/users/e1`]).toMatchObject({ role: 'disabled', employee_id: 'e1' });
    expect(revoked).toEqual(['e1']);
  });

  it('switching them back on restores the real role and ends nothing', async () => {
    const { db, revoked } = await run({ before: emp({ status: 'Disabled' }), after: emp(), docs: { [`${base}/users/e1`]: { role: 'disabled' } } });
    expect(db.docs[`${base}/users/e1`].role).toBe('tech');
    expect(revoked).toEqual([]);
  });

  it('deleting an employee removes the session record and ends their sessions', async () => {
    const { db, revoked } = await run({ before: emp(), after: null, docs: { [`${base}/users/e1`]: { role: 'tech' } } });
    expect(`${base}/users/e1` in db.docs).toBe(false);
    expect(revoked).toEqual(['e1']);
  });

  it('a demotion updates the session record and ends their sessions', async () => {
    const { db, revoked } = await run({ before: emp({ role: 'admin' }), after: emp({ role: 'tech' }), docs: { [`${base}/users/e1`]: { role: 'admin' } } });
    expect(db.docs[`${base}/users/e1`].role).toBe('tech');
    expect(revoked).toEqual(['e1']);
  });

  it('a role change for someone who never signed in creates no session record', async () => {
    const { db } = await run({ before: emp(), after: emp({ role: 'manager' }) });
    expect(`${base}/users/e1` in db.docs).toBe(false);
  });

  it('an ordinary edit (name, password, lock flag) changes nothing and ends nothing', async () => {
    const { db, revoked } = await run({ before: emp(), after: emp({ name: 'New', password: 'v3:x', is_locked: true }), docs: { [`${base}/users/e1`]: { role: 'tech' } } });
    expect(db.writes).toEqual([]);
    expect(revoked).toEqual([]);
  });

  it('an employee with no sign-in account does not make the trigger fail', async () => {
    const err = Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
    const { db } = await run({ before: emp(), after: emp({ status: 'Disabled' }), revokeError: err });
    expect(db.docs[`${base}/users/e1`].role).toBe('disabled');
  });
});
