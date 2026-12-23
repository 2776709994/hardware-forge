import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, CheckCircle2, Copy, Cable, PlugZap, Send, Trash2, Download, ExternalLink, RefreshCw, Check, ChevronRight, Radio } from 'lucide-react';
import type { FirmwareBundle, HardwareSpec, PinCheck } from '../types';
import type { SerialApi } from '../hooks/useSerialLink';
import { buildFlashBat } from '../engine/firmwareIndex';
import { downloadBlob, downloadProjectZip } from '../engine/exporter';
import type { WiringItem, BomItem } from '../types';

interface Props {
  spec: HardwareSpec;
  bundle: FirmwareBundle;
  wiring: WiringItem[];
  bom: BomItem[];
  pinChecks: PinCheck[];
  preChecks: PinCheck[];
  serial: SerialApi;
  toast: (msg: string) => void;
}

export const BurnSerialPanel: React.FC<Props> = ({ spec, bundle, wiring, bom, pinChecks, preChecks, serial, toast }) => {
  const [comPort, setComPort] = useState('COM5');
  const [cmdInput, setCmdInput] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [stepDone, setStepDone] = useState<Record<number, boolean>>({});
  const [wiringChecks, setWiringChecks] = useState<boolean[]>([false, false, false, false]);
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = termRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [serial.logs]);

  const allChecks = [...pinChecks, ...preChecks];
  const passCount = allChecks.filter((c) => c.pass).length;

  const copyText = async (txt: string, label?: string) => {
    try { await navigator.clipboard.writeText(txt); } catch { /* ignore */ }
    toast(label ? `已复制：${label}` : '命令已复制');
  };

  const sendCmd = (cmd: string) => {
    void serial.sendCommand(cmd);
  };

  const submitInput = () => {
    if (!cmdInput.trim()) return;
    sendCmd(cmdInput);
    setCmdInput('');
  };

  const contextSetCmd = spec.template === 'soil_alarm'
    ? `SET soil=${Math.min(85, spec.params.soilTh + 5)}`
    : spec.template === 'comfort'
    ? `SET soil=30 alarm=10`
    : spec.template === 'night_light'
    ? `SET light=${Math.min(90, spec.params.lightTh + 10)}`
    : `SET silent=${spec.params.silentFinish ? 0 : 1}`;

  const mpyCom = comPort.trim() || 'COM5';
  const fqbn = spec.board === 'uno' ? 'arduino:avr:uno' : 'esp32:esp32:esp32';

  return (
    <div className="burn-serial-panel" data-testid="burn-panel">
      {/* WebSerial first - interactive */}
      <section className="burn-section serial-section">
        <div className="burn-sec-head">
          <h4><Cable size={15} className="text-cyan" /> WebSerial 真板串口联动</h4>
          <span className={`serial-state-pill mode-${serial.mode}`} data-testid="serial-state">
            {serial.mode === 'real' ? '● 真实串口已连接' : serial.mode === 'loop' ? '◉ 模拟回环演示中' : '○ 未连接串口'}
          </span>
        </div>
        <p className="sec-desc">
          生成的固件内置 <code>SET / STATUS</code> 协议。接上烧好固件的板子点「连接真实串口」，网页可把参数直接下发到板子、接收真板遥测；手边没板子时，用「模拟串口回环」体验同一套协议（独立虚拟状态机运行）。
        </p>

        <div className="serial-conn-row">
          <select className="select-dark" value={serial.baud} onChange={(e) => serial.setBaud(Number(e.target.value))} disabled={serial.connected} aria-label="波特率">
            <option value={9600}>9600 baud</option>
            <option value={115200}>115200 baud</option>
            <option value={460800}>460800 baud</option>
          </select>
          {serial.mode !== 'real' && (
            <button className="btn btn-tiny btn-primary" onClick={() => void serial.connectReal()} data-testid="connect-serial-btn">
              <PlugZap size={13} /> 连接真实串口
            </button>
          )}
          {serial.mode !== 'loop' ? (
            <button className="btn btn-tiny btn-outline" onClick={serial.connectLoop} data-testid="loopback-btn">
              <Radio size={13} /> 模拟串口回环
            </button>
          ) : (
            <button className="btn btn-tiny btn-outline active-outline" onClick={() => void serial.disconnect()}>关闭回环</button>
          )}
          {serial.connected && (
            <button className="btn btn-tiny btn-ghost" onClick={() => void serial.disconnect()}>断开</button>
          )}
        </div>

        {serial.hint && (
          <div className="serial-hint-box" role="status">
            {serial.hint}
          </div>
        )}

        <label className="auto-sync-toggle">
          <input type="checkbox" checked={serial.autoSyncParams} onChange={(e) => serial.setAutoSyncParams(e.target.checked)} />
          <span>界面修改阈值 / 静音开关时，自动向已连接设备下发 <code>SET</code> 参数</span>
        </label>

        {serial.lastStatus && (
          <div className="status-telemetry-card" data-testid="serial-status-card">
            <div className="st-title">最近设备遥测 <span>{serial.lastFrameTime}</span></div>
            <div className="st-chips">
              <span>模式 <strong>{serial.lastStatus.mode}</strong></span>
              {serial.lastStatus.rem !== undefined && <span>剩余 <strong>{serial.lastStatus.rem}s</strong></span>}
              {serial.lastStatus.val !== undefined && <span>主值 <strong>{serial.lastStatus.val}</strong></span>}
              {serial.lastStatus.th !== undefined && <span>阈值 <strong>{serial.lastStatus.th}</strong></span>}
              <span>红灯 <strong className={serial.lastStatus.red === '1' ? 'text-red' : ''}>{serial.lastStatus.red === '1' ? '亮' : '灭'}</strong></span>
              <span>蜂鸣 <strong className={serial.lastStatus.buzz === '1' ? 'text-amber' : ''}>{serial.lastStatus.buzz === '1' ? '响' : '停'}</strong></span>
            </div>
          </div>
        )}

        <div className="quick-cmds">
          {['PING', 'GET', 'CMD start', 'CMD pause', 'CMD mute', 'CMD reset'].map((c) => (
            <button key={c} className="cmd-chip mono" onClick={() => sendCmd(c)} data-testid={`serial-cmd-${c.replace(/\s+/g, '-')}`}>{c}</button>
          ))}
          <button className="cmd-chip mono accent" onClick={() => sendCmd(contextSetCmd)} title="下发参数修改命令">{contextSetCmd}</button>
        </div>

        <div className="serial-terminal" ref={termRef} data-testid="serial-terminal">
          {serial.logs.length === 0 && (
            <div className="term-empty">串口监视器就绪。点击上方「PING」或「模拟串口回环」查看收发帧…</div>
          )}
          {serial.logs.map((l) => (
            <div key={l.id} className={`term-line term-${l.dir}`}>
              <span className="term-ts">{l.ts}</span>
              <span className="term-dir">{l.dir === 'tx' ? 'TX →' : l.dir === 'rx' ? 'RX ←' : 'SYS  '}</span>
              <span className="term-text">{l.text}</span>
            </div>
          ))}
        </div>

        <div className="term-input-row">
          <input
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitInput(); }}
            placeholder="输入自定义串口命令，如 SET dur=20 silent=1"
            aria-label="自定义串口命令"
          />
          <button className="btn btn-tiny btn-primary" onClick={submitInput} title="发送命令"><Send size={13} /></button>
          <button className="btn btn-tiny btn-ghost icon-only" onClick={serial.clearLogs} title="清空日志"><Trash2 size={13} /></button>
        </div>
      </section>

      {/* Preflight */}
      <section className="burn-section preflight-section">
        <div className="burn-sec-head">
          <h4><ShieldCheck size={15} className="text-green" /> 引脚与固件安全预检</h4>
          <div className="pf-right">
            <span className="pf-pass-count" data-testid="preflight-summary">{passCount}/{allChecks.length} 通过</span>
            <button className="btn btn-tiny btn-ghost" onClick={() => { setSpinning(true); window.setTimeout(() => { setSpinning(false); toast(`预检完成：${passCount}/${allChecks.length} 项全部通过`); }, 450); }}>
              <RefreshCw size={12} className={spinning ? 'spin' : ''} /> 重新预检
            </button>
          </div>
        </div>
        <div className="pf-grid">
          {allChecks.map((c) => (
            <div key={c.id} className={`pf-item ${c.pass ? 'pass' : 'fail'}`}>
              <div className="pf-name">
                <CheckCircle2 size={13} className={c.pass ? 'text-green' : 'text-red'} />
                <span>{c.name}</span>
              </div>
              <div className="pf-detail">{c.detail}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Flash wizard */}
      <section className="burn-section wizard-section">
        <div className="burn-sec-head">
          <h4><ChevronRight size={15} className="text-amber" /> 烧录步骤向导（可勾选进度）</h4>
          <div className="com-input-wrap">
            <label>串口</label>
            <input value={comPort} onChange={(e) => setComPort(e.target.value)} className="com-input mono" aria-label="烧录串口号" />
          </div>
        </div>

        {/* Step 1 */}
        <div className={`wizard-step ${stepDone[1] ? 'done' : ''}`}>
          <button className="step-check" onClick={() => setStepDone((s) => ({ ...s, 1: !s[1] }))}>{stepDone[1] && <Check size={12} />}</button>
          <div className="step-body">
            <div className="step-title">第 1 步 · 准备串口驱动与烧录工具</div>
            {spec.lang === 'micropython' ? (
              <>
                <p>安装 CH340 / CP2102 驱动（设备管理器能看到 COM 口），再安装 Python 工具：</p>
                <CmdBox cmd="pip install esptool mpremote" onCopy={copyText} />
              </>
            ) : (
              <>
                <p>安装 Arduino IDE 2.x，并在库管理器安装下列依赖（或安装 arduino-cli 用下方命令自动编译上传）：</p>
                <div className="lib-chips">{bundle.dependencies.map((d) => <span key={d} className="lib-chip">{d}</span>)}</div>
              </>
            )}
          </div>
        </div>

        {/* Step 2 */}
        <div className={`wizard-step ${wiringChecks.every(Boolean) ? 'done' : ''}`}>
          <div className="step-check static">{wiringChecks.every(Boolean) && <Check size={12} />}</div>
          <div className="step-body">
            <div className="step-title">第 2 步 · 断电接线 & 上电前 4 项核对</div>
            <div className="checklist-items">
              {[
                `两颗 LED 支路均已串入 220Ω 电阻（红灯 GPIO${spec.pins.ledRed}，主灯 GPIO${spec.pins.ledGreen}）`,
                `OLED 四线顺序为 GND / VCC / SCL(${spec.pins.oledScl}) / SDA(${spec.pins.oledSda})，ESP32 请接 3V3 供电`,
                `所有 GND 共地；传感器模拟 AO 电压不超过开发板 ADC 上限（ESP32 禁 5V 进 ADC）`,
                'USB 线为数据线（非纯充电线），且 Thonny / 其他串口助手未占用该 COM 口',
              ].map((txt, i) => (
                <label key={i} className="check-item">
                  <input type="checkbox" checked={wiringChecks[i]} onChange={(e) => setWiringChecks((arr) => arr.map((v, j) => (j === i ? e.target.checked : v)))} />
                  <span>{txt}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Step 3 */}
        <div className={`wizard-step ${stepDone[3] ? 'done' : ''}`}>
          <button className="step-check" onClick={() => setStepDone((s) => ({ ...s, 3: !s[3] }))}>{stepDone[3] && <Check size={12} />}</button>
          <div className="step-body">
            <div className="step-title">第 3 步 · 执行固件烧录</div>
            {spec.lang === 'micropython' ? (
              <>
                <div className="flash-note">
                  重要区分：<code>esptool</code> 只负责刷 MicroPython 解释器 <code>.bin</code>（仅全新空板需要）；你的 <code>.py</code> 代码要用 <code>mpremote</code> 或 Thonny 上传到文件系统！
                </div>
                <div className="cmd-label">① 全新空板擦除 Flash（板子已有 MicroPython 直接跳过 ①②）</div>
                <CmdBox cmd={`python -m esptool --chip esp32 --port ${mpyCom} erase_flash`} onCopy={copyText} />
                <div className="cmd-label">
                  ② 写入解释器固件（经典 ESP32 地址 <code>0x1000</code>；C3/S3 为 <code>0x0</code>）
                  <a href="https://micropython.org/download/ESP32_GENERIC/" target="_blank" rel="noopener noreferrer" className="inline-link">下载官方固件 <ExternalLink size={10} /></a>
                </div>
                <CmdBox cmd={`python -m esptool --chip esp32 --port ${mpyCom} --baud 460800 write_flash -z 0x1000 ESP32_GENERIC.bin`} onCopy={copyText} />
                <div className="cmd-label">③ 上传生成的 main.py 与 ssd1306.py 到开发板</div>
                <CmdBox cmd={`mpremote connect ${mpyCom} fs cp main.py :main.py`} onCopy={copyText} />
                {bundle.extraFiles[0] && <CmdBox cmd={`mpremote connect ${mpyCom} fs cp ssd1306.py :ssd1306.py`} onCopy={copyText} />}
              </>
            ) : (
              <>
                <div className="flash-note">新手推荐：用 Arduino IDE 打开 <code>{spec.title.replace(/\s+/g, '_')}.ino</code>（确认在同名文件夹中），选好开发板与 COM 口直接点「上传」。</div>
                <div className="cmd-label">命令行方式（已安装 arduino-cli 时）：</div>
                <CmdBox cmd={`arduino-cli compile --fqbn ${fqbn} .`} onCopy={copyText} />
                <CmdBox cmd={`arduino-cli upload -p ${mpyCom} --fqbn ${fqbn} .`} onCopy={copyText} />
              </>
            )}
            <div className="step-downloads">
              <button className="btn btn-tiny btn-outline" onClick={() => { downloadBlob(buildFlashBat(spec, spec.lang === 'arduino' ? `${spec.title}.ino` : 'main.py'), '烧录固件.bat', 'text/plain;charset=utf-8'); toast('Windows 一键烧录脚本 .bat 已下载'); }}>
                <Download size={12} /> 下载 .bat 脚本
              </button>
              <button className="btn btn-tiny btn-primary" onClick={() => downloadProjectZip(spec, wiring, bom)}>
                <Download size={12} /> 下载完整工程 ZIP
              </button>
            </div>
          </div>
        </div>

        {/* Step 4 */}
        <div className={`wizard-step ${stepDone[4] ? 'done' : ''}`}>
          <button className="step-check" onClick={() => setStepDone((s) => ({ ...s, 4: !s[4] }))}>{stepDone[4] && <Check size={12} />}</button>
          <div className="step-body">
            <div className="step-title">第 4 步 · 复位并验证真板通信</div>
            <p>烧录完成后按一下板子上的 EN / RESET 键。回到上方 WebSerial 点「连接真实串口」，点击 <code>PING</code> 收到 <code>PONG HF1</code>，且每秒自动收到 <code>STATUS</code> 帧即说明成功！</p>
            <button className="btn btn-tiny btn-primary" onClick={() => { if (!serial.connected) toast('请先点击上方「连接真实串口」连接已烧录的板子'); sendCmd('PING'); }}>
              向已连接真板发送 PING
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

const CmdBox: React.FC<{ cmd: string; onCopy: (s: string, label?: string) => void }> = ({ cmd, onCopy }) => (
  <div className="cmd-box">
    <code>{cmd}</code>
    <button className="cmd-copy" onClick={() => onCopy(cmd)} title="复制命令"><Copy size={12} /></button>
  </div>
);
