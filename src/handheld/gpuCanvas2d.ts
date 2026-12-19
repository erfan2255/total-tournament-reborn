// Ultra-Optimized Mali-G31 OpenGL ES Hardware Canvas2D Engine for PortMaster / PMJS
// Zero-allocation pools, screen-space frustum culling, LRU GPU text texture cache, and
// single-call TypedArray scene batching (`native.scene.submit`) with automatic `render.image` fallback!

export interface GpuRenderHost {
  image(
    handle: number,
    m0: number, m1: number, m2: number, m3: number, m4: number, m5: number,
    sx: number, sy: number, sw: number, sh: number,
    alpha: number,
    tint: number,
    blendMode: number
  ): void;
  quad?(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number): void;
}

export interface GpuSceneHost {
  submit?(version: number, metadata: Uint32Array, values: Float32Array, nodeCount: number): void;
  packetVersion?: number;
  schema?: {
    version: number;
    metadataStride: number;
    valueStride: number;
    maxNodes?: number;
  };
}

interface ParsedColor {
  tint: number; // 0xRRGGBB
  alpha: number; // 0..1
}

const NAMED_COLORS: Record<string, ParsedColor> = {
  transparent: { tint: 0x000000, alpha: 0 },
  black: { tint: 0x000000, alpha: 1 },
  white: { tint: 0xffffff, alpha: 1 },
  red: { tint: 0xff0000, alpha: 1 },
  lime: { tint: 0x00ff00, alpha: 1 },
  green: { tint: 0x008000, alpha: 1 },
  blue: { tint: 0x0000ff, alpha: 1 },
  yellow: { tint: 0xffff00, alpha: 1 },
  cyan: { tint: 0x00ffff, alpha: 1 },
  magenta: { tint: 0xff00ff, alpha: 1 },
  orange: { tint: 0xffa500, alpha: 1 },
  gray: { tint: 0x808080, alpha: 1 },
  grey: { tint: 0x808080, alpha: 1 },
};

const colorCache = new Map<string, ParsedColor>();

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : (n + 0.5) | 0;
}

function parseColor(raw: string): ParsedColor {
  const cached = colorCache.get(raw);
  if (cached) return cached;
  const s = raw.trim().toLowerCase();
  let res: ParsedColor = { tint: 0xffffff, alpha: 1 };

  const named = NAMED_COLORS[s];
  if (named) {
    res = named;
  } else if (s.charCodeAt(0) === 35 /* '#' */) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16) || 0;
      const g = parseInt(hex[1] + hex[1], 16) || 0;
      const b = parseInt(hex[2] + hex[2], 16) || 0;
      res = { tint: (r << 16) | (g << 8) | b, alpha: 1 };
    } else if (hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16) || 0;
      const g = parseInt(hex[1] + hex[1], 16) || 0;
      const b = parseInt(hex[2] + hex[2], 16) || 0;
      const a = (parseInt(hex[3] + hex[3], 16) || 0) / 255;
      res = { tint: (r << 16) | (g << 8) | b, alpha: a };
    } else if (hex.length === 6) {
      const n = parseInt(hex, 16);
      res = { tint: Number.isFinite(n) ? (n & 0xffffff) : 0xffffff, alpha: 1 };
    } else if (hex.length === 8) {
      const rgb = parseInt(hex.slice(0, 6), 16);
      const a = (parseInt(hex.slice(6, 8), 16) || 0) / 255;
      res = { tint: Number.isFinite(rgb) ? (rgb & 0xffffff) : 0xffffff, alpha: a };
    }
  } else if (s.startsWith('rgb')) {
    const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(s);
    if (m) {
      const r = clamp255(Number(m[1]));
      const g = clamp255(Number(m[2]));
      const b = clamp255(Number(m[3]));
      const a = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
      res = { tint: (r << 16) | (g << 8) | b, alpha: a };
    }
  }

  if (colorCache.size > 512) colorCache.clear();
  colorCache.set(raw, res);
  return res;
}

class GpuGradient {
  readonly kind: 'linear' | 'radial';
  readonly x0: number;
  readonly y0: number;
  readonly r0: number;
  readonly x1: number;
  readonly y1: number;
  readonly r1: number;
  readonly stops: { offset: number; color: string }[] = [];

  constructor(kind: 'linear' | 'radial', x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    this.kind = kind;
    this.x0 = x0;
    this.y0 = y0;
    this.r0 = r0;
    this.x1 = x1;
    this.y1 = y1;
    this.r1 = r1;
  }

  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset: Math.max(0, Math.min(1, offset)), color });
  }

  cacheKey(): string {
    let k = `${this.kind}|`;
    for (let i = 0; i < this.stops.length; i++) {
      k += `${this.stops[i].offset.toFixed(2)}:${this.stops[i].color},`;
    }
    return k;
  }
}

interface GpuState {
  m0: number; m1: number; m2: number; m3: number; m4: number; m5: number;
  fillStyle: string | GpuGradient;
  strokeStyle: string | GpuGradient;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineDashOffset: number;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: ImageSmoothingQuality;
  filter: string;
}

interface TextCacheEntry {
  canvas: HTMLCanvasElement;
  handle: number;
  w: number;
  h: number;
  padX: number;
  padY: number;
  textW: number;
  fontSize: number;
}

interface PathSegment {
  kind: 0 | 1 | 2; // 0=line, 1=arc, 2=rect
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  rx: number;
  ry: number;
  rot: number;
}

interface NativeTextureHolder {
  _nativeImage?: { handle: number; width: number; height: number };
  _nativeCanvas?: { handle: number; width?: number; height?: number };
  _pmjsPrimitiveContent?: { materialize?: () => void };
  _pmjsNativeTextureSource?: () => { handle: number; width?: number; height?: number } | null;
  _ensureNativeCanvas?: () => { handle: number; width?: number; height?: number };
  _cachedGpuHandle?: number;
  _cachedGpuW?: number;
  _cachedGpuH?: number;
  width?: number;
  height?: number;
  naturalWidth?: number;
  naturalHeight?: number;
}

function makeCanvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): { canvas: HTMLCanvasElement; handle: number } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g);
  const holder = c as unknown as NativeTextureHolder;
  if (holder._pmjsPrimitiveContent && typeof holder._pmjsPrimitiveContent.materialize === 'function') {
    holder._pmjsPrimitiveContent.materialize();
  }
  const nc = holder._ensureNativeCanvas!();
  return { canvas: c, handle: nc.handle };
}

function parseFontPx(font: string): number {
  const m = /(\d+(?:\.\d+)?)px/i.exec(font);
  return m ? Math.max(6, Math.round(Number(m[1]))) : 12;
}

function blendModeFromOp(op: GlobalCompositeOperation): number {
  if (op === 'lighter') return 1;
  if (op === 'multiply') return 2;
  if (op === 'screen') return 3;
  return 0;
}

// PMJS Scene Packet v30 constants (verified against PortsMaster/pmjs/src/scene_packet.hpp)
const SCENE_PACKET_VERSION = 30;
const SCENE_META_STRIDE = 7;
const SCENE_VAL_STRIDE = 41;
const SCENE_MAX_BATCH = 4096;
const SCENE_NO_PARENT = 0xffffffff;
const SCENE_NODE_SPRITE = 1;
const FLAG_NEAREST_SAMPLING = 1 << 3;
const FLAG_PREPARED_WORLD_STATE = 1 << 19;

export class GpuCanvas2D {
  readonly canvas: { width: number; height: number };
  private readonly screenW: number;
  private readonly screenH: number;
  private render: GpuRenderHost;
  private scene: GpuSceneHost | null;
  private useSceneBatch: boolean;

  // Pre-allocated single-call scene batch buffers (ZERO per-frame allocation!)
  private metaBuf: Uint32Array | null = null;
  private valBuf: Float32Array | null = null;
  private batchCount = 0;

  // Persistent GPU helper textures (2x2 white pixel, 64x64 filled circle, 64x64 hollow ring)
  private whiteTex: { canvas: HTMLCanvasElement; handle: number };
  private circleTex: { canvas: HTMLCanvasElement; handle: number };
  private ringTex: { canvas: HTMLCanvasElement; handle: number };

  // Scratch Skia context strictly for measureText (never uploaded!)
  private measureCtx: CanvasRenderingContext2D;
  private measureCache = new Map<string, number>();

  // LRU GPU Texture Caches for text strings & gradients
  private textCache = new Map<string, TextCacheEntry>();
  private gradCache = new Map<string, { canvas: HTMLCanvasElement; handle: number; w: number; h: number }>();
  private pendingRelease: number[] = [];

  // Active 2D affine matrix [m0 m2 m4; m1 m3 m5]
  private m0 = 1;
  private m1 = 0;
  private m2 = 0;
  private m3 = 1;
  private m4 = 0;
  private m5 = 0;

  fillStyle: string | GpuGradient = '#000000';
  strokeStyle: string | GpuGradient = '#000000';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  lineDashOffset = 0;
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  font = 'bold 12px sans-serif';
  textAlign: CanvasTextAlign = 'left';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  imageSmoothingEnabled = true;
  imageSmoothingQuality: ImageSmoothingQuality = 'low';
  filter = 'none';

  // Zero-allocation state stack pool
  private statePool: GpuState[] = [];
  private stackTop = 0;

  // Zero-allocation path segment pool
  private pathPool: PathSegment[] = [];
  private segCount = 0;
  private curX = 0;
  private curY = 0;
  private startX = 0;
  private startY = 0;
  private hasCur = false;

  // Reusable return object for measureText (avoids allocating `{ width }` on every call)
  private readonly measureOut = { width: 0 };

  // Diagnostics counters
  lastFrameSprites = 0;
  lastFrameCulled = 0;
  private frameSprites = 0;
  private frameCulled = 0;

  constructor(render: GpuRenderHost, width: number, height: number, scene?: GpuSceneHost | null) {
    this.render = render;
    this.scene = scene ?? null;
    this.screenW = width;
    this.screenH = height;
    this.canvas = { width, height };

    // Enable single-call TypedArray scene batching ONLY if runtime matches exact v30 schema!
    const schema = this.scene?.schema;
    this.useSceneBatch = Boolean(
      this.scene &&
      typeof this.scene.submit === 'function' &&
      schema &&
      schema.version === SCENE_PACKET_VERSION &&
      schema.metadataStride === SCENE_META_STRIDE &&
      schema.valueStride === SCENE_VAL_STRIDE
    );
    if (this.useSceneBatch) {
      this.metaBuf = new Uint32Array(SCENE_MAX_BATCH * SCENE_META_STRIDE);
      this.valBuf = new Float32Array(SCENE_MAX_BATCH * SCENE_VAL_STRIDE);
    }

    // Pre-allocate state & path pools so gameplay runs with ZERO GC churn
    for (let i = 0; i < 48; i++) {
      this.statePool.push({
        m0: 1, m1: 0, m2: 0, m3: 1, m4: 0, m5: 0,
        fillStyle: '#000000', strokeStyle: '#000000',
        lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', lineDashOffset: 0,
        globalAlpha: 1, globalCompositeOperation: 'source-over',
        font: 'bold 12px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
        imageSmoothingEnabled: true, imageSmoothingQuality: 'low', filter: 'none',
      });
    }
    for (let i = 0; i < 128; i++) {
      this.pathPool.push({ kind: 0, x0: 0, y0: 0, x1: 0, y1: 0, rx: 0, ry: 0, rot: 0 });
    }

    this.whiteTex = makeCanvasTex(2, 2, (g) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 2, 2);
    });
    this.circleTex = makeCanvasTex(64, 64, (g) => {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(32, 32, 30, 0, Math.PI * 2);
      g.fill();
    });
    this.ringTex = makeCanvasTex(64, 64, (g) => {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(32, 32, 28, 0, Math.PI * 2);
      g.stroke();
    });

    const mc = document.createElement('canvas');
    mc.width = 4;
    mc.height = 4;
    this.measureCtx = mc.getContext('2d')!;
  }

  get isBatching(): boolean {
    return this.useSceneBatch;
  }

  beginFrame(): void {
    this.batchCount = 0;
    this.frameSprites = 0;
    this.frameCulled = 0;
    this.flushReleasedTextures();
  }

  flushScene(): void {
    this.lastFrameSprites = this.frameSprites;
    this.lastFrameCulled = this.frameCulled;
    if (!this.useSceneBatch || this.batchCount === 0 || !this.scene?.submit || !this.metaBuf || !this.valBuf) {
      this.batchCount = 0;
      return;
    }
    try {
      this.scene.submit(SCENE_PACKET_VERSION, this.metaBuf, this.valBuf, this.batchCount);
    } catch {
      // If any PMJS build rejects the batch packet, replay this frame via render.image and disable batching permanently
      this.useSceneBatch = false;
      for (let i = 0; i < this.batchCount; i++) {
        const mo = i * SCENE_META_STRIDE;
        const vo = i * SCENE_VAL_STRIDE;
        this.render.image(
          this.metaBuf[mo + 2],
          this.valBuf[vo], this.valBuf[vo + 1], this.valBuf[vo + 2],
          this.valBuf[vo + 3], this.valBuf[vo + 4], this.valBuf[vo + 5],
          this.valBuf[vo + 9], this.valBuf[vo + 10], this.valBuf[vo + 11], this.valBuf[vo + 12],
          this.valBuf[vo + 6],
          this.metaBuf[mo + 3],
          this.metaBuf[mo + 4]
        );
      }
    }
    this.batchCount = 0;
  }

  save(): void {
    let s = this.statePool[this.stackTop];
    if (!s) {
      s = {
        m0: 1, m1: 0, m2: 0, m3: 1, m4: 0, m5: 0,
        fillStyle: '#000000', strokeStyle: '#000000',
        lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', lineDashOffset: 0,
        globalAlpha: 1, globalCompositeOperation: 'source-over',
        font: 'bold 12px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
        imageSmoothingEnabled: true, imageSmoothingQuality: 'low', filter: 'none',
      };
      this.statePool.push(s);
    }
    s.m0 = this.m0; s.m1 = this.m1; s.m2 = this.m2; s.m3 = this.m3; s.m4 = this.m4; s.m5 = this.m5;
    s.fillStyle = this.fillStyle;
    s.strokeStyle = this.strokeStyle;
    s.lineWidth = this.lineWidth;
    s.lineCap = this.lineCap;
    s.lineJoin = this.lineJoin;
    s.lineDashOffset = this.lineDashOffset;
    s.globalAlpha = this.globalAlpha;
    s.globalCompositeOperation = this.globalCompositeOperation;
    s.font = this.font;
    s.textAlign = this.textAlign;
    s.textBaseline = this.textBaseline;
    s.imageSmoothingEnabled = this.imageSmoothingEnabled;
    s.imageSmoothingQuality = this.imageSmoothingQuality;
    s.filter = this.filter;
    this.stackTop++;
  }

  restore(): void {
    if (this.stackTop <= 0) return;
    this.stackTop--;
    const s = this.statePool[this.stackTop];
    this.m0 = s.m0; this.m1 = s.m1; this.m2 = s.m2; this.m3 = s.m3; this.m4 = s.m4; this.m5 = s.m5;
    this.fillStyle = s.fillStyle;
    this.strokeStyle = s.strokeStyle;
    this.lineWidth = s.lineWidth;
    this.lineCap = s.lineCap;
    this.lineJoin = s.lineJoin;
    this.lineDashOffset = s.lineDashOffset;
    this.globalAlpha = s.globalAlpha;
    this.globalCompositeOperation = s.globalCompositeOperation;
    this.font = s.font;
    this.textAlign = s.textAlign;
    this.textBaseline = s.textBaseline;
    this.imageSmoothingEnabled = s.imageSmoothingEnabled;
    this.imageSmoothingQuality = s.imageSmoothingQuality;
    this.filter = s.filter;
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.m0 = a; this.m1 = b; this.m2 = c; this.m3 = d; this.m4 = e; this.m5 = f;
  }

  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    const n0 = this.m0 * a + this.m2 * b;
    const n1 = this.m1 * a + this.m3 * b;
    const n2 = this.m0 * c + this.m2 * d;
    const n3 = this.m1 * c + this.m3 * d;
    const n4 = this.m0 * e + this.m2 * f + this.m4;
    const n5 = this.m1 * e + this.m3 * f + this.m5;
    this.m0 = n0; this.m1 = n1; this.m2 = n2; this.m3 = n3; this.m4 = n4; this.m5 = n5;
  }

  translate(x: number, y: number): void {
    this.m4 += this.m0 * x + this.m2 * y;
    this.m5 += this.m1 * x + this.m3 * y;
  }

  scale(sx: number, sy: number): void {
    this.m0 *= sx; this.m1 *= sx;
    this.m2 *= sy; this.m3 *= sy;
  }

  rotate(rad: number): void {
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const n0 = this.m0 * cos + this.m2 * sin;
    const n1 = this.m1 * cos + this.m3 * sin;
    const n2 = -this.m0 * sin + this.m2 * cos;
    const n3 = -this.m1 * sin + this.m3 * cos;
    this.m0 = n0; this.m1 = n1; this.m2 = n2; this.m3 = n3;
  }

  setLineDash(_segments: number[]): void {}
  getLineDash(): number[] { return []; }
  clip(): void {}

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): GpuGradient {
    return new GpuGradient('linear', x0, y0, 0, x1, y1, 0);
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): GpuGradient {
    return new GpuGradient('radial', x0, y0, r0, x1, y1, r1);
  }

  private emitTex(
    handle: number,
    sx: number, sy: number, sw: number, sh: number,
    dx: number, dy: number, dw: number, dh: number,
    tint: number, alpha: number
  ): void {
    let a = alpha * this.globalAlpha;
    if (a <= 0.002 || sw <= 0 || sh <= 0 || dw === 0 || dh === 0) return;
    if (a > 1) a = 1;

    if (dw < 0) { dx += dw; dw = -dw; }
    if (dh < 0) { dy += dh; dh = -dh; }

    const kx = dw / sw;
    const ky = dh / sh;
    const t0 = this.m0 * kx;
    const t1 = this.m1 * kx;
    const t2 = this.m2 * ky;
    const t3 = this.m3 * ky;
    const t4 = this.m0 * dx + this.m2 * dy + this.m4;
    const t5 = this.m1 * dx + this.m3 * dy + this.m5;

    if (!Number.isFinite(t0) || !Number.isFinite(t4) || !Number.isFinite(t5)) return;

    // Fast scalar screen-space frustum cull (zero allocation!) — drops off-screen sprites before C++/GPU
    const x1 = t0 * sw;
    const y1 = t1 * sw;
    const x2 = t2 * sh;
    const y2 = t3 * sh;
    const minX = t4 + (x1 < 0 ? x1 : 0) + (x2 < 0 ? x2 : 0);
    const maxX = t4 + (x1 > 0 ? x1 : 0) + (x2 > 0 ? x2 : 0);
    if (maxX <= 0 || minX >= this.screenW) {
      this.frameCulled++;
      return;
    }
    const minY = t5 + (y1 < 0 ? y1 : 0) + (y2 < 0 ? y2 : 0);
    const maxY = t5 + (y1 > 0 ? y1 : 0) + (y2 > 0 ? y2 : 0);
    if (maxY <= 0 || minY >= this.screenH) {
      this.frameCulled++;
      return;
    }

    const blend = blendModeFromOp(this.globalCompositeOperation);
    const cleanTint = tint & 0xffffff;
    this.frameSprites++;

    if (this.useSceneBatch && this.metaBuf && this.valBuf) {
      if (this.batchCount >= SCENE_MAX_BATCH) {
        this.flushScene();
      }
      const idx = this.batchCount++;
      const mo = idx * SCENE_META_STRIDE;
      const vo = idx * SCENE_VAL_STRIDE;
      const m = this.metaBuf;
      const v = this.valBuf;

      m[mo] = SCENE_NODE_SPRITE;
      m[mo + 1] = SCENE_NO_PARENT;
      m[mo + 2] = handle;
      m[mo + 3] = cleanTint;
      m[mo + 4] = blend;
      m[mo + 5] = this.imageSmoothingEnabled
        ? FLAG_PREPARED_WORLD_STATE
        : (FLAG_PREPARED_WORLD_STATE | FLAG_NEAREST_SAMPLING);
      m[mo + 6] = 0;

      v[vo] = t0;
      v[vo + 1] = t1;
      v[vo + 2] = t2;
      v[vo + 3] = t3;
      v[vo + 4] = t4;
      v[vo + 5] = t5;
      v[vo + 6] = a;
      v[vo + 7] = 0;
      v[vo + 8] = 0;
      v[vo + 9] = sx;
      v[vo + 10] = sy;
      v[vo + 11] = sw;
      v[vo + 12] = sh;
      v[vo + 13] = sw;
      v[vo + 14] = sh;
      return;
    }

    this.render.image(handle, t0, t1, t2, t3, t4, t5, sx, sy, sw, sh, a, cleanTint, blend);
  }

  private getGradientTex(grad: GpuGradient): { handle: number; w: number; h: number } {
    const key = grad.cacheKey();
    const hit = this.gradCache.get(key);
    if (hit) return hit;

    let entry: { canvas: HTMLCanvasElement; handle: number; w: number; h: number };
    if (grad.kind === 'radial') {
      const sz = 48;
      const t = makeCanvasTex(sz, sz, (g) => {
        const rg = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
        for (const st of grad.stops) rg.addColorStop(st.offset, st.color);
        g.fillStyle = rg;
        g.fillRect(0, 0, sz, sz);
      });
      entry = { ...t, w: sz, h: sz };
    } else {
      const dx = Math.abs(grad.x1 - grad.x0);
      const dy = Math.abs(grad.y1 - grad.y0);
      const horiz = dx > dy;
      const w = horiz ? 64 : 2;
      const h = horiz ? 2 : 64;
      const t = makeCanvasTex(w, h, (g) => {
        const lg = horiz
          ? g.createLinearGradient(grad.x1 >= grad.x0 ? 0 : w, 0, grad.x1 >= grad.x0 ? w : 0, 0)
          : g.createLinearGradient(0, grad.y1 >= grad.y0 ? 0 : h, 0, grad.y1 >= grad.y0 ? h : 0);
        for (const st of grad.stops) lg.addColorStop(st.offset, st.color);
        g.fillStyle = lg;
        g.fillRect(0, 0, w, h);
      });
      entry = { ...t, w, h };
    }

    if (this.gradCache.size >= 64) {
      const oldestKey = this.gradCache.keys().next().value;
      if (oldestKey !== undefined) this.gradCache.delete(oldestKey);
    }
    this.gradCache.set(key, entry);
    return entry;
  }

  /** Soft vertically-feathered horizontal gradient strip for Plasma / Rocket / Tracer line strokes! */
  private getStrokeGradientTex(grad: GpuGradient): { handle: number; w: number; h: number } {
    const key = 's|' + grad.stops.map((s) => `${s.offset.toFixed(2)}:${s.color}`).join('|');
    const hit = this.gradCache.get(key);
    if (hit) return hit;

    const w = 64;
    const h = 8;
    const t = makeCanvasTex(w, h, (g) => {
      const lg = g.createLinearGradient(0, 0, w, 0);
      for (const st of grad.stops) lg.addColorStop(st.offset, st.color);
      g.fillStyle = lg;
      g.fillRect(0, 0, w, h);
      // Feather top & bottom edges smoothly so plasma/rocket trails look glowing & organic instead of blocky bars
      g.globalCompositeOperation = 'destination-in';
      const vg = g.createLinearGradient(0, 0, 0, h);
      vg.addColorStop(0, 'rgba(255,255,255,0)');
      vg.addColorStop(0.28, 'rgba(255,255,255,1)');
      vg.addColorStop(0.72, 'rgba(255,255,255,1)');
      vg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = vg;
      g.fillRect(0, 0, w, h);
    });
    const entry = { ...t, w, h };
    if (this.gradCache.size >= 64) {
      const oldestKey = this.gradCache.keys().next().value;
      if (oldestKey !== undefined) this.gradCache.delete(oldestKey);
    }
    this.gradCache.set(key, entry);
    return entry;
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x, y, w, h, 0x000000, 1);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    if (w === 0 || h === 0) return;
    if (typeof this.fillStyle !== 'string') {
      const gt = this.getGradientTex(this.fillStyle);
      this.emitTex(gt.handle, 0, 0, gt.w, gt.h, x, y, w, h, 0xffffff, 1);
      return;
    }
    const col = parseColor(this.fillStyle);
    if (col.alpha <= 0.002) return;
    this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x, y, w, h, col.tint, col.alpha);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    if (w === 0 || h === 0) return;
    const col = typeof this.strokeStyle !== 'string'
      ? parseColor(this.strokeStyle.stops[0]?.color ?? '#ffffff')
      : parseColor(this.strokeStyle);
    if (col.alpha <= 0.002) return;
    const lw = this.lineWidth > 1 ? this.lineWidth : 1;
    const half = lw * 0.5;
    this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x - half, y - half, w + lw, lw, col.tint, col.alpha);
    this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x - half, y + h - half, w + lw, lw, col.tint, col.alpha);
    const innerH = h - lw;
    if (innerH > 0) {
      this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x - half, y + half, lw, innerH, col.tint, col.alpha);
      this.emitTex(this.whiteTex.handle, 0, 0, 2, 2, x + w - half, y + half, lw, innerH, col.tint, col.alpha);
    }
  }

  // Zero-allocation drawImage (no ...args rest array!)
  drawImage(
    source: unknown,
    a1?: number, a2?: number, a3?: number, a4?: number,
    a5?: number, a6?: number, a7?: number, a8?: number
  ): void {
    if (!source) return;
    const holder = source as NativeTextureHolder;
    let handle = holder._cachedGpuHandle;
    let srcW = holder._cachedGpuW || 0;
    let srcH = holder._cachedGpuH || 0;

    if (!handle) {
      if (holder._pmjsPrimitiveContent && typeof holder._pmjsPrimitiveContent.materialize === 'function') {
        holder._pmjsPrimitiveContent.materialize();
      }
      let tex = holder._nativeImage || holder._nativeCanvas || null;
      if (!tex && typeof holder._pmjsNativeTextureSource === 'function') {
        tex = holder._pmjsNativeTextureSource();
      }
      if (!tex && typeof holder._ensureNativeCanvas === 'function') {
        tex = holder._ensureNativeCanvas();
      }
      if (!tex || !tex.handle) return;
      handle = tex.handle;
      srcW = tex.width || holder.naturalWidth || holder.width || 0;
      srcH = tex.height || holder.naturalHeight || holder.height || 0;
      if (srcW <= 0 || srcH <= 0) return;
      // Cache handle + dims on immutable images/offscreen canvases for O(1) lookup every frame
      holder._cachedGpuHandle = handle;
      holder._cachedGpuW = srcW;
      holder._cachedGpuH = srcH;
    }

    let sx = 0, sy = 0, sw = srcW, sh = srcH;
    let dx = 0, dy = 0, dw = srcW, dh = srcH;
    const argc = arguments.length;
    if (argc === 3) {
      dx = a1!; dy = a2!;
    } else if (argc === 5) {
      dx = a1!; dy = a2!; dw = a3!; dh = a4!;
    } else if (argc >= 9) {
      sx = a1!; sy = a2!; sw = a3!; sh = a4!;
      dx = a5!; dy = a6!; dw = a7!; dh = a8!;
    } else {
      return;
    }

    if (sw < 0) { sx += sw; sw = -sw; }
    if (sh < 0) { sy += sh; sh = -sh; }
    if (sw <= 0 || sh <= 0 || dw === 0 || dh === 0) return;

    // Fast path when source rect is already inside bounds (true 99% of calls!)
    if (sx < 0 || sy < 0 || sx + sw > srcW || sy + sh > srcH) {
      const cL = sx > 0 ? sx : 0;
      const cT = sy > 0 ? sy : 0;
      const cR = sx + sw < srcW ? sx + sw : srcW;
      const cB = sy + sh < srcH ? sy + sh : srcH;
      if (cR <= cL || cB <= cT) return;
      const newSw = cR - cL;
      const newSh = cB - cT;
      dx += ((cL - sx) / sw) * dw;
      dy += ((cT - sy) / sh) * dh;
      dw *= newSw / sw;
      dh *= newSh / sh;
      sx = cL; sy = cT; sw = newSw; sh = newSh;
    }

    this.emitTex(handle, sx, sy, sw, sh, dx, dy, dw, dh, 0xffffff, 1);
  }

  // ==================== ZERO-ALLOC HARDWARE PATH PRIMITIVES ====================
  private pushSeg(kind: 0 | 1 | 2, x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rot: number): void {
    let seg = this.pathPool[this.segCount];
    if (!seg) {
      seg = { kind, x0, y0, x1, y1, rx, ry, rot };
      this.pathPool.push(seg);
    } else {
      seg.kind = kind; seg.x0 = x0; seg.y0 = y0; seg.x1 = x1; seg.y1 = y1;
      seg.rx = rx; seg.ry = ry; seg.rot = rot;
    }
    this.segCount++;
  }

  beginPath(): void {
    this.segCount = 0;
    this.hasCur = false;
  }

  moveTo(x: number, y: number): void {
    this.curX = x; this.curY = y;
    this.startX = x; this.startY = y;
    this.hasCur = true;
  }

  lineTo(x: number, y: number): void {
    if (!this.hasCur) { this.moveTo(x, y); return; }
    this.pushSeg(0, this.curX, this.curY, x, y, 0, 0, 0);
    this.curX = x; this.curY = y;
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    if (!this.hasCur) { this.moveTo(x, y); return; }
    const mx = 0.25 * this.curX + 0.5 * cpx + 0.25 * x;
    const my = 0.25 * this.curY + 0.5 * cpy + 0.25 * y;
    this.lineTo(mx, my);
    this.lineTo(x, y);
  }

  closePath(): void {
    if (this.hasCur && (this.curX !== this.startX || this.curY !== this.startY)) {
      this.pushSeg(0, this.curX, this.curY, this.startX, this.startY, 0, 0, 0);
      this.curX = this.startX; this.curY = this.startY;
    }
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.pushSeg(2, x, y, w, h, 0, 0, 0);
  }

  roundRect(x: number, y: number, w: number, h: number, _radii?: number | number[]): void {
    this.pushSeg(2, x, y, w, h, 0, 0, 0);
  }

  arc(x: number, y: number, r: number, _startAngle = 0, _endAngle = Math.PI * 2): void {
    if (r <= 0) return;
    this.pushSeg(1, x, y, 0, 0, r, r, 0);
  }

  ellipse(x: number, y: number, rx: number, ry: number, rot = 0, _sa = 0, _ea = Math.PI * 2): void {
    if (rx <= 0 || ry <= 0) return;
    this.pushSeg(1, x, y, 0, 0, rx, ry, rot);
  }

  fill(): void {
    const n = this.segCount;
    if (n === 0) return;
    const isGrad = typeof this.fillStyle !== 'string';
    const col = isGrad ? { tint: 0xffffff, alpha: 1 } : parseColor(this.fillStyle as string);
    if (!isGrad && col.alpha <= 0.002) return;

    let hasPoly = false;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    for (let i = 0; i < n; i++) {
      const seg = this.pathPool[i];
      if (seg.kind === 1) {
        if (isGrad) {
          const gt = this.getGradientTex(this.fillStyle as GpuGradient);
          this.drawRotatedTex(gt.handle, gt.w, gt.h, seg.x0, seg.y0, seg.rx * 2, seg.ry * 2, seg.rot, 0xffffff, 1);
        } else {
          this.drawRotatedTex(this.circleTex.handle, 64, 64, seg.x0, seg.y0, seg.rx * 2, seg.ry * 2, seg.rot, col.tint, col.alpha);
        }
      } else if (seg.kind === 2) {
        this.fillRect(seg.x0, seg.y0, seg.x1, seg.y1);
      } else {
        hasPoly = true;
        if (seg.x0 < minX) minX = seg.x0;
        if (seg.x1 < minX) minX = seg.x1;
        if (seg.y0 < minY) minY = seg.y0;
        if (seg.y1 < minY) minY = seg.y1;
        if (seg.x0 > maxX) maxX = seg.x0;
        if (seg.x1 > maxX) maxX = seg.x1;
        if (seg.y0 > maxY) maxY = seg.y0;
        if (seg.y1 > maxY) maxY = seg.y1;
      }
    }
    if (hasPoly && maxX > minX && maxY > minY) {
      this.fillRect(minX, minY, maxX - minX, maxY - minY);
    }
  }

  stroke(): void {
    const n = this.segCount;
    if (n === 0) return;
    const isGrad = typeof this.strokeStyle !== 'string';
    const col = isGrad
      ? { tint: 0xffffff, alpha: 1 }
      : parseColor(this.strokeStyle as string);
    if (!isGrad && col.alpha <= 0.002) return;
    const lw = this.lineWidth > 1 ? this.lineWidth : 1;

    for (let i = 0; i < n; i++) {
      const seg = this.pathPool[i];
      if (seg.kind === 1) {
        const ringCol = isGrad
          ? parseColor((this.strokeStyle as GpuGradient).stops[0]?.color ?? '#ffffff')
          : col;
        this.drawRotatedTex(this.ringTex.handle, 64, 64, seg.x0, seg.y0, seg.rx * 2, seg.ry * 2, seg.rot, ringCol.tint, ringCol.alpha);
      } else if (seg.kind === 2) {
        this.strokeRect(seg.x0, seg.y0, seg.x1, seg.y1);
      } else {
        const dx = seg.x1 - seg.x0;
        const dy = seg.y1 - seg.y0;
        const len = Math.hypot(dx, dy);
        if (len < 0.01) continue;
        let ang = Math.atan2(dy, dx);
        if (isGrad) {
          const grad = this.strokeStyle as GpuGradient;
          const gt = this.getStrokeGradientTex(grad);
          // Align gradient offset 0->1 cleanly with the segment direction!
          const gdx = grad.x1 - grad.x0;
          const gdy = grad.y1 - grad.y0;
          if (dx * gdx + dy * gdy < 0) ang += Math.PI;
          this.drawRotatedTex(gt.handle, gt.w, gt.h, (seg.x0 + seg.x1) * 0.5, (seg.y0 + seg.y1) * 0.5, len, lw * 1.45, ang, 0xffffff, 1);
        } else {
          this.drawRotatedTex(this.whiteTex.handle, 2, 2, (seg.x0 + seg.x1) * 0.5, (seg.y0 + seg.y1) * 0.5, len, lw, ang, col.tint, col.alpha);
        }
      }
    }
  }

  private drawRotatedTex(
    handle: number, tw: number, th: number,
    cx: number, cy: number, dw: number, dh: number,
    rot: number, tint: number, alpha: number
  ): void {
    if (rot === 0) {
      this.emitTex(handle, 0, 0, tw, th, cx - dw * 0.5, cy - dh * 0.5, dw, dh, tint, alpha);
      return;
    }
    const om0 = this.m0, om1 = this.m1, om2 = this.m2, om3 = this.m3, om4 = this.m4, om5 = this.m5;
    this.translate(cx, cy);
    this.rotate(rot);
    this.emitTex(handle, 0, 0, tw, th, -dw * 0.5, -dh * 0.5, dw, dh, tint, alpha);
    this.m0 = om0; this.m1 = om1; this.m2 = om2; this.m3 = om3; this.m4 = om4; this.m5 = om5;
  }

  // ==================== LRU GPU TEXT TEXTURE CACHE ====================
  measureText(text: string): { width: number } {
    const str = String(text);
    const key = `${this.font}|${str}`;
    let w = this.measureCache.get(key);
    if (w === undefined) {
      this.measureCtx.font = this.font;
      w = this.measureCtx.measureText(str).width;
      if (this.measureCache.size > 512) this.measureCache.clear();
      this.measureCache.set(key, w);
    }
    this.measureOut.width = w;
    return this.measureOut;
  }

  private drawTextInternal(text: string, x: number, y: number, isStroke: boolean, maxWidth?: number): void {
    const str = String(text);
    if (!str) return;

    const styleStr = String(isStroke ? this.strokeStyle : this.fillStyle);
    const fontSize = parseFontPx(this.font);
    const scaleHint = Math.max(0.25, Math.min(2, Math.hypot(this.m0, this.m1)));
    const effectivePx = Math.max(8, Math.min(48, Math.round(fontSize * scaleHint)));
    const bakeScale = effectivePx / fontSize;
    const sw = isStroke ? Math.max(1, Math.round(this.lineWidth * bakeScale)) : 0;

    const fontLower = this.font.toLowerCase();
    const famTag = fontLower.includes('impact') || fontLower.includes('arial black')
      ? 'I'
      : fontLower.includes('mono') || fontLower.includes('courier')
        ? 'M'
        : 'S';
    const isBold = fontLower.includes('bold') || fontLower.includes('700') || fontLower.includes('800') || fontLower.includes('900');

    const key = `${effectivePx}|${famTag}|${isBold ? 1 : 0}|${styleStr}|${isStroke ? 'S' + sw : 'F'}|${str}`;
    let entry = this.textCache.get(key);
    if (entry) {
      this.textCache.delete(key);
      this.textCache.set(key, entry);
    } else {
      const famCss = famTag === 'I'
        ? 'Impact, sans-serif'
        : famTag === 'M'
          ? 'monospace, sans-serif'
          : 'sans-serif';
      const bakedFont = `${famTag === 'I' ? '' : isBold ? 'bold ' : ''}${effectivePx}px ${famCss}`;
      this.measureCtx.font = bakedFont;
      const measuredW = Math.ceil(this.measureCtx.measureText(str).width);
      const padX = Math.max(3, sw + 2);
      const padY = Math.max(3, Math.ceil(effectivePx * 0.35) + sw);
      const cw = Math.max(4, Math.min(1024, measuredW + padX * 2));
      const ch = Math.max(4, Math.min(128, effectivePx + padY * 2));

      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const g = c.getContext('2d')!;
      g.font = bakedFont;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      if (isStroke) {
        g.strokeStyle = styleStr;
        g.lineWidth = sw;
        g.lineJoin = 'round';
        g.strokeText(str, padX, ch * 0.5);
      } else {
        g.fillStyle = styleStr;
        g.fillText(str, padX, ch * 0.5);
      }
      const tHolder = c as unknown as NativeTextureHolder;
      if (tHolder._pmjsPrimitiveContent && typeof tHolder._pmjsPrimitiveContent.materialize === 'function') {
        tHolder._pmjsPrimitiveContent.materialize();
      }
      const nc = tHolder._ensureNativeCanvas!();
      entry = {
        canvas: c,
        handle: nc.handle,
        w: cw,
        h: ch,
        padX,
        padY,
        textW: measuredW,
        fontSize: effectivePx,
      };

      if (this.textCache.size >= 256) {
        const oldestKey = this.textCache.keys().next().value;
        if (oldestKey !== undefined) {
          const old = this.textCache.get(oldestKey);
          this.textCache.delete(oldestKey);
          if (old) this.pendingRelease.push(old.handle);
        }
      }
      this.textCache.set(key, entry);
    }

    const inv = 1 / bakeScale;
    let drawW = entry.w * inv;
    const drawH = entry.h * inv;
    const logicalTextW = entry.textW * inv;
    const padXLog = entry.padX * inv;

    if (maxWidth !== undefined && maxWidth > 0 && logicalTextW > maxWidth) {
      drawW *= maxWidth / logicalTextW;
    }

    let dx = x - padXLog;
    if (this.textAlign === 'center') dx = x - drawW * 0.5;
    else if (this.textAlign === 'right' || this.textAlign === 'end') dx = x - logicalTextW - padXLog;

    let dy = y - drawH * 0.5;
    if (this.textBaseline === 'top' || this.textBaseline === 'hanging') dy = y - (drawH - fontSize) * 0.5;
    else if (this.textBaseline === 'bottom' || this.textBaseline === 'ideographic') dy = y - drawH + (drawH - fontSize) * 0.5;
    else if (this.textBaseline === 'alphabetic') dy = y - fontSize * 0.78 - (drawH - fontSize) * 0.5;

    this.emitTex(entry.handle, 0, 0, entry.w, entry.h, dx, dy, drawW, drawH, 0xffffff, 1);
  }

  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    this.drawTextInternal(text, x, y, false, maxWidth);
  }

  strokeText(text: string, x: number, y: number, maxWidth?: number): void {
    this.drawTextInternal(text, x, y, true, maxWidth);
  }

  flushReleasedTextures(): void {
    if (this.pendingRelease.length === 0) return;
    const nh = (globalThis as unknown as { NativeHost?: { canvas?: { release?: (h: number) => void } } }).NativeHost;
    if (nh?.canvas?.release) {
      for (let i = 0; i < this.pendingRelease.length; i++) {
        try { nh.canvas.release(this.pendingRelease[i]); } catch { /* ignore */ }
      }
    }
    this.pendingRelease.length = 0;
  }
}
