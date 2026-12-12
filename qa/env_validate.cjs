#!/usr/bin/env node
/**
 * HP INTERIORS — Environment & Configuration Validator.
 * Checks that required env vars are present WITHOUT printing their values.
 * Also validates .gitignore coverage, secret exposure, and function/config sanity.
 *
 * Usage: node qa/env_validate.cjs
 * Reads process.env only; never echoes secret values.
 * Exit 0 = ok/blocked-as-expected, 1 = real problem.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0, blocked = 0;
const P = (n, d) => { pass++; console.log('  PASS ' + n + (d ? ' :: ' + d : '')); };
const F = (n, d) => { fail++; console.log('  FAIL ' + n + (d ? ' :: ' + d : '')); };
const B = (n, d) => { blocked++; console.log('  BLOCKED ' + n + (d ? ' :: ' + d : '')); };

console.log('=== HP INTERIORS ENV & CONFIG VALIDATION ===\n');

// --- 1. Required server env vars (presence only) ---
console.log('[1] Required server environment variables (presence only, values NOT shown)');
const required = ['HP_SUPABASE_URL', 'HP_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
for (const k of required) {
  const v = process.env[k];
  if (v && String(v).trim() && !String(v).includes('REPLACE')) P(k + ' present');
  else B(k + ' NOT set (owner must configure in Netlify UI)');
}

// --- 2. Secret detection (never print values) ---
console.log('\n[2] Secret exposure scan (tracked source)');
function gitGrep(pattern) {
  try {
    const out = cp.execSync('git grep -n -I -E ' + JSON.stringify(pattern) + ' -- "*.js" "*.html" "*.json" "*.toml"',
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim();
  } catch (e) { return ''; } // no matches = empty
}
const secretHits = gitGrep('sb_secret_|service_role.*eyJ|eyJ[A-Za-z0-9_-]{20,}');
if (!secretHits) P('no JWT/service-secret patterns in tracked source');
else F('possible secret in source (review)', secretHits.slice(0, 200));

// --- 3. .gitignore coverage ---
console.log('\n[3] .gitignore coverage');
const giPath = path.join(ROOT, '.gitignore');
const gi = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
for (const pat of ['.env', '.env.*', '*.key', '*.pem', 'node_modules/', '.netlify/']) {
  if (gi.includes(pat)) P('.gitignore covers ' + pat);
  else F('.gitignore missing ' + pat);
}
if (gi.includes('!.env.example')) P('.env.example allowed (placeholders)');
else console.log('  note .env.example not explicitly un-ignored');

// --- 4. Browser config uses publishable (public) key only ---
console.log('\n[4] Browser Supabase config key type');
const cfgPath = path.join(ROOT, 'js', 'supabase-config.js');
if (fs.existsSync(cfgPath)) {
  const cfg = fs.readFileSync(cfgPath, 'utf8');
  const keyMatch = cfg.match(/(sb_[a-z]+)_[A-Za-z0-9]+/);
  if (keyMatch) {
    const prefix = keyMatch[1];
    if (prefix === 'sb_publishable') P('browser key is sb_publishable (public-safe)');
    else if (prefix === 'sb_secret') F('browser key is sb_secret — MUST NOT be in frontend');
    else console.log('  note key prefix: ' + prefix);
  } else P('no sb_ key literal (uses placeholder or meta)');
  // ensure no service_role token in browser config
  if (/service_role|sb_secret_/i.test(cfg)) F('service/secret reference in browser config');
  else P('no service_role/secret reference in browser config');
} else {
  console.log('  note js/supabase-config.js not present');
}

// --- 5. Netlify config sanity ---
console.log('\n[5] Netlify configuration');
const tomlPath = path.join(ROOT, 'netlify.toml');
if (fs.existsSync(tomlPath)) {
  const toml = fs.readFileSync(tomlPath, 'utf8');
  if (/publish\s*=\s*"public"/.test(toml)) P('publish = "public"');
  else if (/publish\s*=\s*"\."/.test(toml)) P('publish = "." (legacy)');
  else F('publish not set');
  if (/functions\s*=\s*"netlify\/functions"/.test(toml)) P('functions dir set'); else F('functions dir not set');
  for (const h of ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy']) {
    if (toml.includes(h)) P('security header ' + h); else F('missing security header ' + h);
  }
} else F('netlify.toml missing');

// --- 6. Functions present & syntactically valid ---
console.log('\n[6] Netlify functions');
const fdir = path.join(ROOT, 'netlify', 'functions');
if (fs.existsSync(fdir)) {
  const fns = fs.readdirSync(fdir).filter(f => f.endsWith('.js'));
  for (const fn of ['admin-api.js', 'submit-inquiry.js']) {
    if (fns.includes(fn)) P('function present ' + fn); else F('missing function ' + fn);
  }
  // stray .bak / non-.js clutter
  const clutter = fs.readdirSync(fdir).filter(f => !f.endsWith('.js'));
  if (clutter.length === 0) P('no stray non-.js files in functions dir');
  else console.log('  note non-js files in functions dir: ' + clutter.join(', '));
} else F('functions dir missing');

// --- 7. package.json / lockfile ---
console.log('\n[7] Dependencies');
const pj = path.join(ROOT, 'package.json');
if (fs.existsSync(pj)) {
  const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
  if (p.dependencies && p.dependencies['@supabase/supabase-js']) P('@supabase/supabase-js dependency present');
  else F('missing @supabase/supabase-js dependency');
  if (fs.existsSync(path.join(ROOT, 'package-lock.json'))) P('package-lock.json present');
  else F('package-lock.json missing');
} else F('package.json missing');

// --- Summary ---
console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail + '  BLOCKED: ' + blocked);
if (fail > 0) { console.log('RESULT: FAIL'); process.exit(1); }
console.log('RESULT: PASS' + (blocked > 0 ? ' (' + blocked + ' item(s) BLOCKED on owner config — expected)' : ''));
process.exit(0);