export type BoardId = 'esp32' | 'uno';
export type Lang = 'micropython' | 'arduino';
export type TemplateId = 'pomodoro' | 'soil_alarm' | 'night_light' | 'comfort';

export interface Pins {
  oledSda: string;
  oledScl: string;
  ledRed: string;
  ledGreen: string;
  buzzer: string;
  btnStart: string;
  btnPause: string;
  btnMute: string;
  btnReset: string;
  soil: string;
  sound: string;
  ldr: string;
  dht: string;
  pir: string;
}

export interface SpecParams {
  durationMin: number;
  alarmSec: number;
  silentFinish: boolean;
  noiseAlert: boolean;
  noiseDb: number;
  soilTh: number;
  hyst: number;
  lightTh: number;
  holdSec: number;
  tempLo: number;
  tempHi: number;
  rhLo: number;
  rhHi: number;
}

export interface HighlightSpan {
  text: string;
  start: number;
  end: number;
  label: string;
  kind: 'time' | 'threshold' | 'behavior' | 'mode' | 'board';
}

export interface HardwareSpec {
  template: TemplateId;
  title: string;
  prompt: string;
  board: BoardId;
  lang: Lang;
  pins: Pins;
  params: SpecParams;
  buzzerType: 'active' | 'passive';
  buzzActiveHigh: boolean;
  sensorKind: 'sound' | 'soil' | 'dht22' | 'pir_ldr';
  highlights: HighlightSpan[];
  matchedLabels: string[];
  ambiguityNote?: string;
  warnings: string[];
  confidence: number;
  focusMetric?: 'humidity' | 'temp_rh' | 'soil' | 'noise' | 'lamp';
}

export interface WiringItem {
  id: string;
  group: string;
  module: string;
  modulePin: string;
  boardPin: string;
  wireColor: string;
  colorHex: string;
  purpose: string;
  net: string;
  activeSignal?: string; // pinLevels key that energizes this wire
  powerRole?: 'vcc' | 'gnd' | 'signal' | 'i2c' | 'pwm';
}

export interface BomItem {
  id: string;
  name: string;
  spec: string;
  qty: number;
  unitPrice: number;
  keyword: string;
  note: string;
  essential: boolean;
}

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  shortName: string;
  subtitle: string;
  defaultPrompt: string;
  sensorKind: HardwareSpec['sensorKind'];
  sensorLabel: string;
  sensorUnit: string;
  ledGreenLabel: string;
  ledGreenColor: string;
  primaryParamKey: keyof SpecParams;
  primaryParamLabel: string;
  defaultSensors: SensorInputs;
}

export interface SensorInputs {
  noiseDb: number;
  soilPct: number;
  lightPct: number;
  motion: boolean;
  tempC: number;
  rhPct: number;
  sensorOnline: boolean;
}

export type RunMode = 'IDLE' | 'RUN' | 'PAUSE' | 'ALERT' | 'LED_HOLD' | 'LAMP_ON' | 'SENS_FAULT';

export interface PinLevel {
  key: string;
  label: string;
  pin: string;
  level: string;
  active: boolean;
  intensity: number; // 0..1 for PWM or glow
  detail: string;
}

export interface SimEvent {
  id: number;
  t: number;
  text: string;
  kind: 'info' | 'warn' | 'ok' | 'alert';
}

export interface SimSnapshot {
  mode: RunMode;
  remainingSec: number;
  durationSec: number;
  muted: boolean;
  userMuted: boolean;
  redOn: boolean;
  greenOn: boolean;
  greenPwm: number;
  buzzerOn: boolean;
  buzzerFreq: number;
  noiseAlertActive: boolean;
  soilAlertActive: boolean;
  faultCount: number;
  recoveryMs: number;
  lampHoldRemainingSec: number;
  oledLines: [string, string, string, string];
  oledProgress: number;
  oledHeaderInvert: boolean;
  pinLevels: PinLevel[];
  events: SimEvent[];
  uptimeMs: number;
  simClockMs: number;
}

export interface PinCheck {
  id: string;
  name: string;
  pass: boolean;
  detail: string;
}

export interface FirmwareBundle {
  mainFileName: string;
  mainCode: string;
  extraFiles: { name: string; content: string }[];
  dependencies: string[];
  languageLabel: string;
}

export interface SerialLogEntry {
  id: number;
  ts: string;
  dir: 'tx' | 'rx' | 'sys';
  text: string;
}
