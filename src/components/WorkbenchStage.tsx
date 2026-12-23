import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Activity, Cpu, Terminal, Gauge, AlertTriangle, FastForward, BellRing, Unplug, RotateCcw } from 'lucide-react';
import type { HardwareSpec, SensorInputs, SimSnapshot } from '../types';
import { TEMPLATES } from '../engine/templates';
import { renderOledToCanvas } from '../engine/font5x7';
import { CircuitBoard } from './CircuitBoard';
import type { WiringItem } from '../types';

interface Props {
  spec: HardwareSpec;
  snap: SimSnapshot;
  sensors: SensorInputs;
  speed: number;
  soundOn: boolean;
  generating: boolean;
  wiring: WiringItem[];
  selectedGroup: string | null;
  selectedWireId: string | null;
  focusZone: string | null;
  onSelectWire: (id: string | null) => void;
  onButton: (btn: 'start' | 'pause' | 'mute' | 'reset') => void;
  onSensorChange: <K extends keyof SensorInputs>(key: K, val: SensorInputs[K]) => void;
  onParamChange: (patch: Record<string, number>) => void;
  onSpeedChange: (s: number) => void;
  onWarpToSec: (secLeft: number) => void;
  onSoundToggle: () => void;
}

const MODE_LABEL: Record<string, { text: string; cls: string }> = {
  IDLE: { text: '待机 READY', cls: 'mode-idle' },
  RUN: { text: '运行中 RUN', cls: 'mode-run' },
  PAUSE: { text: '已暂停 PAUSE', cls: 'mode-pause' },
  ALERT: { text: '报警触发 ALERT', cls: 'mode-alert' },
  LED_HOLD: { text: '慢闪待确认 LED_HOLD', cls: 'mode-hold' },
  LAMP_ON: { text: '夜灯照明 LAMP_ON', cls: 'mode-run' },
  SENS_FAULT: { text: '传感器保护 SENS_FAULT', cls: 'mode-fault' },
};

export const WorkbenchStage: React.FC<Props> = ({
  spec, snap, sensors, speed, soundOn, generating, wiring, selectedGroup, selectedWireId, focusZone,
  onSelectWire, onButton, onSensorChange, onParamChange, onSpeedChange, onWarpToSec, onSoundToggle,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const meta = TEMPLATES[spec.template];
  const modeInfo = MODE_LABEL[snap.mode] || MODE_LABEL.IDLE;

  useEffect(() => {
    const hi = spec.template === 'pomodoro'
      ? snap.mode === 'ALERT'
      : spec.template === 'night_light'
      ? false
      : snap.mode === 'ALERT' || snap.mode === 'SENS_FAULT';
    if (canvasRef.current) {
      renderOledToCanvas(canvasRef.current, snap.oledLines, snap.oledProgress, hi, spec.lang);
    }
  }, [snap, spec.lang, spec.template]);

  const onSensorSvgClick = () => {
    if (spec.template === 'pomodoro') {
      onSensorChange('noiseDb', sensors.noiseDb > spec.params.noiseDb ? 40 : 80);
    } else if (spec.template === 'soil_alarm') {
      onSensorChange('soilPct', sensors.soilPct < spec.params.soilTh ? 48 : 20);
    } else if (spec.template === 'comfort') {
      onSensorChange('rhPct', sensors.rhPct < spec.params.rhLo ? 52 : 20);
    } else {
      if (sensors.lightPct < spec.params.lightTh && sensors.motion) {
        onSensorChange('motion', false);
      } else if (sensors.lightPct < spec.params.lightTh) {
        onSensorChange('motion', true);
      } else {
        onSensorChange('lightPct', 18);
        onSensorChange('motion', true);
      }
    }
  };

  return (
    <section className={`panel stage-panel ${focusZone === 'bench' ? 'demo-focus' : ''}`} data-demo-zone="bench" data-testid="stage-panel">
      <div className="stage-header">
        <div className="stage-title-block">
          <div className="section-eyebrow">
            <span className="eyebrow-num">02</span>
            <span>实时数字孪生仿真台</span>
            <span className={`mode-badge ${modeInfo.cls}`} data-testid="mode-badge">{modeInfo.text}</span>
          </div>
          <h2 className="device-title">{spec.title}</h2>
        </div>
        <div className="stage-controls">
          {spec.template === 'pomodoro' && (
            <div className="seg-group speed-group" title="时间倍速仅影响倒计时，不影响真实报警时长与消抖">
              {[1, 10, 60, 300].map((s) => (
                <button key={s} className={`seg ${speed === s ? 'active' : ''}`} onClick={() => onSpeedChange(s)} title={`${s}倍时间倍速`}>
                  {s}×
                </button>
              ))}
            </div>
          )}
          <button className={`btn btn-ghost btn-sound ${soundOn ? 'on' : ''}`} onClick={onSoundToggle} data-testid="sound-toggle" title="开启后使用 Web Audio 播放模拟蜂鸣声（默认关闭，避免打扰）">
            {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {soundOn ? '音效已开' : '蜂鸣音效关'}
          </button>
        </div>
      </div>

      <div className={`stage-body ${generating ? 'dimmed-busy' : ''}`}>
        {generating && <div className="busy-ribbon">正在重新布线并装载新固件…</div>}
        <div className="bench-grid">
          <div className="bench-circuit-col">
            <CircuitBoard
              spec={spec}
              snap={snap}
              wiring={wiring}
              selectedGroup={selectedGroup}
              selectedWireId={selectedWireId}
              onSelectWire={onSelectWire}
              onButton={onButton}
              onSensorClick={onSensorSvgClick}
            />
          </div>

          <div className="bench-oled-col">
            <div className="oled-module">
              <div className="oled-pins-top">
                {['GND', 'VCC', 'SCL', 'SDA'].map((pin, i) => (
                  <div key={pin} className="oled-pin-item">
                    <span className="oled-pin-label">{pin}</span>
                    <span className={`oled-pin-pad ${i === 1 ? 'vcc' : ''}`} />
                  </div>
                ))}
              </div>
              <div className="oled-bezel">
                <canvas ref={canvasRef} width={128} height={64} className="oled-canvas" data-testid="oled-canvas" />
                <div className="oled-pixel-grid" />
                <div className="oled-glass" />
              </div>
              <div className="oled-silk">0.96" SSD1306 · I2C 0x3C · 128×64</div>
            </div>

            <div className="oled-caption">
              <span>像素级帧缓冲仿真</span>
              <span className="mono-sub">{spec.lang === 'micropython' ? 'MPY 8px 字距' : 'Adafruit 6px 字距'}</span>
            </div>

            <div className="physical-buttons">
              <PhysBtn label="开始" sub="START" color="#38e08d" onClick={() => onButton('start')} active={Boolean(snap.pinLevels.find((p) => p.key === 'btnStart')?.active)} testId="btn-start" />
              <PhysBtn label="暂停" sub="PAUSE" color="#4dabf7" onClick={() => onButton('pause')} active={Boolean(snap.pinLevels.find((p) => p.key === 'btnPause')?.active)} testId="btn-pause" />
              <PhysBtn label={snap.userMuted ? '取消静音' : '静音'} sub="MUTE" color="#f2b544" onClick={() => onButton('mute')} active={snap.userMuted || Boolean(snap.pinLevels.find((p) => p.key === 'btnMute')?.active)} testId="btn-mute" />
              <PhysBtn label="复位" sub="RESET" color="#ff6b5b" onClick={() => onButton('reset')} active={Boolean(snap.pinLevels.find((p) => p.key === 'btnReset')?.active)} testId="btn-reset" />
            </div>

            <div className="hardware-status-row">
              <div className={`hw-led-card ${snap.redOn ? 'lit-red' : ''}`}>
                <span className={`led-dot red ${snap.redOn ? 'on' : ''}`} />
                <div>
                  <div className="hw-led-name">红灯 GPIO{spec.pins.ledRed}</div>
                  <div className="hw-led-state">{snap.mode === 'ALERT' ? (snap.muted ? '静音快闪!' : '报警快闪') : snap.noiseAlertActive ? '噪音提醒' : snap.redOn ? '点亮' : '熄灭'}</div>
                </div>
              </div>

              {spec.template !== 'night_light' && (
                <div className={`hw-led-card ${snap.buzzerOn ? 'lit-buzz' : ''}`} data-testid="buzzer-indicator">
                  <span className={`buzz-icon ${snap.buzzerOn ? 'ringing' : ''}`}>♪</span>
                  <div>
                    <div className="hw-led-name">蜂鸣器 {spec.pins.buzzer ? `GPIO${spec.pins.buzzer}` : ''}</div>
                    <div className="hw-led-state">
                      {snap.buzzerOn ? '正在发声' : snap.mode === 'ALERT' ? '被静音抑制' : '静默'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sensor excitation sliders */}
        <div className={`sensor-deck ${focusZone === 'sensors' ? 'demo-focus-inner' : ''}`} data-demo-zone="sensors" data-testid="sensor-deck">
          <div className="sensor-deck-head">
            <div className="sensor-deck-title">
              <Gauge size={15} className="text-amber" />
              <strong>传感器激励台</strong>
              <span className="deck-sub">拖动即改真实输入，阈值色带一目了然</span>
            </div>
            <div className="fault-controls">
              {snap.faultCount > 0 && sensors.sensorOnline === false && (
                <span className="fault-count-badge">读取失败 {Math.min(3, snap.faultCount)}/3</span>
              )}
              <button
                className={`btn btn-tiny ${sensors.sensorOnline ? 'btn-ghost' : 'btn-danger'}`}
                onClick={() => onSensorChange('sensorOnline', !sensors.sensorOnline)}
                data-testid="fault-toggle"
                title="断开传感器数据线，测试连续 3 次读取失败后的保护逻辑"
              >
                {sensors.sensorOnline ? <><Unplug size={12} /> 模拟断线测试</> : <><RotateCcw size={12} /> 恢复传感器连接</>}
              </button>
            </div>
          </div>

          <div className="sliders-grid">
            {spec.template === 'pomodoro' && (
              <>
                <SliderRow
                  label="环境噪音"
                  value={sensors.noiseDb}
                  min={30}
                  max={105}
                  unit="dB"
                  zoneBg={trackZones(30, 105, [{ from: 30, to: spec.params.noiseDb, color: 'rgba(56,224,141,0.22)' }, { from: spec.params.noiseDb, to: 105, color: 'rgba(255,92,72,0.35)' }])}
                  marks={[{ v: spec.params.noiseDb, label: `阈值 ${spec.params.noiseDb}dB`, color: '#f2b544' }]}
                  onChange={(v) => onSensorChange('noiseDb', v)}
                  testId="slider-noise"
                >
                  <button className="chip-mini" onClick={() => onSensorChange('noiseDb', 40)}>安静 40dB</button>
                  <button className="chip-mini accent" onClick={() => onSensorChange('noiseDb', 80)} data-testid="noise-loud-btn">吵闹 80dB</button>
                </SliderRow>

                <SliderRow
                  label="倒计时时长设定"
                  value={spec.params.durationMin}
                  min={1}
                  max={90}
                  unit="min"
                  onChange={(v) => onParamChange({ durationMin: v })}
                  testId="slider-duration"
                >
                  <button className="chip-mini" onClick={() => onWarpToSec(10)} data-testid="warp-10s"><FastForward size={11} /> 快进剩 10s</button>
                  <button className="chip-mini accent" onClick={() => onWarpToSec(0)} data-testid="warp-now"><BellRing size={11} /> 立即触发到点</button>
                </SliderRow>
              </>
            )}

            {spec.template === 'soil_alarm' && (
              <>
                <SliderRow
                  label="土壤湿度"
                  value={sensors.soilPct}
                  min={0}
                  max={100}
                  unit="%"
                  zoneBg={trackZones(0, 100, [
                    { from: 0, to: spec.params.soilTh, color: 'rgba(255,92,72,0.38)' },
                    { from: spec.params.soilTh, to: spec.params.soilTh + spec.params.hyst, color: 'rgba(242,181,68,0.4)' },
                    { from: spec.params.soilTh + spec.params.hyst, to: 100, color: 'rgba(56,224,141,0.24)' },
                  ])}
                  marks={[
                    { v: spec.params.soilTh, label: `${spec.params.soilTh}%报警`, color: '#ff6b5b' },
                    { v: spec.params.soilTh + spec.params.hyst, label: `${spec.params.soilTh + spec.params.hyst}%撤防`, color: '#38e08d' },
                  ]}
                  onChange={(v) => onSensorChange('soilPct', v)}
                  testId="slider-soil"
                >
                  <button className="chip-mini accent" onClick={() => onSensorChange('soilPct', 20)} data-testid="soil-dry-btn">缺水 20%</button>
                  <button className="chip-mini" onClick={() => onSensorChange('soilPct', 31)} title="高于报警线但低于撤防线，验证迟滞不回跳">临界 31%</button>
                  <button className="chip-mini green" onClick={() => onSensorChange('soilPct', 42)}>浇水 42%</button>
                </SliderRow>

                <div className="param-pair-card">
                  <div className="param-pair-item">
                    <label>报警阈值 (%)</label>
                    <input type="number" min={5} max={90} value={spec.params.soilTh} onChange={(e) => onParamChange({ soilTh: Math.max(5, Math.min(90, Number(e.target.value) || 30)) })} />
                  </div>
                  <div className="param-pair-item">
                    <label>撤防回差 (%)</label>
                    <input type="number" min={1} max={20} value={spec.params.hyst} onChange={(e) => onParamChange({ hyst: Math.max(1, Math.min(20, Number(e.target.value) || 3)) })} />
                  </div>
                  <div className="hyst-explain">琥珀带为迟滞区：在带内保持原状态，不会来回跳变。</div>
                </div>
              </>
            )}

            {spec.template === 'comfort' && (
              <>
                <SliderRow
                  label="空气湿度 (RH)"
                  value={sensors.rhPct}
                  min={0}
                  max={100}
                  unit="%"
                  zoneBg={trackZones(0, 100, [
                    { from: 0, to: spec.params.rhLo, color: 'rgba(255,92,72,0.38)' },
                    { from: spec.params.rhLo, to: spec.params.rhLo + 2, color: 'rgba(242,181,68,0.38)' },
                    { from: spec.params.rhLo + 2, to: 100, color: 'rgba(56,224,141,0.22)' },
                  ])}
                  marks={[{ v: spec.params.rhLo, label: `低湿线 ${spec.params.rhLo}%`, color: '#ff6b5b' }]}
                  onChange={(v) => onSensorChange('rhPct', v)}
                  testId="slider-rh"
                >
                  <button className="chip-mini accent" onClick={() => onSensorChange('rhPct', 22)} data-testid="rh-dry-btn">干燥 22%</button>
                  <button className="chip-mini green" onClick={() => onSensorChange('rhPct', 48)} data-testid="rh-normal-btn">舒适 48%</button>
                </SliderRow>

                <SliderRow
                  label="空气温度"
                  value={sensors.tempC}
                  min={-5}
                  max={50}
                  step={0.5}
                  unit="℃"
                  marks={[{ v: spec.params.tempHi, label: `高温线 ${spec.params.tempHi}℃`, color: '#f2b544' }]}
                  onChange={(v) => onSensorChange('tempC', v)}
                  testId="slider-temp"
                >
                  <button className="chip-mini accent" onClick={() => onSensorChange('tempC', Math.max(spec.params.tempHi + 5, 35))}>高温 {Math.max(spec.params.tempHi + 5, 35)}℃</button>
                  <button className="chip-mini" onClick={() => onSensorChange('tempC', 25)}>常温 25℃</button>
                </SliderRow>
              </>
            )}

            {spec.template === 'night_light' && (
              <>
                <SliderRow
                  label="环境光照强度"
                  value={sensors.lightPct}
                  min={0}
                  max={100}
                  unit="%"
                  zoneBg={trackZones(0, 100, [{ from: 0, to: spec.params.lightTh, color: 'rgba(242,181,68,0.32)' }, { from: spec.params.lightTh, to: 100, color: 'rgba(77,171,247,0.22)' }])}
                  marks={[{ v: spec.params.lightTh, label: `天黑 <${spec.params.lightTh}%`, color: '#f2b544' }]}
                  onChange={(v) => onSensorChange('lightPct', v)}
                  testId="slider-light"
                >
                  <button className="chip-mini accent" onClick={() => onSensorChange('lightPct', 15)}>天黑 15%</button>
                  <button className="chip-mini" onClick={() => onSensorChange('lightPct', 80)}>白天 80%</button>
                </SliderRow>

                <div className="pir-card">
                  <div className="pir-head">
                    <span>PIR 人体红外信号</span>
                    <button className={`toggle-pill ${sensors.motion ? 'on' : ''}`} onClick={() => onSensorChange('motion', !sensors.motion)} data-testid="motion-toggle">
                      {sensors.motion ? '● 检测到人体' : '○ 当前无人'}
                    </button>
                  </div>
                  <div className="pir-actions">
                    <button className="btn btn-tiny btn-primary" onClick={() => { onSensorChange('lightPct', Math.max(10, spec.params.lightTh - 10)); onSensorChange('motion', true); window.setTimeout(() => onSensorChange('motion', false), 2500); }}>
                      模拟有人走过再离开
                    </button>
                    <span className="pir-hold-text">离开后延时 {snap.lampHoldRemainingSec > 0 ? `${snap.lampHoldRemainingSec.toFixed(1)}s` : `${spec.params.holdSec}s`}</span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <TelemetryPanel snap={snap} spec={spec} sensors={sensors} />
    </section>
  );
};

function trackZones(min: number, max: number, zones: { from: number; to: number; color: string }[]): string {
  const stops: string[] = [];
  for (const z of zones) {
    const p1 = Math.max(0, Math.min(100, ((z.from - min) / (max - min)) * 100));
    const p2 = Math.max(0, Math.min(100, ((z.to - min) / (max - min)) * 100));
    stops.push(`${z.color} ${p1}%`, `${z.color} ${p2}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  zoneBg?: string;
  marks?: { v: number; label: string; color: string }[];
  onChange: (v: number) => void;
  testId?: string;
  children?: React.ReactNode;
}> = ({ label, value, min, max, step = 1, unit, zoneBg, marks, onChange, testId, children }) => {
  return (
    <div className="slider-card">
      <div className="slider-head">
        <span className="slider-label">{label}</span>
        <span className="slider-value" data-testid={testId ? `${testId}-value` : undefined}>{value}<small>{unit}</small></span>
      </div>
      <div className="slider-track-wrap">
        {marks?.map((m) => {
          const pct = Math.max(0, Math.min(100, ((m.v - min) / (max - min)) * 100));
          return (
            <span key={m.label} className="track-mark" style={{ left: `${pct}%` }} title={m.label}>
              <span className="mark-line" style={{ background: m.color }} />
            </span>
          );
        })}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          style={zoneBg ? { background: zoneBg } : undefined}
          onChange={(e) => onChange(Number(e.target.value))}
          data-testid={testId}
          aria-label={label}
        />
      </div>
      {marks && marks.length > 0 && (
        <div className="mark-labels">
          {marks.map((m) => <span key={m.label} style={{ color: m.color }}>{m.label}</span>)}
        </div>
      )}
      <div className="slider-quick">{children}</div>
    </div>
  );
};

const PhysBtn: React.FC<{ label: string; sub: string; color: string; onClick: () => void; active?: boolean; testId: string }> = ({ label, sub, color, onClick, active, testId }) => (
  <button className={`phys-btn ${active ? 'pressed' : ''}`} style={{ ['--btn-accent' as string]: color }} onClick={onClick} data-testid={testId}>
    <span className="phys-cap" />
    <span className="phys-label">{label}</span>
    <span className="phys-sub">{sub}</span>
  </button>
);

const TelemetryPanel: React.FC<{ snap: SimSnapshot; spec: HardwareSpec; sensors: SensorInputs }> = ({ snap, spec }) => {
  const [tab, setTab] = useState<'events' | 'pins' | 'scope'>('events');
  return (
    <div className="telemetry-panel">
      <div className="telemetry-tabs">
        <button className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>
          <Terminal size={13} /> 实时事件流
          {snap.mode === 'ALERT' && <span className="alert-dot" />}
        </button>
        <button className={tab === 'pins' ? 'active' : ''} onClick={() => setTab('pins')}>
          <Cpu size={13} /> 引脚电平表
        </button>
        <button className={tab === 'scope' ? 'active' : ''} onClick={() => setTab('scope')}>
          <Activity size={13} /> GPIO 波形示波器
        </button>
      </div>

      {tab === 'events' && (
        <div className="event-list" data-testid="event-list">
          {[...snap.events].reverse().slice(0, 5).map((ev) => (
            <div key={ev.id} className={`event-row ev-${ev.kind}`}>
              <span className="ev-time">t+{ev.t.toFixed(1)}s</span>
              <span className={`ev-tag tag-${ev.kind}`}>{ev.kind === 'alert' ? '报警' : ev.kind === 'warn' ? '保护' : ev.kind === 'ok' ? '状态' : '事件'}</span>
              <span className="ev-text">{ev.text}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'pins' && (
        <div className="pin-table-wrap">
          <table className="pin-table">
            <thead><tr><th>信号</th><th>引脚</th><th>电平/读数</th><th>回路说明</th></tr></thead>
            <tbody>
              {snap.pinLevels.map((p) => (
                <tr key={p.key} className={p.active ? 'pin-active' : ''}>
                  <td><span className={`pin-dot ${p.active ? 'on' : ''}`} />{p.label}</td>
                  <td className="mono">{p.pin}</td>
                  <td className={`mono ${p.active ? 'text-amber' : ''}`}>{p.level}</td>
                  <td className="pin-detail">{p.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'scope' && <ScopeCanvas snap={snap} />}
    </div>
  );
};

const ScopeCanvas: React.FC<{ snap: SimSnapshot }> = ({ snap }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const histRef = useRef<{ red: number; green: number; buzz: number }[]>([]);

  useEffect(() => {
    const h = histRef.current;
    h.push({ red: snap.redOn ? 1 : 0, green: snap.greenPwm, buzz: snap.buzzerOn ? 1 : 0 });
    if (h.length > 160) h.shift();

    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const w = c.width, hh = c.height;
    ctx.fillStyle = '#060d0a';
    ctx.fillRect(0, 0, w, hh);

    ctx.strokeStyle = '#12251d';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, hh); ctx.stroke(); }
    for (let y = 0; y < hh; y += 15) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    const drawTrace = (key: 'red' | 'green' | 'buzz', color: string, baseY: number, amp: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      h.forEach((pt, i) => {
        const x = (i / 160) * w;
        const y = baseY - pt[key] * amp;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prev = h[i - 1][key];
          ctx.lineTo(x, baseY - prev * amp);
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();
    };
    drawTrace('red', '#ff6b5b', 32, 22);
    drawTrace('green', '#38e08d', 68, 22);
    drawTrace('buzz', '#f2b544', 106, 22);

    ctx.fillStyle = '#8aa898';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillText('LED_R', 6, 14);
    ctx.fillText('LED_G/PWM', 58, 14);
    ctx.fillText('BUZZER', 136, 14);
  });

  return (
    <div className="scope-box">
      <canvas ref={ref} width={480} height={112} className="scope-canvas" />
      <div className="scope-legend">
        <span style={{ color: '#ff6b5b' }}>■ 红灯电平</span>
        <span style={{ color: '#38e08d' }}>■ 主灯 / PWM 占空</span>
        <span style={{ color: '#f2b544' }}>■ 蜂鸣器电平</span>
      </div>
    </div>
  );
};

export const AlertFaultBannerIcon: React.FC = () => <AlertTriangle size={14} />;
