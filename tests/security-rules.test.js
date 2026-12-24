// Security review of 2026-12-24, group 1 (run against the local emulator).
//
// What was wrong, and is pinned here:
//   1. `employees` was not in the wildcard's write/delete exclusion lists, so the
//      strict employees stanza was bypassed: any role could set its own role to
//      admin, overwrite an admin's password, or add an admin.
//   2. `userRoles` had no rule at all, so any role could write the record the
//      server's admin check used to accept.
//   4. Reads checked only "signed in": a session of another company, or an
//      account with no company at all, could read staff records (password
//      hashes), projects and settings/organization.
//  11. A disabled employee kept full access.
//
// Like tests/firestore-rules.test.js this only runs under the emulator
// (FIRESTORE_EMULATOR_HOST set), so the normal `vitest run` stays green.
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, beforeEach, describe, test } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection } from 'firebase/firestore';

const HAS_EMULATOR = !!(globalThis.process?.env?.FIRESTORE_EMULATOR_HOST);
const APP = 'TERMS 1.0.0';
const OTHER = 'otherco';
const at = (app, ...segs) => ['artifacts', app, 'public', 'data', ...segs].join('/');
const path = (...segs) => at(APP, ...segs);

describe.skipIf(!HAS_EMULATOR)('firestore.rules — security review group 1', () => {
  let env;
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'terms-security-test',
      firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8987 },
    });
  });
  afterAll(async () => { if (env) await env.cleanup(); });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const emp = (id, role, extra = {}) => setDoc(doc(db, path('employees', id)), { role, name: id, status: 'Active', password: `HASH-${id}`, ...extra });
      await emp('admin1', 'admin');
      await emp('acct1', 'accountant');
      await emp('mgrA', 'manager');
      await emp('mgrB', 'manager');
      await emp('partner1', 'partner');
      await emp('tech1', 'tech');
      await emp('tech2', 'tech');
      await emp('u1', 'user');
      await emp('gone1', 'tech', { status: 'Disabled' });
      // What the server writes for a disabled employee (see onEmployeeWritten).
      await setDoc(doc(db, path('users', 'gone1')), { role: 'disabled', employee_id: 'gone1' });
      await setDoc(doc(db, path('projects', 'projA')), { project_name: 'Proj A', client_owner_id: 'mgrA' });
      await setDoc(doc(db, path('inventory', 'inv1')), { name: 'Speaker' });
      await setDoc(doc(db, path('inventory_movements', 'm1')), { item: 'Speaker' });
      await setDoc(doc(db, path('settings', 'organization')), { name: 'Org', gst_api_key: 'KEY' });
      await setDoc(doc(db, path('settings', 'rbac')), { overrides: {} });
      await setDoc(doc(db, path('chat_channels', 'team1')), { type: 'team', members: [] });
      await setDoc(doc(db, path('chat_channels', 'team1', 'messages', 'msg1')), { channel_type: 'team', members: [], sender_id: 'admin1', text: 'hi' });
      await setDoc(doc(db, path('userRoles', 'old1')), { role: 'admin' });
      // Another company on the same project, with its own technician.
      await setDoc(doc(db, at(OTHER, 'employees', 'x1')), { role: 'tech', name: 'Other tech', status: 'Active' });
      await setDoc(doc(db, at(OTHER, 'employees', 'xadmin')), { role: 'admin', name: 'Other admin', status: 'Active' });
    });
  });

  // Every real sign-in carries the company and role in the token (verifyLogin).
  const as = (uid, role, app = APP) => env.authenticatedContext(uid, { appId: app, role }).firestore();
  const tech = () => as('tech1', 'tech');
  const mgr = () => as('mgrA', 'manager');
  const adm = () => as('admin1', 'admin');

  describe('1. staff records', () => {
    test('a technician cannot make themselves admin', async () => {
      await assertFails(updateDoc(doc(tech(), path('employees', 'tech1')), { role: 'admin' }));
      await assertFails(setDoc(doc(tech(), path('employees', 'tech1')), { role: 'admin', name: 'tech1', status: 'Active' }));
    });

    test('a technician cannot change a colleague\'s record, add staff or delete staff', async () => {
      await assertFails(updateDoc(doc(tech(), path('employees', 'admin1')), { password: 'MINE' }));
      await assertFails(updateDoc(doc(tech(), path('employees', 'tech2')), { name: 'x' }));
      await assertFails(setDoc(doc(tech(), path('employees', 'backdoor')), { role: 'admin', name: 'X', password: 'P' }));
      await assertFails(setDoc(doc(tech(), path('employees', 'new1')), { role: 'tech', name: 'X' }));
      await assertFails(deleteDoc(doc(tech(), path('employees', 'tech2'))));
    });

    test('accountants, coordinators and partners cannot write staff records either', async () => {
      for (const [uid, role] of [['acct1', 'accountant'], ['u1', 'user'], ['partner1', 'partner']]) {
        await assertFails(updateDoc(doc(as(uid, role), path('employees', 'tech1')), { name: 'x' }));
        await assertFails(updateDoc(doc(as(uid, role), path('employees', uid)), { role: 'admin' }));
        await assertFails(deleteDoc(doc(as(uid, role), path('employees', 'tech1'))));
      }
    });

    test('a person can still update their own profile and change their own password', async () => {
      await assertSucceeds(updateDoc(doc(tech(), path('employees', 'tech1')), { name: 'Tech One', mobile1: '9', mobile2: '8', address: 'A', updated_at: new Date() }));
      await assertSucceeds(updateDoc(doc(tech(), path('employees', 'tech1')), { password: 'v3:new', password_hashed: true, password_updated_at: new Date() }));
    });

    test('but cannot unlock, re-enable or rename their own sign-in', async () => {
      for (const change of [{ status: 'On leave' }, { is_locked: false }, { failed_login_attempts: 0 }, { username: 'admin' }, { email: 'a@b.c' }, { statement_link_token: 't' }, { anything_else: 1 }]) {
        await assertFails(updateDoc(doc(tech(), path('employees', 'tech1')), change));
      }
    });

    test('a manager can add and edit technicians and coordinators', async () => {
      await assertSucceeds(setDoc(doc(mgr(), path('employees', 'new1')), { role: 'tech', name: 'New', status: 'Active', password: 'v3:x' }));
      await assertSucceeds(setDoc(doc(mgr(), path('employees', 'new2')), { role: 'user', name: 'New', status: 'Active' }));
      await assertSucceeds(updateDoc(doc(mgr(), path('employees', 'tech1')), { name: 'Renamed', mobile1: '9', status: 'Disabled', is_locked: false, failed_login_attempts: 0 }));
      await assertSucceeds(updateDoc(doc(mgr(), path('employees', 'u1')), { password: 'v3:reset', password_hashed: true, statement_link_token: 'tok', statement_link_enabled: true }));
    });

    test('a manager cannot change a role, create higher roles, or touch admins, accountants, partners or other managers', async () => {
      await assertFails(updateDoc(doc(mgr(), path('employees', 'tech1')), { role: 'admin' }));
      await assertFails(updateDoc(doc(mgr(), path('employees', 'tech1')), { role: 'user' }));
      await assertFails(updateDoc(doc(mgr(), path('employees', 'mgrA')), { role: 'admin' }));
      for (const role of ['admin', 'accountant', 'manager', 'partner']) {
        await assertFails(setDoc(doc(mgr(), path('employees', `new-${role}`)), { role, name: 'X', status: 'Active' }));
      }
      for (const id of ['admin1', 'acct1', 'mgrB', 'partner1']) {
        await assertFails(updateDoc(doc(mgr(), path('employees', id)), { password: 'MINE' }));
        await assertFails(updateDoc(doc(mgr(), path('employees', id)), { name: 'x' }));
      }
      await assertFails(deleteDoc(doc(mgr(), path('employees', 'tech1'))));
    });

    test('an admin keeps full control of staff records', async () => {
      await assertSucceeds(setDoc(doc(adm(), path('employees', 'new1')), { role: 'manager', name: 'New' }));
      await assertSucceeds(updateDoc(doc(adm(), path('employees', 'tech1')), { role: 'manager' }));
      await assertSucceeds(updateDoc(doc(adm(), path('employees', 'acct1')), { password: 'v3:reset', status: 'Disabled' }));
      await assertSucceeds(deleteDoc(doc(adm(), path('employees', 'tech2'))));
    });
  });

  describe('2. the userRoles collection is closed', () => {
    test('nobody can write or read it from a browser, not even an admin', async () => {
      for (const db of [tech(), mgr(), adm()]) {
        await assertFails(setDoc(doc(db, path('userRoles', 'tech1')), { role: 'admin' }));
        await assertFails(updateDoc(doc(db, path('userRoles', 'old1')), { role: 'admin' }));
        await assertFails(deleteDoc(doc(db, path('userRoles', 'old1'))));
        await assertFails(getDoc(doc(db, path('userRoles', 'old1'))));
      }
    });
  });

  describe('4. reads need a role in THIS company', () => {
    const outsiders = () => [
      ['a technician of another company', as('x1', 'tech', OTHER)],
      ['an admin of another company', as('xadmin', 'admin', OTHER)],
      ['a signed-in account with no company', env.authenticatedContext('nobody', {}).firestore()],
      ['an account whose token claims this company but has no staff record', as('ghost', 'admin')],
      ['an anonymous session', env.authenticatedContext('anon1', { firebase: { sign_in_provider: 'anonymous' } }).firestore()],
      ['a signed-out visitor', env.unauthenticatedContext().firestore()],
    ];

    test('outsiders cannot read staff records, projects, stock, settings or team chat', async () => {
      for (const [who, db] of outsiders()) {
        for (const p of [path('employees', 'admin1'), path('projects', 'projA'), path('inventory', 'inv1'), path('inventory_movements', 'm1'),
          path('settings', 'organization'), path('settings', 'rbac'), path('chat_channels', 'team1'), path('chat_channels', 'team1', 'messages', 'msg1')]) {
          await assertFails(getDoc(doc(db, p)), `${who} read ${p}`);
        }
        await assertFails(getDocs(collection(db, path('employees'))));
        await assertFails(getDocs(collection(db, path('projects'))));
      }
    });

    test('outsiders still cannot write', async () => {
      for (const [, db] of outsiders()) {
        await assertFails(updateDoc(doc(db, path('projects', 'projA')), { project_name: 'x' }));
        await assertFails(setDoc(doc(db, path('employees', 'x1')), { role: 'admin' }));
      }
    });

    test('every role of this company still reads what it read before', async () => {
      for (const [uid, role] of [['admin1', 'admin'], ['acct1', 'accountant'], ['mgrA', 'manager'], ['partner1', 'partner'], ['tech1', 'tech'], ['u1', 'user']]) {
        const db = as(uid, role);
        for (const p of [path('employees', 'admin1'), path('projects', 'projA'), path('inventory', 'inv1'), path('inventory_movements', 'm1'),
          path('settings', 'organization'), path('settings', 'rbac'), path('chat_channels', 'team1'), path('chat_channels', 'team1', 'messages', 'msg1')]) {
          await assertSucceeds(getDoc(doc(db, p)), `${role} read ${p}`);
        }
        await assertSucceeds(getDocs(collection(db, path('employees'))));
        await assertSucceeds(getDocs(collection(db, path('projects'))));
        await assertSucceeds(getDocs(collection(db, path('inventory'))));
      }
    });

    test('a session with no company in its token still works when it has a staff record here (older sign-ins)', async () => {
      const db = env.authenticatedContext('tech1', {}).firestore();
      await assertSucceeds(getDoc(doc(db, path('projects', 'projA'))));
      await assertSucceeds(getDoc(doc(db, path('employees', 'tech1'))));
    });
  });

  // In production every signed-in person has a users/{id} session record, so the
  // role lookup takes its other branch. The generic read rule is long (the rules
  // engine stops at 1000 expressions), so prove the deepest checks still fit.
  describe('reads with a session record present', () => {
    beforeEach(async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const [uid, role] of [['u1', 'user'], ['tech1', 'tech'], ['mgrA', 'manager'], ['acct1', 'accountant']]) {
          await setDoc(doc(db, path('users', uid)), { role, employee_id: uid });
        }
        await setDoc(doc(db, path('payments', 'pay_u')), { amount: 250, client_id: 'cU', client_owner_id: 'u1' });
        await setDoc(doc(db, path('payments', 'pay_other')), { amount: 900, client_id: 'cA', client_owner_id: 'mgrA' });
        await setDoc(doc(db, path('payouts', 'po_u1')), { employee_id: 'u1', amount: 500 });
        await setDoc(doc(db, path('leads', 'lead1')), { created_by: 'mgrA' });
        await setDoc(doc(db, path('journal_entries', 'je1')), { amount: 1 });
      });
    });

    test('a coordinator reads their own commission payment and payout, not others\' and not the books', async () => {
      const db = as('u1', 'user');
      await assertSucceeds(getDoc(doc(db, path('payments', 'pay_u'))));
      await assertSucceeds(getDoc(doc(db, path('payouts', 'po_u1'))));
      await assertFails(getDoc(doc(db, path('payments', 'pay_other'))));
      await assertFails(getDoc(doc(db, path('journal_entries', 'je1'))));
      await assertFails(getDoc(doc(db, path('leads', 'lead1'))));
    });

    test('a technician, a manager and an accountant read as before', async () => {
      await assertSucceeds(getDoc(doc(as('tech1', 'tech'), path('projects', 'projA'))));
      await assertFails(getDoc(doc(as('tech1', 'tech'), path('payments', 'pay_u'))));
      await assertSucceeds(getDoc(doc(as('mgrA', 'manager'), path('payments', 'pay_other'))));
      await assertSucceeds(getDoc(doc(as('mgrA', 'manager'), path('leads', 'lead1'))));
      await assertSucceeds(getDoc(doc(as('acct1', 'accountant'), path('journal_entries', 'je1'))));
      await assertSucceeds(getDocs(collection(as('acct1', 'accountant'), path('payments'))));
    });
  });

  describe('11. a disabled employee is shut out', () => {
    const gone = () => as('gone1', 'tech');

    test('reads and writes are refused once the server has marked the session record disabled', async () => {
      await assertFails(getDoc(doc(gone(), path('projects', 'projA'))));
      await assertFails(getDoc(doc(gone(), path('employees', 'admin1'))));
      await assertFails(getDoc(doc(gone(), path('settings', 'organization'))));
      await assertFails(updateDoc(doc(gone(), path('projects', 'projA')), { project_name: 'x' }));
      await assertFails(updateDoc(doc(gone(), path('employees', 'gone1')), { name: 'x' }));
    });

    test('they cannot switch themselves back on', async () => {
      await assertFails(updateDoc(doc(gone(), path('employees', 'gone1')), { status: 'Active' }));
      await assertFails(setDoc(doc(gone(), path('users', 'gone1')), { role: 'tech', employee_id: 'gone1' }));
      await assertFails(updateDoc(doc(gone(), path('users', 'gone1')), { role: 'tech' }));
    });

    test('an active employee can still write their own session record with their real role', async () => {
      await assertSucceeds(setDoc(doc(tech(), path('users', 'tech1')), { role: 'tech', employee_id: 'tech1', name: 'tech1' }, { merge: true }));
      await assertFails(setDoc(doc(tech(), path('users', 'tech1')), { role: 'admin', employee_id: 'tech1' }, { merge: true }));
    });
  });
});
