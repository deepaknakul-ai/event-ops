/**
 * Who may call the privileged Cloud Functions, and what a change to a staff
 * record does to that person's open sessions. Pure (the database is passed in),
 * so it is unit-tested in tests/functions-authz.test.js.
 *
 * Security review 2026-12-24:
 *   - The checks used to accept a `userRoles/{uid}` record. Nothing in the app
 *     writes that collection, but the rules let any staff member write it, so a
 *     technician could make themselves admin for every admin function. It is no
 *     longer read (and the rules now close it).
 *   - The checks used to trust the role written into the session token at
 *     sign-in. A token keeps that claim for as long as the session lives, so a
 *     demoted, disabled or deleted admin kept admin powers. Every call now reads
 *     the caller's CURRENT record in the company named.
 */
const ROLES = ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'];
const OUT_OF_SERVICE = ['Disabled', 'Deactivated'];
const outOfService = (emp) => !!emp && OUT_OF_SERVICE.includes(emp.status);

function makeAuthz({ db, HttpsError, now = () => new Date() }) {
  // Reject if the caller's token was minted for a different workspace than the
  // one being acted on. A token with no appId claim is judged by liveRole alone.
  function assertAppMatch(auth, appId) {
    const tokenApp = auth && auth.token && auth.token.appId;
    if (tokenApp && appId && tokenApp !== appId) {
      throw new HttpsError('permission-denied', 'Token was issued for a different workspace.');
    }
  }

  function assertRealSession(auth, appId) {
    if (!auth) throw new HttpsError('unauthenticated', 'Must be signed in');
    assertAppMatch(auth, appId);
    const prov = auth.token && auth.token.firebase && auth.token.firebase.sign_in_provider;
    if (prov === 'anonymous') throw new HttpsError('permission-denied', 'Anonymous sessions are not allowed');
    if (!appId) throw new HttpsError('invalid-argument', 'appId required');
  }

  /**
   * The caller's role in this company right now, or null.
   *   - An employee record decides when there is one: its role, unless the
   *     employee is disabled.
   *   - With no employee record, the server-written session record
   *     (users/{uid}) decides. That covers the owner sign-in that has no
   *     employee record and a platform support session (until it expires).
   *     Browsers cannot give themselves a role there (see the users rules).
   */
  async function liveRole(appId, uid) {
    if (!appId || !uid) return null;
    const base = `artifacts/${appId}/public/data`;
    const [empSnap, mirrorSnap] = await Promise.all([
      db.doc(`${base}/employees/${uid}`).get(),
      db.doc(`${base}/users/${uid}`).get(),
    ]);
    let role = null;
    if (empSnap.exists) {
      const emp = empSnap.data() || {};
      role = outOfService(emp) ? null : emp.role;
    } else if (mirrorSnap.exists) {
      const m = mirrorSnap.data() || {};
      const expired = m.support_expires_at && new Date(m.support_expires_at) <= now();
      role = expired ? null : m.role;
    }
    return ROLES.includes(role) ? role : null;
  }

  async function assertAdmin(auth, appId) {
    assertRealSession(auth, appId);
    if ((await liveRole(appId, auth.uid)) !== 'admin') throw new HttpsError('permission-denied', 'Admin only');
  }

  async function assertAppUser(auth, appId) {
    assertRealSession(auth, appId);
    if (!(await liveRole(appId, auth.uid))) throw new HttpsError('permission-denied', 'No role in this workspace');
  }

  // Throws unless the caller's current role is in `allowed`; returns the role.
  async function assertRole(auth, appId, allowed) {
    assertRealSession(auth, appId);
    const role = await liveRole(appId, auth.uid);
    if (!role || !allowed.includes(role)) throw new HttpsError('permission-denied', 'You do not have permission for this action.');
    return role;
  }

  return { assertAppMatch, liveRole, assertAdmin, assertAppUser, assertRole };
}

/**
 * What the employees trigger must do to the person's session record
 * (users/{id}, which the Firestore rules read for the role) and to their open
 * sessions, given the record before and after the write (null = absent).
 *
 *   mirror 'delete'  remove the session record
 *   mirror 'set'     write `role`; when evenIfMissing is false, only if a
 *                    session record already exists
 *   mirror 'none'    leave it
 *   revoke           end the person's sessions (they must sign in again)
 *
 * A disabled employee's session record is set to the role 'disabled', which no
 * rule recognises, so every read and write is refused at once; the rules also
 * stop them writing their real role back.
 */
function employeeSessionPlan(before, after) {
  if (!after) return { mirror: 'delete', revoke: !!before };
  const wasOut = outOfService(before);
  if (outOfService(after)) return { mirror: 'set', role: 'disabled', evenIfMissing: true, revoke: !!before && !wasOut };
  const role = after.role || '';
  if (wasOut) return { mirror: 'set', role, evenIfMissing: false, revoke: false };
  if (!before) return { mirror: 'set', role, evenIfMissing: false, revoke: false };
  if ((before.role || '') !== role) return { mirror: 'set', role, evenIfMissing: false, revoke: true };
  return { mirror: 'none', revoke: false };
}

/**
 * The shared owner sign-in ("admin" + the admin password) acts as one of the
 * admin employees. Pick the first one who is in service; a disabled admin's
 * record must not be brought back to life by the owner signing in.
 * @param {Array<{id:string, data:Function}>} docs  admin employee documents
 * @returns {object|null} { id, ...fields } or null when none is in service
 */
function pickOwnerEmployee(docs) {
  const hit = (docs || []).find((d) => !outOfService(d.data()));
  return hit ? { id: hit.id, ...hit.data() } : null;
}

/**
 * Close the sessions of every employee of one company who is disabled but whose
 * session record does not say so yet. The employees trigger does this at the
 * moment of disabling; this sweep catches people disabled before that existed,
 * and any time the trigger failed. Safe to run again and again: a record already
 * marked is left alone, so nobody is signed out twice.
 * @returns {Promise<{checked:number, closed:number}>}
 */
function makeStaffSweep({ db, auth, logger }) {
  return async function sweepDisabledStaff(appId) {
    if (!appId) return { checked: 0, closed: 0 };
    const base = `artifacts/${appId}/public/data`;
    const snap = await db.collection(`${base}/employees`).where('status', 'in', OUT_OF_SERVICE).get();
    let closed = 0;
    for (const d of snap.docs) {
      const mirrorRef = db.doc(`${base}/users/${d.id}`);
      const mirror = await mirrorRef.get();
      if (mirror.exists && (mirror.data() || {}).role === 'disabled') continue;
      await mirrorRef.set({ role: 'disabled', employee_id: d.id, updated_at: new Date().toISOString() }, { merge: true });
      try {
        await auth.revokeRefreshTokens(d.id);
      } catch (e) {
        // never signed in: there is no session to end
        if (e && e.code !== 'auth/user-not-found' && logger) logger.warn(`sweepDisabledStaff: could not end sessions of ${d.id}: ${e.message}`);
      }
      closed += 1;
    }
    if (closed && logger) logger.info(`sweepDisabledStaff: ${appId}: closed ${closed} of ${snap.docs.length} disabled staff`);
    return { checked: snap.docs.length, closed };
  };
}

module.exports = { makeAuthz, employeeSessionPlan, pickOwnerEmployee, makeStaffSweep, ROLES, OUT_OF_SERVICE };
