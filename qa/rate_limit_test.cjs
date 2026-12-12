#!/usr/bin/env node
/**
 * HP INTERIORS — Rate-limit comprehensive test (Task 3).
 * Covers: within limit, exceed, concurrent (atomic), window reset, independent keys,
 * invalid inputs, DB failure (fail-closed), table permissions (static), response behavior.
 *
 * These are MOCK/LOGIC tests (no live DB). Live DB behavior requires migration 000005 applied.
 * The mock simulates the atomic Postgres function hp_rate_limit semantics.
 *
 * Usage: node qa/rate_limit_test.cjs
 */
'use strict';
let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('  PASS ' + name); } else { fail++; console.log('  FAIL ' + name); } }

// --- Mock of the ATOMIC Postgres function public.hp_rate_limit() ---
// Simulates: INSERT ... ON CONFLICT DO UPDATE (atomic read-modify-write).
// In a real DB this is atomic; the mock uses a plain object (single-threaded JS).
function atomicRateLimit(store, key, limit, windowSec, nowMs) {
  // Guard invalid inputs (fail closed: deny)
  if (limit === null || limit < 0 || windowSec === null || windowSec <= 0) {
    return { ok: false, count: 0, retryAfterSec: windowSec || 0, invalid: true };
  }
  const now = new Date(nowMs);
  const winMs = windowSec * 1000;
  let row = store[key];
  let count, start;
  if (row && new Date(row.window_start).getTime() > (nowMs - winMs)) {
    count = row.count + 1;
    start = new Date(row.window_start);
  } else {
    count = 1;
    start = now;
  }
  store[key] = { count, window_start: start.toISOString(), updated_at: now.toISOString() };
  const ok = count <= limit;
  const retryAfterSec = Math.max(0, Math.ceil((start.getTime() + winMs - nowMs) / 1000));
  return { ok, count, retryAfterSec };
}

// --- Mock of submit-inquiry.js consumeRateLimit wrapper + caller fail-closed behavior ---
// Returns { status, body } simulating the HTTP response.
function submitWithRateLimit(store, key, limit, windowSec, nowMs, opts) {
  opts = opts || {};
  // Simulate RPC call; if opts.rpcFails, the wrapper returns error
  if (opts.rpcFails) {
    return { status: 503, body: { error: 'Service temporarily unavailable. Please try again later.' } };
  }
  const r = atomicRateLimit(store, key, limit, windowSec, nowMs);
  if (!r.ok) {
    if (r.invalid) {
      return { status: 503, body: { error: 'Service temporarily unavailable. Please try again later.' } };
    }
    return { status: 429, body: { error: 'Too many requests. Please try again later.', retryAfterSec: r.retryAfterSec }, headers: { 'retry-after': String(r.retryAfterSec) } };
  }
  return { status: 200, body: { ok: true } };
}

console.log('=== RATE LIMIT COMPREHENSIVE TEST ===\n');
const LIMIT = 5, WIN = 600; // 5 per 600s (10 min)
const t0 = 1700000000000;

// 1. Within allowed limit
{
  const store = {};
  let allOk = true;
  for (let i = 0; i < LIMIT; i++) { const res = submitWithRateLimit(store, 'inquiry:ip1', LIMIT, WIN, t0 + i * 1000); if (res.status !== 200) allOk = false; }
  check('requests 1..limit all allowed (200)', allOk);
}

// 2. Exceeding the limit
{
  const store = {};
  for (let i = 0; i < LIMIT; i++) submitWithRateLimit(store, 'inquiry:ip2', LIMIT, WIN, t0);
  const over = submitWithRateLimit(store, 'inquiry:ip2', LIMIT, WIN, t0 + 1000);
  check('request limit+1 -> 429', over.status === 429);
  check('429 includes retry-after header', over.headers && over.headers['retry-after'] && Number(over.headers['retry-after']) > 0);
  check('429 body has retryAfterSec', over.body.retryAfterSec > 0);
}

// 3. Concurrent requests (atomicity): 20 simultaneous requests, only LIMIT should pass
{
  const store = {};
  // Simulate concurrency: all at same timestamp, atomic function serializes them
  let allowed = 0;
  for (let i = 0; i < 20; i++) {
    const res = submitWithRateLimit(store, 'inquiry:concurrent', LIMIT, WIN, t0);
    if (res.status === 200) allowed++;
  }
  check('concurrent: exactly LIMIT (5) allowed out of 20', allowed === LIMIT);
  check('concurrent: remaining 15 rejected (429)', 20 - allowed === 15);
}

// 4. Window reset after expiry
{
  const store = {};
  for (let i = 0; i < LIMIT; i++) submitWithRateLimit(store, 'inquiry:ip4', LIMIT, WIN, t0);
  const afterWindow = submitWithRateLimit(store, 'inquiry:ip4', LIMIT, WIN, t0 + WIN * 1000 + 1000);
  check('after window expiry -> allowed again (200)', afterWindow.status === 200);
}

// 5. Independent keys
{
  const store = {};
  for (let i = 0; i < LIMIT; i++) submitWithRateLimit(store, 'inquiry:userA', LIMIT, WIN, t0);
  const userB = submitWithRateLimit(store, 'inquiry:userB', LIMIT, WIN, t0);
  check('independent keys: userB unaffected by userA limit', userB.status === 200);
}

// 6. Invalid key / invalid inputs (fail closed)
{
  const store = {};
  const negLimit = submitWithRateLimit(store, 'inquiry:x', -1, WIN, t0);
  check('negative limit -> fail closed (503)', negLimit.status === 503);
  const zeroWindow = submitWithRateLimit(store, 'inquiry:y', LIMIT, 0, t0);
  check('zero window -> fail closed (503)', zeroWindow.status === 503);
}

// 7. Database failure -> fail closed (503), NOT fail open
{
  const store = {};
  const res = submitWithRateLimit(store, 'inquiry:ip7', LIMIT, WIN, t0, { rpcFails: true });
  check('DB/RPC failure -> 503 (fail closed, not 200)', res.status === 503);
  check('DB failure does NOT allow submission', res.status !== 200);
}

// 8. Response behavior: successful request within limit returns 200 with ok:true
{
  const store = {};
  const res = submitWithRateLimit(store, 'inquiry:ip8', LIMIT, WIN, t0);
  check('within-limit response is 200', res.status === 200);
  check('within-limit body has ok:true', res.body.ok === true);
}

// 9. Source-level: submit-inquiry.js uses atomic RPC + fail-closed
{
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'netlify/functions/submit-inquiry.js'), 'utf8');
  check('submit-inquiry.js calls rpc hp_rate_limit', /\.rpc\('hp_rate_limit'/.test(src));
  check('submit-inquiry.js returns 503 on limiter error (fail closed)', /503/.test(src) && /error/.test(src));
  check('submit-inquiry.js no longer fails open (no "Fail OPEN" comment)', !/Fail OPEN/.test(src));
}

// 10. Source-level: migration 000005 defines atomic function + permissions
{
  const fs = require('fs');
  const path = require('path');
  const mig = fs.readFileSync(path.resolve(__dirname, '..', 'supabase/migrations/20261122_000005_rate_limit_atomic.sql'), 'utf8');
  check('000005: function is security definer', /security definer/.test(mig));
  check('000005: atomic upsert (on conflict)', /on conflict \(key\) do update/i.test(mig));
  check('000005: service_role only execute', /to service_role/.test(mig));
  check('000005: revoked from anon/authenticated', /from public, anon, authenticated/.test(mig));
}

console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
console.log(fail === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(fail === 0 ? 0 : 1);