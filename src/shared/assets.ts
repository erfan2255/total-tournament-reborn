import { GameMode } from './types';

export interface FontGlyph {
  x: number;
  y: number;
  w: number;
  h: number;
  xoff: number;
  yoff: number;
}

export interface HudSpriteRect {
  x: number;
  y: number;
  w: number;
  h: number;
  xoff: number;
  yoff: number;
  sheet: number;
}

export interface TileDef {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  floorOffset: number; // aJ[6] (signed)
  slope: number; // aJ[9] (signed: 0, 2, -2)
  sheet: number; // aJ[10]
}

export interface UnitSpriteRect {
  x: number;
  y: number;
  w: number;
  h: number;
  xoff: number;
  yoff: number;
  sheet: number;
}

export interface LevelPickupDef {
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  type: number; // 0=HP, 1=Armor, 2..6=Ammo, 7=Quad, 9..12=Weapons
}

export interface LevelData {
  width: number; // tiles (bH)
  height: number; // tiles (bI)
  tiles: Uint8Array[]; // cR[x][y]
  waypoints: Int8Array[]; // cO[x][y]
  pickups: LevelPickupDef[];
  flagInit: [[number, number], [number, number]]; // aU[0..1][0..1]
  flagBase: [[number, number], [number, number]]; // aW[0..1][0..1]
  spawnsFfa: [number, number][]; // ck
  spawnsSoldier: [number, number][]; // cj (-2)
  spawnsMutant: [number, number][]; // ci (-3)
}

export interface GameDataAssets {
  fontGlyphs: FontGlyph[]; // cf
  hudSprites: HudSpriteRect[]; // ccs
  tiles: TileDef[]; // cc
  unitSprites: UnitSpriteRect[]; // cu2 (1-indexed, index 0 empty)
  animFrames: number[][]; // ca (aH)
  weaponTables: number[][]; // mua (bX)
  aiRules: Int8Array[]; // wlg (cP, 16x6)
  objPrefabs: Uint8Array[]; // obj0 (73x25)
  levelsRaw: Uint8Array; // ll
  waypointsRaw: Uint8Array; // wpn
  menuTexts: string[][]; // text
  aboutText: string; // text1
  helpText: string; // text2
  descTexts: string[]; // text3
  uiStrings: string[]; // text4
}

function toSignedByte(b: number): number {
  return b > 127 ? b - 256 : b;
}

export function decodeWin1251(raw: Uint8Array): string {
  const start = raw.length > 0 && raw[0] === 95 ? 2 : 0;
  let end = raw.length;
  for (let i = start; i < raw.length; i++) {
    if (raw[i] === 0) {
      end = i;
      break;
    }
  }
  const chars: string[] = [];
  for (let i = start; i < end; i++) {
    const b = raw[i];
    if (b === 32 || b < 10) {
      chars.push(' ');
    } else if (b >= 192 && b <= 255) {
      chars.push(String.fromCharCode(b + 848));
    } else {
      chars.push(String.fromCharCode(b));
    }
  }
  return chars.join('');
}

export function parseMenuTable(text: string): string[][] {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.length > 0);
  return lines.map((line) => line.split('='));
}

export function parseGameDataAssets(files: Record<string, Uint8Array>): GameDataAssets {
  // 1. cf (font glyphs, 6 bytes each)
  const cf = files['cf'];
  const fontCount = Math.floor(cf.length / 6);
  const fontGlyphs: FontGlyph[] = [];
  for (let i = 0; i < fontCount; i++) {
    const o = i * 6;
    fontGlyphs.push({
      x: toSignedByte(cf[o]),
      y: toSignedByte(cf[o + 1]),
      w: toSignedByte(cf[o + 2]),
      h: toSignedByte(cf[o + 3]),
      xoff: toSignedByte(cf[o + 4]),
      yoff: toSignedByte(cf[o + 5]),
    });
  }

  // 2. ccs (HUD sprites, 7 bytes each)
  const ccs = files['ccs'];
  const hudCount = Math.floor(ccs.length / 7);
  const hudSprites: HudSpriteRect[] = [];
  for (let i = 0; i < hudCount; i++) {
    const o = i * 7;
    hudSprites.push({
      x: ccs[o],
      y: ccs[o + 1],
      w: ccs[o + 2],
      h: ccs[o + 3],
      xoff: toSignedByte(ccs[o + 4]),
      yoff: toSignedByte(ccs[o + 5]),
      sheet: ccs[o + 6],
    });
  }

  // 3. cc (Tile defs, 11 bytes each)
  const cc = files['cc'];
  const tileCount = Math.floor(cc.length / 11);
  const tiles: TileDef[] = [];
  for (let i = 0; i < tileCount; i++) {
    const o = i * 11;
    tiles.push({
      sx: cc[o],
      sy: cc[o + 1],
      sw: cc[o + 2],
      sh: cc[o + 3],
      dx: toSignedByte(cc[o + 4]),
      dy: toSignedByte(cc[o + 5]),
      floorOffset: toSignedByte(cc[o + 6]),
      slope: toSignedByte(cc[o + 9]),
      sheet: cc[o + 10],
    });
  }

  // 4. cu2 (Unit/item/effect sprites, 7 bytes each, 1-indexed)
  const cu2 = files['cu2'];
  const unitSpriteCount = Math.floor(cu2.length / 7);
  const unitSprites: UnitSpriteRect[] = [
    { x: 0, y: 0, w: 0, h: 0, xoff: 0, yoff: 0, sheet: 0 },
  ];
  for (let i = 1; i < unitSpriteCount; i++) {
    const o = i * 7;
    unitSprites.push({
      x: toSignedByte(cu2[o]),
      y: toSignedByte(cu2[o + 1]),
      w: toSignedByte(cu2[o + 2]),
      h: toSignedByte(cu2[o + 3]),
      xoff: toSignedByte(cu2[o + 4]),
      yoff: toSignedByte(cu2[o + 5]),
      sheet: toSignedByte(cu2[o + 6]),
    });
  }

  // 5. ca (Composite anim frames, 24 bytes each)
  const ca = files['ca'];
  const frameCount = Math.floor(ca.length / 24);
  const fullFrames = new Set([79, 90, 91, 108, 109, 110, 189, 200, 201, 207, 218, 219]);
  const animFrames: number[][] = [];
  let lastLen = 1;
  for (let f = 0; f < frameCount; f++) {
    const base = f * 24;
    if (fullFrames.has(f)) {
      lastLen = 24;
    }
    let len = lastLen;
    for (let k = 0; k < 24; k += 3) {
      if (ca[base + k] === 0 && ca[base + k + 1] === 0 && ca[base + k + 2] === 0) {
        len = k;
        break;
      }
    }
    lastLen = len;
    const arr: number[] = [];
    for (let k = 0; k < len; k++) {
      let val = toSignedByte(ca[base + k]);
      if (k % 3 === 2) {
        if (val > 60 && val < 65) {
          val = 0;
        }
        if (val < 0) {
          val += 256;
        }
      }
      arr.push(val);
    }
    animFrames.push(arr);
  }

  // 6. mua (Weapon/unit anim table, 25 bytes each)
  const mua = files['mua'];
  const muaRows = Math.floor(mua.length / 25);
  const weaponTables: number[][] = [];
  for (let r = 0; r < muaRows; r++) {
    const row: number[] = [];
    const base = r * 25;
    for (let c = 0; c < 25; c++) {
      let v = toSignedByte(mua[base + c]);
      if (c === 0 && v < 0) v += 256;
      row.push(v);
    }
    weaponTables.push(row);
  }

  // 7. wlg (AI decision table, 16x6 signed bytes)
  const wlg = files['wlg'];
  const aiRules: Int8Array[] = [];
  for (let r = 0; r < 16; r++) {
    const row = new Int8Array(6);
    for (let c = 0; c < 6; c++) {
      row[c] = toSignedByte(wlg[r * 6 + c]);
    }
    aiRules.push(row);
  }

  // 8. obj0 (5x5 tile prefabs)
  const obj0 = files['obj0'];
  const objCount = Math.floor(obj0.length / 25);
  const objPrefabs: Uint8Array[] = [];
  for (let i = 0; i < objCount; i++) {
    objPrefabs.push(obj0.slice(i * 25, i * 25 + 25));
  }

  // English-only localization (replacing original Russian J2ME strings)
  const menuTexts: string[][] = [
    ['YES', 'NO', 'ENABLE SOUND?'],
    ['RESUME', 'STATS', 'RESTART', 'SOUND ', 'DETAIL ', 'MAIN MENU', 'EXIT'],
    ['VIBRATE ', 'SOUND ', 'BACK'],
    ['NEW GAME', 'OPTIONS', 'HELP', 'ABOUT', 'EXIT'],
    ['SOLDIER', 'MUTANT', 'BACK', 'NEXT'],
    ['DEATHMATCH', 'TEAM DM', 'SURVIVAL', 'CAPTURE FLAG', 'LAST HERO', 'BACK'],
    ['FRAGS', 'TIME', 'PLAYERS', 'BALANCE', 'DEATHMATCH'],
    ['FRAGS', 'TIME', 'PLAYERS', 'BALANCE', 'TEAM DM'],
    ['DEATHS', 'TIME', 'PLAYERS', 'BALANCE', 'SURVIVAL'],
    ['FLAGS', 'TIME', 'PLAYERS', 'BALANCE', 'CAPTURE FLAG'],
    ['ROUNDS', 'TIME', 'PLAYERS', 'BALANCE', 'LAST HERO'],
  ];

  const aboutText = [
    'ABOUT',
    '|* TOTAL TOURNAMENT *',
    '',
    'ORIGINAL (C) NET LIZARD 2008',
    'WEB & MULTIPLAYER HD EDITION',
    '',
    '5 ARENA MODES',
    '11 CLASSIC MAPS',
    '6 WEAPONS + QUAD DAMAGE',
    'LAN & ONLINE MULTIPLAYER',
  ].join('\n');

  const helpText = [
    'HELP',
    '|* TOTAL TOURNAMENT *',
    '',
    '2D ARENA SHOOTER WITH 5 MODES:',
    '',
    'DEATHMATCH - FREE FOR ALL. SCORE THE MOST FRAGS!',
    '',
    'TEAM DM - SOLDIERS VS MUTANTS TEAM BATTLE.',
    '',
    'SURVIVAL - STAY ALIVE! FEWEST DEATHS WINS.',
    '',
    'CAPTURE FLAG - STEAL THE ENEMY FLAG AND RETURN IT TO BASE.',
    '',
    'LAST HERO - ONE LIFE PER ROUND. BE THE LAST STANDING!',
  ].join('\n');

  const descTexts: string[] = [
    'FRAG LIMIT NEEDED TO WIN THE MATCH.',
    'MATCH TIME LIMIT IN MINUTES.',
    'TOTAL PLAYERS IN THE ARENA.',
    'SOLDIERS VS MUTANTS TEAM BALANCE.',
    'FLAG CAPTURES NEEDED TO WIN.',
    'MATCH ENDS WHEN A PLAYER HITS THIS DEATH LIMIT.',
    'NUMBER OF ROUNDS. ONE LIFE PER ROUND!',
    'FREE FOR ALL! ELIMINATE AS MANY ENEMIES AS POSSIBLE.',
    'SOLDIERS VS MUTANTS. DOMINATE WITH YOUR TEAM!',
    'FREE FOR ALL! THE MOST RESILIENT FIGHTER WINS.',
    'STEAL THE ENEMY FLAG AND BRING IT TO YOUR BASE!',
    'SURVIVE TO BE THE LAST FIGHTER STANDING!',
  ];

  const uiStrings: string[] = [
    'OFF',
    'ON',
    'PLEASE WAIT...',
    'LOAD COMPLETE',
    'ROUND ',
    'LOADING...',
  ];

  return {
    fontGlyphs,
    hudSprites,
    tiles,
    unitSprites,
    animFrames,
    weaponTables,
    aiRules,
    objPrefabs,
    levelsRaw: files['ll'],
    waypointsRaw: files['wpn'],
    menuTexts,
    aboutText,
    helpText,
    descTexts,
    uiStrings,
  };
}

function buildCustomRebornArena(assets: GameDataAssets, levelIndex: number): LevelData {
  // Custom Reborn 3.1 Arenas (indices 11..14) — engineered using 100% authentic 2008 Net Lizard tile grammar!
  let width = 96;
  let height = 22;
  if (levelIndex === 11) {
    width = 96;
    height = 24; // 12. SKY CITADEL (vertical multi-tier spire)
  } else if (levelIndex === 12) {
    width = 120;
    height = 22; // 13. TWIN FORTRESS (symmetrical Mega CTF)
  } else if (levelIndex === 13) {
    width = 88;
    height = 20; // 14. THE GAUNTLET (fast competitive symmetrical arena)
  } else {
    width = 144;
    height = 24; // 15. TITAN COLOSSEUM (massive 32-player colosseum)
  }

  const tiles: Uint8Array[] = [];
  const waypoints: Int8Array[] = [];
  for (let x = 0; x < width; x++) {
    tiles.push(new Uint8Array(height));
    waypoints.push(new Int8Array(height));
  }

  const pickups: LevelPickupDef[] = [];
  const spawnsFfa: [number, number][] = [];
  const spawnsSoldier: [number, number][] = [];
  const spawnsMutant: [number, number][] = [];

  // Deterministic pseudo-random helper for authentic industrial brick & slime variation
  const hash = (x: number, y: number) => Math.abs((x * 73 + y * 137 + levelIndex * 31) % 97);

  // 1. Authentic Solid Ground Island / Foundation (surface row 11, 1/2/3..., 12 + brick walls 28/27/21 & 29/30/22 down to floor!)
  const island = (x1: number, x2: number, yTop: number) => {
    const a = Math.max(0, Math.min(width - 1, x1));
    const b = Math.max(0, Math.min(width - 1, x2));
    if (b - a < 2 || yTop < 3 || yTop >= height - 1) return;
    const fillIds = [5, 6, 7, 8, 13, 14];
    const leftWallIds = [28, 27, 21];
    const rightWallIds = [29, 30, 22];

    for (let x = a; x <= b; x++) {
      if (x === a && a > 0) {
        tiles[x][yTop] = 11; // Authentic left ground cap
      } else if (x === b && b < width - 1) {
        tiles[x][yTop] = 12; // Authentic right ground cap
      } else {
        const h = hash(x, yTop);
        tiles[x][yTop] = h % 5 === 0 ? 3 : h % 2 === 0 ? 1 : 2;
      }

      // Solid foundation masonry all the way down to bottom row so ground NEVER floats in thin air!
      for (let y = yTop + 1; y < height; y++) {
        if (x === a && a > 0) {
          tiles[x][y] = leftWallIds[(y - yTop - 1) % leftWallIds.length];
        } else if (x === b && b < width - 1) {
          tiles[x][y] = rightWallIds[(y - yTop - 1) % rightWallIds.length];
        } else {
          tiles[x][y] = fillIds[hash(x, y) % fillIds.length];
        }
      }
    }
  };

  // 2. Authentic Elevated Sky Bridge / Catwalk (left cap 44, seamless middle 42, right cap 45 + underside drips 24/31!)
  const bridge = (x1: number, x2: number, y: number, withDrips = true) => {
    const a = Math.max(1, Math.min(width - 2, x1));
    const b = Math.max(1, Math.min(width - 2, x2));
    if (b - a < 2 || y < 2 || y >= height - 2) return;
    for (let x = a; x <= b; x++) {
      if (x === a) tiles[x][y] = 44; // Authentic left bridge end cap
      else if (x === b) tiles[x][y] = 45; // Authentic right bridge end cap
      else tiles[x][y] = 42; // Seamless middle bridge deck!

      // Optional subtle hanging pipes/slime directly beneath middle spans
      if (withDrips && x > a + 1 && x < b - 1 && y + 1 < height - 1 && tiles[x][y + 1] === 0) {
        const h = hash(x, y + 11);
        if (h % 6 === 0) tiles[x][y + 1] = 24;
        else if (h % 9 === 0) tiles[x][y + 1] = 31;
      }
    }
  };

  // 3. Authentic Steel Truss Support Girder (46 mounting bracket directly under bridge + 47 truss column down to floor!)
  // NEVER floats in mid-air and NEVER uses solid masonry brick tile 6!
  const girder = (x: number, yBridge: number) => {
    if (x < 2 || x >= width - 2 || yBridge < 2 || yBridge >= height - 2) return;
    // Only attach if there is actually a bridge tile at (x, yBridge)
    const topTid = tiles[x][yBridge];
    if (topTid !== 42 && topTid !== 44 && topTid !== 45) return;
    // Place mounting bracket 46 directly below bridge, then 47 truss columns down until hitting solid ground or bottom
    for (let y = yBridge + 1; y < height; y++) {
      const existing = tiles[x][y];
      const existingDef = assets.tiles[existing];
      // Stop cleanly once column hits a solid ground surface (floorOffset === 5) or masonry
      if (existing !== 0 && existing !== 24 && existing !== 31 && existing !== 46 && existing !== 47) {
        if (existingDef && existingDef.floorOffset === 4) {
          // Passing through a lower elevated bridge: add bracket right below it on next iteration
          continue;
        }
        break;
      }
      const aboveTid = tiles[x][y - 1];
      tiles[x][y] = aboveTid === 42 || aboveTid === 44 || aboveTid === 45 ? 46 : 47;
    }
  };

  // 4. Authentic Sky Clouds (drifts seamlessly at 60 FPS via tiles 60..65!)
  const cloud = (x: number, y: number, midSpan = 2) => {
    if (y < 1 || y + 1 >= height - 6) return;
    const totalW = midSpan + 2;
    if (x < 1 || x + totalW >= width - 1) return;
    // Only paint cloud into empty sky tiles so it never overlaps structures
    for (let dx = 0; dx < totalW; dx++) {
      if (tiles[x + dx][y] !== 0 || tiles[x + dx][y + 1] !== 0) return;
    }
    tiles[x][y] = 60;
    tiles[x][y + 1] = 61;
    for (let dx = 1; dx <= midSpan; dx++) {
      tiles[x + dx][y] = 62;
      tiles[x + dx][y + 1] = 63;
    }
    tiles[x + totalW - 1][y] = 64;
    tiles[x + totalW - 1][y + 1] = 65;
  };

  const addPickup = (tx: number, ty: number, itemType: number) => {
    if (tx < 2 || tx >= width - 2 || ty < 2 || ty >= height - 1) return;
    const sprW = assets.unitSprites[itemType + 69]?.w ?? 16;
    pickups.push({
      tileX: tx,
      tileY: ty,
      x: (tx << 4) + ((16 - sprW) >> 1),
      y: ty << 4,
      type: itemType,
    });
  };

  const addSpawn = (tx: number, ty: number, team: 'both' | 'soldier' | 'mutant' = 'both') => {
    const sx = Math.max(2, Math.min(width - 3, tx));
    const sy = Math.max(2, Math.min(height - 3, ty));
    spawnsFfa.push([sx, sy]);
    if (team === 'soldier' || team === 'both') spawnsSoldier.push([sx, sy]);
    if (team === 'mutant' || team === 'both') spawnsMutant.push([sx, sy]);
  };

  let flagInit: [[number, number], [number, number]] = [
    [12 * 16, 16 * 16],
    [(width - 13) * 16, 16 * 16],
  ];
  let flagBase: [[number, number], [number, number]] = [
    [12 * 16, 18 * 16],
    [(width - 13) * 16, 18 * 16],
  ];

  const mid = width >> 1;

  if (levelIndex === 11) {
    // 12. SKY CITADEL — Vertical 5-Tier Citadel with Crown Quad Damage
    // Solid fortified ground flanks + grounded central island
    island(0, 26, 20);
    island(width - 27, width - 1, 20);
    island(32, width - 33, 20);

    // Tier 2 elevated catwalks
    bridge(6, 20, 17);
    bridge(width - 21, width - 7, 17);
    bridge(26, 38, 17);
    bridge(width - 39, width - 27, 17);

    // Tier 3 (Mid-level sky bridges)
    bridge(14, 30, 14);
    bridge(width - 31, width - 15, 14);
    bridge(mid - 11, mid + 11, 14);

    // Tier 4 (Sniper perches)
    bridge(24, 36, 11);
    bridge(width - 37, width - 25, 11);

    // Tier 5 (Crown Spire — Quad Damage!)
    bridge(mid - 8, mid + 8, 8);

    // Cleanly anchored steel truss support girders
    for (const [px, py] of [
      [8, 17], [18, 17], [28, 17], [36, 17],
      [16, 14], [28, 14], [mid - 9, 14], [mid + 9, 14],
      [26, 11], [34, 11], [mid - 6, 8], [mid + 6, 8],
    ]) {
      girder(px, py);
      girder(width - 1 - px, py);
    }

    // Drifting sky clouds
    for (const [cx, cy, span] of [[5, 2, 3], [22, 4, 2], [40, 2, 4], [62, 4, 3], [80, 2, 3]]) {
      cloud(cx, cy, span);
    }

    // Symmetrical CTF bases on lower outer wings
    flagBase = [[10 * 16, 20 * 16], [(width - 11) * 16, 20 * 16]];
    flagInit = [[10 * 16, 18 * 16], [(width - 11) * 16, 18 * 16]];

    // Pickups
    addPickup(mid, 8, 7); // Crown Quad Damage!
    addPickup(mid, 14, 10); // Rocket Launcher center
    addPickup(mid - 6, 20, 0);
    addPickup(mid + 6, 20, 0);
    addPickup(29, 11, 12); // Railgun left high
    addPickup(width - 30, 11, 12); // Railgun right high
    addPickup(22, 14, 11); // Plasma left
    addPickup(width - 23, 14, 11); // Plasma right
    addPickup(14, 17, 9); // Shotgun left
    addPickup(width - 15, 17, 9); // Shotgun right
    addPickup(18, 20, 1); // Armor
    addPickup(width - 19, 20, 1);
    addPickup(32, 17, 4); // Rocket ammo
    addPickup(width - 33, 17, 4);
    addPickup(24, 14, 5); // Plasma ammo
    addPickup(width - 25, 14, 5);
    addPickup(33, 11, 6); // Railgun ammo
    addPickup(width - 34, 11, 6);
    addPickup(10, 17, 3); // Shotgun ammo
    addPickup(width - 11, 17, 3);
    addPickup(mid, 20, 0); // Medkit
    addPickup(mid - 7, 14, 1); // Mid Armor
    addPickup(mid + 7, 14, 1);

    // Spread spawns
    for (const [x, y] of [
      [5, 19], [14, 19], [22, 19], [12, 16], [30, 16], [20, 13], [28, 10],
    ]) {
      addSpawn(x, y, 'soldier');
      addSpawn(width - 1 - x, y, 'mutant');
    }
    addSpawn(mid - 5, 13, 'both');
    addSpawn(mid + 5, 13, 'both');
  } else if (levelIndex === 12) {
    // 13. TWIN FORTRESS — Symmetrical Mega CTF & 32-Player Team War
    // Solid ground fortresses + central underpass island
    island(0, 34, 19);
    island(width - 35, width - 1, 19);
    island(40, width - 41, 19);

    // Fortress 2nd story
    bridge(4, 28, 16);
    bridge(width - 29, width - 5, 16);
    bridge(32, 46, 16);
    bridge(width - 47, width - 33, 16);

    // Central War Bridge (Tier 3)
    bridge(10, 26, 13);
    bridge(width - 27, width - 11, 13);
    bridge(mid - 20, mid + 20, 13);

    // High Sniper Overpass (Tier 4)
    bridge(18, 34, 10);
    bridge(width - 35, width - 19, 10);
    bridge(mid - 10, mid + 10, 10);

    // Clean anchored girder architecture
    for (const [px, py] of [
      [7, 16], [16, 16], [26, 16], [35, 16], [44, 16],
      [13, 13], [23, 13], [mid - 17, 13], [mid - 6, 13],
      [21, 10], [31, 10], [mid - 8, 10],
    ]) {
      girder(px, py);
      girder(width - 1 - px, py);
    }

    // Drifting sky clouds
    for (const [cx, cy, span] of [[6, 2, 3], [26, 4, 2], [46, 2, 4], [70, 4, 3], [92, 2, 3], [108, 4, 2]]) {
      cloud(cx, cy, span);
    }

    flagBase = [[10 * 16, 19 * 16], [(width - 11) * 16, 19 * 16]];
    flagInit = [[10 * 16, 17 * 16], [(width - 11) * 16, 17 * 16]];

    // Rich symmetrical weapon & powerup layout
    addPickup(mid, 19, 7); // Underpass Quad Damage (high risk, high reward!)
    addPickup(mid, 10, 12); // Overpass Railgun
    addPickup(mid - 12, 13, 10); // Rockets on central bridge
    addPickup(mid + 12, 13, 10);
    addPickup(mid, 13, 0); // Bridge Medkit
    addPickup(24, 10, 11); // Plasma
    addPickup(width - 25, 10, 11);
    addPickup(18, 16, 9); // Shotgun
    addPickup(width - 19, 16, 9);
    addPickup(22, 19, 1); // Armor
    addPickup(width - 23, 19, 1);
    addPickup(38, 16, 0); // Medkits
    addPickup(width - 39, 16, 0);
    addPickup(16, 13, 4); // Rocket ammo
    addPickup(width - 17, 13, 4);
    addPickup(28, 10, 5); // Plasma ammo
    addPickup(width - 29, 10, 5);
    addPickup(mid - 6, 10, 6); // Railgun ammo
    addPickup(mid + 6, 10, 6);
    addPickup(12, 16, 3); // Shotgun ammo
    addPickup(width - 13, 16, 3);
    addPickup(mid - 8, 19, 1);
    addPickup(mid + 8, 19, 1);

    for (const [x, y] of [
      [5, 18], [15, 18], [26, 18], [10, 15], [22, 15], [36, 15], [16, 12], [24, 9],
    ]) {
      addSpawn(x, y, 'soldier');
      addSpawn(width - 1 - x, y, 'mutant');
    }
  } else if (levelIndex === 13) {
    // 14. THE GAUNTLET — Fast Competitive Symmetrical Arena (Instagib / DM Perfection)
    // Solid ground flanking pads + solid central acid island
    island(0, 24, 17);
    island(width - 25, width - 1, 17);
    island(mid - 8, mid + 8, 17);

    // Mid stepping catwalks (fast jump lanes!)
    bridge(10, 22, 14);
    bridge(width - 23, width - 11, 14);
    bridge(26, 36, 14);
    bridge(width - 37, width - 27, 14);

    // Main Duel Sky Catwalk
    bridge(16, width - 17, 11);

    // Top Railgun Perch
    bridge(mid - 9, mid + 9, 8);

    // Clean anchored support girders underneath every elevated span
    for (const [px, py] of [
      [12, 14], [20, 14], [28, 14], [34, 14],
      [19, 11], [31, 11], [mid - 6, 8], [mid + 6, 8],
    ]) {
      girder(px, py);
      girder(width - 1 - px, py);
    }

    // Drifting sky clouds
    for (const [cx, cy, span] of [[4, 2, 3], [22, 3, 2], [41, 1, 3], [60, 3, 2], [75, 2, 3]]) {
      cloud(cx, cy, span);
    }

    flagBase = [[8 * 16, 17 * 16], [(width - 9) * 16, 17 * 16]];
    flagInit = [[8 * 16, 15 * 16], [(width - 9) * 16, 15 * 16]];

    addPickup(mid, 8, 12); // Top Railgun
    addPickup(mid, 17, 7); // Acid Island Quad Damage!
    addPickup(mid, 11, 10); // Center Rocket
    addPickup(mid - 16, 11, 11); // Plasma
    addPickup(mid + 16, 11, 11);
    addPickup(15, 14, 9); // Shotgun
    addPickup(width - 16, 14, 9);
    addPickup(31, 14, 0); // Medkits
    addPickup(width - 32, 14, 0);
    addPickup(10, 17, 0); // Outer base Medkits
    addPickup(width - 11, 17, 0);
    addPickup(18, 17, 1); // Armor
    addPickup(width - 19, 17, 1);
    addPickup(mid - 8, 11, 4); // Rocket ammo
    addPickup(mid + 8, 11, 4);
    addPickup(mid - 22, 11, 5); // Plasma ammo
    addPickup(mid + 22, 11, 5);
    addPickup(mid - 5, 8, 6); // Railgun ammo
    addPickup(mid + 5, 8, 6);
    addPickup(19, 14, 3); // Shotgun ammo
    addPickup(width - 20, 14, 3);

    for (const [x, y] of [
      [5, 16], [14, 16], [21, 16], [15, 13], [30, 13], [22, 10], [34, 10],
    ]) {
      addSpawn(x, y, 'soldier');
      addSpawn(width - 1 - x, y, 'mutant');
    }
  } else {
    // 15. TITAN COLOSSEUM — Massive 144-Tile 4-Tier Mega Arena for 24–32 Players!
    // Broad solid grounded combat islands with tactical abyss pits
    island(0, 34, 21);
    island(38, 66, 21);
    island(78, 106, 21);
    island(110, width - 1, 21);

    // Tier 2 (Continuous flanking sky bridges)
    bridge(6, 28, 18);
    bridge(32, 54, 18);
    bridge(mid - 12, mid + 12, 18);
    bridge(width - 55, width - 33, 18);
    bridge(width - 29, width - 7, 18);

    // Tier 3 (High combat walkways)
    bridge(16, 40, 15);
    bridge(46, 66, 15);
    bridge(width - 67, width - 47, 15);
    bridge(width - 41, width - 17, 15);

    // Tier 4 (Twin Sky Balconies + Crown Overpass)
    bridge(26, 44, 12);
    bridge(mid - 18, mid + 18, 12);
    bridge(width - 45, width - 27, 12);

    // Tier 5 (Top Sniper Crown)
    bridge(mid - 8, mid + 8, 9);

    // Clean steel truss support girders under every bridge tier
    for (const [px, py] of [
      [10, 18], [24, 18], [36, 18], [50, 18], [mid - 9, 18],
      [20, 15], [36, 15], [50, 15], [62, 15],
      [30, 12], [41, 12], [mid - 14, 12], [mid - 6, 9],
    ]) {
      girder(px, py);
      girder(width - 1 - px, py);
    }

    // Drifting sky clouds across the massive 144-tile sky
    for (const [cx, cy, span] of [
      [6, 2, 3], [24, 4, 3], [44, 2, 4], [66, 3, 3],
      [88, 2, 4], [110, 4, 3], [128, 2, 3],
    ]) {
      cloud(cx, cy, span);
    }

    flagBase = [[12 * 16, 21 * 16], [(width - 13) * 16, 21 * 16]];
    flagInit = [[12 * 16, 19 * 16], [(width - 13) * 16, 19 * 16]];

    // Abundant pickups for 32-player mayhem
    addPickup(mid, 9, 7); // Crown Quad
    addPickup(mid, 18, 7); // Lower Center Quad
    addPickup(35, 12, 12); // Railguns
    addPickup(width - 36, 12, 12);
    addPickup(mid - 10, 12, 10); // Rockets
    addPickup(mid + 10, 12, 10);
    addPickup(55, 15, 11); // Plasma
    addPickup(width - 56, 15, 11);
    addPickup(24, 15, 10);
    addPickup(width - 25, 15, 10);
    addPickup(18, 18, 9); // Shotguns
    addPickup(width - 19, 18, 9);
    for (const mx of [24, 52, width - 53, width - 25]) {
      addPickup(mx, 21, 0); // Ground Medkits (verified decks)
    }
    addPickup(mid - 8, 12, 0); // Upper Center Medkit (verified deck)
    addPickup(mid + 8, 12, 0);
    for (const ax of [16, 44, mid - 6, mid + 6, width - 45, width - 17]) {
      addPickup(ax, 18, 1); // Armor
    }
    addPickup(30, 21, 4);
    addPickup(width - 31, 21, 4);
    addPickup(48, 18, 3); // Shotgun ammo
    addPickup(width - 49, 18, 3);
    addPickup(50, 15, 5); // Plasma ammo
    addPickup(width - 51, 15, 5);
    addPickup(60, 15, 6);
    addPickup(width - 61, 15, 6);

    // 28 spread-out spawns across all 4 tiers!
    for (const [x, y] of [
      [5, 20], [16, 20], [28, 20], [44, 20], [58, 20],
      [10, 17], [22, 17], [40, 17], [50, 17],
      [20, 14], [34, 14], [56, 14],
      [34, 11], [62, 11],
    ]) {
      addSpawn(x, y, 'soldier');
      addSpawn(width - 1 - x, y, 'mutant');
    }
  }

  return {
    width,
    height,
    tiles,
    waypoints,
    pickups,
    flagInit,
    flagBase,
    spawnsFfa,
    spawnsSoldier,
    spawnsMutant,
  };
}

export function loadLevelData(assets: GameDataAssets, levelIndex: number, mode: GameMode): LevelData {
  if (levelIndex >= 11) {
    return buildCustomRebornArena(assets, levelIndex);
  }
  const ll = assets.levelsRaw;
  const len = ll.length;
  let pos = -1;
  if (levelIndex === 0) {
    pos = 0;
  } else {
    let zeroBlocks = 0;
    let foundLevel = 0;
    let i = 9;
    while (i < len) {
      if (ll[i] === 0 && ll[i + 1] === 0 && ll[i + 2] === 0) {
        zeroBlocks++;
      }
      if (zeroBlocks === 4) {
        foundLevel++;
        if (foundLevel === levelIndex) {
          pos = i + 3;
          break;
        }
        i += 9;
        zeroBlocks = 0;
      }
      i += 3;
    }
  }
  if (pos < 0 || pos >= len) {
    pos = 0;
  }

  const width = ll[pos];
  const height = ll[pos + 1];

  const tiles: Uint8Array[] = [];
  for (let x = 0; x < width; x++) {
    tiles.push(new Uint8Array(height));
  }

  // Pickups
  let idx = pos + 9;
  const pickups: LevelPickupDef[] = [];
  while (idx < len) {
    if (ll[idx] === 0 && ll[idx + 1] === 0 && ll[idx + 2] === 0) {
      idx += 3;
      break;
    }
    const tx = ll[idx];
    const ty = ll[idx + 1] + 1;
    const rawType = toSignedByte(ll[idx + 2]);
    let itemType = rawType - 100;
    if (itemType < 0) itemType += 256;
    const spriteIdx = rawType - 31;
    const sprW = assets.unitSprites[spriteIdx]?.w ?? 16;
    pickups.push({
      tileX: tx,
      tileY: ty,
      x: (tx << 4) + ((16 - sprW) >> 1),
      y: ty << 4,
      type: itemType,
    });
    idx += 3;
  }

  // Flags (15 bytes = 5 triplets)
  const flagInit: [[number, number], [number, number]] = [
    [950, 200],
    [160, 240],
  ];
  const flagBase: [[number, number], [number, number]] = [
    [1142, 240],
    [32, 240],
  ];
  for (let k = idx; k < idx + 15; k += 3) {
    const fx = toSignedByte(ll[k]);
    const fy = toSignedByte(ll[k + 1]);
    const ft = toSignedByte(ll[k + 2]);
    if (ft === -7) {
      flagInit[0] = [16 * fx, 16 * fy];
    } else if (ft === -6) {
      flagInit[1] = [16 * fx, 16 * fy];
    } else if (ft === -5) {
      flagBase[0] = [16 * fx, 16 * fy];
    } else if (ft === -4) {
      flagBase[1] = [16 * fx, 16 * fy];
    }
  }
  idx += 15;

  // Spawns
  const spawnsFfa: [number, number][] = [];
  const spawnsSoldier: [number, number][] = [];
  const spawnsMutant: [number, number][] = [];
  while (idx < len) {
    if (ll[idx] === 0 && ll[idx + 1] === 0 && ll[idx + 2] === 0) {
      idx += 3;
      break;
    }
    const sx = toSignedByte(ll[idx]);
    const sy = toSignedByte(ll[idx + 1]);
    const st = toSignedByte(ll[idx + 2]);
    spawnsFfa.push([sx, sy]);
    if (st === -2) {
      spawnsSoldier.push([sx, sy]);
    } else if (st === -3) {
      spawnsMutant.push([sx, sy]);
    }
    idx += 3;
  }

  // 5x5 Tile Prefabs
  while (idx < len) {
    if (ll[idx] === 0 && ll[idx + 1] === 0 && ll[idx + 2] === 0) {
      break;
    }
    const ox = ll[idx];
    const oy = ll[idx + 1];
    const prefabId = ll[idx + 2] - 1;
    const prefab = assets.objPrefabs[prefabId];
    if (prefab) {
      let row = 0;
      let col = 0;
      for (let k = 0; k < 25; k++) {
        if (col === 5) {
          col = 0;
          row++;
        }
        const tx = ox + col;
        const ty = oy + row;
        if (tx < width && ty < height && prefab[k] !== 0) {
          tiles[tx][ty] = prefab[k];
        }
        col++;
      }
    }
    idx += 3;
  }

  // Waypoints (wpn)
  const wpn = assets.waypointsRaw;
  const wpnLen = wpn.length;
  let wPos = -1;
  if (levelIndex === 0) {
    wPos = 0;
  } else {
    let found = 0;
    for (let i = 0; i < wpnLen; i += 3) {
      if (wpn[i] === 0 && wpn[i + 1] === 0 && wpn[i + 2] === 0) {
        found++;
        if (found === levelIndex) {
          wPos = i + 3;
          break;
        }
      }
    }
  }
  const waypoints: Int8Array[] = [];
  for (let x = 0; x < width; x++) {
    waypoints.push(new Int8Array(height));
  }
  if (wPos >= 0) {
    for (let i = wPos; i < wpnLen; i += 3) {
      if (wpn[i] === 0 && wpn[i + 1] === 0 && wpn[i + 2] === 0) {
        break;
      }
      const wx = toSignedByte(wpn[i]);
      const wy = toSignedByte(wpn[i + 1]) + 1;
      const code = toSignedByte(wpn[i + 2]) + 256;
      let val = 0;
      switch (code) {
        case 243: val = 5; break;
        case 245: val = 3; break;
        case 246: val = 2; break;
        case 247: val = 1; break;
        case 242: val = 6; break;
      }
      if (wx >= 0 && wx < width && wy >= 0 && wy < height) {
        waypoints[wx][wy] = val;
      }
    }
  }

  // Reborn Arena Item Rebalancer: ensures all 11 classic 2008 maps have complete weapon diversity,
  // armor/health sustainability, Quad Damage contest points, and matching ammo on verified flat decks!
  rebalanceClassicPickups(assets, levelIndex, width, height, tiles, pickups);

  // Fallback spawns if mode is team-based and a map lacks team tags
  const finalSoldier = spawnsSoldier.length > 0 ? spawnsSoldier : spawnsFfa;
  const finalMutant = spawnsMutant.length > 0 ? spawnsMutant : spawnsFfa;
  const _unusedMode = mode;
  void _unusedMode;

  return {
    width,
    height,
    tiles,
    waypoints,
    pickups,
    flagInit,
    flagBase,
    spawnsFfa,
    spawnsSoldier: finalSoldier,
    spawnsMutant: finalMutant,
  };
}

function rebalanceClassicPickups(
  assets: GameDataAssets,
  levelIndex: number,
  width: number,
  height: number,
  tiles: Uint8Array[],
  pickups: LevelPickupDef[]
): void {
  const countType = (t: number) => pickups.filter((p) => p.type === t).length;
  const makePickup = (tx: number, ty: number, itemType: number): LevelPickupDef => {
    const sprW = assets.unitSprites[itemType + 69]?.w ?? 16;
    return {
      tileX: tx,
      tileY: ty,
      x: (tx << 4) + ((16 - sprW) >> 1),
      y: ty << 4,
      type: itemType,
    };
  };

  // Map 0 (Toxic Foundry) originally had 11 Armor vests and zero RL/Rail/Quad — convert 3 excess
  // center/high armors cleanly in-place so the arena stays uncluttered while gaining full arsenal!
  if (levelIndex === 0 && countType(1) > 7) {
    const armors = pickups
      .filter((p) => p.type === 1)
      .sort((a, b) => Math.abs(a.tileX - width / 2) - Math.abs(b.tileX - width / 2));
    const upgrades: number[] = [7, 10, 12]; // Quad Damage, Rocket Launcher, Railgun
    for (let i = 0; i < Math.min(upgrades.length, armors.length); i++) {
      const target = armors[i];
      const newType = upgrades[i];
      const sprW = assets.unitSprites[newType + 69]?.w ?? 16;
      target.type = newType;
      target.x = (target.tileX << 4) + ((16 - sprW) >> 1);
    }
  }

  // Collect every verified flat walkable platform deck tile with full 2-tile fighter headroom
  const candidates: Array<{ tx: number; ty: number }> = [];
  for (let tx = 5; tx < width - 5; tx++) {
    for (let ty = 4; ty < height - 2; ty++) {
      const here = assets.tiles[tiles[tx][ty]];
      if (!here || here.floorOffset <= 0 || here.floorOffset === 2 || here.slope !== 0) continue;
      const left = assets.tiles[tiles[tx - 1][ty]];
      const right = assets.tiles[tiles[tx + 1][ty]];
      if (!left || left.floorOffset <= 0 || left.floorOffset === 2) continue;
      if (!right || right.floorOffset <= 0 || right.floorOffset === 2) continue;
      const above1 = assets.tiles[tiles[tx][ty - 1]];
      const above2 = assets.tiles[tiles[tx][ty - 2]];
      if ((above1 && above1.floorOffset !== 0) || (above2 && above2.floorOffset !== 0)) continue;
      candidates.push({ tx, ty });
    }
  }
  if (candidates.length === 0) return;

  const isFree = (tx: number, ty: number, minDistX = 5): boolean => {
    for (const p of pickups) {
      if (Math.abs(p.tileX - tx) < minDistX && Math.abs(p.tileY - ty) <= 2) return false;
    }
    return true;
  };

  const placeAtBest = (
    itemType: number,
    prefXFrac: number,
    prefYFrac: number
  ): boolean => {
    const goalX = width * prefXFrac;
    const goalY = height * prefYFrac;
    let best: { tx: number; ty: number } | null = null;
    let bestDist = Infinity;
    for (const c of candidates) {
      if (!isFree(c.tx, c.ty, 5)) continue;
      const d = Math.abs(c.tx - goalX) + Math.abs(c.ty - goalY) * 2.4;
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (!best) {
      // Relax spacing slightly if arena is dense
      for (const c of candidates) {
        if (!isFree(c.tx, c.ty, 3)) continue;
        const d = Math.abs(c.tx - goalX) + Math.abs(c.ty - goalY) * 2.4;
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
    }
    if (best) {
      pickups.push(makePickup(best.tx, best.ty, itemType));
      return true;
    }
    return false;
  };

  // 1. Ensure high-impact Powerup (Quad Damage) at contested central high-ground
  if (countType(7) < 1) {
    placeAtBest(7, 0.5, 0.35);
  }

  // 2. Ensure full Weapon Diversity on every map (Shotgun, Rocket, Plasma, Railgun)
  if (countType(9) < 2) {
    placeAtBest(9, 0.25, 0.65);
  }
  if (countType(10) < 1) {
    placeAtBest(10, 0.42, 0.5);
  }
  if (countType(11) < 1) {
    placeAtBest(11, 0.58, 0.5);
  }
  if (countType(12) < 1) {
    placeAtBest(12, 0.5, 0.28);
  }

  // 3. Ensure Survival Balance (at least 4 Medkits and 4 Armor vests — fixes Map 9 zero armor & Map 2/4 low medkits!)
  const medSlots: Array<[number, number]> = [
    [0.2, 0.72],
    [0.8, 0.72],
    [0.5, 0.65],
    [0.35, 0.4],
    [0.65, 0.4],
  ];
  let medSlotIdx = 0;
  while (countType(0) < 4 && medSlotIdx < medSlots.length) {
    const [fx, fy] = medSlots[medSlotIdx++];
    placeAtBest(0, fx, fy);
  }

  const armSlots: Array<[number, number]> = [
    [0.22, 0.5],
    [0.78, 0.5],
    [0.38, 0.72],
    [0.62, 0.72],
  ];
  let armSlotIdx = 0;
  while (countType(1) < 4 && armSlotIdx < armSlots.length) {
    const [fx, fy] = armSlots[armSlotIdx++];
    placeAtBest(1, fx, fy);
  }

  // 4. Ensure Ammo Sustainability for every weapon tier (SG=3, RL=4, Plasma=5, Rail=6)
  const ammoChecks: Array<[number, number, number]> = [
    [3, 0.3, 0.75],
    [3, 0.7, 0.75],
    [4, 0.32, 0.55],
    [4, 0.68, 0.55],
    [5, 0.45, 0.62],
    [5, 0.55, 0.62],
    [6, 0.28, 0.38],
    [6, 0.72, 0.38],
  ];
  for (const [ammoType, fx, fy] of ammoChecks) {
    if (countType(ammoType) < 2) {
      placeAtBest(ammoType, fx, fy);
    }
  }
}
