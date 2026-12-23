import type { HardwareSpec } from '../types';
import { buildMpyFontHex } from './font5x7';
import { usesBuzzer } from './templates';

function mpyPin(pin: string): number {
  if (pin.startsWith('A')) return 14 + Number(pin.slice(1));
  return Number(pin);
}

export function buildSsd1306Py(): string {
  const fontHex = buildMpyFontHex();
  return `# ssd1306.py - Minimal SSD1306 I2C driver for MicroPython (MIT License)
# Includes embedded 5x7-in-8x8 ASCII font (codes 32..90). Yellow/blue top bar compatible.
import framebuf

_FONT = bytes.fromhex('${fontHex}')

class SSD1306_I2C(framebuf.FrameBuffer):
    def __init__(self, width, height, i2c, addr=0x3C):
        self.i2c = i2c
        self.addr = addr
        self.width = width
        self.height = height
        self.temp = bytearray(2)
        self.pages = height // 8
        self.buf = bytearray(1025)
        self.buf[0] = 0x40
        self.mv = memoryview(self.buf)
        super().__init__(self.mv[1:], width, height, framebuf.MONO_VLSB)
        self.init_display()

    def write_cmd(self, cmd):
        self.temp[0] = 0x80
        self.temp[1] = cmd
        self.i2c.writeto(self.addr, self.temp)

    def init_display(self):
        for cmd in (0xAE, 0x20, 0x00, 0xB0, 0xC8, 0x00, 0x10, 0x40, 0x81, 0x7F,
                    0xA1, 0xA6, 0xA8, 0x3F, 0xA4, 0xD3, 0x00, 0xD5, 0x80,
                    0xD9, 0xF1, 0xDA, 0x12, 0xDB, 0x40, 0x8D, 0x14, 0x2E, 0xAF):
            self.write_cmd(cmd)
        self.fill(0)
        self.show()

    def poweroff(self):
        self.write_cmd(0xAE)

    def contrast(self, val):
        self.write_cmd(0x81)
        self.write_cmd(val)

    def show(self):
        self.write_cmd(0x21)
        self.write_cmd(0)
        self.write_cmd(self.width - 1)
        self.write_cmd(0x22)
        self.write_cmd(0)
        self.write_cmd(self.pages - 1)
        self.i2c.writeto(self.addr, self.buf)

    def text(self, string, x, y, col=1):
        s = string.upper()
        clean = []
        for ch in s:
            o = ord(ch)
            clean.append(ch if 32 <= o <= 90 else '?')
        # Use built-in glyph blitter from our embedded table
        for idx, ch in enumerate(clean):
            gx = x + idx * 8
            if gx > self.width - 5:
                break
            base = (ord(ch) - 32) * 8
            for row in range(8):
                bits = _FONT[base + row]
                for colbit in range(5):
                    if bits & (1 << (7 - colbit)):
                        self.pixel(gx + colbit, y + row, col)
            # blank separator column
            for row in range(8):
                self.pixel(gx + 5, y + row, 0)
                self.pixel(gx + 6, y + row, 0)
                self.pixel(gx + 7, y + row, 0)
`;
}

export function generateMicroPython(spec: HardwareSpec): string {
  const p = spec.pins;
  const v = spec.params;
  const N = (x: string) => String(mpyPin(x));
  const buzz = usesBuzzer(spec);
  const T = spec.template;

  const headerPins = [
    `OLED  SDA->${p.oledSda} SCL->${p.oledScl} VCC->${spec.board === 'esp32' ? '3V3' : '5V'}`,
    `LED_R GPIO${p.ledRed} (串220Ω)   LED_MAIN GPIO${p.ledGreen} (串220Ω)`,
    buzz ? `BUZ   GPIO${p.buzzer} (有源模块 I/O)` : `BUZ   本模板未使用`,
    `BTN   START=${p.btnStart} PAUSE=${p.btnPause} MUTE=${p.btnMute} RESET=${p.btnReset} (另一端接GND)`,
  ].join('\n#   ');

  const pinDefs = `SDA_PIN = ${N(p.oledSda)}   # 接线 ${p.oledSda}
SCL_PIN = ${N(p.oledScl)}  # 接线 ${p.oledScl}
LED_R_PIN = ${N(p.ledRed)}
LED_G_PIN = ${N(p.ledGreen)}
${buzz ? `BUZ_PIN = ${N(p.buzzer)}` : ''}
BTN_PINS = (${N(p.btnStart)}, ${N(p.btnPause)}, ${N(p.btnMute)}, ${N(p.btnReset)})`;

  let sensorDefs = '';
  if (T === 'pomodoro') {
    sensorDefs = `MIC_ADC = ADC(Pin(${N(p.sound)}))
MIC_ADC.atten(ADC.ATTN_11DB)  # 必须设 11dB 满量程 (~3.1V)，并用 read_u16() 读取`;
  } else if (T === 'soil_alarm') {
    sensorDefs = `SOIL_ADC = ADC(Pin(${N(p.soil)}))
SOIL_ADC.atten(ADC.ATTN_11DB)`;
  } else if (T === 'comfort') {
    sensorDefs = `import dht\nDHT_SENSOR = dht.DHT22(Pin(${N(p.dht)}))`;
  } else {
    sensorDefs = `PIR_PIN = Pin(${N(p.pir)}, Pin.IN)
LDR_ADC = ADC(Pin(${N(p.ldr)}))
LDR_ADC.atten(ADC.ATTN_11DB)`;
  }

  const cfgInit = `cfg = {
    'dur': ${v.durationMin},       # 番茄时长(分钟)
    'alarm': ${v.alarmSec},        # 报警持续(秒, 真实时间)
    'silent': ${v.silentFinish ? 1 : 0}, # 静音到点仅红灯闪
    'nalert': ${v.noiseAlert ? 1 : 0},   # 噪音超标红灯提醒
    'noise': ${v.noiseDb},         # 噪音阈值(dB)
    'soil': ${v.soilTh},           # 土壤湿度阈值(%)
    'hyst': ${v.hyst},             # 撤防迟滞(%)
    'light': ${v.lightTh},         # 暗光阈值(%)
    'hold': ${v.holdSec},          # 人走后保持(秒)
    'tlo': ${v.tempLo}, 'thi': ${v.tempHi}, 'rlo': ${v.rhLo}, 'rhi': ${v.rhHi},
}`;
  // Avoid Python dict formatting differences: booleans as 1/0 ints, floats ok
  const cfgInitClean = cfgInit.replace(/True/g, '1').replace(/False/g, '0');

  return `# -*- coding: utf-8 -*-
# =============================================================
# ${spec.title}
# MicroPython 固件 · 由造机台 Hardware Forge 生成
# 板卡: ${spec.board === 'esp32' ? 'ESP32-WROOM-32 经典版 (勿套用到C3/S3)' : 'MicroPython 兼容板 (Uno 建议 Arduino C++)'}
# 接线摘要:
#   ${headerPins}
# 串口协议 (115200 8N1, 文本行):
#   PING                 -> PONG HF1
#   GET                  -> STATUS ...
#   CMD start|pause|mute|reset
#   SET dur=25 silent=1 nalert=1 soil=30 noise=65 light=30 alarm=12 mute=1
# 每 1 秒自动上报一行: STATUS mode=... rem=... ...
# 说明: 全程非阻塞状态机；倒计时倍速仅供网页仿真，真板按真实秒走时。
# =============================================================
from machine import Pin, SoftI2C, ADC${T === 'night_light' ? ', PWM' : ''}
import time
import sys
import select
import ssd1306

${pinDefs}

${sensorDefs}

${buzz ? `buzzer = Pin(BUZ_PIN, Pin.OUT, value=0)` : '# 本模板不使用蜂鸣器'}
led_r = Pin(LED_R_PIN, Pin.OUT, value=0)
${T === 'night_light' ? `led_g = PWM(Pin(LED_G_PIN), freq=1000)\ndef write_led_g(pwm01):\n    try:\n        led_g.duty_u16(int(pwm01 * 65535))\n    except AttributeError:\n        led_g.duty(int(pwm01 * 1023))` : 'led_g = Pin(LED_G_PIN, Pin.OUT, value=0)'}

i2c = SoftI2C(scl=Pin(SCL_PIN), sda=Pin(SDA_PIN), freq=400000)
try:
    oled = ssd1306.SSD1306_I2C(128, 64, i2c, addr=0x3C)
except OSError:
    oled = ssd1306.SSD1306_I2C(128, 64, i2c, addr=0x3D)

class Btn:
    def __init__(self, pin):
        self.p = Pin(pin, Pin.IN, Pin.PULL_UP)
        self.stable = self.p.value()
        self.last_raw = self.stable
        self.t_change = time.ticks_ms()

    def pressed(self):
        now = time.ticks_ms()
        raw = self.p.value()
        if raw != self.last_raw:
            self.last_raw = raw
            self.t_change = now
        if time.ticks_diff(now, self.t_change) >= 30 and raw != self.stable:
            self.stable = raw
            return raw == 0
        return False

btns = [Btn(x) for x in BTN_PINS]  # 0:start 1:pause 2:mute 3:reset

${cfgInitClean}
state = 'IDLE' if ${T === 'pomodoro' ? 'True' : 'False'} else 'RUN'
paused_by_user = False
remaining_ms = int(cfg['dur'] * 60000)
state_t0 = time.ticks_ms()
last_tick = state_t0
muted_user = False
fault_count = 0
last_poll = time.ticks_ms()
noise_high_ms = 0
noise_clear_ms = 0
noise_alert = False
noise_suppress_ms = 0
recovery_ms = 0
lamp_hold_ms = 0
pwm_f = 0.0
lamp_on_target = False

# 传感器滤波后有效值
cur_noise = 45
cur_soil = 50
cur_rh = 50
cur_temp = 25
cur_light = 60
cur_motion = 0
pre_fault_state = 'IDLE'
last_dht_read = time.ticks_ms() - 3000
mic_min_v = 65535
mic_max_v = 0
last_mic_sample = time.ticks_ms()
last_mic_win = time.ticks_ms()


def poll_mic_window(now):
    global mic_min_v, mic_max_v, last_mic_sample, last_mic_win, cur_noise, fault_count
    if time.ticks_diff(now, last_mic_sample) >= 6:
        last_mic_sample = now
        raw = MIC_ADC.read_u16()
        if raw < mic_min_v:
            mic_min_v = raw
        if raw > mic_max_v:
            mic_max_v = raw
    if time.ticks_diff(now, last_mic_win) >= 100:
        last_mic_win = now
        vpp = mic_max_v - mic_min_v
        # print('MIC_VPP', vpp)  # 校准安静/吵闹 Vpp 时取消注释
        mic_min_v = 65535
        mic_max_v = 0
        cur_noise = clamp(35 + (vpp - MIC_VPP_QUIET) * 60 // (MIC_VPP_LOUD - MIC_VPP_QUIET), 35, 100)
        fault_count = 0

# 标定常量（首次使用请按实测 AD 值修改；取消下方 print 注释可查看原始值）
SOIL_DRY_RAW = ${spec.board === 'uno' ? '16000' : '42000'}   # 探头在空气中/完全干燥时的 read_u16()
SOIL_WET_RAW = ${spec.board === 'uno' ? '45000' : '18000'}   # 探头浸入清水时的 read_u16()
# 注意：LM393 麦克风模块 AO 是带直流偏置的交流波形，必须测短窗口峰峰值(Vpp)而非单点值！
MIC_VPP_QUIET = 2500    # 安静房间典型 100ms 峰峰值（按 read_u16 量程）
MIC_VPP_LOUD = 22000    # 明显吵闹典型 100ms 峰峰值
LDR_DARK_RAW = 8000
LDR_BRIGHT_RAW = 58000


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def set_state(new_s):
    global state, state_t0
    if state != new_s:
        state = new_s
        state_t0 = time.ticks_ms()


def press_btn(idx):
    global remaining_ms, paused_by_user, muted_user
    if idx == 2:
        muted_user = not muted_user
        return
    if idx == 3:
        reset_all()
        return
    ${T === 'pomodoro' ? `if idx == 0:
        paused_by_user = False
        if state in ('ALERT', 'LED_HOLD'):
            remaining_ms = int(cfg['dur'] * 60000)
            set_state('RUN')
        elif state in ('IDLE', 'PAUSE'):
            if remaining_ms <= 0:
                remaining_ms = int(cfg['dur'] * 60000)
            set_state('RUN')
    elif idx == 1:
        if state == 'RUN':
            set_state('PAUSE')
        elif state == 'PAUSE':
            set_state('RUN')` : `if idx == 0:
        paused_by_user = False
        set_state('RUN')
    elif idx == 1:
        paused_by_user = not paused_by_user
        set_state('IDLE' if paused_by_user else 'RUN')`}


def reset_all():
    global remaining_ms, muted_user, paused_by_user, fault_count, recovery_ms, noise_alert, lamp_hold_ms, pwm_f
    remaining_ms = int(cfg['dur'] * 60000)
    muted_user = False
    paused_by_user = False
    fault_count = 0
    recovery_ms = 0
    noise_alert = False
    lamp_hold_ms = 0
    pwm_f = 0.0
    set_state('${T === 'pomodoro' ? 'IDLE' : 'RUN'}')


def read_sensors(now):
    global last_poll, last_dht_read, fault_count, cur_noise, cur_soil, cur_rh, cur_temp, cur_light, cur_motion
    if time.ticks_diff(now, last_poll) < ${T === 'comfort' ? 650 : 150}:
        return
    last_poll = now
    try:
        ${T === 'pomodoro' ? `pass  # 麦克风由 poll_mic_window 以 100ms 峰峰值窗口采集` : T === 'soil_alarm' ? `raw = SOIL_ADC.read_u16()
        # print('SOIL_RAW', raw)  # 校准时取消注释
        pct = (SOIL_DRY_RAW - raw) * 100 // (SOIL_DRY_RAW - SOIL_WET_RAW)
        cur_soil = clamp(pct, 0, 100)` : T === 'comfort' ? `if time.ticks_diff(now, last_dht_read) >= 2000:
            last_dht_read = now
            DHT_SENSOR.measure()
            cur_temp = int(DHT_SENSOR.temperature())
            cur_rh = int(DHT_SENSOR.humidity())` : `cur_motion = PIR_PIN.value()
        raw = LDR_ADC.read_u16()
        cur_light = clamp((raw - LDR_DARK_RAW) * 100 // (LDR_BRIGHT_RAW - LDR_DARK_RAW), 0, 100)`}
        fault_count = 0
    except OSError:
        fault_count = min(3, fault_count + 1)  # 保留上次有效读数，禁止把异常值当 0 误报


${T === 'comfort' ? `def comfort_bad(margin):
    m_h = 2 if margin else 0
    if cur_rh < cfg['rlo'] + m_h or cur_rh > cfg['rhi'] - m_h:
        return True
    if cur_temp < cfg['tlo'] + m_h or cur_temp > cfg['thi'] - m_h:
        return True
    return False


` : ''}
def status_line(red_on, green_pwm, buzz_on):
    ${T === 'pomodoro' ? "val, th = cur_noise, cfg['noise']" : T === 'soil_alarm' ? "val, th = cur_soil, cfg['soil']" : T === 'comfort' ? "val, th = cur_rh, cfg['rlo']" : "val, th = cur_light, cfg['light']"}
    return 'STATUS mode=%s rem=%d muted=%d red=%d green=%d buzz=%d val=%d th=%d' % (
        state, remaining_ms // 1000 + 1 if remaining_ms > 0 else 0, 1 if muted_user else 0,
        1 if red_on else 0, int(green_pwm * 100), 1 if buzz_on else 0, val, th)


def handle_serial(line):
    global remaining_ms, muted_user
    s = line.strip()
    if not s:
        return
    if s == 'PING':
        print('PONG HF1 ${spec.board.toUpperCase()}')
    elif s in ('GET', 'STATUS'):
        r, g, b = compute_outputs(time.ticks_ms(), 0)
        print(status_line(r, g, b))
    elif s.startswith('CMD '):
        cmd = s[4:].strip().lower()
        mp = {'start': 0, 'pause': 1, 'mute': 2, 'reset': 3}
        if cmd in mp:
            press_btn(mp[cmd])
            r, g, b = compute_outputs(time.ticks_ms(), 0)
            print('OK CMD ' + cmd.upper())
            print(status_line(r, g, b))
        else:
            print('ERR UNKNOWN_CMD ' + cmd)
    elif s.startswith('SET '):
        applied = []
        for tok in s[4:].split():
            if '=' not in tok:
                continue
            k, v = tok.split('=', 1)
            try:
                fv = float(v)
            except ValueError:
                continue
            if k == 'dur':
                cfg['dur'] = clamp(fv, 0.2, 180)
                if state == 'IDLE':
                    remaining_ms = int(cfg['dur'] * 60000)
            elif k == 'alarm':
                cfg['alarm'] = clamp(int(fv), 1, 300)
            elif k == 'silent':
                cfg['silent'] = 1 if fv != 0 else 0
            elif k == 'nalert':
                cfg['nalert'] = 1 if fv != 0 else 0
            elif k == 'noise':
                cfg['noise'] = clamp(int(fv), 35, 105)
            elif k == 'soil':
                cfg['soil'] = clamp(int(fv), 5, 90)
            elif k == 'light':
                cfg['light'] = clamp(int(fv), 5, 95)
            elif k == 'mute':
                muted_user = fv != 0
            else:
                continue
            applied.append(k)
        if applied:
            print('OK SET ' + ','.join(applied))
        else:
            print('ERR USAGE SET key=value')
    else:
        print('ERR UNKNOWN ' + s[:24])


def compute_outputs(now, dt_ms):
    global recovery_ms, noise_high_ms, noise_clear_ms, noise_alert, noise_suppress_ms, lamp_hold_ms, pwm_f, lamp_on_target, remaining_ms
    el = time.ticks_diff(now, state_t0)
    up = time.ticks_diff(now, start_uptime_t0)

    red_on = False
    if state == 'ALERT':
        red_on = (el % 300) < 190
    elif state == 'LED_HOLD':
        red_on = (el % 1000) < 160
    elif state == 'SENS_FAULT':
        red_on = (el % 600) < 90

    buzz_on = False
    ${buzz ? `
    if state == 'ALERT' and not muted_user` + (T === 'pomodoro' ? " and not cfg['silent']" : '') + `:
        ${T === 'pomodoro' ? 'buzz_on = (el % 360) < 180' : T === 'soil_alarm' ? 'buzz_on = (el % 500) < 300' : 'buzz_on = (el % 900) < 150 or (240 <= (el % 900) < 390)'}
    if buzz_on:
        noise_suppress_ms = 300
    ` : '# 无蜂鸣器输出'}

    green_pwm = 0.0
    ${T === 'pomodoro' ? `
    if state == 'RUN':
        green_pwm = 0.85 if (up % 1200) < 900 else 0.2
    elif state == 'PAUSE':
        green_pwm = 0.8 if (up % 800) < 200 else 0.0
    else:
        green_pwm = 0.25
    ` : T === 'night_light' ? `
    target = 0.85 if lamp_on_target else 0.0
    rate = 1.6 if target > pwm_f else 1.1
    step = rate * dt_ms / 1000.0
    if pwm_f < target:
        pwm_f = min(target, pwm_f + step)
    else:
        pwm_f = max(target, pwm_f - step)
    green_pwm = pwm_f
    ` : T === 'soil_alarm' ? `
    if state == 'RUN':
        in_db = cur_soil < cfg['soil'] + cfg['hyst']
        green_pwm = (0.8 if (up % 1000) < 200 else 0.0) if in_db else 0.9
    ` : `
    if state == 'RUN':
        green_pwm = 0.9
    `}

    ${T === 'pomodoro' ? `
    # 噪音报警单独节拍叠加
    if noise_alert and not red_on:
        if (up % 800) < 200:
            red_on = True
    ` : ''}

    return red_on, green_pwm, buzz_on


start_uptime_t0 = time.ticks_ms()

# 非阻塞串口轮询
poller = select.poll()
poller.register(sys.stdin, select.POLLIN)


def tick(dt_ms):
    global remaining_ms, recovery_ms, state, noise_high_ms, noise_clear_ms, noise_alert, lamp_hold_ms, lamp_on_target, pre_fault_state, fault_count, noise_suppress_ms
    now = time.ticks_ms()
    read_sensors(now)
    dt_real = dt_ms

    # 噪音屏蔽计时衰减
    if noise_suppress_ms > 0:
        noise_suppress_ms = max(0, noise_suppress_ms - dt_real)

    if fault_count >= 3:
        if state != 'SENS_FAULT':
            pre_fault_state = state
            set_state('SENS_FAULT')
        return

    if state == 'SENS_FAULT':
        ${T === 'pomodoro' ? "set_state('IDLE')" : "set_state('IDLE' if paused_by_user else 'RUN')"}
        return

    ${T === 'pomodoro' ? `
    if cfg['nalert'] and noise_suppress_ms <= 0:
        if cur_noise >= cfg['noise']:
            noise_high_ms += dt_real
            noise_clear_ms = 0
            if noise_high_ms >= 250:
                noise_alert = True
        elif cur_noise < cfg['noise'] - 3:
            noise_clear_ms += dt_real
            noise_high_ms = max(0, noise_high_ms - dt_real)
            if noise_alert and noise_clear_ms >= 1000:
                noise_alert = False
                noise_high_ms = 0
        else:
            noise_clear_ms = 0
    elif not cfg['nalert']:
        noise_alert = False

    if state == 'RUN':
        remaining_ms = max(0, remaining_ms - dt_real)
        if remaining_ms == 0:
            set_state('ALERT')
    elif state == 'ALERT':
        if time.ticks_diff(now, state_t0) >= cfg['alarm'] * 1000:
            set_state('LED_HOLD')
    ` : T === 'soil_alarm' ? `
    if not paused_by_user and state != 'IDLE':
        if cur_soil < cfg['soil']:
            recovery_ms = 0
            if state != 'ALERT':
                set_state('ALERT')
        elif state == 'ALERT':
            if cur_soil >= cfg['soil'] + cfg['hyst']:
                recovery_ms += dt_real
                if recovery_ms >= 2000:
                    set_state('RUN')
                    recovery_ms = 0
            else:
                recovery_ms = 0
    ` : T === 'comfort' ? `
    if not paused_by_user and state != 'IDLE':
        if state != 'ALERT' and comfort_bad(False):
            set_state('ALERT')
            recovery_ms = 0
        elif state == 'ALERT':
            if not comfort_bad(True):
                recovery_ms += dt_real
                if recovery_ms >= 1500:
                    set_state('RUN')
                    recovery_ms = 0
            else:
                recovery_ms = 0
    ` : `
    if paused_by_user:
        lamp_hold_ms = 0
        lamp_on_target = False
    else:
        dark = cur_light < cfg['light']
        bright_clear = cur_light >= cfg['light'] + 5
        if dark and cur_motion:
            lamp_hold_ms = cfg['hold'] * 1000
        else:
            lamp_hold_ms = max(0, lamp_hold_ms - dt_real)
        lamp_on_target = bool(dark and (cur_motion or lamp_hold_ms > 0))
        if bright_clear:
            lamp_hold_ms = 0
            lamp_on_target = False
    state = 'LAMP_ON' if lamp_on_target else ('IDLE' if paused_by_user else 'RUN')
    `}


def fmt_mmss(ms):
    s = (ms + 999) // 1000
    return '%02d:%02d' % (s // 60, s % 60)


def render_oled(red_on):
    global paused_by_user
    l0 = l1 = l2 = l3 = ''
    prog = 0.0
    hi = state == 'ALERT'
    ${T === 'pomodoro' ? `
    l0 = 'MIC ERR' if state == 'SENS_FAULT' else ('FOCUS SILENT' if cfg['silent'] else 'FOCUS RING')
    l1 = fmt_mmss(remaining_ms)
    if state == 'SENS_FAULT':
        l2 = 'CHECK SENSOR'
    elif state == 'IDLE':
        l2 = 'PRESS START'
    elif state == 'PAUSE':
        l2 = 'PAUSED'
    elif state == 'RUN':
        l2 = 'NOISE HIGH!' if noise_alert else ('RUN MUTE ON' if muted_user else 'FOCUSING...')
    elif state == 'ALERT':
        l2 = 'SILENT RED!' if (cfg['silent'] or muted_user) else 'TIME UP BEEP!'
    else:
        l2 = 'ACK START BTN'
    l3 = ('N:%d/%ddB' % (cur_noise, cfg['noise'])) if cfg['nalert'] else ('MUTED' if muted_user else ('SILENT END' if cfg['silent'] else 'RING END'))
    prog = 1.0 if state in ('ALERT', 'LED_HOLD') else clamp(1.0 - remaining_ms / max(1, int(cfg['dur'] * 60000)), 0.0, 1.0)
    ` : T === 'soil_alarm' ? `
    l0 = 'SOIL FAULT' if state == 'SENS_FAULT' else 'SOIL GUARD'
    l1 = 'SOIL %d%%' % cur_soil
    if state == 'SENS_FAULT':
        l2 = 'ERR %d/3' % fault_count
    elif state == 'ALERT':
        l2 = ('HOLD %.1fS' % (recovery_ms / 1000.0)) if recovery_ms > 0 else 'DRY WATER NOW'
    else:
        l2 = 'TH<%d%% CLR>%d' % (cfg['soil'], cfg['soil'] + cfg['hyst'])
    l3 = 'CHECK WIRE' if state == 'SENS_FAULT' else ('BUZ:MUTE LED:ON' if muted_user else ('PAUSED' if paused_by_user else ('RED+BUZZER' if state == 'ALERT' else 'MONITORING')))
    prog = clamp(cur_soil / 100.0, 0.0, 1.0)
    hi = state in ('ALERT', 'SENS_FAULT')
    ` : T === 'comfort' ? `
    l0 = 'DHT FAULT' if state == 'SENS_FAULT' else 'AIR DHT22'
    l1 = '%dC %d%%' % (cur_temp, cur_rh)
    if state == 'SENS_FAULT':
        l2 = 'SENS ERR %d/3' % fault_count
    elif state == 'ALERT':
        if cur_rh < cfg['rlo']:
            l2 = 'HUM<%d%% LOW' % cfg['rlo']
        elif cur_temp > cfg['thi']:
            l2 = 'TMP>%dC HOT' % cfg['thi']
        elif cur_rh > cfg['rhi']:
            l2 = 'HUM>%d%% WET' % cfg['rhi']
        else:
            l2 = 'CHECK AIR'
    else:
        l2 = 'COMFORT OK'
    l3 = 'BUZ:MUTE' if muted_user else ('R>%d%% T<%dC' % (cfg['rlo'], cfg['thi']))
    prog = clamp(cur_rh / 100.0, 0.0, 1.0)
    hi = state in ('ALERT', 'SENS_FAULT')
    ` : `
    l0 = 'NIGHT LAMP'
    l1 = 'LAMP %d%%' % int(pwm_f * 100)
    l2 = ('DARK %d%%<%d' % (cur_light, cfg['light'])) if cur_light < cfg['light'] else ('LUX %d%% OK' % cur_light)
    l3 = 'MANUAL OFF' if paused_by_user else ('PIR MOTION!' if cur_motion else (('HOLD %dS' % ((lamp_hold_ms + 999) // 1000)) if lamp_hold_ms > 0 else 'STANDBY'))
    prog = pwm_f
    hi = False
    `}

    oled.fill(0)
    oled.fill_rect(0, 0, 128, 15, 1)
    oled.text(l0[:15], max(2, (128 - len(l0[:15]) * 8) // 2), 4, 0)
    s1 = l1[:15]
    if hi:
        oled.fill_rect(0, 18, 128, 12, 1)
        oled.text(s1, max(2, (128 - len(s1) * 8) // 2), 20, 0)
    else:
        oled.text(s1, max(2, (128 - len(s1) * 8) // 2), 20, 1)
    oled.hline(0, 33, 128, 1)
    oled.text(l2[:15], 2, 38, 1)
    oled.text(l3[:15], 2, 49, 1)
    oled.rect(0, 59, 128, 5, 1)
    pw = int(clamp(prog, 0, 1) * 126)
    if pw > 0:
        oled.fill_rect(1, 60, pw, 3, 1)
    oled.show()


def main():
    global last_tick
    last_render = 0
    last_status = 0
    rx_line = ''
    while True:
        now = time.ticks_ms()
        dt = time.ticks_diff(now, last_tick)
        last_tick = now
        dt = clamp(dt, 0, 250)

        # 串口按字节非阻塞读取（兼容 MicroPython 返回 bytes 的情况，防半行阻塞）
        while poller.poll(0):
            ch = sys.stdin.read(1)
            if not ch:
                break
            if isinstance(ch, (bytes, bytearray)):
                ch = chr(ch[0])
            if ch == '\\n' or ch == '\\r':
                if rx_line:
                    handle_serial(rx_line)
                    rx_line = ''
            elif len(rx_line) < 96:
                rx_line += ch

        # 按键消抖
        for i, b in enumerate(btns):
            if b.pressed():
                press_btn(i)

        ${T === 'pomodoro' ? 'poll_mic_window(now)\n        ' : ''}tick_logic(dt)
        red_on, green_pwm, buzz_on = compute_outputs(now, dt)

        led_r.value(1 if red_on else 0)
        ${T === 'night_light' ? 'write_led_g(green_pwm)' : 'led_g.value(1 if green_pwm > 0.4 else 0)'}
        ${buzz ? 'buzzer.value(1 if buzz_on else 0)' : '# no buzzer'}

        if time.ticks_diff(now, last_render) >= 120:
            last_render = now
            render_oled(red_on)
        if time.ticks_diff(now, last_status) >= 1000:
            last_status = now
            print(status_line(red_on, green_pwm, buzz_on))


# 兼容内部命名：tick 内含传感器与状态推进
tick_logic = tick

try:
    main()
except KeyboardInterrupt:
    led_r.value(0)
    ${buzz ? 'buzzer.value(0)' : ''}
    ${T === 'night_light' ? 'write_led_g(0)' : 'led_g.value(0)'}
`;
}
