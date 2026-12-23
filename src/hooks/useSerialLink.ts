import { useCallback, useEffect, useRef, useState } from 'react';
import type { HardwareSpec, SerialLogEntry } from '../types';
import { SimulatorEngine } from '../engine/simulator';

export type SerialMode = 'none' | 'real' | 'loop';

export function parseStatusFrame(line: string): Record<string, string> | null {
  if (!line.startsWith('STATUS ')) return null;
  const out: Record<string, string> = {};
  const re = /(\w+)=([^\s]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) out[m[1]] = m[2];
  return Object.keys(out).length ? out : null;
}

export function useSerialLink(getSpec: () => HardwareSpec, getSensors: () => SimulatorEngine['sensors']) {
  const [mode, setMode] = useState<SerialMode>('none');
  const [logs, setLogs] = useState<SerialLogEntry[]>([]);
  const [baud, setBaud] = useState(115200);
  const [lastStatus, setLastStatus] = useState<Record<string, string> | null>(null);
  const [lastFrameTime, setLastFrameTime] = useState<string>('');
  const [hint, setHint] = useState<string>('');
  const [autoSyncParams, setAutoSyncParams] = useState(true);

  const seq = useRef(1);
  const portRef = useRef<any>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const readActive = useRef(false);
  const loopRef = useRef<SimulatorEngine | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const modeRef = useRef<SerialMode>('none');
  modeRef.current = mode;

  const pushLog = useCallback((dir: SerialLogEntry['dir'], text: string) => {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    setLogs((prev) => {
      const next = [...prev, { id: seq.current++, ts, dir, text }];
      return next.length > 220 ? next.slice(next.length - 220) : next;
    });
    const st = parseStatusFrame(text);
    if (dir === 'rx' && st) {
      setLastStatus(st);
      setLastFrameTime(ts);
    }
  }, []);

  const stopLoopTimer = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
  }, []);

  const closeReal = useCallback(async () => {
    readActive.current = false;
    try { await readerRef.current?.cancel(); } catch { /* ignore */ }
    try { readerRef.current?.releaseLock(); } catch { /* ignore */ }
    readerRef.current = null;
    try { writerRef.current?.releaseLock(); } catch { /* ignore */ }
    writerRef.current = null;
    try { await portRef.current?.close(); } catch { /* ignore */ }
    portRef.current = null;
  }, []);

  const disconnect = useCallback(async () => {
    stopLoopTimer();
    await closeReal();
    loopRef.current = null;
    setMode('none');
    modeRef.current = 'none';
    pushLog('sys', '串口连接已断开');
  }, [closeReal, pushLog, stopLoopTimer]);

  const connectReal = useCallback(async (): Promise<boolean> => {
    setHint('');
    const nav = navigator as any;
    if (!nav.serial) {
      const msg = '当前环境不支持 WebSerial API。请使用桌面 Chrome / Edge 并通过 HTTPS 或 localhost 访问；你现在可以直接点「模拟串口回环」体验完整双向协议。';
      setHint(msg);
      pushLog('sys', msg);
      return false;
    }
    try {
      stopLoopTimer();
      await closeReal();
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: baud });
      portRef.current = port;
      setMode('real');
      modeRef.current = 'real';
      pushLog('sys', `已连接物理串口（波特率 ${baud}）。正在监听真板上报…`);

      if (port.writable) {
        writerRef.current = port.writable.getWriter();
      }

      readActive.current = true;
      const decoder = new TextDecoder();
      let pending = '';
      (async () => {
        try {
          while (readActive.current && port.readable) {
            const reader = port.readable.getReader();
            readerRef.current = reader;
            try {
              while (readActive.current) {
                const { value, done } = await reader.read();
                if (done) break;
                if (value) {
                  pending += decoder.decode(value, { stream: true });
                  const lines = pending.split(/\r?\n/);
                  pending = lines.pop() || '';
                  for (const ln of lines) {
                    if (ln.trim()) pushLog('rx', ln.trim());
                  }
                }
              }
            } finally {
              try { reader.releaseLock(); } catch { /* ignore */ }
              if (readerRef.current === reader) readerRef.current = null;
            }
          }
        } catch (e) {
          pushLog('sys', `串口读取结束：${(e as Error).message || '设备已拔出'}`);
          setMode('none');
          modeRef.current = 'none';
        }
      })();

      // Send PING handshake after short settle delay
      window.setTimeout(() => {
        if (modeRef.current === 'real') void sendRaw('PING');
      }, 350);
      return true;
    } catch (e) {
      const err = e as Error;
      if (err?.name === 'NotFoundError') {
        pushLog('sys', '已取消串口设备选择');
      } else {
        const msg = `串口打开失败：${err?.message || String(e)}（若端口被占用，请关闭 Thonny / Arduino 串口监视器后重试）`;
        setHint(msg);
        pushLog('sys', msg);
      }
      return false;
    }
  }, [baud, closeReal, pushLog, stopLoopTimer]);

  const connectLoop = useCallback(() => {
    void closeReal();
    stopLoopTimer();
    const spec = getSpec();
    const lsim = new SimulatorEngine(spec);
    lsim.setSensorsBatch(getSensors());
    loopRef.current = lsim;
    setMode('loop');
    modeRef.current = 'loop';
    setHint('');
    pushLog('sys', '【模拟串口回环】已启动虚拟真板：独立运行固件状态机，接收 TX 命令并上报 STATUS。当前未连接物理硬件。');

    const tickLoop = () => {
      if (modeRef.current !== 'loop' || !loopRef.current) return;
      loopRef.current.setSensorsBatch(getSensors());
      loopRef.current.tick(1000);
      pushLog('rx', loopRef.current.statusLine());
    };
    loopTimerRef.current = window.setInterval(tickLoop, 2000);

    window.setTimeout(() => {
      if (modeRef.current !== 'loop') return;
      pushLog('tx', 'PING');
      pushLog('rx', 'PONG HF1 ' + spec.board.toUpperCase());
      pushLog('rx', lsim.statusLine());
    }, 250);
  }, [closeReal, getSensors, getSpec, pushLog, stopLoopTimer]);

  const sendRaw = useCallback(async (cmd: string, silentTxLog = false) => {
    const clean = cmd.trim();
    if (!clean) return;
    if (!silentTxLog) pushLog('tx', clean);
    const m = modeRef.current;
    if (m === 'real') {
      if (!writerRef.current) {
        pushLog('sys', '串口写入通道未就绪，请重新连接');
        return;
      }
      try {
        await writerRef.current.write(new TextEncoder().encode(clean + '\n'));
      } catch (e) {
        pushLog('sys', `发送失败：${(e as Error).message || '串口已断开'}`);
      }
    } else if (m === 'loop' && loopRef.current) {
      // Apply sensor inputs without overwriting params changed by SET
      const lsim = loopRef.current;
      lsim.setSensorsBatch(getSensors());
      // Sync relevant toggles from spec so UI + board stay aligned, then apply explicit command
      const responses = lsim.handleSerialCommand(clean);
      window.setTimeout(() => {
        if (modeRef.current !== 'loop') return;
        for (const r of responses) pushLog('rx', r);
      }, 55);
    } else {
      pushLog('sys', '尚未连接串口。请先点击「连接真实串口」或「模拟串口回环」。');
    }
  }, [getSensors, pushLog]);

  // Keep loopback virtual board template/spec aligned when user switches templates
  const specRef = useRef(getSpec());
  useEffect(() => {
    const cur = getSpec();
    if (modeRef.current === 'loop' && loopRef.current && specRef.current.template !== cur.template) {
      loopRef.current.setSpec(cur);
      pushLog('sys', `虚拟真板已切换固件模板：${cur.title}`);
    }
    specRef.current = cur;
  });

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopLoopTimer();
      void closeReal();
    };
  }, [closeReal, stopLoopTimer]);

  const clearLogs = useCallback(() => setLogs([]), []);

  return {
    mode,
    connected: mode !== 'none',
    baud,
    setBaud,
    logs,
    lastStatus,
    lastFrameTime,
    hint,
    autoSyncParams,
    setAutoSyncParams,
    connectReal,
    connectLoop,
    disconnect,
    sendCommand: sendRaw,
    pushLog,
    clearLogs,
  };
}

export type SerialApi = ReturnType<typeof useSerialLink>;
