import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = path.resolve('shots');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const t = msg.text();
    if (!t.includes('/api/generate') && !t.includes('404') && !t.includes('Failed to load resource')) errors.push(`CONSOLE: ${t}`);
  }
});

await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
await page.waitForSelector('[data-testid="circuit-svg"]');
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(outDir, 'desktop-viewport.png'), fullPage: false });
await page.screenshot({ path: path.join(outDir, 'desktop-full.png'), fullPage: true });

// Test offline file:// directly opening single-file dist/index.html
const fileUrl = pathToFileURL(path.resolve('dist/index.html')).href;
const filePage = await context.newPage();
const fileErrors = [];
filePage.on('pageerror', (e) => fileErrors.push(e.message));
await filePage.goto(fileUrl, { waitUntil: 'load' });
await filePage.waitForSelector('[data-testid="circuit-svg"]', { timeout: 10000 });
await filePage.click('[data-testid="example-阳台湿度低于30%蜂鸣"]');
await filePage.waitForSelector('[data-testid="slider-rh"]', { timeout: 8000 });
await filePage.waitForTimeout(200);
const fileTitle = await filePage.textContent('.device-title');
await filePage.screenshot({ path: path.join(outDir, 'offline-file-mode.png'), fullPage: false });
console.log(JSON.stringify({ httpErrors: errors, fileErrors, offlineTitle: fileTitle }, null, 2));

await browser.close();
