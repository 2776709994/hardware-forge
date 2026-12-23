import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardId, HardwareSpec, Lang, SensorInputs, SpecParams } from './types';
import { parseHardwarePrompt, rebindSpec } from './engine/parser';
import { SimulatorEngine } from './engine/simulator';
import { buildBom, buildWiring, bomTotal, TEMPLATES } from './engine/templates';
import { generateFirmware, preflightFirmware } from './engine/firmwareIndex';
import { validatePins } from './engine/pins';
import { generateHardwarePlan } from './engine/aiBridge';
import { decodeSpecFromHash, encodeSpecToHash } from './engine/exporter';
import { useSerialLink } from './hooks/useSerialLink';
import { useAutoDemo, type DemoActions } from './hooks/useAutoDemo';
import { TopBar } from './components/TopBar';
import { PromptStudio } from './components/PromptStudio';
import { WorkbenchStage } from './components/WorkbenchStage';
import { OutputDeck, type RightTab } from './components/OutputDeck';
import { AutoDemoBar, HelpModal, Toast } from './components/Overlays';

const DEFAULT_PROMPT = '做个宿舍静音倒计时番茄钟，吵了红灯闪';

function loadInitialSpec(): HardwareSpec {
  if (typeof window !== 'undefined' && window.location.hash && window.location.hash.includes('spec=')) {
    const d = decodeSpecFromHash(window.location.hash);
    if (d) {
      const base = parseHardwarePrompt(d.prompt, { board: d.board, lang: d.lang, templateOverride: d.template });
      return { ...base, params: { ...base.params, ...d.params } };
    }
  }
  return parseHardwarePrompt(DEFAULT_PROMPT);
}

export const App: React.FC = () => {
  const [spec, setSpec] = useState<HardwareSpec>(loadInitialSpec);
  const specRef = useRef(spec);
  specRef.current = spec;

  const [promptInput, setPromptInput] = useState(spec.prompt);
  const engineRef = useRef<SimulatorEngine | null>(null);
  if (!engineRef.current) engineRef.current = new SimulatorEngine(spec);

  const [snap, setSnap] = useState(() => engineRef.current!.getSnapshot());
  const [sensors, setSensors] = useState<SensorInputs>(() => ({ ...engineRef.current!.sensors }));
  const [speed, setSpeedState] = useState(1);
  const [soundOn, setSoundOn] = useState(false);
  const [generating, setGenerating] = useState(false);
  const generatingRef = useRef(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [engineInfo, setEngineInfo] = useState<{ mode: 'local-ir' | 'cloud-ai'; label: string }>({ mode: 'local-ir', label: '本地 IR 引擎就绪 · 免 API Key 离线可用' });
  const [rightTab, setRightTab] = useState<RightTab>('code');
  const [ownedIds, setOwnedIds] = useState<Set<string>>(new Set());
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [focusZone, setFocusZone] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // Simulation loop at 60fps internally, React state commit ~30fps
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastCommit = 0;
    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      engineRef.current!.tick(dt);
      if (now - lastCommit >= 33) {
        setSnap(engineRef.current!.getSnapshot());
        lastCommit = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Web Audio square-wave buzzer with click-free envelope (opt-in sound)
  const audioRef = useRef<{ ctx: AudioContext; gain: GainNode; osc: OscillatorNode } | null>(null);
  useEffect(() => {
    if (soundOn && !audioRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = 2400;
        gain.gain.value = 0;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        audioRef.current = { ctx, gain, osc };
      }
    }
    const a = audioRef.current;
    if (a) {
      if (soundOn && a.ctx.state === 'suspended') void a.ctx.resume();
      a.gain.gain.setTargetAtTime(soundOn && snap.buzzerOn ? 0.03 : 0.00001, a.ctx.currentTime, 0.005);
    }
  }, [soundOn, snap.buzzerOn]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        try { audioRef.current.osc.stop(); void audioRef.current.ctx.close(); } catch { /* ignore */ }
        audioRef.current = null;
      }
    };
  }, []);

  const applySpecDirect = useCallback((next: HardwareSpec, syncPrompt: boolean) => {
    suppressSyncUntil.current = performance.now() + 2200;
    setSpec(next);
    specRef.current = next;
    if (syncPrompt) setPromptInput(next.prompt);
    engineRef.current!.setSpec(next);
    setSensors({ ...engineRef.current!.sensors });
    setSnap(engineRef.current!.getSnapshot());
  }, []);

  const runGenerate = useCallback(async (promptText?: string, opts?: { board?: BoardId; lang?: Lang; instant?: boolean }) => {
    const text = (promptText ?? promptInput).trim();
    if (!text) {
      toast('先输入一句话需求，或点下方内置示例试试');
      return;
    }
    const board = opts?.board ?? specRef.current.board;
    const lang = opts?.lang ?? specRef.current.lang;

    if (opts?.instant) {
      const next = parseHardwarePrompt(text, { board, lang });
      applySpecDirect(next, true);
      return;
    }
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setStageIndex(0);
    const iv = window.setInterval(() => setStageIndex((s) => Math.min(3, s + 1)), 300);
    try {
      const res = await generateHardwarePlan(text, { board, lang });
      applySpecDirect(res.spec, true);
      setEngineInfo({
        mode: res.engine,
        label: res.engine === 'cloud-ai' ? `云端 AI + 本地 IR 校验 · ${(res.elapsedMs / 1000).toFixed(1)}s` : `本地 IR 引擎 · ${(res.elapsedMs / 1000).toFixed(1)}s 编译完成 · 免 Key`,
      });
      toast('已生成完整方案：电路、OLED、固件与接线同步就绪');
    } catch {
      // Final safety net: local parser must never throw or blank the screen
      const fallback = parseHardwarePrompt(text, { board, lang });
      applySpecDirect(fallback, true);
      setEngineInfo({ mode: 'local-ir', label: '本地 IR 兜底引擎 · 接口异常已自动恢复' });
      toast('接口繁忙，已用本地确定性引擎生成完整方案');
    } finally {
      window.clearInterval(iv);
      generatingRef.current = false;
      setGenerating(false);
      setStageIndex(0);
    }
  }, [applySpecDirect, promptInput, toast]);

  const handleParamChange = useCallback((patch: Partial<SpecParams>) => {
    const cur = specRef.current;
    const next: HardwareSpec = { ...cur, params: { ...cur.params, ...patch } };
    setSpec(next);
    specRef.current = next;
    engineRef.current!.setSpec(next);
    setSnap(engineRef.current!.getSnapshot());
  }, []);

  const handleSensorChange = useCallback(<K extends keyof SensorInputs>(key: K, val: SensorInputs[K]) => {
    engineRef.current!.setSensor(key, val);
    setSensors({ ...engineRef.current!.sensors });
    setSnap(engineRef.current!.getSnapshot());
  }, []);

  const handleButton = useCallback((btn: 'start' | 'pause' | 'mute' | 'reset') => {
    engineRef.current!.pressButton(btn);
    setSensors({ ...engineRef.current!.sensors });
    setSnap(engineRef.current!.getSnapshot());
  }, []);

  const handleSpeedChange = useCallback((s: number) => {
    engineRef.current!.setSpeed(s);
    setSpeedState(s);
  }, []);

  const handleWarpToSec = useCallback((secLeft: number) => {
    const curRem = engineRef.current!.getSnapshot().remainingSec;
    engineRef.current!.advanceCountdown(Math.max(0, curRem - secLeft));
    setSnap(engineRef.current!.getSnapshot());
  }, []);

  const switchSensorDomain = useCallback(() => {
    const toSoil = specRef.current.template !== 'soil_alarm';
    const th = toSoil ? specRef.current.params.rhLo : specRef.current.params.soilTh;
    const prompt = toSoil ? `花盆土壤湿度低于${th}%自动蜂鸣` : `阳台空气相对湿度低于${th}%自动蜂鸣`;
    const next = parseHardwarePrompt(prompt, { board: specRef.current.board, lang: specRef.current.lang, templateOverride: toSoil ? 'soil_alarm' : 'comfort' });
    applySpecDirect(next, true);
    toast(toSoil ? '已换用电容式土壤探头：电路、BOM 与固件全部更新' : '已换用 DHT22 空气温湿度：电路、BOM 与固件全部更新');
  }, [applySpecDirect, toast]);

  // Derived engineering outputs — single source of truth (spec)
  const bundle = useMemo(() => generateFirmware(spec), [spec]);
  const wiring = useMemo(() => buildWiring(spec), [spec]);
  const bom = useMemo(() => buildBom(spec), [spec]);
  const pinChecks = useMemo(() => validatePins(spec, bundle.mainCode), [spec, bundle]);
  const preChecks = useMemo(() => preflightFirmware(spec, bundle), [spec, bundle]);

  const serial = useSerialLink(() => specRef.current, () => engineRef.current!.sensors);

  // Auto-sync threshold/toggle params to connected serial board via SET command (debounced)
  const suppressSyncUntil = useRef(0);
  const lastParamSig = useRef('');
  useEffect(() => {
    const sig = [spec.params.silentFinish, spec.params.noiseAlert, spec.params.soilTh, spec.params.noiseDb, spec.params.lightTh, spec.params.alarmSec].join('|');
    if (!lastParamSig.current) {
      lastParamSig.current = sig;
      return;
    }
    if (sig === lastParamSig.current) return;
    lastParamSig.current = sig;
    if (!serial.connected || !serial.autoSyncParams) return;
    if (performance.now() < suppressSyncUntil.current) return;
    const t = window.setTimeout(() => {
      const cmd = `SET silent=${spec.params.silentFinish ? 1 : 0} nalert=${spec.params.noiseAlert ? 1 : 0} soil=${spec.params.soilTh} noise=${spec.params.noiseDb} light=${spec.params.lightTh}`;
      void serial.sendCommand(cmd);
    }, 350);
    return () => window.clearTimeout(t);
  }, [spec.params.silentFinish, spec.params.noiseAlert, spec.params.soilTh, spec.params.noiseDb, spec.params.lightTh, spec.params.alarmSec, serial.connected, serial.autoSyncParams]);

  const toggleOwned = useCallback((id: string) => {
    setOwnedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);

  const demoActions = useMemo<DemoActions>(() => ({
    applyPreset: (prompt, opts) => { void runGenerate(prompt, { ...opts, instant: true }); },
    pressButton: (btn) => handleButton(btn),
    setSensor: (key, val) => handleSensorChange(key as keyof SensorInputs, val as never),
    setParam: (patch) => handleParamChange(patch as Partial<SpecParams>),
    warpCountdownToSec: (secLeft) => handleWarpToSec(secLeft),
    setSpeed: (s) => handleSpeedChange(s),
    setRightTab: (tab) => setRightTab(tab),
    setLang: (lang) => { applySpecDirect({ ...specRef.current, lang }, false); },
    toggleOwnedDemo: () => {},
    connectLoopback: () => { if (serial.mode !== 'loop') serial.connectLoop(); },
    sendSerial: (cmd) => { void serial.sendCommand(cmd); },
    highlightWireGroup: (g) => setSelectedGroup(g),
    focusZone: (z) => setFocusZone(z),
    setSound: (on) => setSoundOn(on),
    resetToInitial: () => {
      const initial = parseHardwarePrompt(DEFAULT_PROMPT, { board: 'esp32', lang: 'micropython' });
      applySpecDirect(initial, true);
      setRightTab('code');
      setSpeedState(1);
      engineRef.current!.setSpeed(1);
    },
  }), [applySpecDirect, handleButton, handleParamChange, handleSensorChange, handleSpeedChange, handleWarpToSec, runGenerate, serial]);

  const demo = useAutoDemo(demoActions);

  // Smoothly bring the active demo zone into view (above the floating demo bar)
  useEffect(() => {
    if (!demo.active || !focusZone) return;
    const el = document.querySelector(`[data-demo-zone="${focusZone}"]`);
    if (el) {
      const block = focusZone === 'semantic' || focusZone === 'bench' ? 'start' : 'nearest';
      window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block }), 120);
    }
  }, [demo.active, demo.sceneIndex, focusZone]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (demo.active) return;
      if (e.key === '1') handleButton('start');
      else if (e.key === '2') handleButton('pause');
      else if (e.key === '3') handleButton('mute');
      else if (e.key === '4') handleButton('reset');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [demo.active, handleButton]);

  const handleShare = async () => {
    const hash = `#spec=${encodeSpecToHash(spec)}`;
    window.history.replaceState(null, '', hash);
    const url = window.location.href;
    try { await navigator.clipboard.writeText(url); } catch { /* ignore */ }
    toast('分享链接已复制：打开即可复现当前模板与全部参数');
  };

  const totalBom = bomTotal(bom, new Set()).total;

  return (
    <div className="app-shell">
      <TopBar
        engineLabel={engineInfo.label}
        engineMode={engineInfo.mode}
        demoActive={demo.active}
        onStartDemo={demo.start}
        onStopDemo={(reset?: boolean) => demo.stop(Boolean(reset))}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <main className="main-container">
        <PromptStudio
          promptInput={promptInput}
          onPromptChange={setPromptInput}
          spec={spec}
          generating={generating}
          stageIndex={stageIndex}
          onGenerate={(t) => void runGenerate(t)}
          onExample={(ex) => void runGenerate(ex)}
          onBoardChange={(b) => applySpecDirect(rebindSpec(specRef.current, { board: b }), false)}
          onLangChange={(l: Lang) => applySpecDirect({ ...specRef.current, lang: l }, false)}
          onParamChange={handleParamChange}
          onSwitchSensorDomain={switchSensorDomain}
          focusHighlight={focusZone === 'semantic'}
        />

        <div className="workbench-grid">
          <WorkbenchStage
            spec={spec}
            snap={snap}
            sensors={sensors}
            speed={speed}
            soundOn={soundOn}
            generating={generating}
            wiring={wiring}
            selectedGroup={selectedGroup}
            selectedWireId={selectedWireId}
            focusZone={focusZone}
            onSelectWire={(id) => { setSelectedWireId(id); if (id) setSelectedGroup(null); }}
            onButton={handleButton}
            onSensorChange={handleSensorChange}
            onParamChange={(patch) => handleParamChange(patch)}
            onSpeedChange={handleSpeedChange}
            onWarpToSec={handleWarpToSec}
            onSoundToggle={() => setSoundOn((s) => !s)}
          />

          <OutputDeck
            rightTab={rightTab}
            onTabChange={setRightTab}
            spec={spec}
            bundle={bundle}
            wiring={wiring}
            bom={bom}
            pinChecks={pinChecks}
            preChecks={preChecks}
            ownedIds={ownedIds}
            onToggleOwned={toggleOwned}
            onLangChange={(l) => applySpecDirect({ ...specRef.current, lang: l }, false)}
            selectedGroup={selectedGroup}
            selectedWireId={selectedWireId}
            onSelectGroup={(g) => { setSelectedGroup(g); setSelectedWireId(null); }}
            onSelectWire={setSelectedWireId}
            serial={serial}
            toast={toast}
            onShare={() => void handleShare()}
            focusHighlight={focusZone === 'output'}
          />
        </div>

        <footer className="app-footer">
          <div className="footer-left">
            <strong>造机台 Hardware Forge</strong> · 一句话造硬件仿真与烧录台
            <span className="footer-sep">|</span>
            <span>面向电子爱好者 / 嵌入式初学者 / 创客课程：买元件前先跑通交互与逻辑</span>
          </div>
          <div className="footer-right">
            <span className="mono">IR-VERIFIED · 全套参考 ¥{totalBom.toFixed(1)}</span>
            <button className="link-btn" onClick={() => setHelpOpen(true)}>架构与使用说明</button>
          </div>
        </footer>
      </main>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <AutoDemoBar demo={demo} />
      <Toast message={toastMsg} />
    </div>
  );
};

export { TEMPLATES };
