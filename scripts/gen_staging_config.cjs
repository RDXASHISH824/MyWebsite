#!/usr/bin/env node
/**
 * HP INTERIORS — Staging Supabase config generator (Phase 16.2).
 *
 * PURPOSE: Generate a STAGING-pointed `public/js/supabase-config.js` from staging env vars,
 * so a separate staging Netlify site (publishing `public/`) serves the browser a staging project —
 * while the committed production config is never touched in git.
 *
 * SAFE BY DEFAULT (fail-closed):
 *   - DRY-RUN unless BOTH --write AND --confirm-staging-is-separate-site are passed.
 *   - Refuses if required staging env vars are missing/placeholder.
 *   - Refuses if HP_SUPABASE_ANON_KEY is a secret/service key.
 *   - Refuses if the staging project ref == the production project ref (isolation).
 *   - Never prints the service-role key.
 *   - Does NOT connect to any database, deploy, migrate, or email.
 *
 * USAGE:
 *   node scripts/gen_staging_config.cjs --env-file .env.staging            # dry-run preview
 *   node scripts/gen_staging_config.cjs --env-file .env.staging --write \
 *        --confirm-staging-is-separate-site                                 # write (staging build only)
 *
 * In a staging Netlify build, set HP_SUPABASE_URL / HP_SUPABASE_ANON_KEY in the
 * staging site's env and run with --write --confirm-staging-is-separate-site.
 * The written file lives only in the ephemeral deploy artifact — do NOT commit it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const guard = require('../qa/staging_config_guard.cjs');

const ROOT = path.resolve(__dirname, '..');
const PLACEHOLDER = /REPLACE|YOUR[_-]|PLACEHOLDER|XXXX|CHANGEME|example\.com/i;

function parseArgs() {
  const a = { envFile: null, write: false, confirm: false, out: 'public/js/supabase-config.js', outExplicit: false };
  for (let i = 2; i < process.argv.length; i++) {
    const t = process.argv[i];
    if (t === '--env-file' && process.argv[i + 1]) { a.envFile = process.argv[++i]; }
    else if (t === '--write') a.write = true;
    else if (t === '--confirm-staging-is-separate-site') a.confirm = true;
    else if (t === '--out' && process.argv[i + 1]) { a.out = process.argv[++i]; a.outExplicit = true; }
  }
  return a;
}

function loadEnv(envFile) {
  const out = {};
  for (const k of ['HP_SUPABASE_URL', 'HP_SUPABASE_ANON_KEY']) out[k] = process.env[k];
  if (envFile) {
    const p = path.isAbsolute(envFile) ? envFile : path.join(ROOT, envFile);
    if (!fs.existsSync(p)) { console.error('FATAL: --env-file not found: ' + p); process.exit(1); }
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && (m[1] === 'HP_SUPABASE_URL' || m[1] === 'HP_SUPABASE_ANON_KEY')) {
        let v = m[2];
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        out[m[1]] = v;
      }
    }
  }
  return out;
}

function fail(msg) { console.error('REFUSED: ' + msg); process.exit(1); }

function main() {
  const args = parseArgs();
  const env = loadEnv(args.envFile);
  const url = (env.HP_SUPABASE_URL || '').trim();
  const anon = (env.HP_SUPABASE_ANON_KEY || '').trim();

  console.log('=== HP INTERIORS STAGING CONFIG GENERATOR ===');
  console.log('mode: ' + (args.write && args.confirm ? 'WRITE' : 'DRY-RUN (preview only)'));
  console.log('out : ' + args.out);
  console.log('');

  // Fail-closed validations
  if (!url || !anon) fail('HP_SUPABASE_URL and HP_SUPABASE_ANON_KEY are required (from env or --env-file).');
  if (PLACEHOLDER.test(url) || PLACEHOLDER.test(anon)) fail('config still contains REPLACE/placeholder values.');
  const urlMatch = url.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/i);
  if (!urlMatch) fail('HP_SUPABASE_URL is not a valid https://<ref>.supabase.co URL.');
  const anonType = guard.classifyKey(anon);
  if (anonType !== 'publishable' && anonType !== 'anon') {
    fail('HP_SUPABASE_ANON_KEY must be a publishable/anon key, got type=' + anonType + '.');
  }
  if (guard.PROD_REF && urlMatch[1] === guard.PROD_REF) {
    fail('ISOLATION VIOLATION: staging ref ' + urlMatch[1] + ' equals the production ref. Refusing to generate.');
  }

  const body =
    '// AUTO-GENERATED for STAGING by scripts/gen_staging_config.cjs.\n' +
    '// DO NOT COMMIT. Staging build artifact only.\n' +
    'window.HP_SUPABASE_CONFIG = {\n' +
    "  url: '" + url + "',\n" +
    "  anonKey: '" + anon + "'\n" +
    '};\n';

  console.log('--- generated js/supabase-config.js (preview) ---');
  console.log(body);
  console.log('staging ref: ' + urlMatch[1] + '  (production ref: ' + guard.PROD_REF + ') — isolated ✔');
  console.log('anon key type: ' + anonType + ' (browser-safe)');

  if (!(args.write && args.confirm)) {
    console.log('\nDRY-RUN: nothing written. Re-run with --write --confirm-staging-is-separate-site to write.');
    console.log('(Only do this inside a staging build, never on the production branch.)');
    process.exit(0);
  }

  const outPath = path.isAbsolute(args.out) ? args.out : path.join(ROOT, args.out);
  const publishedConfigPath = path.join(ROOT, 'public', 'js', 'supabase-config.js');
  const rootConfigPath = path.join(ROOT, 'js', 'supabase-config.js');
  if (path.resolve(outPath) === path.resolve(rootConfigPath) && guard.PROD_REF) {
    try {
      const pubCfg = fs.readFileSync(publishedConfigPath, 'utf8');
      if (pubCfg.includes(guard.PROD_REF)) {
        fail('ISOLATION VIOLATION: --out targets root js/supabase-config.js while published public/js/supabase-config.js still points at production (' + guard.PROD_REF + '). Target public/js/supabase-config.js (default) instead.');
      }
    } catch {}
  }
  fs.writeFileSync(outPath, body, 'utf8');
  console.log('\nWROTE: ' + outPath);
  console.log('WARNING: This file now points at STAGING. Do NOT commit it to the production branch.');
  console.log('In a Netlify staging build this file is an ephemeral deploy artifact — correct.');
  process.exit(0);
}

main();