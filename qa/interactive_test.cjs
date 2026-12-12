// Interactive QA script using Playwright (CommonJS)
// Performs basic user‑interaction checks on the site.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const baseUrl = 'http://localhost:8000/';
  const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const context = await browser.newContext();
  const results = [];
  const screenshotsDir = path.resolve(__dirname, 'interactive_screenshots');
  if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });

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

  async function capture(page, stepName) {
    const { consoleErrors, networkFailures } = attachListeners(page);
    const screenshotPath = path.join(screenshotsDir, `${stepName}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    return { consoleErrors, networkFailures, screenshot: screenshotPath };
  }

  // 1. Load homepage
  let page = await context.newPage();
  try {
    await page.goto(baseUrl, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'homepage');
    results.push({ step: 'load_homepage', status: 'success', consoleErrors, networkFailures, screenshot });
  } catch (e) {
    results.push({ step: 'load_homepage', status: 'error', error: e.message });
  }
  await page.close();

  // 2. Navigation links from header (nav a)
  page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'load', timeout: 15000 });
  const navLinks = await page.$$eval('nav a', links => links.map(l => ({ href: l.href, text: l.textContent.trim() })));
  for (let i = 0; i < navLinks.length; i++) {
    const link = navLinks[i];
    const stepName = `nav_${i}_${link.text.replace(/\s+/g, '_')}`;
    try {
      await page.goto(link.href, { waitUntil: 'load', timeout: 15000 });
      const { consoleErrors, networkFailures, screenshot } = await capture(page, stepName);
      results.push({ step: stepName, status: 'success', url: link.href, consoleErrors, networkFailures, screenshot });
    } catch (e) {
      results.push({ step: stepName, status: 'error', url: link.href, error: e.message });
    }
  }
  await page.close();

  // 3. Furniture catalogue interactions
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}furniture.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'furniture_page');
    results.push({ step: 'load_furniture', status: 'success', consoleErrors, networkFailures, screenshot });
    // Click first category filter button if exists
    const filterBtn = await page.$('button[data-filter]');
    if (filterBtn) {
      await filterBtn.click();
      const { consoleErrors: ce2, networkFailures: nf2, screenshot: ss2 } = await capture(page, 'furniture_filter_clicked');
      results.push({ step: 'furniture_filter_click', status: 'success', consoleErrors: ce2, networkFailures: nf2, screenshot: ss2 });
    }
    // Click first product card link
    const firstCardLink = await page.$('a.product-card, a[href*="product.html"]');
    if (firstCardLink) {
      const href = await firstCardLink.getAttribute('href');
      await page.goto(`${baseUrl}${href}`, { waitUntil: 'load', timeout: 15000 });
      const { consoleErrors: ce3, networkFailures: nf3, screenshot: ss3 } = await capture(page, 'product_from_catalog');
      results.push({ step: 'open_product_from_catalog', status: 'success', url: `${baseUrl}${href}`, consoleErrors: ce3, networkFailures: nf3, screenshot: ss3 });
    }
  } catch (e) {
    results.push({ step: 'furniture_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 4. Product page specific interactions (if not already visited)
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}product.html?id=modern-sofa`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'product_page');
    results.push({ step: 'load_product', status: 'success', consoleErrors, networkFailures, screenshot });
    // Wait for product to render (JS replaces innerHTML)
    try { await page.waitForSelector('#favProductBtn, .product-actions', { state: 'visible', timeout: 5000 }); } catch {}
    // Click "Back to Catalogue" button (safe internal navigation)
    const backBtn = await page.$('a.premium-button[href="furniture.html"]');
    if (backBtn) {
      await backBtn.click();
      const { consoleErrors: ce4, networkFailures: nf4, screenshot: ss4 } = await capture(page, 'product_back_clicked');
      results.push({ step: 'product_back_click', status: 'success', consoleErrors: ce4, networkFailures: nf4, screenshot: ss4 });
    } else {
      // Fallback: click any visible button in product-actions
      const cta = await page.$('.product-actions .button');
      if (cta) {
        await cta.click();
        const { consoleErrors: ce4, networkFailures: nf4, screenshot: ss4 } = await capture(page, 'product_cta_clicked');
        results.push({ step: 'product_cta_click', status: 'success', consoleErrors: ce4, networkFailures: nf4, screenshot: ss4 });
      }
    }
    // Click wishlist button if present
    const wishBtn = await page.$('#favProductBtn');
    if (wishBtn) {
      await wishBtn.click();
      await page.waitForTimeout(1000);
      const { consoleErrors: ce5, networkFailures: nf5, screenshot: ss5 } = await capture(page, 'product_wishlist_clicked');
      results.push({ step: 'product_wishlist_click', status: 'success', consoleErrors: ce5, networkFailures: nf5, screenshot: ss5 });
    }
  } catch (e) {
    results.push({ step: 'product_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 5. Visualizer interactions
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}visualizer.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'visualizer_page');
    results.push({ step: 'load_visualizer', status: 'success', consoleErrors, networkFailures, screenshot });
    // Verify canvas exists
    const canvas = await page.$('canvas');
    if (canvas) {
      // Try a simple mouse drag
      const box = await canvas.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 10 });
        await page.mouse.up();
        const { consoleErrors: ce5, networkFailures: nf5, screenshot: ss5 } = await capture(page, 'visualizer_drag');
        results.push({ step: 'visualizer_drag', status: 'success', consoleErrors: ce5, networkFailures: nf5, screenshot: ss5 });
      }
    }
  } catch (e) {
    results.push({ step: 'visualizer_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 6. Quote form interaction
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}quote.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'quote_page');
    results.push({ step: 'load_quote', status: 'success', consoleErrors, networkFailures, screenshot });
    // Fill form fields (generic detection)
    const inputs = await page.$$('input, textarea');
    for (let i = 0; i < inputs.length; i++) {
      const type = await inputs[i].getAttribute('type');
      if (type === 'email') await inputs[i].fill('test@example.com');
      else if (type === 'text' || type === null) await inputs[i].fill('test');
    }
    // Click submit button
    const submitBtn = await page.$('button[type=submit], input[type=submit]');
    if (submitBtn) {
      await submitBtn.click();
      await page.waitForTimeout(2000);
      const { consoleErrors: ce6, networkFailures: nf6, screenshot: ss6 } = await capture(page, 'quote_submit');
      results.push({ step: 'quote_submit', status: 'success', consoleErrors: ce6, networkFailures: nf6, screenshot: ss6 });
    }
  } catch (e) {
    results.push({ step: 'quote_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 7. Account (login) page interaction (no real credentials)
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}account.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'account_page');
    results.push({ step: 'load_account', status: 'success', consoleErrors, networkFailures, screenshot });
    const emailInput = await page.$('input[type=email]');
    if (emailInput) await emailInput.fill('nonexistent@example.com');
    const pwdInput = await page.$('input[type=password]');
    if (pwdInput) await pwdInput.fill('invalid');
    const loginBtn = await page.$('button[type=submit], input[type=submit]');
    if (loginBtn) {
      await loginBtn.click();
      await page.waitForTimeout(1500);
      const { consoleErrors: ce7, networkFailures: nf7, screenshot: ss7 } = await capture(page, 'account_login_attempt');
      results.push({ step: 'account_login_attempt', status: 'success', consoleErrors: ce7, networkFailures: nf7, screenshot: ss7 });
    }
  } catch (e) {
    results.push({ step: 'account_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 8. Wishlist page interaction
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}wishlist.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'wishlist_page');
    results.push({ step: 'load_wishlist', status: 'success', consoleErrors, networkFailures, screenshot });
    // Try removing an item if a remove button exists
    const removeBtn = await page.$('button.remove, .remove-item');
    if (removeBtn) {
      await removeBtn.click();
      const { consoleErrors: ce8, networkFailures: nf8, screenshot: ss8 } = await capture(page, 'wishlist_item_removed');
      results.push({ step: 'wishlist_remove_item', status: 'success', consoleErrors: ce8, networkFailures: nf8, screenshot: ss8 });
    }
  } catch (e) {
    results.push({ step: 'wishlist_interaction', status: 'error', error: e.message });
  }
  await page.close();

  // 9. Admin login page interaction (no real admin)
  page = await context.newPage();
  try {
    await page.goto(`${baseUrl}admin-login.html`, { waitUntil: 'load', timeout: 15000 });
    const { consoleErrors, networkFailures, screenshot } = await capture(page, 'admin_login_page');
    results.push({ step: 'load_admin_login', status: 'success', consoleErrors, networkFailures, screenshot });
    const adminEmail = await page.$('input[type=email]');
    if (adminEmail) await adminEmail.fill('admin@invalid.local');
    const adminPwd = await page.$('input[type=password]');
    if (adminPwd) await adminPwd.fill('wrongpwd');
    const adminSubmit = await page.$('button[type=submit], input[type=submit]');
    if (adminSubmit) {
      await adminSubmit.click();
      await page.waitForTimeout(1500);
      const { consoleErrors: ce9, networkFailures: nf9, screenshot: ss9 } = await capture(page, 'admin_login_attempt');
      results.push({ step: 'admin_login_attempt', status: 'success', consoleErrors: ce9, networkFailures: nf9, screenshot: ss9 });
    }
  } catch (e) {
    results.push({ step: 'admin_login_interaction', status: 'error', error: e.message });
  }
  await page.close();

  await browser.close();
  const reportPath = path.join(__dirname, 'interactive_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2), 'utf-8');
  console.log('Interactive QA completed. Report written to', reportPath);
})();
