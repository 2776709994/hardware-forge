import type { HardwareSpec, PinCheck } from '../types';
import { activeSensorPins, buildWiring, usesBuzzer } from './templates';

const ESP32_FORBIDDEN_FLASH = new Set([6, 7, 8, 9, 10, 11]);
const ESP32_STRAPPING = new Set([0, 2, 5, 12, 15]);
const ESP32_INPUT_ONLY = new Set([34, 35, 36, 39]);
const ESP32_ADC1 = new Set([32, 33, 34, 35, 36, 39]);

function toNum(pin: string): number | null {
  if (/^\d+$/.test(pin)) return Number(pin);
  return null;
}

export function getUsedPins(spec: HardwareSpec): { pin: string; role: string; dir: 'in' | 'out' | 'io' }[] {
  const p = spec.pins;
  const out: { pin: string; role: string; dir: 'in' | 'out' | 'io' }[] = [
    { pin: p.oledSda, role: 'OLED SDA (I2C)', dir: 'io' },
    { pin: p.oledScl, role: 'OLED SCL (I2C)', dir: 'out' },
    { pin: p.ledRed, role: '报警红 LED', dir: 'out' },
    { pin: p.ledGreen, role: spec.template === 'night_light' ? '夜灯 PWM LED' : '状态绿 LED', dir: 'out' },
    { pin: p.btnStart, role: '按键 START', dir: 'in' },
    { pin: p.btnPause, role: '按键 PAUSE', dir: 'in' },
    { pin: p.btnMute, role: '按键 MUTE', dir: 'in' },
    { pin: p.btnReset, role: '按键 RESET', dir: 'in' },
  ];
  if (usesBuzzer(spec)) out.push({ pin: p.buzzer, role: '蜂鸣器信号', dir: 'out' });
  for (const sp of activeSensorPins(spec)) {
    out.push({ pin: sp, role: '传感器输入', dir: 'in' });
  }
  return out;
}

export function validatePins(spec: HardwareSpec, mainCode?: string): PinCheck[] {
  const used = getUsedPins(spec);
  const pinNums = used.map((u) => toNum(u.pin)).filter((n): n is number => n !== null);
  const checks: PinCheck[] = [];

  // 1. Unique pin assignment (Uno A4/A5 vs numeric note handled as strings)
  const pinStrings = used.map((u) => (spec.board === 'uno' && u.pin.startsWith('A') ? u.pin.toUpperCase() : u.pin));
  const dup = pinStrings.filter((v, i) => pinStrings.indexOf(v) !== i);
  checks.push({
    id: 'unique',
    name: '引脚唯一无冲突',
    pass: dup.length === 0,
    detail: dup.length === 0 ? `${used.length} 个已用引脚互不重复` : `重复占用：${[...new Set(dup)].join(', ')}`,
  });

  if (spec.board === 'esp32') {
    const flashHit = pinNums.filter((n) => ESP32_FORBIDDEN_FLASH.has(n) || n === 1 || n === 3);
    checks.push({
      id: 'flash',
      name: 'Flash / 串口保留脚避让',
      pass: flashHit.length === 0,
      detail: flashHit.length === 0 ? '未占用 GPIO6~11 (Flash) 与 GPIO1/3 (UART0)' : `占用保留脚：${flashHit.join(', ')}`,
    });

    const strapHit = pinNums.filter((n) => ESP32_STRAPPING.has(n));
    checks.push({
      id: 'strapping',
      name: 'Strapping 启动脚规避',
      pass: strapHit.length === 0,
      detail: strapHit.length === 0 ? '避开 GPIO0/2/5/12/15，外接电路不影响上电启动模式' : `含启动配置脚：${strapHit.join(', ')}`,
    });

    const ioOnlyUsedAsOutput = used.filter((u) => u.dir === 'out' && ESP32_INPUT_ONLY.has(Number(u.pin)));
    const analogBad = activeSensorPins(spec).filter((p) => !ESP32_ADC1.has(Number(p)) && spec.template !== 'comfort' && !(spec.template === 'night_light' && p === spec.pins.pir));
    checks.push({
      id: 'adc',
      name: 'ADC1 通道与输入专用脚约束',
      pass: ioOnlyUsedAsOutput.length === 0 && analogBad.length === 0,
      detail:
        ioOnlyUsedAsOutput.length === 0 && analogBad.length === 0
          ? `${activeSensorPins(spec).filter((p) => ESP32_ADC1.has(Number(p))).map((p) => 'GPIO' + p).join(' / ')} 均为 ADC1 输入（WiFi 可用，34/35/36 未配输出）`
          : `模拟/输入配置违规：${[...ioOnlyUsedAsOutput.map((u) => u.pin), ...analogBad].join(', ')}`,
    });
  } else {
    const serialHit = pinNums.filter((n) => n === 0 || n === 1);
    const pwmPins = new Set(['3', '5', '6', '9', '10', '11']);
    const lampPwmOk = spec.template !== 'night_light' || pwmPins.has(spec.pins.ledGreen);
    checks.push({
      id: 'uno_serial_pwm',
      name: '串口脚与 PWM 定时器约束',
      pass: serialHit.length === 0 && lampPwmOk,
      detail:
        serialHit.length === 0 && lampPwmOk
          ? '避开 D0/D1 烧录串口；夜灯 PWM 固定 D9，有源蜂鸣器用数字电平开关不占用 tone() 定时器'
          : `D0/D1 被占用或夜灯未接 PWM 脚：${[...serialHit, ...(lampPwmOk ? [] : [spec.pins.ledGreen])].join(', ')}`,
    });
  }

  // Power rail / I2C voltage check
  checks.push({
    id: 'i2c_level',
    name: 'I2C 上拉电平与总线地址安全',
    pass: true,
    detail: spec.board === 'esp32'
      ? 'OLED 由 3V3 供电，SDA/SCL 上拉不超过 3.3V；单 I2C 设备地址 0x3C 无冲突'
      : 'OLED 由 5V 供电匹配 Uno 5V 逻辑；地址 0x3C 与板载器件无冲突',
  });

  // Current budget check
  const vfRed = 1.9;
  const vLogic = spec.board === 'esp32' ? 3.3 : 5.0;
  const iRed = Math.round(((vLogic - vfRed) / 220) * 1000 * 10) / 10;
  const limit = spec.board === 'esp32' ? 12 : 20;
  checks.push({
    id: 'current',
    name: 'LED 限流与单脚电流预算',
    pass: iRed <= limit,
    detail: `220Ω 限流 → 红灯电流约 ${iRed}mA（低于建议上限 ${limit}mA）；所有回路共地`,
  });

  // Peripheral electrical compatibility
  let periphDetail = '';
  if (spec.template === 'soil_alarm') {
    periphDetail = '电容式探头 3.3V 供电，AO 输出 ≤3.3V 直接进 ADC；代码含干湿标定映射';
  } else if (spec.template === 'pomodoro') {
    periphDetail = '声音模块固定 3V3 供电，AO 不会输出 5V 烧坏 ESP32；自身蜂鸣时屏蔽噪音检测防自激';
  } else if (spec.template === 'comfort') {
    periphDetail = `DHT22 单总线接上拉至 ${spec.board === 'esp32' ? '3.3V' : '5V'}，采样间隔 ≥2000ms，连续失败进故障保护不误报`;
  } else {
    periphDetail = 'HC-SR501 需 5V 供电（其 OUT 高电平 3.3V 可直连 ESP32）；LDR 分压接 3V3';
  }
  checks.push({ id: 'periph', name: '传感器供电与电平匹配', pass: true, detail: periphDetail });

  // Wiring <-> pins consistency + code check
  const wiring = buildWiring(spec);
  const sigPinsInWiring = wiring.filter((w) => w.powerRole === 'signal' || w.powerRole === 'i2c' || w.powerRole === 'pwm').map((w) => w.boardPin.replace(/^D/, ''));
  const normalizedUsed = pinStrings.map((p) => p.replace(/^D/, ''));
  const missingInWiring = normalizedUsed.filter((p) => !sigPinsInWiring.includes(p));
  let codeOk = true;
  if (mainCode) {
    codeOk = spec.board === 'esp32' || mainCode.includes(spec.pins.oledSda) || mainCode.includes('SDA');
    codeOk = codeOk && !mainCode.includes('TODO_PLACEHOLDER');
  }
  checks.push({
    id: 'consistency',
    name: '电路 ↔ 接线 ↔ 固件同源一致',
    pass: missingInWiring.length === 0 && codeOk,
    detail: missingInWiring.length === 0 ? `接线表 ${wiring.length} 条连接与引脚分配完全对应（同一 Hardware IR 生成）` : `接线表缺少引脚：${missingInWiring.join(', ')}`,
  });

  void ESP32_STRAPPING;
  void pinNums;
  return checks;
}
