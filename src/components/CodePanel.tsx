import React, { useMemo, useState } from 'react';
import { Copy, Check, Download, Package, FileCode2, ShieldCheck, RefreshCw } from 'lucide-react';
import type { FirmwareBundle, HardwareSpec, Lang } from '../types';
import { downloadBlob, downloadProjectZip } from '../engine/exporter';
import type { WiringItem, BomItem } from '../types';

interface Props {
  spec: HardwareSpec;
  bundle: FirmwareBundle;
  wiring: WiringItem[];
  bom: BomItem[];
  onLangChange: (l: Lang) => void;
  onOpenPreflight: () => void;
  preflightPassCount: number;
  preflightTotal: number;
  toast: (msg: string) => void;
}

interface Token {
  t: string;
  c: string;
}

const PY_KEYWORDS = new Set([
  'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and', 'or', 'is', 'None', 'True', 'False',
  'import', 'from', 'as', 'try', 'except', 'finally', 'with', 'global', 'pass', 'break', 'continue', 'raise', 'yield', 'lambda', 'isinstance',
]);
const PY_BUILTINS = new Set(['print', 'int', 'float', 'str', 'len', 'range', 'min', 'max', 'bool', 'bytearray', 'bytes', 'ord', 'chr', 'abs', 'list', 'dict', 'tuple']);
const C_KEYWORDS = new Set([
  'void', 'int', 'float', 'bool', 'char', 'const', 'uint8_t', 'uint16_t', 'uint32_t', 'unsigned', 'long', 'if', 'else', 'for', 'while',
  'return', 'switch', 'case', 'default', 'break', 'continue', 'true', 'false', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP',
  'SSD1306_WHITE', 'SSD1306_BLACK', 'SSD1306_SWITCHCAPVCC', 'enum', 'sizeof', 'struct',
]);

function tokenizeLine(line: string, lang: 'micropython' | 'arduino'): Token[] {
  const tokens: Token[] = [];
  // Full-line comment quick path
  const trimmed = line.trimStart();
  if ((lang === 'micropython' && trimmed.startsWith('#')) || (lang === 'arduino' && trimmed.startsWith('//'))) {
    return [{ t: line, c: 'tok-comment' }];
  }
  const re = lang === 'micropython'
    ? /(#[^\n]*)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b|([^\w\s]+)|(\s+)/g
    : /(\/\/[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?f?)\b|\b([A-Za-z_]\w*)\b|([^\w\s]+)|(\s+)/g;

  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > lastIndex) tokens.push({ t: line.slice(lastIndex, m.index), c: '' });
    if (m[1]) tokens.push({ t: m[1], c: 'tok-comment' });
    else if (m[2]) tokens.push({ t: m[2], c: 'tok-string' });
    else if (m[3]) tokens.push({ t: m[3], c: 'tok-number' });
    else if (m[4]) {
      const w = m[4];
      let cls = '';
      if (lang === 'micropython' ? PY_KEYWORDS.has(w) : C_KEYWORDS.has(w)) cls = 'tok-kw';
      else if (lang === 'micropython' && PY_BUILTINS.has(w)) cls = 'tok-builtin';
      else if (/^(Pin|ADC|PWM|SoftI2C|SSD1306_I2C|Serial|Wire|oled|analogRead|digitalWrite|digitalRead|pinMode|millis|tone|analogWrite)$/.test(w)) cls = 'tok-builtin';
      else if (/^\w+\($/.test(line.slice(m.index, m.index + w.length + 1)) || line[m.index + w.length] === '(') cls = 'tok-fn';
      tokens.push({ t: w, c: cls });
    } else if (m[5]) tokens.push({ t: m[5], c: 'tok-punc' });
    else tokens.push({ t: m[6] || m[0], c: '' });
    lastIndex = re.lastIndex;
  }
  if (lastIndex < line.length) tokens.push({ t: line.slice(lastIndex), c: '' });
  return tokens;
}

export const CodePanel: React.FC<Props> = ({ spec, bundle, wiring, bom, onLangChange, onOpenPreflight, preflightPassCount, preflightTotal, toast }) => {
  const [fileIdx, setFileIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const files = useMemo(() => [{ name: bundle.mainFileName, content: bundle.mainCode, isMain: true }, ...bundle.extraFiles.map((f) => ({ ...f, isMain: false }))], [bundle]);
  const activeFile = files[Math.min(fileIdx, files.length - 1)];

  const lines = useMemo(() => {
    const langMode = activeFile.name.endsWith('.py') ? 'micropython' : 'arduino';
    return activeFile.content.split('\n').map((l) => tokenizeLine(l, langMode));
  }, [activeFile]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeFile.content;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    toast('固件代码已复制到剪贴板');
    setTimeout(() => setCopied(false), 1600);
  };

  const downloadSingle = () => {
    const mime = activeFile.name.endsWith('.py') ? 'text/x-python;charset=utf-8' : 'text/plain;charset=utf-8';
    downloadBlob(activeFile.content, activeFile.name, mime);
    toast(`已下载 ${activeFile.name}`);
  };

  return (
    <div className="code-panel" data-testid="code-panel">
      <div className="code-toolbar">
        <div className="file-tabs">
          {files.map((f, i) => (
            <button key={f.name} className={`file-tab ${i === fileIdx || (i === 0 && fileIdx >= files.length) ? 'active' : ''}`} onClick={() => setFileIdx(i)}>
              <FileCode2 size={13} /> {f.name}
            </button>
          ))}
        </div>
        <div className="code-actions">
          <button className="btn btn-tiny btn-ghost" onClick={copyCode} title="复制当前文件代码" data-testid="copy-code-btn">
            {copied ? <Check size={13} className="text-green" /> : <Copy size={13} />} {copied ? '已复制' : '复制'}
          </button>
          <button className="btn btn-tiny btn-ghost" onClick={downloadSingle} title="下载单个源码文件">
            <Download size={13} /> 下载文件
          </button>
          <button
            className="btn btn-tiny btn-primary"
            onClick={() => { downloadProjectZip(spec, wiring, bom); toast('完整工程 ZIP 已下载（含固件/接线CSV/BOM/烧录脚本）'); }}
            data-testid="download-zip-btn"
          >
            <Package size={13} /> 工程包 .zip
          </button>
        </div>
      </div>

      <div className="lang-subbar">
        <span className="lang-pill">{bundle.languageLabel}</span>
        <span className="dep-text" title={bundle.dependencies.join('、')}>
          依赖：{spec.lang === 'micropython' ? '内置 MicroPython + 随包 ssd1306.py' : bundle.dependencies.slice(0, 3).join(' / ')}
        </span>
        <button className="preflight-mini" onClick={onOpenPreflight} title="点击查看完整引脚与固件预检报告">
          <ShieldCheck size={12} /> 预检 {preflightPassCount}/{preflightTotal} 通过
        </button>
      </div>

      <div className="code-scroll" role="region" aria-label="生成的固件代码">
        {lines.map((tokens, idx) => (
          <div className="code-line" key={idx}>
            <span className="line-no">{idx + 1}</span>
            <span className="line-content">
              {tokens.map((t, j) => (t.c ? <span key={j} className={t.c}>{t.t}</span> : t.t))}
              {tokens.length === 0 ? ' ' : ''}
            </span>
          </div>
        ))}
      </div>

      <div className="code-footer">
        <span>{activeFile.content.split('\n').length} 行 · 非阻塞状态机 · 内置 SET/STATUS 串口协议</span>
        <button className="link-btn" onClick={() => onLangChange(spec.lang === 'micropython' ? 'arduino' : 'micropython')}>
          <RefreshCw size={11} /> 切换为 {spec.lang === 'micropython' ? 'Arduino C++' : 'MicroPython'}
        </button>
      </div>
    </div>
  );
};
