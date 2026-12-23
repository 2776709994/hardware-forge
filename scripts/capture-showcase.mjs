import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://2776709994.github.io/hardware-forge/';
const out = path.resolve('release/post-assets');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1560, height: 980 }, deviceScaleFactor: 1 });
const page = await context.newPage();

await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForSelector('[data-testid="circuit-svg"]');
await page.waitForTimeout(600);
await page.mouse.move(20, 860);
await page.screenshot({ path: path.join(out, 'product-1-hero.png') });

// Silent alert at top
await page.click('[data-testid="btn-start"]');
await page.click('[data-testid="warp-now"]');
await page.waitForTimeout(80);
await page.evaluate(() => window.scrollTo(0, 0));
await page.mouse.move(20, 860);
await page.waitForFunction(() => document.querySelector('.led-dot.red')?.classList.contains('on'), { timeout: 1500 });
await page.screenshot({ path: path.join(out, 'product-2-silent-alert.png') });

// Soil sensor dry alarm with hysteresis band
await page.click('[data-testid="example-花盆土壤缺水提醒"]');
await page.waitForSelector('[data-testid="slider-soil"]', { timeout: 8000 });
await page.click('[data-testid="soil-dry-btn"]');
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(300);
await page.mouse.move(20, 860);
await page.screenshot({ path: path.join(out, 'product-3-soil-alarm.png') });

// Wiring linkage
await page.click('[data-testid="tab-wiring"]');
await page.waitForSelector('.wiring-table tbody tr');
await page.locator('.wiring-table tbody tr').nth(2).click();
await page.evaluate(() => window.scrollTo(0, 0));
await page.mouse.move(20, 860);
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(out, 'product-4-wiring-link.png') });

await browser.close();
console.log('4 showcase screenshots captured on LIVE public URL');
