// Phase 9.1 Browser QA using Playwright (CommonJS version)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const baseUrl = 'http://localhost:8000/';
  const pages = [
    '',
    'furniture.html',
    'product.html',
    'visualizer.html',
    'account.html',
    'profile.html',
    'wishlist.html',
    'saved-designs.html',
    'quote.html',
    'reset-password.html',
    'admin.html',
    'admin-login.html',
    'admin-customers.html',
    'admin-inquiries.html',
    'admin-quotes.html',
    'admin-activity.html',
  ];

  const viewports = [
    { width: 320, height: 800 },
    { width: 375, height: 812 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ];

  const results = [];
  const screenshotsDir = path.resolve(__dirname, 'screenshots');
  if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });

  const chromePath = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const context = await browser.newContext();

  function attachListeners(page) {
    const consoleErrors = [];
    const networkFailures = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', request => {
      const failure = request.failure();
      networkFailures.push({ url: request.url(), error: failure ? failure.errorText : 'unknown' });
    });
    return { consoleErrors, networkFailures };
  }

  // Basic page tests
  for (const p of pages) {
    const url = `${baseUrl}${p}`;
    const page = await context.newPage();
    const { consoleErrors, networkFailures } = attachListeners(page);
    let loadStatus = 'unknown';
    try {
      const response = await page.goto(url, { waitUntil: 'load', timeout: 15000 });
      loadStatus = response && response.ok() ? 'success' : `http ${response ? response.status() : 'no response'}`;
    } catch (e) {
      loadStatus = `error: ${e.message}`;
    }
    const screenshotName = p ? p.replace(/\//g, '_').replace(/\./g, '_') : 'home';
    const screenshotPath = path.join(screenshotsDir, `${screenshotName}.png`);
    try { await page.screenshot({ path: screenshotPath, fullPage: true }); } catch (_) {}
    results.push({ page: p || 'index.html', url, loadStatus, consoleErrors, networkFailures, screenshot: screenshotPath });
    await page.close();
  }

  // Responsive tests for selected pages
  const responsivePages = ['index.html', 'furniture.html', 'product.html', 'visualizer.html', 'quote.html', 'admin-login.html'];
  for (const vp of viewports) {
    for (const rp of responsivePages) {
      const url = `${baseUrl}${rp}`;
      const page = await context.newPage({ viewport: { width: vp.width, height: vp.height } });
      const { consoleErrors, networkFailures } = attachListeners(page);
      let loadStatus = 'unknown';
      try {
        const response = await page.goto(url, { waitUntil: 'load', timeout: 15000 });
        loadStatus = response && response.ok() ? 'success' : `http ${response ? response.status() : 'no response'}`;
      } catch (e) { loadStatus = `error: ${e.message}`; }
      const screenshotName = `${rp.replace(/\./g, '_')}_${vp.width}x${vp.height}`;
      const screenshotPath = path.join(screenshotsDir, `${screenshotName}.png`);
      try { await page.screenshot({ path: screenshotPath, fullPage: true }); } catch (_) {}
      results.push({ page: rp, viewport: `${vp.width}x${vp.height}`, url, loadStatus, consoleErrors, networkFailures, screenshot: screenshotPath });
      await page.close();
    }
  }

  await browser.close();

  const reportPath = path.join(__dirname, 'qa_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2), 'utf-8');
  console.log('QA completed. Report written to', reportPath);
})();
