#!/usr/bin/env node
/**
 * HP INTERIORS — Local Supabase Readiness Check (read-only).
 *
 * Verifies whether this machine is ready to run a LOCAL Supabase staging stack
 * via Docker. Installs NOTHING, starts NOTHING, connects to NO database (local or
 * production), prints NO secrets. Pure environment inspection.
 *
 * Checks:
 *   1. Docker CLI present
 *   2. Docker Desktop installed
 *   3. Docker daemon reachable (non-blocking, short timeout)
 *   4. Supabase CLI present (PATH, scoop, or npm global)
 *   5. Node present + version
 *   6. Windows + virtualization + WSL
 *   7. Disk free space
 *   8. supabase/config.toml present (local project initialized)
 *   9. migrations present + ordered
 *
 * USAGE: node qa/local_supabase_readiness.cjs
 * EXIT: 0 = ready (all required present + daemon up); 1 = not ready (see missing).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const rows = [];
function add(name, ok, detail, required) {
  rows.push({ name, ok: !!ok, detail: detail || '', required: required !== false });
}
function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function which(cmd) {
  // fast PATH check without shelling out to slow Get-Command
  const dirs = (process.env.PATH || '').split(path.delimiter);
  const exts = (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';');
  for (const d of dirs) {
    for (const e of exts) {
      if (exists(path.join(d, cmd + e))) return path.join(d, cmd + e);
    }
  }
  return null;
}

console.log('=== HP INTERIORS LOCAL SUPABASE READINESS (read-only) ===\n');

// 1/2. Docker
const dockerExe = which('docker') || (exists('C:/Program Files/Docker/Docker/resources/bin/docker.exe') ? 'C:/Program Files/Docker/Docker/resources/bin/docker.exe' : null);
add('Docker CLI present', !!dockerExe, dockerExe || 'not found');
const dd = exists('C:/Program Files/Docker/Docker/Docker Desktop.exe') || exists(path.join(process.env.LOCALAPPDATA || '', 'Docker/Docker Desktop.exe'));
add('Docker Desktop installed', dd, dd ? 'installed' : 'not installed (owner must install Docker Desktop)');

// 3. Docker daemon (non-blocking; skip if CLI absent)
let daemon = 'skipped (no docker CLI)';
if (dockerExe) {
  try {
    cp.execFileSync(dockerExe, ['info', '--format', '{{.ServerVersion}}'], { timeout: 4000, stdio: 'ignore' });
    daemon = 'running';
  } catch (e) {
    daemon = 'NOT running / not reachable (start Docker Desktop)';
  }
  add('Docker daemon running', daemon === 'running', daemon);
} else {
  add('Docker daemon running', false, 'cannot check (no docker CLI)', true);
}

// 4. Supabase CLI
const sbPath = which('supabase') || (exists(path.join(process.env.USERPROFILE || '', 'scoop/shims/supabase.exe')) ? 'scoop shim' : null);
add('Supabase CLI present', !!sbPath, sbPath || 'not found (owner: npm i -g supabase || scoop install supabase)');

// 5. Node
let nodeVer = 'missing';
try { nodeVer = cp.execFileSync('node', ['--version'], { timeout: 4000, encoding: 'utf8' }).trim(); } catch {}
add('Node.js present', nodeVer !== 'missing', nodeVer);

// 6. Platform / virtualization / WSL
const isWin = process.platform === 'win32';
add('Windows platform', isWin, process.platform);
let virt = 'unknown';
try {
  const out = cp.execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Processor).VirtualizationFirmwareEnabled"', { timeout: 6000, encoding: 'utf8' }).trim();
  virt = out;
} catch {}
add('Hardware virtualization enabled (firmware)', virt === 'True', 'VirtualizationFirmwareEnabled=' + virt);
add('WSL present (stub)', exists('C:/Windows/System32/wsl.exe'), exists('C:/Windows/System32/wsl.exe') ? 'wsl.exe present (WSL2 backend usable after install)' : 'wsl.exe missing');

// 7. Disk free
try {
  const stats = fs.statfsSync ? fs.statfsSync(ROOT) : null;
  if (stats) {
    const freeGB = (stats.bavail * stats.bsize) / (1024 ** 3);
    add('Disk free (>= 10 GB recommended)', freeGB >= 10, freeGB.toFixed(1) + ' GB free');
  } else {
    add('Disk free', true, 'unknown (statfs unavailable)');
  }
} catch { add('Disk free', true, 'unknown'); }

// 8. Local project initialized
add('supabase/config.toml present (supabase init done)', exists(path.join(ROOT, 'supabase/config.toml')),
  exists(path.join(ROOT, 'supabase/config.toml')) ? 'present' : 'MISSING — owner runs `supabase init` (creates config.toml)');

// 9. Migrations
const migDir = path.join(ROOT, 'supabase/migrations');
let migs = [];
try { migs = fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort(); } catch {}
add('Migrations present (>= 1)', migs.length > 0, migs.length + ' migration(s)');
const expected = ['20261106_000001', '20261106_000002', '20261121_000003', '20261122_000004', '20261122_000005', '20261122_000006', '20261122_000007'];
const ordered = expected.every((p, i) => (migs[i] || '').startsWith(p));
add('Migration sequence complete & ordered', ordered && migs.length === 7, ordered ? '000001..000007 in order' : 'order/содержимое mismatch: ' + migs.join(', '));

// --- report ---
let missingReq = 0;
for (const r of rows) {
  const tag = r.ok ? 'OK  ' : (r.required ? 'MISS' : 'WARN');
  if (!r.ok && r.required) missingReq++;
  console.log('  [' + tag + '] ' + r.name + (r.detail ? '  — ' + r.detail : ''));
}
console.log('\n=== SUMMARY ===');
console.log('Missing required prerequisites: ' + missingReq);
if (missingReq === 0) {
  console.log('RESULT: READY — local Supabase can start (run `supabase start`).');
  process.exit(0);
}
console.log('RESULT: NOT READY — owner must install/configure the MISS items above.');
console.log('No software was installed or changed by this check.');
process.exit(1);