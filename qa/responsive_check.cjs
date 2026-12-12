// Visual responsive verification script
// Checks for horizontal overflow, layout issues across viewports
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const baseUrl = 'http://localhost:8000/';
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const viewports = [
  { width: 320, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 414, height: 896 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 }
];
const pages = ['', 'furniture.html', 'product.html?id=modern-sofa', 'visualizer.html', 'quote.html', 'account.html', 'admin-login.html', 'saved-designs.html', 'wishlist.html', 'profile.html'];

const results = [];
const screenshotsDir = path.resolve(__dirname, 'responsive_screenshots');
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });

  for (const vp of viewports) {
    for (const pg of pages) {
      const url = baseUrl + pg;
      const page = await browser.newPage({ viewport: vp });
      const pageName = pg || 'index.html';
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 15000 });

        // Check for horizontal overflow
        const overflowCheck = await page.evaluate(() => {
          const body = document.body;
          const docEl = document.documentElement;
          const viewportWidth = window.innerWidth;
          const bodyWidth = Math.max(body.scrollWidth, body.offsetWidth);
          const docWidth = Math.max(docEl.scrollWidth, docEl.offsetWidth);
          const maxWidth = Math.max(bodyWidth, docWidth);
          return {
            viewportWidth,
            maxContentWidth: maxWidth,
            hasHorizontalOverflow: maxWidth > viewportWidth,
            overflowAmount: Math.max(0, maxWidth - viewportWidth)
          };
        });

        // Check for elements extending beyond viewport
        const elementsBeyond = await page.evaluate(() => {
          const vpW = window.innerWidth;
          const els = document.querySelectorAll('*');
          const beyond = [];
          for (const el of els) {
            const rect = el.getBoundingClientRect();
            if (rect.right > vpW + 2 || rect.left < -2) {
              beyond.push({ tag: el.tagName, class: el.className || '', id: el.id || '', right: rect.right, left: rect.left });
            }
          }
          return beyond.slice(0, 10);
        });

        // Take screenshot
        const shotName = `${pageName.replace(/[^a-z0-9]/gi, '_')}_${vp.width}x${vp.height}`;
        await page.screenshot({ path: path.join(screenshotsDir, shotName + '.png'), fullPage: true });

        results.push({
          page: pageName,
          viewport: `${vp.width}x${vp.height}`,
          url,
          overflow: overflowCheck,
          elementsBeyondViewport: elementsBeyond.length,
          elementsBeyondDetail: elementsBeyond,
          status: overflowCheck.hasHorizontalOverflow || elementsBeyond.length > 0 ? 'ISSUE' : 'OK'
        });

      } catch (e) {
        results.push({
          page: pageName,
          viewport: `${vp.width}x${vp.height}`,
          url,
          status: 'ERROR',
          error: e.message.substring(0, 200)
        });
      }
      await page.close();
    }
  }

  await browser.close();

  // Summary
  const issues = results.filter(r => r.status === 'ISSUE');
  const errors = results.filter(r => r.status === 'ERROR');
  const ok = results.filter(r => r.status === 'OK');
  console.log(`Responsive QA: ${results.length} checks, ${ok.length} OK, ${issues.length} ISSUE, ${errors.length} ERROR`);

  for (const iss of issues) {
    console.log(`  ISSUE: ${iss.page} @ ${iss.viewport} - overflow: ${iss.overflow.hasHorizontalOverflow} (${iss.overflow.overflowAmount}px), elements beyond: ${iss.elementsBeyond}`);
  }

  const reportPath = path.join(__dirname, 'responsive_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2), 'utf-8');
  console.log('Report written to', reportPath);
})();
