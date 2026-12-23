import { zipSync, strToU8 } from 'fflate';
import type { BomItem, HardwareSpec, WiringItem } from '../types';
import { buildFlashBat, buildReadmeMd, generateFirmware } from './firmwareIndex';
import { buildFlashSh } from './flashSh';

export function downloadBlob(data: BlobPart, filename: string, mime = 'application/octet-stream') {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function csvEscape(v: string | number): string {
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function wiringToCsv(rows: WiringItem[]): string {
  const head = ['模块分组', '元器件', '模块引脚/端子', '开发板引脚', '线色建议', '作用说明', '网络名'];
  const lines = rows.map((r) => [r.group, r.module, r.modulePin, r.boardPin, r.wireColor, r.purpose, r.net].map(csvEscape).join(','));
  return '﻿' + [head.join(','), ...lines].join('\r\n');
}

export function bomToCsv(items: BomItem[]): string {
  const head = ['物料名称', '规格型号', '数量', '参考单价(元)', '小计(元)', '搜索关键词', '备注', '是否必买'];
  const lines = items.map((it) => [it.name, it.spec, it.qty, it.unitPrice, (it.qty * it.unitPrice).toFixed(2), it.keyword, it.note, it.essential ? '必买' : '选备/已集成可省'].map(csvEscape).join(','));
  return '﻿' + [head.join(','), ...lines].join('\r\n');
}

export function wiringToMarkdown(rows: WiringItem[]): string {
  const lines = ['| 模块 | 元件端子 | 开发板引脚 | 线色 | 说明 |', '| --- | --- | --- | --- | --- |'];
  for (const r of rows) {
    lines.push(`| ${r.module} | ${r.modulePin} | **${r.boardPin}** | ${r.wireColor} | ${r.purpose} |`);
  }
  return lines.join('\n');
}

export function downloadProjectZip(spec: HardwareSpec, wiring: WiringItem[], bom: BomItem[]) {
  const bundle = generateFirmware(spec);
  const folderName = spec.title.replace(/[\\/:*?"<>|\s]+/g, '_');
  const mainArduinoName = spec.lang === 'arduino' ? 'main.ino' : bundle.mainFileName;
  // Arduino IDE requires .ino basename to match its containing folder
  const inoFolder = folderName;
  const inoFile = spec.lang === 'arduino' ? `${inoFolder}/${inoFolder}.ino` : mainArduinoName;

  const files: Record<string, Uint8Array> = {};
  const put = (rel: string, content: string) => { files[`${folderName}/${rel}`] = strToU8(content); };

  if (spec.lang === 'arduino') {
    files[`${inoFile}`] = strToU8(bundle.mainCode);
  } else {
    put('main.py', bundle.mainCode);
    put('ssd1306.py', bundle.extraFiles[0]?.content || '');
  }
  put('接线清单.csv', wiringToCsv(wiring));
  put('采购BOM.csv', bomToCsv(bom));
  put('HardwareIR.json', JSON.stringify(spec, null, 2));
  put('烧录与使用说明.md', buildReadmeMd(spec, bundle));

  const shSpec = { ...spec };
  put('flash.sh', buildFlashSh(shSpec, spec.lang === 'arduino' ? `${inoFolder}.ino` : 'main.py'));
  put('烧录固件.bat', buildFlashBat(spec, spec.lang === 'arduino' ? `${inoFolder}.ino` : 'main.py'));

  const zipped = zipSync(files, { level: 6 });
  const arr = new Uint8Array(zipped);
  downloadBlob(arr, `${folderName}_工程包.zip`, 'application/zip');
}

export function encodeSpecToHash(spec: HardwareSpec): string {
  const payload = JSON.stringify({
    p: spec.prompt,
    b: spec.board,
    l: spec.lang,
    t: spec.template,
    v: spec.params,
  });
  return btoa(unescape(encodeURIComponent(payload))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSpecFromHash(hash: string): { prompt: string; board: HardwareSpec['board']; lang: HardwareSpec['lang']; template: HardwareSpec['template']; params: Partial<HardwareSpec['params']> } | null {
  try {
    const raw = hash.replace(/^#/, '').replace(/^spec=/, '');
    if (!raw || raw.length > 4000) return null;
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64)));
    const obj = JSON.parse(json);
    if (!obj || typeof obj.p !== 'string') return null;
    return { prompt: obj.p, board: obj.b === 'uno' ? 'uno' : 'esp32', lang: obj.l === 'arduino' ? 'arduino' : 'micropython', template: obj.t, params: obj.v || {} };
  } catch {
    return null;
  }
}
