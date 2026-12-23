import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardId, Lang, TemplateId } from '../types';

export interface DemoActions {
  applyPreset: (prompt: string, opts?: { board?: BoardId; lang?: Lang; instant?: boolean }) => void;
  pressButton: (btn: 'start' | 'pause' | 'mute' | 'reset') => void;
  setSensor: (key: string, val: number | boolean) => void;
  setParam: (patch: Record<string, number | boolean>) => void;
  warpCountdownToSec: (secLeft: number) => void;
  setSpeed: (s: number) => void;
  setRightTab: (tab: 'code' | 'wiring' | 'bom' | 'burn') => void;
  setLang: (lang: Lang) => void;
  toggleOwnedDemo: () => void;
  connectLoopback: () => void;
  sendSerial: (cmd: string) => void;
  highlightWireGroup: (group: string | null) => void;
  focusZone: (zone: string | null) => void;
  setSound: (on: boolean) => void;
  resetToInitial: () => void;
}

interface Scene {
  id: string;
  tag: string;
  title: string;
  narration: string;
  durationMs: number;
  enter: (a: DemoActions) => void;
  update?: (a: DemoActions, elapsedMs: number) => void;
}

const buildScenes = (): Scene[] => [
  {
    id: 's1',
    tag: '01 · 听懂人话里的弦外之音',
    title: '一句话拆出两个独立控制规则',
    narration: '「宿舍静音倒计时番茄钟，吵了红灯闪」——我把「到点静音不吵室友」与「环境太吵亮红灯」拆成两个独立开关，改开关代码即刻跟着变。',
    durationMs: 9000,
    enter: (a) => {
      a.applyPreset('做个宿舍静音倒计时番茄钟，吵了红灯闪', { board: 'esp32', lang: 'micropython', instant: true });
      a.setRightTab('code');
      a.focusZone('semantic');
    },
    update: (a, t) => {
      if (t > 4200 && t < 4350) {
        a.setParam({ noiseDb: 62 });
      }
      if (t > 6000 && t < 6150) {
        a.setParam({ noiseDb: 65 });
      }
    },
  },
  {
    id: 's2',
    tag: '02 · Aha 时刻：静音到点红灯闪',
    title: '到点红灯闪，但绝不吵醒室友',
    narration: '按下开始并快进到最后 6 秒。注意看：倒计时归零后红灯在闪，但蜂鸣器一声不响——这就是「静音到点」的真实效果！',
    durationMs: 10500,
    enter: (a) => {
      a.focusZone('bench');
      a.setParam({ silentFinish: true });
      a.pressButton('reset');
      a.pressButton('start');
      a.warpCountdownToSec(6);
    },
    update: (a, t) => {
      if (t > 7500 && t < 7650) {
        // Show noise alert rhythm too
        a.setSensor('noiseDb', 82);
      }
    },
  },
  {
    id: 's3',
    tag: '03 · 阳台湿度报警：选对传感器',
    title: '「阳台湿度低于 30%」是空气湿度，不是土壤',
    narration: '第二句话默认配 DHT22 测空气相对湿度（DHT22 不能埋土！）。拖动湿度到 22% 触发蜂鸣与红灯，再拉回 38% 自动撤防。',
    durationMs: 11000,
    enter: (a) => {
      a.applyPreset('阳台湿度低于30%自动蜂鸣', { board: 'esp32', lang: 'micropython', instant: true });
      a.setSound(true);
      a.focusZone('sensors');
    },
    update: (a, t) => {
      if (t >= 2200 && t <= 4600) {
        const k = (t - 2200) / 2400;
        const v = Math.round(52 + (22 - 52) * k);
        a.setSensor('rhPct', v);
      } else if (t > 6200 && t <= 8600) {
        const k = (t - 6200) / 2400;
        const v = Math.round(22 + (38 - 22) * k);
        a.setSensor('rhPct', v);
      } else if (t > 8800 && t < 8950) {
        a.setSensor('rhPct', 52);
        a.setSound(false);
      }
    },
  },
  {
    id: 's4',
    tag: '04 · 工程可靠性：抗误报与断线保护',
    title: '迟滞回差防抖 + 连续 3 次断线进入安全保护',
    narration: '土壤探头不能用简易阈值硬抖。我们做了 3% 迟滞回差与 2 秒撤防确认；断线连续 3 次失败进入 SENS_FAULT，绝不把故障 0 值当缺水乱叫。',
    durationMs: 11000,
    enter: (a) => {
      a.setSound(false);
      a.applyPreset('阳台花盆土壤湿度低于30%自动蜂鸣，浇水恢复到33%以上再停', { board: 'esp32', lang: 'micropython', instant: true });
      a.focusZone('sensors');
    },
    update: (a, t) => {
      if (t > 1500 && t < 1650) {
        a.setSensor('soilPct', 22);
      }
      if (t > 4200 && t < 4350) {
        a.setSensor('soilPct', 40);
      }
      if (t > 6000 && t < 6150) {
        a.setSensor('sensorOnline', false);
      }
      if (t > 9800 && t < 9950) {
        a.setSensor('sensorOnline', true);
      }
    },
  },
  {
    id: 's5',
    tag: '05 · 同源工程交付：代码、接线与 BOM',
    title: '电路 = 接线清单 = 固件引脚，零漂移',
    narration: '电路图、接线表、采购清单、MicroPython 和 Arduino 固件全部由同一个 Hardware IR 生成。一键打包工程 Zip，附 esptool 与 mpremote 烧录脚本。',
    durationMs: 10000,
    enter: (a) => {
      a.setSensor('sensorOnline', true);
      a.setSound(false);
      a.applyPreset('做个宿舍静音倒计时番茄钟，吵了红灯闪', { board: 'esp32', lang: 'micropython', instant: true });
      a.setRightTab('code');
      a.focusZone('output');
    },
    update: (a, t) => {
      if (t > 2500 && t < 2650) a.setLang('arduino');
      if (t > 5000 && t < 5150) a.setLang('micropython');
      if (t > 6800 && t < 6950) { a.setRightTab('wiring'); a.highlightWireGroup('OLED 显示屏'); }
      if (t > 8600 && t < 8750) a.highlightWireGroup(null);
    },
  },
  {
    id: 's6',
    tag: '06 · 闭环到真板：串口双向控制',
    title: '今天先在仿真里跑通，明天接板即烧录',
    narration: '勾选已有元件自动算补购价；WebSerial 串口支持 SET 参数下发和 STATUS 遥测回传。画面里是模拟回环演示——接上真板用的是同一套协议。',
    durationMs: 10500,
    enter: (a) => {
      a.highlightWireGroup(null);
      a.setRightTab('burn');
      a.focusZone('output');
      a.connectLoopback();
    },
    update: (a, t) => {
      if (t > 1500 && t < 1650) a.sendSerial('PING');
      if (t > 3000 && t < 3150) a.sendSerial('CMD start');
      if (t > 4800 && t < 4950) a.sendSerial('SET silent=0 alarm=8');
      if (t > 6800 && t < 6950) a.sendSerial('SET silent=1');
      if (t > 8500 && t < 8650) {
        a.setRightTab('code');
        a.highlightWireGroup(null);
      }
    },
  },
];

export function useAutoDemo(actions: DemoActions) {
  const scenesRef = useRef<Scene[]>(buildScenes());
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [sceneElapsed, setSceneElapsed] = useState(0);

  const stateRef = useRef({ active: false, paused: false, idx: 0, elapsed: 0, enteredIdx: -1 });
  stateRef.current.active = active;
  stateRef.current.paused = paused;

  const start = useCallback(() => {
    setPaused(false);
    setSceneIndex(0);
    setSceneElapsed(0);
    stateRef.current = { active: true, paused: false, idx: 0, elapsed: 0, enteredIdx: -1 };
    setActive(true);
  }, []);

  const stop = useCallback((resetInitial = false) => {
    stateRef.current.active = false;
    stateRef.current.enteredIdx = -1;
    setActive(false);
    setPaused(false);
    actionsRef.current.setSound(false);
    actionsRef.current.focusZone(null);
    if (resetInitial) actionsRef.current.resetToInitial();
  }, []);

  const nextScene = useCallback(() => {
    const next = stateRef.current.idx + 1;
    if (next >= scenesRef.current.length) {
      stop(true);
      return;
    }
    stateRef.current.idx = next;
    stateRef.current.elapsed = 0;
    setSceneIndex(next);
    setSceneElapsed(0);
  }, [stop]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop(false);
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-demo-bar="true"]')) return;
      stop(false);
    };
    window.addEventListener('keydown', onKey);
    // Capture outside pointer so judges can take over at any moment
    const timer = window.setTimeout(() => window.addEventListener('pointerdown', onPointer, true), 300);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, [active, stop]);

  useEffect(() => {
    if (!active) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const st = stateRef.current;
      if (!st.active || st.paused) return;

      const scene = scenesRef.current[st.idx];
      if (st.enteredIdx !== st.idx) {
        st.enteredIdx = st.idx;
        scene.enter(actionsRef.current);
      }
      st.elapsed += dt;
      scene.update?.(actionsRef.current, st.elapsed);

      if (st.elapsed >= scene.durationMs) {
        const next = st.idx + 1;
        if (next >= scenesRef.current.length) {
          actionsRef.current.setSound(false);
          st.active = false;
          st.enteredIdx = -1;
          setActive(false);
          actionsRef.current.resetToInitial();
          actionsRef.current.focusZone(null);
        } else {
          st.idx = next;
          st.elapsed = 0;
          setSceneIndex(next);
          setSceneElapsed(0);
        }
      } else {
        setSceneElapsed(st.elapsed);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [active]);

  const totalDuration = scenesRef.current.reduce((s, x) => s + x.durationMs, 0);
  const completedBefore = scenesRef.current.slice(0, sceneIndex).reduce((s, x) => s + x.durationMs, 0);
  const progress = active ? Math.min(1, (completedBefore + sceneElapsed) / totalDuration) : 0;

  return {
    active,
    paused,
    sceneIndex,
    sceneCount: scenesRef.current.length,
    scene: scenesRef.current[sceneIndex],
    progress,
    start,
    stop,
    nextScene,
    togglePause: () => setPaused((p) => {
      stateRef.current.paused = !p;
      return !p;
    }),
  };
}

export type AutoDemoApi = ReturnType<typeof useAutoDemo>;
