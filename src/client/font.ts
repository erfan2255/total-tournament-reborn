import { FontGlyph } from '../shared/assets';

export class BitmapFont {
  private glyphs: FontGlyph[];
  private image: HTMLImageElement;
  private scale = 1;
  private charSpacing = 1;
  private lineSpacing = 1;

  constructor(glyphs: FontGlyph[], image: HTMLImageElement, scale = 1) {
    this.glyphs = glyphs;
    this.image = image;
    this.scale = scale;
  }

  setPack(image: HTMLImageElement, scale: number): void {
    this.image = image;
    this.scale = scale;
  }

  private mapChar(code: number): number {
    let n = code;
    if (n >= 65408) n -= 65280;
    if (n > 848) n -= 848;
    if (n === 168) n = 197;
    if (n === 184) n = 229;
    if (n >= 97 && n <= 122) n -= 32;
    else if (n >= 192 && n <= 223) n -= 96;
    else if (n >= 224 && n <= 255) n -= 128;
    else if (n >= 154 && n <= 191) n -= 26;
    n -= 32;
    if (n < 0 || n >= this.glyphs.length) n = 0;
    return n;
  }

  getLineHeight(): number {
    const idx = this.mapChar(1062);
    return this.lineSpacing + (this.glyphs[idx]?.h ?? 10);
  }

  charWidth(ch: string): number {
    if (ch === '\n' || ch === '\r') return 0;
    const g = this.glyphs[this.mapChar(ch.charCodeAt(0))];
    return this.charSpacing + (g?.w ?? 4);
  }

  measure(text: string, start = 0, len = text.length): number {
    let w = 0;
    const end = Math.min(text.length, start + len);
    for (let i = start; i < end; i++) {
      w += this.charWidth(text[i]);
    }
    return w;
  }

  // Draws in logical coordinates (automatically scaled by this.scale on the canvas)
  draw(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    anchor = 20,
    maxLen?: number
  ): void {
    const S = this.scale;
    const len = maxLen !== undefined ? Math.min(text.length, maxLen) : text.length;
    const lh = this.getLineHeight();
    const tw = this.measure(text, 0, len);

    let dx = x;
    let dy = y + lh - this.lineSpacing;
    if ((anchor & 0x20) > 0) dy -= lh;
    if ((anchor & 0x02) > 0) dy -= lh >> 1;
    if ((anchor & 0x08) > 0) dx -= tw;
    if ((anchor & 0x01) > 0) dx -= tw >> 1;

    for (let i = 0; i < len; i++) {
      const ch = text[i];
      const g = this.glyphs[this.mapChar(ch.charCodeAt(0))];
      if (g && g.w > 0 && g.h > 0) {
        ctx.drawImage(
          this.image,
          g.x * S,
          g.y * S,
          g.w * S,
          g.h * S,
          Math.floor((dx + g.xoff) * S),
          Math.floor((dy - g.yoff - g.h) * S),
          g.w * S,
          g.h * S
        );
      }
      dx += this.charWidth(ch);
    }
  }

  wrapText(text: string, maxWidth: number): string[] {
    const out: string[] = [];
    const paragraphs = text.split(/\r\n|\r|\n/);
    for (const para of paragraphs) {
      if (para.length === 0) {
        out.push('');
        continue;
      }
      const words = para.split(' ');
      let line = '';
      for (const word of words) {
        const test = line.length > 0 ? `${line} ${word}` : word;
        if (this.measure(test) > maxWidth && line.length > 0) {
          out.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line.length > 0) out.push(line);
    }
    return out;
  }
}
