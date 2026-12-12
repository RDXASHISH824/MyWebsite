#!/usr/bin/env node
/**
 * HP INTERIORS — Automated SQL static validation for Supabase migrations.
 * Verifies migration order, schema, RLS, constraints, grants, and the stale-script trap.
 * Does NOT execute any SQL against a database. Pure static file analysis.
 *
 * Usage: node qa/sql_static_check.cjs
 * Exit code 0 = all PASS, 1 = any FAIL.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MIG = path.join(ROOT, 'supabase', 'migrations');

let pass = 0, fail = 0, warn = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' :: ' + detail : '')); }
}
function warnOnly(name, cond, detail) {
  if (!cond) { warn++; console.log('  WARN ' + name + (detail ? ' :: ' + detail : '')); }
  else { console.log('  ok   ' + name); }
}
function readF(f) { return fs.readFileSync(path.join(MIG, f), 'utf8'); }

console.log('=== HP INTERIORS SQL STATIC CHECKS ===\n');

// --- Load migrations ---
const files = fs.readdirSync(MIG).filter(f => f.endsWith('.sql')).sort();
const m = {};
for (const f of files) m[f] = readF(f);

console.log('Migrations found (sorted):');
files.forEach(f => console.log('  - ' + f));
console.log('');

// --- 1. Migration order / presence ---
console.log('[1] Migration order & presence');
check('000001 present', files.some(f => f.startsWith('20261106_000001')));
check('000002 present', files.some(f => f.startsWith('20261106_000002')));
check('000003 present', files.some(f => f.startsWith('20261121_000003')));
check('000004 present (rate limiting)', files.some(f => f.startsWith('20261122_000004')));
check('000005 present (atomic rate limit RPC)', files.some(f => f.startsWith('20261122_000005')));
check('000006 present (saved-design ownership)', files.some(f => f.startsWith('20261122_000006')));
check('000007 present (lock inquiries insert)', files.some(f => f.startsWith('20261122_000007')));
const order = files.join('|');
check('order 000001 < 000002 < 000003 < 000004 < 000005 < 000006 < 000007',
  order.indexOf('20261106_000001') < order.indexOf('20261106_000002') &&
  order.indexOf('20261106_000002') < order.indexOf('20261121_000003') &&
  order.indexOf('20261121_000003') < order.indexOf('20261122_000004') &&
  order.indexOf('20261122_000004') < order.indexOf('20261122_000005') &&
  order.indexOf('20261122_000005') < order.indexOf('20261122_000006') &&
  order.indexOf('20261122_000006') < order.indexOf('20261122_000007'));

// --- 2. Base tables (000001) ---
const f1 = files.find(f => f.startsWith('20261106_000001'));
const s1 = m[f1];
console.log('\n[2] Base schema (000001)');
for (const t of ['admin_users', 'profiles', 'favourites', 'saved_designs', 'inquiries']) {
  check('table ' + t + ' created', new RegExp('create table if not exists public\\.' + t + '\\b').test(s1));
}
check('pgcrypto extension', /create extension if not exists pgcrypto/.test(s1));
check('profiles updated_at trigger', /profiles_updated_at/.test(s1) && /set_updated_at/.test(s1));
check('handle_new_user trigger', /handle_new_user/.test(s1) && /on_auth_user_created/.test(s1));
check('inquiries idempotency unique index', /inquiries_client_submission_unique/.test(s1));

// --- 3. RLS enabled on all tables ---
console.log('\n[3] RLS enabled');
for (const t of ['admin_users', 'profiles', 'favourites', 'saved_designs', 'inquiries']) {
  check('RLS enabled ' + t, new RegExp('alter table public\\.' + t + ' enable row level security').test(s1));
}

// --- 4. Inquiry status constraint (000002 fix) ---
const f2 = files.find(f => f.startsWith('20261106_000002'));
const s2 = m[f2];
console.log('\n[4] Inquiry status constraint (000002)');
check('drops old narrow constraint', /drop constraint if exists inquiries_status_check/.test(s2));
const widened = s2.match(/add constraint inquiries_status_check[\s\S]*?check \(([^)]*)\)/);
check('adds widened constraint', !!widened);
if (widened) {
  const set = widened[1];
  for (const st of ['new', 'reviewing', 'in_review', 'contacted', 'quotation_sent', 'quoted', 'completed', 'closed', 'spam']) {
    check('  status allowed: ' + st, set.includes("'" + st + "'"));
  }
  // superset of original 5
  for (const st of ['new', 'in_review', 'quoted', 'closed', 'spam']) {
    check('  (superset) original status kept: ' + st, set.includes("'" + st + "'"));
  }
}
check('does NOT drop preferred_contact constraint',
  !/drop constraint if exists inquiries_preferred_contact_check/.test(s2));

// --- 5. RLS hardening (000003) ---
const f3 = files.find(f => f.startsWith('20261121_000003'));
const s3 = m[f3];
console.log('\n[5] Inquiry insert RLS hardening (000003)');
check('replaces insert policy', /drop policy if exists inquiries_insert_guest_or_self/.test(s3) && /create policy inquiries_insert_guest_or_self/.test(s3));
check('guests must submit user_id null', /auth\.uid\(\) is null and user_id is null/.test(s3));
check('auth users must submit own id', /auth\.uid\(\) is not null and user_id = auth\.uid\(\)/.test(s3));
// Strip SQL line comments before checking for the old vulnerable pattern (the pattern appears in an explanatory comment)
const s3NoComments = s3.replace(/--[^\n]*/g, '');
check('does not weaken: no "or user_id = auth.uid()" standalone', !/auth\.uid\(\) is null or user_id = auth\.uid\(\)/.test(s3NoComments));
check('re-asserts idempotency index', /create unique index if not exists inquiries_client_submission_unique/.test(s3));

// --- 6. Admin tables & policies (000002) ---
console.log('\n[6] Admin schema & policies (000002)');
check('inquiry_notes table', /create table if not exists public\.inquiry_notes/.test(s2));
check('admin_activity_log table', /create table if not exists public\.admin_activity_log/.test(s2));
check('is_admin() security definer', /security definer/.test(s2) && /is_admin/.test(s2));
check('inquiry_notes admin-only insert', /inquiry_notes_admin_insert/.test(s2) && /admin_user_id = auth\.uid\(\)/.test(s2));
check('admin_activity admin-only insert', /admin_activity_admin_insert/.test(s2) && /admin_user_id = auth\.uid\(\)/.test(s2));
check('notes/activity update disabled', /inquiry_notes_admin_update[\s\S]*?using \(false\)/.test(s2) && /admin_activity_no_update[\s\S]*?using \(false\)/.test(s2));

// --- 7. Grants ---
console.log('\n[7] Grants / least privilege');
check('anon+auth insert on inquiries', /grant insert on public\.inquiries to anon, authenticated/.test(s1));
check('anon has NO select on inquiries', !/grant select on public\.inquiries to anon/.test(s1));
check('admin_users no anon grant', !/grant .* on public\.admin_users to anon/.test(s1));

// --- 7b. Rate limiting table (000004) ---
console.log('\n[7b] Rate limiting (000004)');
const f4 = files.find(f => f.startsWith('20261122_000004'));
if (f4) {
  const s4 = m[f4];
  check('rate_limits table created', /create table if not exists public\.rate_limits/.test(s4));
  check('rate_limits RLS enabled', /alter table public\.rate_limits enable row level security/.test(s4));
  check('rate_limits no anon/authenticated grant', /revoke all on public\.rate_limits from anon, authenticated/.test(s4));
  check('rate_limits not readable (using false)', /rate_limits_no_select[\s\S]*?using \(false\)/.test(s4));
} else {
  check('000004 rate limiting migration present', false, 'missing');
}

// --- 7c. Atomic rate-limit RPC (000005) ---
console.log('\n[7c] Atomic rate-limit RPC (000005)');
const f5 = files.find(f => f.startsWith('20261122_000005'));
if (f5) {
  const s5 = m[f5];
  check('hp_rate_limit function created', /create or replace function public\.hp_rate_limit/.test(s5));
  check('function is security definer', /security definer/.test(s5));
  check('function does atomic upsert (on conflict)', /on conflict \(key\) do update/i.test(s5));
  check('function revoked from anon/authenticated', /revoke all on function public\.hp_rate_limit[\s\S]*?from public, anon, authenticated/.test(s5));
  check('function granted to service_role only', /grant execute on function public\.hp_rate_limit[\s\S]*?to service_role/.test(s5));
  check('returns ok/count/retryAfterSec', /retryAfterSec/.test(s5) && /'ok'/.test(s5));
} else {
  check('000005 atomic rate limit RPC present', false, 'missing');
}

// --- 7d. Saved-design ownership (000006) ---
console.log('\n[7d] Saved-design ownership (000006)');
const f6 = files.find(f => f.startsWith('20261122_000006'));
if (f6) {
  const s6 = m[f6];
  check('hp_owns_saved_design function', /create or replace function public\.hp_owns_saved_design/.test(s6));
  check('ownership trigger function', /create or replace function public\.hp_enforce_inquiry_saved_design/.test(s6));
  check('trigger on inquiries before insert', /create trigger inquiries_enforce_saved_design[\s\S]*?before insert on public\.inquiries/.test(s6));
  check('guest cannot reference saved design', /saved_design_not_allowed_for_guest/.test(s6));
  check('non-owner rejected', /saved_design_unauthorized/.test(s6));
  check('ownership uses user_id match', /d\.user_id = p_user_id/.test(s6));
  check('helper granted to authenticated+service_role', /grant execute on function public\.hp_owns_saved_design[\s\S]*?to authenticated, service_role/.test(s6));
} else {
  check('000006 saved-design ownership present', false, 'missing');
}

// --- 8. No destructive SQL ---
console.log('\n[8] No destructive SQL');
for (const f of files) {
  const s = m[f];
  check(f + ' no DROP TABLE', !/drop table/i.test(s));
  check(f + ' no TRUNCATE', !/truncate/i.test(s));
  check(f + ' no DELETE FROM', !/delete from/i.test(s));
}

// --- 9. Stale consolidated script check ---
console.log('\n[9] Stale FINAL_DATABASE_SETUP.sql trap');
const fdsPath = path.join(ROOT, 'supabase', 'FINAL_DATABASE_SETUP.sql');
if (fs.existsSync(fdsPath)) {
  const sds = fs.readFileSync(fdsPath, 'utf8');
  const hasOldRls = /auth\.uid\(\) is null or user_id = auth\.uid\(\)/.test(sds);
  const hasHardened = /auth\.uid\(\) is null and user_id is null/.test(sds);
  warnOnly('FINAL_DATABASE_SETUP.sql exists (informational)', true);
  if (hasOldRls && !hasHardened) {
    warn++;
    console.log('  WARN FINAL_DATABASE_SETUP.sql has OLD VULNERABLE RLS and lacks 000003 hardening -> DO NOT USE as authoritative path');
  } else if (hasHardened) {
    console.log('  ok   FINAL_DATABASE_SETUP.sql appears to include hardened RLS');
  }
} else {
  console.log('  ok   FINAL_DATABASE_SETUP.sql not present (no stale trap)');
}

// --- Summary ---
console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail + '  WARN: ' + warn);
if (fail > 0) { console.log('RESULT: FAIL'); process.exit(1); }
console.log('RESULT: PASS' + (warn > 0 ? ' (with warnings — review above)' : ''));
process.exit(0);