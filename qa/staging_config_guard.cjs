#!/usr/bin/env node
/**
 * HP INTERIORS — Staging Config Guard (Phase 16.2).
 *
 * PURPOSE: Fail-closed validation of a STAGING configuration BEFORE any staging
 * deploy or migration. Verifies that staging env vars are present, well-formed,
 * correctly typed (publishable vs secret), and ISOLATED from the production
 * Supabase project. NEVER prints secret values. NEVER connects to any database.
 * NEVER writes, deploys, or sends anything.
 *
 * SAFE BY DEFAULT:
 *   - Reads config from process.env (or a --env-file <path> you pass).
 *   - Exits non-zero if anything is missing, malformed, or not isolated.
 *   - Refuses to pass if staging URL == production project ref.
 *   - Prints only masked key hints (type + last 4), never full secrets.
 *
 * USAGE:
 *   node qa/staging_config_guard.cjs                 # validates process.env
 *   node qa/staging_config_guard.cjs --env-file .env.staging   # validate a file
 *
 * EXIT: 0 = all checks pass (safe to proceed to owner provisioning steps);
 *       1 = one or more FAIL (do NOT proceed).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
// The known production project ref, read from the committed browser config.
// Used as the isolation anchor: staging MUST point at a DIFFERENT project.
function readProductionRef() {
  try {
    const cfg = fs.readFileSync(path.join(ROOT, 'js', 'supabase-config.js'), 'utf8');
    const m = cfg.match(/https:\/\/([a-z0-9]{20})\.supabase\.co/i);
    return m ? m[1] : null;
  } catch { return null; }
}
const PROD_REF = readProductionRef();

// --- arg parse (--env-file <path>) ---
let envFile = null;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--env-file' && process.argv[i + 1]) { envFile = process.argv[i + 1]; i++; }
}

// --- load env (file overrides process.env only for keys present in file) ---
function loadEnv() {
  const out = {};
  const keys = ['HP_SUPABASE_URL', 'HP_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'HP_SUPABASE_SCHEMA'];
  for (const k of keys) out[k] = process.env[k];
  if (envFile) {
    const p = path.isAbsolute(envFile) ? envFile : path.join(ROOT, envFile);
    if (!fs.existsSync(p)) { console.error('FATAL: --env-file not found: ' + p); process.exit(1); }
    const txt = fs.readFileSync(p, 'utf8');
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && keys.includes(m[1])) {
        let v = m[2];
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        out[m[1]] = v;
      }
    }
  }
  return out;
}

// --- key classification (never prints the key) ---
function classifyKey(k) {
  if (!k) return 'missing';
  if (/^sb_publishable_/.test(k)) return 'publishable';   // new anon-safe
  if (/^sb_secret_/.test(k)) return 'secret';             // new service-role
  // legacy JWT: header.payload.signature
  if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(k)) {
    try {
      const payload = JSON.parse(Buffer.from(k.split('.')[1], 'base64url' === 'base64url' ? 'base64url' : 'base64').toString('utf8'));
      const role = (payload && payload.role) || '';
      if (role === 'service_role') return 'service';
      if (role === 'anon') return 'anon';
      return 'jwt-unknown';
    } catch { return 'jwt-undecodable'; }
  }
  return 'unknown';
}
function mask(k) {
  if (!k) return '(empty)';
  const t = classifyKey(k);
  return t + ' …' + k.slice(-4);
}

const PLACEHOLDER = /REPLACE|YOUR[_-]|PLACEHOLDER|XXXX|CHANGEME|example\.com/i;
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || '' }); }

function main() {
  console.log('=== HP INTERIORS STAGING CONFIG GUARD ===');
  console.log('production project ref (anchor): ' + (PROD_REF ? PROD_REF + '.supabase.co' : 'NOT FOUND in js/supabase-config.js'));
  if (envFile) console.log('env source: --env-file ' + envFile);
  console.log('');

  const env = loadEnv();

  // 1. Required vars present + not placeholders
  for (const k of ['HP_SUPABASE_URL', 'HP_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
    const v = env[k];
    check(k + ' present', !!v && v.trim().length > 0, v ? '' : 'missing');
    check(k + ' not a placeholder', !!v && !PLACEHOLDER.test(v), (v && PLACEHOLDER.test(v)) ? 'looks like a placeholder' : '');
  }

  // 2. URL well-formed + isolation
  const url = env.HP_SUPABASE_URL || '';
  const urlMatch = url.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/i);
  check('HP_SUPABASE_URL is a valid https://<ref>.supabase.co URL', !!urlMatch, url ? 'malformed' : 'empty');
  if (urlMatch) {
    const ref = urlMatch[1];
    check('ISOLATION: staging project ref != production ref', ref !== PROD_REF,
      ref === PROD_REF ? ('STAGING POINTS AT PRODUCTION PROJECT ' + ref + ' — ABORT') : ('staging ref ' + ref + ' differs from prod ' + PROD_REF));
  }

  // 3. Anon key must be publishable/anon (browser-safe), NOT secret/service
  const anonType = classifyKey(env.HP_SUPABASE_ANON_KEY);
  check('HP_SUPABASE_ANON_KEY is publishable/anon (browser-safe)', anonType === 'publishable' || anonType === 'anon',
    'type=' + anonType + (anonType === 'service' || anonType === 'secret' ? ' — SERVICE KEY IN ANON VAR (SECURITY FAIL)' : ''));

  // 3b. Schema isolation (alternative-staging architecture): if a target schema is
  // declared, it must NOT be 'public' (staging must never target the production schema).
  const schema = (env.HP_SUPABASE_SCHEMA || '').trim();
  if (schema) {
    check('SCHEMA ISOLATION: HP_SUPABASE_SCHEMA != public', schema !== 'public',
      schema === 'public' ? 'STAGING TARGETS PUBLIC (PRODUCTION) SCHEMA — ABORT' : ('staging schema = ' + schema));
  } else {
    // No schema declared = default public via PostgREST. That is only safe when the
    // project ref is already isolated (separate project). If ref == production, require a non-public schema.
    const refIsolated = urlMatch && urlMatch[1] !== PROD_REF;
    if (urlMatch && !refIsolated) {
      check('SCHEMA ISOLATION: separate project OR non-public schema required',
        false, 'same project as production AND no HP_SUPABASE_SCHEMA set — would hit public. Set a staging schema or use a separate project.');
    }
  }

  // 4. Service-role key must be secret/service, NOT publishable/anon
  const svcType = classifyKey(env.SUPABASE_SERVICE_ROLE_KEY);
  check('SUPABASE_SERVICE_ROLE_KEY is secret/service-role', svcType === 'secret' || svcType === 'service',
    'type=' + svcType + (svcType === 'publishable' || svcType === 'anon' ? ' — ANON KEY IN SERVICE VAR (will break RLS-bypass ops)' : ''));

  // 5. Guard: staging anon != production anon (in case same project reused)
  // (informational only; primary isolation is the URL ref check above)

  // --- report ---
  console.log('KEY TYPES (masked, no secrets):');
  console.log('  HP_SUPABASE_ANON_KEY       = ' + mask(env.HP_SUPABASE_ANON_KEY));
  console.log('  SUPABASE_SERVICE_ROLE_KEY  = ' + mask(env.SUPABASE_SERVICE_ROLE_KEY));
  console.log('');
  let fail = 0;
  for (const r of results) {
    if (!r.ok) fail++;
    console.log('  ' + (r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  }
  console.log('');
  const total = results.length;
  console.log('=== SUMMARY: ' + (total - fail) + '/' + total + ' PASS, ' + fail + ' FAIL ===');
  if (fail > 0 || PROD_REF === null) {
    console.log('RESULT: FAIL — do NOT provision/deploy. Fix the items above.');
    process.exit(1);
  }
  console.log('RESULT: PASS — staging config is well-formed and isolated from production.');
  console.log('(This does NOT mean staging exists. Owner must still create the staging project/site.)');
  process.exit(0);
}

// Export for reuse by other scripts (e.g. the config generator).
module.exports = { classifyKey, readProductionRef, PROD_REF };

if (require.main === module) main();