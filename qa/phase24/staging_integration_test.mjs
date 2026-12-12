#!/usr/bin/env node
/**
 * HP INTERIORS — Phase 24 Staging Integration Test Scaffold (READ-ONLY / fail-closed)
 *
 * STATUS: PREPARED BUT NOT EXECUTED. No staging environment exists yet.
 * This scaffold is provided so the owner/authorized operator can run the real staging
 * integration checks once a genuinely isolated staging project + Netlify staging exist.
 *
 * SAFETY:
 *  - FAIL-CLOSED: refuses to run unless all staging env vars are set, non-placeholder,
 *    and HP_STAGING_CONFIRMED=1.
 *  - REFUSES the production Supabase ref (llwhwovbxdqauymnzsss).
 *  - Performs only READ-ONLY checks + one guaranteed-no-write INSERT probe
 *    (missing required field -> cannot create a row even if misconfigured).
 *  - Never prints secret values (only presence / masked).
 *
 * Usage:
 *   node qa/phase24/staging_integration_test.mjs            # preflight + (if configured) checks
 *   node qa/phase24/staging_integration_test.mjs --dry-run  # preflight only, no network
 *
 * Exit codes: 0 = all pass; 2 = not configured (BLOCKED); 3 = production ref detected;
 *             4 = confirmation missing; 1 = one or more checks failed.
 */
'use strict';

const PROD_REF = 'llwhwovbxdqauymnzsss';
const dryRun = process.argv.includes('--dry-run');

function mask(v) {
  if (!v) return '(missing)';
  if (v.length <= 8) return '****';
  return v.slice(0, 4) + '****' + v.slice(-4);
}

function preflight() {
  const url = process.env.HP_SUPABASE_URL || '';
  const anon = process.env.HP_SUPABASE_ANON_KEY || '';
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const fnBase = process.env.NETLIFY_STAGING_URL || '';
  const confirmed = process.env.HP_STAGING_CONFIRMED || '';

  const problems = [];
  const placeholder = /REPLACE_WITH|CHANGEME|your-|xxx+/i;

  if (!url) problems.push('HP_SUPABASE_URL not set');
  else if (placeholder.test(url)) problems.push('HP_SUPABASE_URL is a placeholder');
  if (!anon) problems.push('HP_SUPABASE_ANON_KEY not set');
  else if (placeholder.test(anon)) problems.push('HP_SUPABASE_ANON_KEY is a placeholder');
  if (!service) problems.push('SUPABASE_SERVICE_ROLE_KEY not set');
  else if (placeholder.test(service)) problems.push('SUPABASE_SERVICE_ROLE_KEY is a placeholder');
  if (!fnBase) problems.push('NETLIFY_STAGING_URL not set');

  // Production-ref guard
  let host = '';
  try { host = new URL(url).hostname; } catch (_) { /* ignore */ }
  const isProd = host.startsWith(PROD_REF + '.') || url.includes(PROD_REF);
  if (isProd) {
    console.error('REFUSING TO RUN: HP_SUPABASE_URL points at the PRODUCTION project ref (' + PROD_REF + ').');
    process.exit(3);
  }

  // Key-type sanity (anon vs service_role are different JWTs)
  if (anon && service && anon === service) {
    problems.push('HP_SUPABASE_ANON_KEY equals SUPABASE_SERVICE_ROLE_KEY (likely wrong)');
  }

  console.log('=== Phase 24 Staging Integration Preflight ===');
  console.log('HP_SUPABASE_URL          : ' + (url ? host || '(set)' : '(missing)'));
  console.log('HP_SUPABASE_ANON_KEY     : ' + mask(anon));
  console.log('SUPABASE_SERVICE_ROLE_KEY: ' + mask(service));
  console.log('NETLIFY_STAGING_URL      : ' + (fnBase || '(missing)'));
  console.log('HP_STAGING_CONFIRMED     : ' + (confirmed || '(unset)'));
  console.log('Mode                     : ' + (dryRun ? 'DRY-RUN (no network)' : 'LIVE (read-only checks)'));

  if (problems.length) {
    console.error('\nBLOCKED — staging not configured:');
    for (const p of problems) console.error('  - ' + p);
    process.exit(2);
  }
  if (confirmed !== '1') {
    console.error('\nBLOCKED — set HP_STAGING_CONFIRMED=1 to acknowledge this is an isolated staging target.');
    process.exit(4);
  }
  console.log('\nPreflight OK — staging target is configured and not production.');
  return { url: url.replace(/\/$/, ''), anon, service, fnBase: fnBase.replace(/\/$/, '') };
}

async function main() {
  const cfg = preflight();
  if (dryRun) { console.log('\nDry-run: stopping before network checks.'); return; }

  const results = [];
  const rec = (name, pass, detail) => { results.push({ name, pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + name + ' :: ' + detail); };

  // 1. Auth settings reachable (public endpoint)
  try {
    const r = await fetch(cfg.url + '/auth/v1/settings', { headers: { apikey: cfg.anon } });
    rec('Auth settings reachable (200)', r.status === 200, 'status=' + r.status);
  } catch (e) { rec('Auth settings reachable (200)', false, 'THREW ' + e.message); }

  // 2. PostgREST root reachable
  try {
    const r = await fetch(cfg.url + '/rest/v1/', { headers: { apikey: cfg.anon } });
    rec('PostgREST root reachable (200/401)', r.status === 200 || r.status === 401, 'status=' + r.status);
  } catch (e) { rec('PostgREST root reachable (200/401)', false, 'THREW ' + e.message); }

  // 3. anon SELECT inquiries must be denied (RLS/grant) — 401/403
  try {
    const r = await fetch(cfg.url + '/rest/v1/inquiries?select=id&limit=1', { headers: { apikey: cfg.anon } });
    rec('anon SELECT inquiries denied (401/403)', r.status === 401 || r.status === 403, 'status=' + r.status);
  } catch (e) { rec('anon SELECT inquiries denied (401/403)', false, 'THREW ' + e.message); }

  // 4. anon INSERT inquiries must be denied. Payload is missing required customer_name/contact/
  //    description so it CANNOT create a row even if the grant were misconfigured.
  try {
    const r = await fetch(cfg.url + '/rest/v1/inquiries', {
      method: 'POST',
      headers: { apikey: cfg.anon, 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify({ privacy_accepted: true }),
    });
    const denied = r.status === 401 || r.status === 403;
    rec('anon INSERT inquiries denied (401/403) [no-write probe]', denied, 'status=' + r.status + (denied ? '' : ' REVIEW: grant may allow anon insert'));
  } catch (e) { rec('anon INSERT inquiries denied (401/403)', false, 'THREW ' + e.message); }

  // 5. Netlify function reachable; GET -> 405 (POST-only), no side effect
  if (cfg.fnBase) {
    try {
      const r = await fetch(cfg.fnBase + '/.netlify/functions/submit-inquiry', { method: 'GET' });
      rec('submit-inquiry reachable (GET -> 405)', r.status === 405, 'status=' + r.status);
    } catch (e) { rec('submit-inquiry reachable (GET -> 405)', false, 'THREW ' + e.message); }
  }

  const failed = results.filter(r => !r.pass).length;
  console.log('\n=== SUMMARY === PASS: ' + (results.length - failed) + '  FAIL: ' + failed + '  TOTAL: ' + results.length);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(e => { console.error('FATAL: ' + e.message); process.exit(1); });