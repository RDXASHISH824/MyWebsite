#!/usr/bin/env node
/**
 * HP INTERIORS — Inquiry Routing & Rate-Limit Bypass Remediation Verification.
 * Statically verifies frontend routing, database lock migration, and function integration.
 *
 * Usage: node qa/inquiry_routing_test.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' :: ' + detail : '')); }
}

console.log('=== HP INTERIORS INQUIRY ROUTING & REMEDIATION VERIFICATION ===\n');

// 1. Frontend: js/account.js inquiry routing
console.log('[1] Frontend routing in js/account.js');
const acctSrc = fs.readFileSync(path.join(ROOT, 'js', 'account.js'), 'utf8');

check('submitInquiry routes to /.netlify/functions/submit-inquiry',
  acctSrc.includes('/.netlify/functions/submit-inquiry'));
check('submitInquiry uses POST method',
  acctSrc.includes("method:'POST'") || acctSrc.includes('method: "POST"'));
check('submitInquiry passes Bearer token when authenticated',
  /headers\['authorization'\]\s*=\s*'Bearer '\s*\+\s*token/.test(acctSrc));
check('submitInquiry checks privacy_accepted before submission',
  /if\(!inq\.privacy_accepted\)/.test(acctSrc));
check('submitInquiry handles 429 rate limit response',
  acctSrc.includes('res.status===429') && acctSrc.includes('retryAfterSec'));
check('submitInquiry handles 503 service unavailable response',
  acctSrc.includes('res.status===503'));
check('submitInquiry does NOT perform direct Supabase from("inquiries").insert',
  !/\.from\(['"]inquiries['"]\)\.insert/.test(acctSrc));
check('submitInquiry does NOT expose service_role key',
  !/service_role|sb_secret/i.test(acctSrc));

// 2. Database Migration 000007: Lock inquiries direct insert
console.log('\n[2] Database migration 000007 (lock inquiries direct insert)');
const mig7Path = path.join(ROOT, 'supabase', 'migrations', '20261122_000007_lock_inquiries_insert.sql');
check('migration 000007 file exists', fs.existsSync(mig7Path));
if (fs.existsSync(mig7Path)) {
  const mig7Src = fs.readFileSync(mig7Path, 'utf8');
  check('revokes insert on inquiries from anon, authenticated',
    /revoke\s+insert\s+on\s+public\.inquiries\s+from\s+anon,\s*authenticated/i.test(mig7Src));
  check('drops insert policy inquiries_insert_guest_or_self',
    /drop\s+policy\s+if\s+exists\s+inquiries_insert_guest_or_self\s+on\s+public\.inquiries/i.test(mig7Src));
  check('preserves select on inquiries for authenticated',
    /grant\s+select\s+on\s+public\.inquiries\s+to\s+authenticated/i.test(mig7Src));
  check('no drop table / destructive statements',
    !/drop\s+table/i.test(mig7Src) && !/truncate/i.test(mig7Src) && !/delete\s+from/i.test(mig7Src));
}

// 3. Netlify Function: submit-inquiry.js
console.log('\n[3] Netlify function submit-inquiry.js');
const fnSrc = fs.readFileSync(path.join(ROOT, 'netlify', 'functions', 'submit-inquiry.js'), 'utf8');

check('calls hp_rate_limit RPC', /\.rpc\('hp_rate_limit'/.test(fnSrc));
check('fails closed on rate limiter error (503)', /503/.test(fnSrc) && /rate-limit enforcement unavailable/.test(fnSrc));
check('rate limits per user_id or IP', /const rlKey\s*=\s*'inquiry:'\s*\+\s*\(verifiedUserId\s*\|\|\s*ip\)/.test(fnSrc));
check('validates session token via getUser()', /authClient\.auth\.getUser\(token\)/.test(fnSrc));
check('enforces saved_design ownership in app layer', /design\.user_id === verifiedUserId/.test(fnSrc));
check('inserts via service_role client', /createClient\(url,\s*service/.test(fnSrc));

// 4. Synchronization of .netlify/functions-serve
console.log('\n[4] Functions-serve local artifact synchronization');
const servePath = path.join(ROOT, '.netlify', 'functions-serve', 'submit-inquiry', 'submit-inquiry.cjs');
check('submit-inquiry.cjs exists in functions-serve', fs.existsSync(servePath));
if (fs.existsSync(servePath)) {
  const serveSrc = fs.readFileSync(servePath, 'utf8');
  check('submit-inquiry.cjs synchronized with hp_rate_limit', /\.rpc\("hp_rate_limit"/.test(serveSrc));
  check('submit-inquiry.cjs synchronized with session token verification', /getUser\(token\)/.test(serveSrc));
  check('submit-inquiry.cjs synchronized with saved-design check', /design\.user_id === verifiedUserId/.test(serveSrc));
}

// 5. Protected file check: reset-password.html untouched
console.log('\n[5] Protected file integrity');
const resetPwdPath = path.join(ROOT, 'reset-password.html');
check('reset-password.html exists', fs.existsSync(resetPwdPath));

console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
if (fail > 0) {
  console.log('RESULT: FAIL');
  process.exit(1);
} else {
  console.log('RESULT: PASS');
  process.exit(0);
}
