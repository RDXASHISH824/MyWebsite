#!/usr/bin/env node
/**
 * HP INTERIORS — Saved-design ownership enforcement test (Task 1).
 * Verifies the authorization matrix for inquiry submission with saved_design_id.
 * Mirrors the app-layer check in submit-inquiry.js AND the DB trigger semantics.
 * Mock-based (no live DB). Distinguishes app logic vs DB-enforced invariant.
 *
 * Usage: node qa/saved_design_ownership_test.cjs
 */
'use strict';
let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('  PASS ' + name); } else { fail++; console.log('  FAIL ' + name); } }

// --- App-layer authorization logic (mirrors submit-inquiry.js) ---
// Returns { status, error } for a submission with saved_design_id.
function appAuthorize({ savedDesignId, designExists, designOwner, verifiedUserId }) {
  if (!savedDesignId) return { status: 200 }; // no design reference -> allowed (guest or auth)
  const design = designExists ? { id: savedDesignId, user_id: designOwner } : null;
  // Guests cannot reference saved designs; authenticated users must own the design.
  const authorized = !!design && !!verifiedUserId && design.user_id === verifiedUserId;
  if (!authorized) return { status: 403, error: 'Invalid or unauthorized saved design reference' };
  return { status: 200 };
}

// --- DB trigger semantics (mirrors hp_enforce_inquiry_saved_design) ---
// Returns true if insert allowed, or { rejected: errcode }.
function dbTrigger({ savedDesignId, userProvided, designExists, designOwner, verifiedUserId }) {
  if (!savedDesignId) return { allowed: true };
  // Guest (no user) cannot reference a saved design
  if (!userProvided) return { allowed: false, code: 'saved_design_not_allowed_for_guest' };
  // Must own the design (non-existent OR not-owned -> reject)
  if (!designExists || designOwner !== verifiedUserId) return { allowed: false, code: 'saved_design_unauthorized' };
  return { allowed: true };
}

console.log('=== SAVED-DESIGN OWNERSHIP TEST ===\n');

// 1. Guest with no saved_design_id -> allowed
check('guest, no design ref -> allowed (200)', appAuthorize({ savedDesignId: null, designExists: false, designOwner: null, verifiedUserId: null }).status === 200);

// 2. Guest referencing ANY design (exists or not) -> rejected (no existence leak: same 403)
const guestExists = appAuthorize({ savedDesignId: 'd1', designExists: true, designOwner: 'userA', verifiedUserId: null });
const guestNotExists = appAuthorize({ savedDesignId: 'd2', designExists: false, designOwner: null, verifiedUserId: null });
check('guest referencing existing design -> 403', guestExists.status === 403);
check('guest referencing non-existent design -> 403 (same as existing, no leak)', guestNotExists.status === 403);
check('guest: existing vs non-existent return IDENTICAL error (no existence leak)', guestExists.error === guestNotExists.error);

// 3. Authenticated user referencing OWN design -> allowed
check('auth user, own design -> allowed (200)', appAuthorize({ savedDesignId: 'd1', designExists: true, designOwner: 'userA', verifiedUserId: 'userA' }).status === 200);

// 4. Authenticated user referencing ANOTHER user's design -> rejected
const otherUser = appAuthorize({ savedDesignId: 'd1', designExists: true, designOwner: 'userB', verifiedUserId: 'userA' });
check('auth user, other user design -> 403', otherUser.status === 403);

// 5. Authenticated user referencing non-existent design -> rejected (same as not-owned)
const nonExistent = appAuthorize({ savedDesignId: 'd2', designExists: false, designOwner: null, verifiedUserId: 'userA' });
check('auth user, non-existent design -> 403', nonExistent.status === 403);
check('auth: other-user vs non-existent return IDENTICAL error (no existence leak)', otherUser.error === nonExistent.error);

// 6. No saved_design_id at all (guest or auth) -> allowed
check('auth user, no design ref -> allowed (200)', appAuthorize({ savedDesignId: null, designExists: false, designOwner: null, verifiedUserId: 'userA' }).status === 200);

// --- DB trigger matrix ---
console.log('\n--- DB trigger (defense-in-depth) ---');
check('DB: guest + design -> rejected (not_allowed_for_guest)', dbTrigger({ savedDesignId: 'd1', userProvided: false, designExists: true, designOwner: 'userA', verifiedUserId: null }).code === 'saved_design_not_allowed_for_guest');
check('DB: auth + own design -> allowed', dbTrigger({ savedDesignId: 'd1', userProvided: true, designExists: true, designOwner: 'userA', verifiedUserId: 'userA' }).allowed === true);
check('DB: auth + other design -> rejected (unauthorized)', dbTrigger({ savedDesignId: 'd1', userProvided: true, designExists: true, designOwner: 'userB', verifiedUserId: 'userA' }).code === 'saved_design_unauthorized');
check('DB: auth + non-existent design -> rejected (unauthorized)', dbTrigger({ savedDesignId: 'd2', userProvided: true, designExists: false, designOwner: null, verifiedUserId: 'userA' }).code === 'saved_design_unauthorized');
check('DB: no design ref -> allowed', dbTrigger({ savedDesignId: null, userProvided: false, designExists: false, designOwner: null, verifiedUserId: null }).allowed === true);

// 7. Source-level assertions: submit-inquiry.js enforces ownership
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'netlify/functions/submit-inquiry.js'), 'utf8');
check('submit-inquiry.js checks saved_design_id ownership', /design\.user_id === verifiedUserId/.test(src));
check('submit-inquiry.js uses uniform 403 (no existence leak)', /Invalid or unauthorized saved design reference/.test(src));
check('submit-inquiry.js does NOT return distinct "not found" vs "not owned"', !/Invalid saved design reference'/.test(src));

console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
console.log(fail === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(fail === 0 ? 0 : 1);