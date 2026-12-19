'use strict';

// Native PortMaster / PMJS Bootstrapper for Total Tournament Reborn (RG35XX Plus / R36S / muOS)
// Usage: /tmp/tt_pmjs/bin/node handheld-boot.cjs <PMJS_ROOT> <GAMEDIR>

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

// Capture Node v26's native globalThis.performance BEFORE pmjs-web/runtime.js touches globals
// (Node v26's built-in undici WebSocket & fetch require native performance.markResourceTiming!)
const nodeOrigPerformance = globalThis.performance;

process.on('unhandledRejection', (reason) => {
  console.warn('[tt-handheld] unhandledRejection:', reason && (reason.stack || reason.message || reason));
});

const pmjsRoot = path.resolve(process.argv[2] || '/tmp/tt_pmjs');
const gameDir = path.resolve(process.argv[3] || process.cwd());
const distDir = path.join(gameDir, 'dist');
const confDir = path.join(gameDir, 'conf');
fs.mkdirSync(confDir, { recursive: true });

const pmjsShare = path.join(pmjsRoot, 'share', 'pmjs');
const addonPath = path.join(pmjsRoot, 'lib', 'pmjs_native.node');

console.log(`[tt-handheld] booting native PMJS host...`);
console.log(`[tt-handheld] pmjsRoot=${pmjsRoot} gameDir=${gameDir}`);

if (!fs.existsSync(addonPath)) {
  throw new Error(`Missing pmjs_native.node at ${addonPath}`);
}

const native = require(addonPath);

// Initialize native SDL2 + Mali-G31 OpenGL ES + Skia + FFmpeg Audio window directly on 640x480!
const width = Number(process.env.DISPLAY_WIDTH || 640) || 640;
const height = Number(process.env.DISPLAY_HEIGHT || 480) || 480;

native.initialize({
  gameRoot: distDir,
  assetRoot: distDir,
  width,
  height,
  windowTitle: 'Total Tournament Reborn',
});

// Wire storage, filesystem & scheduling helpers exactly like PMJS's official runner/index.cjs
try {
  const storageMod = require(path.join(pmjsShare, 'runner', 'storage.cjs'));
  if (storageMod && typeof storageMod.createStorage === 'function') {
    native.storage = storageMod.createStorage(confDir);
  }
  if (storageMod && typeof storageMod.createGameFilesystem === 'function' && native.fs) {
    native.fs = storageMod.createGameFilesystem(native.fs, path.join(confDir, 'game-files'));
  }
} catch (err) {
  console.warn('[tt-handheld] optional storage.cjs not loaded:', err.message);
}

native.runtime.now = () => performance.now();
native.runtime.platform = () => ({ platform: process.platform, arch: process.arch });
native.runtime.scheduling = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  clearImmediate: globalThis.clearImmediate,
  nextTick: process.nextTick.bind(process),
};

const physicalDisplay = (native.runtime && typeof native.runtime.displaySize === 'function')
  ? native.runtime.displaySize()
  : { width, height };

globalThis.__pmjsBuiltinRequire = require;
globalThis.__pmjsNativeRuntime = true;
globalThis.__pmjsTimingConfig = { renderHz: 60, catchupMode: 'step' };
globalThis.__pmjsGameInfo = {
  title: 'Total Tournament Reborn',
  width,
  height,
  displayWidth: physicalDisplay.width || width,
  displayHeight: physicalDisplay.height || height,
};

globalThis.NativeHost = {
  runtime: native.runtime,
  render: native.render,
  plugins: native.plugins,
  mv: native.mv,
  scene: native.scene,
  images: native.images,
  assets: native.assets,
  fs: native.fs,
  storage: native.storage,
  input: native.input,
  canvas: native.canvas,
  media: native.media,
  dialog: native.dialog,
  effects: native.effects,
};

// Initial SDL event pump & input flush (matching PMJS runner/index.cjs)
if (typeof native.pollEvents === 'function') {
  native.pollEvents();
}
if (native.input && typeof native.input.snapshot === 'function') {
  native.input.snapshot();
}
if (native.input && typeof native.input.consumePressed === 'function') {
  native.input.consumePressed();
}

// Load official PMJS web/Canvas2D layer directly from pmjs_v1.squashfs in exact dependency order
const webModules = [
  'js/pmjs-core/config.js',
  'js/pmjs-core/optimizations.js',
  'js/pmjs-core/compatibility.js',
  'js/pmjs-core/methods.js',
  'js/pmjs-web/runtime.js',
  'js/pmjs-web/scheduler.js',
  'js/pmjs-web/events.js',
  'js/pmjs-web/storage.js',
  'js/pmjs-web/filesystem.js',
  'js/pmjs-web/fallback-font.js',
  'js/pmjs-web/fonts.js',
  'js/pmjs-web/object-urls.js',
  'js/pmjs-web/images.js',
  'js/pmjs-web/canvas-primitives.js',
  'js/pmjs-web/canvas.js',
  'js/pmjs-web/elements.js',
  'js/pmjs-web/video-element.js',
  'js/pmjs-web/image-element.js',
  'js/pmjs-web/document.js',
];

for (const rel of webModules) {
  const full = path.join(pmjsShare, rel);
  if (!fs.existsSync(full)) continue;
  const code = fs.readFileSync(full, 'utf8');
  vm.runInThisContext(code, { filename: full });
}

// Restore Node v26's native performance (with markResourceTiming) so WebSocket/undici NEVER crashes!
if (nodeOrigPerformance && globalThis.performance !== nodeOrigPerformance) {
  globalThis.performance = nodeOrigPerformance;
}

// Register all 3 authentic Total Tournament Reborn v3.1 fonts (Anton/Impact, Chakra Petch, IBM Plex Mono)!
if (globalThis.PMJS && globalThis.PMJS.fonts && typeof globalThis.PMJS.fonts.registerFace === 'function') {
  for (const fam of ['Impact', 'TTImpact', 'Arial Black', 'Franklin Gothic Heavy']) {
    globalThis.PMJS.fonts.registerFace(fam, 'fonts/impact.ttf', { isOverride: true, weight: 400 });
  }
  for (const fam of ['monospace', 'TTMono', 'Courier New', 'JetBrains Mono']) {
    globalThis.PMJS.fonts.registerFace(fam, 'fonts/mono.ttf', { isOverride: true, weight: 700 });
  }
  for (const fam of ['GameFont', 'sans-serif', 'Segoe UI', 'TTTech', 'Chakra Petch', 'Arial', 'Verdana', 'system-ui']) {
    globalThis.PMJS.fonts.registerFace(fam, 'fonts/gamefont.ttf', { isOverride: true, weight: 700 });
  }
}

// Polyfill CanvasRenderingContext2D.prototype.roundRect (used by renderer.ts)
const probeCanvas = document.createElement('canvas');
probeCanvas.width = 4;
probeCanvas.height = 4;
const probeCtx = probeCanvas.getContext('2d');
const ctxProto = probeCtx && Object.getPrototypeOf(probeCtx);
if (ctxProto && typeof ctxProto.roundRect !== 'function') {
  ctxProto.roundRect = function (x, y, w, h, radii) {
    let r = 0;
    if (typeof radii === 'number') r = radii;
    else if (Array.isArray(radii) && radii.length > 0) r = Number(radii[0]) || 0;
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    this.moveTo(x + r, y);
    this.lineTo(x + w - r, y);
    this.quadraticCurveTo(x + w, y, x + w, y + r);
    this.lineTo(x + w, y + h - r);
    this.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    this.lineTo(x + r, y + h);
    this.quadraticCurveTo(x, y + h, x, y + h - r);
    this.lineTo(x, y + r);
    this.quadraticCurveTo(x, y, x + r, y);
    this.closePath();
  };
}

// Guard HTMLCanvasElement / HTMLImageElement globals if any client helper references instanceof
if (typeof globalThis.HTMLCanvasElement === 'undefined') {
  globalThis.HTMLCanvasElement = probeCanvas.constructor;
}
if (typeof globalThis.HTMLImageElement === 'undefined' && typeof globalThis.Image === 'function') {
  globalThis.HTMLImageElement = globalThis.Image;
}

const { runHandheldApp } = require(path.join(gameDir, 'handheld.cjs'));

runHandheldApp({
  native,
  distDir,
  confDir,
}).catch((err) => {
  console.error('[tt-handheld] FATAL:', err && (err.stack || err.message || err));
  try {
    native.runtime.quit();
  } catch (_) {}
  process.exit(1);
});
