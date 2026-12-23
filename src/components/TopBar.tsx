import React from 'react';
import { Cpu, Play, HelpCircle, ShieldCheck, Sparkles, Square } from 'lucide-react';

interface Props {
  engineLabel: string;
  engineMode: 'local-ir' | 'cloud-ai';
  demoActive: boolean;
  onStartDemo: () => void;
  onStopDemo: (resetInitial?: boolean) => void;
  onOpenHelp: () => void;
}

export const TopBar: React.FC<Props> = ({ engineLabel, engineMode, demoActive, onStartDemo, onStopDemo, onOpenHelp }) => {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden>
          <svg viewBox="0 0 40 40" width="32" height="32">
            <rect x="9" y="9" width="22" height="22" rx="4" fill="#14241d" stroke="#f2b544" strokeWidth="2.2" />
            <rect x="15" y="15" width="10" height="10" rx="2" fill="#38e08d" />
            <g stroke="#f2b544" strokeWidth="2" strokeLinecap="round">
              <path d="M14 3v6M20 3v6M26 3v6M14 31v6M20 31v6M26 31v6M3 14h6M3 20h6M3 26h6M31 14h6M31 20h6M31 26h6" />
            </g>
          </svg>
        </div>
        <div className="brand-text">
          <div className="brand-title">
            <span>造机台</span>
            <span className="brand-en">HARDWARE FORGE</span>
          </div>
          <div className="brand-sub">一句话造硬件 · 桌面小设备仿真与烧录台</div>
        </div>
      </div>

      <div className="topbar-meta">
        <span className="track-badge">AI 硬件赛道</span>
        <div className={`engine-pill ${engineMode === 'cloud-ai' ? 'cloud' : ''}`} title="无需 API Key；网络或接口异常时自动回退本地确定性 IR 引擎">
          {engineMode === 'cloud-ai' ? <Sparkles size={13} /> : <ShieldCheck size={13} />}
          <span>{engineLabel}</span>
        </div>
        <div className="topbar-actions">
          {demoActive ? (
            <button className="btn btn-ghost demo-running-btn" onClick={() => onStopDemo(true)} data-demo-bar="true">
              <Square size={14} /> 停止演示
            </button>
          ) : (
            <button className="btn btn-primary btn-demo" onClick={onStartDemo} data-testid="auto-demo-btn">
              <Play size={15} fill="currentColor" /> 60 秒自动演示
            </button>
          )}
          <button className="btn btn-ghost icon-btn" onClick={onOpenHelp} title="操作指南与架构说明" aria-label="操作指南">
            <HelpCircle size={18} />
          </button>
        </div>
      </div>
    </header>
  );
};

export const MiniChipIcon: React.FC<{ size?: number }> = ({ size = 16 }) => <Cpu size={size} />;
