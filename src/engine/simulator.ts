import type { HardwareSpec, PinLevel, RunMode, SensorInputs, SimEvent, SimSnapshot } from '../types';
import { TEMPLATES, usesBuzzer } from './templates';

export type ButtonId = 'start' | 'pause' | 'mute' | 'reset';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function mmss(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class SimulatorEngine {
  spec: HardwareSpec;
  sensors: SensorInputs;
  speed = 1;
  mode: RunMode = 'IDLE';
  remainingMs = 25 * 60 * 1000;
  durationMs = 25 * 60 * 1000;

  private uptimeMs = 0;
  private simClockMs = 0;
  private stateRealMs = 0;
  private mutedUser = false;
  private pausedByUser = false;
  private preFaultMode: RunMode = 'IDLE';

  // Effective (last successfully read) sensor values
  private eff: SensorInputs;
  private pollAccumMs = 0;
  private faultCount = 0;
  private recoveryMs = 0;
  private noiseHighMs = 0;
  private noiseClearMs = 0;
  private noiseAlertActive = false;
  private noiseSuppressMs = 0;
  private wasBuzzerOn = false;
  private lampHoldMs = 0;
  private pwmCurrent = 0;
  private lampDesired = false;

  private btnPressedUntil: Record<ButtonId, number> = { start: 0, pause: 0, mute: 0, reset: 0 };

  private events: SimEvent[] = [];
  private eventSeq = 0;
  private snap: SimSnapshot;
  private outRed = false;
  private outGreenPwm = 0;
  private outBuzz = false;

  constructor(spec: HardwareSpec) {
    this.spec = spec;
    this.sensors = { ...TEMPLATES[spec.template].defaultSensors };
    this.eff = { ...this.sensors };
    this.durationMs = spec.params.durationMin * 60 * 1000;
    this.remainingMs = this.durationMs;
    this.mode = spec.template === 'pomodoro' ? 'IDLE' : 'RUN';
    this.pushEvent('硬件数字孪生已装载，固件状态机就绪', 'ok');
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  private pushEvent(text: string, kind: SimEvent['kind'] = 'info') {
    this.events.push({ id: ++this.eventSeq, t: Math.round(this.uptimeMs / 100) / 10, text, kind });
    if (this.events.length > 60) this.events.splice(0, this.events.length - 60);
  }

  private enterMode(m: RunMode, reason?: string, kind: SimEvent['kind'] = 'info') {
    if (this.mode === m) return;
    this.mode = m;
    this.stateRealMs = 0;
    if (reason) this.pushEvent(reason, kind);
  }

  setSpec(next: HardwareSpec) {
    const prevTemplate = this.spec.template;
    this.spec = next;
    this.durationMs = next.params.durationMin * 60 * 1000;
    if (prevTemplate !== next.template) {
      this.sensors = { ...TEMPLATES[next.template].defaultSensors };
      this.eff = { ...this.sensors };
      this.remainingMs = this.durationMs;
      this.mutedUser = false;
      this.pausedByUser = false;
      this.faultCount = 0;
      this.recoveryMs = 0;
      this.noiseAlertActive = false;
      this.noiseHighMs = 0;
      this.lampHoldMs = 0;
      this.pwmCurrent = 0;
      this.mode = next.template === 'pomodoro' ? 'IDLE' : 'RUN';
      this.stateRealMs = 0;
      this.pushEvent(`已切换模板：${TEMPLATES[next.template].name}，电路与固件已同步重编译`, 'ok');
    } else {
      if (next.template === 'pomodoro' && (this.mode === 'IDLE' || this.mode === 'PAUSE')) {
        this.remainingMs = this.durationMs;
      }
      if (next.params.durationMin !== Math.round(this.durationMs / 60000) && next.template === 'pomodoro') {
        // handled via remainingMs above when IDLE
      }
      this._evaluateTriggers(0);
    }
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  setSpeed(speed: number) {
    this.speed = clamp(speed, 1, 600);
  }

  setSensor<K extends keyof SensorInputs>(key: K, value: SensorInputs[K]) {
    this.sensors[key] = value;
    if (key === 'sensorOnline') {
      if (value) {
        // Immediate recovery read on reconnect
        this.eff = { ...this.sensors };
      }
    } else if (this.sensors.sensorOnline) {
      this.eff[key] = value;
      this.faultCount = 0;
    }
    this._evaluateTriggers(0);
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  setSensorsBatch(patch: Partial<SensorInputs>) {
    Object.assign(this.sensors, patch);
    if (this.sensors.sensorOnline) {
      this.eff = { ...this.sensors };
      this.faultCount = 0;
    }
    this._evaluateTriggers(0);
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  advanceCountdown(seconds: number) {
    if (this.spec.template !== 'pomodoro') return;
    if (this.mode !== 'RUN' && this.mode !== 'PAUSE') {
      this.pausedByUser = false;
      this.enterMode('RUN');
    }
    this.remainingMs = Math.max(0, this.remainingMs - seconds * 1000);
    if (this.remainingMs === 0) {
      this.enterMode('ALERT', this.spec.params.silentFinish || this.mutedUser ? '倒计时到点：静音模式触发红灯闪烁（无蜂鸣）' : '倒计时到点：触发蜂鸣 + 红灯报警', 'alert');
    }
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  pressButton(btn: ButtonId) {
    this.btnPressedUntil[btn] = this.uptimeMs + 220;
    const labelMap: Record<ButtonId, string> = { start: 'START', pause: 'PAUSE', mute: 'MUTE', reset: 'RESET' };
    this.pushEvent(`按键触发：${labelMap[btn]}`, 'info');

    if (btn === 'mute') {
      this.mutedUser = !this.mutedUser;
      this.recompute(0);
      this.snap = this.buildSnapshot();
      return;
    }
    if (btn === 'reset') {
      this.reset(false);
      return;
    }
    if (btn === 'start') {
      this.pausedByUser = false;
      if (this.spec.template === 'pomodoro') {
        if (this.mode === 'ALERT' || this.mode === 'LED_HOLD') {
          this.remainingMs = this.durationMs;
          this.recoveryMs = 0;
          this.enterMode('RUN', '手动确认提醒，重新开始一轮计时', 'ok');
        } else if (this.mode === 'IDLE' || this.mode === 'PAUSE') {
          if (this.remainingMs <= 0) this.remainingMs = this.durationMs;
          this.enterMode('RUN', '开始专注倒计时', 'ok');
        } else if (this.mode === 'SENS_FAULT' && this.sensors.sensorOnline) {
          this.faultCount = 0;
          this.enterMode('RUN');
        }
      } else {
        this.pausedByUser = false;
        this.faultCount = this.sensors.sensorOnline ? 0 : this.faultCount;
        this.enterMode(this.spec.template === 'night_light' ? 'RUN' : 'RUN', '恢复/开始自动监测', 'ok');
      }
    } else if (btn === 'pause') {
      if (this.spec.template === 'pomodoro') {
        if (this.mode === 'RUN') this.enterMode('PAUSE', '倒计时已暂停');
        else if (this.mode === 'PAUSE') this.enterMode('RUN', '继续倒计时', 'ok');
      } else {
        this.pausedByUser = !this.pausedByUser;
        if (this.pausedByUser) this.enterMode('IDLE', '监测已手动暂停（按键灯提示）');
        else this.enterMode('RUN', '继续自动监测', 'ok');
      }
    }
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  reset(log = true) {
    this.mode = this.spec.template === 'pomodoro' ? 'IDLE' : 'RUN';
    this.durationMs = this.spec.params.durationMin * 60 * 1000;
    this.remainingMs = this.durationMs;
    this.mutedUser = false;
    this.pausedByUser = false;
    this.faultCount = 0;
    this.recoveryMs = 0;
    this.noiseHighMs = 0;
    this.noiseClearMs = 0;
    this.noiseAlertActive = false;
    this.lampHoldMs = 0;
    this.pwmCurrent = 0;
    this.stateRealMs = 0;
    if (log) this.pushEvent('系统复位：计时与报警状态已清零', 'info');
    this.recompute(0);
    this.snap = this.buildSnapshot();
  }

  tick(dtRealMs: number) {
    const total = clamp(dtRealMs, 0, 600000);
    let left = total;
    while (left > 0.0001) {
      const dt = Math.min(left, 100);
      this._step(dt);
      left -= dt;
    }
    if (total === 0) this.recompute(0);
    this.snap = this.buildSnapshot();
    return this.snap;
  }

  private _step(dt: number) {
    this.uptimeMs += dt;
    this.simClockMs += dt;
    this.stateRealMs += dt;
    if (this.noiseSuppressMs > 0) this.noiseSuppressMs = Math.max(0, this.noiseSuppressMs - dt);

    // Periodic sensor sampling & fault detection
    const pollPeriod = this.spec.sensorKind === 'dht22' ? 650 : 150; // DHT22 accelerated in bench sim; firmware uses >=2000ms
    this.pollAccumMs += dt;
    while (this.pollAccumMs >= pollPeriod) {
      this.pollAccumMs -= pollPeriod;
      if (this.sensors.sensorOnline) {
        this.eff = { ...this.sensors };
        this.faultCount = 0;
      } else {
        this.faultCount = Math.min(3, this.faultCount + 1);
      }
    }

    if (this.faultCount >= 3) {
      if (this.mode !== 'SENS_FAULT') {
        this.preFaultMode = this.mode;
        this.enterMode('SENS_FAULT', '连续 3 次传感器读取失败 → 进入 SENS_FAULT 保护（强制关闭蜂鸣，防止把故障 0 值误判为缺水）', 'warn');
      }
      this.recompute(dt);
      return;
    } else if (this.mode === 'SENS_FAULT' && this.sensors.sensorOnline) {
      this.faultCount = 0;
      this.enterMode(this.spec.template === 'pomodoro' ? (this.preFaultMode === 'RUN' ? 'RUN' : 'IDLE') : this.pausedByUser ? 'IDLE' : 'RUN', '传感器恢复通信，故障保护自动解除', 'ok');
    }

    this._evaluateTriggers(dt);
    this.recompute(dt);
  }

  private _evaluateTriggers(dt: number) {
    const p = this.spec.params;
    if (this.spec.template === 'pomodoro') {
      // Noise threshold with confirm + hysteresis + self-beep suppression
      if (this.wasBuzzerOn) this.noiseSuppressMs = 300;
      if (p.noiseAlert && this.noiseSuppressMs <= 0 && this.mode !== 'SENS_FAULT') {
        if (this.eff.noiseDb >= p.noiseDb) {
          this.noiseHighMs += dt;
          this.noiseClearMs = 0;
          if (this.noiseHighMs >= 250 && !this.noiseAlertActive) {
            this.noiseAlertActive = true;
            this.pushEvent(`环境噪音 ${Math.round(this.eff.noiseDb)}dB ≥ ${p.noiseDb}dB，红灯闪提示保持安静（蜂鸣保持关闭）`, 'warn');
          }
        } else if (this.eff.noiseDb < p.noiseDb - 3) {
          this.noiseClearMs += dt;
          this.noiseHighMs = Math.max(0, this.noiseHighMs - dt);
          if (this.noiseAlertActive && this.noiseClearMs >= 1000) {
            this.noiseAlertActive = false;
            this.noiseHighMs = 0;
            this.pushEvent('环境恢复安静，噪音红灯提醒撤防', 'ok');
          }
        } else {
          this.noiseClearMs = 0;
        }
      } else if (!p.noiseAlert) {
        this.noiseAlertActive = false;
        this.noiseHighMs = 0;
      }

      if (this.mode === 'RUN') {
        this.remainingMs = Math.max(0, this.remainingMs - dt * this.speed);
        if (this.remainingMs <= 0) {
          const silent = p.silentFinish || this.mutedUser;
          this.enterMode('ALERT', silent ? '番茄钟到点：静音到点规则生效 → 只闪红灯不蜂鸣！' : '番茄钟到点：蜂鸣器节拍响起 + 红灯快闪！', 'alert');
        }
      } else if (this.mode === 'ALERT') {
        if (this.stateRealMs >= p.alarmSec * 1000) {
          this.enterMode('LED_HOLD', `蜂鸣提醒 ${p.alarmSec} 秒结束，红灯慢闪待机直到按键确认`);
        }
      }
    } else if (this.spec.template === 'soil_alarm') {
      if (this.pausedByUser || this.mode === 'IDLE' || this.mode === 'SENS_FAULT') {
        this.recoveryMs = 0;
        return;
      }
      const soil = this.eff.soilPct;
      if (soil < p.soilTh) {
        this.recoveryMs = 0;
        if (this.mode !== 'ALERT') {
          this.enterMode('ALERT', `土壤湿度 ${Math.round(soil)}% < ${p.soilTh}%，触发缺水声光报警`, 'alert');
        }
      } else if (this.mode === 'ALERT') {
        if (soil >= p.soilTh + p.hyst) {
          this.recoveryMs += dt;
          if (this.recoveryMs >= 2000) {
            this.enterMode('RUN', `土壤湿度 ≥ ${p.soilTh + p.hyst}% 持续 2 秒，迟滞撤防完成，蜂鸣停止`, 'ok');
            this.recoveryMs = 0;
          }
        } else {
          if (this.recoveryMs > 0) this.pushEvent('湿度未达恢复阈值，撤防计时清零（迟滞防抖）', 'info');
          this.recoveryMs = 0;
        }
      } else {
        this.recoveryMs = 0;
      }
    } else if (this.spec.template === 'comfort') {
      if (this.pausedByUser || this.mode === 'IDLE' || this.mode === 'SENS_FAULT') {
        this.recoveryMs = 0;
        return;
      }
      const bad = this.comfortReasons(false).length > 0;
      const ok = this.comfortReasons(true).length === 0; // with hysteresis margins
      if (this.mode !== 'ALERT' && bad) {
        this.enterMode('ALERT', `温湿度越界：${this.comfortReasons(false).join('、')}，触发报警`, 'alert');
        this.recoveryMs = 0;
      } else if (this.mode === 'ALERT') {
        if (ok) {
          this.recoveryMs += dt;
          if (this.recoveryMs >= 1500) {
            this.enterMode('RUN', '温湿度回到安全回差区间持续 1.5 秒，报警自动解除', 'ok');
            this.recoveryMs = 0;
          }
        } else {
          this.recoveryMs = 0;
        }
      }
    } else if (this.spec.template === 'night_light') {
      const dark = this.eff.lightPct < p.lightTh;
      const brightClear = this.eff.lightPct >= p.lightTh + 5;
      if (this.pausedByUser) {
        this.lampHoldMs = 0;
        this.lampDesired = false;
      } else {
        if (dark && this.eff.motion) {
          this.lampHoldMs = p.holdSec * 1000;
        } else {
          this.lampHoldMs = Math.max(0, this.lampHoldMs - dt);
        }
        const activeHold = this.eff.motion || this.lampHoldMs > 0;
        this.lampDesired = dark && activeHold;
        if (brightClear) {
          this.lampHoldMs = 0;
          this.lampDesired = false;
        }
      }
      if (this.lampDesired) {
        if (this.mode !== 'LAMP_ON' && this.pwmCurrent < 0.05) this.pushEvent('天黑 + 检测到人体活动 → 小夜灯 PWM 渐亮', 'ok');
        this.mode = 'LAMP_ON';
        this.stateRealMs += 0;
      } else if (this.mode === 'LAMP_ON' && this.pwmCurrent < 0.03) {
        this.mode = this.pausedByUser ? 'IDLE' : 'RUN';
        this.pushEvent('延时结束或光线变亮 → 小夜灯渐灭', 'info');
      }
    }
  }

  private comfortReasons(withMargin: boolean): string[] {
    const p = this.spec.params;
    const out: string[] = [];
    const rhMargin = withMargin ? 2 : 0;
    const tMargin = withMargin ? 0.5 : 0;
    if (this.eff.rhPct < p.rhLo + rhMargin) out.push('湿度过低');
    if (this.eff.rhPct > p.rhHi - rhMargin) out.push('湿度过高');
    if (this.eff.tempC < p.tempLo + tMargin) out.push('温度偏低');
    if (this.eff.tempC > p.tempHi - tMargin) out.push('温度过高');
    return out;
  }

  private recompute(dt: number) {
    const p = this.spec.params;
    let redOn = false;
    let greenPwm = 0;
    let buzzerOn = false;
    const phase = this.stateRealMs;

    if (this.mode === 'ALERT') redOn = phase % 300 < 190;
    else if (this.mode === 'LED_HOLD') redOn = phase % 1000 < 160;
    else if (this.mode === 'SENS_FAULT') redOn = phase % 600 < 90;

    if (this.spec.template === 'pomodoro' && this.noiseAlertActive && !redOn) {
      if (this.uptimeMs % 800 < 200) redOn = true;
    }

    if (usesBuzzer(this.spec) && this.mode === 'ALERT' && !this.mutedUser && !(this.spec.template === 'pomodoro' && p.silentFinish)) {
      if (this.spec.template === 'pomodoro') buzzerOn = phase % 360 < 180;
      else if (this.spec.template === 'soil_alarm') buzzerOn = phase % 500 < 300;
      else buzzerOn = (phase % 900 < 150) || (phase % 900 >= 240 && phase % 900 < 390);
    }

    if (this.spec.template === 'night_light') {
      const target = this.lampDesired ? 0.85 : 0;
      if (dt === 0) {
        if (target === 0) this.pwmCurrent = 0;
      } else {
        const rate = target > this.pwmCurrent ? 1.6 : 1.1;
        const step = rate * (dt / 1000);
        if (this.pwmCurrent < target) this.pwmCurrent = Math.min(target, this.pwmCurrent + step);
        else this.pwmCurrent = Math.max(target, this.pwmCurrent - step);
      }
      greenPwm = this.pwmCurrent;
    } else if (this.spec.template === 'pomodoro') {
      if (this.mode === 'RUN') greenPwm = this.uptimeMs % 1200 < 900 ? 0.85 : 0.2;
      else if (this.mode === 'PAUSE') greenPwm = this.uptimeMs % 800 < 200 ? 0.8 : 0;
      else greenPwm = 0.25;
    } else if (this.spec.template === 'soil_alarm' || this.spec.template === 'comfort') {
      if (this.mode === 'RUN') {
        const inDeadband = this.spec.template === 'soil_alarm' && this.eff.soilPct < p.soilTh + p.hyst;
        greenPwm = inDeadband ? (this.uptimeMs % 1000 < 200 ? 0.8 : 0) : 0.9;
      }
    }

    if (this.mode === 'SENS_FAULT') buzzerOn = false;
    if (buzzerOn) this.noiseSuppressMs = 300;
    this.wasBuzzerOn = buzzerOn;
    this.outRed = redOn;
    this.outGreenPwm = greenPwm;
    this.outBuzz = buzzerOn;
  }

  private primaryValues(): { val: number; th: number } {
    const p = this.spec.params;
    switch (this.spec.template) {
      case 'pomodoro':
        return { val: Math.round(this.eff.noiseDb), th: p.noiseDb };
      case 'soil_alarm':
        return { val: Math.round(this.eff.soilPct * 10) / 10, th: p.soilTh };
      case 'comfort':
        return { val: Math.round(this.eff.rhPct), th: p.rhLo };
      case 'night_light':
        return { val: Math.round(this.eff.lightPct), th: p.lightTh };
    }
  }

  statusLine(): string {
    return `STATUS mode=${this.mode} rem=${Math.ceil(this.remainingMs / 1000)} muted=${this.mutedUser ? 1 : 0} red=${this.outRed ? 1 : 0} green=${Math.round(this.outGreenPwm * 100)} buzz=${this.outBuzz ? 1 : 0} val=${this.primaryValues().val} th=${this.primaryValues().th}`;
  }

  handleSerialCommand(raw: string): string[] {
    const line = raw.trim();
    if (!line) return [];
    if (line.toUpperCase() === 'PING') return ['PONG HF1 ' + this.spec.board.toUpperCase()];
    if (line.toUpperCase() === 'GET' || line.toUpperCase() === 'STATUS') {
      this.recompute(0);
      this.snap = this.buildSnapshot();
      return [this.statusLine()];
    }
    const parts = line.split(/\s+/);
    if (parts[0].toUpperCase() === 'CMD' && parts[1]) {
      const map: Record<string, ButtonId> = { start: 'start', pause: 'pause', mute: 'mute', reset: 'reset' };
      const b = map[parts[1].toLowerCase()];
      if (!b) return [`ERR UNKNOWN_CMD ${parts[1]}`];
      this.pressButton(b);
      return [`OK CMD ${b.toUpperCase()}`, this.statusLine()];
    }
    if (parts[0].toUpperCase() === 'SET') {
      const applied: string[] = [];
      const p = this.spec.params;
      for (const token of parts.slice(1)) {
        const [k, vStr] = token.split('=');
        if (!k || vStr === undefined || Number.isNaN(Number(vStr))) continue;
        const v = Number(vStr);
        if (k === 'dur') { p.durationMin = clamp(v, 0.2, 180); this.durationMs = p.durationMin * 60000; if (this.mode === 'IDLE') this.remainingMs = this.durationMs; applied.push(k); }
        else if (k === 'soil') { p.soilTh = clamp(v, 5, 90); applied.push(k); }
        else if (k === 'noise') { p.noiseDb = clamp(v, 35, 105); applied.push(k); }
        else if (k === 'light') { p.lightTh = clamp(v, 5, 95); applied.push(k); }
        else if (k === 'silent') { p.silentFinish = v !== 0; applied.push(k); }
        else if (k === 'nalert') { p.noiseAlert = v !== 0; applied.push(k); }
        else if (k === 'mute') { this.mutedUser = v !== 0; applied.push(k); }
        else if (k === 'alarm') { p.alarmSec = clamp(v, 1, 300); applied.push(k); }
      }
      if (!applied.length) return ['ERR USAGE SET key=value (dur soil noise light silent nalert mute alarm)'];
      this._evaluateTriggers(0);
      this.recompute(0);
      this.snap = this.buildSnapshot();
      this.pushEvent(`串口下发参数：${applied.join(', ')}（真板同步生效）`, 'ok');
      return [`OK SET ${applied.join(',')}`, this.statusLine()];
    }
    return [`ERR UNKNOWN ${line.slice(0, 24)}`];
  }

  private buildPinLevels(): PinLevel[] {
    const p = this.spec.pins;
    const btnLevel = (id: ButtonId) => (this.btnPressedUntil[id] > this.uptimeMs ? 'LOW' : 'HIGH');
    const btnActive = (id: ButtonId) => this.btnPressedUntil[id] > this.uptimeMs;
    const list: PinLevel[] = [
      { key: 'ledRed', label: '报警红灯', pin: p.ledRed, level: this.outRed ? 'HIGH' : 'LOW', active: this.outRed, intensity: this.outRed ? 1 : 0, detail: `GPIO${p.ledRed} → 220Ω → 红LED → GND` },
      { key: 'ledGreen', label: TEMPLATES[this.spec.template].ledGreenLabel, pin: p.ledGreen, level: this.spec.template === 'night_light' ? `PWM ${Math.round(this.outGreenPwm * 255)}` : this.outGreenPwm > 0.4 ? 'HIGH' : 'LOW', active: this.outGreenPwm > 0.15, intensity: this.outGreenPwm, detail: `占空比 ${Math.round(this.outGreenPwm * 100)}%` },
    ];
    if (usesBuzzer(this.spec)) {
      const on = this.outBuzz;
      list.push({ key: 'buzzer', label: '蜂鸣器', pin: p.buzzer, level: on ? 'HIGH' : 'LOW', active: on, intensity: on ? 1 : 0, detail: on ? '有源蜂鸣 · 2kHz 等效声压' : '静音' });
    }
    list.push({ key: 'oled', label: 'OLED I2C', pin: `${p.oledSda}/${p.oledScl}`, level: '0x3C', active: true, intensity: 0.5, detail: 'I2C 400kHz · 10Hz 限频刷新' });

    if (this.spec.template === 'pomodoro') {
      list.push({ key: 'noiseActive', label: '声音 AO', pin: p.sound, level: `${Math.round(this.eff.noiseDb)}dB`, active: this.noiseAlertActive, intensity: clamp(this.eff.noiseDb / 100, 0, 1), detail: `阈值 ${this.spec.params.noiseDb}dB${this.noiseSuppressMs > 0 ? ' · 蜂鸣自激屏蔽中' : ''}` });
    } else if (this.spec.template === 'soil_alarm') {
      list.push({ key: 'soilAlert', label: '土壤 AO', pin: p.soil, level: this.sensors.sensorOnline ? `${Math.round(this.eff.soilPct)}%` : 'ERR', active: this.mode === 'ALERT', intensity: clamp(this.eff.soilPct / 100, 0, 1), detail: this.sensors.sensorOnline ? `低于 ${this.spec.params.soilTh}% 报警` : `读取失败 ${this.faultCount}/3 次` });
    } else if (this.spec.template === 'comfort') {
      list.push({ key: 'comfortAlert', label: 'DHT22 DATA', pin: p.dht, level: this.sensors.sensorOnline ? `${this.eff.tempC.toFixed(1)}° ${Math.round(this.eff.rhPct)}%` : 'ERR', active: this.mode === 'ALERT', intensity: this.mode === 'ALERT' ? 1 : 0.4, detail: this.sensors.sensorOnline ? `间隔 2s 采样` : `读取失败 ${this.faultCount}/3 次` });
    } else {
      list.push({ key: 'motion', label: 'PIR OUT', pin: p.pir, level: this.eff.motion ? 'HIGH' : 'LOW', active: this.eff.motion, intensity: this.eff.motion ? 1 : 0, detail: '人体红外 3.3V 逻辑' });
      list.push({ key: 'darkActive', label: '光敏 ADC', pin: p.ldr, level: `${Math.round(this.eff.lightPct)}%`, active: this.eff.lightPct < this.spec.params.lightTh, intensity: clamp(this.eff.lightPct / 100, 0, 1), detail: `暗于 ${this.spec.params.lightTh}% 判定天黑` });
    }

    list.push({ key: 'btnStart', label: '开始键', pin: p.btnStart, level: btnLevel('start'), active: btnActive('start'), intensity: btnActive('start') ? 1 : 0, detail: '按下接 GND，内部上拉' });
    list.push({ key: 'btnPause', label: '暂停键', pin: p.btnPause, level: btnLevel('pause'), active: btnActive('pause'), intensity: btnActive('pause') ? 1 : 0, detail: 'INPUT_PULLUP' });
    list.push({ key: 'btnMute', label: '静音键', pin: p.btnMute, level: btnLevel('mute'), active: btnActive('mute'), intensity: btnActive('mute') ? 1 : 0, detail: this.mutedUser ? '当前已静音蜂鸣' : '点击切换蜂鸣静音' });
    list.push({ key: 'btnReset', label: '复位键', pin: p.btnReset, level: btnLevel('reset'), active: btnActive('reset'), intensity: btnActive('reset') ? 1 : 0, detail: '复位状态机' });
    return list;
  }

  private buildSnapshot(): SimSnapshot {
    const p = this.spec.params;
    const redOn = this.outRed;
    const buzzerOn = this.outBuzz;
    const greenPwm = this.outGreenPwm;

    const lines: [string, string, string, string] = ['', '', '', ''];
    let progress = 0;
    let alertHighlight = this.mode === 'ALERT';

    if (this.spec.template === 'pomodoro') {
      lines[0] = this.mode === 'SENS_FAULT' ? 'MIC ERR' : p.silentFinish ? 'FOCUS SILENT' : 'FOCUS RING';
      lines[1] = mmss(this.remainingMs);
      if (this.mode === 'SENS_FAULT') lines[2] = 'CHECK SENSOR';
      else if (this.mode === 'IDLE') lines[2] = 'PRESS START';
      else if (this.mode === 'PAUSE') lines[2] = 'PAUSED';
      else if (this.mode === 'RUN') lines[2] = this.noiseAlertActive ? 'NOISE HIGH!' : this.mutedUser ? 'RUN MUTE ON' : 'FOCUSING...';
      else if (this.mode === 'ALERT') lines[2] = p.silentFinish || this.mutedUser ? 'SILENT RED!' : 'TIME UP BEEP!';
      else lines[2] = 'ACK START BTN';
      lines[3] = p.noiseAlert ? `N:${Math.round(this.eff.noiseDb)}/${p.noiseDb}dB` : (this.mutedUser ? 'MUTED' : p.silentFinish ? 'SILENT END' : 'RING END');
      progress = this.mode === 'ALERT' || this.mode === 'LED_HOLD' ? 1 : clamp(1 - this.remainingMs / Math.max(1, this.durationMs), 0, 1);
    } else if (this.spec.template === 'soil_alarm') {
      lines[0] = this.mode === 'SENS_FAULT' ? 'SOIL FAULT' : 'SOIL GUARD';
      lines[1] = `SOIL ${Math.round(this.eff.soilPct)}%`;
      lines[2] = this.mode === 'SENS_FAULT' ? `ERR ${Math.min(3, this.faultCount)}/3` : this.mode === 'ALERT' ? (this.recoveryMs > 0 ? `HOLD ${(this.recoveryMs / 1000).toFixed(1)}S` : 'DRY WATER NOW') : `TH<${p.soilTh}% CLR>${p.soilTh + p.hyst}`;
      lines[3] = this.mode === 'SENS_FAULT' ? 'CHECK WIRE' : this.mutedUser ? 'BUZ:MUTE LED:ON' : this.mode === 'PAUSE' || (this.mode === 'IDLE' && this.pausedByUser) ? 'PAUSED' : this.mode === 'ALERT' ? 'RED+BUZZER' : 'MONITORING';
      progress = clamp(this.eff.soilPct / 100, 0, 1);
      alertHighlight = this.mode === 'ALERT' || this.mode === 'SENS_FAULT';
    } else if (this.spec.template === 'comfort') {
      lines[0] = this.mode === 'SENS_FAULT' ? 'DHT FAULT' : 'AIR DHT22';
      lines[1] = `${Math.round(this.eff.tempC)}C ${Math.round(this.eff.rhPct)}%`;
      const reasons = this.comfortReasons(false);
      lines[2] = this.mode === 'SENS_FAULT' ? `SENS ERR ${Math.min(3, this.faultCount)}/3` : this.mode === 'ALERT' ? (reasons[0] === '湿度过低' ? `HUM<${p.rhLo}% LOW` : reasons[0] === '温度过高' ? `TMP>${p.tempHi}C HOT` : reasons[0] === '湿度过高' ? `HUM>${p.rhHi}% WET` : 'CHECK AIR') : 'COMFORT OK';
      lines[3] = this.mutedUser ? 'BUZ:MUTE' : `R>${p.rhLo}% T<${p.tempHi}C`;
      progress = clamp(this.eff.rhPct / 100, 0, 1);
      alertHighlight = this.mode === 'ALERT' || this.mode === 'SENS_FAULT';
    } else {
      lines[0] = 'NIGHT LAMP';
      lines[1] = `LAMP ${Math.round(greenPwm * 100)}%`;
      lines[2] = this.eff.lightPct < p.lightTh ? `DARK ${Math.round(this.eff.lightPct)}%<${p.lightTh}` : `LUX ${Math.round(this.eff.lightPct)}% OK`;
      lines[3] = this.pausedByUser ? 'MANUAL OFF' : this.eff.motion ? 'PIR MOTION!' : this.lampHoldMs > 0 ? `HOLD ${Math.ceil(this.lampHoldMs / 1000)}S` : 'STANDBY';
      progress = greenPwm;
      alertHighlight = false;
    }

    return {
      mode: this.mode,
      remainingSec: this.remainingMs / 1000,
      durationSec: this.durationMs / 1000,
      muted: this.mutedUser || (this.spec.template === 'pomodoro' && p.silentFinish),
      userMuted: this.mutedUser,
      redOn,
      greenOn: greenPwm > 0.15,
      greenPwm,
      buzzerOn,
      buzzerFreq: this.spec.buzzerType === 'passive' ? 2000 : 0,
      noiseAlertActive: this.noiseAlertActive,
      soilAlertActive: this.spec.template === 'soil_alarm' && this.mode === 'ALERT',
      faultCount: this.faultCount,
      recoveryMs: this.recoveryMs,
      lampHoldRemainingSec: this.lampHoldMs / 1000,
      oledLines: lines,
      oledProgress: progress,
      oledHeaderInvert: true,
      pinLevels: this.buildPinLevels(),
      events: this.events.slice(-30),
      uptimeMs: this.uptimeMs,
      simClockMs: this.simClockMs,
    };
  }

  getSnapshot(): SimSnapshot {
    return this.snap;
  }
}
