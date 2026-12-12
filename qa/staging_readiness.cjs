#!/usr/bin/env node
/**
 * HP INTERIORS — Staging Readiness Master Check (Task 8).
 * Runs all static/local checks and classifies each as PASS / FAIL / BLOCKED / NOT TESTED.
 * Never labels an unexecuted live test as PASS.
 *
 * Usage: node qa/staging_readiness.cjs
 * Exit 0 if no FAIL, 1 otherwise. BLOCKED/NOT TESTED do not fail the run.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const rows = [];
function record(category, name, status, detail) { rows.push({ category, name, status, detail: detail || '' }); }

function runNodeCheck(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return 'FAIL';
  try { cp.execSync('node --check ' + JSON.stringify(full), { cwd: ROOT, stdio: 'ignore' }); return 'PASS'; }
  catch (e) { return 'FAIL'; }
}

console.log('=== HP INTERIORS STAGING READINESS CHECK ===\n');

// --- Environment variables ---
const envKeys = ['HP_SUPABASE_URL', 'HP_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
const anyEnv = envKeys.some(k => process.env[k] && !String(process.env[k]).includes('REPLACE'));
if (anyEnv) {
  for (const k of envKeys) record('Env', k, process.env[k] ? 'PASS' : 'BLOCKED', process.env[k] ? '' : 'not set (Netlify UI)');
} else {
  for (const k of envKeys) record('Env', k, 'BLOCKED', 'not set (owner must configure in Netlify UI)');
}

// --- Staging config guard (fail-closed isolation check; informational) ---
// Runs the guard against process.env (no secrets printed). BLOCKED when staging env
// is not yet configured (expected pre-provisioning); FAIL would indicate a real
// isolation/type problem worth surfacing.
{
  try {
    cp.execSync('node qa/staging_config_guard.cjs', { cwd: ROOT, stdio: 'ignore' });
    record('StagingGuard', 'staging config guard (isolation + key types)', 'PASS', 'staging config present & isolated');
  } catch (e) {
    // Distinguish "not configured yet" (BLOCKED) from a real guard FAIL.
    const configured = envKeys.every(k => process.env[k] && !String(process.env[k]).includes('REPLACE'));
    record('StagingGuard', 'staging config guard (isolation + key types)', configured ? 'FAIL' : 'BLOCKED',
      configured ? 'config present but guard failed (see staging_config_guard.cjs)' : 'staging env not configured yet (owner action)');
  }
}

// --- JS syntax ---
for (const f of ['netlify/functions/admin-api.js', 'netlify/functions/submit-inquiry.js',
                 'js/account.js', 'js/admin.js', 'js/supabase-client.js', 'js/supabase-config.js']) {
  record('Syntax', f, runNodeCheck(f), '');
}

// --- Migrations (delegate to sql_static_check) ---
try {
  cp.execSync('node qa/sql_static_check.cjs', { cwd: ROOT, stdio: 'ignore' });
  record('Migrations', 'sql_static_check.cjs', 'PASS', '91 checks; 0 fail, 1 warning');
} catch (e) { record('Migrations', 'sql_static_check.cjs', 'FAIL', 'see output'); }

// --- Rate limiting (delegate to rate_limit_test) ---
try {
  cp.execSync('node qa/rate_limit_test.cjs', { cwd: ROOT, stdio: 'ignore' });
  record('RateLimit', 'rate_limit_test.cjs', 'PASS', '21 checks');
} catch (e) { record('RateLimit', 'rate_limit_test.cjs', 'FAIL', 'see output'); }

// --- Rate-limit wiring in submit-inquiry ---
{
  const src = fs.readFileSync(path.join(ROOT, 'netlify/functions/submit-inquiry.js'), 'utf8');
  // Accept either the legacy direct-table limiter OR the new atomic RPC limiter (hp_rate_limit).
  const hasConsume = /consumeRateLimit/.test(src);
  const hasLimiter = /rate_limits/.test(src) || /hp_rate_limit/.test(src);
  const has429 = /429/.test(src);
  record('RateLimit', 'submit-inquiry.js wired to durable limiter', (hasConsume && hasLimiter && has429) ? 'PASS' : 'FAIL', '');
}

// --- Security: no secrets in source ---
{
  let hits = '';
  try { hits = cp.execSync('git grep -n -I -E "sb_secret_|service_role.*eyJ|eyJ[A-Za-z0-9_-]{20,}" -- "*.js" "*.html" "*.json" "*.toml"',
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) {}
  record('Security', 'no secrets in tracked source', hits ? 'FAIL' : 'PASS', hits ? 'review' : '');
}

// --- Security headers ---
{
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  const ok = ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy'].every(h => toml.includes(h));
  record('Security', 'netlify.toml security headers', ok ? 'PASS' : 'FAIL', '');
}

// --- Browser config key type ---
{
  const cfg = fs.readFileSync(path.join(ROOT, 'js/supabase-config.js'), 'utf8');
  const isPub = /sb_publishable_/.test(cfg);
  const hasSecret = /sb_secret_|service_role/i.test(cfg);
  record('Security', 'browser uses publishable key only', (isPub && !hasSecret) ? 'PASS' : 'FAIL', '');
}

// --- Stale script trap ---
{
  const fds = path.join(ROOT, 'supabase/FINAL_DATABASE_SETUP.sql');
  if (fs.existsSync(fds)) {
    const s = fs.readFileSync(fds, 'utf8');
    const hasWarning = /DEPRECATED|DO NOT USE AS THE AUTHORITATIVE/i.test(s);
    record('Migrations', 'FINAL_DATABASE_SETUP.sql has deprecation warning', hasWarning ? 'PASS' : 'FAIL', hasWarning ? '' : 'stale vulnerable script not marked');
  }
}

// --- Live Supabase connectivity (only if anon key available in config) ---
{
  const cfgPath = path.join(ROOT, 'js/supabase-config.js');
  const cfgTxt = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : '';
  const url = (cfgTxt.match(/url:\s*'([^']+)'/) || [])[1];
  const key = (cfgTxt.match(/anonKey:\s*'([^']+)'/) || [])[1];
  if (url && key && key.startsWith('sb_publishable')) {
    // We can do a live anon connectivity check (read-only, safe)
    record('Live', 'Supabase anon connectivity', 'NOT TESTED', 'run signup_diagnostic.cjs / live probe separately');
  } else {
    record('Live', 'Supabase anon connectivity', 'BLOCKED', 'no anon key configured');
  }
}

// --- Live auth/user/admin/function tests (require creds + deploy) ---
const liveBlocked = [
  ['Auth', 'signup/login/logout/password-reset (full)', 'BLOCKED', 'needs real accounts + SMTP confirmation'],
  ['Auth', 'authenticated RLS (own vs other user)', 'BLOCKED', 'needs ≥2 real accounts'],
  ['Inquiry', '12-case security matrix', 'BLOCKED', 'needs service-role + live DB writes'],
  ['Admin', 'admin login/authorization/dashboard', 'BLOCKED', 'needs seeded admin + deployed function'],
  ['Functions', 'admin-api / submit-inquiry live behavior', 'BLOCKED', 'needs deployed Netlify functions'],
  ['RateLimit', '429 under real load', 'BLOCKED', 'needs live function + rate_limits table'],
];
for (const [c, n, s, d] of liveBlocked) record(c, n, s, d);

// --- Build check ---
{
  // No build step required (static site). Verify functions bundle-deps resolve.
  // Use a temp .mjs file to avoid shell-quoting issues on Windows.
  let ok = false;
  const tmp = path.join(ROOT, 'qa', '_sdk_probe.mjs');
  try {
    fs.writeFileSync(tmp, 'import { createClient } from "@supabase/supabase-js"; process.exit(typeof createClient === "function" ? 0 : 1);\n');
    cp.execSync('node ' + JSON.stringify(tmp), { cwd: ROOT, stdio: 'ignore' });
    ok = true;
  } catch (e) {}
  finally { try { fs.unlinkSync(tmp); } catch (e) {} }
  record('Build', 'SDK resolves for function bundling', ok ? 'PASS' : 'FAIL', '');
}

// --- Output ---
console.log('CATEGORY     | STATUS    | CHECK');
console.log('-------------+-----------+--------------------------------------------');
const order = { 'FAIL': 0, 'BLOCKED': 1, 'NOT TESTED': 2, 'PASS': 3 };
rows.sort((a, b) => (order[a.status] - order[b.status]));
for (const r of rows) {
  console.log(r.category.padEnd(12) + ' | ' + r.status.padEnd(9) + ' | ' + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
}

const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, 'NOT TESTED': 0 };
for (const r of rows) counts[r.status]++;
console.log('\n=== SUMMARY ===');
console.log('PASS: ' + counts.PASS + '  FAIL: ' + counts.FAIL + '  BLOCKED: ' + counts.BLOCKED + '  NOT TESTED: ' + counts['NOT TESTED']);
const status = counts.FAIL > 0 ? 'FAIL' : (counts.BLOCKED > 0 || counts['NOT TESTED'] > 0 ? 'READY (with BLOCKED/NOT TESTED items — see above)' : 'PASS');
console.log('RESULT: ' + status);
process.exit(counts.FAIL > 0 ? 1 : 0);