#!/usr/bin/env node
/**
 * HP INTERIORS — Static asset/link integrity check (Phase 17 static portion).
 * Scans all HTML for local src/href references and verifies the files exist.
 * Skips external (http/https/data/mailto/tel/#) and CDN URLs.
 * Read-only. No network. Exit 0 if no broken local refs, 1 otherwise.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const htmlDir = ROOT;

function isExternal(u) {
  return /^(https?:)?\/\//i.test(u) || /^(data:|mailto:|tel:|javascript:|#)/i.test(u);
}
function clean(u) {
  // strip query/hash, decode
  return decodeURIComponent(u.split('?')[0].split('#')[0]);
}

const htmlFiles = fs.readdirSync(htmlDir).filter(f => f.toLowerCase().endsWith('.html'));
let checked = 0, broken = [];
const attrRe = /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi;

for (const hf of htmlFiles) {
  const txt = fs.readFileSync(path.join(htmlDir, hf), 'utf8');
  let m;
  while ((m = attrRe.exec(txt)) !== null) {
    let ref = m[1].trim();
    if (!ref || isExternal(ref)) continue;
    // Skip JS template-literal placeholders / expressions (runtime-evaluated, not static assets)
    if (ref.includes('${') || ref.includes('}}') || /[`$]\{|\bvar\b|\bfunction\b|&&|\|\|/.test(ref)) continue;
    // Skip likely code fragments (contain spaces/parens/quotes beyond a path)
    if (/[()\s]/.test(ref)) continue;
    // skip in-page anchors and empty
    if (ref === '' || ref.startsWith('#')) continue;
    const rel = clean(ref);
    // resolve relative to the html file's dir (root here)
    const abs = path.resolve(htmlDir, rel);
    checked++;
    if (!fs.existsSync(abs)) {
      // ignore if it's a directory listing or a route (e.g. /something without ext)
      broken.push({ page: hf, ref: ref, resolved: path.relative(ROOT, abs) });
    }
  }
}

console.log('=== STATIC ASSET/LINK INTEGRITY ===');
console.log('HTML files scanned: ' + htmlFiles.length);
console.log('Local refs checked: ' + checked);

// Regression guard: no <img src=""> (empty src) — empty src triggers a spurious
// request to the page URL and is flagged as a broken image. (Phase 18 defect fix.)
let emptySrc = [];
for (const hf of htmlFiles) {
  const txt = fs.readFileSync(path.join(htmlDir, hf), 'utf8');
  const imgRe = /<img\b[^>]*\bsrc\s*=\s*["']\s*["'][^>]*>/gi;
  let m2;
  while ((m2 = imgRe.exec(txt)) !== null) emptySrc.push(hf + ': ' + m2[0].slice(0, 80));
}
if (emptySrc.length) {
  console.log('Empty <img src=""> occurrences: ' + emptySrc.length);
  for (const e of emptySrc) console.log('  EMPTY-SRC ' + e);
}

if (broken.length === 0 && emptySrc.length === 0) {
  console.log('Broken local refs: 0 | Empty img src: 0');
  console.log('RESULT: PASS');
  process.exit(0);
}
if (broken.length) {
  console.log('Broken local refs: ' + broken.length);
  for (const b of broken) console.log('  BROKEN ' + b.page + ' -> ' + b.ref + '  (resolved: ' + b.resolved + ')');
}
console.log('RESULT: FAIL');
process.exit(1);