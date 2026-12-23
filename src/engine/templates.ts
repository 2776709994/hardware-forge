import type { BoardId, BomItem, HardwareSpec, Pins, TemplateId, TemplateMeta, WiringItem } from '../types';

export const BOARD_LABEL: Record<BoardId, string> = {
  esp32: 'ESP32 DevKit V1',
  uno: 'Arduino Uno R3',
};

export const BOARD_MCU_VOLTAGE: Record<BoardId, string> = {
  esp32: '3V3',
  uno: '5V',
};

export function getBasePins(board: BoardId): Pins {
  if (board === 'uno') {
    return {
      oledSda: 'A4',
      oledScl: 'A5',
      ledRed: '7',
      ledGreen: '9',
      buzzer: '6',
      btnStart: '2',
      btnPause: '4',
      btnMute: '5',
      btnReset: '8',
      soil: 'A0',
      sound: 'A1',
      ldr: 'A2',
      dht: '10',
      pir: '12',
    };
  }
  return {
    oledSda: '21',
    oledScl: '22',
    ledRed: '18',
    ledGreen: '19',
    buzzer: '23',
    btnStart: '25',
    btnPause: '26',
    btnMute: '27',
    btnReset: '32',
    soil: '34',
    sound: '35',
    ldr: '36',
    dht: '4',
    pir: '13',
  };
}

export const TEMPLATES: Record<TemplateId, TemplateMeta> = {
  pomodoro: {
    id: 'pomodoro',
    name: '宿舍静音番茄钟',
    shortName: '静音番茄钟',
    subtitle: '到点红灯提醒不吵室友，环境太吵也会闪灯提醒',
    defaultPrompt: '做个宿舍静音倒计时番茄钟，吵了红灯闪',
    sensorKind: 'sound',
    sensorLabel: '环境噪音',
    sensorUnit: 'dB',
    ledGreenLabel: '运行指示灯',
    ledGreenColor: '#38e08d',
    primaryParamKey: 'durationMin',
    primaryParamLabel: '倒计时时长',
    defaultSensors: { noiseDb: 42, soilPct: 48, lightPct: 65, motion: false, tempC: 26, rhPct: 52, sensorOnline: true },
  },
  soil_alarm: {
    id: 'soil_alarm',
    name: '花盆土壤缺水报警器',
    shortName: '土壤缺水报警',
    subtitle: '电容式土壤湿度检测，低于阈值蜂鸣，浇水后自动撤防',
    defaultPrompt: '阳台花盆土壤湿度低于30%自动蜂鸣，浇水恢复到33%以上两秒就停',
    sensorKind: 'soil',
    sensorLabel: '土壤湿度',
    sensorUnit: '%',
    ledGreenLabel: '土壤水分正常',
    ledGreenColor: '#38e08d',
    primaryParamKey: 'soilTh',
    primaryParamLabel: '土壤湿度阈值',
    defaultSensors: { noiseDb: 40, soilPct: 46, lightPct: 70, motion: false, tempC: 26, rhPct: 55, sensorOnline: true },
  },
  comfort: {
    id: 'comfort',
    name: '空气温湿度舒适度仪',
    shortName: '温湿度舒适度仪',
    subtitle: 'DHT22 监测空气湿度与温度，过干、过湿或过热蜂鸣提醒',
    defaultPrompt: '做个桌面温湿度舒适度仪，湿度低于35%或温度高于30度就蜂鸣',
    sensorKind: 'dht22',
    sensorLabel: '空气湿度',
    sensorUnit: '%RH',
    ledGreenLabel: '舒适状态灯',
    ledGreenColor: '#38e08d',
    primaryParamKey: 'rhLo',
    primaryParamLabel: '空气低湿阈值',
    defaultSensors: { noiseDb: 40, soilPct: 48, lightPct: 65, motion: false, tempC: 26, rhPct: 52, sensorOnline: true },
  },
  night_light: {
    id: 'night_light',
    name: '起夜人体感应小夜灯',
    shortName: '人体感应夜灯',
    subtitle: '天黑且有人经过自动渐亮，离开后延时熄灭，不打扰睡眠',
    defaultPrompt: '做个起夜人体感应小夜灯，光线暗于30%有人就亮，人走后保持20秒自动灭',
    sensorKind: 'pir_ldr',
    sensorLabel: '环境光照',
    sensorUnit: '%',
    ledGreenLabel: '暖白照明灯',
    ledGreenColor: '#ffb84d',
    primaryParamKey: 'lightTh',
    primaryParamLabel: '暗光判定阈值',
    defaultSensors: { noiseDb: 38, soilPct: 50, lightPct: 65, motion: false, tempC: 25, rhPct: 50, sensorOnline: true },
  },
};

export const EXAMPLE_PROMPTS: { label: string; tag: string; prompt: string }[] = [
  { label: '宿舍静音番茄钟', tag: '语义消歧', prompt: '做个宿舍静音倒计时番茄钟，吵了红灯闪' },
  { label: '阳台湿度低于30%蜂鸣', tag: '阈值报警', prompt: '阳台湿度低于30%自动蜂鸣' },
  { label: '花盆土壤缺水提醒', tag: '迟滞撤防', prompt: '阳台花盆土壤湿度低于30%自动蜂鸣，浇水恢复到33%以上再停' },
  { label: '起夜人体感应灯', tag: 'PWM 渐变', prompt: '做个起夜人体感应小夜灯，光线暗于30%有人经过就亮，人走后保持20秒' },
];

const WIRE = {
  vcc: { color: '红色', hex: '#ef5350' },
  gnd: { color: '黑色', hex: '#8b9bb4' },
  sda: { color: '黄色', hex: '#f2c94c' },
  scl: { color: '蓝色', hex: '#4dabf7' },
  sig: { color: '绿色', hex: '#38e08d' },
  sig2: { color: '紫色', hex: '#b197fc' },
  orange: { color: '橙色', hex: '#ffa94d' },
};

export function usesBuzzer(spec: HardwareSpec): boolean {
  return spec.template !== 'night_light';
}

export function activeSensorPins(spec: HardwareSpec): string[] {
  const p = spec.pins;
  switch (spec.template) {
    case 'pomodoro':
      // Always wired so toggling noiseAlert never invalidates the physical circuit.
      return [p.sound];
    case 'soil_alarm':
      return [p.soil];
    case 'comfort':
      return [p.dht];
    case 'night_light':
      return [p.pir, p.ldr];
  }
}

export function buildWiring(spec: HardwareSpec): WiringItem[] {
  const p = spec.pins;
  const vcc = BOARD_MCU_VOLTAGE[spec.board];
  const vccKey = spec.board === 'uno' ? '5V' : '3V3';
  const rows: WiringItem[] = [];
  let n = 0;
  const push = (item: Omit<WiringItem, 'id'>) => {
    rows.push({ ...item, id: `w${++n}` });
  };

  // OLED (always 3.3V on ESP32 to keep I2C pull-ups within GPIO voltage limits)
  const oledVccPin = spec.board === 'esp32' ? '3V3' : '5V';
  push({ group: 'OLED 显示屏', module: '0.96" OLED (SSD1306)', modulePin: 'VCC', boardPin: oledVccPin, wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: spec.board === 'esp32' ? '3.3V 供电，确保 I2C 上拉电平安全' : '5V 供电（模块自带稳压）', net: 'VCC_OLED', powerRole: 'vcc' });
  push({ group: 'OLED 显示屏', module: '0.96" OLED (SSD1306)', modulePin: 'GND', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地', net: 'GND', powerRole: 'gnd' });
  push({ group: 'OLED 显示屏', module: '0.96" OLED (SSD1306)', modulePin: 'SCL', boardPin: p.oledScl, wireColor: WIRE.scl.color, colorHex: WIRE.scl.hex, purpose: 'I2C 时钟线 (400kHz)', net: 'I2C_SCL', powerRole: 'i2c' });
  push({ group: 'OLED 显示屏', module: '0.96" OLED (SSD1306)', modulePin: 'SDA', boardPin: p.oledSda, wireColor: WIRE.sda.color, colorHex: WIRE.sda.hex, purpose: 'I2C 数据线，地址 0x3C', net: 'I2C_SDA', powerRole: 'i2c' });

  // Red LED
  push({ group: '灯光与蜂鸣', module: '红色 LED（串 220Ω）', modulePin: '正极（长脚，经220Ω）', boardPin: p.ledRed, wireColor: WIRE.sig.color, colorHex: WIRE.sig.hex, purpose: '报警红灯驱动，限流约 6~14mA', net: 'LED_RED', activeSignal: 'ledRed', powerRole: 'signal' });
  push({ group: '灯光与蜂鸣', module: '红色 LED（串 220Ω）', modulePin: '负极（短脚）', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '回路接地', net: 'GND', powerRole: 'gnd' });
  // Green / Lamp LED
  push({ group: '灯光与蜂鸣', module: `${TEMPLATES[spec.template].ledGreenLabel}（串 220Ω）`, modulePin: '正极（长脚，经220Ω）', boardPin: p.ledGreen, wireColor: WIRE.sig2.color, colorHex: WIRE.sig2.hex, purpose: spec.template === 'night_light' ? 'PWM 调光输出，渐变亮灭' : '运行/正常状态指示', net: 'LED_MAIN', activeSignal: 'ledGreen', powerRole: spec.template === 'night_light' ? 'pwm' : 'signal' });
  push({ group: '灯光与蜂鸣', module: `${TEMPLATES[spec.template].ledGreenLabel}（串 220Ω）`, modulePin: '负极（短脚）', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '回路接地', net: 'GND', powerRole: 'gnd' });

  if (usesBuzzer(spec)) {
    push({ group: '灯光与蜂鸣', module: '有源蜂鸣器模块 (3针)', modulePin: 'VCC', boardPin: vccKey, wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: '模块供电（3.3V/5V 通用款）', net: 'VCC_BUZ', powerRole: 'vcc' });
    push({ group: '灯光与蜂鸣', module: '有源蜂鸣器模块 (3针)', modulePin: 'I/O (信号)', boardPin: p.buzzer, wireColor: WIRE.orange.color, colorHex: WIRE.orange.hex, purpose: '高电平触发蜂鸣（非阻塞节拍）', net: 'BUZZER', activeSignal: 'buzzer', powerRole: 'signal' });
    push({ group: '灯光与蜂鸣', module: '有源蜂鸣器模块 (3针)', modulePin: 'GND', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地', net: 'GND', powerRole: 'gnd' });
  }

  // Buttons
  const btns: [string, string, string][] = [
    ['开始 / 确认', p.btnStart, 'btnStart'],
    ['暂停 / 继续', p.btnPause, 'btnPause'],
    ['蜂鸣静音切换', p.btnMute, 'btnMute'],
    ['复位重启', p.btnReset, 'btnReset'],
  ];
  for (const [label, pin, signal] of btns) {
    push({ group: '实体按键（4个）', module: `轻触按键 · ${label}`, modulePin: '端子 A', boardPin: pin, wireColor: WIRE.sig.color, colorHex: WIRE.sig.hex, purpose: '内部上拉 INPUT_PULLUP，按下读低电平', net: `KEY_${pin}`, activeSignal: signal, powerRole: 'signal' });
    push({ group: '实体按键（4个）', module: `轻触按键 · ${label}`, modulePin: '端子 B', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '按下接通 GND，无需外接上拉电阻', net: 'GND', powerRole: 'gnd' });
  }

  // Sensors
  if (spec.template === 'pomodoro') {
    push({ group: '传感器', module: '声音传感器 (LM393)', modulePin: 'VCC', boardPin: '3V3', wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: spec.board === 'esp32' ? '3.3V 供电使 AO 不超过 3.3V' : '3.3V 供电统一模拟参考', net: 'VCC_MIC', powerRole: 'vcc' });
    push({ group: '传感器', module: '声音传感器 (LM393)', modulePin: 'AO', boardPin: p.sound, wireColor: WIRE.orange.color, colorHex: WIRE.orange.hex, purpose: '交流波形采集（固件按 100ms 窗口峰峰值估算相对音量）', net: 'MIC_AO', activeSignal: 'noiseActive', powerRole: 'signal' });
    push({ group: '传感器', module: '声音传感器 (LM393)', modulePin: 'GND', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地', net: 'GND', powerRole: 'gnd' });
  } else if (spec.template === 'soil_alarm') {
    push({ group: '传感器', module: '电容式土壤湿度传感器', modulePin: 'VCC', boardPin: '3V3', wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: '3.3V 供电，禁止 5V 直接进 ADC', net: 'VCC_SOIL', powerRole: 'vcc' });
    push({ group: '传感器', module: '电容式土壤湿度传感器', modulePin: 'AO', boardPin: p.soil, wireColor: WIRE.orange.color, colorHex: WIRE.orange.hex, purpose: `接 ADC1 输入专用脚 ${p.soil}（越湿电压越低）`, net: 'SOIL_AO', activeSignal: 'soilAlert', powerRole: 'signal' });
    push({ group: '传感器', module: '电容式土壤湿度传感器', modulePin: 'GND', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地（探头用 3.3V 电容式防腐蚀）', net: 'GND', powerRole: 'gnd' });
  } else if (spec.template === 'comfort') {
    push({ group: '传感器', module: 'DHT22 温湿度传感器', modulePin: 'VCC (1脚)', boardPin: spec.board === 'esp32' ? '3V3' : '5V', wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: '供电（3.3V~5.5V）', net: 'VCC_DHT', powerRole: 'vcc' });
    push({ group: '传感器', module: 'DHT22 温湿度传感器', modulePin: 'DATA (2脚)', boardPin: p.dht, wireColor: WIRE.orange.color, colorHex: WIRE.orange.hex, purpose: spec.board === 'esp32' ? '单总线数据（上拉至 3.3V，禁拉 5V）' : '单总线数据（4.7k~10kΩ 上拉）', net: 'DHT_DATA', activeSignal: 'comfortAlert', powerRole: 'signal' });
    push({ group: '传感器', module: '4.7kΩ 上拉电阻', modulePin: 'DATA 与 VCC 之间', boardPin: p.dht, wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: '裸 DHT22 需上拉（带板模块一般已集成）', net: 'DHT_PULLUP', powerRole: 'vcc' });
    push({ group: '传感器', module: 'DHT22 温湿度传感器', modulePin: 'GND (4脚)', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地（3脚 NC 悬空不接）', net: 'GND', powerRole: 'gnd' });
  } else {
    push({ group: '传感器', module: 'HC-SR501 人体红外', modulePin: 'VCC', boardPin: '5V', wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: spec.board === 'esp32' ? '接 5V/VIN 供电，OUT 输出 3.3V 安全' : '5V 供电', net: 'VCC_PIR', powerRole: 'vcc' });
    push({ group: '传感器', module: 'HC-SR501 人体红外', modulePin: 'OUT', boardPin: p.pir, wireColor: WIRE.orange.color, colorHex: WIRE.orange.hex, purpose: '检测到人体输出高电平 3.3V', net: 'PIR_OUT', activeSignal: 'motion', powerRole: 'signal' });
    push({ group: '传感器', module: 'HC-SR501 人体红外', modulePin: 'GND', boardPin: 'GND', wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '共地', net: 'GND', powerRole: 'gnd' });
    push({ group: '传感器', module: '光敏电阻分压 (GL5528)', modulePin: '光敏电阻上端 → 节点', boardPin: '3V3 → ADC', wireColor: WIRE.vcc.color, colorHex: WIRE.vcc.hex, purpose: '3.3V 经光敏电阻接到 ADC 节点', net: 'LDR_DIV_TOP', powerRole: 'vcc' });
    push({ group: '传感器', module: '光敏电阻分压 (GL5528)', modulePin: '中间节点（两端交汇）', boardPin: p.ldr, wireColor: WIRE.sig2.color, colorHex: WIRE.sig2.hex, purpose: '分压电压进 ADC，越亮读数越高', net: 'LDR_ADC', activeSignal: 'darkActive', powerRole: 'signal' });
    push({ group: '传感器', module: '10kΩ 分压电阻', modulePin: '节点下端 → GND', boardPin: `GND（接在 ${p.ldr} 节点）`, wireColor: WIRE.gnd.color, colorHex: WIRE.gnd.hex, purpose: '10kΩ 下拉至 GND 构成完整分压', net: 'LDR_DIV_BOT', powerRole: 'gnd' });
  }

  void vcc;
  void WIRE;
  return rows;
}

export function buildBom(spec: HardwareSpec): BomItem[] {
  const items: BomItem[] = [
    spec.board === 'esp32'
      ? { id: 'mcu', name: 'ESP32 开发板', spec: 'ESP32-WROOM-32 DevKit V1 (30Pin, CP2102/CH340)', qty: 1, unitPrice: 19.9, keyword: 'ESP32开发板 CP2102 30针', note: '经典 WROOM-32，引脚与本方案一一对应（勿直接买 C3/S3 后照抄引脚）', essential: true }
      : { id: 'mcu', name: 'Arduino Uno R3 开发板', spec: 'ATmega328P 官方版或 CH340 兼容版', qty: 1, unitPrice: 22.0, keyword: 'Arduino Uno R3 ATmega328P 开发板', note: 'Uno R3 经典版，使用 Arduino IDE 2.x 烧录', essential: true },
    { id: 'oled', name: '0.96寸 OLED 屏', spec: 'SSD1306 · I2C 4针 · 黄蓝双色', qty: 1, unitPrice: 7.5, keyword: '0.96寸 OLED SSD1306 I2C 黄蓝双色 4针', note: '选 I2C 4针版（GND/VCC/SCL/SDA），别买成 7针 SPI 版', essential: true },
    { id: 'led_r', name: '红色 LED 发光二极管', spec: '5mm 直插 红发红', qty: 2, unitPrice: 0.15, keyword: '5mm LED 发光二极管 红色', note: '多备 1 颗防插反或损坏', essential: true },
    { id: 'r220', name: '220Ω 限流电阻', spec: '1/4W 直插碳膜 ±5%', qty: 4, unitPrice: 0.05, keyword: '220欧 电阻 1/4W', note: '两颗 LED 各串 1 颗，其余备用', essential: true },
  ];

  if (spec.template === 'night_light') {
    items.push(
      { id: 'led_lamp', name: '暖白 LED（夜灯用）', spec: '5mm 暖白 高亮 直插', qty: 2, unitPrice: 0.2, keyword: '5mm 暖白 LED 高亮', note: '接 GPIO 经 220Ω，支持 PWM 调光', essential: true },
      { id: 'r10k', name: '10kΩ 分压电阻', spec: '1/4W 直插 ±1%', qty: 2, unitPrice: 0.05, keyword: '10K 电阻 1/4W', note: '与光敏电阻构成分压电路', essential: true },
    );
  } else {
    items.push(
      { id: 'led_g', name: '绿色 LED 发光二极管', spec: '5mm 直插 绿发绿', qty: 2, unitPrice: 0.15, keyword: '5mm LED 发光二极管 绿色', note: '作运行/正常状态指示灯', essential: true },
    );
  }

  if (usesBuzzer(spec)) {
    items.push({ id: 'buz', name: '有源蜂鸣器模块', spec: '3针 VCC/GND/I·O · 3.3V~5V 通用高电平触发', qty: 1, unitPrice: 2.8, keyword: '有源蜂鸣器模块 高低电平触发 3.3V', note: '买模块款免接三极管；若买裸蜂鸣器需加 S8050 三极管与 1kΩ 电阻驱动', essential: true });
  }

  if (spec.template === 'pomodoro') {
    items.push({ id: 'mic', name: '声音传感器模块', spec: '麦克风 LM393 模拟输出 AO（4针带 AO 引脚）', qty: 1, unitPrice: 3.8, keyword: '声音传感器模块 LM393 AO 模拟', note: '只用 AO 脚（电位器仅调 DO 比较阈值，对 AO 无效）；固件用峰峰值估算相对音量，非精密声级计', essential: true });
  } else if (spec.template === 'soil_alarm') {
    items.push({ id: 'soil', name: '电容式土壤湿度传感器', spec: 'Capacitive Soil Moisture v1.2（防腐蚀）', qty: 1, unitPrice: 6.5, keyword: '电容式土壤湿度传感器 v1.2 模拟', note: '别买两针电阻式（几天就电解生锈）；首次用需标定干/湿 AD 值', essential: true });
  } else if (spec.template === 'comfort') {
    items.push(
      { id: 'dht', name: 'DHT22 温湿度传感器', spec: 'AM2302 4针裸装 或 3针模块', qty: 1, unitPrice: 11.9, keyword: 'DHT22 AM2302 温湿度传感器', note: '测空气湿度请选 DHT22（不可埋土）；模块版一般自带 10k 上拉', essential: true },
      { id: 'r47k', name: '4.7kΩ 上拉电阻', spec: '1/4W 直插（裸传感器用）', qty: 1, unitPrice: 0.1, keyword: '4.7K 电阻 1/4W', note: '裸 DHT22 的 DATA 与 VCC 间接一颗；模块版可忽略', essential: false },
    );
  } else {
    items.push(
      { id: 'pir', name: 'HC-SR501 人体红外模块', spec: '热释电 PIR · 感应距离 3~7m 可调', qty: 1, unitPrice: 5.8, keyword: 'HC-SR501 人体红外感应模块', note: 'VCC 接 5V，OUT 高电平 3.3V；跳线帽选 H 重复触发模式', essential: true },
      { id: 'ldr', name: '光敏电阻 GL5528', spec: '5mm 光电阻 + 分压用', qty: 2, unitPrice: 0.3, keyword: '光敏电阻 GL5528', note: '与 10kΩ 电阻分压后接 ADC 脚', essential: true },
    );
  }

  items.push(
    { id: 'btn', name: '6×6mm 轻触按键', spec: '四脚直插轻触开关', qty: 4, unitPrice: 0.2, keyword: '6x6mm 轻触按键 四脚', note: '开始 / 暂停 / 静音 / 复位各一颗', essential: true },
    { id: 'breadboard', name: '400孔面包板', spec: 'MB-102 无焊面包板', qty: 1, unitPrice: 4.5, keyword: '面包板 400孔 MB-102', note: '免焊接搭电路，先在桌面跑通再买外壳', essential: true },
    { id: 'dupont', name: '杜邦线套装', spec: '公对公 / 母对公 各一排', qty: 1, unitPrice: 6.9, keyword: '杜邦线 公对公 母对公 40P', note: '公对公插面包板，母对公连传感器模块', essential: true },
    { id: 'usb', name: 'USB 数据线', spec: spec.board === 'esp32' ? 'Micro-USB 或 Type-C（按买到的板子口型选）' : 'USB-B 方口线', qty: 1, unitPrice: 5.0, keyword: spec.board === 'esp32' ? 'Micro USB 数据线 能传数据' : 'Arduino USB 方口打印线', note: '必须是数据线，纯充电线无法烧录固件！', essential: true },
  );

  return items;
}

export function bomTotal(items: BomItem[], ownedIds: Set<string> = new Set()): { total: number; remaining: number } {
  let total = 0;
  let remaining = 0;
  for (const it of items) {
    const sub = it.qty * it.unitPrice;
    total += sub;
    if (!ownedIds.has(it.id)) remaining += sub;
  }
  return { total: Math.round(total * 100) / 100, remaining: Math.round(remaining * 100) / 100 };
}
