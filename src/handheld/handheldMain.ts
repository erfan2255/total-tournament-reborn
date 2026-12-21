// Total Tournament Reborn (Ver 3.2) — Native PortMaster / PMJS Handheld Edition (RG35XX Plus / R36S / muOS)
// 100% Mali-G31 Hardware OpenGL ES 3.2 GPU + Authentic v3.2 Industrial Comic UI + Cross-Play Multiplayer!

import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as nodeSetTimeout, setImmediate as nodeSetImmediate } from 'node:timers';
import { parseGameDataAssets, loadLevelData, LevelData } from '../shared/assets';
import { GameEngine } from '../shared/engine';
import {
  AIRDROP_MODES,
  AIRDROP_MODE_NAMES,
  ARENA_NAMES,
  AirdropMode,
  BOT_DIFF_NAMES,
  BotDifficulty,
  DEFAULT_MATCH_CONFIG,
  GAME_TICK_MS,
  GameMode,
  GameSnapshot,
  LobbyFaction,
  MODE_NAMES,
  MUTATOR_NAMES,
  MatchConfig,
  Mutator,
  PlayerInput,
  RoomState,
  RoomSummary,
  TOTAL_MODES,
  WEAPON_LOADOUTS,
  WEAPON_LOADOUT_NAMES,
  WeaponLoadout,
  getValidMapsForMode,
  isTeamMode,
} from '../shared/types';
import { ClientAssets, SpritePack } from '../client/assetLoader';
import { LocalPredictor } from '../client/prediction';
import { GameRenderer } from '../client/renderer';
import { HandheldAudio } from './handheldAudio';
import { GpuCanvas2D, GpuRenderHost, GpuSceneHost } from './gpuCanvas2d';
import {
  GlobalServerEntry,
  HandheldNetClient,
  fetchGlobalServers,
  generateHandheldCid,
  generateRandomCallsign,
  reportHandheldPresence,
} from './handheldNet';

// 4:3 native handheld resolution (RG35XX Plus / R36S = 640x480)
const SCREEN_W = 640;
const SCREEN_H = 480;
const DEATH_CAM_DELAY_MS = 1200;

type CameraZoomPreset = 'close' | 'balanced' | 'wide';
const CAMERA_ZOOM_PRESETS: CameraZoomPreset[] = ['close', 'balanced', 'wide'];

interface NativeGamepadSnap {
  connected: boolean;
  buttonsDown: number[];
  buttonsPressed: number[];
  axes: number[];
}

interface NativeInputSnap {
  keysDown: number[];
  keysPressed: number[];
  gamepads: NativeGamepadSnap[];
}

interface NativeImageObj {
  handle: number;
  width: number;
  height: number;
}

export interface PmjsNativeHost {
  pollEvents(): boolean;
  beginFrame(): void;
  renderFrame(): void;
  swapFrame(): void;
  runtime: {
    quit(): void;
    monotonicNow(): number;
    setWindowTitle?(t: string): void;
  };
  render: GpuRenderHost & {
    setClearColor?(r: number, g: number, b: number, a: number): void;
    clearScene?(r: number, g: number, b: number, a: number): void;
    setPresentationOverlay(canvasHandle: number, x: number, y: number, w: number, h: number, opacity: number): void;
  };
  scene?: GpuSceneHost;
  images: {
    load(relPath: string, retainPixels?: boolean): NativeImageObj;
  };
  input: {
    snapshot(): NativeInputSnap;
    consumePressed(): void;
  };
  media: {
    loadAudio(relPath: string, opts?: Record<string, unknown>): { handle: number; duration: number };
    playAudio(handle: number, loop: boolean, offsetSec: number): boolean;
    stopAudio(handle: number): boolean;
    setAudioParameters(handle: number, volume: number, pitch: number, pan: number): boolean;
    releaseAudio?(handle: number): void;
  };
}

interface HandheldProfile {
  cid: string;
  callsign: string;
  faction: 'soldier' | 'mutant';
  hdMode: boolean;
  fpsCap: 60 | 30 | 13;
  enhancedFx: boolean;
  bloodMode: 'bloody' | 'classic' | 'off';
  showRadar: boolean;
  cameraZoom: CameraZoomPreset;
  swapFireButtons: boolean; // false: A=Fire, B=SwitchWpn, Y=Frag | true: B=Fire, A=SwitchWpn, Y=Frag
  sfxVol: number;
  musVol: number;
  annVol: number;
  lanIp: [number, number, number, number];
  lanPort: number;
  totalFrags: number;
  totalWins: number;
  bestStreak: number;
  spConfig?: Partial<MatchConfig>;
}

const DATA_NAMES = [
  'ca', 'cc', 'ccs', 'cf', 'cu2',
  'll', 'mua', 'obj0', 'wlg', 'wpn',
  'text', 'text1', 'text2', 'text3', 'text4',
];

const IMG_NAMES = [
  'bg0', 'bg1', 'bg2', 'bg3', 'curs', 'erou', 'f1', 'f2', 'fnt',
  'l0', 'l1', 'l2', 'l3', 'ld', 'li1', 'li2', 'lz', 'or',
  's0', 's1', 'ico',
  'u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8',
  'airdrop_plane', 'airdrop_crate', 'frag_grenade',
  'arm_soldier_charge', 'arm_soldier_throw', 'arm_mutant_charge', 'arm_mutant_throw',
  'arm_zombie_idle', 'arm_zombie_slash', 'arm_soldier_goldsaw', 'arm_mutant_goldsaw',
  'torso_soldier_hurt', 'torso_mutant_hurt', 'arm_soldier_taunt', 'arm_mutant_taunt',
  'gib_soldier_boot', 'gib_soldier_helmet', 'gib_soldier_backpack', 'gib_soldier_ribs',
  'gib_mutant_helmet', 'gib_mutant_carrot', 'gib_mutant_ribs', 'gib_mutant_bandolier',
  'xray_soldier', 'xray_mutant',
  'jugg_helmet', 'jugg_pauldron',
  'blood_spray', 'blood_burst', 'blood_decals', 'blood_gibs',
  'fx_explosion', 'fx_muzzle', 'fx_smoke', 'fx_shield', 'fx_dust', 'fx_quad_aura', 'fx_claw_slash', 'kf_weapons',
];

const HD_WEBP_NAMES = new Set(['bg0', 'bg1', 'bg2', 'bg3', 'li1', 'li2', 'or', 'title_land']);
const MUTATORS: Mutator[] = ['classic', 'instagib', 'low_grav', 'vampire'];
const BOT_DIFFS: BotDifficulty[] = ['easy', 'normal', 'nightmare'];
const RESPAWN_DELAYS = [3, 5, 8, 10, 15] as const;
const FPS_CAPS: (60 | 30 | 13)[] = [60, 30, 13];
const SHORT_WPN = ['SAW', 'MG', 'SG', 'RL', 'PLASMA', 'RAIL', 'FRAG'];

function wrapNativeImage(nativeImg: NativeImageObj): HTMLImageElement {
  return {
    _nativeImage: nativeImg,
    width: nativeImg.width,
    height: nativeImg.height,
    naturalWidth: nativeImg.width,
    naturalHeight: nativeImg.height,
    complete: true,
    _pmjsNativeTextureSource() {
      return nativeImg;
    },
  } as unknown as HTMLImageElement;
}

function flipHorizontal(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, img.width);
  c.height = Math.max(1, img.height);
  const g = c.getContext('2d')!;
  g.save();
  g.translate(img.width, 0);
  g.scale(-1, 1);
  g.drawImage(img, 0, 0);
  g.restore();
  return c;
}

function buildPack(images: Record<string, HTMLImageElement>, scale: number): SpritePack {
  const unitSheets: (HTMLImageElement | HTMLCanvasElement)[] = [];
  for (let i = 0; i < 9; i++) {
    unitSheets[i] = images[`u${i}`];
  }
  for (let i = 0; i < 5; i++) {
    unitSheets[i + 9] = flipHorizontal(images[`u${i}`]);
  }
  return {
    scale,
    images,
    unitSheets,
    hudSheets: [images['s0'], images['s1']],
    tileSheets: [images['l0'], images['l1'], images['l2'], images['l3']],
    bgImages: [images['bg0'], images['bg1'], images['bg2'], images['bg3']],
    fontImage: images['fnt'],
  };
}

function loadProfile(confDir: string): HandheldProfile {
  const defaults: HandheldProfile = {
    cid: generateHandheldCid(),
    callsign: generateRandomCallsign(),
    faction: 'soldier',
    hdMode: true,
    fpsCap: 60,
    enhancedFx: true,
    bloodMode: 'bloody',
    showRadar: true,
    cameraZoom: 'balanced',
    swapFireButtons: false,
    sfxVol: 75,
    musVol: 45,
    annVol: 85,
    lanIp: [192, 168, 1, 100],
    lanPort: 3000,
    totalFrags: 0,
    totalWins: 0,
    bestStreak: 0,
  };
  try {
    const p = path.join(confDir, 'profile.json');
    if (!fs.existsSync(p)) {
      saveProfile(confDir, defaults);
      return defaults;
    }
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<HandheldProfile>;
    const merged: HandheldProfile = { ...defaults, ...parsed };
    let needsSave = false;
    if (!merged.cid || typeof merged.cid !== 'string' || merged.cid.length < 8) {
      merged.cid = generateHandheldCid();
      needsSave = true;
    }
    if (!merged.callsign || merged.callsign === 'PLAYER') {
      merged.callsign = generateRandomCallsign();
      needsSave = true;
    }
    if (!Array.isArray(merged.lanIp) || merged.lanIp.length !== 4) {
      merged.lanIp = [192, 168, 1, 100];
      needsSave = true;
    }
    if (needsSave) saveProfile(confDir, merged);
    return merged;
  } catch {
    return defaults;
  }
}

function saveProfile(confDir: string, prof: HandheldProfile): void {
  try {
    fs.mkdirSync(confDir, { recursive: true });
    fs.writeFileSync(path.join(confDir, 'profile.json'), JSON.stringify(prof, null, 2), 'utf8');
  } catch {
    // ignore storage errors
  }
}

// Hardware-verified RG35XX Plus / muOS physical button mapping:
// btn 0 = Physical B (South), btn 1 = Physical A (East), btn 2 = Physical X (North), btn 3 = Physical Y (West)
interface PadState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  btnB: boolean; // Physical B (South = SDL 0)
  btnA: boolean; // Physical A (East  = SDL 1)
  btnX: boolean; // Physical X (North = SDL 2)
  btnY: boolean; // Physical Y (West  = SDL 3)
  l1: boolean;
  r1: boolean;
  l2: boolean;
  r2: boolean;
  select: boolean;
  start: boolean;
}

function readPadState(snap: NativeInputSnap): PadState {
  const keys = new Set(snap.keysDown || []);
  const btns = new Set<number>();
  let axX = 0;
  let axY = 0;
  for (const pad of snap.gamepads || []) {
    if (!pad || !pad.connected) continue;
    for (const b of pad.buttonsDown || []) btns.add(b);
    if (pad.axes && pad.axes.length >= 2) {
      if (Math.abs(pad.axes[0]) > Math.abs(axX)) axX = pad.axes[0];
      if (Math.abs(pad.axes[1]) > Math.abs(axY)) axY = pad.axes[1];
    }
  }
  const dead = 0.42;
  return {
    left: btns.has(14) || axX < -dead || keys.has(37) || keys.has(65),
    right: btns.has(15) || axX > dead || keys.has(39) || keys.has(68),
    up: btns.has(12) || axY < -dead || keys.has(38) || keys.has(87),
    down: btns.has(13) || axY > dead || keys.has(40) || keys.has(83),
    btnB: btns.has(0) || keys.has(8), // South = Physical B (Back in menus / Switch Wpn in combat)
    btnA: btns.has(1) || keys.has(13), // East = Physical A (Confirm in menus / Fire in combat)
    btnX: btns.has(2) || keys.has(32), // North = Physical X (Jump backup / Refresh in MP)
    btnY: btns.has(3) || keys.has(71), // West = Physical Y (Frag Grenade / Reroll callsign in MP)
    l1: btns.has(4) || keys.has(81),
    r1: btns.has(5) || keys.has(69),
    l2: btns.has(6) || keys.has(67),
    r2: btns.has(7) || keys.has(74),
    select: btns.has(8) || keys.has(9),
    start: btns.has(9) || keys.has(27) || keys.has(80),
  };
}

type HandheldScreen =
  | 'title'
  | 'sp_setup'
  | 'deploying'
  | 'mp_menu'
  | 'mp_lobby'
  | 'options'
  | 'playing'
  | 'paused'
  | 'postmatch';

export interface HandheldBootOptions {
  native: PmjsNativeHost;
  distDir: string;
  confDir: string;
  maxFrames?: number;
  onReady?: () => void;
}

export async function runHandheldApp(opts: HandheldBootOptions): Promise<void> {
  const { native, distDir, confDir } = opts;

  const gpuCtx = new GpuCanvas2D(native.render, SCREEN_W, SCREEN_H, native.scene);
  const ctx = gpuCtx as unknown as CanvasRenderingContext2D;

  if (native.render.setPresentationOverlay) {
    try { native.render.setPresentationOverlay(0, 0, 0, SCREEN_W, SCREEN_H, 0); } catch { /* ignore */ }
  }

  const beginFrame = () => {
    gpuCtx.beginFrame();
    native.beginFrame();
    if (native.render.setClearColor) native.render.setClearColor(0, 0, 0, 1);
    if (native.render.clearScene) native.render.clearScene(0, 0, 0, 1);
  };

  const endFrame = () => {
    gpuCtx.flushScene();
    native.renderFrame();
    native.swapFrame();
  };

  // ==================== AUTHENTIC V3.1 INDUSTRIAL CHROME HELPERS ====================
  const drawRivetStrip = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#050801';
    ctx.fillRect(x, y, w, h);
    const tileW = 14;
    for (let tx = x + 1; tx < x + w - 2; tx += tileW) {
      const segW = Math.min(tileW - 2, x + w - tx - 1);
      if (segW < 3) break;
      ctx.fillStyle = '#737d14';
      ctx.fillRect(tx, y + 1, segW, h - 2);
      ctx.fillStyle = '#a4b21d';
      ctx.fillRect(tx, y + 1, segW, 2);
      ctx.fillStyle = '#3c4308';
      ctx.fillRect(tx, y + h - 3, segW, 2);
      // Corner bolt rivet
      ctx.fillStyle = '#e2ec54';
      ctx.fillRect(tx + 2, y + Math.floor(h * 0.5) - 1, 2, 2);
    }
  };

  const drawRivetedFrame = (x: number, y: number, w: number, h: number, title: string, rightPill?: { text: string; color: string; bg: string }) => {
    // Deep olive-black backing
    ctx.fillStyle = 'rgba(11, 18, 4, 0.96)';
    ctx.fillRect(x, y, w, h);

    // Outer & inner industrial borders
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = '#6f7c14';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);

    // Top & bottom repeating metallic rivet strips (signature Total Tournament chrome!)
    drawRivetStrip(x + 3, y + 3, w - 6, 8);
    drawRivetStrip(x + 3, y + h - 11, w - 6, 8);

    // Crimson-red metallic header bar
    const hdrY = y + 12;
    const hdrH = 30;
    const hdrGrad = ctx.createLinearGradient(x, hdrY, x, hdrY + hdrH);
    hdrGrad.addColorStop(0, '#c81919');
    hdrGrad.addColorStop(0.5, '#9d0e0e');
    hdrGrad.addColorStop(1, '#5d0606');
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(x + 3, hdrY, w - 6, hdrH);
    ctx.fillStyle = 'rgba(255, 130, 130, 0.35)';
    ctx.fillRect(x + 3, hdrY, w - 6, 2);
    ctx.fillStyle = '#000000';
    ctx.fillRect(x + 3, hdrY + hdrH - 2, w - 6, 2);

    ctx.font = '18px Impact, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000000';
    ctx.fillText(title, x + 15, hdrY + hdrH * 0.5 + 1);
    ctx.fillStyle = '#fff5cc';
    ctx.fillText(title, x + 14, hdrY + hdrH * 0.5);

    if (rightPill) {
      const pw = Math.max(78, rightPill.text.length * 7 + 22);
      const px = x + w - pw - 10;
      const py = hdrY + 5;
      ctx.fillStyle = rightPill.bg;
      ctx.fillRect(px, py, pw, 20);
      ctx.strokeStyle = rightPill.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, py, pw, 20);
      ctx.fillStyle = rightPill.color;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(rightPill.text, px + pw * 0.5, py + 10);
    }
  };

  const drawBevelButton = (
    x: number, y: number, w: number, h: number,
    label: string, variant: 'red' | 'olive' | 'dark', selected: boolean
  ) => {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    if (variant === 'red') {
      g.addColorStop(0, selected ? '#e52424' : '#b21414');
      g.addColorStop(1, selected ? '#8f0a0a' : '#630808');
    } else if (variant === 'olive') {
      g.addColorStop(0, selected ? '#6f871a' : '#3a4b0d');
      g.addColorStop(1, selected ? '#40510b' : '#1e2905');
    } else {
      g.addColorStop(0, selected ? '#4f2020' : '#251512');
      g.addColorStop(1, selected ? '#2a0c0c' : '#120907');
    }
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    // Top bevel highlight + bottom shadow
    ctx.fillStyle = selected ? 'rgba(255, 245, 160, 0.35)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(x + 1, y + 1, w - 2, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(x + 1, y + h - 3, w - 2, 2);

    ctx.strokeStyle = selected ? '#ffe84d' : '#000000';
    ctx.lineWidth = selected ? 2.5 : 2;
    ctx.strokeRect(x, y, w, h);

    ctx.font = '16px Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const txt = selected ? `▶  ${label}  ◀` : label;
    ctx.fillStyle = '#000000';
    ctx.fillText(txt, x + w * 0.5 + 1, y + h * 0.5 + 1);
    ctx.fillStyle = selected ? '#ffffff' : '#e6f0be';
    ctx.fillText(txt, x + w * 0.5, y + h * 0.5);
  };

  const drawSelectorCell = (
    x: number, y: number, w: number, h: number,
    label: string, value: string, selected: boolean,
    iconId?: number
  ) => {
    ctx.fillStyle = selected ? 'rgba(78, 108, 18, 0.92)' : 'rgba(18, 28, 7, 0.9)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = selected ? '#ffe84d' : '#415210';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeRect(x, y, w, h);

    let textStartX = x + 8;
    if (iconId !== undefined) {
      drawHudFaceIcon(iconId, x + 5, y + Math.floor((h - 16) * 0.5), 16, 16);
      textStartX = x + 25;
    }

    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = selected ? '#ffe84d' : '#9eb868';
    ctx.fillText(label, textStartX, y + h * 0.5);

    // Recessed dark value box with crimson side arrows (matching web UI!)
    const valW = Math.min(168, Math.floor(w * 0.56));
    const vx = x + w - valW - 4;
    const vy = y + 3;
    const vh = h - 6;
    ctx.fillStyle = '#070b02';
    ctx.fillRect(vx, vy, valW, vh);
    ctx.strokeStyle = selected ? '#d4c918' : '#2a3609';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx, vy, valW, vh);

    // Left/Right crimson arrow tabs
    const arrW = 14;
    ctx.fillStyle = selected ? '#c81919' : '#6c1010';
    ctx.fillRect(vx, vy, arrW, vh);
    ctx.fillRect(vx + valW - arrW, vy, arrW, vh);
    ctx.fillStyle = '#ffe84d';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('◀', vx + arrW * 0.5, vy + vh * 0.5);
    ctx.fillText('▶', vx + valW - arrW * 0.5, vy + vh * 0.5);

    ctx.fillStyle = selected ? '#ffffff' : '#e8f5b0';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(value, vx + valW * 0.5, vy + vh * 0.5, valW - arrW * 2 - 4);
  };

  // Helper wired after assets load to draw real Soldier (19) / Mutant (20) head portraits from s0
  let drawHudFaceIcon = (_id: number, _x: number, _y: number, _w: number, _h: number) => {};

  const drawLoading = (pct: number, label: string) => {
    beginFrame();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#070b02';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawRivetedFrame(64, 126, SCREEN_W - 128, 228, 'TOTAL TOURNAMENT REBORN');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText('REBORN VER 3.2  •  BY ERFAN2255', SCREEN_W / 2, 206);

    const bx = 104;
    const by = 242;
    const bw = SCREEN_W - 208;
    const bh = 26;
    ctx.fillStyle = '#060902';
    ctx.fillRect(bx, by, bw, bh);
    const fillW = Math.max(0, Math.round((bw - 4) * (pct / 100)));
    if (fillW > 0) {
      const pg = ctx.createLinearGradient(bx, by, bx, by + bh);
      pg.addColorStop(0, '#e52424');
      pg.addColorStop(1, '#850a0a');
      ctx.fillStyle = pg;
      ctx.fillRect(bx + 2, by + 2, fillW, bh - 4);
    }
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`${label}  (${pct}%)`, SCREEN_W / 2, 298);
    endFrame();
  };

  drawLoading(4, 'INITIALIZING ARENA ENGINE...');

  // Load saved profile FIRST so we only load the active sprite pack at boot (2x faster startup!)
  const profile = loadProfile(confDir);

  // Keep CPU pixel copies for sprites drawn into offscreen caches (including bg0..bg3 for live Arena Panorama Previews!)
  const GPU_ONLY_IMGS = new Set(['or', 'li1', 'li2', 'title_land']);

  const loadClassicPack = (onStep?: () => void): SpritePack => {
    const imgs: Record<string, HTMLImageElement> = {};
    for (const name of IMG_NAMES) {
      imgs[name] = wrapNativeImage(native.images.load(`assets/img/${name}.png`, !GPU_ONLY_IMGS.has(name)));
      if (onStep) onStep();
    }
    return buildPack(imgs, 1);
  };

  const loadHdPack = (onStep?: () => void): { pack: SpritePack; scale: number } => {
    const imgs: Record<string, HTMLImageElement> = {};
    for (const name of IMG_NAMES) {
      const ext = HD_WEBP_NAMES.has(name) ? 'webp' : 'png';
      imgs[name] = wrapNativeImage(native.images.load(`assets/hd/${name}.${ext}`, !GPU_ONLY_IMGS.has(name)));
      if (onStep) onStep();
    }
    // l0.png is 128px at 1x Classic, 256px at 2x Handheld HD, 512px at 4x PC HD
    const scale = Math.max(1, Math.round((imgs['l0']?.width || 256) / 128));
    return { pack: buildPack(imgs, scale), scale };
  };

  // Only load DATA + the active graphics pack at boot (cuts SD card reads in HALF!)
  const totalSteps = DATA_NAMES.length + IMG_NAMES.length + 2;
  let loadedSteps = 0;
  let lastDrawPct = -1;
  const bump = (label: string) => {
    loadedSteps++;
    const pct = Math.min(100, Math.round((loadedSteps / totalSteps) * 100));
    if (pct - lastDrawPct >= 8 || pct === 100) {
      lastDrawPct = pct;
      drawLoading(pct, label);
    }
  };

  const dataFiles: Record<string, Uint8Array> = {};
  for (const name of DATA_NAMES) {
    const buf = fs.readFileSync(path.join(distDir, 'assets', 'data', `${name}.bin`));
    dataFiles[name] = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    bump('LOADING ARENA MAPS...');
  }

  let classicLoaded = false;
  let hdLoaded = false;
  let hdScale = 2;
  let classicPack: SpritePack;
  let hdPack: SpritePack;

  if (profile.hdMode) {
    const res = loadHdPack(() => bump('LOADING HD ARTWORK...'));
    hdPack = res.pack;
    hdScale = res.scale;
    hdLoaded = true;
    classicPack = hdPack; // Lazy-loaded only if user switches to Classic Pixel in Options!
  } else {
    classicPack = loadClassicPack(() => bump('LOADING CLASSIC SPRITES...'));
    classicLoaded = true;
    hdPack = classicPack; // Lazy-loaded only if user switches to HD Remaster in Options!
  }

  let titleBgImg: HTMLImageElement | null = null;
  try {
    titleBgImg = wrapNativeImage(native.images.load('assets/hd/title_land.webp', false));
  } catch {
    titleBgImg = hdPack.images['or'] ?? classicPack.images['or'] ?? null;
  }
  bump('PREPARING COMBAT ENGINE...');

  console.log(`[tt-handheld] ready: hdScale=${hdScale}x gpuBatch=${gpuCtx.isBatching} lazyBoot=${profile.hdMode ? 'hd' : 'classic'}`);

  const assets: ClientAssets = {
    data: parseGameDataAssets(dataFiles),
    classic: classicPack,
    hd: hdPack,
  };

  const ensurePackForMode = (wantHd: boolean) => {
    if (wantHd && !hdLoaded) {
      drawLoading(50, 'LOADING HD REMASTER PACK...');
      const res = loadHdPack();
      assets.hd = res.pack;
      hdScale = res.scale;
      hdLoaded = true;
    } else if (!wantHd && !classicLoaded) {
      drawLoading(50, 'LOADING CLASSIC PIXEL PACK...');
      assets.classic = loadClassicPack();
      classicLoaded = true;
    }
  };

  // Wire authentic Soldier (19) & Mutant (20) portrait drawer from s0!
  drawHudFaceIcon = (iconId: number, dx: number, dy: number, dw: number, dh: number) => {
    const sp = assets.data.hudSprites[iconId];
    if (!sp) return;
    const pack = hdLoaded ? assets.hd : assets.classic;
    const sheet = pack.hudSheets[sp.sheet];
    if (!sheet) return;
    const s = pack.scale;
    ctx.drawImage(sheet, sp.x * s, sp.y * s, sp.w * s, sp.h * s, dx, dy, dw, dh);
  };

  const renderer = new GameRenderer(assets);
  const predictor = new LocalPredictor(assets.data);
  const audio = new HandheldAudio(native.media);
  const syncAudioVols = () => {
    audio.sfxVolume = profile.sfxVol / 100;
    audio.musicVolume = profile.musVol / 100;
    audio.announcerVolume = profile.annVol / 100;
    audio.syncVolumes();
  };
  syncAudioVols();
  audio.playMenuMusic();

  // Cached level loader & live Arena Panorama Preview cache (reuses renderer.renderArenaPreview!)
  const levelCache = new Map<string, LevelData>();
  const getCachedLevel = (mapIdx: number, mode: GameMode): LevelData | null => {
    const key = `${mapIdx}_${mode === 3 ? 3 : 0}`;
    const hit = levelCache.get(key);
    if (hit) return hit;
    try {
      const lv = loadLevelData(assets.data, mapIdx, mode);
      levelCache.set(key, lv);
      return lv;
    } catch {
      return null;
    }
  };

  const arenaPreviewCache = new Map<number, HTMLCanvasElement>();
  const getArenaPreview = (mapIdx: number): HTMLCanvasElement | null => {
    const hit = arenaPreviewCache.get(mapIdx);
    if (hit) return hit;
    const level = getCachedLevel(mapIdx, spConfig.mode);
    if (!level) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 580;
      c.height = 72;
      renderer.renderArenaPreview(c, level, mapIdx);
      arenaPreviewCache.set(mapIdx, c);
      return c;
    } catch {
      return null;
    }
  };

  // Non-blocking anonymous presence & playtime telemetry (matches Web v3.2: unique persistent CID + 60s heartbeat!)
  let globalOnlineCount = -1;
  let presenceLastMarkMs = Date.now();
  let presenceAccumSec = 0;
  let presenceLastPingMs = 0;
  let presenceInFlight = false;
  let lastMpMode = -1;
  let lastMpMapIndex = -1;

  const consumePresenceDeltaSec = (skipCredit: boolean): number => {
    const nowWall = Date.now();
    if (!skipCredit && presenceLastMarkMs > 0) {
      presenceAccumSec += Math.max(0, (nowWall - presenceLastMarkMs) / 1000);
    }
    presenceLastMarkMs = nowWall;
    const delta = Math.max(0, Math.min(90, Math.round(presenceAccumSec)));
    presenceAccumSec = 0;
    return delta;
  };

  const reportPresence = (optsPing?: {
    matchStarted?: boolean;
    force?: boolean;
    stateOverride?: 'menu' | 'sp' | 'mp';
    modeOverride?: number;
    mapOverride?: number;
  }) => {
    if (opts.maxFrames) return; // Keep offline automated smoke tests silent & zero-pollution
    const nowWall = Date.now();
    if (!optsPing?.force && !optsPing?.matchStarted) {
      if (presenceInFlight || nowWall - presenceLastPingMs < 8000) return;
    }
    const isPausedSp = screen === 'paused' && !isMultiplayerMatch;
    const state: 'menu' | 'sp' | 'mp' =
      optsPing?.stateOverride ??
      (screen === 'playing' ? (isMultiplayerMatch ? 'mp' : 'sp') : 'menu');
    const mode =
      optsPing?.modeOverride !== undefined
        ? optsPing.modeOverride
        : state === 'sp'
          ? spConfig.mode
          : state === 'mp'
            ? lastMpMode
            : -1;
    const mapIndex =
      optsPing?.mapOverride !== undefined
        ? optsPing.mapOverride
        : state === 'sp'
          ? spConfig.mapIndex
          : state === 'mp'
            ? lastMpMapIndex
            : -1;

    const deltaSec = consumePresenceDeltaSec(isPausedSp);
    presenceInFlight = true;
    presenceLastPingMs = nowWall;
    reportHandheldPresence({
      cid: profile.cid,
      state,
      mode,
      mapIndex,
      deltaSec,
      matchStarted: optsPing?.matchStarted ? true : undefined,
    })
      .then((n) => {
        if (n >= 0) globalOnlineCount = n;
      })
      .catch(() => {})
      .finally(() => {
        presenceInFlight = false;
      });
  };

  // Match setup state (restored cleanly from profile.json so ALL settings persist across restarts!)
  const savedSp = profile.spConfig ?? {};
  const initMode =
    typeof savedSp.mode === 'number' && savedSp.mode >= 0 && savedSp.mode < TOTAL_MODES
      ? (savedSp.mode as GameMode)
      : 1;
  const initValidMaps = getValidMapsForMode(initMode);
  const initMap =
    typeof savedSp.mapIndex === 'number' && initValidMaps.includes(savedSp.mapIndex)
      ? savedSp.mapIndex
      : initValidMaps[0];
  const initPlayers =
    typeof savedSp.playerCount === 'number'
      ? Math.max(2, Math.min(32, Math.round(savedSp.playerCount)))
      : 10;
  const spConfig: MatchConfig = {
    ...DEFAULT_MATCH_CONFIG,
    ...savedSp,
    mode: initMode,
    mapIndex: initMap,
    playerCount: initPlayers,
    soldierCount: Math.max(1, Math.floor(initPlayers / 2)),
    mutantCount: Math.max(1, initPlayers - Math.floor(initPlayers / 2)),
    localIsSoldier: profile.faction === 'soldier',
  };

  // Authentic Arena Deployment splash state (matching PC's FIGHT! deploy overlay)
  let deployStartMs = 0;
  let deployDurationMs = 1050;
  let deployTip = '';
  const DEPLOY_TIPS = [
    'HOLD A / R2 WITH CHAINSAW FOR CONTINUOUS MOTOR RIP!',
    'DOUBLE-TAP UP IN MID-AIR FOR A TACTICAL DOUBLE-JUMP!',
    'PRESS Y / L2 TO COOK & THROW FRAG GRENADES AROUND COVER!',
    'HOLD SELECT ANYTIME TO INSPECT THE LIVE SCOREBOARD!',
    'SHOOT AIRDROP CRATES OR CLAIM THEM BEFORE THE ENEMY!',
    'HOLD DOWN + JUMP TO DROP QUICKLY THROUGH THIN PLATFORMS!',
  ];

  let screen = 'title' as HandheldScreen;
  let optionsReturnScreen = 'title' as HandheldScreen;
  let titleIdx = 0;
  let spIdx = 0;
  let optIdx = 0;
  let pauseIdx = 0;
  let postIdx = 0;

  // Match state (shared cleanly between Single Player & Online/LAN Multiplayer!)
  let isMultiplayerMatch = false;
  let engine = null as GameEngine | null;
  let currSnap = null as GameSnapshot | null;
  let prevSnap = null as GameSnapshot | null;
  let lastSnapMs = performance.now();
  let lastTickMs = performance.now();
  let lastAnnouncedId = 0;
  let bgTheme: 0 | 1 | 2 | 3 = 0;
  let tileTheme: 0 | 1 | 2 | 3 = 0;
  let mySlot = 0;
  let careerCommitted = false;

  // Interactive Spectate & Respawn Bar state (matching main.ts!)
  let spectateSlot = -1;
  let deathTimeMs = 0;
  let wasAlivePrev = true;

  // Multiplayer UI & Net state
  let mpTab = 0 as 0 | 1 | 2; // 0=GLOBAL SERVERS, 1=ACTIVE ARENAS, 2=HOST / LAN IP
  let mpStatus = 'disconnected' as 'disconnected' | 'connecting' | 'connected';
  let mpToast = '';
  let mpToastUntil = 0;
  let mpPingMs = -1;
  let mpGlobalServers: GlobalServerEntry[] = [];
  let mpGlobalLoading = false;
  let mpGlobalIdx = 0;
  let mpRooms: RoomSummary[] = [];
  let mpRoomIdx = 0;
  let mpHostRowIdx = 0; // 0..3 IP octets, 4=Port, 5=CONNECT LAN, 6=AI BOTS, 7=HOST ARENA ON SERVER
  let mpCurrentRoom = null as RoomState | null;
  let mpLobbyIdx = 0;
  let mpLastEdgeMask = 0;
  let mpLastEdgeSendMs = 0;
  let mpFillBots = true;

  const showMpToast = (msg: string, durMs = 3000) => {
    mpToast = msg.toUpperCase();
    mpToastUntil = performance.now() + durMs;
  };

  let mpLastSession = null as { serverUrl: string; roomCode: string; faction: LobbyFaction } | null;
  let mpReconnectAttempts = 0;
  let mpReconnectAtMs = 0;

  const net = new HandheldNetClient({
    onStatus: (s) => {
      mpStatus = s;
      if (s === 'connected') {
        mpReconnectAttempts = 0;
        mpReconnectAtMs = 0;
        if (mpLastSession) {
          const sess = mpLastSession;
          showMpToast(`REJOINING [${sess.roomCode}]...`);
          net.joinRoom(sess.roomCode, profile.callsign, sess.faction, '');
        } else {
          showMpToast('CONNECTED TO SERVER!');
          if (mpTab === 0) mpTab = 1;
        }
      } else if (s === 'disconnected' && mpLastSession && mpReconnectAttempts < 8) {
        mpReconnectAttempts++;
        mpReconnectAtMs = performance.now() + 2000;
        isMultiplayerMatch = false;
        mpCurrentRoom = null;
        screen = 'mp_menu';
        audio.playMenuMusic();
        showMpToast(`DISCONNECTED — RECONNECTING (${mpReconnectAttempts}/8)...`, 2500);
      } else if (s === 'disconnected' && isMultiplayerMatch && screen === 'playing') {
        isMultiplayerMatch = false;
        mpCurrentRoom = null;
        screen = 'mp_menu';
        audio.playMenuMusic();
        showMpToast('DISCONNECTED FROM SERVER');
      }
    },
    onRooms: (rooms) => {
      mpRooms = rooms;
      if (mpRoomIdx >= mpRooms.length) mpRoomIdx = Math.max(0, mpRooms.length - 1);
    },
    onRoomState: (room) => {
      mpCurrentRoom = room;
      const meP = room.players.find((p) => p.clientId === net.clientId);
      mpLastSession = {
        serverUrl: net.serverUrl,
        roomCode: room.code,
        faction: meP?.faction ?? profile.faction,
      };
      if (room.status === 'lobby' && (screen === 'mp_menu' || screen === 'playing' || screen === 'postmatch' || screen === 'paused')) {
        isMultiplayerMatch = false;
        screen = 'mp_lobby';
        audio.playMenuMusic();
      }
    },
    onRoomLeft: () => {
      mpLastSession = null;
      mpReconnectAttempts = 0;
      mpReconnectAtMs = 0;
      mpCurrentRoom = null;
      isMultiplayerMatch = false;
      if (screen === 'mp_lobby' || screen === 'playing' || screen === 'paused' || screen === 'postmatch') {
        screen = 'mp_menu';
        audio.playMenuMusic();
      }
    },
    onMatchStarted: (mapIndex, mode, slot) => {
      isMultiplayerMatch = true;
      lastMpMode = mode;
      lastMpMapIndex = mapIndex;
      engine = null;
      mySlot = slot;
      bgTheme = (mapIndex % 4) as 0 | 1 | 2 | 3;
      tileTheme = (mapIndex % 4) as 0 | 1 | 2 | 3;
      prevSnap = null;
      currSnap = null;
      predictor.reset(getCachedLevel(mapIndex, mode));
      mpLastEdgeMask = 0;
      mpLastEdgeSendMs = 0;
      lastSnapMs = performance.now();
      lastAnnouncedId = 0;
      careerCommitted = false;
      spectateSlot = -1;
      deathTimeMs = 0;
      wasAlivePrev = true;
      renderer.resetCamera();
      screen = 'playing';
      audio.playArenaMusic(mapIndex);
      reportPresence({ matchStarted: true, force: true, stateOverride: 'mp', modeOverride: mode, mapOverride: mapIndex });
    },
    onSnapshot: (snap, slot, ackSeq) => {
      mySlot = slot;
      prevSnap = currSnap;
      currSnap = snap;
      lastSnapMs = performance.now();
      predictor.reconcile(snap, slot, ackSeq);
      if (snap.fxEvents && snap.fxEvents.length > 0) {
        renderer.ingestFxEvents(snap.fxEvents, mySlot, profile.enhancedFx, profile.bloodMode, snap);
        audio.playFxEvents(snap.fxEvents, mySlot, snap);
      }
      if (snap.sounds && snap.sounds.length > 0) {
        audio.playSounds(snap.sounds, mySlot);
      }
      if (snap.announcements && snap.announcements.length > 0) {
        for (const ann of snap.announcements) {
          if (ann.id > lastAnnouncedId) {
            lastAnnouncedId = ann.id;
            audio.playAnnouncer(ann.text);
          }
        }
      }
      if (snap.matchOver && !careerCommitted && screen === 'playing') {
        commitMatchOutcome(snap);
      }
    },
    onChat: () => {},
    onError: (msg) => showMpToast(msg, 3500),
    onPing: (ms) => { mpPingMs = ms; },
  });

  const refreshGlobalServers = () => {
    if (mpGlobalLoading) return;
    mpGlobalLoading = true;
    showMpToast('SCANNING GLOBAL SERVERS...', 2000);
    fetchGlobalServers()
      .then((list) => {
        mpGlobalServers = list;
        if (mpGlobalIdx >= list.length) mpGlobalIdx = Math.max(0, list.length - 1);
        if (list.length === 0) showMpToast('NO PUBLIC SERVERS — USE LAN IP TAB');
      })
      .catch(() => showMpToast('OFFLINE — CHECK WI-FI OR USE LAN IP'))
      .finally(() => { mpGlobalLoading = false; });
  };

  const commitMatchOutcome = (snapNow: GameSnapshot) => {
    careerCommitted = true;
    const me = mySlot >= 0 ? snapNow.units[mySlot] : undefined;
    if (me) {
      profile.totalFrags += me.frags;
      if (me.bestStreak > profile.bestStreak) profile.bestStreak = me.bestStreak;
      const tm = isTeamMode(snapNow.mode);
      const ts = snapNow.teamScores ?? [0, 0];
      const won = tm
        ? (me.team === 0 && ts[0] >= ts[1]) || (me.team === 1 && ts[1] >= ts[0])
        : snapNow.sortedOrder[0] === mySlot;
      if (won) profile.totalWins++;
      saveProfile(confDir, profile);
      audio.playMatchEnd(won);
    }
    postIdx = 0;
    audio.stopChainsaw();
    screen = 'postmatch';
  };

  const launchSinglePlayerWithDeploy = (cfg: MatchConfig) => {
    isMultiplayerMatch = false;
    const validMaps = getValidMapsForMode(cfg.mode);
    if (!validMaps.includes(cfg.mapIndex)) cfg.mapIndex = validMaps[0];
    cfg.soldierCount = Math.max(1, Math.floor(cfg.playerCount / 2));
    cfg.mutantCount = Math.max(1, cfg.playerCount - cfg.soldierCount);
    cfg.localIsSoldier = profile.faction === 'soldier';
    profile.spConfig = { ...cfg };
    saveProfile(confDir, profile);

    bgTheme = (cfg.mapIndex % 4) as 0 | 1 | 2 | 3;
    tileTheme = (cfg.mapIndex % 4) as 0 | 1 | 2 | 3;
    engine = new GameEngine(assets.data, { ...cfg });
    mySlot = engine.localSlot;
    if (engine.units[mySlot]) engine.units[mySlot].name = profile.callsign;
    prevSnap = null;
    currSnap = engine.getSnapshot();
    lastSnapMs = performance.now();
    lastTickMs = lastSnapMs;
    lastAnnouncedId = 0;
    careerCommitted = false;
    spectateSlot = -1;
    deathTimeMs = 0;
    wasAlivePrev = true;
    renderer.resetCamera();

    // Skip deploy splash only during automated smoke tests (maxFrames)
    if (opts.maxFrames) {
      screen = 'playing';
      audio.playArenaMusic(cfg.mapIndex);
      return;
    }
    deployStartMs = performance.now();
    deployDurationMs = 1050;
    deployTip = DEPLOY_TIPS[Math.floor(Math.random() * DEPLOY_TIPS.length)];
    screen = 'deploying';
    audio.playArenaMusic(cfg.mapIndex);
    reportPresence({ matchStarted: true, force: true, stateOverride: 'sp', modeOverride: cfg.mode, mapOverride: cfg.mapIndex });
  };

  const startSinglePlayerMatch = (cfg: MatchConfig) => {
    launchSinglePlayerWithDeploy(cfg);
  };

  // ==================== SPECTATOR TARGET LOGIC ====================
  const getRankedAliveIds = (snap: GameSnapshot): number[] => {
    const alive: number[] = [];
    for (const id of snap.sortedOrder) {
      const u = snap.units[id];
      if (u && u.alive === 1) alive.push(id);
    }
    return alive;
  };

  const updateSpectateState = (snap: GameSnapshot, now: number) => {
    const me = mySlot >= 0 ? snap.units[mySlot] : undefined;
    const amDead = !me || me.alive !== 1;
    if (!amDead) {
      wasAlivePrev = true;
      deathTimeMs = 0;
      spectateSlot = -1;
      return;
    }
    if (wasAlivePrev && mySlot >= 0) {
      wasAlivePrev = false;
      deathTimeMs = now;
    }
    const aliveIds = getRankedAliveIds(snap);
    if (aliveIds.length === 0) {
      spectateSlot = -1;
      return;
    }
    if (spectateSlot < 0 || !aliveIds.includes(spectateSlot)) {
      // Auto-lock onto killer if alive, else #1 ranked fighter!
      if (me && me.lastKillerName) {
        const killer = snap.units.find((u) => u.alive === 1 && u.name.toUpperCase() === me.lastKillerName.toUpperCase());
        if (killer) {
          spectateSlot = killer.id;
          return;
        }
      }
      spectateSlot = aliveIds[0];
    }
  };

  const cycleSpectateTarget = (snap: GameSnapshot, dir: -1 | 1) => {
    const aliveIds = getRankedAliveIds(snap);
    if (aliveIds.length === 0) return;
    const cur = aliveIds.indexOf(spectateSlot);
    const next = cur < 0 ? 0 : (cur + dir + aliveIds.length) % aliveIds.length;
    spectateSlot = aliveIds[next];
    audio.playUiClick();
  };

  // ==================== EDGE-TRIGGERED INPUT HELPERS ====================
  let prevPad: PadState = {
    left: false, right: false, up: false, down: false,
    btnB: false, btnA: false, btnX: false, btnY: false,
    l1: false, r1: false, l2: false, r2: false,
    select: false, start: false,
  };
  let repeatDir = 0;
  let repeatAxis: 'v' | 'h' | '' = '';
  let nextRepeatMs = 0;

  const pressed = (pad: PadState, k: keyof PadState): boolean => pad[k] && !prevPad[k];

  const getMenuDelta = (pad: PadState, now: number): { dv: number; dh: number } => {
    let dv = 0;
    let dh = 0;
    if (pressed(pad, 'up')) { dv = -1; repeatAxis = 'v'; repeatDir = -1; nextRepeatMs = now + 260; }
    else if (pressed(pad, 'down')) { dv = 1; repeatAxis = 'v'; repeatDir = 1; nextRepeatMs = now + 260; }
    else if (pressed(pad, 'left')) { dh = -1; repeatAxis = 'h'; repeatDir = -1; nextRepeatMs = now + 240; }
    else if (pressed(pad, 'right')) { dh = 1; repeatAxis = 'h'; repeatDir = 1; nextRepeatMs = now + 240; }
    else if (now >= nextRepeatMs) {
      if (repeatAxis === 'v' && ((repeatDir < 0 && pad.up) || (repeatDir > 0 && pad.down))) {
        dv = repeatDir; nextRepeatMs = now + 100;
      } else if (repeatAxis === 'h' && ((repeatDir < 0 && pad.left) || (repeatDir > 0 && pad.right))) {
        dh = repeatDir; nextRepeatMs = now + 85;
      }
    }
    return { dv, dh };
  };

  // Single Player 2-column grid (12 settings + row 12 = FIGHT button)
  const stepConfigRow = (row: number, dir: number) => {
    audio.playUiClick();
    if (row === 0) {
      spConfig.mode = ((spConfig.mode + dir + TOTAL_MODES) % TOTAL_MODES) as GameMode;
      const valid = getValidMapsForMode(spConfig.mode);
      if (!valid.includes(spConfig.mapIndex)) spConfig.mapIndex = valid[0];
    } else if (row === 1) {
      profile.faction = profile.faction === 'soldier' ? 'mutant' : 'soldier';
      spConfig.localIsSoldier = profile.faction === 'soldier';
      saveProfile(confDir, profile);
    } else if (row === 2) {
      const valid = getValidMapsForMode(spConfig.mode);
      const cur = Math.max(0, valid.indexOf(spConfig.mapIndex));
      spConfig.mapIndex = valid[(cur + dir + valid.length) % valid.length];
    } else if (row === 3) {
      const cur = Math.max(0, MUTATORS.indexOf(spConfig.mutator ?? 'classic'));
      spConfig.mutator = MUTATORS[(cur + dir + MUTATORS.length) % MUTATORS.length];
    } else if (row === 4) {
      spConfig.playerCount = Math.max(2, Math.min(32, spConfig.playerCount + dir * 2));
    } else if (row === 5) {
      const cur = Math.max(0, WEAPON_LOADOUTS.indexOf(spConfig.weaponLoadout ?? 'all'));
      spConfig.weaponLoadout = WEAPON_LOADOUTS[(cur + dir + WEAPON_LOADOUTS.length) % WEAPON_LOADOUTS.length] as WeaponLoadout;
    } else if (row === 6) {
      if (spConfig.mode === 3) spConfig.flagLimit = Math.max(1, Math.min(20, spConfig.flagLimit + dir));
      else if (spConfig.mode === 4 || spConfig.mode === 5 || spConfig.mode === 10)
        spConfig.roundLimit = Math.max(1, Math.min(15, spConfig.roundLimit + dir));
      else spConfig.fragLimit = Math.max(5, Math.min(100, spConfig.fragLimit + dir * 5));
    } else if (row === 7) {
      const cur = Math.max(0, AIRDROP_MODES.indexOf(spConfig.airdrops ?? 'normal'));
      spConfig.airdrops = AIRDROP_MODES[(cur + dir + AIRDROP_MODES.length) % AIRDROP_MODES.length] as AirdropMode;
    } else if (row === 8) {
      spConfig.timeLimitMin = Math.max(1, Math.min(30, spConfig.timeLimitMin + dir));
    } else if (row === 9) {
      spConfig.enhancedPhysics = !(spConfig.enhancedPhysics !== false);
    } else if (row === 10) {
      const cur = Math.max(0, RESPAWN_DELAYS.indexOf((spConfig.respawnDelaySec ?? 8) as (typeof RESPAWN_DELAYS)[number]));
      spConfig.respawnDelaySec = RESPAWN_DELAYS[(cur + dir + RESPAWN_DELAYS.length) % RESPAWN_DELAYS.length];
    } else if (row === 11) {
      const cur = Math.max(0, BOT_DIFFS.indexOf(spConfig.botDifficulty ?? 'normal'));
      spConfig.botDifficulty = BOT_DIFFS[(cur + dir + BOT_DIFFS.length) % BOT_DIFFS.length];
    }
    profile.spConfig = { ...spConfig };
    saveProfile(confDir, profile);
  };

  const stepOptionRow = (row: number, dir: number) => {
    audio.playUiClick();
    if (row === 0) {
      profile.hdMode = !profile.hdMode;
      ensurePackForMode(profile.hdMode);
    } else if (row === 1) {
      const cur = Math.max(0, CAMERA_ZOOM_PRESETS.indexOf(profile.cameraZoom ?? 'balanced'));
      profile.cameraZoom = CAMERA_ZOOM_PRESETS[(cur + dir + CAMERA_ZOOM_PRESETS.length) % CAMERA_ZOOM_PRESETS.length];
    } else if (row === 2) {
      const cur = Math.max(0, FPS_CAPS.indexOf(profile.fpsCap));
      profile.fpsCap = FPS_CAPS[(cur + dir + FPS_CAPS.length) % FPS_CAPS.length];
    } else if (row === 3) profile.enhancedFx = !profile.enhancedFx;
    else if (row === 4) {
      const modes: ('bloody' | 'classic' | 'off')[] = ['bloody', 'classic', 'off'];
      const cur = Math.max(0, modes.indexOf(profile.bloodMode));
      profile.bloodMode = modes[(cur + dir + modes.length) % modes.length];
    } else if (row === 5) profile.showRadar = !profile.showRadar;
    else if (row === 6) profile.swapFireButtons = !profile.swapFireButtons;
    else if (row === 7) profile.sfxVol = Math.max(0, Math.min(100, profile.sfxVol + dir * 10));
    else if (row === 8) profile.musVol = Math.max(0, Math.min(100, profile.musVol + dir * 10));
    else if (row === 9) profile.annVol = Math.max(0, Math.min(100, profile.annVol + dir * 10));
    syncAudioVols();
    saveProfile(confDir, profile);
  };

  const getViewDims = (): { vw: number; vh: number } => {
    if (profile.cameraZoom === 'close') return { vw: 320, vh: 240 };
    if (profile.cameraZoom === 'wide') return { vw: 448, vh: 336 };
    return { vw: 368, vh: 276 };
  };

  // Aspect-preserving "cover" draw helper so widescreen (16:9) key art NEVER squishes horizontally on 4:3!
  const drawImageCover = (
    img: HTMLImageElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    anchorX = 0.5,
    anchorY = 0.5
  ) => {
    const iw = img.naturalWidth || img.width || dw;
    const ih = img.naturalHeight || img.height || dh;
    const srcAspect = iw / Math.max(1, ih);
    const dstAspect = dw / Math.max(1, dh);
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (srcAspect > dstAspect) {
      sw = Math.round(ih * dstAspect);
      sx = Math.round((iw - sw) * anchorX);
    } else if (srcAspect < dstAspect) {
      sh = Math.round(iw / dstAspect);
      sy = Math.round((ih - sh) * anchorY);
    }
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  };

  // ==================== AUTHENTIC V3.2 SCREEN RENDERERS ====================
  const drawTitleScreen = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (titleBgImg) {
      drawImageCover(titleBgImg, 0, 0, SCREEN_W, SCREEN_H, 0.5, 0.5);
    } else {
      ctx.fillStyle = '#090e04';
      ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    }

    // Subtle atmospheric bottom vignette so buttons pop razor-sharp
    const vig = ctx.createLinearGradient(0, SCREEN_H * 0.52, 0, SCREEN_H);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, SCREEN_H * 0.52, SCREEN_W, SCREEN_H * 0.48);

    // Top-right authentic Version & Career Plaque (exact v3.2 branding: BY ERFAN2255)
    const onlineTxt =
      globalOnlineCount >= 2
        ? `  •  ● ${globalOnlineCount} ONLINE`
        : globalOnlineCount === 1
          ? '  •  ● 1 PLAYING'
          : '';
    const plqW = globalOnlineCount > 0 ? 336 : 254;
    const plqX = SCREEN_W - plqW - 12;
    ctx.fillStyle = 'rgba(10, 16, 4, 0.88)';
    ctx.fillRect(plqX, 12, plqW, 56);
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(plqX, 12, plqW, 56);
    drawRivetStrip(plqX + 1, 13, plqW - 2, 6);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`REBORN VER 3.2 • BY ERFAN2255${onlineTxt}`, SCREEN_W - 20, 31);

    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#cde29a';
    ctx.fillText(`FRAGS: ${profile.totalFrags}  •  WINS: ${profile.totalWins}  •  STRK: ${profile.bestStreak}`, SCREEN_W - 20, 52);

    // Lower-left authentic stacked command buttons (matching PC Title Screen!)
    const buttons: { label: string; variant: 'red' | 'olive' | 'dark' }[] = [
      { label: 'SINGLE PLAYER', variant: 'red' },
      { label: 'MULTIPLAYER // LAN', variant: 'olive' },
      { label: 'OPTIONS', variant: 'olive' },
      { label: 'EXIT GAME', variant: 'dark' },
    ];
    for (let i = 0; i < buttons.length; i++) {
      drawBevelButton(20, 274 + i * 44, 244, 38, buttons[i].label, buttons[i].variant, i === titleIdx);
    }

    // Bottom-right Callsign & Controls plaque
    ctx.fillStyle = 'rgba(10, 16, 4, 0.86)';
    ctx.fillRect(280, 412, 344, 48);
    ctx.strokeStyle = '#6f7c14';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(280, 412, 344, 48);
    drawHudFaceIcon(profile.faction === 'mutant' ? 20 : 19, 288, 422, 26, 26);

    ctx.textAlign = 'left';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`CALLSIGN: ${profile.callsign}`, 322, 428);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#cde29a';
    ctx.fillText('A: SELECT   •   B: BACK   •   SELECT+START: QUIT', 322, 446);
  };

  const drawSpSetup = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050801';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawRivetedFrame(14, 10, SCREEN_W - 28, SCREEN_H - 20, 'SINGLE PLAYER // ARENA DEPLOYMENT');

    // Live HD Arena Panorama Preview (100% matching PC/Web!)
    const prevX = 28;
    const prevY = 60;
    const prevW = SCREEN_W - 56;
    const prevH = 74;
    const prevCanvas = getArenaPreview(spConfig.mapIndex);
    if (prevCanvas) {
      ctx.drawImage(prevCanvas, prevX, prevY, prevW, prevH);
    } else {
      ctx.fillStyle = '#111a06';
      ctx.fillRect(prevX, prevY, prevW, prevH);
    }
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 2;
    ctx.strokeRect(prevX, prevY, prevW, prevH);

    // Arena name overlay badge inside bottom-left of panorama
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(prevX + 6, prevY + prevH - 22, 240, 18);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`${spConfig.mapIndex + 1}. ${(ARENA_NAMES[spConfig.mapIndex] ?? 'ARENA').toUpperCase()}`, prevX + 12, prevY + prevH - 13);

    const limitLbl = spConfig.mode === 3 ? 'FLAGS' : spConfig.mode === 4 || spConfig.mode === 5 || spConfig.mode === 10 ? 'ROUNDS' : 'FRAGS';
    const limitVal = spConfig.mode === 3 ? spConfig.flagLimit : spConfig.mode === 4 || spConfig.mode === 5 || spConfig.mode === 10 ? spConfig.roundLimit : spConfig.fragLimit;

    // Authentic 2-column tactical grid (12 cells -> 6 rows x 2 cols)
    const cells: { label: string; value: string; icon?: number }[] = [
      { label: 'MODE', value: (MODE_NAMES[spConfig.mode]?.en ?? `MODE ${spConfig.mode}`).toUpperCase() },
      { label: 'FACTION', value: profile.faction.toUpperCase(), icon: profile.faction === 'mutant' ? 20 : 19 },
      { label: 'ARENA', value: `${spConfig.mapIndex + 1}. ${(ARENA_NAMES[spConfig.mapIndex] ?? '').toUpperCase()}` },
      { label: 'MUTATOR', value: MUTATOR_NAMES[spConfig.mutator ?? 'classic'].toUpperCase() },
      { label: 'SLOTS', value: `${spConfig.playerCount} FIGHTERS` },
      { label: 'WEAPONS', value: WEAPON_LOADOUT_NAMES[spConfig.weaponLoadout ?? 'all'].toUpperCase() },
      { label: limitLbl, value: `${limitVal}` },
      { label: 'AIRDROPS', value: AIRDROP_MODE_NAMES[spConfig.airdrops ?? 'normal'].toUpperCase() },
      { label: 'TIME', value: `${spConfig.timeLimitMin} MIN` },
      { label: 'PHYSICS', value: spConfig.enhancedPhysics !== false ? 'ENHANCED' : 'CLASSIC 2008' },
      { label: 'RESPAWN', value: `${spConfig.respawnDelaySec ?? 8} SEC` },
      { label: 'BOT SKILL', value: BOT_DIFF_NAMES[spConfig.botDifficulty ?? 'normal'].toUpperCase() },
    ];

    const colW = 286;
    const cellH = 34;
    const startY = 144;
    for (let i = 0; i < 12; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx = 28 + col * (colW + 12);
      const cy = startY + row * (cellH + 6);
      drawSelectorCell(cx, cy, colW, cellH, cells[i].label, cells[i].value, i === spIdx, cells[i].icon);
    }

    // Bottom action row: FIGHT! (index 12)
    drawBevelButton(28, 392, 392, 42, 'DEPLOY & FIGHT!', 'red', spIdx === 12);
    drawBevelButton(432, 392, 180, 42, 'BACK (B)', 'olive', false);

    ctx.fillStyle = '#a7c474';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('D-PAD: NAVIGATE / CHANGE   •   A / START: FIGHT   •   B: BACK', SCREEN_W / 2, 448);
  };

  // Authentic PC-style ARENA DEPLOYMENT splash screen!
  const drawDeploySplash = (now: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050801';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    const pct = Math.max(0, Math.min(1, (now - deployStartMs) / Math.max(1, deployDurationMs)));
    const isMut = profile.faction === 'mutant';
    drawRivetedFrame(34, 42, SCREEN_W - 68, SCREEN_H - 84, 'ARENA DEPLOYMENT');

    // Faction Portrait + Deploying Callout
    const cardX = 56;
    const cardY = 98;
    const cardW = SCREEN_W - 112;
    ctx.fillStyle = 'rgba(10, 16, 4, 0.92)';
    ctx.fillRect(cardX, cardY, cardW, 74);
    ctx.strokeStyle = isMut ? '#dc2626' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(cardX, cardY, cardW, 74);

    drawHudFaceIcon(isMut ? 20 : 19, cardX + 12, cardY + 11, 52, 52);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '20px Impact, sans-serif';
    ctx.fillStyle = isMut ? '#ff6b57' : '#60a5fa';
    ctx.fillText(isMut ? 'DEPLOYING AS MUTANT' : 'DEPLOYING AS SOLDIER', cardX + 78, cardY + 25);

    const modeName = (MODE_NAMES[spConfig.mode]?.en ?? '').toUpperCase();
    const arenaName = `${spConfig.mapIndex + 1}. ${(ARENA_NAMES[spConfig.mapIndex] ?? '').toUpperCase()}`;
    ctx.font = 'bold 11px monospace, sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`${modeName}  •  ${arenaName}`, cardX + 78, cardY + 46, cardW - 92);
    ctx.fillStyle = '#cde29a';
    ctx.font = 'bold 10px sans-serif';
    const mutTxt = MUTATOR_NAMES[spConfig.mutator ?? 'classic'].toUpperCase();
    const diffTxt = BOT_DIFF_NAMES[spConfig.botDifficulty ?? 'normal'].toUpperCase();
    ctx.fillText(
      `${spConfig.playerCount} FIGHTERS  •  ${diffTxt} AI  •  ${mutTxt}  •  ${spConfig.timeLimitMin} MIN`,
      cardX + 78,
      cardY + 62,
      cardW - 92
    );

    // Live HD Arena Panorama Preview
    const prevCanvas = getArenaPreview(spConfig.mapIndex);
    const pvY = 186;
    const pvH = 82;
    if (prevCanvas) {
      ctx.drawImage(prevCanvas, cardX, pvY, cardW, pvH);
    } else {
      ctx.fillStyle = '#111a06';
      ctx.fillRect(cardX, pvY, cardW, pvH);
    }
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 2;
    ctx.strokeRect(cardX, pvY, cardW, pvH);

    // Tactical Tip Plaque
    ctx.fillStyle = 'rgba(18, 28, 6, 0.90)';
    ctx.fillRect(cardX, 282, cardW, 38);
    ctx.strokeStyle = '#4e5f14';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cardX, 282, cardW, 38);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f5b0';
    ctx.fillText(`TIP: ${deployTip}`, SCREEN_W / 2, 301, cardW - 20);

    // Authentic Green/Gold Progress Bar
    const barY = 336;
    const barH = 26;
    ctx.fillStyle = '#070b02';
    ctx.fillRect(cardX, barY, cardW, barH);
    const fillW = Math.max(4, Math.round((cardW - 4) * pct));
    const barGrad = ctx.createLinearGradient(cardX, barY, cardX, barY + barH);
    barGrad.addColorStop(0, '#9bd61e');
    barGrad.addColorStop(1, '#4b7307');
    ctx.fillStyle = barGrad;
    ctx.fillRect(cardX + 2, barY + 2, fillW, barH - 4);
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 2;
    ctx.strokeRect(cardX, barY, cardW, barH);

    ctx.font = 'bold 12px monospace, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    const stageLbl = pct < 0.4 ? 'ARMING ARENA...' : pct < 0.85 ? 'LOCKING TELEPORTERS...' : 'DEPLOYING FIGHTERS!';
    ctx.fillText(`${stageLbl} ${Math.round(pct * 100)}%`, SCREEN_W / 2, barY + barH * 0.5 + 1);

    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#a7c474';
    ctx.fillText('PRESS A / START TO DEPLOY IMMEDIATELY', SCREEN_W / 2, 384);
  };

  const drawMpMenu = (now: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050801';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    const pill = mpStatus === 'connected'
      ? { text: mpPingMs > 0 ? `ONLINE ${mpPingMs}MS` : 'CONNECTED', color: '#4ade80', bg: '#0c2b14' }
      : mpStatus === 'connecting'
        ? { text: 'CONNECTING...', color: '#facc15', bg: '#2b2408' }
        : { text: 'OFFLINE', color: '#f87171', bg: '#2b0c0c' };

    drawRivetedFrame(14, 10, SCREEN_W - 28, SCREEN_H - 20, 'MULTIPLAYER // LAN & ONLINE', pill);

    // Top Identity & Server bar (matching screenshot!)
    ctx.fillStyle = '#090f03';
    ctx.fillRect(28, 60, SCREEN_W - 56, 28);
    ctx.strokeStyle = '#415210';
    ctx.lineWidth = 1;
    ctx.strokeRect(28, 60, SCREEN_W - 56, 28);
    drawHudFaceIcon(profile.faction === 'mutant' ? 20 : 19, 34, 66, 16, 16);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`CALLSIGN: ${profile.callsign}  [Y: REROLL]`, 56, 74);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cde29a';
    const srvLabel = net.serverUrl ? net.serverUrl.replace(/^wss?:\/\//, '').replace(/\/ws$/, '') : 'NOT CONNECTED';
    ctx.fillText(`SERVER: ${srvLabel}`, SCREEN_W - 36, 74, 260);

    // 3 Authentic Tabs (L1 / R1)
    const tabs = ['GLOBAL SERVERS', 'ACTIVE ARENAS', 'HOST / LAN IP'];
    const tabW = 190;
    for (let t = 0; t < 3; t++) {
      const tx = 28 + t * (tabW + 7);
      const active = t === mpTab;
      ctx.fillStyle = active ? '#b31212' : '#182407';
      ctx.fillRect(tx, 96, tabW, 28);
      ctx.strokeStyle = active ? '#ffe84d' : '#4a5c14';
      ctx.lineWidth = active ? 2 : 1;
      ctx.strokeRect(tx, 96, tabW, 28);
      ctx.fillStyle = active ? '#ffffff' : '#b4c97d';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tabs[t], tx + tabW * 0.5, 110);
    }

    // Main content frame
    const boxX = 28, boxY = 132, boxW = SCREEN_W - 56, boxH = 278;
    ctx.fillStyle = 'rgba(7, 11, 2, 0.92)';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = '#586a14';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    if (mpTab === 0) {
      // GLOBAL SERVERS TAB
      if (mpGlobalLoading) {
        ctx.fillStyle = '#ffe84d';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SCANNING GLOBAL MASTER DIRECTORY...', SCREEN_W / 2, boxY + 120);
      } else if (mpGlobalServers.length === 0) {
        ctx.fillStyle = '#d6e6a8';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('NO PUBLIC SERVERS ONLINE RIGHT NOW', SCREEN_W / 2, boxY + 100);
        ctx.fillStyle = '#9eb868';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('PRESS X TO REFRESH  •  OR PRESS R1 FOR LAN IP / HOST', SCREEN_W / 2, boxY + 130);
      } else {
        const maxVis = Math.min(7, mpGlobalServers.length);
        for (let i = 0; i < maxVis; i++) {
          const srv = mpGlobalServers[i];
          const ry = boxY + 10 + i * 36;
          const sel = i === mpGlobalIdx;
          ctx.fillStyle = sel ? 'rgba(84, 116, 18, 0.88)' : 'rgba(18, 28, 7, 0.85)';
          ctx.fillRect(boxX + 10, ry, boxW - 20, 32);
          ctx.strokeStyle = sel ? '#ffe84d' : '#3d4d10';
          ctx.lineWidth = sel ? 2 : 1;
          ctx.strokeRect(boxX + 10, ry, boxW - 20, 32);
          ctx.textAlign = 'left';
          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = sel ? '#ffffff' : '#e8f5b0';
          ctx.fillText(srv.name.toUpperCase(), boxX + 20, ry + 16);
          ctx.textAlign = 'right';
          ctx.font = 'bold 11px sans-serif';
          const pingStr = srv.pingMs && srv.pingMs > 0 ? `${srv.pingMs}MS` : '--';
          ctx.fillStyle = srv.pingMs && srv.pingMs > 0 && srv.pingMs < 120 ? '#4ade80' : '#facc15';
          ctx.fillText(`${srv.players ?? 0} PLAYERS  •  ${pingStr}`, boxX + boxW - 20, ry + 16);
        }
      }
    } else if (mpTab === 1) {
      // ACTIVE ARENAS TAB
      if (mpStatus !== 'connected') {
        ctx.fillStyle = '#f87171';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('CONNECT TO A GLOBAL OR LAN SERVER FIRST', SCREEN_W / 2, boxY + 108);
        ctx.fillStyle = '#a7c474';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('PRESS L1 FOR GLOBAL SERVERS  •  PRESS R1 FOR LAN IP', SCREEN_W / 2, boxY + 136);
      } else if (mpRooms.length === 0) {
        ctx.fillStyle = '#ffe84d';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('NO ACTIVE ARENAS FOUND ON THIS SERVER', SCREEN_W / 2, boxY + 104);
        ctx.fillStyle = '#a7c474';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('PRESS R1 TO HOST A NEW ARENA  •  OR X TO SCAN', SCREEN_W / 2, boxY + 134);
      } else {
        const maxVis = Math.min(7, mpRooms.length);
        for (let i = 0; i < maxVis; i++) {
          const rm = mpRooms[i];
          const ry = boxY + 10 + i * 36;
          const sel = i === mpRoomIdx;
          ctx.fillStyle = sel ? 'rgba(84, 116, 18, 0.88)' : 'rgba(18, 28, 7, 0.85)';
          ctx.fillRect(boxX + 10, ry, boxW - 20, 32);
          ctx.strokeStyle = sel ? '#ffe84d' : '#3d4d10';
          ctx.lineWidth = sel ? 2 : 1;
          ctx.strokeRect(boxX + 10, ry, boxW - 20, 32);
          ctx.textAlign = 'left';
          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = sel ? '#ffffff' : '#e8f5b0';
          ctx.fillText(`[${rm.code}] ${rm.name.toUpperCase()}`, boxX + 20, ry + 16);
          ctx.textAlign = 'right';
          ctx.font = 'bold 10px sans-serif';
          ctx.fillStyle = '#ffe84d';
          const mName = (MODE_NAMES[rm.mode]?.en ?? '').toUpperCase();
          ctx.fillText(`${mName} • ${rm.humanCount}/${rm.maxPlayers} ${rm.status === 'playing' ? '• LIVE' : '• LOBBY'}`, boxX + boxW - 20, ry + 16);
        }
      }
    } else {
      // HOST / DIRECT LAN IP TAB
      ctx.textAlign = 'left';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillStyle = '#ffe84d';
      ctx.fillText('DIRECT LAN SERVER IP (E.G. YOUR PC RUNNING TOTAL TOURNAMENT):', boxX + 18, boxY + 26);

      // 4 IP Octets + Port selector (rows 0..4)
      const labels = ['OCTET 1', 'OCTET 2', 'OCTET 3', 'OCTET 4', 'PORT'];
      const vals = [profile.lanIp[0], profile.lanIp[1], profile.lanIp[2], profile.lanIp[3], profile.lanPort];
      for (let i = 0; i < 5; i++) {
        const ox = boxX + 18 + i * 110;
        const oy = boxY + 46;
        const sel = mpHostRowIdx === i;
        ctx.fillStyle = sel ? 'rgba(84, 116, 18, 0.92)' : '#111a05';
        ctx.fillRect(ox, oy, 100, 48);
        ctx.strokeStyle = sel ? '#ffe84d' : '#415210';
        ctx.lineWidth = sel ? 2 : 1;
        ctx.strokeRect(ox, oy, 100, 48);
        ctx.textAlign = 'center';
        ctx.font = 'bold 9px sans-serif';
        ctx.fillStyle = '#9eb868';
        ctx.fillText(labels[i], ox + 50, oy + 13);
        ctx.font = 'bold 16px sans-serif';
        ctx.fillStyle = sel ? '#ffffff' : '#ffe84d';
        ctx.fillText(sel ? `◀ ${vals[i]} ▶` : String(vals[i]), ox + 50, oy + 33);
      }

      const lanStr = `ws://${profile.lanIp.join('.')}:${profile.lanPort}/ws`;
      drawBevelButton(boxX + 18, boxY + 110, boxW - 36, 38, `CONNECT TO LAN: ${lanStr}`, 'olive', mpHostRowIdx === 5);

      // Host New Arena section on currently connected server
      ctx.textAlign = 'left';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillStyle = '#a7c474';
      const modeName = (MODE_NAMES[spConfig.mode]?.en ?? '').toUpperCase();
      const mapName = (ARENA_NAMES[spConfig.mapIndex] ?? '').toUpperCase();
      ctx.fillText(`HOST CONFIG: ${modeName}  •  ${mapName}  •  ${spConfig.playerCount} SLOTS  •  BOTS: ${mpFillBots ? 'ON' : 'OFF'}`, boxX + 18, boxY + 170);

      drawSelectorCell(boxX + 18, boxY + 184, 260, 32, 'AI BOTS', mpFillBots ? 'ON' : 'OFF', mpHostRowIdx === 6);
      drawBevelButton(
        boxX + 18,
        boxY + 226,
        boxW - 36,
        40,
        mpStatus === 'connected' ? 'HOST NEW ARENA ON CONNECTED SERVER' : 'CONNECT TO A SERVER ABOVE TO HOST',
        'red',
        mpHostRowIdx === 7
      );
    }

    // Toast feedback banner
    if (mpToast && now < mpToastUntil) {
      ctx.fillStyle = 'rgba(180, 18, 18, 0.94)';
      ctx.fillRect(100, 416, SCREEN_W - 200, 24);
      ctx.strokeStyle = '#ffe84d';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(100, 416, SCREEN_W - 200, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mpToast, SCREEN_W / 2, 428);
    } else {
      ctx.fillStyle = '#a7c474';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('L1/R1: SWITCH TAB   •   A: SELECT   •   X: REFRESH   •   Y: REROLL NAME   •   B: BACK', SCREEN_W / 2, 444);
    }
  };

  const drawMpLobby = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050801';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const rm = mpCurrentRoom;
    if (!rm) return;

    drawRivetedFrame(
      14, 10, SCREEN_W - 28, SCREEN_H - 20,
      `ARENA LOBBY // CODE: ${rm.code}`,
      { text: `${rm.players.length}/${rm.config.playerCount} PLAYERS`, color: '#ffe84d', bg: '#1e2b07' }
    );

    const prevCanvas = getArenaPreview(rm.config.mapIndex);
    if (prevCanvas) ctx.drawImage(prevCanvas, 28, 60, SCREEN_W - 56, 62);
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(28, 60, SCREEN_W - 56, 62);

    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(34, 100, 320, 18);
    ctx.textAlign = 'left';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(
      `${(MODE_NAMES[rm.config.mode]?.en ?? '').toUpperCase()}  •  ${rm.config.mapIndex + 1}. ${(ARENA_NAMES[rm.config.mapIndex] ?? '').toUpperCase()}`,
      40, 109
    );

    // Split Soldier (Blue) & Mutant (Red) Roster Columns
    const soldiers = rm.players.filter((p) => p.faction === 'soldier');
    const mutants = rm.players.filter((p) => p.faction === 'mutant');
    const drawTeamCol = (title: string, list: typeof rm.players, cx: number, accent: string, bg: string, iconId: number) => {
      ctx.fillStyle = bg;
      ctx.fillRect(cx, 132, 286, 236);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, 132, 286, 236);
      ctx.fillStyle = accent;
      ctx.fillRect(cx, 132, 286, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${title} (${list.length})`, cx + 143, 144);

      for (let i = 0; i < Math.min(8, list.length); i++) {
        const p = list[i];
        const py = 162 + i * 25;
        const isMe = p.clientId === net.clientId;
        ctx.fillStyle = isMe ? 'rgba(96, 120, 16, 0.85)' : 'rgba(0, 0, 0, 0.42)';
        ctx.fillRect(cx + 6, py, 274, 22);
        drawHudFaceIcon(iconId, cx + 10, py + 3, 16, 16);
        ctx.textAlign = 'left';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = isMe ? '#ffe84d' : '#ffffff';
        ctx.fillText(`${p.name.toUpperCase()}${p.isHost ? ' ★' : ''}`, cx + 32, py + 11);
        ctx.textAlign = 'right';
        ctx.fillStyle = p.ready || p.isHost ? '#4ade80' : '#9eb868';
        ctx.fillText(p.isHost ? 'HOST' : p.ready ? 'READY' : 'JOINED', cx + 274, py + 11);
      }
    };

    drawTeamCol('SOLDIERS', soldiers, 28, '#2563eb', 'rgba(12, 26, 48, 0.9)', 19);
    drawTeamCol('MUTANTS', mutants, 326, '#dc2626', 'rgba(48, 12, 12, 0.9)', 20);

    const isHost = rm.hostClientId === net.clientId;
    drawBevelButton(28, 382, 186, 40, 'SWITCH TEAM', 'olive', mpLobbyIdx === 0);
    if (isHost) {
      drawBevelButton(226, 382, 198, 40, 'LAUNCH MATCH!', 'red', mpLobbyIdx === 1);
    } else {
      drawBevelButton(226, 382, 198, 40, 'WAITING FOR HOST...', 'dark', mpLobbyIdx === 1);
    }
    drawBevelButton(436, 382, 176, 40, 'LEAVE ROOM', 'dark', mpLobbyIdx === 2);

    ctx.fillStyle = '#a7c474';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('◀/▶: SELECT BUTTON   •   A: ACTIVATE   •   B: LEAVE ROOM', SCREEN_W / 2, 444);
  };

  const drawOptions = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(4, 7, 2, 0.92)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawRivetedFrame(24, 16, SCREEN_W - 48, SCREEN_H - 32, 'SYSTEM OPTIONS // CONTROLS & AUDIO');

    const ctrlLabel = profile.swapFireButtons ? 'B:FIRE  A:WPN  Y:FRAG' : 'A:FIRE  B:WPN  Y:FRAG';
    const zoomLabel =
      profile.cameraZoom === 'close'
        ? 'CLOSE (1:1 HD)'
        : profile.cameraZoom === 'wide'
          ? 'WIDE (TACTICAL)'
          : 'BALANCED (STD)';
    const rows: [string, string][] = [
      ['GRAPHICS MODE', profile.hdMode ? 'HD REMASTER' : 'CLASSIC PIXEL'],
      ['CAMERA ZOOM', zoomLabel],
      ['FRAME RATE CAP', profile.fpsCap === 60 ? '60 FPS (SMOOTH)' : profile.fpsCap === 30 ? '30 FPS' : '13 FPS (2008)'],
      ['ENHANCED FX', profile.enhancedFx ? 'ON' : 'OFF'],
      ['BLOOD & GORE', profile.bloodMode === 'bloody' ? 'BLOODY (MAX)' : profile.bloodMode === 'classic' ? 'STANDARD' : 'OFF'],
      ['TACTICAL RADAR', profile.showRadar ? 'ON' : 'OFF'],
      ['CONTROLS', ctrlLabel],
      ['SFX VOLUME', `${profile.sfxVol}%`],
      ['MUSIC VOLUME', `${profile.musVol}%`],
      ['ANNOUNCER VOLUME', `${profile.annVol}%`],
    ];

    for (let i = 0; i < rows.length; i++) {
      drawSelectorCell(42, 62 + i * 31, SCREEN_W - 84, 28, rows[i][0], rows[i][1], i === optIdx);
    }

    drawBevelButton(180, 378, 280, 36, 'DONE & SAVE', 'olive', optIdx === 10);

    // Clear Handheld Controls Reference Strip
    ctx.fillStyle = 'rgba(10, 16, 4, 0.9)';
    ctx.fillRect(42, 424, SCREEN_W - 84, 24);
    ctx.strokeStyle = '#415210';
    ctx.lineWidth = 1;
    ctx.strokeRect(42, 424, SCREEN_W - 84, 24);
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(
      `D-PAD UP/X: JUMP  •  ${profile.swapFireButtons ? 'B/R2: FIRE  •  A/R1/L1: WPN' : 'A/R2: FIRE  •  B/R1/L1: WPN'}  •  Y/L2: FRAG  •  SEL: SCORE`,
      SCREEN_W / 2, 436
    );
  };

  // ==================== AUTHENTIC TOP SPECTATE & RESPAWN BAR (SPEC BOX!) ====================
  const drawSpectateBar = (snap: GameSnapshot, now: number) => {
    const me = mySlot >= 0 ? snap.units[mySlot] : undefined;
    if (me && me.alive === 1) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bw = 376;
    const bh = 50;
    const bx = Math.floor((SCREEN_W - bw) * 0.5);
    // Anchored cleanly below top timer + ENHANCED/HILL badge across all 3 camera zoom presets!
    const by = profile.cameraZoom === 'close' ? 60 : 56;

    // Authentic dark olive gradient box + black outer + bright gold #d4c918 inner border
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, 'rgba(16, 24, 5, 0.90)');
    bg.addColorStop(1, 'rgba(7, 11, 2, 0.94)');
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.strokeStyle = '#d4c918';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 2, by + 2, bw - 4, bh - 4);

    // Top status row: Killer/Eliminated (left) + Respawn Countdown or Skip Round (right)
    const isWaitingNextRound =
      (snap.mode === 4 || snap.mode === 5 || snap.mode === 10) &&
      !me?.lastKillerName &&
      (me?.respawnTimer ?? 0) >= 900;

    let statusText = 'SPECTATOR CAM';
    let statusColor = '#60a5fa';
    if (mySlot >= 0) {
      statusColor = '#ff6b57';
      const wpnStr =
        me && me.lastKillerWeapon >= 0 && me.lastKillerWeapon < SHORT_WPN.length
          ? ` [${SHORT_WPN[me.lastKillerWeapon]}]`
          : '';
      statusText = isWaitingNextRound
        ? 'JOINED MID-ROUND'
        : me?.lastKillerName
          ? `BY ${me.lastKillerName.toUpperCase()}${wpnStr}`
          : 'ELIMINATED';
    }

    ctx.textBaseline = 'middle';
    ctx.font = 'bold 11px monospace, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = statusColor;
    ctx.fillText(statusText, bx + 10, by + 13, 210);

    // Right side timer / skip round pill
    const canSkipLms = !isMultiplayerMatch && (snap.mode === 4 || snap.mode === 5) && !isWaitingNextRound;
    if (mySlot >= 0) {
      ctx.textAlign = 'right';
      if (canSkipLms) {
        ctx.fillStyle = '#c81919';
        ctx.fillRect(bx + bw - 122, by + 5, 114, 16);
        ctx.strokeStyle = '#ffe84d';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + bw - 122, by + 5, 114, 16);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('A: SKIP ROUND', bx + bw - 65, by + 13);
      } else if (snap.mode === 4 || snap.mode === 5 || isWaitingNextRound) {
        ctx.fillStyle = '#ffe84d';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText('NEXT ROUND', bx + bw - 10, by + 13);
      } else {
        const totalSec = isMultiplayerMatch
          ? mpCurrentRoom?.config.respawnDelaySec ?? 8
          : spConfig.respawnDelaySec ?? 8;
        const secs = Math.max(0, (me?.respawnTimer ?? 0) * (GAME_TICK_MS / 1000));
        ctx.fillStyle = '#ffe84d';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(`RESPAWN IN ${secs.toFixed(1)}S`, bx + bw - 10, by + 13);

        // Respawn countdown progress bar
        const pct = Math.max(0, Math.min(1, secs / Math.max(1, totalSec)));
        ctx.fillStyle = '#060a02';
        ctx.fillRect(bx + 10, by + 23, bw - 20, 4);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(bx + 10, by + 23, Math.round((bw - 20) * pct), 4);
      }
    }

    // Bottom spectate camera selector row: [◀ L1]  SPECTATING: #1 PHOBOS  [R1 ▶]
    const inDeathCam = mySlot >= 0 && deathTimeMs > 0 && now - deathTimeMs < DEATH_CAM_DELAY_MS;
    const specUnit = spectateSlot >= 0 ? snap.units[spectateSlot] : undefined;
    const rankedAlive = getRankedAliveIds(snap);
    const rankIdx = specUnit ? rankedAlive.indexOf(specUnit.id) : -1;
    const targetTxt = inDeathCam
      ? 'DEATH CAM'
      : specUnit
        ? `${rankIdx >= 0 ? `#${rankIdx + 1} ` : ''}${specUnit.name.toUpperCase()}`
        : 'ARENA CAM';

    // L1 / R1 nav buttons
    ctx.fillStyle = '#2c3a0b';
    ctx.fillRect(bx + 10, by + 29, 54, 16);
    ctx.fillRect(bx + bw - 64, by + 29, 54, 16);
    ctx.strokeStyle = '#7c8f1c';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 10, by + 29, 54, 16);
    ctx.strokeRect(bx + bw - 64, by + 29, 54, 16);

    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f5b0';
    ctx.fillText('◀ L1', bx + 37, by + 37);
    ctx.fillText('R1 ▶', bx + bw - 37, by + 37);

    ctx.font = '14px Impact, sans-serif';
    ctx.fillStyle = '#ffe84d';
    ctx.fillText(`SPEC: ${targetTxt}`, bx + bw * 0.5, by + 37, bw - 140);
  };

  // ==================== AUTHENTIC RIVETED LIVE SCOREBOARD (HOLD SELECT) ====================
  const drawScoreboardOverlay = (snap: GameSnapshot) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    const teamMode = isTeamMode(snap.mode);
    const modeTitle = (MODE_NAMES[snap.mode]?.en ?? '').toUpperCase();
    const arenaTitle = `${snap.mapIndex + 1}. ${(ARENA_NAMES[snap.mapIndex] ?? '').toUpperCase()}`;
    drawRivetedFrame(26, 22, SCREEN_W - 52, SCREEN_H - 44, `${modeTitle}  //  ${arenaTitle}`);

    let topY = 72;
    if (teamMode) {
      const ts = snap.teamScores ?? [0, 0];
      // Blue Soldiers vs Red Mutants Team Score Banners
      ctx.fillStyle = 'rgba(24, 58, 118, 0.92)';
      ctx.fillRect(40, topY, 274, 24);
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(40, topY, 274, 24);
      drawHudFaceIcon(19, 46, topY + 4, 16, 16);
      ctx.font = '13px Impact, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#dbeafe';
      ctx.fillText('SOLDIERS', 68, topY + 12);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe84d';
      ctx.fillText(String(ts[0]), 304, topY + 12);

      ctx.fillStyle = 'rgba(118, 22, 22, 0.92)';
      ctx.fillRect(326, topY, 274, 24);
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(326, topY, 274, 24);
      drawHudFaceIcon(20, 332, topY + 4, 16, 16);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fee2e2';
      ctx.fillText('MUTANTS', 354, topY + 12);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe84d';
      ctx.fillText(String(ts[1]), 590, topY + 12);

      topY += 30;
    }

    // Column Header Strip
    ctx.fillStyle = '#141e06';
    ctx.fillRect(40, topY, SCREEN_W - 80, 20);
    ctx.strokeStyle = '#4a5c14';
    ctx.lineWidth = 1;
    ctx.strokeRect(40, topY, SCREEN_W - 80, 20);
    ctx.font = 'bold 10px monospace, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe84d';
    ctx.textAlign = 'left';
    ctx.fillText('#    FIGHTER', 50, topY + 10);
    ctx.textAlign = 'right';
    ctx.fillText(teamMode ? 'K       A       D' : 'K       D    STRK', SCREEN_W - 52, topY + 10);

    const units = snap.sortedOrder
      .map((id) => snap.units[id])
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

    const listTop = topY + 24;
    const maxRows = teamMode ? 12 : 13;
    const rowH = 24;
    for (let i = 0; i < Math.min(maxRows, units.length); i++) {
      const u = units[i];
      const ry = listTop + i * (rowH + 2);
      const isMe = u.id === mySlot;
      const isMut = u.team === 1 || u.infected;

      ctx.fillStyle = isMe
        ? 'rgba(98, 122, 16, 0.90)'
        : isMut
          ? 'rgba(72, 16, 16, 0.78)'
          : 'rgba(18, 42, 74, 0.78)';
      ctx.fillRect(40, ry, SCREEN_W - 80, rowH);
      if (isMe) {
        ctx.strokeStyle = '#ffe84d';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(40, ry, SCREEN_W - 80, rowH);
      }

      // Authentic Soldier (19) / Mutant (20) HD portrait icon!
      drawHudFaceIcon(isMut ? 20 : 19, 46, ry + 4, 16, 16);

      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = isMe ? '#ffe84d' : u.alive === 1 ? '#ffffff' : '#9ca3af';
      const deadTag = u.alive === 1 ? '' : ' [DEAD]';
      const youTag = isMe ? ' (YOU)' : '';
      ctx.fillText(`${i + 1}. ${u.name.toUpperCase()}${youTag}${deadTag}`, 68, ry + rowH * 0.5, 340);

      ctx.font = 'bold 11px monospace, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillStyle = isMe ? '#ffe84d' : '#e8f5b0';
      const col1 = String(u.frags).padStart(3, ' ');
      const col2 = String(teamMode ? (u.assists ?? 0) : u.deaths).padStart(3, ' ');
      const col3 = String(teamMode ? u.deaths : u.bestStreak).padStart(3, ' ');
      ctx.fillText(`${col1}    ${col2}    ${col3}`, SCREEN_W - 52, ry + rowH * 0.5);
    }
  };

  const drawPauseOverlay = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawRivetedFrame(146, 78, 348, 324, 'MATCH PAUSED');

    const items = isMultiplayerMatch
      ? ['RESUME MATCH', 'OPTIONS', 'LEAVE ARENA', 'EXIT TO TITLE', 'QUIT GAME']
      : ['RESUME MATCH', 'RESTART ARENA', 'OPTIONS', 'EXIT TO TITLE', 'QUIT GAME'];
    for (let i = 0; i < items.length; i++) {
      const variant = i === 0 ? 'olive' : i === 4 ? 'dark' : 'olive';
      drawBevelButton(176, 134 + i * 48, 288, 38, items[i], variant, i === pauseIdx);
    }
  };

  const drawPostMatchOverlay = (snap: GameSnapshot) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const me = mySlot >= 0 ? snap.units[mySlot] : undefined;
    const teamMode = isTeamMode(snap.mode);
    const ts = snap.teamScores ?? [0, 0];
    const myRank = mySlot >= 0 ? snap.sortedOrder.indexOf(mySlot) + 1 : 0;
    const won = teamMode
      ? (me?.team === 0 && ts[0] >= ts[1]) || (me?.team === 1 && ts[1] >= ts[0])
      : myRank === 1;

    drawRivetedFrame(84, 52, 472, 376, won ? 'VICTORY // ARENA CONQUERED!' : 'MATCH OVER // DEBRIEFING');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '24px Impact, sans-serif';
    ctx.fillStyle = won ? '#4ade80' : '#f87171';
    ctx.fillText(
      teamMode
        ? `SOLDIERS ${ts[0]}   VS   ${ts[1]} MUTANTS`
        : `FINAL RANK: #${Math.max(1, myRank)} OF ${snap.units.length}`,
      SCREEN_W / 2, 126
    );

    if (me) {
      drawHudFaceIcon(me.team === 1 ? 20 : 19, 136, 152, 26, 26);
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = '#ffe84d';
      ctx.fillText(
        teamMode
          ? `FRAGS: ${me.frags}   •   ASSISTS: ${me.assists ?? 0}   •   DEATHS: ${me.deaths}`
          : `FRAGS: ${me.frags}   •   DEATHS: ${me.deaths}   •   BEST STREAK: ${me.bestStreak}`,
        SCREEN_W / 2 + 10, 165
      );
    }

    const items = isMultiplayerMatch
      ? ['RETURN TO LOBBY', 'MULTIPLAYER MENU', 'MAIN MENU']
      : ['PLAY AGAIN', 'NEXT ARENA', 'MAIN MENU'];
    for (let i = 0; i < items.length; i++) {
      drawBevelButton(176, 214 + i * 54, 288, 42, items[i], i === 0 ? 'red' : 'olive', i === postIdx);
    }
  };

  opts.onReady?.();
  // Fire initial boot presence ping right after Title Screen assets are ready!
  reportPresence({ force: true, stateOverride: 'menu', modeOverride: -1, mapOverride: -1 });

  // ==================== MAIN NATIVE 60 FPS GPU LOOP ====================
  let running = true;
  let frameCount = 0;
  let lastRenderMs = 0;
  let queuedSwitchDir: -1 | 1 | 0 = 0;
  let prevScreenForPresence: HandheldScreen = screen;
  let activePlayKind: 'sp' | 'mp' | null = null;

  while (running) {
    if (!native.pollEvents()) break;
    const now = performance.now();
    const rawInput = native.input.snapshot();
    native.input.consumePressed();
    const pad = readPadState(rawInput);
    let renderedThisIter = false;

    // Periodic 60s anonymous presence & playtime heartbeat (non-blocking, matches Web v3.2!)
    if (screen !== prevScreenForPresence) {
      if (screen === 'playing' && prevScreenForPresence !== 'paused') {
        activePlayKind = isMultiplayerMatch ? 'mp' : 'sp';
      } else if (prevScreenForPresence === 'playing' && screen === 'paused') {
        // Bank active seconds played up to pause moment (SP pause stops playtime counter)
        if (activePlayKind === 'sp') {
          presenceAccumSec += Math.max(0, (Date.now() - presenceLastMarkMs) / 1000);
          presenceLastMarkMs = Date.now();
        }
      } else if (prevScreenForPresence === 'paused' && screen === 'playing') {
        // Reset wall-clock mark on unpause so paused time isn't credited
        presenceLastMarkMs = Date.now();
      } else if (activePlayKind && screen !== 'playing' && screen !== 'paused') {
        // Credit final partial minute of active play before switching state back to menu
        reportPresence({ force: true, stateOverride: activePlayKind });
        activePlayKind = null;
        reportPresence({ force: true, stateOverride: 'menu', modeOverride: -1, mapOverride: -1 });
      }
      prevScreenForPresence = screen;
    }
    if (!opts.maxFrames && Date.now() - presenceLastPingMs >= 60_000) {
      reportPresence();
    }

    // Pump continuous SFX watchdog (auto-stops looping Chainsaw cleanly when Fire is released!)
    audio.tick(now);

    // Universal handheld exit chord: SELECT + START together
    if (pad.select && pad.start) {
      running = false;
      break;
    }

    // Automatic Wi-Fi reconnect pump if connection dropped unexpectedly mid-match
    if (mpLastSession && mpReconnectAtMs > 0 && now >= mpReconnectAtMs && mpStatus === 'disconnected') {
      mpReconnectAtMs = 0;
      net.connect(mpLastSession.serverUrl);
    }

    if (screen === 'title') {
      const { dv } = getMenuDelta(pad, now);
      if (dv !== 0) {
        titleIdx = (titleIdx + dv + 4) % 4;
        audio.playUiClick();
      }
      if (pressed(pad, 'btnA') || pressed(pad, 'start')) {
        audio.playUiClick();
        if (titleIdx === 0) screen = 'sp_setup';
        else if (titleIdx === 1) {
          screen = 'mp_menu';
          if (mpGlobalServers.length === 0) refreshGlobalServers();
        } else if (titleIdx === 2) {
          optionsReturnScreen = 'title';
          screen = 'options';
        } else {
          running = false;
          break;
        }
      }
      beginFrame();
      drawTitleScreen();
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'sp_setup') {
      const { dv, dh } = getMenuDelta(pad, now);
      if (dv !== 0) {
        audio.playUiClick();
        if (spIdx === 12) spIdx = dv < 0 ? 10 : 0;
        else {
          const next = spIdx + dv * 2;
          if (next >= 12) spIdx = 12;
          else if (next < 0) spIdx = 12;
          else spIdx = next;
        }
      }
      if (dh !== 0 && spIdx < 12) {
        stepConfigRow(spIdx, dh);
      }
      // L1/R1 switches between Left & Right column cleanly in 2-col grid!
      if (pressed(pad, 'l1') || pressed(pad, 'r1')) {
        if (spIdx < 12) {
          spIdx = spIdx % 2 === 0 ? spIdx + 1 : spIdx - 1;
          audio.playUiClick();
        }
      }
      if (pressed(pad, 'btnB')) {
        audio.playUiClick();
        screen = 'title';
      } else if (pressed(pad, 'start') || (pressed(pad, 'btnA') && spIdx === 12)) {
        audio.playUiClick();
        startSinglePlayerMatch(spConfig);
      } else if (pressed(pad, 'btnA') && spIdx < 12) {
        stepConfigRow(spIdx, 1);
      }
      beginFrame();
      drawSpSetup();
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'deploying') {
      const elapsed = now - deployStartMs;
      if (elapsed >= deployDurationMs || (elapsed > 240 && (pressed(pad, 'btnA') || pressed(pad, 'start')))) {
        lastTickMs = performance.now();
        lastSnapMs = lastTickMs;
        screen = 'playing';
      } else {
        beginFrame();
        drawDeploySplash(now);
        endFrame();
        renderedThisIter = true;
      }
    } else if (screen === 'mp_menu') {
      if (pressed(pad, 'l1')) {
        mpTab = ((mpTab + 2) % 3) as 0 | 1 | 2;
        audio.playUiClick();
      } else if (pressed(pad, 'r1')) {
        mpTab = ((mpTab + 1) % 3) as 0 | 1 | 2;
        audio.playUiClick();
      } else if (pressed(pad, 'btnY')) {
        profile.callsign = generateRandomCallsign();
        saveProfile(confDir, profile);
        audio.playUiClick();
        showMpToast(`NEW CALLSIGN: ${profile.callsign}`, 1800);
      } else if (pressed(pad, 'btnX')) {
        audio.playUiClick();
        if (mpTab === 0) refreshGlobalServers();
        else if (mpTab === 1 && mpStatus === 'connected') {
          net.listRooms();
          showMpToast('REFRESHING ARENAS...', 1500);
        }
      } else if (pressed(pad, 'btnB')) {
        audio.playUiClick();
        screen = 'title';
      } else {
        const { dv, dh } = getMenuDelta(pad, now);
        if (mpTab === 0 && mpGlobalServers.length > 0) {
          if (dv !== 0) {
            mpGlobalIdx = (mpGlobalIdx + dv + mpGlobalServers.length) % mpGlobalServers.length;
            audio.playUiClick();
          }
          if (pressed(pad, 'btnA')) {
            audio.playUiClick();
            const srv = mpGlobalServers[mpGlobalIdx];
            if (srv) net.connect(srv.url);
          }
        } else if (mpTab === 1 && mpRooms.length > 0) {
          if (dv !== 0) {
            mpRoomIdx = (mpRoomIdx + dv + mpRooms.length) % mpRooms.length;
            audio.playUiClick();
          }
          if (pressed(pad, 'btnA')) {
            audio.playUiClick();
            const rm = mpRooms[mpRoomIdx];
            if (rm) net.joinRoom(rm.code, profile.callsign, profile.faction, '');
          }
        } else if (mpTab === 2) {
          if (dv !== 0) {
            if (mpHostRowIdx < 5 && dv > 0) mpHostRowIdx = 5;
            else if (mpHostRowIdx === 5 && dv < 0) mpHostRowIdx = 3;
            else mpHostRowIdx = Math.max(0, Math.min(7, mpHostRowIdx + dv));
            audio.playUiClick();
          }
          if (dh !== 0) {
            if (mpHostRowIdx < 4) {
              profile.lanIp[mpHostRowIdx] = (profile.lanIp[mpHostRowIdx] + dh + 256) % 256;
              saveProfile(confDir, profile);
              audio.playUiClick();
            } else if (mpHostRowIdx === 4) {
              profile.lanPort = Math.max(1024, Math.min(65535, profile.lanPort + dh));
              saveProfile(confDir, profile);
              audio.playUiClick();
            } else if (mpHostRowIdx === 6) {
              mpFillBots = !mpFillBots;
              audio.playUiClick();
            }
          }
          if (pressed(pad, 'btnA')) {
            audio.playUiClick();
            if (mpHostRowIdx < 4) {
              mpHostRowIdx++; // Step to next IP octet cleanly!
            } else if (mpHostRowIdx === 4 || mpHostRowIdx === 5) {
              net.connect(`ws://${profile.lanIp.join('.')}:${profile.lanPort}/ws`);
            } else if (mpHostRowIdx === 6) {
              mpFillBots = !mpFillBots;
            } else if (mpHostRowIdx === 7) {
              if (mpStatus === 'connected') {
                net.createRoom(profile.callsign, `${profile.callsign}'S ARENA`, profile.faction, mpFillBots, { ...spConfig }, '');
              } else {
                showMpToast('CONNECT TO A SERVER FIRST!');
              }
            }
          }
        }
      }
      beginFrame();
      drawMpMenu(now);
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'mp_lobby') {
      const { dh } = getMenuDelta(pad, now);
      if (dh !== 0) {
        mpLobbyIdx = (mpLobbyIdx + dh + 3) % 3;
        audio.playUiClick();
      }
      if (pressed(pad, 'btnB')) {
        audio.playUiClick();
        mpLastSession = null;
        mpReconnectAtMs = 0;
        net.leaveRoom();
        screen = 'mp_menu';
      } else if (pressed(pad, 'start') && mpCurrentRoom?.hostClientId === net.clientId) {
        audio.playUiClick();
        net.startMatch();
      } else if (pressed(pad, 'btnA')) {
        audio.playUiClick();
        if (mpLobbyIdx === 0) {
          const order: LobbyFaction[] = ['soldier', 'mutant', 'spectator'];
          const meP = mpCurrentRoom?.players.find((p) => p.clientId === net.clientId);
          const cur = Math.max(0, order.indexOf(meP?.faction ?? 'soldier'));
          const next = order[(cur + 1) % order.length];
          net.setFaction(next);
        } else if (mpLobbyIdx === 1 && mpCurrentRoom?.hostClientId === net.clientId) {
          net.startMatch();
        } else if (mpLobbyIdx === 2) {
          mpLastSession = null;
          mpReconnectAtMs = 0;
          net.leaveRoom();
          screen = 'mp_menu';
        }
      }
      beginFrame();
      drawMpLobby();
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'options') {
      const { dv, dh } = getMenuDelta(pad, now);
      if (dv !== 0) {
        optIdx = (optIdx + dv + 11) % 11;
        audio.playUiClick();
      }
      if (dh !== 0 && optIdx < 10) {
        stepOptionRow(optIdx, dh);
      }
      if (pressed(pad, 'btnB') || (pressed(pad, 'btnA') && optIdx === 10)) {
        audio.playUiClick();
        screen = optionsReturnScreen;
      } else if (pressed(pad, 'btnA') && optIdx < 10) {
        stepOptionRow(optIdx, 1);
      }
      beginFrame();
      drawOptions();
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'playing') {
      if (pressed(pad, 'start')) {
        audio.stopChainsaw();
        audio.playUiClick();
        pauseIdx = 0;
        screen = 'paused';
      } else {
        // Ergonomic RG35XX Plus combat controls (with swap option!)
        const fireBtnDown = profile.swapFireButtons ? (pad.btnB || pad.r2) : (pad.btnA || pad.r2);
        const switchBtnPressed = profile.swapFireButtons ? pressed(pad, 'btnA') : pressed(pad, 'btnB');
        const fragBtnDown = pad.btnY || pad.l2;
        const jumpBtnDown = pad.up || pad.btnX;

        const snapCur = currSnap;
        const meNow = snapCur && mySlot >= 0 ? snapCur.units[mySlot] : undefined;
        const isDeadNow = Boolean(snapCur && (!meNow || meNow.alive !== 1));

        if (isDeadNow && snapCur) {
          // Dead / Spectating: L1/R1 cycles spectate camera; A skips LMS round in SP!
          if (pressed(pad, 'l1')) cycleSpectateTarget(snapCur, -1);
          else if (pressed(pad, 'r1')) cycleSpectateTarget(snapCur, 1);
          if (!isMultiplayerMatch && engine && (snapCur.mode === 4 || snapCur.mode === 5) && pressed(pad, 'btnA')) {
            if (engine.skipLmsRound()) {
              audio.playUiClick();
            }
          }
        } else {
          if (pressed(pad, 'l1')) { queuedSwitchDir = -1; audio.playWeaponSwitch(); }
          else if (pressed(pad, 'r1') || switchBtnPressed) { queuedSwitchDir = 1; audio.playWeaponSwitch(); }
        }

        if (!isMultiplayerMatch && engine && currSnap) {
          const eng: GameEngine = engine;
          let snapNow: GameSnapshot = currSnap;
          let ticks = 0;
          while (now - lastTickMs >= GAME_TICK_MS && ticks < 2) {
            lastTickMs += GAME_TICK_MS;
            const inp: PlayerInput = {
              left: pad.left,
              right: pad.right,
              jump: jumpBtnDown,
              down: pad.down,
              fire: fireBtnDown,
              grenade: fragBtnDown,
              switchWeapon: queuedSwitchDir !== 0,
              switchWeaponDir: queuedSwitchDir === -1 ? -1 : 1,
            };
            queuedSwitchDir = 0;

            prevSnap = snapNow;
            eng.setInput(mySlot, inp);
            snapNow = eng.step(GAME_TICK_MS);
            currSnap = snapNow;
            lastSnapMs = now;

            if (snapNow.fxEvents && snapNow.fxEvents.length > 0) {
              renderer.ingestFxEvents(snapNow.fxEvents, mySlot, profile.enhancedFx, profile.bloodMode, snapNow);
              audio.playFxEvents(snapNow.fxEvents, mySlot, snapNow);
            }
            if (snapNow.sounds && snapNow.sounds.length > 0) {
              audio.playSounds(snapNow.sounds, mySlot);
            }
            if (snapNow.announcements && snapNow.announcements.length > 0) {
              for (const ann of snapNow.announcements) {
                if (ann.id > lastAnnouncedId) {
                  lastAnnouncedId = ann.id;
                  audio.playAnnouncer(ann.text);
                }
              }
            }
            if (snapNow.matchOver && !careerCommitted) {
              commitMatchOutcome(snapNow);
              break;
            }
            ticks++;
          }
          if (now - lastTickMs > GAME_TICK_MS * 3) lastTickMs = now;
        } else if (isMultiplayerMatch) {
          // 1. Instant edge-boost send (seq=0) on fresh button/D-pad change -> eliminates dead wait before next 77ms tick!
          const eMask =
            (pad.left ? 1 : 0) |
            (pad.right ? 2 : 0) |
            (jumpBtnDown ? 4 : 0) |
            (pad.down ? 8 : 0) |
            (fireBtnDown ? 16 : 0) |
            (fragBtnDown ? 32 : 0) |
            (queuedSwitchDir !== 0 ? 64 : 0);
          const edgeChanged =
            (eMask & ~mpLastEdgeMask & (4 | 8 | 16 | 32 | 64)) !== 0 ||
            (eMask & 3) !== (mpLastEdgeMask & 3);
          if (edgeChanged && now - mpLastEdgeSendMs >= 14 && now - lastTickMs < GAME_TICK_MS - 4) {
            mpLastEdgeSendMs = now;
            net.sendInput(
              {
                left: pad.left,
                right: pad.right,
                jump: jumpBtnDown,
                down: pad.down,
                fire: fireBtnDown,
                grenade: fragBtnDown,
                switchWeapon: queuedSwitchDir !== 0,
                switchWeaponDir: queuedSwitchDir === -1 ? -1 : 1,
              },
              0
            );
          }
          mpLastEdgeMask = eMask;

          // 2. Fixed 77ms sequenced input tick synced 1:1 with LocalPredictor!
          if (now - lastTickMs >= GAME_TICK_MS) {
            lastTickMs = now - ((now - lastTickMs) % GAME_TICK_MS);
            const inp: PlayerInput = {
              left: pad.left,
              right: pad.right,
              jump: jumpBtnDown,
              down: pad.down,
              fire: fireBtnDown,
              grenade: fragBtnDown,
              switchWeapon: queuedSwitchDir !== 0,
              switchWeaponDir: queuedSwitchDir === -1 ? -1 : 1,
            };
            queuedSwitchDir = 0;
            const seq = predictor.recordAndPredict(inp, currSnap, mySlot);
            net.sendInput(inp, seq);
          }
        }
      }

      const snapToDraw = currSnap;
      const levelToDraw = isMultiplayerMatch
        ? (snapToDraw ? getCachedLevel(snapToDraw.mapIndex, snapToDraw.mode) : null)
        : engine?.level ?? null;

      const minFrameMs = profile.fpsCap === 60 ? 0 : profile.fpsCap === 30 ? 32 : 75;
      if (snapToDraw && levelToDraw && (minFrameMs === 0 || now - lastRenderMs >= minFrameMs)) {
        lastRenderMs = now;
        updateSpectateState(snapToDraw, now);
        const inDeathCam = mySlot >= 0 && deathTimeMs > 0 && now - deathTimeMs < DEATH_CAM_DELAY_MS;
        const effectiveSpecSlot = inDeathCam ? -1 : spectateSlot;

        const alpha = profile.fpsCap > 13 ? Math.max(0, Math.min(1, (now - lastSnapMs) / GAME_TICK_MS)) : 1;
        const { vw, vh } = getViewDims();
        const packScale = profile.hdMode ? hdScale : 1;
        const scaleRatio = SCREEN_W / (vw * packScale);
        beginFrame();
        ctx.setTransform(scaleRatio, 0, 0, scaleRatio, 0, 0);
        const hhSpecBy = profile.cameraZoom === 'close' ? 60 : 56;
        const hhMe = mySlot >= 0 ? snapToDraw.units[mySlot] : undefined;
        const hhSpecVisible = !pad.select && (!hhMe || hhMe.alive !== 1);
        const predictedLocalPos =
          isMultiplayerMatch && (snapToDraw.preMatchCountdown ?? 0) <= 0
            ? predictor.getRenderPos(GAME_TICK_MS, profile.fpsCap > 13, { left: pad.left, right: pad.right })
            : null;
        renderer.renderGame(ctx, vw, vh, levelToDraw, snapToDraw, prevSnap, alpha, mySlot, {
          hdMode: profile.hdMode,
          detailLevel: 2,
          smoothInterp: profile.fpsCap > 13,
          showNametags: isMultiplayerMatch,
          showScoreboard: pad.select,
          isMultiplayer: isMultiplayerMatch,
          pingMs: isMultiplayerMatch ? Math.max(0, mpPingMs) : 0,
          bgTheme,
          tileTheme,
          lookDown: pad.down,
          enhancedFx: profile.enhancedFx,
          bloodMode: profile.bloodMode,
          showRadar: profile.showRadar,
          cameraMode: 'centered',
          touchPadVisible: false,
          predictedLocalPos,
          latestLocalUnit: isMultiplayerMatch ? (hhMe ?? null) : null,
          spectateSlot: effectiveSpecSlot,
          spectateBottomFrac: hhSpecVisible ? (hhSpecBy + 50) / SCREEN_H : 0,
          frozen: false,
        });
        if (pad.select) {
          drawScoreboardOverlay(snapToDraw);
        } else {
          drawSpectateBar(snapToDraw, now);
        }
        endFrame();
        renderedThisIter = true;
      }
    } else if (screen === 'paused' && currSnap) {
      const snapP: GameSnapshot = currSnap;
      const levelP = isMultiplayerMatch ? getCachedLevel(snapP.mapIndex, snapP.mode) : engine?.level ?? null;
      const { dv } = getMenuDelta(pad, now);
      if (dv !== 0) {
        pauseIdx = (pauseIdx + dv + 5) % 5;
        audio.playUiClick();
      }
      if (pressed(pad, 'btnB') || pressed(pad, 'start')) {
        audio.playUiClick();
        lastTickMs = performance.now();
        screen = 'playing';
      } else if (pressed(pad, 'btnA')) {
        audio.playUiClick();
        if (pauseIdx === 0) { lastTickMs = performance.now(); screen = 'playing'; }
        else if (pauseIdx === 1) {
          if (isMultiplayerMatch) { optionsReturnScreen = 'paused'; screen = 'options'; }
          else startSinglePlayerMatch(spConfig);
        } else if (pauseIdx === 2) {
          if (isMultiplayerMatch) { mpLastSession = null; mpReconnectAtMs = 0; net.leaveRoom(); isMultiplayerMatch = false; screen = 'mp_menu'; audio.playMenuMusic(); }
          else { optionsReturnScreen = 'paused'; screen = 'options'; }
        } else if (pauseIdx === 3) {
          if (isMultiplayerMatch) { mpLastSession = null; mpReconnectAtMs = 0; net.leaveRoom(); }
          engine = null; isMultiplayerMatch = false; screen = 'title'; audio.playMenuMusic();
        } else {
          running = false; break;
        }
      }
      const { vw: vwP, vh: vhP } = getViewDims();
      const packScale = profile.hdMode ? hdScale : 1;
      const scaleRatio = SCREEN_W / (vwP * packScale);
      beginFrame();
      if (levelP) {
        ctx.setTransform(scaleRatio, 0, 0, scaleRatio, 0, 0);
        renderer.renderGame(ctx, vwP, vhP, levelP, snapP, prevSnap, 1, mySlot, {
          hdMode: profile.hdMode,
          detailLevel: 2,
          smoothInterp: false,
          showNametags: isMultiplayerMatch,
          showScoreboard: false,
          isMultiplayer: isMultiplayerMatch,
          pingMs: isMultiplayerMatch ? Math.max(0, mpPingMs) : 0,
          bgTheme,
          tileTheme,
          lookDown: false,
          enhancedFx: profile.enhancedFx,
          bloodMode: profile.bloodMode,
          showRadar: profile.showRadar,
          cameraMode: 'centered',
          touchPadVisible: false,
          frozen: true,
        });
      }
      drawPauseOverlay();
      endFrame();
      renderedThisIter = true;
    } else if (screen === 'postmatch' && currSnap) {
      const { dv } = getMenuDelta(pad, now);
      if (dv !== 0) {
        postIdx = (postIdx + dv + 3) % 3;
        audio.playUiClick();
      }
      if (pressed(pad, 'btnA') || pressed(pad, 'start')) {
        audio.playUiClick();
        if (isMultiplayerMatch) {
          if (postIdx === 0) screen = mpCurrentRoom ? 'mp_lobby' : 'mp_menu';
          else if (postIdx === 1) { net.leaveRoom(); screen = 'mp_menu'; }
          else { net.leaveRoom(); isMultiplayerMatch = false; screen = 'title'; audio.playMenuMusic(); }
        } else {
          if (postIdx === 0) startSinglePlayerMatch(spConfig);
          else if (postIdx === 1) {
            const valid = getValidMapsForMode(spConfig.mode);
            const cur = Math.max(0, valid.indexOf(spConfig.mapIndex));
            spConfig.mapIndex = valid[(cur + 1) % valid.length];
            startSinglePlayerMatch(spConfig);
          } else {
            engine = null; screen = 'title'; audio.playMenuMusic();
          }
        }
      }
      beginFrame();
      drawPostMatchOverlay(currSnap);
      endFrame();
      renderedThisIter = true;
    }

    prevPad = pad;
    frameCount++;
    if (opts.maxFrames && frameCount >= opts.maxFrames) break;

    if (renderedThisIter) {
      await new Promise((r) => nodeSetImmediate(r));
    } else {
      await new Promise((r) => nodeSetTimeout(r, 2));
    }
  }

  saveProfile(confDir, profile);
  net.disconnect();
  audio.dispose();
  native.runtime.quit();
}
