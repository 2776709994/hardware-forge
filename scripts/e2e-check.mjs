import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const outDir = path.resolve('shots/e2e');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync('release', { recursive: true });

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`PASS  ${name} (${Date.now() - t0}ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.error(`FAIL  ${name}\n  ${e.stack || e.message}`);
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.NO_PROXY === '1' ? ['--no-proxy-server'] : [] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });

async function newPage() {
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page._pageErrors = errs;
  return page;
}

await test('1. 首屏加载与 OLED 非空像素渲染（带内置示例，0 白屏）', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="circuit-svg"]', { timeout: 8000 });
  await page.waitForTimeout(500);
  const title = await page.textContent('.device-title');
  assert.ok(title.includes('宿舍静音番茄钟'));
  const litPixels = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="oled-canvas"]');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, 128, 64).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 80 || d[i + 1] > 80 || d[i + 2] > 80) n++;
    return n;
  });
  assert.ok(litPixels > 1500, `OLED lit pixels should be substantial, got ${litPixels}`);
  assert.deepEqual(page._pageErrors, []);
  await page.screenshot({ path: path.join(outDir, 'shot-1-hero.png') });
  await page.close();
});

await test('2. 接口 500 失败兜底 + 加载态显示 + 中文数字时长解析', async () => {
  const page = await newPage();
  await page.route('**/api/generate', (route) => route.fulfill({ status: 500, body: 'server error' }));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.fill('[data-testid="prompt-input"]', '做个四十五分钟宿舍静音番茄钟');
  await page.click('[data-testid="generate-btn"]');
  await page.waitForSelector('[data-testid="pipeline-loading"]', { state: 'visible' });
  await page.waitForSelector('[data-testid="pipeline-loading"]', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(100);
  const durInput = page.locator('.param-chip input').first();
  assert.equal(await durInput.inputValue(), '45');
  assert.equal(await page.getAttribute('[data-testid="switch-silent-finish"]', 'aria-checked'), 'true');
  assert.deepEqual(page._pageErrors, []);
  await page.close();
});

await test('3. Aha：静音到点只闪红灯不蜂鸣；关闭静音后蜂鸣恢复', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="warp-now"]');
  await page.click('[data-testid="btn-start"]');
  await page.click('[data-testid="warp-now"]');
  await page.waitForTimeout(120);
  assert.ok((await page.textContent('[data-testid="mode-badge"]')).includes('ALERT'));
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.hw-led-card')];
    const bz = cards.find((c) => c.textContent.includes('蜂鸣器'));
    return bz && bz.textContent.includes('被静音抑制');
  }, { timeout: 3000 });
  // Capture a frame with red LED lit
  await page.waitForFunction(() => document.querySelector('.led-dot.red')?.classList.contains('on'), { timeout: 1500 });
  await page.screenshot({ path: path.join(outDir, 'shot-2-silent-alert.png') });

  // Toggle silentFinish off -> buzzer becomes active in code and beeps
  await page.click('[data-testid="switch-silent-finish"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="buzzer-indicator"]')?.textContent.includes('正在发声'), { timeout: 2500 });
  const codeHasBeep = await page.textContent('[data-testid="code-panel"]');
  assert.ok(codeHasBeep.includes('def press_btn'));
  await page.close();
});

await test('4. 噪音超标红灯提醒：环境 80dB 触发红灯但蜂鸣保持静默', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="noise-loud-btn"]');
  await page.click('[data-testid="btn-start"]');
  await page.click('[data-testid="noise-loud-btn"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('.hw-led-card');
    return c && c.textContent.includes('噪音提醒');
  }, { timeout: 2000 });
  for (let i = 0; i < 5; i++) {
    const buzzTxt = await page.textContent('[data-testid="buzzer-indicator"]');
    assert.ok(!buzzTxt.includes('正在发声'), 'Buzzer must stay silent on noise alert');
    await page.waitForTimeout(70);
  }
  await page.close();
});

await test('5. 阳台湿度示例 + 传感器语义一键切换 + 阈值报警/恢复', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="example-阳台湿度低于30%蜂鸣"]');
  await page.waitForSelector('[data-testid="slider-rh"]', { timeout: 8000 });
  assert.equal((await page.textContent('.device-title')).trim(), '阳台空气低湿报警器');

  await page.click('[data-testid="rh-dry-btn"]');
  assert.ok((await page.textContent('[data-testid="mode-badge"]')).includes('ALERT'));
  await page.click('[data-testid="rh-normal-btn"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="mode-badge"]')?.textContent.includes('运行中'), { timeout: 4000 });
  await page.screenshot({ path: path.join(outDir, 'shot-3-humidity-dht22.png') });

  // Switch sensor domain -> soil probe, preserve threshold ~30
  await page.click('[data-testid="switch-sensor-domain"]');
  await page.waitForSelector('[data-testid="slider-soil"]');
  assert.ok((await page.textContent('.device-title')).includes('土壤'));
  assert.deepEqual(page._pageErrors, []);
  await page.close();
});

await test('6. 断线 3 次失败进入 SENS_FAULT 防误报，重连自动恢复', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="example-花盆土壤缺水提醒"]');
  await page.waitForSelector('[data-testid="fault-toggle"]', { timeout: 8000 });
  await page.click('[data-testid="fault-toggle"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="mode-badge"]')?.textContent.includes('SENS_FAULT'), { timeout: 4000 });
  await page.click('[data-testid="fault-toggle"]');
  await page.waitForFunction(() => !document.querySelector('[data-testid="mode-badge"]')?.textContent.includes('SENS_FAULT'), { timeout: 3000 });
  await page.close();
});

await test('7. 板卡/语言切换 + 接线行点击高亮电路 + 代码同步', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="board-uno"]');
  await page.click('[data-testid="board-uno"]');
  await page.waitForTimeout(150);
  assert.ok((await page.textContent('[data-testid="code-panel"]')).includes('Adafruit_SSD1306'));
  await page.click('[data-testid="board-esp32"]');
  await page.click('[data-testid="lang-micropython"]');
  await page.waitForTimeout(120);

  await page.click('[data-testid="tab-wiring"]');
  await page.waitForSelector('.wiring-table tbody tr');
  await page.locator('.wiring-table tbody tr').nth(2).click(); // OLED SCL row
  await page.waitForTimeout(200);
  assert.ok((await page.textContent('[data-testid="circuit-statusbar"]')).includes('已定位接线'));
  await page.screenshot({ path: path.join(outDir, 'shot-4-wiring-highlight.png') });
  await page.close();
});

await test('8. BOM 勾选已有元件后补购金额实时下降', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="tab-bom"]');
  const before = parseFloat(await page.textContent('[data-testid="bom-remaining"]') || '0'.replace('¥', ''));
  const beforeNum = parseFloat((await page.textContent('[data-testid="bom-remaining"]')).replace('¥', ''));
  assert.ok(beforeNum > 0, String(before));
  const boxes = page.locator('.bom-table input[type=checkbox]');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  const afterNum = parseFloat((await page.textContent('[data-testid="bom-remaining"]')).replace('¥', ''));
  assert.ok(afterNum < beforeNum - 15, `expected ${afterNum} < ${beforeNum}`);
  await page.screenshot({ path: path.join(outDir, 'shot-5-bom-owned.png') });
  await page.close();
});

await test('9. 下载工程 ZIP 并用 Python 解压校验文件齐全与代码非空', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="download-zip-btn"]');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="download-zip-btn"]'),
  ]);
  const zipPath = path.resolve('release/download-verification.zip');
  await dl.saveAs(zipPath);
  const py = `
import zipfile, sys
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
bad = z.testzip()
assert bad is None, bad
required_any = ['main.py', 'ssd1306.py']
for req in required_any:
    assert any(n.endswith('/' + req) for n in names), (req, names)
assert any(n.endswith('接线清单.csv') for n in names), names
assert any(n.endswith('采购BOM.csv') for n in names), names
assert any(n.endswith('.bat') for n in names), names
assert any(n.endswith('烧录与使用说明.md') for n in names), names
mp = [n for n in names if n.endswith('/main.py')][0]
assert len(z.read(mp).decode('utf-8')) > 5000
print('ZIP_OK', len(names), len(z.read(mp)))
`;
  const out = execFileSync('python', ['-c', py, zipPath], { encoding: 'utf-8' });
  assert.ok(out.includes('ZIP_OK'), out);
  console.log('   ' + out.trim());
  await page.close();
});

await test('10. WebSerial 回环双向协议 + 不支持环境的友好降级提示', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="tab-burn"]');
  await page.waitForSelector('[data-testid="loopback-btn"]');
  assert.ok((await page.textContent('[data-testid="preflight-summary"]')).includes(`${await page.locator('.pf-item').count()}/${await page.locator('.pf-item').count()}`));

  await page.click('[data-testid="loopback-btn"]');
  await page.waitForSelector('[data-testid="serial-status-card"]', { timeout: 5000 });
  await page.click('[data-testid="serial-cmd-PING"]');
  await page.click('[data-testid="serial-cmd-CMD-start"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="serial-terminal"]')?.textContent.includes('OK CMD START'), { timeout: 4000 });
  const term = await page.textContent('[data-testid="serial-terminal"]');
  assert.ok(term.includes('PONG HF1'));
  await page.screenshot({ path: path.join(outDir, 'shot-6-webserial-loopback.png') });
  await page.close();

  // No navigator.serial support
  const p2 = await context.newPage();
  await p2.addInitScript(() => {
    try { Object.defineProperty(navigator, 'serial', { value: undefined, configurable: true }); } catch {}
  });
  await p2.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p2.click('[data-testid="tab-burn"]');
  await p2.click('[data-testid="connect-serial-btn"]');
  await p2.waitForSelector('.serial-hint-box', { timeout: 3000 });
  assert.ok((await p2.textContent('.serial-hint-box')).includes('Chrome / Edge'));
  await p2.close();
});

await test('11. 自动演示启动、切换场景与 Esc 退出', async () => {
  const page = await newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="auto-demo-btn"]');
  await page.waitForSelector('[data-testid="auto-demo-bar"]', { state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="auto-demo-bar"]', { state: 'detached', timeout: 3000 });
  await page.close();
});

await test('12. 构建产物单文件 file:// 直接双击离线运行', async () => {
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(pathToFileURL(path.resolve('dist/index.html')).href, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="circuit-svg"]', { timeout: 8000 });
  await page.click('[data-testid="example-宿舍静音番茄钟"]');
  await page.waitForTimeout(1500);
  assert.deepEqual(errs, []);
  await page.close();
});

await browser.close();

const failed = results.filter((r) => !r.ok);
fs.writeFileSync('release/e2e-results.json', JSON.stringify(results, null, 2), 'utf-8');
console.log(`\nE2E SUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
