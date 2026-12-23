import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseHardwarePrompt, rebindSpec } from './parser';
import { SimulatorEngine } from './simulator';
import { generateFirmware, preflightFirmware } from './firmwareIndex';
import { validatePins } from './pins';
import type { BoardId, Lang, TemplateId } from '../types';

describe('Hardware IR parser', () => {
  it('parses dorm silent pomodoro ambiguity into two independent switches', () => {
    const s = parseHardwarePrompt('做个宿舍静音倒计时番茄钟，吵了红灯闪');
    expect(s.template).toBe('pomodoro');
    expect(s.params.silentFinish).toBe(true);
    expect(s.params.noiseAlert).toBe(true);
    expect(s.ambiguityNote).toBeTruthy();
    expect(s.highlights.length).toBeGreaterThanOrEqual(2);
    for (const h of s.highlights) {
      expect(s.prompt.slice(h.start, h.end)).toBe(h.text);
    }
  });

  it('treats balcony humidity <30% as air humidity DHT22, not soil', () => {
    const s = parseHardwarePrompt('阳台湿度低于 30% 自动蜂鸣');
    expect(s.template).toBe('comfort');
    expect(s.focusMetric).toBe('humidity');
    expect(s.params.rhLo).toBe(30);
    expect(s.sensorKind).toBe('dht22');
  });

  it('treats flowerpot soil moisture with recovery hysteresis correctly', () => {
    const s = parseHardwarePrompt('阳台花盆土壤湿度低于30%自动蜂鸣，浇水恢复到33%以上再停');
    expect(s.template).toBe('soil_alarm');
    expect(s.params.soilTh).toBe(30);
    expect(s.params.hyst).toBe(3);
  });

  it('parses Chinese numerals and night light hold times', () => {
    const p = parseHardwarePrompt('做个四十五分钟静音番茄钟');
    expect(p.params.durationMin).toBe(45);
    const half = parseHardwarePrompt('半小时倒计时番茄钟');
    expect(half.params.durationMin).toBe(30);

    const l = parseHardwarePrompt('做个起夜人体感应小夜灯，光线暗于25%有人就亮，人走后保持15秒');
    expect(l.template).toBe('night_light');
    expect(l.params.lightTh).toBe(25);
    expect(l.params.holdSec).toBe(15);
  });

  it('rebinds board/lang without losing params or prompt highlights', () => {
    const s = parseHardwarePrompt('做个宿舍静音倒计时番茄钟，吵了红灯闪');
    const r = rebindSpec(s, { board: 'uno', lang: 'arduino' });
    expect(r.board).toBe('uno');
    expect(r.lang).toBe('arduino');
    expect(r.pins.oledSda).toBe('A4');
    expect(r.params.silentFinish).toBe(true);
  });
});

describe('Simulator state machine', () => {
  it('silentFinish prevents buzzer on timer end while red LED flashes; noiseAlert blinks without buzzer', () => {
    const spec = parseHardwarePrompt('做个宿舍静音倒计时番茄钟，吵了红灯闪');
    const sim = new SimulatorEngine(spec);
    sim.pressButton('start');
    expect(sim.getSnapshot().mode).toBe('RUN');

    sim.advanceCountdown(25 * 60);
    expect(sim.getSnapshot().mode).toBe('ALERT');
    let sawRed = false;
    for (let i = 0; i < 20; i++) {
      sim.tick(50);
      if (sim.getSnapshot().redOn) sawRed = true;
      expect(sim.getSnapshot().buzzerOn).toBe(false); // silent finish!
    }
    expect(sawRed).toBe(true);

    // Noise alert on quiet state
    sim.reset();
    sim.pressButton('start');
    sim.setSensor('noiseDb', 78);
    sim.tick(400);
    expect(sim.getSnapshot().noiseAlertActive).toBe(true);
    expect(sim.getSnapshot().buzzerOn).toBe(false);
    sim.tick(1300);
    // turn noise down below hysteresis
    sim.setSensor('noiseDb', 50);
    sim.tick(1200);
    expect(sim.getSnapshot().noiseAlertActive).toBe(false);
  });

  it('allows beeper when silentFinish toggled off and MUTE silences it', () => {
    const base = parseHardwarePrompt('做个45分钟番茄钟，到点响铃');
    expect(base.params.silentFinish).toBe(false);
    const sim = new SimulatorEngine(base);
    sim.pressButton('start');
    sim.advanceCountdown(45 * 60);
    let buzzSeen = false;
    for (let i = 0; i < 20; i++) {
      sim.tick(30);
      if (sim.getSnapshot().buzzerOn) buzzSeen = true;
    }
    expect(buzzSeen).toBe(true);
    sim.pressButton('mute');
    for (let i = 0; i < 10; i++) {
      sim.tick(40);
      expect(sim.getSnapshot().buzzerOn).toBe(false);
    }
  });

  it('soil alarm respects hysteresis band and 2s recovery hold', () => {
    const spec = parseHardwarePrompt('花盆土壤湿度低于30%蜂鸣');
    const sim = new SimulatorEngine(spec);
    sim.setSensor('soilPct', 22);
    expect(sim.getSnapshot().mode).toBe('ALERT');

    // Between threshold 30 and recovery 33 -> stays alarming even after 5s
    sim.setSensor('soilPct', 31);
    sim.tick(5000);
    expect(sim.getSnapshot().mode).toBe('ALERT');

    // Above 33 -> clears only after 2s continuous
    sim.setSensor('soilPct', 36);
    sim.tick(1500);
    expect(sim.getSnapshot().mode).toBe('ALERT');
    sim.tick(700);
    expect(sim.getSnapshot().mode).toBe('RUN');
  });

  it('sensor disconnect 3 failures enters SENS_FAULT and suppresses buzzer, recovers on reconnect', () => {
    const spec = parseHardwarePrompt('花盆土壤湿度低于30%蜂鸣');
    const sim = new SimulatorEngine(spec);
    sim.setSensor('soilPct', 20);
    expect(sim.getSnapshot().mode).toBe('ALERT');
    sim.setSensor('sensorOnline', false);
    sim.tick(1000);
    const s = sim.getSnapshot();
    expect(s.mode).toBe('SENS_FAULT');
    expect(s.buzzerOn).toBe(false);
    sim.setSensor('sensorOnline', true);
    sim.tick(50);
    expect(sim.getSnapshot().mode).not.toBe('SENS_FAULT');
  });

  it('night light turns on in dark with motion and holds after motion stops', () => {
    const spec = parseHardwarePrompt('起夜小夜灯，光线暗于30%有人就亮，保持10秒');
    const sim = new SimulatorEngine(spec);
    expect(sim.getSnapshot().greenPwm).toBe(0);
    sim.setSensor('lightPct', 20);
    sim.setSensor('motion', true);
    sim.tick(800);
    expect(sim.getSnapshot().greenPwm).toBeGreaterThan(0.5);
    sim.setSensor('motion', false);
    sim.tick(6000);
    expect(sim.getSnapshot().greenPwm).toBeGreaterThan(0.2); // still in hold window
    sim.tick(6000);
    expect(sim.getSnapshot().greenPwm).toBe(0);
  });

  it('serial protocol commands mutate params and return protocol frames', () => {
    const spec = parseHardwarePrompt('阳台湿度低于30%自动蜂鸣');
    const sim = new SimulatorEngine(spec);
    expect(sim.handleSerialCommand('PING')[0]).toContain('PONG HF1');
    const r = sim.handleSerialCommand('SET rh=0 soil=40 silent=1');
    expect(r[0]).toContain('OK SET');
    expect(sim.spec.params.soilTh).toBe(40);
    expect(sim.spec.params.silentFinish).toBe(true);
    const cmd = sim.handleSerialCommand('CMD start');
    expect(cmd[0]).toBe('OK CMD START');
    expect(cmd[1]).toMatch(/^STATUS mode=/);
  });
});

describe('Firmware generation & runtime verification', () => {
  const templates: TemplateId[] = ['pomodoro', 'soil_alarm', 'comfort', 'night_light'];
  const boards: BoardId[] = ['esp32', 'uno'];
  const langs: Lang[] = ['micropython', 'arduino'];

  it('all 16 board x lang x template combos pass preflight, pin rules and MicroPython real runtime', () => {
    const mpyCases: { name: string; main: string; ssd: string; board: BoardId }[] = [];
    for (const template of templates) {
      for (const board of boards) {
        for (const lang of langs) {
          const s = parseHardwarePrompt(
            template === 'pomodoro'
              ? '做个宿舍静音倒计时番茄钟，吵了红灯闪'
              : template === 'soil_alarm'
              ? '花盆土壤湿度低于30%自动蜂鸣'
              : template === 'comfort'
              ? '阳台湿度低于30%自动蜂鸣'
              : '做个起夜人体感应小夜灯，光线暗于30%有人就亮',
            { board, lang, templateOverride: template },
          );
          s.board = board;
          s.lang = lang;
          const bundle = generateFirmware(s);
          const pre = preflightFirmware(s, bundle);
          const pinChecks = validatePins(s, bundle.mainCode);
          const failedPre = pre.filter((c) => !c.pass);
          const failedPin = pinChecks.filter((c) => !c.pass);
          expect(failedPre.map((c) => `${s.template}/${board}/${lang}:${c.name}`), 'preflight').toEqual([]);
          expect(failedPin.map((c) => `${s.template}/${board}/${lang}:${c.name}:${c.detail}`), 'pin checks').toEqual([]);
          const codeOnly = bundle.mainCode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/#.*$/gm, '');
          expect(codeOnly).not.toMatch(/Serial\.printf|\bdelay\s*\(/);
          expect(codeOnly).not.toMatch(/time\.sleep/);
          if (lang === 'micropython') {
            mpyCases.push({ name: `${template}-${board}`, main: bundle.mainCode, ssd: bundle.extraFiles[0].content, board });
          } else {
            // Arduino static integrity: setup, loop, render, serial handler and balanced braces
            expect(bundle.mainCode).toContain('void setup()');
            expect(bundle.mainCode).toContain('void loop()');
            expect(bundle.mainCode).toContain('void handleSerial(char* s)');
            const open = (bundle.mainCode.match(/\{/g) || []).length;
            const close = (bundle.mainCode.match(/\}/g) || []).length;
            expect(open).toBe(close);
          }
        }
      }
    }
    expect(mpyCases.length).toBe(8);
    const dir = mkdtempSync(join(tmpdir(), 'hf-fw-'));
    const file = join(dir, 'cases.json');
    writeFileSync(file, JSON.stringify(mpyCases), 'utf-8');
    const script = resolve(process.cwd(), 'scripts/verify_firmware.py');
    const out = execFileSync('python', [script, file], { encoding: 'utf-8', timeout: 60000 });
    const parsed = JSON.parse(out.trim().split('\n').pop()!);
    expect(parsed.passed).toBe(8);
    expect(parsed.total).toBe(8);
    console.log('MicroPython runtime verification:', parsed.passed, '/', parsed.total, 'passed');
  }, 90000);
});
