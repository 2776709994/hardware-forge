import type { BoardId, HardwareSpec, HighlightSpan, Lang, SpecParams, TemplateId } from '../types';
import { getBasePins, TEMPLATES } from './templates';

const CN_DIGIT: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

export function normalizeText(s: string): string {
  // 1:1 character replacements keep string indices identical for highlight spans
  return s.replace(/[０-９％：，（）；]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0xff10 && code <= 0xff19) return String.fromCharCode(code - 0xfee0);
    return { '％': '%', '：': ':', '，': ',', '（': '(', '）': ')', '；': ';' }[ch] || ch;
  });
}

function cnToNumber(raw: string): number | null {
  const s = raw.replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (s === '半') return 0.5;
  if (s.includes('点')) {
    const [intPart, fracPart] = s.split('点');
    const i = intPart ? cnToNumber(intPart) : 0;
    if (i === null || !fracPart) return null;
    const digits = fracPart.split('').map((c) => CN_DIGIT[c] ?? parseInt(c, 10));
    if (digits.some((d) => Number.isNaN(d))) return null;
    return i + parseFloat('0.' + digits.join(''));
  }
  if (s.includes('十')) {
    const [left, right] = s.split('十');
    const tens = left === '' ? 1 : CN_DIGIT[left];
    const ones = right === '' ? 0 : CN_DIGIT[right];
    if (tens === undefined || ones === undefined) return null;
    return tens * 10 + ones;
  }
  if (s.length === 1 && CN_DIGIT[s] !== undefined) return CN_DIGIT[s];
  return null;
}

const NUM_TOKEN = '(?:\\d+(?:\\.\\d+)?|[零一二两三四五六七八九十百]+(?:点[零一二两三四五六七八九十]+)?)';

function defaultParams(template: TemplateId): SpecParams {
  switch (template) {
    case 'pomodoro':
      return { durationMin: 25, alarmSec: 12, silentFinish: false, noiseAlert: false, noiseDb: 65, soilTh: 30, hyst: 3, lightTh: 35, holdSec: 20, tempLo: 18, tempHi: 30, rhLo: 35, rhHi: 75 };
    case 'soil_alarm':
      return { durationMin: 25, alarmSec: 15, silentFinish: false, noiseAlert: false, noiseDb: 65, soilTh: 30, hyst: 3, lightTh: 35, holdSec: 20, tempLo: 18, tempHi: 30, rhLo: 35, rhHi: 75 };
    case 'comfort':
      return { durationMin: 25, alarmSec: 10, silentFinish: false, noiseAlert: false, noiseDb: 65, soilTh: 30, hyst: 3, lightTh: 35, holdSec: 20, tempLo: 18, tempHi: 30, rhLo: 35, rhHi: 75 };
    case 'night_light':
      return { durationMin: 25, alarmSec: 10, silentFinish: false, noiseAlert: false, noiseDb: 65, soilTh: 30, hyst: 3, lightTh: 30, holdSec: 20, tempLo: 18, tempHi: 30, rhLo: 35, rhHi: 75 };
  }
}

export function parseHardwarePrompt(
  rawPrompt: string,
  opts: { board?: BoardId; lang?: Lang; templateOverride?: TemplateId } = {},
): HardwareSpec {
  const original = rawPrompt.trim() || TEMPLATES.pomodoro.defaultPrompt;
  const text = normalizeText(original);
  const highlights: HighlightSpan[] = [];
  const matchedLabels: string[] = [];
  const warnings: string[] = [];

  const overlaps = (a: number, b: number) => highlights.some((h) => !(b <= h.start || a >= h.end));
  const addHL = (start: number, end: number, kind: HighlightSpan['kind'], label: string) => {
    if (start < 0 || end <= start || overlaps(start, end)) return;
    highlights.push({ text: original.slice(start, end), start, end, kind, label });
    if (!matchedLabels.includes(label)) matchedLabels.push(label);
  };
  const contextOf = (index: number, len: number, radius = 14) => text.slice(Math.max(0, index - radius), Math.min(text.length, index + len + radius));

  // Board & language
  let board: BoardId = opts.board ?? 'esp32';
  const boardLower = text.toLowerCase();
  if (/arduino\s*uno|\buno\b|r3\b/.test(boardLower)) {
    board = 'uno';
    const m = original.match(/arduino\s*uno|\buno\b|r3/i);
    if (m && m.index !== undefined) addHL(m.index, m.index + m[0].length, 'board', 'Arduino Uno');
  } else if (/esp\s*32|esp32/.test(boardLower)) {
    board = 'esp32';
    const m = original.match(/esp\s*32/i);
    if (m && m.index !== undefined) addHL(m.index, m.index + m[0].length, 'board', 'ESP32');
  }

  let lang: Lang = opts.lang ?? (board === 'uno' ? 'arduino' : 'micropython');
  if (/micropython|python|thonny/i.test(text)) {
    lang = 'micropython';
    const m = original.match(/micropython|python/i);
    if (m && m.index !== undefined) addHL(m.index, m.index + m[0].length, 'board', 'MicroPython');
  } else if (/arduino\s*c|c\+\+|\.ino|单片机\s*c/i.test(text)) {
    lang = 'arduino';
    const m = original.match(/arduino\s*c|c\+\+|\.ino/i);
    if (m && m.index !== undefined) addHL(m.index, m.index + m[0].length, 'board', 'Arduino C++');
  }

  // Template scoring
  const scores: Record<TemplateId, number> = { pomodoro: 0, soil_alarm: 0, comfort: 0, night_light: 0 };
  const bump = (re: RegExp, tpl: TemplateId, w: number) => {
    const m = text.match(re);
    if (m) scores[tpl] += m.length * w;
  };
  bump(/番茄|倒计时|计时器|专注计时|定时提醒/g, 'pomodoro', 5);
  bump(/静音|不吵|小声|自习|宿舍/g, 'pomodoro', 2);
  bump(/土壤|泥土|花盆|盆栽|浇水|缺水|绿植/g, 'soil_alarm', 6);
  bump(/空气湿度|温湿度|室温|太干|干燥|闷热|舒适度|超过\d+度|高于\d+度/g, 'comfort', 5);
  bump(/湿度/g, 'comfort', 2);
  bump(/阳台.{0,6}湿度|湿度.{0,6}阳台/g, 'comfort', 4);
  bump(/夜灯|小夜灯|起夜|人体感应|人来灯亮|感应灯|人走/g, 'night_light', 6);
  bump(/光线|光照|天黑|灯/g, 'night_light', 1.5);

  let bestTemplate: TemplateId = opts.templateOverride ?? 'pomodoro';
  if (!opts.templateOverride) {
    let bestScore = -1;
    for (const k of ['pomodoro', 'soil_alarm', 'comfort', 'night_light'] as TemplateId[]) {
      if (scores[k] > bestScore) {
        bestScore = scores[k];
        bestTemplate = k;
      }
    }
    if (bestScore <= 0) {
      bestTemplate = /灯/.test(text) ? 'night_light' : 'pomodoro';
      warnings.push('需求描述较简短，已为你匹配默认模板与参数，可通过下方示例或补充关键词切换。');
    }
  }
  const template = bestTemplate;
  const params = defaultParams(template);

  // Keywords for template highlight
  const tplKwRe = template === 'pomodoro' ? /番茄钟|番茄|倒计时|静音计时/ : template === 'soil_alarm' ? /土壤湿度|土壤|花盆|盆栽|浇水/ : template === 'comfort' ? /温湿度|空气湿度|湿度|舒适度/ : /小夜灯|夜灯|人体感应|起夜|感应灯/;
  const kwM = tplKwRe.exec(text);
  if (kwM && kwM.index !== undefined) addHL(kwM.index, kwM.index + kwM[0].length, 'mode', TEMPLATES[template].shortName);

  // Time expressions -> durationMin / alarmSec / holdSec
  const timeRe = new RegExp(`(半(?:个)?小时|${NUM_TOKEN}\\s*个半小时|${NUM_TOKEN}\\s*分半|${NUM_TOKEN}\\s*(?:个小时|小时|分钟|分|秒钟|秒))`, 'g');
  let tm: RegExpExecArray | null;
  while ((tm = timeRe.exec(text)) !== null) {
    const raw = tm[0].replace(/\s+/g, '');
    const ctx = contextOf(tm.index, raw.length, 12);
    let seconds = 0;
    if (raw.includes('个半小时')) {
      const n = cnToNumber(raw.split('个半小时')[0]) ?? 0.5;
      seconds = (n + 0.5) * 3600;
    } else if (raw.includes('半小时') || raw === '半个小时') {
      seconds = 1800;
    } else if (raw.includes('分半')) {
      const n = cnToNumber(raw.split('分半')[0]) ?? 1;
      seconds = n * 60 + 30;
    } else {
      const m = raw.match(new RegExp(`^(${NUM_TOKEN})\\s*(个小时|小时|分钟|分|秒钟|秒)$`));
      const val = m ? cnToNumber(m[1]) ?? 0 : 0;
      const unit = m ? m[2] : '分';
      if (unit.includes('小时')) seconds = val * 3600;
      else if (unit.includes('分')) seconds = val * 60;
      else seconds = val;
    }

    const isAlarmDuration = /(持续|响|闪|报警|提醒时长|鸣叫)/.test(ctx) && /(秒|分钟|分)$/.test(raw) && !(template === 'pomodoro' && /倒计时|番茄|定时/.test(ctx.slice(0, 6)));
    const isHold = /(保持|延时|延迟|人走后|离开|熄灭|亮.*秒)/.test(ctx) && template === 'night_light';
    const isShortSec = /秒$/.test(raw) && seconds < 120 && /(提醒|报警|持续|保持)/.test(ctx) && !/(倒计时|番茄|分钟|小时)/.test(contextOf(tm.index, raw.length, 6).slice(0, 8));

    if (isHold) {
      params.holdSec = Math.max(2, Math.min(300, Math.round(seconds)));
      addHL(tm.index, tm.index + raw.length, 'time', `延时熄灭 ${params.holdSec}s`);
    } else if (isAlarmDuration || isShortSec) {
      params.alarmSec = Math.max(1, Math.min(300, Math.round(seconds)));
      addHL(tm.index, tm.index + raw.length, 'time', `报警持续 ${params.alarmSec}s`);
    } else {
      const mins = seconds / 60;
      if (mins >= 0.2) {
        params.durationMin = Math.max(0.5, Math.min(180, Math.round(mins * 10) / 10));
        addHL(tm.index, tm.index + raw.length, 'time', `时长 ${params.durationMin} 分钟`);
      }
    }
  }

  // Percentage / threshold expressions
  let humThFound = false;
  let tempThFound = false;
  const percentRe = new RegExp(`(低于|小于|不足|不到|超过|高于|大于|暗于|<=|<|>=|>)?\\s*(${NUM_TOKEN}|百分之\\s*${NUM_TOKEN})\\s*%`, 'g');
  let pm: RegExpExecArray | null;
  while ((pm = percentRe.exec(text)) !== null) {
    const rawToken = pm[2];
    const num = rawToken.startsWith('百分之') ? cnToNumber(rawToken.replace('百分之', '')) : cnToNumber(rawToken);
    if (num === null) continue;
    const ctx = contextOf(pm.index, pm[0].length, 14);
    const isCompare = Boolean(pm[1]) || /低于|小于|低于|不足|超过|高于|暗于|阈值/.test(ctx);
    if (!isCompare) continue;
    if (/湿度|水分|含水|土壤/.test(ctx) && !/光照/.test(ctx)) {
      const isSoilWord = /土壤|花盆|盆栽|泥土/.test(ctx);
      if (isSoilWord || template === 'soil_alarm') {
        params.soilTh = Math.max(5, Math.min(90, num));
        humThFound = true;
        addHL(pm.index, pm.index + pm[0].length, 'threshold', `土壤湿度阈值 ${params.soilTh}%`);
      } else {
        params.rhLo = Math.max(5, Math.min(95, num));
        humThFound = true;
        addHL(pm.index, pm.index + pm[0].length, 'threshold', `湿度报警线 ${params.rhLo}%`);
      }
    } else if (/光|暗|亮/.test(ctx)) {
      params.lightTh = Math.max(5, Math.min(95, num));
      addHL(pm.index, pm.index + pm[0].length, 'threshold', `暗光阈值 ${params.lightTh}%`);
    }
  }

  // Also support "低于30%" without % after number or "百分之三十" without %
  const noSignRe = new RegExp(`(低于|小于|暗于|低于)\\s*(${NUM_TOKEN})(?![\\d.%])`, 'g');
  let nm: RegExpExecArray | null;
  while ((nm = noSignRe.exec(text)) !== null) {
    if (/%/.test(text.slice(nm.index + nm[0].length, nm.index + nm[0].length + 2))) continue;
    const ctx = contextOf(nm.index, nm[0].length, 12);
    const num = cnToNumber(nm[2]);
    if (num === null) continue;
    if (/湿度|水分/.test(ctx) && !/%/.test(nm[0])) {
      if (template === 'soil_alarm' || /土壤|花盆/.test(ctx)) {
        if (!humThFound) { params.soilTh = num; humThFound = true; addHL(nm.index, nm.index + nm[0].length, 'threshold', `湿度阈值 ${num}%`); }
      } else if (!humThFound) {
        params.rhLo = num; humThFound = true; addHL(nm.index, nm.index + nm[0].length, 'threshold', `湿度阈值 ${num}%`);
      }
    } else if (/光|暗/.test(ctx) && params.lightTh === 30) {
      params.lightTh = Math.max(5, Math.min(95, num));
      addHL(nm.index, nm.index + nm[0].length, 'threshold', `暗光阈值 ${num}%`);
    }
  }

  // Recovery moisture ("恢复到33%")
  const recRe = /恢复(?:到|至)?\s*(\d+(?:\.\d+)?)\s*%/;
  const recM = recRe.exec(text);
  if (recM && (template === 'soil_alarm' || /湿度|土/.test(text))) {
    const recVal = parseFloat(recM[1]);
    const hyst = Math.round((recVal - params.soilTh) * 10) / 10;
    if (hyst >= 1 && hyst <= 20) {
      params.hyst = hyst;
      addHL(recM.index, recM.index + recM[0].length, 'threshold', `恢复撤防 ${recVal}%`);
    }
  }

  // Temperature threshold ("高于30度" / "超过30℃")
  const tempRe = new RegExp(`(高于|超过|大于|高于|低于|小于|<|>|过)?\\s*(${NUM_TOKEN})\\s*(?:度|°C|℃)`, 'g');
  let tempM: RegExpExecArray | null;
  while ((tempM = tempRe.exec(text)) !== null) {
    const v = cnToNumber(tempM[2]);
    if (v === null || v < -10 || v > 60) continue;
    const ctx = contextOf(tempM.index, tempM[0].length, 6);
    if (tempM[1] && /低|小|</.test(tempM[1])) {
      params.tempLo = v;
      addHL(tempM.index, tempM.index + tempM[0].length, 'threshold', `低温阈值 ${v}℃`);
    } else if (tempM[1] && /高|超|大|>|过/.test(tempM[1])) {
      params.tempHi = v;
      addHL(tempM.index, tempM.index + tempM[0].length, 'threshold', `高温阈值 ${v}℃`);
    } else if (/温度|温/.test(ctx)) {
      params.tempHi = v;
      addHL(tempM.index, tempM.index + tempM[0].length, 'threshold', `温度阈值 ${v}℃`);
    } else continue;
    tempThFound = true;
  }

  // Noise dB threshold
  const dbRe = new RegExp(`(${NUM_TOKEN})\\s*(?:分贝|db)`, 'ig');
  const dbM = dbRe.exec(text);
  if (dbM) {
    const v = cnToNumber(dbM[1]);
    if (v) {
      params.noiseDb = Math.max(35, Math.min(105, v));
      addHL(dbM.index, dbM.index + dbM[0].length, 'threshold', `噪音阈值 ${params.noiseDb}dB`);
    }
  } else if (/吵|噪音|声音大|喧哗/.test(text)) {
    params.noiseDb = 65;
  }

  let ambiguityNote: string | undefined;
  let focusMetric: HardwareSpec['focusMetric'];
  let title = TEMPLATES[template].name;

  if (template === 'pomodoro') {
    const silentHit = /静音|无声|别吵|只闪灯|不吵室友|安静提醒/.test(text);
    const noiseHit = /吵了|太吵|噪音|声音太|声音大|喧哗|吵闹/.test(text);
    params.silentFinish = silentHit || /静音番茄|静音倒计时/.test(text);
    params.noiseAlert = noiseHit;
    if (!silentHit && /宿舍/.test(text)) {
      params.silentFinish = true;
      warnings.push('提到「宿舍」场景，已默认开启「静音到点仅红灯闪」，不打扰室友；可在下方关闭。');
    }
    if (silentHit && noiseHit) {
      params.silentFinish = true;
      params.noiseAlert = true;
      ambiguityNote = '这句话里有两层意思：① 到点提醒本身要安静（不蜂鸣、只闪红灯，不吵室友）；② 环境太吵时要亮红灯提醒。我把它们拆成了下方两个独立开关，默认同时开启，可分别开关看固件实时变化。';
      const m = original.indexOf('吵了');
      if (m >= 0) addHL(m, Math.min(original.length, m + 5), 'behavior', '噪音超标红灯');
    } else if (params.silentFinish) {
      ambiguityNote = '已启用静音到点：倒计时结束时蜂鸣器保持关闭，红色 LED 按快闪提醒；静音键只影响蜂鸣，不会关闭灯光提醒。';
    }
    focusMetric = 'noise';
    title = params.silentFinish ? (params.noiseAlert ? '宿舍静音番茄钟（噪音红灯提醒）' : '宿舍静音番茄钟') : '桌面倒计时番茄钟';
  } else if (template === 'soil_alarm') {
    focusMetric = 'soil';
    title = '土壤缺水自动报警器';
    if (humThFound) params.tempHi = 30;
    warnings.push('已按「土壤湿度」匹配电容式土壤湿度探头（3.3V 供电）。如果你指的是空气相对湿度，请点下方「换用空气温湿度 DHT22」。');
    if (!/电容/.test(text)) {
      warnings.push('硬件选型建议：土壤传感选「电容式防腐蚀款」，两针电阻式探头插在土里容易电解腐蚀。');
    }
  } else if (template === 'comfort') {
    if (humThFound && !tempThFound) {
      focusMetric = 'humidity';
      params.tempLo = 0;
      params.tempHi = 50;
      title = /阳台/.test(text) ? '阳台空气低湿报警器' : '空气低湿蜂鸣报警器';
      warnings.push('「湿度低于 N%」通常指空气相对湿度，因此选用 DHT22 温湿度传感器（放在空气流通处，不可埋土）。若你想测花盆土壤湿度，可一键切换。');
    } else if (tempThFound && !humThFound) {
      focusMetric = 'temp_rh';
      params.rhLo = 5;
      params.rhHi = 95;
      title = '温度阈值报警监测仪';
    } else {
      focusMetric = 'temp_rh';
      title = '温湿度舒适度监测仪';
    }
  } else {
    focusMetric = 'lamp';
    title = '人体感应延时小夜灯';
  }

  highlights.sort((a, b) => a.start - b.start);
  // Re-filter overlaps after sort
  const cleanHL: HighlightSpan[] = [];
  for (const h of highlights) {
    if (!cleanHL.some((c) => !(h.end <= c.start || h.start >= c.end))) cleanHL.push(h);
  }

  const baseConfidence = scores[template] >= 10 ? 93 : scores[template] >= 5 ? 87 : 76;
  const confidence = Math.min(99, baseConfidence + cleanHL.length * 1.5) | 0;

  return {
    template,
    title,
    prompt: original,
    board,
    lang,
    pins: getBasePins(board),
    params,
    buzzerType: 'active',
    buzzActiveHigh: true,
    sensorKind: TEMPLATES[template].sensorKind,
    highlights: cleanHL,
    matchedLabels,
    ambiguityNote,
    warnings: [...new Set(warnings)],
    confidence,
    focusMetric,
  };
}

export function rebindSpec(spec: HardwareSpec, patch: { board?: BoardId; lang?: Lang; template?: TemplateId }): HardwareSpec {
  const next = parseHardwarePrompt(spec.prompt, {
    board: patch.board ?? spec.board,
    lang: patch.lang ?? (patch.board ? (patch.board === 'uno' ? 'arduino' : 'micropython') : spec.lang),
    templateOverride: patch.template ?? (patch.board ? spec.template : undefined),
  });
  if (patch.board && next.template === spec.template) {
    // Preserve manual parameter tweaks on board/lang switch
    return { ...spec, board: next.board, lang: next.lang, pins: next.pins };
  }
  return next;
}
