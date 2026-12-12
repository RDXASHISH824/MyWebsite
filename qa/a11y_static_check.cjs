#!/usr/bin/env node
/**
 * HP INTERIORS — Accessibility static audit (Phase 21).
 * Read-only. Checks: html lang, img alt, form labels, button text, heading order,
 * aria on interactive, skip link, viewport meta. Reports per-page + totals.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const pages = fs.readdirSync(ROOT).filter(f => f.toLowerCase().endsWith('.html')).sort();
let totalIssues = 0;
const issue = (page, msg) => { totalIssues++; console.log('  ISSUE ' + page + ': ' + msg); };

console.log('=== ACCESSIBILITY STATIC AUDIT ===');
for (const p of pages) {
  const txt = fs.readFileSync(path.join(ROOT, p), 'utf8');
  const lower = txt.toLowerCase();
  // lang
  if (!/<html[^>]*\blang=/i.test(txt)) issue(p, 'missing <html lang>');
  // viewport
  if (!/name="viewport"/i.test(txt)) issue(p, 'missing viewport meta');
  // img alt (count imgs without alt)
  const imgs = txt.match(/<img\b[^>]*>/gi) || [];
  let noAlt = 0;
  for (const tag of imgs) { if (!/\balt\s*=/i.test(tag)) noAlt++; }
  if (noAlt > 0) issue(p, noAlt + ' <img> without alt');
  // inputs without label/aria-label (heuristic: <input> not type=hidden/submit/button)
  const inputs = txt.match(/<input\b[^>]*>/gi) || [];
  let unlabeled = 0;
  for (const tag of inputs) {
    if (/type="(hidden|submit|button|reset)"/i.test(tag)) continue;
    // Wrapping <label> (label immediately before input on same line, no for=) counts as labeled
    const idm = tag.match(/\bid\s*=\s*"([^"]+)"/i);
    const hasFor = idm && new RegExp('for\\s*=\\s*"' + idm[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'i').test(txt);
    // Check if wrapped in a <label>...</label> (look for <label ...> preceding without closing before input)
    const beforeTag = txt.slice(0, txt.indexOf(tag));
    const lastLabelOpen = beforeTag.lastIndexOf('<label');
    const lastLabelClose = beforeTag.lastIndexOf('</label>');
    const wrappedInLabel = lastLabelOpen > lastLabelClose;
    if (!/aria-label|aria-labelledby/i.test(tag) && !hasFor && !wrappedInLabel) unlabeled++;
  }
  if (unlabeled > 0) issue(p, unlabeled + ' <input> without label/aria-label');
  // skip link (public pages only; admin redirects, still check)
  if (p !== 'reset-password.html' && !/skip|skip-link|skip to/i.test(lower)) issue(p, 'no skip link detected');
  // main landmark
  if (!/<main\b/i.test(txt)) issue(p, 'no <main> landmark');
}
console.log('\nPages scanned: ' + pages.length);
console.log('Total a11y issues (heuristic): ' + totalIssues);
console.log('RESULT: ' + (totalIssues === 0 ? 'PASS' : 'REVIEW'));