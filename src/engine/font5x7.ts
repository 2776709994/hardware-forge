// Classic 5x7 column-major bitmap font (compatible with Adafruit GFX glcdfont).
// Values are 5 bytes per glyph, LSB = top pixel.
export const FONT_5X7: Record<string, number[]> = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e],
  '1': [0x00, 0x42, 0x7f, 0x40, 0x00],
  '2': [0x42, 0x61, 0x51, 0x49, 0x46],
  '3': [0x21, 0x41, 0x45, 0x4b, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7f, 0x10],
  '5': [0x27, 0x45, 0x45, 0x45, 0x39],
  '6': [0x3c, 0x4a, 0x49, 0x49, 0x30],
  '7': [0x01, 0x71, 0x09, 0x05, 0x03],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36],
  '9': [0x06, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e],
  B: [0x7f, 0x49, 0x49, 0x49, 0x36],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x09, 0x09, 0x09, 0x01],
  G: [0x3e, 0x41, 0x49, 0x49, 0x7a],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00],
  J: [0x20, 0x40, 0x41, 0x3f, 0x01],
  K: [0x7f, 0x08, 0x14, 0x22, 0x41],
  L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  N: [0x7f, 0x04, 0x08, 0x10, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e],
  R: [0x7f, 0x09, 0x19, 0x29, 0x46],
  S: [0x46, 0x49, 0x49, 0x49, 0x31],
  T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f],
  V: [0x1f, 0x20, 0x40, 0x20, 0x1f],
  W: [0x3f, 0x40, 0x38, 0x40, 0x3f],
  X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07],
  Z: [0x61, 0x51, 0x49, 0x45, 0x43],
  ':': [0x00, 0x36, 0x36, 0x00, 0x00],
  '%': [0x23, 0x13, 0x08, 0x64, 0x62],
  '<': [0x08, 0x14, 0x22, 0x41, 0x00],
  '>': [0x00, 0x41, 0x22, 0x14, 0x08],
  '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '+': [0x08, 0x08, 0x3e, 0x08, 0x08],
  '/': [0x20, 0x10, 0x08, 0x04, 0x02],
  '.': [0x00, 0x60, 0x60, 0x00, 0x00],
  '!': [0x00, 0x00, 0x5f, 0x00, 0x00],
  '=': [0x14, 0x14, 0x14, 0x14, 0x14],
  '(': [0x00, 0x1c, 0x22, 0x41, 0x00],
  ')': [0x00, 0x41, 0x22, 0x1c, 0x00],
  _: [0x40, 0x40, 0x40, 0x40, 0x40],
  '#': [0x14, 0x7f, 0x14, 0x7f, 0x14],
  '?': [0x02, 0x01, 0x51, 0x09, 0x06],
};

export const OLED_W = 128;
export const OLED_H = 64;

export class MonoOLED {
  data = new Uint8Array(OLED_W * OLED_H);
  constructor(private charStride = 8) {}

  clear() {
    this.data.fill(0);
  }
  pixel(x: number, y: number, c: number) {
    x = x | 0;
    y = y | 0;
    if (x >= 0 && x < OLED_W && y >= 0 && y < OLED_H) this.data[y * OLED_W + x] = c ? 1 : 0;
  }
  fillRect(x: number, y: number, w: number, h: number, c: number) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) this.pixel(xx, yy, c);
    }
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let xx = x; xx < x + w; xx++) { this.pixel(xx, y, c); this.pixel(xx, y + h - 1, c); }
    for (let yy = y; yy < y + h; yy++) { this.pixel(x, yy, c); this.pixel(x + w - 1, yy, c); }
  }
  hline(x: number, y: number, w: number, c: number) {
    for (let xx = x; xx < x + w; xx++) this.pixel(xx, y, c);
  }
  text(str: string, x: number, y: number, c: number) {
    let cx = x;
    for (const rawCh of str) {
      if (cx > OLED_W - 5) break;
      const ch = rawCh.toUpperCase();
      const glyph = FONT_5X7[ch] || FONT_5X7['?'];
      for (let col = 0; col < 5; col++) {
        const bits = glyph[col];
        for (let row = 0; row < 7; row++) {
          if (bits & (1 << row)) this.pixel(cx + col, y + row, c);
        }
      }
      cx += this.charStride;
    }
  }

  drawLayout(lines: [string, string, string, string], progress: number, alertHighlight: boolean) {
    this.clear();
    // Top 16px = physical yellow band: lit yellow background + black text
    this.fillRect(0, 0, 128, 15, 1);
    const clean = (s: string, max: number) => s.toUpperCase().slice(0, max);
    const l0 = clean(lines[0], 15);
    const l1 = clean(lines[1], 15);
    const l2 = clean(lines[2], 15);
    const l3 = clean(lines[3], 15);
    const cx = (s: string) => Math.max(2, Math.floor((128 - s.length * this.charStride) / 2));
    this.text(l0, cx(l0), 4, 0);

    // Hero line: inverted blue band on alert or normal bold framing
    if (alertHighlight) {
      this.fillRect(0, 18, 128, 12, 1);
      this.text(l1, cx(l1), 20, 0);
    } else {
      this.text(l1, cx(l1), 20, 1);
    }
    this.hline(0, 33, 128, 1);
    this.text(l2, 2, 38, 1);
    this.text(l3, 2, 49, 1);
    this.rect(0, 59, 128, 5, 1);
    const pw = Math.max(0, Math.min(126, Math.round(progress * 126)));
    if (pw > 0) this.fillRect(1, 60, pw, 3, 1);
  }
}

// Build an 8x8 row-major font hex table for MicroPython's FrameBuffer.text (ASCII 32..90).
// Lowercase ASCII (97..122) maps to uppercase glyphs so text() never renders garbage.
export function buildMpyFontHex(): string {
  const bytes: number[] = [];
  for (let code = 32; code <= 90; code++) {
    const ch = String.fromCharCode(code);
    const g = FONT_5X7[ch] || FONT_5X7['?'];
    for (let row = 0; row < 8; row++) {
      let rowByte = 0;
      for (let col = 0; col < 5; col++) {
        if (row < 7 && (g[col] & (1 << row))) rowByte |= 1 << (7 - col);
      }
      bytes.push(rowByte);
    }
  }
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  // Pad lower-case range 91..122 with space glyph (8 zero bytes) except map lowercase via uppercase wrapper
  return hex;
}

export function renderOledToCanvas(canvas: HTMLCanvasElement, lines: [string, string, string, string], progress: number, alertHighlight: boolean, lang: 'micropython' | 'arduino') {
  const stride = lang === 'micropython' ? 8 : 6;
  const fb = new MonoOLED(stride);
  fb.drawLayout(lines, progress, alertHighlight);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  for (let y = 0; y < OLED_H; y++) {
    for (let x = 0; x < OLED_W; x++) {
      if (fb.data[y * OLED_W + x]) {
        ctx.fillStyle = y < 16 ? '#ffc847' : '#63d2ff';
      } else {
        ctx.fillStyle = y < 16 ? '#151208' : '#050d16';
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
}
