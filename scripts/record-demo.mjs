import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const rawDir = path.resolve('release/raw-video');
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync('release', { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir: rawDir, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="circuit-svg"]', { timeout: 15000 });
await page.waitForTimeout(800);

// Inject virtual cursor & click ripple (headless video otherwise lacks a pointer)
await page.evaluate(() => {
  const style = document.createElement('style');
  style.textContent = `
    #rec-cursor { position: fixed; left: 0; top: 0; width: 28px; height: 28px; z-index: 999998; pointer-events: none; transform: translate(1100px, 120px); transition: transform 0.03s linear; filter: drop-shadow(0 3px 5px rgba(0,0,0,0.55)); }
    #rec-ripple { position: fixed; left: 0; top: 0; width: 42px; height: 42px; margin-left: -21px; margin-top: -21px; border-radius: 50%; border: 3px solid #f2b544; background: rgba(242,181,68,0.2); z-index: 999997; pointer-events: none; opacity: 0; transform: translate(1100px, 120px) scale(0.5); }
    #rec-ripple.pop { animation: recRip .42s ease-out forwards; }
    @keyframes recRip { 0% { opacity: .95; transform: scale(.4); } 100% { opacity: 0; transform: scale(1.5); } }
  `;
  document.head.appendChild(style);
  const cur = document.createElement('div');
  cur.id = 'rec-cursor';
  cur.innerHTML = `<svg width="28" height="28" viewBox="0 0 28 28"><path d="M4 2 L4 22 L10 16.5 L14.5 25 L18 23.5 L13.5 15 L22 15 Z" fill="#ffffff" stroke="#0b1210" stroke-width="2"/></svg>`;
  document.body.appendChild(cur);
  const rip = document.createElement('div');
  rip.id = 'rec-ripple';
  rip.style.left = '0px';
  rip.style.top = '0px';
  document.body.appendChild(rip);
});

const tStart = Date.now();
const captions = [];
let activeCap = null;
let cursorPos = [1150, 130];

function nowSec() {
  return (Date.now() - tStart) / 1000;
}

async function say(title, sub, holdMs = 0) {
  if (activeCap) activeCap.end = nowSec();
  activeCap = { start: nowSec(), end: nowSec() + 5, title, sub };
  captions.push(activeCap);
  if (holdMs) await page.waitForTimeout(holdMs);
}

async function moveTo(x, y, durationMs = 520) {
  const steps = Math.max(8, Math.round(durationMs / 40));
  const [sx, sy] = cursorPos;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const nx = sx + (x - sx) * ease;
    const ny = sy + (y - sy) * ease;
    await page.mouse.move(nx, ny);
    await page.evaluate(([nx, ny]) => {
      const c = document.getElementById('rec-cursor');
      if (c) { c.style.left = '0px'; c.style.top = '0px'; c.style.transform = `translate(${nx}px, ${ny}px)`; }
    }, [nx, ny]);
    await page.waitForTimeout(18);
  }
  cursorPos = [x, y];
}

async function hoverEl(locator, durationMs = 450) {
  const el = locator.first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  const box = await el.boundingBox();
  if (!box) return;
  await moveTo(box.x + box.width * 0.5, box.y + box.height * 0.5, durationMs);
}

async function clickEl(locator, label) {
  try {
    await hoverEl(locator, 420);
    const [x, y] = cursorPos;
    await page.evaluate(([x, y]) => {
      const r = document.getElementById('rec-ripple');
      if (r) {
        r.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
        r.classList.remove('pop');
        void r.offsetWidth;
        r.classList.add('pop');
      }
    }, [x, y]);
    await page.mouse.click(x, y);
  } catch (e) {
    console.log('click fallback:', label, e.message);
    await locator.first().click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(280);
}

async function dragRange(testId, targetValue, durationMs = 2400) {
  const loc = page.getByTestId(testId);
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  if (!box) return;
  const min = Number(await loc.getAttribute('min')) || 0;
  const max = Number(await loc.getAttribute('max')) || 100;
  const startVal = Number(await loc.inputValue());
  const x1 = box.x + ((startVal - min) / (max - min)) * box.width;
  const x2 = box.x + ((targetValue - min) / (max - min)) * box.width;
  const y = box.y + box.height / 2;
  await moveTo(x1, y, 600);
  await page.mouse.down();
  const steps = 26;
  for (let i = 1; i <= steps; i++) {
    const xx = x1 + ((x2 - x1) * i) / steps;
    await page.mouse.move(xx, y);
    await page.evaluate(([nx, ny]) => {
      const c = document.getElementById('rec-cursor');
      if (c) { c.style.left = '0px'; c.style.top = '0px'; c.style.transform = `translate(${nx}px, ${ny}px)`; }
    }, [xx, y]);
    await page.waitForTimeout(Math.round(durationMs / steps));
  }
  await page.mouse.up();
  cursorPos = [x2, y];
}

const tid = (id) => page.getByTestId(id);

// ---- Scene 0: Opening hero ----
await say('造机台 Hardware Forge · 一句话造硬件仿真与烧录台', '不用先买板子和传感器：一句中文需求 → 可交互电路 + OLED + 可烧录固件 + 接线清单', 4500);
await moveTo(880, 555, 1200);
await page.waitForTimeout(1200);
await moveTo(310, 290, 900);

// ---- Scene 1: Disambiguation switches & loading pipeline ----
await say('亮点 1：中文口语里的两层意思，拆成两个独立开关', '「静音到点仅红灯闪」管到点不扰民，「噪音超标红灯提醒」管环境太吵；开关一拨，固件代码同步改', 800);
await hoverEl(tid('switch-silent-finish'), 700);
await hoverEl(tid('switch-noise-alert'), 900);
await page.waitForTimeout(1800);

await say('一键生成：4 段 Hardware IR 编译流水线，免 API Key', '有加载态、内置示例；即使接口超时/500 也自动回退本地确定性引擎，绝不白屏', 300);
await clickEl(tid('generate-btn'), 'generate');
await page.waitForTimeout(2600);

// ---- Scene 2: Silent pomodoro Aha ----
await say('Aha 时刻：宿舍静音番茄钟，到点红灯闪但不吵醒室友', '点击开始并快进到到点：看 OLED 变成 SILENT RED!、红灯亮起，而蜂鸣器显示「被静音抑制」', 300);
await clickEl(tid('btn-start'), 'start');
await page.waitForTimeout(1600);
await clickEl(tid('warp-now'), 'warp-now');
await page.waitForTimeout(3800);

await say('关掉「静音到点」开关，蜂鸣器立刻恢复发声节拍', '所有开关都是真实状态机规则，不只是改一行显示文字', 300);
await clickEl(tid('switch-silent-finish'), 'silent-off');
await page.waitForTimeout(3000);
await clickEl(tid('sound-toggle'), 'sound-on');
await page.waitForTimeout(2200);
await clickEl(tid('sound-toggle'), 'sound-off');

await say('「吵了红灯闪」第二层：环境太吵时，红灯闪提醒但蜂鸣不添乱', '把环境噪音拉到 80dB：红灯按独立节奏闪烁，蜂鸣器依然保持静默；同时有防自身蜂鸣自激屏蔽', 300);
await clickEl(tid('noise-loud-btn'), 'noise-loud');
await page.waitForTimeout(3400);

// ---- Scene 3: Balcony humidity DHT22 ----
await say('内置示例：「阳台湿度低于 30% 自动蜂鸣」', '识别为空气相对湿度，自动配 DHT22（不会错把 DHT22 埋进土里）；也可一键换土壤探头', 400);
await clickEl(tid('example-阳台湿度低于30%蜂鸣'), 'ex-hum');
await page.waitForSelector('[data-testid="slider-rh"]', { timeout: 8000 });
await page.waitForTimeout(1200);

await say('拖动滑块做真实世界激励：湿度掉到 30% 以下立刻报警', '电压/读数、电路导线、OLED 画面、事件流和引脚电平在同一帧内同步变化', 300);
await dragRange('slider-rh', 20, 2800);
await page.waitForTimeout(1800);
await say('回升并越过 2% 迟滞回差持续 1.5 秒，报警自动撤防', '迟滞与延时确认避免传感器数值临界抖动导致蜂鸣器反复乱跳', 200);
await dragRange('slider-rh', 48, 2400);
await page.waitForTimeout(2300);

// ---- Scene 4: Soil sensor swap + fault protection ----
await say('传感器语义纠偏：换到花盆土壤，一键换成电容土壤探头', '接线图、BOM 物料、固件 ADC 采集与阈值全部一起切换', 300);
await clickEl(tid('switch-sensor-domain'), 'switch-soil');
await page.waitForSelector('[data-testid="slider-soil"]', { timeout: 5000 });
await page.waitForTimeout(1200);
await clickEl(tid('soil-dry-btn'), 'soil-dry');
await page.waitForTimeout(1800);

await say('可靠性细节：模拟传感器断线，连续 3 次读取失败进保护', 'SENS_FAULT 状态强制关闭蜂鸣，防止把断线误读成 0% 湿度疯狂误报；重连后自动恢复', 300);
await clickEl(tid('fault-toggle'), 'fault-on');
await page.waitForTimeout(4600);
await clickEl(tid('fault-toggle'), 'fault-off');
await page.waitForTimeout(1800);

// ---- Scene 5: Code & wiring ----
await say('双平台固件：MicroPython 与 Arduino C++ 一键切换', '非阻塞 ticks/millis 状态机、30ms 按键消抖，适配 Uno AVR 与 ESP32 不同硬件约束', 300);
await clickEl(tid('tab-code'), 'tab-code');
await page.waitForTimeout(800);
await clickEl(tid('lang-arduino'), 'lang-arduino');
await page.waitForTimeout(2200);
await hoverEl(tid('download-zip-btn'), 600);
await page.waitForTimeout(800);
await clickEl(tid('lang-micropython'), 'lang-mpy');
await page.waitForTimeout(1400);

await say('同源零漂移：电路图、接线表、BOM、固件来自同一个 Hardware IR', '点接线表任意一行，左边面包板上的物理导线立刻高亮显示回路', 300);
await clickEl(tid('tab-wiring'), 'tab-wiring');
await page.waitForTimeout(600);
await clickEl(page.locator('.wiring-table tbody tr').nth(2), 'w-row-scl');
await page.waitForTimeout(2200);
await clickEl(page.locator('.wiring-table tbody tr').nth(6), 'w-row-led');
await page.waitForTimeout(2000);

// ---- Scene 6: BOM & WebSerial ----
await say('采购 BOM：勾掉手边已有的元件，自动算还要补多少钱', '全套参考约五十多元，勾选已有开发板/屏幕后预算立刻下降，不用重复买', 300);
await clickEl(tid('tab-bom'), 'tab-bom');
await page.waitForTimeout(700);
const boxes = page.locator('.bom-table input[type=checkbox]');
for (let i = 0; i < 3; i++) {
  await clickEl(boxes.nth(i), `bom-${i}`);
  await page.waitForTimeout(300);
}
await page.waitForTimeout(1800);

await say('WebSerial 闭环：仿真与烧录台连真板，也能模拟回环验证协议', '固件内置 SET/STATUS 协议：PING 握手、CMD 模拟按键、SET 下发阈值，每秒接收真板遥测', 300);
await clickEl(tid('tab-burn'), 'tab-burn');
await page.waitForTimeout(600);
await clickEl(tid('loopback-btn'), 'loopback');
await page.waitForTimeout(1800);
await clickEl(tid('serial-cmd-PING'), 's-ping');
await page.waitForTimeout(900);
await clickEl(tid('serial-cmd-CMD-start'), 's-start');
await page.waitForTimeout(2000);

// Scroll down slightly inside burn panel to reveal preflight checks
await page.evaluate(() => {
  const el = document.querySelector('.burn-serial-panel');
  if (el) el.scrollTo({ top: 430, behavior: 'smooth' });
});
await say('预检 12/12 通过 + 参数化烧录命令与一键脚本', 'esptool 刷解释器、mpremote 传代码、.bat 一键脚本和完整工程 ZIP 全部打包带走', 300);
await page.waitForTimeout(3600);

// ---- Finale ----
await page.evaluate(() => {
  const el = document.querySelector('.burn-serial-panel');
  if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
await clickEl(tid('example-宿舍静音番茄钟'), 'back-home');
await page.waitForTimeout(1600);
await say('造机台 Hardware Forge · 点开即玩，从仿真到烧录一站闭环', '支持公网链接直接体验 / 离线单文件 HTML / 60 秒自动演示 · 感谢观看', 200);
await page.waitForTimeout(3800);
if (activeCap) activeCap.end = nowSec();

const durationSec = nowSec();
await page.close();
await context.close();
await browser.close();

const videos = fs.readdirSync(rawDir).filter((f) => f.endsWith('.webm')).map((f) => path.join(rawDir, f));
const latest = videos.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
fs.copyFileSync(latest, path.resolve('release/raw-demo.webm'));
fs.writeFileSync('release/captions.json', JSON.stringify({ durationSec, captions }, null, 2), 'utf-8');
console.log('RECORDED', latest, 'durationSec=', durationSec.toFixed(1));
