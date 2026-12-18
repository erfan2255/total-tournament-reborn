import { GameDataAssets, parseGameDataAssets } from '../shared/assets';

export interface SpritePack {
  scale: number; // 1 for classic, 4 for HD remaster
  images: Record<string, HTMLImageElement>;
  unitSheets: (HTMLImageElement | HTMLCanvasElement)[]; // 0..8 original, 9..13 flipped u0..u4
  hudSheets: HTMLImageElement[]; // s0, s1
  tileSheets: HTMLImageElement[]; // l0, l1, l2, l3
  bgImages: HTMLImageElement[]; // bg0, bg1, bg2, bg3
  fontImage: HTMLImageElement;
}

export interface ClientAssets {
  data: GameDataAssets;
  classic: SpritePack;
  hd: SpritePack;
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

const HD_WEBP_NAMES = new Set(['bg0', 'bg1', 'bg2', 'bg3', 'li1', 'li2', 'or']);

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Failed to load ${url}: ${String(e)}`));
    img.src = url;
  });
}

function flipHorizontal(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  ctx.translate(img.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(img, 0, 0);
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

export async function loadClientAssets(
  onProgress?: (pct: number) => void
): Promise<ClientAssets> {
  const total = DATA_NAMES.length + IMG_NAMES.length * 2;
  let loaded = 0;
  const bump = () => {
    loaded++;
    onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
  };

  const dataFiles: Record<string, Uint8Array> = {};
  const classicImgs: Record<string, HTMLImageElement> = {};
  const hdImgs: Record<string, HTMLImageElement> = {};

  await Promise.all([
    ...DATA_NAMES.map(async (name) => {
      const res = await fetch(`/assets/data/${name}.bin`);
      dataFiles[name] = new Uint8Array(await res.arrayBuffer());
      bump();
    }),
    ...IMG_NAMES.map(async (name) => {
      classicImgs[name] = await loadImage(`/assets/img/${name}.png`);
      bump();
    }),
    ...IMG_NAMES.map(async (name) => {
      const ext = HD_WEBP_NAMES.has(name) ? 'webp' : 'png';
      hdImgs[name] = await loadImage(`/assets/hd/${name}.${ext}`);
      bump();
    }),
  ]);

  const data = parseGameDataAssets(dataFiles);

  return {
    data,
    classic: buildPack(classicImgs, 1),
    hd: buildPack(hdImgs, 4),
  };
}
