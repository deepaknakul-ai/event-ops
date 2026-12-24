// Storage rules (security review 2026-12-24, finding 5). Runs only under the
// local Storage emulator:
//   npx firebase emulators:exec --only storage --project demo-rentalops "npx vitest run tests/storage-rules.test.js"
// which sets FIREBASE_STORAGE_EMULATOR_HOST; otherwise the suite is skipped.
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, beforeEach, describe, test } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, uploadBytes, getBytes, deleteObject, listAll } from 'firebase/storage';

const HOST = globalThis.process?.env?.FIREBASE_STORAGE_EMULATOR_HOST || '';
const APP = 'TERMS 1.0.0';
const OTHER = 'otherco';
const bytes = (n = 8) => new Uint8Array(n);
const FOLDERS = (app) => [`artifacts/${app}/chat/c1`, `artifacts/${app}/journal_drafts/d1`, `expense-proofs/${app}`, `reimbursable-proofs/${app}`, `purchase-invoices/${app}/PI-1`];

describe.skipIf(!HOST)('storage.rules', () => {
  let env;
  beforeAll(async () => {
    const [host, port] = HOST.split(':');
    env = await initializeTestEnvironment({ projectId: 'demo-rentalops', storage: { rules: readFileSync('storage.rules', 'utf8'), host, port: Number(port) } });
  });
  afterAll(async () => { if (env) await env.cleanup(); });
  beforeEach(async () => {
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const s = ctx.storage();
      for (const app of [APP, OTHER]) for (const f of FOLDERS(app)) await uploadBytes(ref(s, `${f}/seed.jpg`), bytes(), { contentType: 'image/jpeg' });
      await uploadBytes(ref(s, 'employees/tech1/id.jpg'), bytes(), { contentType: 'image/jpeg' });
      await uploadBytes(ref(s, 'loose-file.jpg'), bytes(), { contentType: 'image/jpeg' });
    });
  });

  const as = (uid, role, app = APP) => env.authenticatedContext(uid, { appId: app, role }).storage();
  const outsiders = () => [
    ['a technician of another company', as('x1', 'tech', OTHER)],
    ['an admin of another company', as('xadmin', 'admin', OTHER)],
    ['a signed-in account with no company or role', env.authenticatedContext('nobody', {}).storage()],
    ['an account with a company but no role', env.authenticatedContext('norole', { appId: APP }).storage()],
    ['an anonymous session', env.authenticatedContext('anon', { appId: APP, role: 'admin', firebase: { sign_in_provider: 'anonymous' } }).storage()],
    ['a signed-out visitor', env.unauthenticatedContext().storage()],
  ];

  test('outsiders cannot read, list, upload, overwrite or delete any file of this company', async () => {
    for (const [who, s] of outsiders()) {
      for (const f of FOLDERS(APP)) {
        await assertFails(getBytes(ref(s, `${f}/seed.jpg`)), `${who} get ${f}`);
        await assertFails(listAll(ref(s, f)), `${who} list ${f}`);
        await assertFails(uploadBytes(ref(s, `${f}/new.jpg`), bytes(), { contentType: 'image/jpeg' }), `${who} create ${f}`);
        await assertFails(uploadBytes(ref(s, `${f}/seed.jpg`), bytes(), { contentType: 'image/jpeg' }), `${who} overwrite ${f}`);
        await assertFails(deleteObject(ref(s, `${f}/seed.jpg`)), `${who} delete ${f}`);
      }
    }
  });

  test('every role can attach and open chat files, expense proofs and reimbursable proofs of its own company', async () => {
    for (const role of ['admin', 'accountant', 'manager', 'partner', 'tech', 'user']) {
      const s = as(`${role}1`, role);
      for (const f of [`artifacts/${APP}/chat/c1`, `expense-proofs/${APP}`, `reimbursable-proofs/${APP}`]) {
        await assertSucceeds(uploadBytes(ref(s, `${f}/${role}.jpg`), bytes(), { contentType: 'image/jpeg' }));
        await assertSucceeds(getBytes(ref(s, `${f}/${role}.jpg`)));
        await assertSucceeds(uploadBytes(ref(s, `${f}/${role}.pdf`), bytes(), { contentType: 'application/pdf' }));
      }
      // replacing a proof removes the old file
      await assertSucceeds(deleteObject(ref(s, `expense-proofs/${APP}/${role}.jpg`)));
      await assertSucceeds(deleteObject(ref(s, `reimbursable-proofs/${APP}/${role}.jpg`)));
    }
  });

  test('vendor invoice scans are for finance roles only', async () => {
    const f = `purchase-invoices/${APP}/PI-1`;
    for (const role of ['admin', 'accountant']) {
      const s = as(`${role}1`, role);
      await assertSucceeds(uploadBytes(ref(s, `${f}/${role}.jpg`), bytes(), { contentType: 'image/jpeg' }));
      await assertSucceeds(getBytes(ref(s, `${f}/seed.jpg`)));
      await assertSucceeds(deleteObject(ref(s, `${f}/${role}.jpg`)));
    }
    await assertSucceeds(getBytes(ref(as('partner1', 'partner'), `${f}/seed.jpg`)));
    await assertFails(uploadBytes(ref(as('partner1', 'partner'), `${f}/p.jpg`), bytes(), { contentType: 'image/jpeg' }));
    for (const role of ['manager', 'tech', 'user']) {
      const s = as(`${role}1`, role);
      await assertFails(getBytes(ref(s, `${f}/seed.jpg`)));
      await assertFails(uploadBytes(ref(s, `${f}/x.jpg`), bytes(), { contentType: 'image/jpeg' }));
      await assertFails(deleteObject(ref(s, `${f}/seed.jpg`)));
    }
  });

  test('only an admin can list a folder (the backup tool); other roles cannot browse for files', async () => {
    for (const f of FOLDERS(APP)) await assertSucceeds(listAll(ref(as('admin1', 'admin'), f)));
    for (const role of ['accountant', 'manager', 'partner', 'tech', 'user']) {
      for (const f of FOLDERS(APP)) await assertFails(listAll(ref(as(`${role}1`, role), f)), `${role} list ${f}`);
    }
  });

  test('technicians and coordinators cannot delete chat files or journal attachments; finance and managers can', async () => {
    for (const role of ['tech', 'user', 'partner']) {
      await assertFails(deleteObject(ref(as(`${role}1`, role), `artifacts/${APP}/chat/c1/seed.jpg`)));
      await assertFails(deleteObject(ref(as(`${role}1`, role), `artifacts/${APP}/journal_drafts/d1/seed.jpg`)));
    }
    await assertSucceeds(deleteObject(ref(as('acct1', 'accountant'), `artifacts/${APP}/journal_drafts/d1/seed.jpg`)));
    await assertSucceeds(deleteObject(ref(as('mgr1', 'manager'), `artifacts/${APP}/chat/c1/seed.jpg`)));
  });

  test('a web page, a script or an oversized file cannot be uploaded', async () => {
    const s = as('admin1', 'admin');
    for (const contentType of ['text/html', 'TEXT/HTML; charset=utf-8', 'image/svg+xml', 'application/javascript', 'application/xhtml+xml']) {
      await assertFails(uploadBytes(ref(s, `expense-proofs/${APP}/bad`), bytes(), { contentType }), contentType);
    }
    await assertFails(uploadBytes(ref(s, `expense-proofs/${APP}/big.jpg`), bytes(50 * 1024 * 1024 + 1), { contentType: 'image/jpeg' }));
    await assertSucceeds(uploadBytes(ref(s, `expense-proofs/${APP}/ok.jpg`), bytes(1024 * 1024), { contentType: 'image/jpeg' }));
  });

  test('nothing outside the four folders is reachable, even for an admin', async () => {
    const s = as('admin1', 'admin');
    await assertFails(getBytes(ref(s, 'loose-file.jpg')));
    await assertFails(uploadBytes(ref(s, 'anything.jpg'), bytes(), { contentType: 'image/jpeg' }));
    await assertFails(getBytes(ref(s, 'employees/tech1/id.jpg')));
    await assertFails(uploadBytes(ref(as('tech1', 'tech'), 'employees/tech1/new.jpg'), bytes(), { contentType: 'image/jpeg' }));
    await assertFails(listAll(ref(s, '')));
    await assertFails(listAll(ref(s, 'expense-proofs')));
  });
});
