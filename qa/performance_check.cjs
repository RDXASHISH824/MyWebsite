// Performance measurement script using Playwright + browser Performance APIs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const baseUrl = 'http://localhost:8000/';
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pages = ['', 'furniture.html', 'product.html?id=modern-sofa', 'visualizer.html', 'quote.html', 'account.html', 'admin-login.html', 'saved-designs.html', 'wishlist.html', 'profile.html'];

const results = [];
const screenshotsDir = path.resolve(__dirname, 'perf_screenshots');
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });

  for (const pg of pages) {
    const url = baseUrl + pg;
    const pageName = pg || 'index.html';
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });

    // Collect network requests and console errors
    const networkRequests = [];
    const consoleErrors = [];
    page.on('request', req => networkRequests.push({ url: req.url(), resourceType: req.resourceType() }));
    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

    // Inject performance monitoring script that exposes window.__perfMetrics
    await page.evaluate(() => {
      window.__perfMetrics = { lcp: null, cls: 0, tbt: 0 };

      // LCP
      new PerformanceObserver((entryList) => {
        const entries = entryList.getEntries();
        const last = entries[entries.length - 1];
        window.__perfMetrics.lcp = Math.round(last.startTime);
      }).observe({ entryTypes: ['largest-contentful-paint'] });

      // CLS
      new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          if (!entry.hadRecentInput) window.__perfMetrics.cls += entry.value;
        }
        window.__perfMetrics.cls = Math.round(window.__perfMetrics.cls * 1000) / 1000;
      }).observe({ entryTypes: ['layout-shift'] });

      // TBT via long tasks
      new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          if (entry.duration > 50) window.__perfMetrics.tbt += entry.duration - 50;
        }
      }).observe({ entryTypes: ['longtask'] });
    });

    const startTime = Date.now();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 30000 });
      const loadEnd = Date.now();

      // Wait for LCP/CLS/TBT observers to collect
      await page.waitForTimeout(3000);

      const perfData = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const m = {};
        if (nav) {
          m.navigation = {
            domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd - nav.fetchStart),
            loadTimeMs: Math.round(nav.loadEventEnd - nav.fetchStart),
            ttfbMs: Math.round(nav.responseStart - nav.requestStart),
            domReadyMs: Math.round(nav.domInteractive - nav.fetchStart)
          };
        }
        const pm = window.__perfMetrics || {};
        m.lcp = pm.lcp ?? null;
        m.cls = pm.cls ?? 0;
        m.tbt = pm.tbt ?? 0;
        return m;
      }) || {};

      // Get resource sizes
      const resources = await page.evaluate(() => {
        const entries = performance.getEntriesByType('resource');
        return entries.map(e => ({
          name: e.name.split('/').pop().split('?')[0],
          type: e.initiatorType,
          size: e.decodedBodySize || 0,
          duration: Math.round(e.duration)
        }));
      });

      const totalWeight = resources.reduce((sum, r) => sum + r.size, 0);
      const imgWeight = resources.filter(r => r.type === 'img').reduce((sum, r) => sum + r.size, 0);
      const jsWeight = resources.filter(r => r.type === 'script').reduce((sum, r) => sum + r.size, 0);
      const cssWeight = resources.filter(r => r.type === 'link').reduce((sum, r) => sum + r.size, 0);
      const fontWeight = resources.filter(r => r.type === 'font').reduce((sum, r) => sum + r.size, 0);

      const renderBlocking = resources.filter(r => r.type === 'link' || r.type === 'script').length;

      const sorted = [...resources].sort((a, b) => b.size - a.size).slice(0, 5);

      const shotName = `${pageName.replace(/[^a-z0-9]/gi, '_')}_perf`;
      await page.screenshot({ path: path.join(screenshotsDir, shotName + '.png'), fullPage: true });

      results.push({
        page: pageName,
        url,
        measuredLoadTimeMs: loadEnd - startTime,
        navigation: perfData.navigation || {},
        lcp: perfData.lcp ?? null,
        cls: perfData.cls ?? 0,
        tbt: perfData.tbt ?? 0,        totalWeightBytes: totalWeight,
        imgWeightBytes: imgWeight,
        jsWeightBytes: jsWeight,
        cssWeightBytes: cssWeight,
        fontWeightBytes: fontWeight,
        requestCount: networkRequests.length,
        renderBlockingCount: renderBlocking,
        largestAssets: sorted,
        consoleErrors: consoleErrors.slice(0, 5),
        status: 'OK'
      });

    } catch (e) {
      results.push({
        page: pageName,
        url,
        status: 'ERROR',
        error: e.message.substring(0, 200)
      });
    }
    await page.close();
  }

  await browser.close();

  console.log('=== PERFORMANCE MEASUREMENTS ===');
  for (const r of results) {
    if (r.status === 'ERROR') {
      console.log(`ERROR: ${r.page} - ${r.error}`);
      continue;
    }
    console.log(`\n--- ${r.page} ---`);
    console.log(`  Measured load time: ${r.measuredLoadTimeMs}ms`);
    console.log(`  Nav loadTime: ${r.navigation.loadTimeMs || 'n/a'}ms, DOMContentLoaded: ${r.navigation.domContentLoadedMs || 'n/a'}ms, TTFB: ${r.navigation.ttfbMs || 'n/a'}ms`);
    console.log(`  LCP: ${r.lcp || 'n/a'}ms, CLS: ${r.cls || 'n/a'}, TBT: ${r.tbt || 'n/a'}ms`);
    console.log(`  Total weight: ${(r.totalWeightBytes / 1024).toFixed(1)} KB`);
    console.log(`  Images: ${(r.imgWeightBytes / 1024).toFixed(1)} KB, JS: ${(r.jsWeightBytes / 1024).toFixed(1)} KB, CSS: ${(r.cssWeightBytes / 1024).toFixed(1)} KB, Fonts: ${(r.fontWeightBytes / 1024).toFixed(1)} KB`);
    console.log(`  Requests: ${r.requestCount}, Render-blocking: ${r.renderBlockingCount}`);
    console.log(`  Largest assets:`, r.largestAssets.map(a => `${a.name} (${(a.size/1024).toFixed(1)}KB)`).join(', '));
  }

  const reportPath = path.join(__dirname, 'performance_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2), 'utf-8');
  console.log('\nReport written to', reportPath);
})();
