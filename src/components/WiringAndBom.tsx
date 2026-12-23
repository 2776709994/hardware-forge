import React, { useMemo, useState } from 'react';
import { Copy, Check, Download, ExternalLink, Search, ListChecks, Wallet, Sparkles } from 'lucide-react';
import type { BomItem, WiringItem } from '../types';
import { bomToCsv, downloadBlob, wiringToCsv, wiringToMarkdown } from '../engine/exporter';
import { bomTotal } from '../engine/templates';

export const WiringPanel: React.FC<{
  wiring: WiringItem[];
  selectedGroup: string | null;
  selectedWireId: string | null;
  onSelectGroup: (g: string | null) => void;
  onSelectWire: (id: string | null) => void;
  toast: (msg: string) => void;
}> = ({ wiring, selectedGroup, selectedWireId, onSelectGroup, onSelectWire, toast }) => {
  const [copiedMd, setCopiedMd] = useState(false);
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of wiring) m.set(w.group, (m.get(w.group) || 0) + 1);
    return [...m.entries()];
  }, [wiring]);

  const shown = selectedGroup ? wiring.filter((w) => w.group === selectedGroup) : wiring;

  const copyMd = async () => {
    const text = wiringToMarkdown(shown);
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    setCopiedMd(true);
    toast('接线表 Markdown 已复制，可直接贴进文档/群聊');
    setTimeout(() => setCopiedMd(false), 1500);
  };

  return (
    <div className="wiring-panel" data-testid="wiring-panel">
      <div className="panel-subtoolbar">
        <span className="sub-info">点击任意一行，左侧电路图同步高亮对应导线</span>
        <div className="sub-actions">
          <button className="btn btn-tiny btn-ghost" onClick={copyMd}>
            {copiedMd ? <Check size={12} className="text-green" /> : <Copy size={12} />} Markdown
          </button>
          <button className="btn btn-tiny btn-ghost" onClick={() => { downloadBlob(wiringToCsv(wiring), '接线清单.csv', 'text/csv;charset=utf-8'); toast('接线清单 CSV 已导出（Excel 可直接打开）'); }}>
            <Download size={12} /> CSV
          </button>
        </div>
      </div>

      <div className="group-chips">
        <button className={`g-chip ${selectedGroup === null ? 'active' : ''}`} onClick={() => onSelectGroup(null)}>全部 ({wiring.length})</button>
        {groups.map(([g, count]) => (
          <button key={g} className={`g-chip ${selectedGroup === g ? 'active' : ''}`} onClick={() => onSelectGroup(selectedGroup === g ? null : g)}>
            {g.replace('（4个）', '')} ({count})
          </button>
        ))}
      </div>

      <div className="table-scroll wiring-scroll">
        <table className="wiring-table">
          <thead>
            <tr><th>模块 / 元件</th><th>元件端子</th><th>接开发板</th><th>线色</th></tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr
                key={w.id}
                className={`${selectedWireId === w.id ? 'selected' : ''}`}
                onClick={() => onSelectWire(selectedWireId === w.id ? null : w.id)}
                onMouseEnter={() => { /* hover highlight optional */ }}
                title={w.purpose}
              >
                <td>
                  <div className="w-mod">{w.module}</div>
                  <div className="w-purpose">{w.purpose}</div>
                </td>
                <td className="w-term">{w.modulePin}</td>
                <td><span className="pin-badge mono">{w.boardPin}</span></td>
                <td><span className="wire-color-tag"><i style={{ background: w.colorHex }} />{w.wireColor}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-foot">共 {shown.length} 条连接 · 所有模块 GND 必须与开发板共地 · 上传 IDE 前请逐行核对</div>
    </div>
  );
};

export const BomPanel: React.FC<{
  bom: BomItem[];
  ownedIds: Set<string>;
  onToggleOwned: (id: string) => void;
  toast: (msg: string) => void;
}> = ({ bom, ownedIds, onToggleOwned, toast }) => {
  const { total, remaining } = bomTotal(bom, ownedIds);
  const saved = Math.max(0, total - remaining);
  const pct = total > 0 ? Math.round((remaining / total) * 100) : 0;

  return (
    <div className="bom-panel" data-testid="bom-panel">
      <div className="bom-summary">
        <div className="bom-stat">
          <span className="bom-stat-label">全套参考价</span>
          <strong className="bom-price">¥{total.toFixed(1)}</strong>
        </div>
        <div className="bom-stat highlight">
          <span className="bom-stat-label"><Wallet size={12} /> 还需补购</span>
          <strong className="bom-price text-amber" data-testid="bom-remaining">¥{remaining.toFixed(1)}</strong>
        </div>
        <div className="bom-stat">
          <span className="bom-stat-label"><Sparkles size={12} /> 已省</span>
          <strong className="bom-price text-green">¥{saved.toFixed(1)}</strong>
        </div>
      </div>

      <div className="bom-progress-row">
        <div className="bom-progress-track"><div className="bom-progress-fill" style={{ width: `${pct}%` }} /></div>
        <span>勾掉手边已有的元件，自动算补购预算（{ownedIds.size}/{bom.length} 已标记）</span>
      </div>

      <div className="panel-subtoolbar">
        <span className="sub-info"><ListChecks size={13} /> 点「去搜」直接打开电商搜索（或复制关键词）</span>
        <button className="btn btn-tiny btn-ghost" onClick={() => { downloadBlob(bomToCsv(bom), '采购BOM.csv', 'text/csv;charset=utf-8'); toast('采购 BOM CSV 已导出'); }}>
          <Download size={12} /> 导出 BOM
        </button>
      </div>

      <div className="table-scroll bom-scroll">
        <table className="bom-table">
          <thead>
            <tr><th>已有</th><th>物料与规格</th><th>数量</th><th>小计</th><th>采购</th></tr>
          </thead>
          <tbody>
            {bom.map((it) => {
              const owned = ownedIds.has(it.id);
              return (
                <tr key={it.id} className={owned ? 'owned' : ''}>
                  <td>
                    <input type="checkbox" checked={owned} onChange={() => onToggleOwned(it.id)} aria-label={`已有 ${it.name}`} />
                  </td>
                  <td>
                    <div className="bom-name">{it.name} {!it.essential && <span className="opt-tag">模块已集成可省</span>}</div>
                    <div className="bom-spec">{it.spec}</div>
                    <div className="bom-note" title={it.note}>{it.note}</div>
                  </td>
                  <td className="mono">×{it.qty}</td>
                  <td className="mono">¥{(it.qty * it.unitPrice).toFixed(1)}</td>
                  <td>
                    <div className="bom-buy-btns">
                      <a
                        className="btn btn-tiny btn-outline"
                        href={`https://s.taobao.com/search?q=${encodeURIComponent(it.keyword)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={it.keyword}
                      >
                        <Search size={11} /> 去搜 <ExternalLink size={9} />
                      </a>
                      <button className="copy-kw-btn" title={`复制搜索词：${it.keyword}`} onClick={async () => { try { await navigator.clipboard.writeText(it.keyword); } catch { /* ignore */ } toast(`已复制关键词：${it.keyword}`); }}>
                        <Copy size={10} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="table-foot">* 价格为常见电商单件参考估算价，仅供预算参考；杜邦线/面包板/数据线按整套计。</div>
    </div>
  );
};
