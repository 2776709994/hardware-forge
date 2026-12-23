import React from 'react';
import { X, Pause, Play, SkipForward, Square, ArrowRight, Cpu, Cable, Code2, Sparkles, ShieldCheck } from 'lucide-react';
import type { AutoDemoApi } from '../hooks/useAutoDemo';

export const HelpModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="操作指南">
      <div className="help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="modal-eyebrow">QUICK START · 60 秒上手</span>
            <h3>造机台 Hardware Forge 怎么玩？</h3>
          </div>
          <button className="btn btn-ghost icon-only" onClick={onClose} aria-label="关闭指南"><X size={18} /></button>
        </div>

        <div className="help-flow">
          <div className="hf-node"><Sparkles size={20} /><strong>一句话需求</strong><small>中文口语 / 模糊语义</small></div>
          <ArrowRight className="hf-arrow" size={20} />
          <div className="hf-node accent"><Cpu size={20} /><strong>Hardware IR</strong><small>参数 · 引脚 · 状态机</small></div>
          <ArrowRight className="hf-arrow" size={20} />
          <div className="hf-outputs">
            <div><Code2 size={15} /> MicroPython / Arduino</div>
            <div><ShieldCheck size={15} /> 接线清单 & 采购 BOM</div>
            <div><Cable size={15} /> 烧录脚本 & WebSerial</div>
          </div>
        </div>

        <div className="help-grid">
          <div className="help-card">
            <h4>1. 先看 Aha（零门槛）</h4>
            <p>点击顶部 <strong>「60 秒自动演示」</strong>，页面会自己走完 6 个高潮场景。任何时刻点击页面任意处或按 <kbd>Esc</kbd> 立即切回手动。</p>
          </div>
          <div className="help-card">
            <h4>2. 手动拖传感器玩</h4>
            <p>左侧电路图、OLED 屏、引脚电平同步变化。面包板上的按键可以直接点击；下方滑块有阈值色带，点快捷按钮一键触发。</p>
          </div>
          <div className="help-card">
            <h4>3. 中文歧义与语义修正</h4>
            <p>「吵了红灯闪」会拆成两个独立开关；「阳台湿度」默认配 DHT22 测空气，点「换用土壤探头」可一键改成电容土壤传感器并同步换全部物料。</p>
          </div>
          <div className="help-card">
            <h4>4. 下载 & 接真板</h4>
            <p>「固件代码」里可下工程 ZIP（含固件、CSV、烧录脚本与说明）。有真板时，在「烧录 & WebSerial」用 USB 连接即可下发 <code>SET</code> 参数与读取 <code>STATUS</code>。</p>
          </div>
        </div>

        <div className="help-faq">
          <h4>透明与工程说明（不夸大）</h4>
          <ul>
            <li><strong>生成引擎</strong>：本地确定性 Hardware IR 编译器为主，纯浏览器运行、无需 API Key、断网也能用；若部署端配置了 <code>/api/generate</code> 云端增强接口会自动融合，接口超时或失败自动回退本地结果，绝不白屏。</li>
            <li><strong>关于网页直接刷机</strong>：网页本身不伪装「云端编译器」。MicroPython 固件已内置完整驱动与逻辑，烧录通过真实标准工具 <code>esptool</code>（刷解释器 .bin）+ <code>mpremote</code>（上传 .py）执行，页面提供参数化命令与一键脚本。</li>
            <li><strong>OLED 像素一致性</strong>：模拟器与固件使用同一套 5×7 字模和绘制指令；MicroPython 按 8px 字距、Adafruit GFX 按 6px 字距分别对齐真库渲染结果。</li>
            <li><strong>键盘快捷键</strong>：<kbd>Ctrl</kbd>+<kbd>Enter</kbd> 生成方案 · <kbd>Esc</kbd> 退出自动演示/关闭弹窗。</li>
          </ul>
        </div>

        <div className="modal-foot">
          <span>本作品由 TRAE 从 0 到 1 创作 · 赛道：AI 硬件 · 方向：硬件配套应用 / 固件控制 / 仿真</span>
          <button className="btn btn-primary" onClick={onClose}>开始造硬件</button>
        </div>
      </div>
    </div>
  );
};

export const AutoDemoBar: React.FC<{ demo: AutoDemoApi }> = ({ demo }) => {
  if (!demo.active) return null;
  const s = demo.scene;
  return (
    <div className="auto-demo-bar" data-demo-bar="true" data-testid="auto-demo-bar">
      <div className="adb-left">
        <div className="adb-headline">
          <span className="adb-live-dot" />
          <span className="adb-scene-tag">{s.tag}</span>
          <span className="adb-counter">场景 {demo.sceneIndex + 1} / {demo.sceneCount}</span>
        </div>
        <div className="adb-title">{s.title}</div>
        <p className="adb-narration">{s.narration}</p>
        <div className="adb-progress-track">
          <div className="adb-progress-fill" style={{ width: `${Math.round(demo.progress * 100)}%` }} />
        </div>
      </div>
      <div className="adb-actions">
        <button className="btn btn-tiny btn-ghost" onClick={demo.togglePause} title={demo.paused ? '继续' : '暂停'}>
          {demo.paused ? <Play size={14} /> : <Pause size={14} />} {demo.paused ? '继续' : '暂停'}
        </button>
        <button className="btn btn-tiny btn-ghost" onClick={demo.nextScene} title="跳到下一幕">
          <SkipForward size={14} /> 下一幕
        </button>
        <button className="btn btn-tiny btn-outline" onClick={() => demo.stop(false)} title="结束演示并手动体验 (Esc)">
          <Square size={12} /> 手动接管
        </button>
      </div>
    </div>
  );
};

export const Toast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return <div className="hf-toast" role="status">{message}</div>;
};
