// HP INTERIORS — Phase 23 Isolated Backend Testing Harness
// Engine: PGlite (in-process PostgreSQL WASM). No Docker, no network DB, no production access.
// Applies supabase/migrations 000001..000007 to a FRESH in-memory DB, then verifies
// schema, RLS, grants, functions, triggers, and runs functional/negative security tests.
//
// ISOLATION: PGlite.create() spins up a brand-new in-memory Postgres per run. There is
// NO connection string, NO host, NO external socket. See isolation notes in the report.
//
// COMPATIBILITY SHIM (harness-only, does NOT modify migrations):
//   - PGlite does not bundle the `pgcrypto` extension. Migration 000001 line 4 is
//     `create extension if not exists pgcrypto;`. This single statement is skipped.
//     `gen_random_uuid()` is a CORE function since PostgreSQL 13, so no functionality is lost.
//     The skip is recorded per-migration and in the summary.
//   - Supabase defaults that are NOT in the migrations are added in SETUP to mirror a real
//     Supabase project: roles anon/authenticated/service_role, auth schema + auth.users +
//     auth.uid(), and default `usage` grants. These are harness setup, not migration edits.

import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const RESULTS_DIR = path.join(__dirname, 'results');
const RESULTS_JSON = path.join(RESULTS_DIR, 'phase23_results.json');

// ---------------- result recording ----------------
const records = [];
function T(section, name, objective, fn) {
  // fn returns { pass, expected, actual, detail }
  return (async () => {
    let r;
    try {
      r = await fn();
    } catch (e) {
      r = { pass: false, expected: '(no error)', actual: 'THREW: ' + e.message, detail: e.code ? 'code=' + e.code : '' };
    }
    const rec = {
      section, name, objective,
      pass: !!r.pass,
      expected: r.expected ?? '', actual: r.actual ?? '', detail: r.detail ?? '',
    };
    records.push(rec);
    console.log((rec.pass ? 'PASS ' : 'FAIL ') + '[' + section + '] ' + name +
      (rec.pass ? '' : ' :: expected=' + rec.expected + ' | actual=' + rec.actual + (rec.detail ? ' | ' + rec.detail : '')));
    return rec;
  })();
}

// ---------------- SQL splitter (handles --, /* */, '', $tag$) ----------------
function splitSql(sql) {
  const stmts = [];
  let cur = '', i = 0; const n = sql.length;
  while (i < n) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; continue; }
    if (c === '/' && sql[i + 1] === '*') { i += 2; while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'") { cur += c; i++; while (i < n) { if (sql[i] === "'") { if (sql[i + 1] === "'") { cur += "''"; i += 2; continue; } cur += "'"; i++; break; } cur += sql[i]; i++; } continue; }
    if (c === '$') { const m = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/); if (m) { const tag = m[0]; cur += tag; i += tag.length; while (i < n) { if (sql.slice(i, i + tag.length) === tag) { cur += tag; i += tag.length; break; } cur += sql[i]; i++; } continue; } }
    if (c === ';') { if (cur.trim()) stmts.push(cur.trim()); cur = ''; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) stmts.push(cur.trim());
  return stmts;
}

// ---------------- boot ----------------
const db = await PGlite.create();
const pgVer = (await db.query('select version() as v')).rows[0].v;
console.log('Engine: ' + pgVer.split(' on ')[0]);

// ---------------- SETUP (Supabase-default mirror; harness-only) ----------------
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create or replace function auth.uid() returns uuid
  language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated;
`);
await T('Setup', 'Supabase-default roles + auth schema + auth.uid()', 'Establish isolated role/auth baseline mirroring Supabase defaults', async () => {
  const r = await db.query("select count(*)::int as c from pg_roles where rolname in ('anon','authenticated','service_role')");
  return { pass: r.rows[0].c === 3, expected: '3 roles', actual: r.rows[0].c + ' roles' };
});

// ---------------- MIGRATIONS ----------------
const migrations = fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort();
console.log('\nMigrations: ' + migrations.join(', '));
const migrationResults = [];
let pgcryptoSkipped = 0;

for (const file of migrations) {
  const order = migrationResults.length + 1;
  const sql = fs.readFileSync(path.join(MIG_DIR, file), 'utf8');
  const stmts = splitSql(sql);
  let ok = 0, fail = 0, skip = 0; const errs = [];
  for (const st of stmts) {
    if (/^create\s+extension/i.test(st) && /pgcrypto/i.test(st)) { skip++; pgcryptoSkipped++; continue; }
    try { await db.exec(st); ok++; } catch (e) { fail++; errs.push(st.slice(0, 100).replace(/\s+/g, ' ') + ' :: ' + e.message); }
  }
  migrationResults.push({ order, file, stmts: stmts.length, ok, fail, skip, errs, pass: fail === 0 });
  console.log((fail === 0 ? 'PASS ' : 'FAIL ') + '[Migrate] ' + order + '. ' + file + ' :: stmts=' + stmts.length + ' ok=' + ok + (skip ? ' skip=' + skip : '') + (fail ? ' FAIL=' + fail : ''));
}

// service_role broad table access (Supabase default for server-side)
await db.exec(`grant all on all tables in schema public to service_role; grant all on all sequences in schema public to service_role;`);

// ---------------- helpers ----------------
async function asRole(role, claimSub, fn) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${claimSub || ''}', false)`);
  if (role) await db.exec(`set role ${role}`);
  try { return await fn(); }
  finally { if (role) await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub','',false)`); }
}
async function q(sql, params) { const r = await db.query(sql, params); return r.rows; }
async function q1(sql, params) { const r = await db.query(sql, params); return r.rows[0]; }
function parseJson(v) { return typeof v === 'string' ? JSON.parse(v) : v; }

// synthetic identities
const U_A = '11111111-1111-1111-1111-111111111111';
const U_B = '22222222-2222-2222-2222-222222222222';
const U_ADMIN = '33333333-3333-3333-3333-333333333333';

// ---------------- SCHEMA VERIFICATION ----------------
await T('Schema', 'expected tables exist', 'Verify all 8 expected tables created', async () => {
  const rows = await q(`select table_name from information_schema.tables where table_schema='public'`);
  const names = rows.map(r => r.table_name);
  const expected = ['admin_users','profiles','favourites','saved_designs','inquiries','inquiry_notes','admin_activity_log','rate_limits'];
  const missing = expected.filter(t => !names.includes(t));
  return { pass: missing.length === 0, expected: 'all 8 present', actual: missing.length ? 'missing: ' + missing.join(',') : 'all present' };
});

await T('Schema', 'no unexpected public tables', 'Ensure migration did not create extra tables', async () => {
  const rows = await q(`select table_name from information_schema.tables where table_schema='public'`);
  const names = rows.map(r => r.table_name);
  const allowed = ['admin_users','profiles','favourites','saved_designs','inquiries','inquiry_notes','admin_activity_log','rate_limits'];
  const extra = names.filter(t => !allowed.includes(t));
  return { pass: extra.length === 0, expected: 'none', actual: extra.length ? extra.join(',') : 'none' };
});

await T('Schema', 'inquiries columns/types/defaults', 'Verify inquiries column definitions match 000001', async () => {
  const rows = await q(`select column_name, data_type, is_nullable, column_default
    from information_schema.columns where table_schema='public' and table_name='inquiries' order by ordinal_position`);
  const byName = Object.fromEntries(rows.map(r => [r.column_name, r]));
  const checks = [
    ['id', 'uuid', 'NO'],
    ['user_id', 'uuid', 'YES'],
    ['customer_name', 'text', 'NO'],
    ['contact', 'text', 'NO'],
    ['preferred_contact', 'text', 'NO'],
    ['description', 'text', 'NO'],
    ['saved_design_id', 'uuid', 'YES'],
    ['status', 'text', 'NO'],
    ['privacy_accepted', 'boolean', 'NO'],
    ['client_submission_id', 'text', 'YES'],
    ['created_at', 'timestamp with time zone', 'NO'],
  ];
  const bad = checks.filter(([c, dt, nul]) => !byName[c] || byName[c].data_type !== dt || byName[c].is_nullable !== nul)
    .map(([c]) => c + '=' + (byName[c] ? byName[c].data_type + '/' + byName[c].is_nullable : 'MISSING'));
  return { pass: bad.length === 0, expected: '11 columns match', actual: bad.length ? bad.join(',') : 'match' };
});

await T('Schema', 'inquiries.status widened (000002)', 'Verify widened status check constraint', async () => {
  const r = await q1(`select pg_get_constraintdef(oid) as def from pg_constraint where conrelid='public.inquiries'::regclass and conname='inquiries_status_check'`);
  const def = r?.def || '';
  return { pass: /reviewing/.test(def) && /quotation_sent/.test(def) && /completed/.test(def), expected: 'widened set', actual: def.replace(/\s+/g, ' ').slice(0, 160) };
});

await T('Schema', 'indexes present', 'Verify expected indexes on inquiries', async () => {
  const rows = await q(`select indexname from pg_indexes where schemaname='public' and tablename='inquiries'`);
  const names = rows.map(r => r.indexname);
  const need = ['inquiries_user_idx','inquiries_created_idx'];
  const hasUnique = names.some(n => n.includes('client_submission'));
  const missing = need.filter(n => !names.includes(n));
  return { pass: missing.length === 0 && hasUnique, expected: 'user/created/unique', actual: (missing.length ? 'missing ' + missing : 'ok') + (hasUnique ? '' : ' NO unique') };
});

await T('Schema', 'primary/foreign/unique/check constraints', 'Verify key constraints exist', async () => {
  const rows = await q(`select conname, contype from pg_constraint where conrelid in ('public.inquiries'::regclass,'public.saved_designs'::regclass) order by conname`);
  const names = rows.map(r => r.conname);
  const need = ['inquiries_pkey','saved_designs_pkey','inquiries_saved_design_id_fkey','inquiries_status_check'];
  const missing = need.filter(n => !names.includes(n));
  return { pass: missing.length === 0, expected: 'pkey+fkey+check', actual: missing.length ? 'missing ' + missing.join(',') : 'present' };
});

// ---------------- FUNCTIONS + SECURITY PROPERTIES ----------------
const expectedFns = ['is_admin','set_updated_at','handle_new_user','hp_rate_limit','hp_owns_saved_design','hp_enforce_inquiry_saved_design'];
await T('Functions', 'all functions exist', 'Verify 6 public functions created', async () => {
  const rows = await q(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`);
  const names = rows.map(r => r.proname);
  const missing = expectedFns.filter(f => !names.includes(f));
  return { pass: missing.length === 0, expected: '6 functions', actual: missing.length ? 'missing ' + missing.join(',') : 'all present' };
});

await T('Functions', 'security-definer + search_path properties', 'Verify security properties of key functions', async () => {
  const rows = await q(`select p.proname, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`);
  const byName = Object.fromEntries(rows.map(r => [r.proname, r]));
  const checks = [];
  // security definer expected
  for (const f of ['is_admin','hp_rate_limit','hp_owns_saved_design','hp_enforce_inquiry_saved_design','handle_new_user']) {
    checks.push([f + ' security definer', byName[f]?.prosecdef === true]);
  }
  // empty search_path expected where declared
  for (const f of ['is_admin','hp_rate_limit','hp_owns_saved_design','hp_enforce_inquiry_saved_design']) {
    const cfg = byName[f]?.proconfig || [];
    checks.push([f + ' search_path=\'\'', cfg.some(c => /^search_path=/.test(c) && /(^search_path=$|search_path=''|"")/.test(c)) || cfg.some(c => c === 'search_path=')]);
  }
  const bad = checks.filter(([, ok]) => !ok).map(([n]) => n);
  return { pass: bad.length === 0, expected: 'definer + empty search_path', actual: bad.length ? 'bad: ' + bad.join(',') : 'ok' };
});

// ---------------- TRIGGERS (all schemas) ----------------
await T('Triggers', 'expected triggers exist', 'Verify 4 triggers across public + auth', async () => {
  const rows = await q(`select c.relname as tbl, t.tgname, n.nspname as schema
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where not t.tgisinternal`);
  const set = rows.map(r => r.schema + '.' + r.tbl + '.' + r.tgname);
  const need = [
    'public.profiles.profiles_updated_at',
    'public.saved_designs.saved_designs_updated_at',
    'auth.users.on_auth_user_created',
    'public.inquiries.inquiries_enforce_saved_design',
  ];
  const missing = need.filter(n => !set.includes(n));
  return { pass: missing.length === 0, expected: '4 triggers', actual: missing.length ? 'missing ' + missing.join(',') : 'all present', detail: set.join(' | ') };
});

// ---------------- RLS ENABLEMENT + POLICIES ----------------
await T('RLS', 'RLS enabled on all 8 tables', 'Verify row level security enabled', async () => {
  const rows = await q(`select c.relname as tbl, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`);
  const notRls = rows.filter(r => !r.rls).map(r => r.tbl);
  return { pass: rows.length >= 8 && notRls.length === 0, expected: '8 RLS tables', actual: rows.length + ' tables, not-rls: ' + (notRls.join(',') || 'none') };
});

await T('RLS', 'inquiries policies reflect 000007 lockdown', 'After 000007: insert policy dropped; select_own + admin_select remain', async () => {
  const rows = await q(`select policyname from pg_policies where schemaname='public' and tablename='inquiries'`);
  const names = rows.map(r => r.policyname);
  const insertPresent = names.includes('inquiries_insert_guest_or_self');
  const selectPresent = names.includes('inquiries_select_own');
  const adminPresent = names.includes('inquiries_admin_select');
  return {
    pass: !insertPresent && selectPresent && adminPresent,
    expected: 'no insert policy; select_own + admin_select present',
    actual: 'insert=' + insertPresent + ' select_own=' + selectPresent + ' admin_select=' + adminPresent + ' [' + names.join(',') + ']',
  };
});

// ---------------- GRANTS / REVOKES ----------------
async function hasPriv(role, table, priv) {
  const r = await q1(`select has_table_privilege($1,$2,$3) as x`, [role, table, priv]);
  return r.x === true;
}
await T('Grants', 'anon CANNOT insert inquiries', '000007 revoked INSERT from anon', async () => ({ pass: !(await hasPriv('anon','public.inquiries','INSERT')), expected: 'denied', actual: String(await hasPriv('anon','public.inquiries','INSERT')) }));
await T('Grants', 'authenticated CANNOT insert inquiries', '000007 revoked INSERT from authenticated', async () => ({ pass: !(await hasPriv('authenticated','public.inquiries','INSERT')), expected: 'denied', actual: String(await hasPriv('authenticated','public.inquiries','INSERT')) }));
await T('Grants', 'authenticated CAN select inquiries', 'customer history select preserved', async () => ({ pass: await hasPriv('authenticated','public.inquiries','SELECT'), expected: 'allowed', actual: String(await hasPriv('authenticated','public.inquiries','SELECT')) }));
await T('Grants', 'anon CANNOT select rate_limits', 'rate_limits service-role only', async () => ({ pass: !(await hasPriv('anon','public.rate_limits','SELECT')), expected: 'denied', actual: String(await hasPriv('anon','public.rate_limits','SELECT')) }));
await T('Grants', 'authenticated CANNOT select rate_limits', 'rate_limits service-role only', async () => ({ pass: !(await hasPriv('authenticated','public.rate_limits','SELECT')), expected: 'denied', actual: String(await hasPriv('authenticated','public.rate_limits','SELECT')) }));
await T('Grants', 'anon CANNOT select admin_users', 'admin allowlist not public', async () => ({ pass: !(await hasPriv('anon','public.admin_users','SELECT')), expected: 'denied', actual: String(await hasPriv('anon','public.admin_users','SELECT')) }));

await T('Grants', 'service_role can execute hp_rate_limit', 'RPC granted to service_role only', async () => {
  const r = await q1(`select has_function_privilege('service_role','public.hp_rate_limit(text,integer,integer)','EXECUTE') as x`);
  return { pass: r.x === true, expected: 'allowed', actual: String(r.x) };
});
await T('Grants', 'anon CANNOT execute hp_rate_limit', 'RPC revoked from anon', async () => {
  const r = await q1(`select has_function_privilege('anon','public.hp_rate_limit(text,integer,integer)','EXECUTE') as x`);
  return { pass: r.x === false, expected: 'denied', actual: String(r.x) };
});
await T('Grants', 'authenticated CANNOT execute hp_rate_limit', 'RPC revoked from authenticated', async () => {
  const r = await q1(`select has_function_privilege('authenticated','public.hp_rate_limit(text,integer,integer)','EXECUTE') as x`);
  return { pass: r.x === false, expected: 'denied', actual: String(r.x) };
});

// ---------------- SEED DATA (service_role) ----------------
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values
  ('${U_A}','a@example.test','{"full_name":"Alice"}'::jsonb),
  ('${U_B}','b@example.test','{"full_name":"Bob"}'::jsonb),
  ('${U_ADMIN}','admin@example.test','{"full_name":"Admin"}'::jsonb);`);
await db.exec(`insert into public.admin_users(user_id,email) values ('${U_ADMIN}','admin@example.test');`);
const dA = (await q1(`insert into public.saved_designs(user_id,design_name,furniture_model_id) values ('${U_A}','A design','sofa') returning id`)).id;
const dB = (await q1(`insert into public.saved_designs(user_id,design_name,furniture_model_id) values ('${U_B}','B design','sofa') returning id`)).id;
const inqA = (await q1(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,source,client_submission_id) values ('${U_A}','Alice','a@x.test','email','alice inquiry body',true,'seed','seed-A') returning id`)).id;
await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,source,client_submission_id) values ('${U_B}','Bob','b@x.test','email','bob inquiry body',true,'seed','seed-B');`);
await db.exec(`insert into public.favourites(user_id,product_id,product_name,category) values ('${U_A}','sofa','Luxury Sofa','seating');`);

// ---------------- FUNCTIONAL: handle_new_user trigger ----------------
await T('Trigger', 'handle_new_user creates profile on signup', 'Insert into auth.users -> profile row', async () => {
  const r = await q1(`select count(*)::int as c from public.profiles`);
  return { pass: r.c === 3, expected: '3 profiles', actual: r.c + ' profiles' };
});

// ---------------- FUNCTIONAL: inquiry insert security ----------------
await T('InquirySec', 'anon direct INSERT denied', ' anon cannot insert (grant revoked 000007)', async () => {
  let denied = false, msg = '';
  await asRole('anon', null, async () => {
    try { await db.exec(`insert into public.inquiries(customer_name,contact,preferred_contact,description,privacy_accepted) values ('Guest','g@x.test','email','guest body',true);`); }
    catch (e) { denied = true; msg = e.message; }
  });
  return { pass: denied, expected: 'permission denied', actual: denied ? msg : 'INSERT SUCCEEDED (vulnerable)' };
});

await T('InquirySec', 'authenticated direct INSERT denied', 'auth user cannot insert directly (000007)', async () => {
  let denied = false, msg = '';
  await asRole('authenticated', U_A, async () => {
    try { await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted) values ('${U_A}','Alice','a@x.test','email','body',true);`); }
    catch (e) { denied = true; msg = e.message; }
  });
  return { pass: denied, expected: 'permission denied', actual: denied ? msg : 'INSERT SUCCEEDED (vulnerable)' };
});

await T('InquirySec', 'anon spoofed user_id INSERT denied', 'anon cannot spoof user_id (grant revoked)', async () => {
  let denied = false, msg = '';
  await asRole('anon', null, async () => {
    try { await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted) values ('${U_A}','Mallory','m@x.test','email','spoof body',true);`); }
    catch (e) { denied = true; msg = e.message; }
  });
  return { pass: denied, expected: 'permission denied', actual: denied ? msg : 'INSERT SUCCEEDED (spoof possible)' };
});

await T('InquirySec', 'service_role guest INSERT succeeds', 'server-side path inserts guest inquiry', async () => {
  try {
    const r = await q1(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,source,client_submission_id) values (null,'Guest','g@x.test','email','guest inquiry body',true,'netlify-function','csub-guest') returning id`);
    return { pass: !!r.id, expected: 'row inserted', actual: r.id ? 'id returned' : 'no id' };
  } catch (e) { return { pass: false, expected: 'row inserted', actual: 'THREW ' + e.message }; }
});

await T('InquirySec', 'service_role invalid status rejected', 'status check constraint enforced', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(customer_name,contact,preferred_contact,description,privacy_accepted,status) values ('X','x@x.test','email','body text',true,'bogus_status');`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected, expected: 'check violation', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

await T('InquirySec', 'service_role missing required field rejected', 'not-null constraint enforced', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(customer_name,contact,preferred_contact,description,privacy_accepted) values (null,'x@x.test','email','body text',true);`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected, expected: 'not-null violation', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

await T('InquirySec', 'duplicate client_submission_id rejected', 'unique idempotency index enforced', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(customer_name,contact,preferred_contact,description,privacy_accepted,client_submission_id) values ('Dup','d@x.test','email','dup body',true,'csub-guest');`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected, expected: 'unique violation', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

// ---------------- FUNCTIONAL: ownership enforcement ----------------
await T('Ownership', 'owner referencing own saved_design succeeds', 'positive ownership case', async () => {
  try {
    await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,saved_design_id,client_submission_id) values ('${U_A}','Alice','a@x.test','email','body text',true,'${dA}','csub-owner');`);
    return { pass: true, expected: 'insert ok', actual: 'insert ok' };
  } catch (e) { return { pass: false, expected: 'insert ok', actual: 'THREW ' + e.message }; }
});

await T('Ownership', 'non-owner saved_design reference rejected (42501)', 'DB-enforced ownership invariant', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,saved_design_id) values ('${U_A}','Alice','a@x.test','email','body text',true,'${dB}');`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected && code === '42501', expected: '42501', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

await T('Ownership', 'guest referencing saved_design rejected (42501)', 'guests cannot reference designs', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,saved_design_id) values (null,'Guest','g@x.test','email','body text',true,'${dA}');`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected && code === '42501', expected: '42501', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

await T('Ownership', 'non-existent saved_design rejected (42501)', 'no existence leak; fail closed', async () => {
  let rejected = false, code = '';
  try { await db.exec(`insert into public.inquiries(user_id,customer_name,contact,preferred_contact,description,privacy_accepted,saved_design_id) values ('${U_A}','Alice','a@x.test','email','body text',true,'99999999-9999-9999-9999-999999999999');`); }
  catch (e) { rejected = true; code = e.code || e.message; }
  return { pass: rejected && code === '42501', expected: '42501', actual: rejected ? code : 'INSERT SUCCEEDED' };
});

// ---------------- FUNCTIONAL: RLS isolation ----------------
await T('RLS', 'auth user sees only own inquiries', 'RLS select isolation', async () => {
  return asRole('authenticated', U_A, async () => {
    const rows = await q(`select user_id from public.inquiries`);
    const onlyA = rows.length > 0 && rows.every(r => r.user_id === U_A);
    return { pass: onlyA, expected: 'only U_A rows', actual: rows.length + ' rows, distinct=' + [...new Set(rows.map(r => r.user_id))].join(',') };
  });
});

await T('RLS', 'auth user sees only own profile', 'RLS select isolation', async () => {
  return asRole('authenticated', U_A, async () => {
    const rows = await q(`select id from public.profiles`);
    return { pass: rows.length === 1 && rows[0].id === U_A, expected: '1 own profile', actual: rows.length + ' rows' };
  });
});

await T('RLS', 'auth user sees only own saved_designs', 'RLS select isolation', async () => {
  return asRole('authenticated', U_A, async () => {
    const rows = await q(`select user_id from public.saved_designs`);
    return { pass: rows.every(r => r.user_id === U_A), expected: 'only U_A', actual: rows.map(r => r.user_id).join(',') };
  });
});

await T('RLS', 'auth user sees only own favourites', 'RLS select isolation', async () => {
  return asRole('authenticated', U_A, async () => {
    const rows = await q(`select user_id from public.favourites`);
    return { pass: rows.every(r => r.user_id === U_A), expected: 'only U_A', actual: rows.map(r => r.user_id).join(',') };
  });
});

await T('RLS', 'auth user CANNOT read admin_users', 'admin allowlist protected at grant level', async () => {
  let denied = false, msg = '';
  await asRole('authenticated', U_ADMIN, async () => {
    try { await q(`select * from public.admin_users`); } catch (e) { denied = true; msg = e.message; }
  });
  return { pass: denied, expected: 'permission denied', actual: denied ? msg : 'ROWS RETURNED (leak)' };
});

await T('RLS', 'service_role CAN read admin_users', 'server-side admin access (bypassrls)', async () => {
  try { const rows = await q(`select count(*)::int as c from public.admin_users`); return { pass: rows[0].c >= 1, expected: '>=1', actual: rows[0].c }; }
  catch (e) { return { pass: false, expected: '>=1', actual: 'THREW ' + e.message }; }
});

// ---------------- FUNCTIONAL: is_admin ----------------
await T('Functions', 'is_admin(admin)=true', 'admin identification', async () => {
  const r = await q1(`select public.is_admin('${U_ADMIN}'::uuid) as x`);
  return { pass: r.x === true, expected: 'true', actual: String(r.x) };
});
await T('Functions', 'is_admin(non-admin)=false', 'non-admin not privileged', async () => {
  const r = await q1(`select public.is_admin('${U_A}'::uuid) as x`);
  return { pass: r.x === false, expected: 'false', actual: String(r.x) };
});

// ---------------- FUNCTIONAL: inquiry_notes admin-only ----------------
await T('Admin', 'non-admin cannot insert inquiry_notes', 'RLS admin-only insert', async () => {
  let denied = false, msg = '';
  await asRole('authenticated', U_A, async () => {
    try { await db.exec(`insert into public.inquiry_notes(inquiry_id,admin_user_id,note) values ('${inqA}','${U_A}','sneaky note');`); }
    catch (e) { denied = true; msg = e.message; }
  });
  return { pass: denied, expected: 'RLS violation', actual: denied ? msg : 'INSERT SUCCEEDED' };
});

await T('Admin', 'admin can insert inquiry_notes', 'admin workflow allowed', async () => {
  try { await asRole('authenticated', U_ADMIN, async () => { await db.exec(`insert into public.inquiry_notes(inquiry_id,admin_user_id,note) values ('${inqA}','${U_ADMIN}','admin note');`); }); return { pass: true, expected: 'insert ok', actual: 'insert ok' }; }
  catch (e) { return { pass: false, expected: 'insert ok', actual: 'THREW ' + e.message }; }
});

// ---------------- FUNCTIONAL: rate limiting ----------------
await T('RateLimit', '5 allowed then 429-equivalent', 'fixed window limit=5', async () => {
  return asRole('service_role', null, async () => {
    const key = 'inquiry:rl1:' + Date.now();
    let allowed = 0, denied = 0, lastRetry = null;
    for (let i = 0; i < 7; i++) {
      const j = parseJson((await q1(`select public.hp_rate_limit($1,5,600) as j`, [key])).j);
      if (j.ok) allowed++; else { denied++; lastRetry = j.retryAfterSec; }
    }
    return { pass: allowed === 5 && denied === 2, expected: '5 ok / 2 deny', actual: allowed + ' ok / ' + denied + ' deny', detail: 'retryAfterSec=' + lastRetry };
  });
});

await T('RateLimit', 'boundary: request limit+1 denied', 'off-by-one check', async () => {
  return asRole('service_role', null, async () => {
    const key = 'inquiry:rl2:' + Date.now();
    let allowed = 0;
    for (let i = 0; i < 6; i++) { const j = parseJson((await q1(`select public.hp_rate_limit($1,5,600) as j`, [key])).j); if (j.ok) allowed++; }
    return { pass: allowed === 5, expected: 'exactly 5', actual: String(allowed) };
  });
});

await T('RateLimit', 'invalid: negative limit fail-closed', 'guard invalid input', async () => {
  return asRole('service_role', null, async () => {
    const j = parseJson((await q1(`select public.hp_rate_limit($1,-1,600) as j`, ['inquiry:neg'])).j);
    return { pass: j.ok === false, expected: 'ok=false', actual: JSON.stringify(j) };
  });
});

await T('RateLimit', 'invalid: zero window fail-closed', 'guard invalid input', async () => {
  return asRole('service_role', null, async () => {
    const j = parseJson((await q1(`select public.hp_rate_limit($1,5,0) as j`, ['inquiry:zero'])).j);
    return { pass: j.ok === false, expected: 'ok=false', actual: JSON.stringify(j) };
  });
});

await T('RateLimit', 'invalid: null limit fail-closed', 'guard invalid input', async () => {
  return asRole('service_role', null, async () => {
    const j = parseJson((await q1(`select public.hp_rate_limit($1,null,600) as j`, ['inquiry:null'])).j);
    return { pass: j.ok === false, expected: 'ok=false', actual: JSON.stringify(j) };
  });
});

await T('RateLimit', 'independent keys isolated', 'key isolation', async () => {
  return asRole('service_role', null, async () => {
    const k1 = 'inquiry:iso1:' + Date.now();
    for (let i = 0; i < 5; i++) await q1(`select public.hp_rate_limit($1,5,600) as j`, [k1]);
    const j2 = parseJson((await q1(`select public.hp_rate_limit($1,5,600) as j`, [k1 + ':other'])).j);
    return { pass: j2.ok === true, expected: 'other key ok=true', actual: JSON.stringify(j2) };
  });
});

await T('RateLimit', 'window expiry resets counter', 'simulate expired window by backdating window_start', async () => {
  return asRole('service_role', null, async () => {
    const key = 'inquiry:reset:' + Date.now();
    for (let i = 0; i < 5; i++) await q1(`select public.hp_rate_limit($1,5,600) as j`, [key]);
    // backdate window beyond 600s
    await db.exec(`update public.rate_limits set window_start = now() - interval '700 seconds' where key='${key}'`);
    const j = parseJson((await q1(`select public.hp_rate_limit($1,5,600) as j`, [key])).j);
    return { pass: j.ok === true && j.count === 1, expected: 'ok=true count=1', actual: JSON.stringify(j) };
  });
});

await T('RateLimit', 'concurrency: 20 concurrent -> exactly 5 allowed', 'atomic upsert under concurrency', async () => {
  return asRole('service_role', null, async () => {
    const key = 'inquiry:conc:' + Date.now();
    const ps = [];
    for (let i = 0; i < 20; i++) ps.push(db.query(`select public.hp_rate_limit($1,5,600) as j`, [key]));
    const rs = await Promise.all(ps);
    let ok = 0;
    for (const r of rs) { const j = parseJson(r.rows[0].j); if (j.ok) ok++; }
    return { pass: ok === 5, expected: 'exactly 5', actual: String(ok) };
  });
});

// ---------------- FUNCTIONAL: profiles update trigger ----------------
await T('Trigger', 'profiles.updated_at changes on update', 'set_updated_at trigger', async () => {
  const before = (await q1(`select updated_at from public.profiles where id='${U_A}'`)).updated_at;
  await db.exec(`update public.profiles set full_name='Alice Updated' where id='${U_A}'`);
  const after = (await q1(`select updated_at from public.profiles where id='${U_A}'`)).updated_at;
  return { pass: new Date(after) > new Date(before) || after !== before, expected: 'updated_at advanced', actual: before + ' -> ' + after };
});

// ---------------- SUMMARY ----------------
const pass = records.filter(r => r.pass).length;
const fail = records.filter(r => !r.pass).length;
const bySection = {};
for (const r of records) { bySection[r.section] = bySection[r.section] || { total: 0, pass: 0, fail: 0 }; bySection[r.section].total++; r.pass ? bySection[r.section].pass++ : bySection[r.section].fail++; }

console.log('\n=== SUMMARY ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail + '  TOTAL: ' + records.length);
console.log('pgcrypto statements skipped (PGlite lacks pgcrypto; gen_random_uuid is core): ' + pgcryptoSkipped);
console.log('\nBy section:');
for (const [s, v] of Object.entries(bySection)) console.log('  ' + s + ': ' + v.pass + '/' + v.total + (v.fail ? ' (' + v.fail + ' FAIL)' : ''));

const out = {
  engine: pgVer.split(' on ')[0],
  isolation: 'PGlite in-process in-memory; no host/socket/connection-string; no external DB',
  pgcryptoSkipped,
  migrations: migrationResults,
  summary: { total: records.length, pass, fail },
  bySection,
  records,
};
fs.mkdirSync(RESULTS_DIR, { recursive: true });
fs.writeFileSync(RESULTS_JSON, JSON.stringify(out, null, 2));
console.log('\nWrote ' + RESULTS_JSON);

await db.close();
process.exit(fail > 0 ? 1 : 0);