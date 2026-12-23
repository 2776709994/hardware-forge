import React, { useMemo, useState } from 'react';
import type { HardwareSpec, PinLevel, SimSnapshot, WiringItem } from '../types';
import { TEMPLATES, usesBuzzer } from '../engine/templates';

interface Props {
  spec: HardwareSpec;
  snap: SimSnapshot;
  wiring: WiringItem[];
  selectedGroup: string | null;
  selectedWireId: string | null;
  onSelectWire: (id: string | null) => void;
  onButton: (btn: 'start' | 'pause' | 'mute' | 'reset') => void;
  onSensorClick: () => void;
}

interface WireDef {
  wid?: string;
  netKey: string;
  group: string;
  label: string;
  from: [number, number];
  to: [number, number];
  color: string;
  active: boolean;
  kind: 'signal' | 'power' | 'gnd' | 'i2c';
  bow?: number;
}

function bezier(a: [number, number], b: [number, number], bow = 0): string {
  const dx = Math.max(26, Math.abs(b[0] - a[0]) * 0.46);
  const dir = b[0] >= a[0] ? 1 : -1;
  const c1x = a[0] + dir * dx;
  const c1y = a[1] + bow;
  const c2x = b[0] - dir * dx;
  const c2y = b[1] - bow * 0.6;
  return `M ${a[0]} ${a[1]} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b[0]} ${b[1]}`;
}

export const CircuitBoard: React.FC<Props> = ({ spec, snap, wiring, selectedGroup, selectedWireId, onSelectWire, onButton, onSensorClick }) => {
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);
  const p = spec.pins;
  const meta = TEMPLATES[spec.template];
  const pinMap = useMemo(() => {
    const m: Record<string, PinLevel> = {};
    for (const pl of snap.pinLevels) m[pl.key] = pl;
    return m;
  }, [snap.pinLevels]);

  const pl = (key: string) => pinMap[key];
  const redOn = snap.redOn;
  const greenPwm = snap.greenPwm;
  const buzzOn = snap.buzzerOn;

  // MCU pin rows (top to bottom ordered to minimize crossings)
  const mcuRows = [
    { net: 'GND', label: 'GND', pinText: 'GND', y: 110 },
    { net: 'VCC', label: spec.board === 'esp32' ? '3V3' : '5V', pinText: spec.board === 'esp32' ? '3V3' : '5V', y: 126 },
    { net: 'SCL', label: 'SCL', pinText: p.oledScl, y: 142 },
    { net: 'SDA', label: 'SDA', pinText: p.oledSda, y: 158 },
    { net: 'ledRed', label: 'LED_R', pinText: p.ledRed, y: 174 },
    { net: 'ledGreen', label: 'LED_G', pinText: p.ledGreen, y: 190 },
    { net: 'buzzer', label: 'BUZ', pinText: p.buzzer, y: 206, omit: !usesBuzzer(spec) },
    { net: 'btnStart', label: 'KEY1', pinText: p.btnStart, y: 222 },
    { net: 'btnPause', label: 'KEY2', pinText: p.btnPause, y: 238 },
    { net: 'btnMute', label: 'KEY3', pinText: p.btnMute, y: 254 },
    { net: 'btnReset', label: 'KEY4', pinText: p.btnReset, y: 270 },
    { net: 'sensor1', label: 'SNS1', pinText: spec.template === 'soil_alarm' ? p.soil : spec.template === 'pomodoro' ? p.sound : spec.template === 'comfort' ? p.dht : p.pir, y: 286 },
    { net: 'sensor2', label: 'SNS2', pinText: p.ldr, y: 302, omit: spec.template !== 'night_light' },
  ];

  const mcuY = (net: string) => mcuRows.find((r) => r.net === net)?.y ?? 110;

  // Wiring table lookup by boardPin + net for exact 1:1 correspondence
  const wires: WireDef[] = useMemo(() => {
    const out: WireDef[] = [];
    const pushW = (netKey: string, group: string, label: string, from: [number, number], to: [number, number], color: string, active: boolean, kind: WireDef['kind'], bow = 0, row?: WiringItem) => {
      out.push({ wid: row?.id, netKey, group, label, from, to, color, active, kind, bow });
    };

    // OLED 4 wires
    pushW('oled_gnd', 'OLED 显示屏', 'OLED GND ↔ 开发板 GND', [224, mcuY('GND')], [292, 72], '#3d4854', false, 'gnd', -6, wiring.find((w) => w.group === 'OLED 显示屏' && w.modulePin === 'GND'));
    pushW('oled_vcc', 'OLED 显示屏', `OLED VCC ↔ ${spec.board === 'esp32' ? '3V3' : '5V'}`, [224, mcuY('VCC')], [292, 86], '#ef5350', true, 'power', 4, wiring.find((w) => w.group === 'OLED 显示屏' && w.modulePin === 'VCC'));
    pushW('oled_scl', 'OLED 显示屏', `OLED SCL ↔ ${p.oledScl} (I2C 时钟)`, [224, mcuY('SCL')], [292, 100], '#4dabf7', true, 'i2c', 0, wiring.find((w) => w.group === 'OLED 显示屏' && w.modulePin === 'SCL'));
    pushW('oled_sda', 'OLED 显示屏', `OLED SDA ↔ ${p.oledSda} (I2C 数据)`, [224, mcuY('SDA')], [292, 114], '#f2c94c', true, 'i2c', 8, wiring.find((w) => w.group === 'OLED 显示屏' && w.modulePin === 'SDA'));

    // Red LED signal & GND
    pushW('ledRed', '灯光与蜂鸣', `红 LED 回路 GPIO${p.ledRed} → 220Ω`, [224, mcuY('ledRed')], [320, 196], '#38e08d', redOn, 'signal', 0, wiring.find((w) => w.activeSignal === 'ledRed'));
    pushW('red_gnd', '灯光与蜂鸣', '红 LED 负极 → GND 总线', [396, 196], [674, 196], '#3d4854', false, 'gnd', 0);

    // Green/Main LED
    pushW('ledGreen', '灯光与蜂鸣', `${meta.ledGreenLabel} GPIO${p.ledGreen}`, [224, mcuY('ledGreen')], [320, 246], '#b197fc', greenPwm > 0.15, 'signal', 0, wiring.find((w) => w.activeSignal === 'ledGreen'));
    pushW('green_gnd', '灯光与蜂鸣', '主灯负极 → GND 总线', [396, 246], [674, 246], '#3d4854', false, 'gnd', 0);

    if (usesBuzzer(spec)) {
      pushW('buzzer', '灯光与蜂鸣', `蜂鸣器信号 GPIO${p.buzzer}`, [224, mcuY('buzzer')], [530, 198], '#ffa94d', buzzOn, 'signal', -10, wiring.find((w) => w.activeSignal === 'buzzer'));
      pushW('buz_gnd', '灯光与蜂鸣', '蜂鸣器 GND', [586, 212], [674, 212], '#7d8896', false, 'gnd', 0);
    }

    // Buttons signal wires (to clear corridor above button row)
    const btns: { key: string; net: string; label: string; x: number }[] = [
      { key: 'btnStart', net: 'btnStart', label: '开始键', x: 314 },
      { key: 'btnPause', net: 'btnPause', label: '暂停键', x: 352 },
      { key: 'btnMute', net: 'btnMute', label: '静音键', x: 390 },
      { key: 'btnReset', net: 'btnReset', label: '复位键', x: 428 },
    ];
    for (const b of btns) {
      const bActive = Boolean(pl(b.key)?.active);
      pushW(b.net, '实体按键（4个）', `${b.label} GPIO${(pl(b.key)?.pin || '')} (低电平触发)`, [224, mcuY(b.net)], [b.x, 356], '#3aa981', bActive, 'signal', b.x === 314 ? 12 : -14, wiring.find((w) => w.activeSignal === b.net));
    }

    // Sensor wires (corridor y=292..336)
    if (spec.template === 'pomodoro') {
      const active = Boolean(pl('noiseActive')?.active);
      pushW('sensor1', '传感器', `声音 AO ↔ GPIO ${p.sound}`, [224, mcuY('sensor1')], [474, 292], '#ffa94d', active, 'signal', 8, wiring.find((w) => w.activeSignal === 'noiseActive'));
    } else if (spec.template === 'soil_alarm') {
      const active = Boolean(pl('soilAlert')?.active);
      pushW('sensor1', '传感器', `土壤 AO ↔ ADC1 GPIO ${p.soil}`, [224, mcuY('sensor1')], [474, 292], '#ffa94d', active, 'signal', 8, wiring.find((w) => w.activeSignal === 'soilAlert'));
    } else if (spec.template === 'comfort') {
      const active = Boolean(pl('comfortAlert')?.active);
      pushW('sensor1', '传感器', `DHT22 DATA ↔ GPIO ${p.dht}`, [224, mcuY('sensor1')], [474, 292], '#ffa94d', active || pinMap['comfortAlert']?.level === 'ERR', 'signal', 8, wiring.find((w) => w.activeSignal === 'comfortAlert'));
    } else {
      pushW('sensor1', '传感器', `PIR OUT ↔ GPIO ${p.pir}`, [224, mcuY('sensor1')], [474, 292], '#ffa94d', Boolean(pl('motion')?.active), 'signal', 4, wiring.find((w) => w.activeSignal === 'motion'));
      pushW('sensor2', '传感器', `光敏分压节点 ↔ ADC ${p.ldr}`, [224, mcuY('sensor2')], [474, 338], '#b197fc', Boolean(pl('darkActive')?.active), 'signal', 12, wiring.find((w) => w.activeSignal === 'darkActive'));
    }
    return out;
  }, [wiring, p, spec.template, spec.board, redOn, greenPwm, buzzOn, pinMap, meta.ledGreenLabel, snap]);

  // Suppress unused variable warning cleanly
  void mcuRows;

  const selectedWiringRow = selectedWireId ? wiring.find((w) => w.id === selectedWireId) : undefined;

  const btnPlunger = (key: string, x: number, label: string, id: 'start' | 'pause' | 'mute' | 'reset', accent: string) => {
    const pressed = Boolean(pl(key)?.active);
    return (
      <g className="svg-click" onClick={() => onButton(id)}>
        <title>{label}（点击按下）</title>
        <rect x={x - 13} y={356} width="26" height="24" rx="3" fill="#26303a" stroke="#11181e" strokeWidth="1.5" />
        <rect x={x - 7} y={pressed ? 362 : 359} width="14" height="14" rx="2.5" fill={pressed ? accent : '#cfd6df'} stroke={accent} strokeWidth="2" />
        <text x={x} y="392" textAnchor="middle" fontSize="10" fontWeight="700" fill="#2c2820">{label}</text>
      </g>
    );
  };

  return (
    <div className="circuit-wrap">
      <svg viewBox="0 0 700 462" className="circuit-svg" role="img" aria-label="实时交互电路仿真图" data-testid="circuit-svg">
        <defs>
          <pattern id="circuitGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="#22372e" opacity="0.7" />
          </pattern>
          <pattern id="bbHoles" width="10" height="10" patternUnits="userSpaceOnUse">
            <rect width="10" height="10" fill="none" />
            <circle cx="5" cy="5" r="1.35" fill="#7f7768" />
          </pattern>
          <radialGradient id="redGlow">
            <stop offset="0%" stopColor="#ff5c48" stopOpacity="0.95" />
            <stop offset="35%" stopColor="#ff5c48" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ff5c48" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="greenGlow">
            <stop offset="0%" stopColor={meta.ledGreenColor} stopOpacity="0.95" />
            <stop offset="40%" stopColor={meta.ledGreenColor} stopOpacity="0.35" />
            <stop offset="100%" stopColor={meta.ledGreenColor} stopOpacity="0" />
          </radialGradient>
          <filter id="softShadow" x="-10%" y="-10%" width="120%" height="130%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#000" floodOpacity="0.35" />
          </filter>
        </defs>

        <rect x="0" y="0" width="700" height="462" rx="10" fill="url(#circuitGrid)" />

        {/* Breadboard body */}
        <g filter="url(#softShadow)">
          <rect x="266" y="36" width="424" height="404" rx="12" fill="#d7d0c0" stroke="#a49b88" strokeWidth="1.5" />
          <rect x="278" y="48" width="4" height="380" fill="#e05252" opacity="0.7" />
          <rect x="284" y="48" width="4" height="380" fill="#4dabf7" opacity="0.7" />
          <rect x="668" y="48" width="3.5" height="380" fill="#4dabf7" opacity="0.8" />
          {/* Hole fields */}
          <rect x="298" y="56" width="352" height="176" fill="url(#bbHoles)" opacity="0.55" />
          <rect x="298" y="248" width="352" height="180" fill="url(#bbHoles)" opacity="0.55" />
          {/* Center trench */}
          <rect x="296" y="238" width="358" height="8" fill="#b9b09e" />
          <text x="288" y="448" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#4c463a">GND RAIL · 所有模块共地</text>
          <text x="560" y="56" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#3f5b78">+ - 电源轨</text>
        </g>

        {/* MCU Board */}
        <g filter="url(#softShadow)">
          <rect x="28" y="92" width="196" height="286" rx="9" fill={spec.board === 'esp32' ? '#192621' : '#0e5aa2'} stroke={spec.board === 'esp32' ? '#2d443b' : '#3b8ad8'} strokeWidth="1.5" />
          {/* USB port */}
          <rect x="16" y="196" width="28" height="42" rx="3" fill="#b7c1cc" stroke="#77828e" strokeWidth="1.5" />
          <rect x="16" y="204" width="10" height="26" fill="#5b6670" />
          {/* Mounting holes */}
          {[[40, 104], [212, 104], [40, 366], [212, 366]].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="4.5" fill="#0d1512" stroke="#c9ad62" strokeWidth="1.2" />
          ))}

          {spec.board === 'esp32' ? (
            <>
              <rect x="58" y="108" width="120" height="66" rx="4" fill="#cfd6dc" stroke="#9aa5b1" strokeWidth="1.5" />
              <path d="M64 116h108M64 121h108" stroke="#b3bdc7" strokeWidth="1" />
              <text x="118" y="140" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#2b353d">ESP32-WROOM-32</text>
              <text x="118" y="156" textAnchor="middle" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#4a5863">2.4GHz Wi-Fi + BT</text>
              <rect x="70" y="300" width="86" height="36" rx="3" fill="#0f1814" stroke="#30453b" />
              <text x="113" y="316" textAnchor="middle" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#38e08d">CP2102 UART</text>
              <text x="113" y="330" textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#8aa898">GPIO → 右排针</text>
            </>
          ) : (
            <>
              <rect x="56" y="150" width="128" height="34" rx="3" fill="#1a222c" stroke="#3d4b59" />
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => (
                <g key={i}>
                  <rect x={60 + i * 9} y={145} width="4" height="6" fill="#bfc7cf" />
                  <rect x={60 + i * 9} y={183} width="4" height="6" fill="#bfc7cf" />
                </g>
              ))}
              <text x="120" y="171" textAnchor="middle" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#cfd8e3">ATmega328P-PU</text>
              <text x="124" y="304" textAnchor="middle" fontSize="18" fontWeight="700" fontFamily="Chakra Petch, sans-serif" fill="#e8f2ff" opacity="0.9">UNO R3</text>
              <text x="124" y="322" textAnchor="middle" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#bfe0ff">ARDUINO COMPATIBLE</text>
            </>
          )}

          {/* Pin header bar */}
          <rect x="208" y="100" width="18" height="212" fill="#101815" opacity="0.55" rx="2" />
          {mcuRows.map((r) => {
            const dim = r.omit;
            return (
              <g key={r.net} opacity={dim ? 0.28 : 1}>
                <rect x="218" y={r.y - 5} width="10" height="10" fill="#d9b445" stroke="#7e6322" strokeWidth="1" />
                <rect x="221" y={r.y - 1.5} width="4" height="3" fill="#2a2210" />
                <text x="212" y={r.y + 3} textAnchor="end" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="#e8efe9">{r.pinText}</text>
              </g>
            );
          })}
        </g>

        {/* Wires (drawn above boards but below components? Better: shadows+base under components so terminals tuck in) */}
        <g>
          {wires.map((w) => {
            const d = bezier(w.from, w.to, w.bow);
            const rowMatch = selectedWiringRow
              ? (w.wid === selectedWiringRow.id ||
                 (selectedWiringRow.powerRole === 'gnd' && w.kind === 'gnd' && (w.group === selectedWiringRow.group || selectedWiringRow.group === 'OLED 显示屏')) ||
                 (selectedWiringRow.powerRole === 'vcc' && w.kind === 'power' && (w.group === selectedWiringRow.group || selectedWiringRow.module.includes('OLED'))))
              : false;
            const highlighted = (selectedGroup !== null && w.group === selectedGroup) || rowMatch;
            const dimOthers = (selectedGroup !== null || selectedWireId !== null) && !highlighted;
            return (
              <g key={w.netKey} opacity={dimOthers ? 0.28 : 1} className="wire-group">
                {highlighted && <path d={d} fill="none" stroke="#f2b544" strokeWidth="13" strokeOpacity="0.35" strokeLinecap="round" className="wire-halo-anim" />}
                <path d={d} fill="none" stroke="#000" strokeWidth="6" strokeOpacity="0.28" strokeLinecap="round" transform="translate(0,2)" />
                <path d={d} fill="none" stroke={w.color} strokeWidth="3.4" strokeLinecap="round" />
                {w.active && <path d={d} fill="none" stroke="#fff6cf" strokeWidth="2.2" strokeDasharray="5 17" strokeLinecap="round" className="wire-flow-anim" />}
                <circle cx={w.from[0]} cy={w.from[1]} r="3" fill={w.color} />
                <circle cx={w.to[0]} cy={w.to[1]} r="3" fill={w.color} />
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="14"
                  className="wire-hit"
                  onMouseEnter={() => setHoverInfo(w.label)}
                  onMouseLeave={() => setHoverInfo(null)}
                  onClick={() => onSelectWire(selectedWireId === w.wid && w.wid ? null : w.wid || null)}
                />
              </g>
            );
          })}
        </g>

        {/* OLED Module on breadboard */}
        <g filter="url(#softShadow)">
          <rect x="292" y="52" width="164" height="96" rx="5" fill="#143a68" stroke="#23588f" strokeWidth="1.5" />
          <rect x="306" y="62" width="136" height="60" rx="3" fill="#050a10" stroke="#2c3540" strokeWidth="2" />
          <rect x="308" y="64" width="132" height="14" fill="#3a2d08" opacity="0.65" />
          <rect x="308" y="78" width="132" height="42" fill="#08243a" opacity="0.45" />
          <text x="374" y="95" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={snap.mode === 'ALERT' ? '#ff7a66' : '#63d2ff'}>
            {snap.oledLines[1]}
          </text>
          <text x="374" y="114" textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#8fb8d8">
            {snap.oledLines[2]}
          </text>
          <text x="374" y="138" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="#cfe6ff">0.96" OLED · 0x3C</text>
          {[72, 86, 100, 114].map((yy, i) => (
            <g key={i}>
              <rect x="287" y={yy - 3} width="8" height="6" fill="#e5c158" />
              <text x="286" y={yy + 3} textAnchor="end" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#2c2820">{['GND', 'VCC', 'SCL', 'SDA'][i]}</text>
            </g>
          ))}
        </g>

        {/* Red LED + Resistor */}
        <g className="svg-click" onClick={() => onSelectWire(wires.find((w) => w.netKey === 'ledRed')?.wid || null)}>
          <title>红色报警 LED（串 220Ω，当前估算电流 {(3.3 - 1.9) / 220 * 1000 < 10 ? ((3.3 - 1.9) / 220 * 1000).toFixed(1) : '14.1'}mA）</title>
          {redOn && <circle cx="380" cy="196" r="34" fill="url(#redGlow)" />}
          {/* Resistor */}
          <line x1="310" y1="196" x2="324" y2="196" stroke="#5c6570" strokeWidth="2" />
          <rect x="324" y="190" width="34" height="12" rx="3" fill="#ead7ab" stroke="#b9a16b" strokeWidth="1" />
          <rect x="329" y="190" width="3" height="12" fill="#d43f3f" />
          <rect x="335" y="190" width="3" height="12" fill="#d43f3f" />
          <rect x="341" y="190" width="3" height="12" fill="#8d5b2b" />
          <rect x="351" y="190" width="2" height="12" fill="#d4af37" />
          <line x1="358" y1="196" x2="370" y2="196" stroke="#5c6570" strokeWidth="2" />
          {/* LED */}
          <circle cx="380" cy="196" r="10.5" fill={redOn ? '#ff4d3d' : '#8f2620'} stroke={redOn ? '#ffb0a6' : '#5d1b17'} strokeWidth="1.5" />
          <circle cx="377" cy="193" r="2.5" fill={redOn ? '#ffe3df' : '#c96b63'} opacity={redOn ? 1 : 0.5} />
          <line x1="390" y1="196" x2="398" y2="196" stroke="#5c6570" strokeWidth="2" />
          <text x="352" y="218" textAnchor="middle" fontSize="9" fontWeight="700" fill="#3a3328">红灯 220Ω</text>
          <text x="350" y="184" textAnchor="middle" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#6e3b32">220Ω</text>
        </g>

        {/* Green / Main LED + Resistor */}
        <g className="svg-click" onClick={() => onSelectWire(wires.find((w) => w.netKey === 'ledGreen')?.wid || null)}>
          <title>{meta.ledGreenLabel}（PWM/状态，当前亮度 {Math.round(greenPwm * 100)}%）</title>
          {greenPwm > 0.05 && <circle cx="380" cy="246" r={18 + greenPwm * 22} fill="url(#greenGlow)" opacity={Math.min(1, greenPwm + 0.15)} />}
          <line x1="310" y1="246" x2="324" y2="246" stroke="#5c6570" strokeWidth="2" />
          <rect x="324" y="240" width="34" height="12" rx="3" fill="#ead7ab" stroke="#b9a16b" strokeWidth="1" />
          <rect x="329" y="240" width="3" height="12" fill="#d43f3f" />
          <rect x="335" y="240" width="3" height="12" fill="#d43f3f" />
          <rect x="341" y="240" width="3" height="12" fill="#8d5b2b" />
          <line x1="358" y1="246" x2="370" y2="246" stroke="#5c6570" strokeWidth="2" />
          <circle cx="380" cy="246" r="10.5" fill={meta.ledGreenColor} fillOpacity={0.2 + greenPwm * 0.8} stroke={greenPwm > 0.3 ? '#ffffff' : meta.ledGreenColor} strokeOpacity="0.7" strokeWidth="1.2" />
          <circle cx="377" cy="243" r="2.5" fill="#ffffff" opacity={0.25 + greenPwm * 0.7} />
          <line x1="390" y1="246" x2="398" y2="246" stroke="#5c6570" strokeWidth="2" />
          <text x="354" y="270" textAnchor="middle" fontSize="9" fontWeight="700" fill="#3a3328">{spec.template === 'night_light' ? '夜灯' : '状态灯'}</text>
        </g>

        {/* Buzzer */}
        {usesBuzzer(spec) && (
          <g>
            <title>有源蜂鸣器模块（当前 {buzzOn ? '发声中' : '静默'}）</title>
            {buzzOn && (
              <g className="buzzer-waves">
                <circle cx="558" cy="200" r="32" fill="none" stroke="#ffa94d" strokeWidth="2" className="bwave bwave-1" />
                <circle cx="558" cy="200" r="38" fill="none" stroke="#ffa94d" strokeWidth="1.5" className="bwave bwave-2" />
              </g>
            )}
            <rect x="528" y="172" width="60" height="54" rx="4" fill="#1d5c40" stroke="#143f2c" strokeWidth="1.5" />
            <circle cx="558" cy="200" r="19" fill="#1b1f24" stroke="#363d45" strokeWidth="2" />
            <circle cx="558" cy="200" r="5.5" fill={buzzOn ? '#ffb84d' : '#0a0c0e'} stroke="#4c565e" />
            <text x="558" y="236" textAnchor="middle" fontSize="9" fontWeight="700" fill="#3a3328">蜂鸣器</text>
          </g>
        )}

        {/* Buttons */}
        {btnPlunger('btnStart', 314, '开始', 'start', '#38e08d')}
        {btnPlunger('btnPause', 352, '暂停', 'pause', '#4dabf7')}
        {btnPlunger('btnMute', 390, '静音', 'mute', '#f2b544')}
        {btnPlunger('btnReset', 428, '复位', 'reset', '#ff6b5b')}

        {/* Sensor module */}
        <g className="svg-click" onClick={onSensorClick} filter="url(#softShadow)">
          <title>点击传感器快速切换正常 / 触发状态</title>
          <rect x="474" y="264" width="168" height="112" rx="5" fill={spec.template === 'soil_alarm' ? '#184d3b' : '#1d4f91'} stroke="#7aa8dc" strokeOpacity="0.4" strokeWidth="1.5" />
          <rect x="468" y={289} width="9" height="6" fill="#e5c158" />
          {spec.template === 'night_light' && <rect x="468" y={335} width="9" height="6" fill="#e5c158" />}

          <text x="484" y="282" fontSize="9.5" fontWeight="700" fill="#dbeaff">
            {spec.template === 'pomodoro' ? 'LM393 声音模块' : spec.template === 'soil_alarm' ? '电容式土壤探头' : spec.template === 'comfort' ? 'DHT22 温湿度' : 'PIR + 光敏 LDR'}
          </text>

          {spec.template === 'pomodoro' && (
            <>
              <circle cx="512" cy="324" r="17" fill="#cfd8e3" stroke="#8896a4" strokeWidth="2" />
              <circle cx="512" cy="324" r="12" fill="#556270" />
              {[-6, 0, 6].map((dx) => [-6, 0, 6].map((dy) => <circle key={`${dx}${dy}`} cx={512 + dx} cy={324 + dy} r="1.2" fill="#2e3842" />))}
              <rect x="540" y="308" width="26" height="26" rx="3" fill="#2a7de1" stroke="#144c94" />
              <circle cx="553" cy="321" r="8" fill="#d6b356" />
              <line x1="547" y1="321" x2="559" y2="321" stroke="#5c4514" strokeWidth="2" />
              <text x="486" y="365" fontSize="9" fontFamily="JetBrains Mono, monospace" fill="#ffd166">{pl('noiseActive')?.level || ''} AO</text>
              <text x="575" y="337" fontSize="8.5" fill="#c7e2ff">电位器</text>
              <text x="575" y="351" fontSize="8.5" fill="#c7e2ff">调灵敏度</text>
            </>
          )}

          {spec.template === 'soil_alarm' && (
            <>
              <path d="M505 366 C 502 338, 540 338, 548 320" fill="none" stroke="#171c20" strokeWidth="4" />
              <rect x="544" y="296" width="28" height="72" rx="12" fill="#13322b" stroke="#3f8f74" strokeWidth="1.2" />
              <rect x="550" y="302" width="4" height="58" rx="2" fill="#d4af37" />
              <rect x="562" y="302" width="4" height="58" rx="2" fill="#d4af37" />
              <rect x="552" y="310" width="12" height="3" fill="#d4af37" />
              <rect x="552" y="326" width="12" height="3" fill="#d4af37" />
              <rect x="552" y="342" width="12" height="3" fill="#d4af37" />
              <text x="486" y="346" fontSize="13" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={snap.mode === 'ALERT' ? '#ff8a75' : '#5cf2b0'}>
                {Math.round(simValue(spec, snap, 'soil'))}%
              </text>
              <text x="486" y="366" fontSize="8.5" fill="#bce9d8">电容防腐蚀</text>
              <text x="584" y="336" fontSize="8.5" fill="#bce9d8">3.3V</text>
            </>
          )}

          {spec.template === 'comfort' && (
            <>
              <rect x="492" y="296" width="46" height="62" rx="4" fill="#eceae4" stroke="#b7b3a7" strokeWidth="1.5" />
              {[306, 314, 322, 330, 338, 346].map((yy) => <line key={yy} x1="496" y1={yy} x2="504" y2={yy} stroke="#8f8b80" strokeWidth="2" />)}
              <rect x="510" y="306" width="20" height="36" rx="2" fill="#dcd8cd" />
              <text x="544" y="318" fontSize="11" fontFamily="JetBrains Mono, monospace" fill="#e8f3ff">{simValue(spec, snap, 'temp').toFixed(0)}°C</text>
              <text x="544" y="336" fontSize="11" fontFamily="JetBrains Mono, monospace" fill={snap.mode === 'ALERT' ? '#ff9c88' : '#7ee8ff'}>{Math.round(simValue(spec, snap, 'rh'))}%RH</text>
              <text x="544" y="356" fontSize="8.5" fill="#c7e2ff">2s 采样</text>
            </>
          )}

          {spec.template === 'night_light' && (
            <>
              <circle cx="518" cy="328" r="22" fill="#f2f4f6" stroke="#c5ccd4" strokeWidth="1.5" />
              <polygon points="518,308 534,318 534,338 518,348 502,338 502,318" fill="none" stroke="#b9c3ce" strokeWidth="1" />
              <line x1="518" y1="308" x2="518" y2="348" stroke="#d3d9e0" />
              <line x1="502" y1="318" x2="534" y2="338" stroke="#d3d9e0" />
              <circle cx="584" cy="328" r="16" fill="#d98b2c" stroke="#8c5312" strokeWidth="2" />
              <polyline points="574,322 580,316 584,328 590,318 595,332" fill="none" stroke="#3b2409" strokeWidth="1.6" />
              <text x="486" y="368" fontSize="8.5" fill="#dbeaff">PIR {simValue(spec, snap, 'motion') ? '有人' : '无人'}</text>
              <text x="558" y="368" fontSize="8.5" fill="#ffd166">光 {Math.round(simValue(spec, snap, 'light'))}%</text>
            </>
          )}
        </g>

        {/* GND return bus bar */}
        <path d="M 674 178 L 674 432 L 286 432" fill="none" stroke="#596474" strokeWidth="3" strokeDasharray="6 4" opacity="0.55" />
      </svg>

      <div className="circuit-statusbar" data-testid="circuit-statusbar">
        {selectedWiringRow ? (
          <span>
            <strong className="text-amber">已定位接线：</strong> {selectedWiringRow.module} · {selectedWiringRow.modulePin} ↔ 开发板 {selectedWiringRow.boardPin}（{selectedWiringRow.purpose}）
            <button className="mini-clear" onClick={() => onSelectWire(null)}>取消高亮 ×</button>
          </span>
        ) : (
          <span>{hoverInfo || '提示：点击导线看回路 · 点击面包板按键直接触发 · 点击传感器切换激励'}</span>
        )}
      </div>
    </div>
  );
};

function simValue(spec: HardwareSpec, snap: SimSnapshot, field: 'soil' | 'rh' | 'temp' | 'motion' | 'light'): number {
  // Derive from pinLevels level strings when possible so SVG graphic matches engine
  if (field === 'soil') {
    const l = snap.pinLevels.find((p) => p.key === 'soilAlert');
    if (l) return parseFloat(l.level) || 0;
    return 0;
  }
  if (field === 'rh' || field === 'temp') {
    const l = snap.pinLevels.find((p) => p.key === 'comfortAlert');
    if (l) {
      const m = l.level.match(/([\d.]+)°\s*([\d.]+)%/);
      if (m) return field === 'temp' ? parseFloat(m[1]) : parseFloat(m[2]);
    }
    return field === 'temp' ? 26 : 52;
  }
  if (field === 'motion') {
    const l = snap.pinLevels.find((p) => p.key === 'motion');
    return l?.level === 'HIGH' ? 1 : 0;
  }
  const l = snap.pinLevels.find((p) => p.key === 'darkActive');
  return l ? parseFloat(l.level) || 0 : 0;
}
