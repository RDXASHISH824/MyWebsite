// test launch script for existing Chrome
const { chromium } = require('playwright');
(async () => {
  const exePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser = await chromium.launch({ headless: true, executablePath: exePath });
  const page = await browser.newPage();
  const response = await page.goto('http://localhost:8000/', { waitUntil: 'load', timeout: 15000 });
  console.log('Response status:', response && response.status());
  await browser.close();
})();
