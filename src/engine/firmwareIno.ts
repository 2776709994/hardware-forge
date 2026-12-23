import type { HardwareSpec } from '../types';
import { usesBuzzer } from './templates';

function cppPin(pin: string): string {
  return pin.startsWith('A') ? `A${pin.slice(1)}` : pin;
}

export function generateArduino(spec: HardwareSpec): string {
  const p = spec.pins;
  const v = spec.params;
  const T = spec.template;
  const buzz = usesBuzzer(spec);
  const uno = spec.board === 'uno';

  const P = (pin: string) => cppPin(pin);
  // Uno 上土壤探头 3.3V 供电 AO<=3.0V，在 5V 10bit ADC 下干/湿参考约 620/240
  const dryRaw = uno ? 620 : 2900;
  const wetRaw = uno ? 240 : 1250;
  const micVppQuiet = uno ? 35 : 2500;
  const micVppLoud = uno ? 520 : 22000;
  const ldrDark = uno ? 180 : 1200;
  const ldrB = uno ? 900 : 3800;

  const sensorDecl =
    T === 'pomodoro'
      ? `const uint8_t PIN_MIC = ${P(p.sound)};`
      : T === 'soil_alarm'
      ? `const uint8_t PIN_SOIL = ${P(p.soil)};`
      : T === 'comfort'
      ? `const uint8_t PIN_DHT = ${P(p.dht)};\n#define DHTTYPE DHT22\nDHT dht(PIN_DHT, DHTTYPE);`
      : `const uint8_t PIN_PIR = ${P(p.pir)};\nconst uint8_t PIN_LDR = ${P(p.ldr)};`;

  const libs =
    `#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\n` +
    (T === 'comfort' ? `#include <DHT.h>\n` : '') +
    `#include <string.h>\n#include <stdlib.h>\n#include <stdio.h>`;

  return `// =============================================================
// ${spec.title}
// Arduino 固件 · 由造机台 Hardware Forge 生成
// 板卡: ${uno ? 'Arduino Uno R3 (ATmega328P AVR 兼容写法)' : 'ESP32 DevKit V1 (Arduino-ESP32 Core)'}
// 依赖库 (Arduino IDE 库管理器安装):
//   1. Adafruit SSD1306
//   2. Adafruit GFX Library (会自动带上 Adafruit BusIO)
${T === 'comfort' ? '//   3. DHT sensor library by Adafruit (+ Adafruit Unified Sensor)\n' : ''}
// 接线摘要:
//   OLED: SDA->${p.oledSda}, SCL->${p.oledScl} (0x3C)
//   LED红: ${p.ledRed} 经 220Ω   LED主灯: ${p.ledGreen} 经 220Ω
//   按键: START=${p.btnStart} PAUSE=${p.btnPause} MUTE=${p.btnMute} RESET=${p.btnReset} (另一端接 GND)
${buzz ? `//   蜂鸣器: I/O -> ${p.buzzer}\n` : ''}
// 串口协议 (115200 8N1): PING / GET / CMD start|pause|mute|reset / SET key=value
// 每 1 秒自动上报 STATUS mode=... rem=... ...，全程非阻塞状态机驱动。
// =============================================================
${libs}

const uint8_t PIN_SDA = ${P(p.oledSda)};
const uint8_t PIN_SCL = ${P(p.oledScl)};
const uint8_t PIN_LED_R = ${P(p.ledRed)};
const uint8_t PIN_LED_G = ${P(p.ledGreen)};
${buzz ? `const uint8_t PIN_BUZ = ${P(p.buzzer)};` : ''}
const uint8_t BTN_PINS[4] = { ${P(p.btnStart)}, ${P(p.btnPause)}, ${P(p.btnMute)}, ${P(p.btnReset)} };
${sensorDecl}

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

enum RunState { ST_IDLE, ST_RUN, ST_PAUSE, ST_ALERT, ST_LED_HOLD, ST_LAMP_ON, ST_SENS_FAULT };
RunState state = ${T === 'pomodoro' ? 'ST_IDLE' : 'ST_RUN'};
const char* stateName(RunState s) {
  switch (s) {
    case ST_IDLE: return "IDLE";
    case ST_RUN: return "RUN";
    case ST_PAUSE: return "PAUSE";
    case ST_ALERT: return "ALERT";
    case ST_LED_HOLD: return "LED_HOLD";
    case ST_LAMP_ON: return "LAMP_ON";
    default: return "SENS_FAULT";
  }
}

// 运行参数（支持网页串口 SET 实时修改）
float cfg_dur = ${v.durationMin.toFixed(2)}f;
uint16_t cfg_alarm = ${v.alarmSec};
bool cfg_silent = ${v.silentFinish ? 'true' : 'false'};
bool cfg_nalert = ${v.noiseAlert ? 'true' : 'false'};
int cfg_noise = ${v.noiseDb};
int cfg_soil = ${v.soilTh};
int cfg_hyst = ${v.hyst};
int cfg_light = ${v.lightTh};
int cfg_hold = ${v.holdSec};
int cfg_tlo = ${v.tempLo}, cfg_thi = ${v.tempHi};
int cfg_rlo = ${v.rhLo}, cfg_rhi = ${v.rhHi};

uint32_t bootMs = 0;
uint32_t lastTick = 0;
uint32_t stateEnterMs = 0;
uint32_t lastRender = 0;
uint32_t lastStatus = 0;
uint32_t lastPoll = 0;
uint32_t lastDhtRead = 0;

uint32_t durationMs = (uint32_t)(${v.durationMin.toFixed(2)}f * 60000.0f);
uint32_t remainingMs = durationMs;
bool mutedUser = false;
bool pausedByUser = false;
RunState preFaultState = ST_IDLE;
uint8_t faultCount = 0;

int curNoise = 45, curSoil = 50, curRh = 50, curTemp = 25, curLight = 60, curMotion = 0;
int micMinV = ${uno ? 1023 : 4095}, micMaxV = 0;
uint32_t lastMicSample = 0, lastMicWin = 0;
uint32_t noiseHighMs = 0, noiseClearMs = 0;
bool noiseAlert = false;
uint32_t noiseSuppressMs = 0;
bool prevBuzz = false;
uint32_t recoveryMs = 0;
uint32_t lampHoldMs = 0;
float pwmF = 0.0f;
bool lampOnTarget = false;

// 按键消抖
bool btnLastRaw[4] = { HIGH, HIGH, HIGH, HIGH };
bool btnStable[4] = { HIGH, HIGH, HIGH, HIGH };
uint32_t btnChangeMs[4] = { 0, 0, 0, 0 };

char serialBuf[96];
uint8_t serialLen = 0;

uint32_t clampU(uint32_t v, uint32_t lo, uint32_t hi) { return v < lo ? lo : (v > hi ? hi : v); }
int clampI(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }
bool timeUp(uint32_t now, uint32_t start, uint32_t interval) { return (uint32_t)(now - start) >= interval; }

void setState(RunState s) {
  if (state != s) {
    state = s;
    stateEnterMs = millis();
  }
}

void resetAll() {
  durationMs = (uint32_t)(cfg_dur * 60000.0f);
  remainingMs = durationMs;
  mutedUser = false;
  pausedByUser = false;
  faultCount = 0;
  recoveryMs = 0;
  noiseAlert = false;
  lampHoldMs = 0;
  pwmF = 0.0f;
  setState(${T === 'pomodoro' ? 'ST_IDLE' : 'ST_RUN'});
}

void pressBtn(uint8_t idx) {
  if (idx == 2) { mutedUser = !mutedUser; return; }
  if (idx == 3) { resetAll(); return; }
  ${T === 'pomodoro' ? `if (idx == 0) {
    pausedByUser = false;
    if (state == ST_ALERT || state == ST_LED_HOLD) {
      durationMs = (uint32_t)(cfg_dur * 60000.0f);
      remainingMs = durationMs;
      setState(ST_RUN);
    } else if (state == ST_IDLE || state == ST_PAUSE) {
      if (remainingMs == 0) remainingMs = durationMs;
      setState(ST_RUN);
    }
  } else if (idx == 1) {
    if (state == ST_RUN) setState(ST_PAUSE);
    else if (state == ST_PAUSE) setState(ST_RUN);
  }` : `if (idx == 0) {
    pausedByUser = false;
    setState(ST_RUN);
  } else if (idx == 1) {
    pausedByUser = !pausedByUser;
    setState(pausedByUser ? ST_IDLE : ST_RUN);
  }`}
}

void readSensors(uint32_t now) {
  uint32_t period = ${T === 'comfort' ? '650' : '150'};
  if (!timeUp(now, lastPoll, period)) return;
  lastPoll = now;
  ${T === 'pomodoro' ? `
  // 麦克风交流幅值由 pollMicWindow 以 100ms 峰峰值窗口处理，单点采样会误读直流偏置
  ` : T === 'soil_alarm' ? `
  int raw = analogRead(PIN_SOIL);
  int pct = (int)((long)(${dryRaw} - raw) * 100L / (${dryRaw} - ${wetRaw}));
  curSoil = clampI(pct, 0, 100);
  faultCount = 0;
  ` : T === 'comfort' ? `
  if (timeUp(now, lastDhtRead, 2000)) {
    lastDhtRead = now;
    float h = dht.readHumidity();
    float t = dht.readTemperature();
    if (isnan(h) || isnan(t)) {
      faultCount = faultCount < 3 ? faultCount + 1 : 3; // 保留旧值防误报
    } else {
      curRh = (int)(h + 0.5f);
      curTemp = (int)(t + 0.5f);
      faultCount = 0;
    }
  }
  ` : `
  curMotion = digitalRead(PIN_PIR);
  int raw = analogRead(PIN_LDR);
  int l = (int)((long)(raw - ${ldrDark}) * 100L / (${ldrB} - ${ldrDark}));
  curLight = clampI(l, 0, 100);
  faultCount = 0;
  `}
}

${T === 'pomodoro' ? `// LM393 AO 是带直流偏置的交流波形：以 5ms 间隔采点，每 100ms 计算峰峰值(Vpp)估算相对音量。
// 注：模块电位器只调 DO 比较器阈值，不影响 AO 幅值。
void pollMicWindow(uint32_t now) {
  if (now - lastMicSample >= 5) {
    lastMicSample = now;
    int raw = analogRead(PIN_MIC);
    if (raw < micMinV) micMinV = raw;
    if (raw > micMaxV) micMaxV = raw;
  }
  if (now - lastMicWin >= 100) {
    lastMicWin = now;
    int vpp = micMaxV - micMinV;
    // Serial.println(vpp);  // 校准时取消注释观察安静/吵闹 Vpp
    micMinV = ${uno ? 1023 : 4095};
    micMaxV = 0;
    long mapped = 35L + (long)(vpp - ${micVppQuiet}) * 60L / (${micVppLoud} - ${micVppQuiet});
    curNoise = clampI((int)mapped, 35, 100);
    faultCount = 0;
  }
}
` : ''}

bool comfortBad(bool margin) {
  int m = margin ? 2 : 0;
  if (curRh < cfg_rlo + m || curRh > cfg_rhi - m) return true;
  if (curTemp < cfg_tlo + m || curTemp > cfg_thi - m) return true;
  return false;
}

void statusLine(bool redOn, float greenPwm, bool buzzOn) {
  ${T === 'pomodoro' ? 'int val = curNoise, th = cfg_noise;' : T === 'soil_alarm' ? 'int val = curSoil, th = cfg_soil;' : T === 'comfort' ? 'int val = curRh, th = cfg_rlo;' : 'int val = curLight, th = cfg_light;'}
  unsigned long remS = remainingMs > 0 ? (remainingMs + 999UL) / 1000UL : 0UL;
  Serial.print(F("STATUS mode=")); Serial.print(stateName(state));
  Serial.print(F(" rem=")); Serial.print(remS);
  Serial.print(F(" muted=")); Serial.print(mutedUser ? 1 : 0);
  Serial.print(F(" red=")); Serial.print(redOn ? 1 : 0);
  Serial.print(F(" green=")); Serial.print((int)(greenPwm * 100));
  Serial.print(F(" buzz=")); Serial.print(buzzOn ? 1 : 0);
  Serial.print(F(" val=")); Serial.print(val);
  Serial.print(F(" th=")); Serial.print(th);
  Serial.println();
}

void computeOutputs(uint32_t now, uint16_t dtMs, bool &redOn, float &greenPwm, bool &buzzOn) {
  uint32_t el = now - stateEnterMs;
  uint32_t up = now - bootMs;
  redOn = false;
  buzzOn = false;
  greenPwm = 0.0f;

  if (state == ST_ALERT) redOn = (el % 300) < 190;
  else if (state == ST_LED_HOLD) redOn = (el % 1000) < 160;
  else if (state == ST_SENS_FAULT) redOn = (el % 600) < 90;

  ${T === 'pomodoro' ? `if (noiseAlert && !redOn && (up % 800) < 200) redOn = true;` : ''}

  ${buzz ? `if (state == ST_ALERT && !mutedUser${T === 'pomodoro' ? ' && !cfg_silent' : ''}) {
    ${T === 'pomodoro' ? 'buzzOn = (el % 360) < 180;' : T === 'soil_alarm' ? 'buzzOn = (el % 500) < 300;' : 'buzzOn = ((el % 900) < 150) || ((el % 900) >= 240 && (el % 900) < 390);'}
  }` : '// 本模板不使用蜂鸣器'}

  ${T === 'night_light' ? `
  float target = lampOnTarget ? 0.85f : 0.0f;
  float rate = target > pwmF ? 1.6f : 1.1f;
  float stepv = rate * (dtMs / 1000.0f);
  if (pwmF < target) { pwmF += stepv; if (pwmF > target) pwmF = target; }
  else { pwmF -= stepv; if (pwmF < target) pwmF = target; }
  greenPwm = pwmF;
  ` : T === 'pomodoro' ? `
  if (state == ST_RUN) greenPwm = (up % 1200) < 900 ? 0.85f : 0.2f;
  else if (state == ST_PAUSE) greenPwm = (up % 800) < 200 ? 0.8f : 0.0f;
  else greenPwm = 0.25f;
  ` : `
  if (state == ST_RUN) {
    ${T === 'soil_alarm' ? `bool inDb = curSoil < cfg_soil + cfg_hyst;
    greenPwm = inDb ? ((up % 1000) < 200 ? 0.8f : 0.0f) : 0.9f;` : 'greenPwm = 0.9f;'}
  }
  `}

  if (state == ST_SENS_FAULT) buzzOn = false;
  if (buzzOn) noiseSuppressMs = 300;
  prevBuzz = buzzOn;
}

void tickLogic(uint16_t dtMs) {
  uint32_t now = millis();
  readSensors(now);
  if (noiseSuppressMs > 0) {
    noiseSuppressMs = (noiseSuppressMs > dtMs) ? (noiseSuppressMs - dtMs) : 0;
  }

  if (faultCount >= 3) {
    if (state != ST_SENS_FAULT) { preFaultState = state; setState(ST_SENS_FAULT); }
    return;
  }
  if (state == ST_SENS_FAULT) {
    ${T === 'pomodoro' ? 'setState(ST_IDLE);' : 'setState(pausedByUser ? ST_IDLE : ST_RUN);'}
    return;
  }

  ${T === 'pomodoro' ? `
  if (cfg_nalert && noiseSuppressMs == 0) {
    if (curNoise >= cfg_noise) {
      noiseHighMs += dtMs;
      noiseClearMs = 0;
      if (noiseHighMs >= 250) noiseAlert = true;
    } else if (curNoise < cfg_noise - 3) {
      noiseClearMs += dtMs;
      noiseHighMs = noiseHighMs > dtMs ? noiseHighMs - dtMs : 0;
      if (noiseAlert && noiseClearMs >= 1000) { noiseAlert = false; noiseHighMs = 0; }
    } else {
      noiseClearMs = 0;
    }
  } else if (!cfg_nalert) {
    noiseAlert = false;
  }
  if (state == ST_RUN) {
    uint32_t dec = (uint32_t)dtMs; // 真板 1x 真实秒走时
    remainingMs = remainingMs > dec ? remainingMs - dec : 0;
    if (remainingMs == 0) setState(ST_ALERT);
  } else if (state == ST_ALERT) {
    if ((uint32_t)(now - stateEnterMs) >= (uint32_t)cfg_alarm * 1000UL) setState(ST_LED_HOLD);
  }
  ` : T === 'soil_alarm' ? `
  if (!pausedByUser && state != ST_IDLE) {
    if (curSoil < cfg_soil) {
      recoveryMs = 0;
      if (state != ST_ALERT) setState(ST_ALERT);
    } else if (state == ST_ALERT) {
      if (curSoil >= cfg_soil + cfg_hyst) {
        recoveryMs += dtMs;
        if (recoveryMs >= 2000) { setState(ST_RUN); recoveryMs = 0; }
      } else recoveryMs = 0;
    }
  }
  ` : T === 'comfort' ? `
  if (!pausedByUser && state != ST_IDLE) {
    if (state != ST_ALERT && comfortBad(false)) {
      setState(ST_ALERT); recoveryMs = 0;
    } else if (state == ST_ALERT) {
      if (!comfortBad(true)) {
        recoveryMs += dtMs;
        if (recoveryMs >= 1500) { setState(ST_RUN); recoveryMs = 0; }
      } else recoveryMs = 0;
    }
  }
  ` : `
  if (pausedByUser) {
    lampHoldMs = 0; lampOnTarget = false;
  } else {
    bool dark = curLight < cfg_light;
    bool brightClear = curLight >= cfg_light + 5;
    if (dark && curMotion) lampHoldMs = (uint32_t)cfg_hold * 1000UL;
    else lampHoldMs = lampHoldMs > dtMs ? lampHoldMs - dtMs : 0;
    lampOnTarget = (dark && (curMotion || lampHoldMs > 0));
    if (brightClear) { lampHoldMs = 0; lampOnTarget = false; }
  }
  state = lampOnTarget ? ST_LAMP_ON : (pausedByUser ? ST_IDLE : ST_RUN);
  `}
}

void renderOled() {
  char l0[16], l1[16], l2[16], l3[16];
  float prog = 0.0f;
  bool hi = (state == ST_ALERT);
  l0[0] = l1[0] = l2[0] = l3[0] = '\\0';

  ${T === 'pomodoro' ? `
  snprintf(l0, sizeof(l0), "%s", state == ST_SENS_FAULT ? "MIC ERR" : (cfg_silent ? "FOCUS SILENT" : "FOCUS RING"));
  unsigned long sAll = (remainingMs + 999UL) / 1000UL;
  snprintf(l1, sizeof(l1), "%02lu:%02lu", sAll / 60UL, sAll % 60UL);
  if (state == ST_SENS_FAULT) snprintf(l2, sizeof(l2), "CHECK SENSOR");
  else if (state == ST_IDLE) snprintf(l2, sizeof(l2), "PRESS START");
  else if (state == ST_PAUSE) snprintf(l2, sizeof(l2), "PAUSED");
  else if (state == ST_RUN) snprintf(l2, sizeof(l2), "%s", noiseAlert ? "NOISE HIGH!" : (mutedUser ? "RUN MUTE ON" : "FOCUSING..."));
  else if (state == ST_ALERT) snprintf(l2, sizeof(l2), "%s", (cfg_silent || mutedUser) ? "SILENT RED!" : "TIME UP BEEP!");
  else snprintf(l2, sizeof(l2), "ACK START BTN");
  if (cfg_nalert) snprintf(l3, sizeof(l3), "N:%d/%ddB", curNoise, cfg_noise);
  else snprintf(l3, sizeof(l3), "%s", mutedUser ? "MUTED" : (cfg_silent ? "SILENT END" : "RING END"));
  prog = (state == ST_ALERT || state == ST_LED_HOLD) ? 1.0f : (1.0f - (float)remainingMs / (float)(durationMs ? durationMs : 1));
  ` : T === 'soil_alarm' ? `
  snprintf(l0, sizeof(l0), "%s", state == ST_SENS_FAULT ? "SOIL FAULT" : "SOIL GUARD");
  snprintf(l1, sizeof(l1), "SOIL %d%%", curSoil);
  if (state == ST_SENS_FAULT) snprintf(l2, sizeof(l2), "ERR %d/3", (int)faultCount);
  else if (state == ST_ALERT) {
    if (recoveryMs > 0) { int t10 = (int)(recoveryMs / 100UL); snprintf(l2, sizeof(l2), "HOLD %d.%dS", t10 / 10, t10 % 10); }
    else snprintf(l2, sizeof(l2), "DRY WATER NOW");
  } else snprintf(l2, sizeof(l2), "TH<%d%% CLR>%d", cfg_soil, cfg_soil + cfg_hyst);
  if (state == ST_SENS_FAULT) snprintf(l3, sizeof(l3), "CHECK WIRE");
  else if (mutedUser) snprintf(l3, sizeof(l3), "BUZ:MUTE LED:ON");
  else if (pausedByUser) snprintf(l3, sizeof(l3), "PAUSED");
  else snprintf(l3, sizeof(l3), "%s", state == ST_ALERT ? "RED+BUZZER" : "MONITORING");
  prog = curSoil / 100.0f;
  hi = (state == ST_ALERT || state == ST_SENS_FAULT);
  ` : T === 'comfort' ? `
  snprintf(l0, sizeof(l0), "%s", state == ST_SENS_FAULT ? "DHT FAULT" : "AIR DHT22");
  snprintf(l1, sizeof(l1), "%dC %d%%", curTemp, curRh);
  if (state == ST_SENS_FAULT) snprintf(l2, sizeof(l2), "SENS ERR %d/3", (int)faultCount);
  else if (state == ST_ALERT) {
    if (curRh < cfg_rlo) snprintf(l2, sizeof(l2), "HUM<%d%% LOW", cfg_rlo);
    else if (curTemp > cfg_thi) snprintf(l2, sizeof(l2), "TMP>%dC HOT", cfg_thi);
    else if (curRh > cfg_rhi) snprintf(l2, sizeof(l2), "HUM>%d%% WET", cfg_rhi);
    else snprintf(l2, sizeof(l2), "CHECK AIR");
  } else snprintf(l2, sizeof(l2), "COMFORT OK");
  if (mutedUser) snprintf(l3, sizeof(l3), "BUZ:MUTE");
  else snprintf(l3, sizeof(l3), "R>%d%% T<%dC", cfg_rlo, cfg_thi);
  prog = curRh / 100.0f;
  hi = (state == ST_ALERT || state == ST_SENS_FAULT);
  ` : `
  snprintf(l0, sizeof(l0), "NIGHT LAMP");
  snprintf(l1, sizeof(l1), "LAMP %d%%", (int)(pwmF * 100));
  if (curLight < cfg_light) snprintf(l2, sizeof(l2), "DARK %d%%<%d", curLight, cfg_light);
  else snprintf(l2, sizeof(l2), "LUX %d%% OK", curLight);
  if (pausedByUser) snprintf(l3, sizeof(l3), "MANUAL OFF");
  else if (curMotion) snprintf(l3, sizeof(l3), "PIR MOTION!");
  else if (lampHoldMs > 0) snprintf(l3, sizeof(l3), "HOLD %luS", (unsigned long)((lampHoldMs + 999UL) / 1000UL));
  else snprintf(l3, sizeof(l3), "STANDBY");
  prog = pwmF;
  hi = false;
  `}

  if (prog < 0) prog = 0; if (prog > 1) prog = 1;
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextWrap(false);
  oled.fillRect(0, 0, 128, 15, SSD1306_WHITE);
  oled.setTextColor(SSD1306_BLACK);
  oled.setCursor(max(2, (int)((128 - strlen(l0) * 6) / 2)), 4);
  oled.print(l0);

  if (hi) oled.fillRect(0, 18, 128, 12, SSD1306_WHITE);
  oled.setTextColor(hi ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor(max(2, (int)((128 - strlen(l1) * 6) / 2)), 20);
  oled.print(l1);

  oled.setTextColor(SSD1306_WHITE);
  oled.drawLine(0, 33, 127, 33, SSD1306_WHITE);
  oled.setCursor(2, 38); oled.print(l2);
  oled.setCursor(2, 49); oled.print(l3);
  oled.drawRect(0, 59, 128, 5, SSD1306_WHITE);
  int pw = (int)(prog * 126.0f + 0.5f);
  if (pw > 0) oled.fillRect(1, 60, pw, 3, SSD1306_WHITE);
  oled.display();
}

void handleSerial(char* s) {
  // Trim trailing CR/LF/spaces
  int len = (int)strlen(s);
  while (len > 0 && (s[len - 1] == ' ' || s[len - 1] == '\\r' || s[len - 1] == '\\n')) s[--len] = '\\0';
  if (len == 0) return;

  char* cmd = strtok(s, " ");
  if (!cmd) return;
  if (strcmp(cmd, "PING") == 0) {
    Serial.println(F("PONG HF1 ${spec.board.toUpperCase()}"));
    return;
  }
  if (strcmp(cmd, "GET") == 0 || strcmp(cmd, "STATUS") == 0) {
    bool r; float g; bool b;
    computeOutputs(millis(), 0, r, g, b);
    statusLine(r, g, b);
    return;
  }
  if (strcmp(cmd, "CMD") == 0) {
    char* sub = strtok(NULL, " ");
    if (!sub) { Serial.println(F("ERR USAGE CMD start|pause|mute|reset")); return; }
    int idx = -1;
    if (strcmp(sub, "start") == 0) idx = 0;
    else if (strcmp(sub, "pause") == 0) idx = 1;
    else if (strcmp(sub, "mute") == 0) idx = 2;
    else if (strcmp(sub, "reset") == 0) idx = 3;
    if (idx < 0) { Serial.print(F("ERR UNKNOWN_CMD ")); Serial.println(sub); return; }
    pressBtn((uint8_t)idx);
    bool r; float g; bool b;
    computeOutputs(millis(), 0, r, g, b);
    Serial.print(F("OK CMD ")); Serial.println(sub);
    statusLine(r, g, b);
    return;
  }
  if (strcmp(cmd, "SET") == 0) {
    bool any = false;
    char* tok;
    while ((tok = strtok(NULL, " ")) != NULL) {
      char* eq = strchr(tok, '=');
      if (!eq) continue;
      *eq = '\\0';
      const char* key = tok;
      float val = atof(eq + 1);
      if (strcmp(key, "dur") == 0) {
        cfg_dur = val < 0.2f ? 0.2f : (val > 180 ? 180 : val);
        durationMs = (uint32_t)(cfg_dur * 60000.0f);
        if (state == ST_IDLE) remainingMs = durationMs;
      } else if (strcmp(key, "alarm") == 0) cfg_alarm = (uint16_t)clampI((int)val, 1, 300);
      else if (strcmp(key, "silent") == 0) cfg_silent = val != 0;
      else if (strcmp(key, "nalert") == 0) cfg_nalert = val != 0;
      else if (strcmp(key, "noise") == 0) cfg_noise = clampI((int)val, 35, 105);
      else if (strcmp(key, "soil") == 0) cfg_soil = clampI((int)val, 5, 90);
      else if (strcmp(key, "light") == 0) cfg_light = clampI((int)val, 5, 95);
      else if (strcmp(key, "mute") == 0) mutedUser = val != 0;
      else continue;
      any = true;
    }
    if (any) Serial.println(F("OK SET applied")); else Serial.println(F("ERR USAGE SET key=value"));
    return;
  }
  Serial.print(F("ERR UNKNOWN "));
  Serial.println(cmd);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_R, OUTPUT); digitalWrite(PIN_LED_R, LOW);
  pinMode(PIN_LED_G, OUTPUT); digitalWrite(PIN_LED_G, LOW);
  ${buzz ? 'pinMode(PIN_BUZ, OUTPUT); digitalWrite(PIN_BUZ, LOW);' : ''}
  for (uint8_t i = 0; i < 4; i++) pinMode(BTN_PINS[i], INPUT_PULLUP);
  ${T === 'night_light' ? 'pinMode(PIN_PIR, INPUT);' : ''}
  ${!uno ? `analogReadResolution(12);
  ${T === 'pomodoro' ? 'analogSetPinAttenuation(PIN_MIC, 11);' : T === 'soil_alarm' ? 'analogSetPinAttenuation(PIN_SOIL, 11);' : T === 'night_light' ? 'analogSetPinAttenuation(PIN_LDR, 11);' : '// DHT22 is digital'}` : ''}
  ${uno ? 'Wire.begin();' : 'Wire.begin(PIN_SDA, PIN_SCL);'}
  Wire.setClock(400000);
  if (!oled.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("WARN OLED not found at 0x3C (check wiring), running headless"));
  } else {
    oled.clearDisplay();
    oled.display();
  }
  ${T === 'comfort' ? 'dht.begin();' : ''}
  bootMs = lastTick = stateEnterMs = millis();
  lastDhtRead = bootMs - 2100UL;
  Serial.println(F("PONG HF1 READY"));
}

void loop() {
  uint32_t now = millis();
  uint32_t dtRaw = now - lastTick;
  lastTick = now;
  uint16_t dtMs = dtRaw > 250 ? 250 : (uint16_t)dtRaw;

  // Non-blocking serial byte reader
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\\n' || c == '\\r') {
      if (serialLen > 0) {
        serialBuf[serialLen] = '\\0';
        handleSerial(serialBuf);
        serialLen = 0;
      }
    } else if (serialLen < sizeof(serialBuf) - 1) {
      serialBuf[serialLen++] = c;
    }
  }

  // Button debounce
  for (uint8_t i = 0; i < 4; i++) {
    bool raw = digitalRead(BTN_PINS[i]);
    if (raw != btnLastRaw[i]) { btnLastRaw[i] = raw; btnChangeMs[i] = now; }
    if (now - btnChangeMs[i] >= 30UL && raw != btnStable[i]) {
      btnStable[i] = raw;
      if (raw == LOW) pressBtn(i);
    }
  }

  ${T === 'pomodoro' ? 'pollMicWindow(now);\n  ' : ''}tickLogic(dtMs);
  bool redOn; float greenPwm; bool buzzOn;
  computeOutputs(now, dtMs, redOn, greenPwm, buzzOn);

  digitalWrite(PIN_LED_R, redOn ? HIGH : LOW);
  ${T === 'night_light' ? `analogWrite(PIN_LED_G, (int)(greenPwm * 255.0f));` : 'digitalWrite(PIN_LED_G, greenPwm > 0.4f ? HIGH : LOW);'}
  ${buzz ? 'digitalWrite(PIN_BUZ, buzzOn ? HIGH : LOW);' : ''}

  if (now - lastRender >= 120UL) {
    lastRender = now;
    renderOled();
  }
  if (now - lastStatus >= 1000UL) {
    lastStatus = now;
    statusLine(redOn, greenPwm, buzzOn);
  }
}
`;
}


