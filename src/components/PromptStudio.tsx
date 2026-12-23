import React from 'react';
import { Sparkles, Zap, Clock, VolumeX, BellRing, Cpu, RotateCcw, Info, ArrowLeftRight, ChevronRight } from 'lucide-react';
import type { BoardId, HardwareSpec, Lang, SpecParams } from '../types';
import { EXAMPLE_PROMPTS } from '../engine/templates';
import { PIPELINE_STAGES } from '../engine/aiBridge';

interface Props {
  promptInput: string;
  onPromptChange: (v: string) => void;
  spec: HardwareSpec;
  generating: boolean;
  stageIndex: number;
  onGenerate: (promptText?: string) => void;
  onExample: (prompt: string) => void;
  onBoardChange: (b: BoardId) => void;
  onLangChange: (l: Lang) => void;
  onParamChange: (patch: Partial<SpecParams>) => void;
  onSwitchSensorDomain: () => void;
  focusHighlight: boolean;
}

const KIND_CLASS: Record<string, string> = {
  time: 'hl-time',
  threshold: 'hl-th',
  behavior: 'hl-behavior',
  mode: 'hl-mode',
  board: 'hl-board',
};

export const PromptStudio: React.FC<Props> = ({
  promptInput,
  onPromptChange,
  spec,
  generating,
  stageIndex,
  onGenerate,
  onExample,
  onBoardChange,
  onLangChange,
  onParamChange,
  onSwitchSensorDomain,
  focusHighlight,
}) => {
  const renderHighlightedPrompt = () => {
    const p = spec.prompt;
    const spans = [...spec.highlights].sort((a, b) => a.start - b.start);
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    spans.forEach((s, idx) => {
      if (s.start > cursor) parts.push(<span key={`t${idx}`}>{p.slice(cursor, s.start)}</span>);
      parts.push(
        <mark key={`m${idx}`} className={`inline-hl ${KIND_CLASS[s.kind] || ''}`} title={s.label}>
          {p.slice(s.start, s.end)}
        </mark>,
      );
      cursor = s.end;
    });
    if (cursor < p.length) parts.push(<span key="tail">{p.slice(cursor)}</span>);
    return parts;
  };

  return (
    <section className={`prompt-studio panel ${focusHighlight ? 'demo-focus' : ''}`} data-demo-zone="semantic">
      <div className="prompt-main-row">
        <div className="prompt-editor">
          <div className="section-eyebrow">
            <span className="eyebrow-num">01</span>
            <span>说出你想要的桌面小设备</span>
            <span className="eyebrow-hint">支持中文时长 / 阈值 / 模糊口语 · 无需 API Key</span>
          </div>
          <div className={`prompt-box ${generating ? 'is-busy' : ''}`}>
            <span className="prompt-caret">&gt;</span>
            <textarea
              value={promptInput}
              onChange={(e) => onPromptChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  onGenerate();
                }
              }}
              rows={2}
              maxLength={240}
              placeholder="例如：做个宿舍静音倒计时番茄钟，吵了红灯闪"
              aria-label="硬件需求描述"
              data-testid="prompt-input"
            />
            <div className="prompt-box-side">
              <div className="board-lang-selects">
                <div className="seg-group" role="group" aria-label="开发板选择">
                  <button className={spec.board === 'esp32' ? 'seg active' : 'seg'} onClick={() => onBoardChange('esp32')} data-testid="board-esp32">
                    ESP32
                  </button>
                  <button className={spec.board === 'uno' ? 'seg active' : 'seg'} onClick={() => onBoardChange('uno')} data-testid="board-uno">
                    Arduino Uno
                  </button>
                </div>
                <div className="seg-group" role="group" aria-label="固件语言选择">
                  <button className={spec.lang === 'micropython' ? 'seg active' : 'seg'} onClick={() => onLangChange('micropython')} data-testid="lang-micropython">
                    MicroPython
                  </button>
                  <button className={spec.lang === 'arduino' ? 'seg active' : 'seg'} onClick={() => onLangChange('arduino')} data-testid="lang-arduino">
                    Arduino C++
                  </button>
                </div>
              </div>
              <button className="btn btn-primary btn-generate" disabled={generating} onClick={() => onGenerate()} data-testid="generate-btn">
                {generating ? <RotateCcw size={17} className="spin" /> : <Zap size={17} fill="currentColor" />}
                {generating ? '正在编译硬件方案…' : '生成硬件方案'}
              </button>
            </div>
          </div>

          <div className="examples-row">
            <span className="examples-label">一键示例</span>
            {EXAMPLE_PROMPTS.map((ex) => {
              const active = spec.prompt === ex.prompt && !generating;
              return (
                <button key={ex.label} className={`example-chip ${active ? 'active' : ''}`} onClick={() => onExample(ex.prompt)} disabled={generating} data-testid={`example-${ex.label}`}>
                  <span className="ex-tag">{ex.tag}</span>
                  {ex.label}
                </button>
              );
            })}
            <span className="kbd-hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 生成</span>
          </div>
        </div>
      </div>

      {generating && (
        <div className="pipeline-loading" role="status" aria-live="polite" data-testid="pipeline-loading">
          <div className="pipeline-stages">
            {PIPELINE_STAGES.map((st, i) => {
              const state = i < stageIndex ? 'done' : i === stageIndex ? 'active' : 'pending';
              return (
                <div key={st.label} className={`pipe-step ${state}`}>
                  <span className="pipe-dot">{state === 'done' ? '✓' : i + 1}</span>
                  <div>
                    <div className="pipe-title">{st.label}</div>
                    <div className="pipe-desc">{st.detail}</div>
                  </div>
                  {i < PIPELINE_STAGES.length - 1 && <ChevronRight size={15} className="pipe-arrow" />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="semantic-bar">
        <div className="semantic-topline">
          <div className="ir-quote" title="原句关键词高亮解析结果">
            <Sparkles size={13} className="text-amber" />
            <div className="ir-quote-text">{renderHighlightedPrompt()}</div>
            <span className="conf-badge">IR 置信度 {spec.confidence}%</span>
          </div>
          <div className="semantic-ir-chips">
            {spec.template === 'pomodoro' && (
              <>
                <label className="param-chip" title="番茄倒计时分钟数">
                  <Clock size={12} /> 时长
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={spec.params.durationMin}
                    onChange={(e) => onParamChange({ durationMin: Math.max(0.5, Math.min(180, Number(e.target.value) || 1)) })}
                  />
                  分钟
                </label>
                <label className="param-chip">
                  报警
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={spec.params.alarmSec}
                    onChange={(e) => onParamChange({ alarmSec: Math.max(1, Math.min(120, Number(e.target.value) || 1)) })}
                  />
                  秒
                </label>
              </>
            )}
            {spec.template === 'soil_alarm' && (
              <label className="param-chip">
                土壤阈值
                <input type="number" min={5} max={90} value={spec.params.soilTh} onChange={(e) => onParamChange({ soilTh: Math.max(5, Math.min(90, Number(e.target.value) || 30)) })} />
                % · 回差 {spec.params.hyst}%
              </label>
            )}
            {spec.template === 'comfort' && (
              <label className="param-chip">
                低湿阈值
                <input type="number" min={5} max={90} value={spec.params.rhLo} onChange={(e) => onParamChange({ rhLo: Math.max(5, Math.min(90, Number(e.target.value) || 30)) })} />
                %RH
              </label>
            )}
            {spec.template === 'night_light' && (
              <label className="param-chip">
                暗光阈值
                <input type="number" min={5} max={90} value={spec.params.lightTh} onChange={(e) => onParamChange({ lightTh: Math.max(5, Math.min(95, Number(e.target.value) || 30)) })} />
                % · 延时 {spec.params.holdSec}s
              </label>
            )}
            <span className="param-chip static"><Cpu size={12} /> OLED SDA {spec.pins.oledSda} / SCL {spec.pins.oledScl}</span>
          </div>
        </div>

        {spec.template === 'pomodoro' && (
          <div className="disambig-row">
            <div className="disambig-switches">
              <button
                type="button"
                role="switch"
                aria-checked={spec.params.silentFinish}
                className={`rule-switch ${spec.params.silentFinish ? 'on' : ''}`}
                onClick={() => onParamChange({ silentFinish: !spec.params.silentFinish })}
                data-testid="switch-silent-finish"
              >
                <span className="switch-track"><span className="switch-thumb" /></span>
                <VolumeX size={15} />
                <span className="rule-text">
                  <strong>静音到点仅红灯闪</strong>
                  <small>到点蜂鸣器不响，红灯快闪提醒</small>
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={spec.params.noiseAlert}
                className={`rule-switch ${spec.params.noiseAlert ? 'on' : ''}`}
                onClick={() => onParamChange({ noiseAlert: !spec.params.noiseAlert })}
                data-testid="switch-noise-alert"
              >
                <span className="switch-track"><span className="switch-thumb" /></span>
                <BellRing size={15} />
                <span className="rule-text">
                  <strong>噪音超标红灯提醒</strong>
                  <small>环境 ≥ {spec.params.noiseDb}dB 红灯闪（仍不蜂鸣）</small>
                </span>
              </button>
            </div>
            {spec.ambiguityNote && (
              <p className="ambiguity-note"><Info size={14} /> <span>{spec.ambiguityNote}</span></p>
            )}
          </div>
        )}

        {(spec.template === 'soil_alarm' || spec.template === 'comfort') && (
          <div className="sensor-domain-tip">
            <div className="domain-text">
              <Info size={14} />
              <span>
                {spec.template === 'comfort'
                  ? `当前传感器：DHT22 空气温湿度（测空气相对湿度，报警线 ${spec.params.rhLo}%RH）。若你想测的是花盆里的土壤湿度：`
                  : `当前传感器：电容式土壤湿度探头（插土里测基质含水率，报警线 ${spec.params.soilTh}%）。若你想测的是空气相对湿度：`}
              </span>
              <button className="btn btn-tiny btn-outline" onClick={onSwitchSensorDomain} data-testid="switch-sensor-domain">
                <ArrowLeftRight size={12} /> {spec.template === 'comfort' ? '换用土壤探头' : '换用空气温湿度 DHT22'}
              </button>
            </div>
          </div>
        )}

        {spec.warnings.length > 0 && (
          <div className="warning-list">
            {spec.warnings.slice(0, 2).map((w, i) => (
              <span key={i} className="warn-pill">• {w}</span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
