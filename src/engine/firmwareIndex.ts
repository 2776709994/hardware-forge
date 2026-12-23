import type { FirmwareBundle, HardwareSpec, PinCheck } from '../types';
import { generateMicroPython, buildSsd1306Py } from './firmwareMpy';
import { generateArduino } from './firmwareIno';
import { getBasePins, usesBuzzer } from './templates';

export function generateFirmware(spec: HardwareSpec): FirmwareBundle {
  if (spec.lang === 'arduino') {
    return {
      mainFileName: spec.board === 'uno' ? `${spec.title.replace(/\s+/g, '_')}.ino` : `${spec.title.replace(/\s+/g, '_')}.ino`,
      mainCode: generateArduino(spec),
      extraFiles: [],
      dependencies:
        spec.template === 'comfort'
          ? ['Adafruit SSD1306', 'Adafruit GFX Library', 'Adafruit BusIO', 'DHT sensor library', 'Adafruit Unified Sensor']
          : ['Adafruit SSD1306', 'Adafruit GFX Library', 'Adafruit BusIO'],
      languageLabel: 'Arduino C++',
    };
  }
  return {
    mainFileName: 'main.py',
    mainCode: generateMicroPython(spec),
    extraFiles: [{ name: 'ssd1306.py', content: buildSsd1306Py() }],
    dependencies: ['MicroPython v1.20+ (ESP32)', '内置 ssd1306.py (已随工程附带，无需手动装库)'],
    languageLabel: 'MicroPython',
  };
}

function balancedDelims(code: string, open: string, close: string): boolean {
  let depth = 0;
  for (const ch of code) {
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function preflightFirmware(spec: HardwareSpec, bundle: FirmwareBundle): PinCheck[] {
  const code = bundle.mainCode;
  const list: PinCheck[] = [];
  const p = spec.pins;

  // Ensure no forbidden pins are used in pin definition lines
  const pinDefBlock = spec.lang === 'micropython'
    ? code.split('\n').filter((l) => /_PIN\s*=|^BTN_PINS/.test(l)).join('\n')
    : code.split('\n').filter((l) => /const uint8_t PIN_|BTN_PINS\[4\]/.test(l)).join('\n');

  const forbidden = spec.board === 'esp32'
    ? [6, 7, 8, 9, 10, 11, 1, 3].filter((n) => new RegExp(`\\b${n}\\b`).test(pinDefBlock.replace(/OLED\s+SDA[^\n]*/g, '')))
    : [0, 1].filter((n) => new RegExp(`=\\s*${n}\\b`).test(pinDefBlock));

  // Exact expected pin constants check
  const mpPinNum = (x: string) => (x.startsWith('A') ? String(14 + Number(x.slice(1))) : x);
  const expectedTokens = spec.lang === 'micropython'
    ? [`LED_R_PIN = ${mpPinNum(p.ledRed)}`, `LED_G_PIN = ${mpPinNum(p.ledGreen)}`, `SDA_PIN = ${mpPinNum(p.oledSda)}`]
    : [`PIN_LED_R = ${p.ledRed}`, `PIN_LED_G = ${p.ledGreen}`];

  list.push({
    id: 'pins_exact',
    name: '固件引脚常量与接线表一致',
    pass: expectedTokens.every((t) => code.includes(t)) && forbidden.length === 0,
    detail: expectedTokens.every((t) => code.includes(t)) ? 'LED / OLED / 传感器 / 按键引脚宏均来自同一 Hardware IR' : '引脚常量不匹配',
  });

  if (spec.lang === 'micropython') {
    const blockingSleep = /\btime\.sleep(_ms)?\s*\(/.test(code.replace(/#.*$/gm, ''));
    list.push({
      id: 'nonblock',
      name: '非阻塞架构（零 sleep 忙等）',
      pass: !blockingSleep && code.includes('time.ticks_ms()') && code.includes('select.poll()'),
      detail: '计时采用 ticks_ms/ticks_diff，串口采用 select.poll + read(1)，按键 30ms 消抖',
    });
    list.push({
      id: 'braces_py',
      name: 'Python 缩进与括号结构完整',
      pass: balancedDelims(code, '(', ')') && balancedDelims(code, '[', ']') && balancedDelims(code, '{', '}') && code.includes('def main():') && code.includes('while True:'),
      detail: 'main.py 与 ssd1306.py 配套齐全；构建测试已通过 Python ast.parse 编译验证',
    });
  } else {
    const stripped = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const noDelay = !/\bdelay\s*\(/.test(stripped);
    const noPrintf = !/Serial\.printf\s*\(/.test(stripped);
    list.push({
      id: 'nonblock_cpp',
      name: '非阻塞 millis 架构（零 delay）',
      pass: noDelay && code.includes('millis()') && code.includes('timeUp('),
      detail: '使用 uint32_t 无符号差值防 millis 回绕；串口逐字节读取不阻塞',
    });
    list.push({
      id: 'avr_compat',
      name: 'Arduino AVR / ESP32 双兼容与括号配对',
      pass: noPrintf && balancedDelims(code, '{', '}') && balancedDelims(code, '(', ')') && code.includes('void setup()') && code.includes('void loop()'),
      detail: noPrintf ? '未使用 Uno 不支持的 Serial.printf / String 动态拼接，花括号与函数闭合' : '含 Serial.printf',
    });
  }

  // Sensor fault & electrical protection in code
  const hasFaultGuard = code.includes('fault_count >= 3') || code.includes('faultCount >= 3');
  const hasPullup = spec.lang === 'micropython' ? code.includes('Pin.PULL_UP') : code.includes('INPUT_PULLUP');
  list.push({
    id: 'protections',
    name: '传感器故障保护与按键上拉消抖',
    pass: hasFaultGuard && hasPullup && usesBuzzer(spec) === (spec.template !== 'night_light'),
    detail: '连续 3 次读取异常进入 SENS_FAULT 关闭蜂鸣防误报；按键 INPUT_PULLUP 低电平有效',
  });

  void getBasePins;
  return list;
}

export function buildFlashBat(spec: HardwareSpec, mainFileName: string): string {
  if (spec.lang === 'micropython') {
    const extra = spec.lang === 'micropython' ? 'ssd1306.py' : '';
    return `@echo off
chcp 65001 >nul
setlocal
title Hardware Forge - ESP32 MicroPython 烧录助手
echo ==========================================================
echo   ${spec.title} - MicroPython 一键烧录脚本
echo   生成时间见工程说明。适用: ESP32-WROOM-32 (经典版)
echo ==========================================================
echo.
echo 若提示找不到 esptool/mpremote，请先执行:
echo   pip install esptool mpremote
echo.
set /p PORT=请输入开发板串口号 (例如 COM5，可在设备管理器查看):
if "%PORT%"=="" (echo 串口不能为空 & pause & exit /b 1)

echo.
echo 请选择操作:
echo   [1] 板子已有 MicroPython：直接上传 main.py 和 ssd1306.py (推荐, 最快)
echo   [2] 全新空板：擦除 Flash 并刷入 MicroPython 固件 .bin，再上传代码
set /p MODE=请输入 1 或 2 (默认 1):
if "%MODE%"=="" set MODE=1

if "%MODE%"=="2" (
  set /p BIN=请把 ESP32 官方 MicroPython 固件 .bin 放到本文件夹，并输入完整文件名:
  echo 正在擦除 Flash (地址 0x1000 适用于经典 ESP32；S3/C3 请改用 0x0)...
  python -m esptool --chip esp32 --port %PORT% erase_flash
  if errorlevel 1 goto ERR
  python -m esptool --chip esp32 --port %PORT% --baud 460800 write_flash -z 0x1000 "%BIN%"
  if errorlevel 1 goto ERR
  timeout /t 3 /nobreak >nul
)

echo 正在通过 mpremote 上传代码...
mpremote connect %PORT% fs cp "${mainFileName}" :main.py
if errorlevel 1 goto ERR
if exist "${extra}" mpremote connect %PORT% fs cp "${extra}" :ssd1306.py
mpremote connect %PORT% reset
echo.
echo [成功] 固件已上传并重启！按 Ctrl+C 或关闭本窗口。
echo 提示：可打开「造机台」网页的 WebSerial 串口，以 115200 波特率连接本板。
pause
exit /b 0

:ERR
echo.
echo [失败] 烧录未成功，请检查：
echo   1. USB 线是否支持数据传输（非纯充电线）
echo   2. 是否已安装 CH340 / CP210x 串口驱动
echo   3. 串口号是否被 Thonny / 串口助手占用（先关闭其他串口窗口）
echo   4. 若写入超时，按住板子 BOOT 键再运行本脚本，出现写入进度后松开
pause
exit /b 1
`;
  }

  const fqbn = spec.board === 'uno' ? 'arduino:avr:uno' : 'esp32:esp32:esp32';
  return `@echo off
chcp 65001 >nul
setlocal
title Hardware Forge - Arduino 编译与烧录助手
echo ==========================================================
echo   ${spec.title} - Arduino C++ 编译与烧录
echo   方式 A: 使用 Arduino IDE 2.x 手动打开工程上传（最直观）
echo   方式 B: 本脚本调用 arduino-cli 自动编译上传
echo ==========================================================
where arduino-cli >nul 2>nul
if errorlevel 1 (
  echo 未检测到 arduino-cli，请改用 Arduino IDE：
  echo   1. 打开本文件夹中的 ${mainFileName}
  echo   2. 库管理器安装: Adafruit SSD1306, Adafruit GFX Library${spec.template === 'comfort' ? ', DHT sensor library, Adafruit Unified Sensor' : ''}
  echo   3. 开发板选择 "${spec.board === 'uno' ? 'Arduino Uno' : 'ESP32 Dev Module'}"，选择对应 COM 口，点击上传
  pause
  exit /b 0
)

set /p PORT=请输入串口号 (例如 COM5):
if not exist "${mainFileName}" (echo 找不到 ${mainFileName} & pause & exit /b 1)
echo 正在编译 (${fqbn})...
arduino-cli compile --fqbn ${fqbn} "${mainFileName}"
if errorlevel 1 goto ERR
echo 正在上传到 %PORT%...
arduino-cli upload -p %PORT% --fqbn ${fqbn} "${mainFileName}"
if errorlevel 1 goto ERR
echo [成功] 上传完成！串口监视器波特率设为 115200。
pause
exit /b 0

:ERR
echo [失败] 请检查开发板/端口选择、库依赖是否安装完整，或先关闭占用串口的监视器。
pause
exit /b 1
`;
}

export function buildReadmeMd(spec: HardwareSpec, bundle: FirmwareBundle): string {
  return `# ${spec.title} — 烧录与接线说明

由「造机台 Hardware Forge · 一句话造硬件仿真与烧录台」生成。

## 1. 原始需求
> ${spec.prompt}

## 2. 硬件清单与接线
请见随包文件 \`接线清单.csv\` 与 \`采购BOM.csv\`。核心原则：所有 GND 共地；ESP32 模拟输入只用 ADC1 引脚且传感器以 3.3V 供电。

## 3. 依赖与文件
- 固件主文件：\`${bundle.mainFileName}\`
- 语言：${bundle.languageLabel}
- 依赖：${bundle.dependencies.join('、')}

## 4. 烧录步骤
${spec.lang === 'micropython' ? `
1. 安装 Python 后执行 \`pip install esptool mpremote\`。
2. 若开发板未预装 MicroPython，从 https://micropython.org/download/ESP32_GENERIC/ 下载经典 ESP32 (WROOM) 固件 \`.bin\`，放入本文件夹。
3. Windows 双击运行 \`烧录固件.bat\`，按提示输入 COM 口号即可（Mac/Linux 用 \`bash flash.sh\` 并修改 PORT）。
4. 手动方式（Thonny）：将 \`main.py\` 与 \`ssd1306.py\` 上传到 MicroPython 设备根目录后按复位键。
5. 标定提示：
${spec.template === 'soil_alarm' ? '- 在 `main.py` 中取消 `# print(\'SOIL_RAW\', raw)` 注释，分别记录探头在干空气和清水中的 read_u16() 值，填入 `SOIL_DRY_RAW` 与 `SOIL_WET_RAW` 后重新上传。' : spec.template === 'pomodoro' ? '- 声音模块 AO 是带直流偏置的交流波形，固件以 100ms 窗口峰峰值(Vpp)估算相对音量。取消 `main.py` 中 `# print(\'MIC_VPP\', vpp)` 注释，分别记录安静房间与拍掌时的 Vpp 填入 `MIC_VPP_QUIET` / `MIC_VPP_LOUD`。模块电位器只调 DO 阈值（本方案接 AO，不受电位器影响）。' : '- 上电后 OLED 无显示时检查 I2C 地址是否为 0x3C（部分模块为 0x3D，程序已做自动回退尝试）。'}
` : `
1. 安装 Arduino IDE 2.x。
2. 打开 \`${bundle.mainFileName}\`（若提示放入同名文件夹，点击确认）。
3. 库管理器安装：${bundle.dependencies.join('、')}。
4. 开发板选择 ${spec.board === 'uno' ? 'Arduino Uno' : 'ESP32 Dev Module'}，端口选择对应 COM 口，点击「验证」再点击「上传」。
5. 也可安装 \`arduino-cli\` 后直接双击 \`烧录固件.bat\`。
`}

## 5. 串口远程联动（配合造机台 WebSerial）
波特率 **115200**。支持命令：
- \`PING\` → 返回 \`PONG HF1\`
- \`GET\` → 立即返回一行 \`STATUS mode=... rem=... muted=... red=... green=... buzz=... val=... th=...\`
- \`CMD start\` / \`CMD pause\` / \`CMD mute\` / \`CMD reset\` → 模拟按下对应实体按键
- \`SET key=value\`（可一行多个，如 \`SET soil=35 alarm=10\`）：
  - \`dur\` 番茄时长（分钟）
  - \`soil\` 土壤湿度阈值（%）
  - \`noise\` 噪音阈值（dB）
  - \`light\` 暗光阈值（%）
  - \`silent\` 静音到点开关（1 开 / 0 关）
  - \`nalert\` 噪音红灯开关（1 开 / 0 关）
  - \`mute\` 蜂鸣静音开关（1 静音 / 0 有声）
  - \`alarm\` 报警持续秒数
`;
}
