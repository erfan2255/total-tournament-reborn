import { GameDataAssets, LevelData, loadLevelData } from './assets';
import {
  AirdropCrateSnapshot,
  AirdropKind,
  AirdropMode,
  AirdropPlaneSnapshot,
  AnnouncerEvent,
  BotDifficulty,
  CLASSIC_W,
  CombatFxEvent,
  GAME_TICK_MS,
  GUN_GAME_ORDER,
  GameSnapshot,
  GrenadeSnapshot,
  HillSnapshot,
  KillFeedEvent,
  LootDropSnapshot,
  MatchConfig,
  Mutator,
  PlayerInput,
  SoundEvent,
  TAUNT_LINES,
  TauntBubble,
  UnitSnapshot,
  WeaponLoadout,
  isTeamMode,
} from './types';

// Exact effect sprite tables (ap in e.java)
export const EFFECT_FRAMES: number[][] = [
  [54, 49],
  [48, 46, 47],
  [42, 41, 39],
  [42, 41, 40],
  [38, 37, 36],
  [35, 34, 33],
  [45, 43, 44],
  [111, 110, 109, 108, 107, 107],
  [112, 113, 114, 114],
  [115, 116, 117, 117],
];

const WEAPON_COOLDOWNS = [1, 3, 7, 10, 5, 10]; // cy
const WEAPON_SPRITE_IDS = [0, 61, 62, 63, 64, 0]; // cQ
const WEAPON_RESPAWN_TICKS = [0, 0, 80, 130, 200, 300]; // cL
const QUAD_DURATION_TICKS = 234; // ~18.0s active duration at 77ms/tick (fair, high-impact arena window!)
const QUAD_RESPAWN_TICKS = 715; // ~55.0s map respawn cooldown so Quad is a true contested event (no chaining!)

const DMG_MELEE = 5; // ak
const DMG_MG = 10; // ai
const DMG_SHOTGUN = 30; // ah
const DMG_PLASMA = 35; // al
const DMG_RAILGUN = 100; // am
const DMG_ROCKET_SPLASH = 50; // ag
const GIB_THRESHOLD = -25; // aj

const GRAVITY = 2; // ba
const FRICTION = 2; // bc
const JUMP_SPEED = 16; // bR
const PROJ_SPEED = 8; // cs
const RESPAWN_TICKS = 20; // cK
const FLAG_SPRITE_BASE = 103; // ao

const BOT_NAMES = [
  'Viper', 'Krag', 'Sarge', 'Slash', 'Bitterman', 'Grunt',
  'Orbb', 'TankJr', 'Xaero', 'Phobos', 'Ranger', 'Major',
  'Razor', 'Keel', 'Anarki', 'Stripe', 'Bones', 'Visor',
  'Doom', 'Hunter',
];

interface UnitInternal {
  id: number;
  name: string;
  isHuman: boolean;
  x: number; // ab[0]
  y: number; // ab[1]
  vx: number; // ab[2]
  vy: number; // ab[3]
  dir: number; // ab[4] 0=left, 1=right
  hp: number; // ab[5]
  armor: number; // ab[6]
  meleeHit: number; // ab[7]
  weapon: number; // ab[8]
  width: number; // ab[9]
  height: number; // ab[10]
  inAir: number; // ab[11]
  alive: number; // ab[12]
  targetUnit: number; // ab[13]
  spawnIdx: number; // ab[14]
  animState: number; // ab[16]
  animFrame: number; // ab[17]
  maxSpeed: number; // ab[18]
  stat4: number; // ab[19]
  skinOffset: number; // ab[20] 0 (Mutant) or 110 (Soldier)
  burnTimer: number; // ab[21]
  maxHp: number; // ab[23]
  hpBarWidth: number; // ab[24]
  hpBarColor: number; // ab[25]
  maxArmor: number; // ab[26]
  aiRand: number; // ab[27]

  hpScale: number; // aP
  team: number; // cu
  quadTimer: number; // aq
  respawnTimer: number; // aQ
  fireCooldown: number; // ch
  wantFire: number; // cq
  speedMod: number; // aM (-1, 0, 1)
  animLock: number; // cJ
  burnSprite: number; // aT
  burnAnim: number; // aS
  animReq: [number, number]; // az[0], az[1]
  aiGoal: [number, number]; // ad[0], ad[1]
  aiState: [number, number, number, number]; // af[0..3]
  ownedWeapons: Uint8Array; // cw (6)
  ammo: Int16Array; // cx (6)
  frags: number; // O[n*2]
  assists: number;
  assistLog: Map<number, { dmg: number; tick: number }>;
  deaths: number; // O[n*2+1]
  streak: number;
  bestStreak: number;
  multiKillCount: number;
  lastKillTick: number;
  spawnProtect: number;
  spawnMoved: boolean;
  gunTier: number;
  gunTierKills: number;
  infected: boolean;
  isAlphaMutant: boolean;
  poisonTicks: number;
  poisonAcc: number;
  regenCooldown: number;
  mutationStun: number;
  lastKillerName: string;
  lastKillerWeapon: number;
  airJumpsLeft: number;
  jumpWasHeld: boolean;
  downWasHeld: boolean;
  dropThroughTileY: number;
  fallPeakY: number;
  grenades: number;
  grenadeCooldown: number;
  grenadeCharge: number; // Hold-to-charge ticks (0 = idle, 1..13 = charging -> release to throw!)
  grenadeLowLob: boolean;
  grenadeCancelled: boolean; // True after cancelling a grenade charge via weapon swap until button released
  // Humanized Smart AI state
  aiPatrolDir: number;
  aiLastX: number;
  aiStuckTicks: number;
  aiThinkTimer: number;
  aiDodgeCd: number;
  aiAggression: number;
  aiLane: number; // 0 = High Ground, 1 = Mid Deck, 2 = Low Flank
  aiTargetX: number;
  aiTargetY: number;
  aiFlipCount: number;
  aiFlipTimer: number;
  aiCommitTicks: number;
  aiTurnCd: number;
  aiDetourTicks: number;
  aiDetourOriginY: number;
  aiClimbBoostTicks: number;
  aiReactTicks: number;
  aiReactDir: number;
  shadowY: number; // cU[n]
  shadowClip: number; // cU[n+I]
}

interface ProjectileInternal {
  x: number; // cr[0]
  y: number; // cr[1]
  vx: number; // cr[2]
  damage: number; // cr[4]
  owner: number; // cr[5]
  ttl: number; // cr[6]
  w: number; // cr[7]
  h: number; // cr[8]
  weapon: number; // cr[9]
  pulse: number; // cr[10]
  fireDir: number; // +1 right, -1 left (locked at moment of shot)
  originX: number; // shooter X at moment of shot (used for Shotgun distance falloff)
}

interface EffectInternal {
  x: number; // cC[0]
  y: number; // cC[1]
  type: number; // cC[2]
  ttl: number; // cC[3]
  owner: number; // cC[6]
  noSplash?: boolean;
}

interface PickupInternal {
  tileX: number; // cd[0]
  tileY: number; // cd[1]
  x: number; // cd[2]
  y: number; // cd[3]
  type: number; // cd[4]
  respawnTimer: number; // cd[5]
}

interface LootDropInternal {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'weapon' | 'armor' | 'quad';
  weapon?: number;
  amount: number;
  ttl: number;
  pickupDelay: number;
  inAir: boolean;
  bounced: boolean;
}

interface GrenadeInternal {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: number;
  team: number;
  fuse: number; // Ticks remaining (~28 = 2.15s)
}

interface AirdropPlaneInternal {
  id: number;
  x: number;
  y: number;
  vx: number;
  dir: -1 | 1;
  dropX: number;
  dropY: number;
  dropped: boolean;
  kind: AirdropKind;
}

interface AirdropCrateInternal {
  id: number;
  x: number;
  y: number;
  vy: number;
  kind: AirdropKind;
  state: 'parachute' | 'falling' | 'landed';
  hp: number;
  maxHp: number;
  swayPhase: number;
  ttl: number;
  targetY: number;
  lastHitter: number; // Unit slot that shot parachute/crate (gets crush kill credit!)
}

interface FlagInternal {
  x: number; // aU[0]
  y: number; // aU[1]
  carrier: number; // aU[2]
  baseX: number; // aW[0]
  baseY: number; // aW[1]
}

export interface SlotAssignment {
  slot: number;
  name: string;
  isHuman: boolean;
  isSoldier: boolean;
}

export class GameEngine {
  readonly assets: GameDataAssets;
  config: MatchConfig;
  level: LevelData;

  tick = 0;
  units: UnitInternal[] = [];
  projectiles: ProjectileInternal[] = [];
  effects: EffectInternal[] = [];
  pickups: PickupInternal[] = [];
  lootDrops: LootDropInternal[] = [];
  private nextLootId = 1;
  grenades: GrenadeInternal[] = [];
  private nextGrenadeId = 1;
  airdropPlane: AirdropPlaneInternal | null = null;
  airdropCrates: AirdropCrateInternal[] = [];
  private nextAirdropId = 1;
  private airdropTimer = 0;
  flags: [FlagInternal, FlagInternal];

  flagScores: [number, number] = [0, 0]; // cm
  teamScores: [number, number] = [0, 0]; // Team LMS rounds & Team KOTH points
  hillX = 0;
  hillY = 0;
  hillRadius = 46;
  hillTimer = 0;
  hillOwnerTeam = -1;
  hillOwnerSlot = -1;
  hillContested = false;
  hillTickAcc = 0;
  // Compact tile-level navigation graph & reverse-BFS Hill Flow Field (zero GC per tick!)
  private navWalkable: Uint8Array = new Uint8Array(0);
  private navRevEdges: Array<Array<{ from: number; action: number; dir: number; cost: number }>> = [];
  private hillFlowAction: Uint8Array = new Uint8Array(0); // 0=none, 1=goal, 2=left, 3=right, 4=jumpUp, 5=dropThrough, 6=jumpLeft, 7=jumpRight, 8=highJumpUp
  private hillFlowDir: Int8Array = new Int8Array(0);
  private hillFlowDist: Int16Array = new Int16Array(0);
  juggernautSlot = -1;
  juggTickAcc = 0;
  infectionCountdownTicks = 0;
  lastSurvivorAnnounced = false;
  private preferredRound1Alphas: number[] = [];
  private expandedSpawnsSoldier: [number, number][] = [];
  private expandedSpawnsMutant: [number, number][] = [];
  private expandedSpawnsFfa: [number, number][] = [];
  private spawnCursorSoldier = 0;
  private spawnCursorMutant = 0;
  private spawnCursorFfa = 0;
  private teamSideFlipped = false;
  hudFlash: [number, number, number, number] = [0, 0, 0, 0]; // bA
  sortedOrder: number[] = []; // U

  timeMin = 5; // au
  timeMs = 0; // cp
  round = 0; // as
  roundBannerTimer = 0; // cM
  countdownTicks = 0; // Synchronized MP 3-2-1 countdown ticks before movement unlocks
  fightBannerTicks = 0; // Brief "FIGHT!" banner ticks right after countdown hits 0
  lmsDeathsThisRound = 0; // cn
  aiTurnSlot = 0; // ae
  animPhase = 0; // aV (0..2)
  bobOffset = 0; // be (-1..1)
  bobDir = 1; // bb

  matchOver = false;
  matchEndReason = -1;

  // Derived map bounds
  mapPixelW = 0;
  mapPixelH = 0;
  maxRightX = 0; // bU
  splashRadius = 0; // ar
  halfUnitW = 17; // bg
  halfUnitH = 18; // bh

  // Current tile scratch (cS, cT, aw, ax)
  private cS = 0;
  private cT = 0;
  private aw = 0;
  private ax = 0;

  // Inputs per human slot (with pulse latching so fast taps between ticks never drop!)
  private inputs = new Map<number, PlayerInput>();
  private latchedFire = new Set<number>();
  private latchedJump = new Set<number>();
  private latchedDown = new Set<number>();
  private latchedGrenade = new Set<number>();
  private latchedSwitch = new Map<number, -1 | 1>();
  private latchedSelect = new Map<number, number>();
  private prevSwitchPressed = new Map<number, boolean>();
  private prevGrenadePressed = new Map<number, boolean>();
  private tickSounds: SoundEvent[] = [];
  private tickFx: CombatFxEvent[] = [];
  private killFeed: KillFeedEvent[] = [];
  private nextKillId = 1;
  private announcements: AnnouncerEvent[] = [];
  private nextAnnounceId = 1;
  private firstBloodDone = false;
  private taunts: TauntBubble[] = [];

  // For single-player local player index (default 0 or last)
  localSlot = 0;

  get mutator(): Mutator {
    return this.config.mutator ?? 'classic';
  }

  get botDifficulty(): BotDifficulty {
    return this.config.botDifficulty ?? 'normal';
  }

  get enhancedPhysics(): boolean {
    return !!this.config.enhancedPhysics;
  }

  get weaponLoadout(): WeaponLoadout {
    return this.config.weaponLoadout ?? 'all';
  }

  get airdropMode(): AirdropMode {
    return this.config.airdrops ?? 'normal';
  }

  get respawnTicks(): number {
    const sec = this.config.respawnDelaySec ?? 10;
    return Math.max(RESPAWN_TICKS, Math.round((sec * 1000) / GAME_TICK_MS));
  }

  get gunKillsPerTier(): number {
    return Math.max(2, Math.min(6, Math.round(this.config.gunKillsPerTier ?? 3)));
  }

  constructor(assets: GameDataAssets, config: MatchConfig, slots?: SlotAssignment[]) {
    this.assets = assets;
    this.config = { ...config };
    // Clamp CTF maps to valid CTF-capable arenas (0..4 classic + 11..14 custom Reborn arenas)
    if (this.config.mode === 3 && this.config.mapIndex > 4 && this.config.mapIndex < 11) {
      this.config.mapIndex = 0;
    }
    this.level = loadLevelData(assets, this.config.mapIndex, this.config.mode);

    this.flags = [
      {
        x: this.level.flagInit[0][0],
        y: this.level.flagInit[0][1],
        carrier: -1,
        baseX: this.level.flagBase[0][0],
        baseY: this.level.flagBase[0][1],
      },
      {
        x: this.level.flagInit[1][0],
        y: this.level.flagInit[1][1],
        carrier: -1,
        baseX: this.level.flagBase[1][0],
        baseY: this.level.flagBase[1][1],
      },
    ];

    this.initMatch(slots);
  }

  private rand(n: number): number {
    if (n <= 0) return 0;
    return Math.floor(Math.random() * n);
  }

  initMatch(customSlots?: SlotAssignment[]): void {
    const cfg = this.config;
    const count = Math.max(2, Math.min(32, cfg.playerCount));
    this.tick = 0;
    this.matchOver = false;
    this.matchEndReason = -1;
    this.timeMin = cfg.timeLimitMin;
    this.timeMs = 0;
    this.round = 0;
    this.roundBannerTimer = 0;
    this.countdownTicks = Math.max(0, Math.round((cfg.preMatchCountdownSec ?? 0) * 13));
    this.fightBannerTicks = 0;
    this.lmsDeathsThisRound = 0;
    this.aiTurnSlot = 0;
    this.animPhase = 0;
    this.bobOffset = 0;
    this.bobDir = 1;
    this.flagScores = [0, 0];
    this.teamScores = [0, 0];
    this.hillTimer = 0;
    this.hillOwnerTeam = -1;
    this.hillOwnerSlot = -1;
    this.hillContested = false;
    this.hillTickAcc = 0;
    this.juggernautSlot = -1;
    this.juggTickAcc = 0;
    this.infectionCountdownTicks = 0;
    this.lastSurvivorAnnounced = false;
    this.preferredRound1Alphas = [];
    this.hudFlash = [0, 0, 0, 0];
    this.killFeed = [];
    this.tickSounds = [];
    this.tickFx = [];
    this.announcements = [];
    this.firstBloodDone = false;
    this.taunts = [];
    this.lootDrops = [];
    this.nextLootId = 1;
    this.grenades = [];
    this.nextGrenadeId = 1;
    this.airdropPlane = null;
    this.airdropCrates = [];
    this.nextAirdropId = 1;
    this.airdropTimer =
      this.airdropMode === 'chaos'
        ? 95 + this.rand(35)
        : this.airdropMode === 'normal'
          ? 215 + this.rand(70)
          : 0;
    this.latchedGrenade.clear();
    this.prevGrenadePressed.clear();

    this.mapPixelW = this.level.width << 4;
    this.mapPixelH = this.level.height << 4;
    this.maxRightX = this.mapPixelW - 32;

    const spr39 = this.assets.unitSprites[39];
    this.splashRadius = (spr39?.w ?? 20) + (spr39?.h ?? 20);

    // Build pickups
    this.pickups = this.level.pickups.map((p) => ({
      tileX: p.tileX,
      tileY: p.tileY,
      x: p.x,
      y: p.y,
      type: p.type,
      respawnTimer: 0,
    }));

    // Reset projectiles & effects (scaled for up to 32-player arena chaos!)
    this.projectiles = [];
    this.effects = [];
    for (let i = 0; i < 48; i++) {
      this.projectiles.push({
        x: 0, y: 0, vx: 0, damage: 0, owner: 0, ttl: 0, w: 0, h: 0, weapon: 0, pulse: 0, fireDir: 1, originX: 0,
      });
    }
    for (let i = 0; i < 48; i++) {
      this.effects.push({ x: 0, y: 0, type: 0, ttl: 0, owner: 0 });
    }

    // Build units (e.java case 7 + d())
    const baseStats = this.assets.weaponTables[0];
    const unitW = baseStats[1]; // 34
    const unitH = baseStats[2]; // 36
    const maxSpeed = baseStats[3]; // 6
    const stat4 = baseStats[4]; // 6
    const maxHp = baseStats[5]; // 100
    const maxArmor = baseStats[6]; // 100
    this.halfUnitW = unitW >> 1;
    this.halfUnitH = unitH >> 1;

    this.localSlot = cfg.localIsSoldier ? 0 : count - 1;
    const soldierCount = Math.max(1, Math.min(count - 1, cfg.soldierCount));

    this.units = [];
    this.sortedOrder = [];

    const slotMap = new Map<number, SlotAssignment>();
    if (customSlots) {
      for (const s of customSlots) {
        slotMap.set(s.slot, s);
      }
    }

    for (let i = 0; i < count; i++) {
      const assigned = slotMap.get(i);
      const isSoldier = assigned ? assigned.isSoldier : i < soldierCount;
      const isHuman = assigned ? assigned.isHuman : (!customSlots && i === this.localSlot);
      if (cfg.mode === 10 && isHuman && !isSoldier) {
        this.preferredRound1Alphas.push(i);
      }
      const name = assigned
        ? assigned.name
        : isHuman
          ? (isSoldier ? 'Player' : 'Player')
          : BOT_NAMES[i % BOT_NAMES.length];

      // Team assignment (TDM=1, CTF=3, Team LMS=5, Team KOTH=8, Infection=10 starts all Survivors team 0!)
      let team: number;
      if (cfg.mode === 10) {
        team = 0;
      } else if (isTeamMode(cfg.mode)) {
        team = isSoldier ? 0 : 1;
      } else {
        team = i;
      }

      const hpScale = Math.floor((65536 + (maxHp >> 1)) / maxHp);
      const hpBarWidth = (maxHp * unitW * hpScale) >> 16;

      this.units.push({
        id: i,
        name,
        isHuman,
        x: 300,
        y: 240,
        vx: 0,
        vy: 0,
        dir: cfg.mode === 3 && team === 0 ? 1 : 0,
        hp: maxHp,
        armor: 0,
        meleeHit: 0,
        weapon: 1,
        width: unitW,
        height: unitH,
        inAir: 1,
        alive: 1,
        targetUnit: 0,
        spawnIdx: 0,
        animState: 1,
        animFrame: 0,
        maxSpeed,
        stat4,
        skinOffset: cfg.mode === 10 ? 110 : isSoldier ? 110 : 0,
        burnTimer: 0,
        maxHp,
        hpBarWidth,
        hpBarColor: 0x00ff00,
        maxArmor,
        aiRand: 99,
        hpScale,
        team,
        quadTimer: 0,
        respawnTimer: 0,
        fireCooldown: 0,
        wantFire: 0,
        speedMod: 0,
        animLock: 0,
        burnSprite: 43,
        burnAnim: 0,
        animReq: [-1, -1],
        aiGoal: [0, 0],
        aiState: [0, 0, 0, 1],
        ownedWeapons: new Uint8Array(6),
        ammo: new Int16Array(6),
        frags: 0,
        assists: 0,
        assistLog: new Map(),
        deaths: 0,
        streak: 0,
        bestStreak: 0,
        multiKillCount: 0,
        lastKillTick: -999,
        spawnProtect: 78,
        spawnMoved: false,
        gunTier: 0,
        gunTierKills: 0,
        infected: false,
        isAlphaMutant: false,
        poisonTicks: 0,
        poisonAcc: 0,
        regenCooldown: 0,
        mutationStun: 0,
        lastKillerName: '',
        lastKillerWeapon: -1,
        airJumpsLeft: 1,
        jumpWasHeld: false,
        downWasHeld: false,
        dropThroughTileY: -1,
        fallPeakY: 0,
        grenades: this.grenadesAllowed() ? 2 : 0,
        grenadeCooldown: 0,
        grenadeCharge: 0,
        grenadeLowLob: false,
        grenadeCancelled: false,
        aiPatrolDir: i % 2 === 0 ? 1 : -1,
        aiLastX: 0,
        aiStuckTicks: 0,
        aiThinkTimer: i % 6,
        aiDodgeCd: 0,
        aiAggression: 0.35 + ((i * 17) % 10) * 0.06,
        aiLane: i % 3,
        aiTargetX: 300,
        aiTargetY: 200,
        aiFlipCount: 0,
        aiFlipTimer: 0,
        aiCommitTicks: 0,
        aiTurnCd: 0,
        aiDetourTicks: 0,
        aiDetourOriginY: 0,
        aiClimbBoostTicks: 0,
        aiReactTicks: 0,
        aiReactDir: 0,
        shadowY: 0,
        shadowClip: 0,
      });
      this.sortedOrder.push(i);
    }

    // Build expanded 3-zone distributed spawn grid across ALL vertical tiers (supports up to 32P & 30v2 with unique spots!)
    this.buildExpandedSpawnPools();
    // Randomize starting left/right side in non-CTF team modes so asymmetric 2008 maps are 50/50 fair!
    this.teamSideFlipped =
      (cfg.mode === 1 || cfg.mode === 5 || cfg.mode === 8) && this.rand(2) === 1;

    // Precompute lightweight platform navigation graph (used by KOTH Flow Field & smart vertical AI!)
    this.buildNavGraph();

    // Assign initial spawn indices
    if (isTeamMode(cfg.mode)) {
      const sCount = Math.max(1, this.expandedSpawnsSoldier.length);
      const mCount = Math.max(1, this.expandedSpawnsMutant.length);
      for (let i = 0; i < count; i++) {
        const u = this.units[i];
        u.spawnIdx = i % (u.team === 0 ? sCount : mCount);
      }
    } else {
      const fCount = Math.max(1, this.expandedSpawnsFfa.length);
      for (let i = 0; i < count; i++) {
        this.units[i].spawnIdx = i % fCount;
      }
    }

    // Spawn all units
    for (let i = 0; i < count; i++) {
      this.respawnUnit(i);
    }

    // Reset flags to base (e.java lines 2707-2710)
    this.resetFlagsToBase();

    if (cfg.mode === 4 || cfg.mode === 5) {
      this.startNextLmsRound();
    } else if (cfg.mode === 7 || cfg.mode === 8) {
      this.relocateHill(true);
    } else if (cfg.mode === 9) {
      this.crownJuggernaut(this.rand(count));
    } else if (cfg.mode === 10) {
      this.infectionCountdownTicks = 130; // 10.0s SA-MP / Teeworlds suspenseful pre-outbreak countdown!
      this.lastSurvivorAnnounced = false;
      this.round = 1;
    }
  }

  private applyGunGameLoadout(u: UnitInternal): void {
    const tier = Math.max(0, Math.min(GUN_GAME_ORDER.length - 1, u.gunTier));
    const w = GUN_GAME_ORDER[tier];
    for (let k = 0; k < 6; k++) {
      u.ownedWeapons[k] = 0;
      u.ammo[k] = 0;
    }
    u.ownedWeapons[w] = 1;
    u.ammo[w] = w === 0 ? 1 : 999;
    u.weapon = w;
    // Final Tier Golden Chainsaw grants a crisp sprint edge (7 vs 6) so closing in on gunners feels thrilling & fair!
    u.maxSpeed = tier === GUN_GAME_ORDER.length - 1 ? 7 : 6;
  }

  private relocateHill(initial = false): void {
    const candidates: [number, number][] = [];
    const marginX = this.config.mode === 8 ? Math.max(8, Math.floor(this.level.width * 0.18)) : 5;
    const minTileX = marginX;
    const maxTileX = this.level.width - 1 - marginX;

    for (const pk of this.level.pickups) {
      if (pk.tileX >= minTileX && pk.tileX <= maxTileX) {
        candidates.push([pk.x + 8, pk.y]);
      }
    }
    for (const sp of this.level.spawnsFfa) {
      if (sp[0] >= minTileX && sp[0] <= maxTileX) {
        candidates.push([sp[0] << 4, (sp[1] + 1) << 4]);
      }
    }

    if (candidates.length === 0) {
      this.hillX = this.mapPixelW >> 1;
      this.hillY = this.mapPixelH >> 1;
    } else if (initial) {
      // First Hill Zone ALWAYS spawns closest to the exact horizontal center of the arena (100% fair for both teams!)
      const midX = this.mapPixelW * 0.5;
      const midY = this.mapPixelH * 0.55;
      let best = candidates[0];
      let bestDist = Infinity;
      for (const c of candidates) {
        const d = Math.abs(c[0] - midX) + Math.abs(c[1] - midY) * 0.45;
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      this.hillX = best[0];
      this.hillY = best[1];
    } else {
      // Rotate to a contested mid-arena candidate far from the previous hill (never inside team spawn edges!)
      let chosen = candidates[this.rand(candidates.length)];
      for (let tries = 0; tries < 12; tries++) {
        const c = candidates[this.rand(candidates.length)];
        if (Math.hypot(c[0] - this.hillX, c[1] - this.hillY) > 180) {
          chosen = c;
          break;
        }
      }
      this.hillX = chosen[0];
      this.hillY = chosen[1];
    }
    this.hillTimer = 390; // ~30 seconds per hill rotation
    this.hillOwnerTeam = -1;
    this.hillOwnerSlot = -1;
    this.hillContested = false;
    this.hillTickAcc = 0;
    this.computeHillFlowField();
    // Prompt bots to react crisply to the new Hill Zone instead of finishing stale detours
    for (const u of this.units) {
      if (!u.isHuman) {
        u.aiCommitTicks = 0;
        u.aiDetourTicks = 0;
        u.aiFlipCount = 0;
        u.aiThinkTimer = Math.min(u.aiThinkTimer, 1 + (u.id % 5));
      }
    }
    if (!initial) {
      this.pushAnnounce('NEW HILL ZONE!', 'cyan', 'CAPTURE THE BEACON');
    }
  }

  /** Precomputes walkable tiles & weighted reverse navigation edges across the level (~0.5ms once at match start) */
  private buildNavGraph(): void {
    const W = this.level.width;
    const H = this.level.height;
    const size = W * H;
    const walkable = new Uint8Array(size);
    const revEdges: Array<Array<{ from: number; action: number; dir: number; cost: number }>> = new Array(size);
    for (let i = 0; i < size; i++) revEdges[i] = [];

    for (let x = 1; x <= W - 2; x++) {
      for (let y = 1; y <= H - 2; y++) {
        const t = this.getTileAt(x, y);
        if (t.floorOffset !== 0 && !(t.floorOffset === 2 && this.getTileAt(x, y - 1).floorOffset === 2)) {
          walkable[y * W + x] = 1;
        }
      }
    }

    const isWalk = (x: number, y: number): boolean =>
      x >= 1 && x <= W - 2 && y >= 1 && y <= H - 2 && walkable[y * W + x] === 1;

    const addEdge = (from: number, to: number, action: number, dir: number, cost: number) => {
      if (from !== to) revEdges[to].push({ from, action, dir, cost });
    };

    const maxGap = this.enhancedPhysics || this.mutator === 'low_grav' ? 6 : 4;
    const maxClimb = this.enhancedPhysics ? 5 : 3;
    const minGapDy = this.enhancedPhysics ? -3 : -2;

    for (let x = 1; x <= W - 2; x++) {
      for (let y = 1; y <= H - 2; y++) {
        const from = y * W + x;
        if (walkable[from] === 0) continue;

        // 1. Walk / Slope / Ledge Drop / Gap Jump left & right
        for (const dir of [-1, 1]) {
          const nx = x + dir;
          if (nx < 1 || nx > W - 2) continue;
          const walkAct = dir < 0 ? 2 : 3;
          const jumpAct = dir < 0 ? 6 : 7;
          const wallBlocked = this.getTileAt(nx, y - 1).floorOffset === 2;

          if (!wallBlocked && isWalk(nx, y)) {
            addEdge(from, y * W + nx, walkAct, dir, 1);
          } else if (!wallBlocked && isWalk(nx, y - 1)) {
            addEdge(from, (y - 1) * W + nx, walkAct, dir, 1);
          } else if (!wallBlocked && isWalk(nx, y + 1)) {
            addEdge(from, (y + 1) * W + nx, walkAct, dir, 1);
          } else if (!wallBlocked) {
            // Ledge edge ahead: check safe drop-off straight down column nx (always safe to drop into!)
            for (let fy = y + 2; fy <= H - 2; fy++) {
              if (this.getTileAt(nx, fy).floorOffset !== 0) {
                if (isWalk(nx, fy)) {
                  addEdge(from, fy * W + nx, walkAct, dir, 2 + Math.min(4, fy - y));
                }
                break;
              }
            }
            // Jump across gap to another platform (only from an actual ledge edge with clear headroom!)
            for (let d = 2; d <= maxGap; d++) {
              const gx = x + dir * d;
              if (gx < 1 || gx > W - 2) break;
              if (d <= 3 && this.getTileAt(gx, Math.max(0, y - 1)).floorOffset === 2 && this.getTileAt(gx, Math.max(0, y - 2)).floorOffset === 2) {
                break; // Solid tall wall blocks the jump path
              }
              for (let dy = minGapDy; dy <= 4; dy++) {
                const gy = y + dy;
                if (isWalk(gx, gy)) {
                  addEdge(from, gy * W + gx, jumpAct, dir, 5 + d * 2);
                }
              }
            }
          } else if (isWalk(nx, y - 1)) {
            // 1-tile step up over low wall lip via jump
            addEdge(from, (y - 1) * W + nx, jumpAct, dir, 4);
          }
        }

        // 2. Drop-through thin platform (enhanced physics only)
        if (this.enhancedPhysics && y < H - 2) {
          const curTile = this.getTileAt(x, y);
          const nextTile = this.getTileAt(x, y + 1);
          const isSlopeSeam =
            nextTile.floorOffset < 0 ||
            nextTile.floorOffset === 1 ||
            (curTile.slope !== 0 && nextTile.floorOffset !== 0);
          const scanStart = isSlopeSeam ? y + 2 : y + 1;
          for (let fy = scanStart; fy <= H - 2; fy++) {
            if (this.getTileAt(x, fy).floorOffset !== 0) {
              if (isWalk(x, fy)) {
                addEdge(from, fy * W + x, 5, 0, 2);
              }
              break;
            }
          }
        }

        // 3. Climb jump up to higher platforms (accurate single-jump apex = 3.5 tiles; double-jump = 6+ tiles)
        for (let dy = 2; dy <= maxClimb; dy++) {
          const ny = y - dy;
          if (ny < 1) break;
          const maxDx = dy >= 4 ? 2 : dy === 3 ? (this.enhancedPhysics ? 2 : 1) : 2;
          for (let dx = -maxDx; dx <= maxDx; dx++) {
            const nx = x + dx;
            if (!isWalk(nx, ny)) continue;
            if (dx !== 0 && this.getTileAt(x + Math.sign(dx), y - 1).floorOffset === 2) continue;
            const needDouble = dy >= 4 || (dy === 3 && Math.abs(dx) >= 2);
            const climbAct = needDouble ? 8 : 4;
            const cost = needDouble ? 7 + Math.abs(dx) : 4 + Math.abs(dx);
            addEdge(from, ny * W + nx, climbAct, Math.sign(dx), cost);
          }
        }
      }
    }

    this.navWalkable = walkable;
    this.navRevEdges = revEdges;
    this.hillFlowAction = new Uint8Array(size);
    this.hillFlowDir = new Int8Array(size);
    this.hillFlowDist = new Int16Array(size).fill(-1);
  }

  /** Computes weighted shortest-path reverse-Dijkstra flow field from the active Hill Zone (~0.2ms on hill change) */
  private computeHillFlowField(): void {
    const W = this.level.width;
    const H = this.level.height;
    const size = W * H;
    if (this.navWalkable.length !== size) this.buildNavGraph();

    const action = this.hillFlowAction;
    const dirArr = this.hillFlowDir;
    const dist = this.hillFlowDist;
    action.fill(0);
    dirArr.fill(0);
    dist.fill(32767);

    // Bucketed Dial's algorithm (max edge weight = 12) for ultra-fast O(V + E) exact shortest paths!
    const BUCKETS = 16;
    const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);
    let queued = 0;

    // Seed all walkable tiles inside the active Hill capture box
    for (let x = 1; x <= W - 2; x++) {
      const px = (x << 4) + 8;
      if (Math.abs(px - this.hillX) > this.hillRadius - 4) continue;
      for (let y = 1; y <= H - 2; y++) {
        const py = y << 4;
        if (Math.abs(py - this.hillY) > 40) continue;
        const idx = y * W + x;
        if (this.navWalkable[idx] === 1) {
          action[idx] = 1;
          dist[idx] = 0;
          buckets[0].push(idx);
          queued++;
        }
      }
    }

    // Fallback: seed nearest walkable tile to hill center if capture box straddled a gap
    if (queued === 0) {
      let bestIdx = -1;
      let bestD = Infinity;
      for (let x = 1; x <= W - 2; x++) {
        for (let y = 1; y <= H - 2; y++) {
          const idx = y * W + x;
          if (this.navWalkable[idx] === 0) continue;
          const d = Math.abs(((x << 4) + 8) - this.hillX) + Math.abs((y << 4) - this.hillY) * 1.5;
          if (d < bestD) {
            bestD = d;
            bestIdx = idx;
          }
        }
      }
      if (bestIdx >= 0) {
        action[bestIdx] = 1;
        dist[bestIdx] = 0;
        buckets[0].push(bestIdx);
        queued++;
      }
    }

    let curDist = 0;
    const maxDist = 2000;
    while (queued > 0 && curDist < maxDist) {
      const b = buckets[curDist & (BUCKETS - 1)];
      while (b.length > 0) {
        const cur = b.pop()!;
        queued--;
        if (dist[cur] !== curDist) continue;
        const incoming = this.navRevEdges[cur];
        for (let i = 0; i < incoming.length; i++) {
          const edge = incoming[i];
          const nd = curDist + edge.cost;
          if (nd < dist[edge.from]) {
            dist[edge.from] = nd;
            action[edge.from] = edge.action;
            dirArr[edge.from] = edge.dir;
            buckets[nd & (BUCKETS - 1)].push(edge.from);
            queued++;
          }
        }
      }
      curDist++;
    }

    for (let i = 0; i < size; i++) {
      if (dist[i] === 32767) dist[i] = -1;
    }
  }

  /** Looks up the Hill Flow Field action at (tx, ty), tolerating 1-tile slope/landing offsets */
  private lookupHillFlow(tx: number, ty: number): { action: number; dir: number } {
    const W = this.level.width;
    const H = this.level.height;
    if (tx < 1 || tx > W - 2 || this.hillFlowAction.length !== W * H) {
      return { action: 0, dir: 0 };
    }
    for (const dy of [0, 1, -1]) {
      const y = ty + dy;
      if (y < 1 || y > H - 2) continue;
      const idx = y * W + tx;
      if (this.hillFlowAction[idx] > 0) {
        return { action: this.hillFlowAction[idx], dir: this.hillFlowDir[idx] };
      }
    }
    return { action: 0, dir: 0 };
  }

  private applyInfectedLoadout(u: UnitInternal): void {
    u.infected = true;
    u.skinOffset = 0; // Mutant!
    u.team = 1;
    u.maxHp = u.isAlphaMutant ? 280 : 160;
    u.hpScale = Math.floor((65536 + (u.maxHp >> 1)) / u.maxHp);
    u.maxSpeed = u.isAlphaMutant ? 8 : 7;
    u.armor = 0;
    u.grenades = 0;
    u.poisonTicks = 0;
    u.poisonAcc = 0;
    for (let k = 0; k < 6; k++) {
      u.ownedWeapons[k] = 0;
      u.ammo[k] = 0;
    }
    u.ownedWeapons[0] = 1; // Toxic Chainsaw ONLY!
    u.ammo[0] = 1;
    u.weapon = 0;
  }

  private triggerInfectionOutbreak(): void {
    if (this.config.mode !== 10 || this.matchOver) return;
    const uninfected = this.units.filter((u) => !u.infected).map((u) => u.id);
    if (uninfected.length === 0) {
      this.checkInfectionState();
      return;
    }
    const shuffle = (arr: number[]) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = this.rand(i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    };
    shuffle(uninfected);

    const totalUnits = this.units.length;
    // Classic tense Outbreak balance: 1 Alpha (<10 players) or 1 Alpha + 1 Regular Infected (10+ players, max 2)
    // so even 32-player Infection matches build thrilling survival tension instead of ending too fast!
    const desiredStarting = totalUnits >= 10 ? 2 : 1;
    const alphaCount = Math.min(Math.max(1, uninfected.length - 1), desiredStarting);
    const chosen: number[] = [];

    // Round 1 ONLY: honor humans who selected MUTANT in setup / MP lobby (capped fairly to alphaCount)!
    // Rounds 2, 3, ... clear preferences so everyone plays 100% fair random starting as Soldiers!
    if (this.round === 1 && this.preferredRound1Alphas.length > 0) {
      const pref = shuffle(
        this.preferredRound1Alphas.filter((id) => this.units[id] && !this.units[id].infected)
      );
      for (const id of pref) {
        if (chosen.length >= alphaCount) break;
        chosen.push(id);
      }
    }
    this.preferredRound1Alphas = [];

    for (const id of uninfected) {
      if (chosen.length >= alphaCount) break;
      if (!chosen.includes(id)) chosen.push(id);
    }

    const names: string[] = [];
    for (let idx = 0; idx < chosen.length; idx++) {
      const id = chosen[idx];
      const u = this.units[id];
      // First chosen is the Alpha Mutant (280 HP); second (in 10+ rooms) is a Regular Infected (160 HP)!
      u.isAlphaMutant = idx === 0;
      this.applyInfectedLoadout(u);
      u.hp = u.maxHp;
      u.alive = 1;
      u.spawnProtect = 0;
      u.mutationStun = 12; // ~0.9s fair transformation beat so nearby teammates can bolt!
      u.regenCooldown = 0;
      this.updateHealthBar(u);
      this.tickFx.push({ kind: 'outbreak', x: u.x, y: u.y - (u.height >> 1), unitId: u.id });
      names.push(u.name.toUpperCase());
    }
    this.hudFlash[1] = 10;
    this.pushAnnounce('INFECTION OUTBREAK!', 'green', `ALPHA: ${names.join(' & ')}`);
    this.checkInfectionState();
  }

  private startNextInfectionRound(): void {
    if (this.config.mode !== 10 || this.matchOver) return;
    const maxRounds = Math.max(1, this.config.roundLimit || 3);
    if (this.round >= maxRounds) {
      this.endMatch(this.teamScores[0] >= this.teamScores[1] ? 3 : 4);
      return;
    }
    this.round++;
    this.infectionCountdownTicks = 130; // Fresh 10s paranoid countdown!
    this.lastSurvivorAnnounced = false;
    this.airdropPlane = null;
    this.airdropCrates = [];
    this.airdropTimer =
      this.airdropMode === 'chaos'
        ? 90 + this.rand(30)
        : this.airdropMode === 'normal'
          ? 200 + this.rand(65)
          : 0;
    const fCount = Math.max(1, this.level.spawnsFfa.length);
    this.shuffleSpawnPools();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      u.infected = false;
      u.isAlphaMutant = false;
      u.skinOffset = 110; // Everyone back to Soldier!
      u.team = 0;
      u.maxHp = 100;
      u.hpScale = Math.floor((65536 + 50) / 100);
      u.maxSpeed = 6;
      u.poisonTicks = 0;
      u.poisonAcc = 0;
      u.mutationStun = 0;
      u.regenCooldown = 0;
      u.spawnIdx = i;
      this.respawnUnit(i);
    }
    for (const pk of this.pickups) {
      pk.respawnTimer = 0;
    }
    this.roundBannerTimer = 26;
    this.timeMin = this.config.timeLimitMin;
    this.timeMs = 0;
    for (const p of this.projectiles) p.ttl = 0;
    for (const ef of this.effects) ef.ttl = 0;
    this.lootDrops = [];
    this.grenades = [];
    this.airdropPlane = null;
    this.airdropCrates = [];
    this.airdropTimer =
      this.airdropMode === 'chaos'
        ? 90 + this.rand(30)
        : this.airdropMode === 'normal'
          ? 200 + this.rand(65)
          : 0;
  }

  private checkInfectionState(): void {
    if (this.config.mode !== 10 || this.infectionCountdownTicks > 0 || this.matchOver) return;
    let survivors = 0;
    let infected = 0;
    let lastHuman: UnitInternal | null = null;
    for (const u of this.units) {
      if (u.infected) {
        infected++;
      } else {
        survivors++;
        lastHuman = u;
      }
    }
    if (survivors === 0 && infected > 0) {
      this.teamScores[1]++;
      this.pushAnnounce('MUTANTS WIN ROUND!', 'red', 'ALL HUMANS INFECTED');
      this.startNextInfectionRound();
      return;
    }
    if (survivors === 1 && infected > 0 && lastHuman && !this.lastSurvivorAnnounced) {
      this.lastSurvivorAnnounced = true;
      lastHuman.armor = 100;
      lastHuman.maxSpeed = 7;
      lastHuman.grenades = Math.min(3, lastHuman.grenades + 2);
      for (let w = 1; w < 6; w++) {
        if (lastHuman.ownedWeapons[w] === 1) {
          lastHuman.ammo[w] = Math.max(lastHuman.ammo[w], 45);
        }
      }
      this.pushSound(7, lastHuman.id);
      this.tickFx.push({
        kind: 'pickup',
        x: lastHuman.x,
        y: lastHuman.y - (lastHuman.height >> 1),
        unitId: lastHuman.id,
        itemType: 7,
      });
      this.pushAnnounce('LAST SURVIVOR!', 'cyan', `${lastHuman.name.toUpperCase()} — HOLD THE LINE!`);
    }
  }

  private getJuggernautStats(): { maxHp: number; armor: number; killHeal: number } {
    const n = this.units.length;
    if (n >= 25) return { maxHp: 600, armor: 150, killHeal: 30 };
    if (n >= 17) return { maxHp: 480, armor: 125, killHeal: 25 };
    if (n >= 9) return { maxHp: 380, armor: 100, killHeal: 20 };
    return { maxHp: 280, armor: 100, killHeal: 15 };
  }

  private crownJuggernaut(slot: number): void {
    if (this.units.length === 0) return;
    const prev = this.juggernautSlot >= 0 ? this.units[this.juggernautSlot] : null;
    if (prev) {
      prev.maxHp = 100;
      prev.hpScale = Math.floor((65536 + 50) / 100);
      if (prev.hp > 100) prev.hp = 100;
      this.updateHealthBar(prev);
    }

    const idx = Math.max(0, Math.min(this.units.length - 1, slot));
    this.juggernautSlot = idx;
    this.juggTickAcc = 0;

    for (const u of this.units) {
      u.team = u.id === idx ? 1 : 0; // Boss (1) vs All Hunters (0)
    }

    const stats = this.getJuggernautStats();
    const boss = this.units[idx];
    boss.maxHp = stats.maxHp;
    boss.hpScale = Math.floor((65536 + (stats.maxHp >> 1)) / stats.maxHp);
    boss.hp = stats.maxHp;
    boss.armor = stats.armor;
    boss.ownedWeapons[2] = 1;
    boss.ammo[2] = Math.max(boss.ammo[2], 40);
    boss.ownedWeapons[3] = 1;
    boss.ammo[3] = Math.max(boss.ammo[3], 25);
    boss.ownedWeapons[4] = 1;
    boss.ammo[4] = Math.max(boss.ammo[4], 50);
    if (boss.weapon < 2) boss.weapon = 3;
    this.updateHealthBar(boss);
    this.pushAnnounce('NEW JUGGERNAUT!', 'gold', boss.name.toUpperCase());
  }

  private onModeKill(killerSlot: number, victimSlot: number): void {
    const mode = this.config.mode;
    const killer = killerSlot >= 0 ? this.units[killerSlot] : null;
    const victim = victimSlot >= 0 ? this.units[victimSlot] : null;

    if (mode === 1 && killer && killerSlot !== victimSlot) {
      // Team Deathmatch team score tracking (displayed in authentic top-right Blue/Red HUD box)
      const kt = killer.team === 0 ? 0 : 1;
      this.teamScores[kt]++;
      this.hudFlash[kt] = 10;
      return;
    }

    if (mode === 5) {
      // Team LMS round end check
      this.checkTeamLmsRoundEnd();
      return;
    }

    if (mode === 6) {
      const kPerTier = this.gunKillsPerTier;
      const finalIdx = GUN_GAME_ORDER.length - 1;

      // 1. Fair Final-Tier Leader Bounty Setback (NO elimination, NO humiliation demotion on lower tiers!)
      // If the Golden Chainsaw leader gets hunted down by another fighter, drop them 1 step back to Railgun (1 kill away)!
      if (victim && victim.gunTier === finalIdx && killer && killerSlot !== victimSlot) {
        victim.gunTier = finalIdx - 1;
        victim.gunTierKills = Math.max(0, kPerTier - 1);
        victim.frags = victim.gunTier * kPerTier + victim.gunTierKills;
        this.applyGunGameLoadout(victim);
        this.pushAnnounce('LEADER STOPPED!', 'red', `${victim.name.toUpperCase()} DROPPED TO RAILGUN`);
      }

      // 2. Classic Arms Race Multi-Kill Weapon Tier Progression (MG -> SG -> Plasma -> Rocket -> Railgun -> GOLDEN SAW!)
      if (killer && killerSlot !== victimSlot) {
        const isFinal = killer.gunTier >= finalIdx;
        const needed = isFinal ? 1 : kPerTier;
        killer.gunTierKills++;

        if (killer.gunTierKills >= needed) {
          killer.gunTier++;
          killer.gunTierKills = 0;
          if (killer.gunTier >= GUN_GAME_ORDER.length) {
            killer.frags = finalIdx * kPerTier + 1;
            this.pushAnnounce('GUN GAME CHAMPION!', 'gold', killer.name.toUpperCase());
            this.endMatch(0);
          } else {
            killer.frags = killer.gunTier * kPerTier;
            this.applyGunGameLoadout(killer);
            this.pushSound(7, killerSlot);
            this.tickFx.push({ kind: 'pickup', x: killer.x, y: killer.y - 14, unitId: killerSlot, itemType: 10 });
            if (killer.gunTier === finalIdx) {
              this.pushAnnounce('FINAL TIER: GOLDEN SAW!', 'gold', `${killer.name.toUpperCase()} — 1 KILL TO WIN!`);
            }
          }
        } else {
          killer.frags = killer.gunTier * kPerTier + killer.gunTierKills;
        }
      }
      return;
    }

    if (mode === 10 && victim) {
      if (!victim.infected) {
        // ANY Soldier death in Infection (Mutant kill, void pit fall, self-Frag, or self-Rocket) ALWAYS turns you into a Mutant!
        victim.infected = true;
        victim.isAlphaMutant = false;
        this.applyInfectedLoadout(victim);
        victim.respawnTimer = 42; // Fast ~3.2s horde wave respawn!
        this.hudFlash[1] = 10;
        this.tickFx.push({ kind: 'outbreak', x: victim.x, y: victim.y - (victim.height >> 1), unitId: victim.id });
        if (this.infectionCountdownTicks === 0) {
          this.checkInfectionState();
        }
      } else {
        // Mutant slain by Humans / pit -> fast horde respawn!
        victim.respawnTimer = 42;
      }
      return;
    }

    if (mode === 9 && killer && killerSlot === this.juggernautSlot && victimSlot !== killerSlot && killer.alive === 1) {
      // Reward active Boss kills with modest sustain so skilled Bosses can endure 24-32P swarms!
      const stats = this.getJuggernautStats();
      killer.hp = Math.min(killer.maxHp, killer.hp + stats.killHeal);
      killer.armor = Math.min(stats.armor, killer.armor + 10);
      this.updateHealthBar(killer);
    }

    if (mode === 9 && victimSlot === this.juggernautSlot) {
      // Juggernaut Boss slain!
      if (killer && killerSlot !== victimSlot && killer.alive === 1) {
        killer.frags += 2; // +3 total with the base kill frag (fair 3-5 min match pace!)
        this.crownJuggernaut(killerSlot);
      } else {
        // Boss died to void/suicide -> crown random alive hunter
        const alive = this.units.filter((u) => u.alive === 1 && u.id !== victimSlot);
        const pick = alive.length > 0 ? alive[this.rand(alive.length)].id : (victimSlot + 1) % this.units.length;
        this.crownJuggernaut(pick);
      }
    }
  }

  private checkTeamLmsRoundEnd(): void {
    if (this.config.mode !== 5 || this.matchOver) return;
    let aliveS = 0;
    let aliveM = 0;
    for (const u of this.units) {
      if (u.alive === 1) {
        if (u.team === 0) aliveS++;
        else aliveM++;
      }
    }
    if (aliveS === 0 || aliveM === 0) {
      const winTeam = aliveS > 0 ? 0 : 1;
      this.teamScores[winTeam]++;
      for (const u of this.units) {
        if (u.team === winTeam && u.alive === 1) u.frags++;
      }
      this.pushAnnounce(
        winTeam === 0 ? 'SOLDIERS WIN ROUND!' : 'MUTANTS WIN ROUND!',
        winTeam === 0 ? 'cyan' : 'red',
        `SCORE ${this.teamScores[0]} - ${this.teamScores[1]}`
      );
      if (this.config.roundLimit > 0 && this.teamScores[winTeam] >= this.config.roundLimit) {
        this.endMatch(winTeam === 0 ? 3 : 4);
      } else {
        this.startNextLmsRound();
      }
    }
  }

  private resetFlagsToBase(): void {
    const baseSpr = this.assets.unitSprites[FLAG_SPRITE_BASE - 1];
    const poleSpr = this.assets.unitSprites[98];
    for (let f = 0; f < 2; f++) {
      this.flags[f].baseX = this.level.flagBase[f][0];
      this.flags[f].baseY = this.level.flagBase[f][1];
      this.flags[f].x = this.flags[f].baseX + (baseSpr.w >> 1) - 3;
      this.flags[f].y = this.flags[f].baseY - poleSpr.h + (baseSpr.h >> 1) - 3;
      this.flags[f].carrier = -1;
    }
  }

  setInput(slot: number, input: PlayerInput): void {
    this.inputs.set(slot, input);
    if (input.fire) this.latchedFire.add(slot);
    if (input.jump) this.latchedJump.add(slot);
    if (input.down) this.latchedDown.add(slot);
    if (input.grenade) this.latchedGrenade.add(slot);
    if (input.switchWeapon) this.latchedSwitch.set(slot, input.switchWeaponDir === -1 ? -1 : 1);
    if (input.selectWeapon !== undefined && Number.isInteger(input.selectWeapon)) {
      this.latchedSelect.set(slot, input.selectWeapon);
    }
  }

  private grenadesAllowed(): boolean {
    if (!this.enhancedPhysics) return false; // Classic (2008) physics has no Frag Grenades!
    if (this.mutator === 'instagib') return false;
    if (this.config.mode === 6) return false; // Gun Game is pure weapon progression
    if (this.weaponLoadout === 'chainsaw') return false; // Pure melee mode
    return true;
  }

  private throwGrenade(u: UnitInternal, lowLob = false, power = 0.45): void {
    if (this.config.mode === 10 && u.infected) return; // Mutants use pure melee & high jump, no grenades!
    if (!this.grenadesAllowed() || u.alive !== 1 || u.grenades <= 0 || u.grenadeCooldown > 0) {
      return;
    }
    if (this.grenades.length >= 20) return;
    if (u.spawnProtect > 0) u.spawnProtect = 0; // Fair play
    const p = Math.max(0, Math.min(1, power));
    u.grenades--;
    u.grenadeCooldown = 12; // ~0.9s anti-spam
    u.grenadeCharge = 0;
    const dirSign = u.dir === 1 ? 1 : -1;
    const gx = Math.max(18, Math.min(this.mapPixelW - 18, u.x + dirSign * 6));
    const gy = Math.max(16, u.y - Math.max(14, u.height - 6));
    // Tuned standard velocity curve:
    // Tap (p=0): snappy short-mid toss (vx 6.8, vy -5.8) -> Half (p=0.5): balanced tactical arc (vx 10.4, vy -8.8) -> Full (p=1): long heave (vx 14.0, vy -11.8)!
    const vx = lowLob
      ? dirSign * (4.5 + p * 3.0) + Math.trunc(u.vx * 0.3)
      : dirSign * (6.8 + p * 7.2) + Math.trunc(u.vx * 0.4);
    const vy = lowLob ? -(3.2 + p * 2.2) : -(5.8 + p * 6.0);
    this.grenades.push({
      id: this.nextGrenadeId++,
      x: gx,
      y: gy,
      vx,
      vy,
      owner: u.id,
      team: u.team,
      fuse: 28, // ~2.15s realistic tactical fuse
    });
    this.tickFx.push({ kind: 'grenade_throw', x: gx, y: gy, dir: dirSign, owner: u.id });
  }

  setHumanSlot(slot: number, isHuman: boolean, name?: string, waitNextRound = false): void {
    const u = this.units[slot];
    if (!u) return;
    u.isHuman = isHuman;
    if (name !== undefined) u.name = name;
    if (isHuman && waitNextRound) {
      // Fair round-based hot-join (LMS / Team LMS / Infection): spectate until next round begins!
      u.alive = 0;
      u.hp = 0;
      u.respawnTimer = 9999;
      u.lastKillerName = '';
      u.lastKillerWeapon = -1;
      u.vx = 0;
      u.vy = 0;
    }
    if (!isHuman) {
      this.inputs.delete(slot);
      u.aiState = [0, 0, 0, 1];
    }
  }

  /** Restore a reconnecting player's exact combat stats (within server's 60s reconnect grace window). */
  restoreUnitStats(
    slot: number,
    stats: { frags: number; assists: number; deaths: number; bestStreak: number; streak: number }
  ): void {
    const u = this.units[slot];
    if (!u) return;
    u.frags = Math.max(0, stats.frags);
    u.assists = Math.max(0, stats.assists);
    u.deaths = Math.max(0, stats.deaths);
    u.bestStreak = Math.max(0, stats.bestStreak);
    u.streak = Math.max(0, stats.streak);
  }

  triggerTaunt(slot: number, customText?: string): void {
    const u = this.units[slot];
    if (!u) return;
    const pool =
      this.config.mode === 3
        ? TAUNT_LINES
        : TAUNT_LINES.filter((t) => !t.includes('FLAG'));
    const text = (customText?.trim() || pool[this.rand(pool.length)]).slice(0, 26).toUpperCase();
    this.taunts = this.taunts.filter((t) => t.unitId !== slot);
    this.taunts.push({ unitId: slot, text, expiresTick: this.tick + 34 });
  }

  announceSystem(text: string, color: AnnouncerEvent['color'] = 'cyan', subtext?: string): void {
    this.pushAnnounce(text, color, subtext);
  }

  private pushAnnounce(text: string, color: AnnouncerEvent['color'], subtext?: string): void {
    this.announcements.push({
      id: this.nextAnnounceId++,
      text,
      subtext,
      color,
      tick: this.tick,
    });
    if (this.announcements.length > 6) {
      this.announcements.shift();
    }
  }

  private recordAssistDamage(attackerSlot: number, victim: UnitInternal, dealt: number): void {
    if (dealt <= 0 || attackerSlot < 0 || attackerSlot === victim.id) return;
    if (!isTeamMode(this.config.mode)) return;
    const attacker = this.units[attackerSlot];
    if (!attacker || attacker.team === victim.team) return;
    const prev = victim.assistLog.get(attackerSlot);
    if (prev && this.tick - prev.tick <= 65) {
      prev.dmg += dealt;
      prev.tick = this.tick;
    } else {
      victim.assistLog.set(attackerSlot, { dmg: dealt, tick: this.tick });
    }
  }

  private recordKillMetrics(killerSlot: number, victimSlot: number): void {
    const victim = this.units[victimSlot];
    if (victim) {
      victim.streak = 0;
      victim.multiKillCount = 0;
    }
    if (killerSlot < 0 || killerSlot === victimSlot) {
      victim?.assistLog.clear();
      return;
    }
    const killer = this.units[killerSlot];
    if (!killer) {
      victim?.assistLog.clear();
      return;
    }

    // Award Teamplay Assist (+1 A) to teammates who dealt >= 15 dmg to the victim within the last ~5.0s!
    if (victim && isTeamMode(this.config.mode) && victim.assistLog.size > 0) {
      for (const [helperSlot, entry] of victim.assistLog.entries()) {
        if (helperSlot === killerSlot) continue;
        if (this.tick - entry.tick > 65 || entry.dmg < 15) continue;
        const helper = this.units[helperSlot];
        if (helper && helper.team === killer.team) {
          helper.assists++;
        }
      }
      victim.assistLog.clear();
    }

    // Occasional humanized bot taunt after scoring a frag!
    if (!killer.isHuman && this.rand(100) < (killer.multiKillCount >= 2 ? 60 : 18)) {
      this.triggerTaunt(killerSlot);
    }

    // Vampire mutator heals +30 HP on kill!
    if (this.mutator === 'vampire' && killer.alive === 1) {
      killer.hp = Math.min(killer.maxHp, killer.hp + 30);
      this.updateHealthBar(killer);
    }

    killer.streak++;
    if (killer.streak > killer.bestStreak) killer.bestStreak = killer.streak;

    if (!this.firstBloodDone) {
      this.firstBloodDone = true;
      this.pushAnnounce('FIRST BLOOD!', 'red', killer.name.toUpperCase());
    }

    // Multi-kill window (~4 seconds = 52 ticks)
    if (this.tick - killer.lastKillTick <= 52) {
      killer.multiKillCount++;
    } else {
      killer.multiKillCount = 1;
    }
    killer.lastKillTick = this.tick;

    if (killer.multiKillCount === 2) {
      this.pushAnnounce('DOUBLE KILL!', 'gold', killer.name.toUpperCase());
    } else if (killer.multiKillCount === 3) {
      this.pushAnnounce('TRIPLE KILL!', 'gold', killer.name.toUpperCase());
    } else if (killer.multiKillCount >= 4) {
      this.pushAnnounce('MEGA KILL!', 'red', killer.name.toUpperCase());
    }

    if (killer.streak === 3) {
      this.pushAnnounce('KILLING SPREE!', 'cyan', `${killer.name.toUpperCase()} (3)`);
    } else if (killer.streak === 5) {
      this.pushAnnounce('RAMPAGE!', 'red', `${killer.name.toUpperCase()} (5)`);
    } else if (killer.streak === 7) {
      this.pushAnnounce('UNSTOPPABLE!', 'gold', `${killer.name.toUpperCase()} (7)`);
    } else if (killer.streak === 10) {
      this.pushAnnounce('GODLIKE!', 'gold', `${killer.name.toUpperCase()} (10)`);
    }
  }

  private pushSound(soundId: number, targetSlot = -1, vibrate = false): void {
    this.tickSounds.push({ soundId, targetSlot, vibrate });
  }

  private addKillFeed(killerSlot: number, victimSlot: number, weapon: number): void {
    const killerUnit = killerSlot >= 0 && killerSlot < this.units.length ? this.units[killerSlot] : null;
    const victimUnit = this.units[victimSlot];
    const killerName = killerUnit ? killerUnit.name : 'Arena';
    const victimName = victimUnit?.name ?? 'Unknown';
    const killerTeam = killerUnit ? (killerUnit.skinOffset > 0 ? 0 : 1) : -1;
    const victimTeam = victimUnit ? (victimUnit.skinOffset > 0 ? 0 : 1) : 0;
    this.killFeed.push({
      id: this.nextKillId++,
      killerId: killerSlot,
      victimId: victimSlot,
      killerTeam,
      victimTeam,
      killerName,
      victimName,
      weapon,
      time: this.tick,
    });
    if (this.killFeed.length > 5) {
      this.killFeed.shift();
    }
  }

  private spawnEffect(x: number, y: number, type: number, owner: number, noSplash = false): void {
    let activeCount = 0;
    for (let i = 0; i < this.effects.length; i++) {
      if (this.effects[i].ttl >= 1) activeCount++;
    }
    if (activeCount >= 42) return;
    for (let i = 0; i < this.effects.length; i++) {
      if (this.effects[i].ttl < 1) {
        this.effects[i].x = x;
        this.effects[i].y = y;
        this.effects[i].ttl = EFFECT_FRAMES[type].length + 1;
        this.effects[i].type = type;
        this.effects[i].owner = owner;
        this.effects[i].noSplash = noSplash;
        return;
      }
    }
  }

  private updateHealthBar(u: UnitInternal): void {
    u.hpBarWidth = (u.hp * u.width * u.hpScale) >> 16;
    u.hpBarColor = 0x00ff00;
    if (u.width - u.hpBarWidth >= (u.width >> 2) + (u.width >> 1)) {
      u.hpBarColor = 0xff0000;
    } else if (u.width - u.hpBarWidth >= u.width >> 2) {
      u.hpBarColor = 0xffff00;
    }
  }

  private shuffleSpawnArray(arr: [number, number][]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.rand(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  private shuffleSpawnPools(): void {
    this.shuffleSpawnArray(this.expandedSpawnsSoldier);
    this.shuffleSpawnArray(this.expandedSpawnsMutant);
    this.shuffleSpawnArray(this.expandedSpawnsFfa);
    this.spawnCursorSoldier = 0;
    this.spawnCursorMutant = 0;
    this.spawnCursorFfa = 0;
  }

  /**
   * Scans the loaded arena for EVERY safe, flat, open-headroom platform tile across ALL vertical tiers
   * and builds 3 distributed pools:
   * - Soldier Zone (Left 42% of map, all floors)
   * - Mutant Zone (Right 42% of map, all floors)
   * - FFA Pool (Full map, all floors)
   * Guarantees every single fighter (up to 32P, even 30v2!) gets a unique coordinate with zero stacking!
   */
  private buildExpandedSpawnPools(): void {
    const w = this.level.width;
    const h = this.level.height;
    const leftMaxCol = Math.max(6, Math.floor(w * 0.42));
    const rightMinCol = Math.min(w - 7, Math.ceil(w * 0.58));

    const addIfSpaced = (list: [number, number][], col: number, row: number, minDx = 3): void => {
      for (const p of list) {
        if (Math.abs(p[1] - row) <= 1 && Math.abs(p[0] - col) < minDx) return;
      }
      list.push([col, row]);
    };

    const soldier: [number, number][] = [];
    const mutant: [number, number][] = [];
    const ffa: [number, number][] = [];

    // 1. Seed with authentic map spawn points first (deduplicated)
    for (const sp of this.level.spawnsSoldier) {
      if (sp[0] >= 1 && sp[0] <= w - 2 && sp[1] >= 2 && sp[1] <= h - 3) {
        addIfSpaced(soldier, sp[0], sp[1], 2);
      }
    }
    for (const sp of this.level.spawnsMutant) {
      if (sp[0] >= 1 && sp[0] <= w - 2 && sp[1] >= 2 && sp[1] <= h - 3) {
        addIfSpaced(mutant, sp[0], sp[1], 2);
      }
    }
    for (const sp of this.level.spawnsFfa) {
      if (sp[0] >= 1 && sp[0] <= w - 2 && sp[1] >= 2 && sp[1] <= h - 3) {
        addIfSpaced(ffa, sp[0], sp[1], 2);
      }
    }

    // 2. Scan ALL vertical tiers (upper bridges, mid platforms, lower decks) for verified safe flat spawns
    const isSafeSpawn = (col: number, floorRow: number): boolean => {
      const floor = this.getTileAt(col, floorRow);
      if (floor.floorOffset === 0 || floor.floorOffset === 2 || floor.slope !== 0) return false;
      // Solid adjacent support so fighter never spawns on a tiny 1-tile spike
      const leftOk = this.getTileAt(col - 1, floorRow).floorOffset !== 0;
      const rightOk = this.getTileAt(col + 1, floorRow).floorOffset !== 0;
      if (!leftOk && !rightOk) return false;
      // Full open headroom for 36px-tall fighter
      if (this.getTileAt(col, floorRow - 1).floorOffset !== 0) return false;
      if (this.getTileAt(col, floorRow - 2).floorOffset !== 0) return false;
      if (this.getTileAt(col, floorRow - 3).floorOffset === 2) return false;
      return true;
    };

    for (let floorRow = 3; floorRow <= h - 2; floorRow++) {
      const spawnRow = floorRow - 1;
      for (let col = 2; col <= w - 3; col++) {
        if (!isSafeSpawn(col, floorRow)) continue;
        addIfSpaced(ffa, col, spawnRow, 3);
        if (col <= leftMaxCol) {
          addIfSpaced(soldier, col, spawnRow, 3);
        } else if (col >= rightMinCol) {
          addIfSpaced(mutant, col, spawnRow, 3);
        }
      }
    }

    // 3. Fallback safety for extreme 30v2 on tiny arenas: if a team pool < 30, relax spacing to 2 tiles & slightly expand zone
    if (soldier.length < 31) {
      const extLeft = Math.min(w - 4, leftMaxCol + 8);
      for (let floorRow = 3; floorRow <= h - 2; floorRow++) {
        for (let col = 2; col <= extLeft; col++) {
          if (isSafeSpawn(col, floorRow)) addIfSpaced(soldier, col, floorRow - 1, 2);
        }
      }
    }
    if (mutant.length < 31) {
      const extRight = Math.max(3, rightMinCol - 8);
      for (let floorRow = 3; floorRow <= h - 2; floorRow++) {
        for (let col = extRight; col <= w - 3; col++) {
          if (isSafeSpawn(col, floorRow)) addIfSpaced(mutant, col, floorRow - 1, 2);
        }
      }
    }

    this.expandedSpawnsSoldier = soldier.length > 0 ? soldier : [[6, Math.max(3, h - 4)]];
    this.expandedSpawnsMutant = mutant.length > 0 ? mutant : [[Math.max(8, w - 7), Math.max(3, h - 4)]];
    this.expandedSpawnsFfa = ffa.length > 0 ? ffa : [[Math.floor(w / 2), Math.max(3, h - 4)]];
    this.shuffleSpawnPools();
  }

  /**
   * Deals the next unique, enemy-safe, unoccupied coordinate from the shuffled expanded spawn pool.
   * Spreads players cleanly across ALL vertical tiers of their zone with zero clone stacking!
   */
  private pickSmartSafeSpawn(u: UnitInternal): [number, number] {
    const mode = this.config.mode;
    const teamMode = isTeamMode(mode);
    const useSoldierPool = (u.team === 0) !== this.teamSideFlipped;
    const pool = teamMode
      ? useSoldierPool
        ? this.expandedSpawnsSoldier
        : this.expandedSpawnsMutant
      : this.expandedSpawnsFfa;
    if (!pool || pool.length === 0) return [10, 10];

    const n = pool.length;
    const startIdx = teamMode
      ? useSoldierPool
        ? this.spawnCursorSoldier % n
        : this.spawnCursorMutant % n
      : this.spawnCursorFfa % n;

    const advanceCursor = (chosenOffset: number): void => {
      const next = (startIdx + chosenOffset + 1) % n;
      if (teamMode) {
        if (useSoldierPool) this.spawnCursorSoldier = next;
        else this.spawnCursorMutant = next;
      } else {
        this.spawnCursorFfa = (next + this.rand(Math.max(1, n >> 2))) % n;
      }
    };

    const evalSpot = (sp: [number, number]): { minAny: number; minEnemy: number } => {
      const sx = sp[0] << 4;
      const sy = sp[1] << 4;
      let minAny = 9999;
      let minEnemy = 9999;
      for (const other of this.units) {
        if (other.id === u.id || other.alive === 0) continue;
        const d = Math.hypot(other.x - sx, other.y - sy);
        if (d < minAny) minAny = d;
        if (other.team !== u.team && d < minEnemy) minEnemy = d;
      }
      return { minAny, minEnemy };
    };

    // Pass 1: Ideal spot — unoccupied (>= 44px from anyone) AND safe from enemies (wider safety margin during TDM/TKOTH respawns!)
    const safeEnemyDist = teamMode && (mode === 1 || mode === 8) && this.tick > 10 ? 220 : 165;
    for (let k = 0; k < n; k++) {
      const sp = pool[(startIdx + k) % n];
      const { minAny, minEnemy } = evalSpot(sp);
      if (minAny >= 44 && minEnemy >= safeEnemyDist) {
        advanceCursor(k);
        return sp;
      }
    }

    // Anti-Spawn-Trap Dynamic Flip (TDM & Team KOTH): if home side is overrun by enemies, respawn cleanly on the safe side of the arena!
    if (teamMode && (mode === 1 || mode === 8) && this.tick > 10 && this.expandedSpawnsFfa.length > 0) {
      let bestSp: [number, number] | null = null;
      let bestEnemyDist = -1;
      const ffaPool = this.expandedSpawnsFfa;
      const fn = ffaPool.length;
      const fStart = this.spawnCursorFfa % fn;
      for (let k = 0; k < fn; k++) {
        const sp = ffaPool[(fStart + k) % fn];
        const { minAny, minEnemy } = evalSpot(sp);
        if (minAny >= 36 && minEnemy > bestEnemyDist) {
          bestEnemyDist = minEnemy;
          bestSp = sp;
          if (bestEnemyDist >= 260) {
            this.spawnCursorFfa = (fStart + k + 1) % fn;
            break;
          }
        }
      }
      if (bestSp && bestEnemyDist >= 130) {
        return bestSp;
      }
    }

    // Pass 2: Unoccupied spot (>= 26px from anyone) and not point-blank on an enemy (>= 90px)
    for (let k = 0; k < n; k++) {
      const sp = pool[(startIdx + k) % n];
      const { minAny, minEnemy } = evalSpot(sp);
      if (minAny >= 26 && minEnemy >= 90) {
        advanceCursor(k);
        return sp;
      }
    }

    // Pass 3: Strictly unoccupied spot (>= 22px from anyone, guarantees 32/32 unique even in packed 32P FFA!)
    for (let k = 0; k < n; k++) {
      const sp = pool[(startIdx + k) % n];
      const { minAny } = evalSpot(sp);
      if (minAny >= 22) {
        advanceCursor(k);
        return sp;
      }
    }

    // Pass 4: Next unique coordinate in the shuffled deck
    const fallback = pool[startIdx];
    advanceCursor(0);
    return fallback;
  }

  private respawnUnit(idx: number): void {
    const u = this.units[idx];
    u.respawnTimer = 0;
    u.aiState[0] = 0;
    u.animReq[0] = -1;
    u.aiRand = 99;

    if (this.config.mode === 6) {
      this.applyGunGameLoadout(u);
    } else if (this.config.mode === 10 && u.infected) {
      this.applyInfectedLoadout(u);
    } else {
      const wl = this.weaponLoadout;
      const singleMap: Partial<Record<WeaponLoadout, number>> = {
        chainsaw: 0,
        mg: 1,
        shotgun: 2,
        rocket: 3,
        plasma: 4,
        railgun: 5,
      };
      for (let w = 0; w < 6; w++) {
        u.ownedWeapons[w] = 0;
        u.ammo[w] = 0;
      }
      if (this.mutator === 'instagib') {
        u.ownedWeapons[5] = 1;
        u.ammo[5] = 999;
        u.weapon = 5;
      } else if (singleMap[wl] !== undefined) {
        const sw = singleMap[wl]!;
        u.ownedWeapons[sw] = 1;
        u.ammo[sw] = sw === 0 ? 1 : 999;
        u.weapon = sw;
      } else if (wl === 'full') {
        for (let w = 0; w < 6; w++) {
          u.ownedWeapons[w] = 1;
          u.ammo[w] = w === 0 ? 1 : w === 1 ? 100 : w === 2 ? 40 : w === 4 ? 50 : 25;
        }
        u.weapon = 1;
      } else {
        // 'all' or 'basic' (Saw + MG)
        u.ownedWeapons[0] = 1;
        u.ammo[0] = 1;
        u.ownedWeapons[1] = 1;
        u.ammo[1] = 100;
        if (wl === 'all' && this.config.allWeaponsCheat && u.isHuman) {
          for (let w = 2; w < 6; w++) {
            u.ownedWeapons[w] = 1;
            u.ammo[w] = w === 2 ? 100 : w === 4 ? 15 : 10;
          }
        }
        u.weapon = 1;
      }
    }

    if (this.config.mode === 9 && u.id === this.juggernautSlot) {
      u.maxHp = 280;
      u.hpScale = Math.floor((65536 + 140) / 280);
      if (this.weaponLoadout === 'all' || this.weaponLoadout === 'full') {
        u.ownedWeapons[2] = 1; u.ammo[2] = Math.max(u.ammo[2], 40);
        u.ownedWeapons[3] = 1; u.ammo[3] = Math.max(u.ammo[3], 25);
        u.ownedWeapons[4] = 1; u.ammo[4] = Math.max(u.ammo[4], 50);
        if (u.weapon < 2) u.weapon = 3;
      }
    } else if (this.config.mode === 10 && u.infected) {
      u.maxHp = u.isAlphaMutant ? 280 : 160;
      u.hpScale = Math.floor((65536 + (u.maxHp >> 1)) / u.maxHp);
      u.maxSpeed = u.isAlphaMutant ? 8 : 7;
    } else if (u.maxHp !== 100) {
      u.maxHp = 100;
      u.hpScale = Math.floor((65536 + 50) / 100);
    }

    u.speedMod = this.mutator === 'low_grav' ? -1 : 0;
    u.spawnIdx++;

    const sp = this.pickSmartSafeSpawn(u);
    u.x = sp[0] << 4;
    u.y = sp[1] << 4;

    u.vx = 0;
    u.vy = 0;
    u.inAir = 1;
    u.airJumpsLeft = 1;
    u.jumpWasHeld = false;
    u.downWasHeld = false;
    u.dropThroughTileY = -1;
    u.fallPeakY = u.y;
    u.hp = u.maxHp;
    u.armor = this.config.mode === 9 && u.id === this.juggernautSlot ? 100 : 0;
    u.hpBarColor = 0x00ff00;
    u.hpBarWidth = (u.hp * u.width * u.hpScale) >> 16;
    u.alive = 1;
    // Smart Movement-Aware Spawn Protection: 6s while still, drops to 2s once moving, 0s when firing!
    u.spawnProtect = this.config.mode === 10 && u.infected ? 20 : 78;
    u.spawnMoved = false;
    u.grenades = this.grenadesAllowed() && !(this.config.mode === 10 && u.infected) ? 2 : 0;
    u.grenadeCooldown = 0;
    u.grenadeCharge = 0;
    u.grenadeLowLob = false;
    u.grenadeCancelled = false;
    u.poisonTicks = 0;
    u.poisonAcc = 0;
    u.mutationStun = 0;
    u.regenCooldown = 0;
    u.lastKillerName = '';
    u.lastKillerWeapon = -1;
    u.assistLog.clear();
    u.burnTimer = 0;
    u.quadTimer = 0;
    u.fireCooldown = 0;
    u.wantFire = 0;
    u.aiStuckTicks = 0;
    // Stagger post-spawn AI reaction & assign tactical squad lane (High / Mid / Low) so bots fan out organically!
    u.aiThinkTimer = 1 + (u.id % 5) + this.rand(4);
    u.aiLane = (u.id + this.rand(2)) % 3;
    u.dir = u.x < (this.level.width << 3) ? 1 : 0;
    u.aiPatrolDir = u.dir === 1 ? 1 : -1;
    u.aiFlipCount = 0;
    u.aiFlipTimer = 0;
    u.aiCommitTicks = 0;
    u.aiTurnCd = 0;
    u.aiDetourTicks = 0;
    u.aiDetourOriginY = 0;
    u.aiClimbBoostTicks = 0;
    u.aiReactTicks = 0;
    u.aiReactDir = 0;

    this.spawnEffect(u.x, u.y + this.halfUnitH, u.skinOffset > 0 ? 8 : 9, idx);
  }

  private clampAndUpdateTile(u: UnitInternal): void {
    this.cS = u.x >> 4;
    this.cT = u.y >> 4;
    if (this.cS > this.level.width - 2) {
      this.cS = this.level.width - 2;
      u.x = (this.cS << 4) + 16;
    }
    if (this.cS < 1) {
      this.cS = 1;
      u.x = this.cS << 4;
    }
    if (this.cT > this.level.height - 2) {
      u.hp = 0;
      if (u.alive === 1) {
        this.pushSound(4, u.id, true);
        u.respawnTimer = this.respawnTicks;
        u.alive = 0;
        u.deaths++;
        u.streak = 0;
        u.multiKillCount = 0;
        u.lastKillerName = 'THE VOID';
        u.lastKillerWeapon = -1;
        this.addKillFeed(-1, u.id, -1);
        if (this.config.mode === 4) {
          this.onLmsUnitDied(u.id);
        } else {
          this.onModeKill(-1, u.id);
        }
      }
      u.burnTimer = 0;
      u.animReq[0] = 4;
      const enemyFlagIdx = u.team === 0 ? 1 : 0;
      if (this.flags[enemyFlagIdx].carrier === u.id) {
        const baseSpr = this.assets.unitSprites[FLAG_SPRITE_BASE - 1];
        const poleSpr = this.assets.unitSprites[98];
        this.flags[enemyFlagIdx].carrier = -1;
        this.flags[enemyFlagIdx].x = this.flags[enemyFlagIdx].baseX + (baseSpr.w >> 1) - 3;
        this.flags[enemyFlagIdx].y = this.flags[enemyFlagIdx].baseY - poleSpr.h + (baseSpr.h >> 1) - 3;
      }
      this.cT = this.level.height - 1;
    }
    if (this.cT < 0) {
      this.cT = 0;
    }
    this.aw = this.cS << 4;
    this.ax = this.cT << 4;
  }

  private getTileAt(tx: number, ty: number) {
    if (tx < 0 || tx >= this.level.width || ty < 0 || ty >= this.level.height) {
      return this.assets.tiles[0];
    }
    const id = this.level.tiles[tx][ty];
    return this.assets.tiles[id] ?? this.assets.tiles[0];
  }

  private applySlope(u: UnitInternal): boolean {
    const tile = this.getTileAt(this.cS, this.cT);
    if (u.inAir === 0 && tile.slope !== 0) {
      if (tile.slope === 2) {
        u.y = this.ax + ((u.x - this.aw) >> 1) + tile.floorOffset;
        return true;
      }
      if (tile.slope === -2) {
        u.y = this.ax + ((-u.x + this.aw + 16) >> 1) + tile.floorOffset;
        return true;
      }
      return true;
    }
    return false;
  }

  private onUnitMoved(u: UnitInternal): void {
    if (!u.spawnMoved && u.spawnProtect > 0) {
      u.spawnMoved = true;
      if (u.spawnProtect > 26) u.spawnProtect = 26; // ~2s grace after starting to move
    }
  }

  private actionDropThrough(u: UnitInternal): boolean {
    if (!this.enhancedPhysics || u.inAir !== 0 || u.downWasHeld) return false;
    const tx = u.x >> 4;
    const ty = u.y >> 4;
    // Already on bottom-most safe row -> NEVER drop into the death void (y = height - 1)!
    if (ty >= this.level.height - 2) return false;

    // If standing on a diagonal slope whose underside seam sits at ty + 1, clear past ty + 1 cleanly!
    const curTile = this.getTileAt(tx, ty);
    const nextTile = this.getTileAt(tx, ty + 1);
    const isSlopeSeam =
      nextTile.floorOffset < 0 ||
      nextTile.floorOffset === 1 ||
      (curTile.slope !== 0 && nextTile.floorOffset !== 0);
    const scanStart = isSlopeSeam ? ty + 2 : ty + 1;

    // Pit protection: scan center column (plus movement-direction neighbor when running across edges)
    const checkCol = (col: number): boolean => {
      if (col < 0 || col >= this.level.width) return false;
      for (let y = scanStart; y <= this.level.height - 2; y++) {
        if (this.getTileAt(col, y).floorOffset !== 0) return true;
      }
      return false;
    };
    let hasSafeFloor = checkCol(tx);
    if (!hasSafeFloor && u.vx !== 0) {
      hasSafeFloor = checkCol(tx + (u.vx > 0 ? 1 : -1));
    }
    if (!hasSafeFloor) return false;

    u.dropThroughTileY = isSlopeSeam ? ty + 1 : ty;
    u.inAir = 1;
    // Start at vy = 0 with tiny 2px release so falling follows the exact same smooth gravity curve as jumping!
    u.vy = 0;
    u.y += 2;
    u.animReq[0] = 2;
    return true;
  }

  private actionJump(u: UnitInternal): void {
    this.onUnitMoved(u);
    if (u.inAir === 0 && u.animReq[1] !== 1) {
      u.animReq[0] = 1;
      u.animReq[1] = 1;
      u.animFrame = -1;
      u.animState = 4;
      u.airJumpsLeft = 1;
      this.tickFx.push({ kind: 'jump', x: u.x, y: u.y, unitId: u.id, doubleJump: false });
    } else if (
      (this.enhancedPhysics || (this.config.mode === 10 && u.infected)) &&
      u.inAir === 1 &&
      u.airJumpsLeft > 0 &&
      !u.jumpWasHeld
    ) {
      u.airJumpsLeft--;
      u.dropThroughTileY = -1; // Cancel active drop-through so mid-air jump lands cleanly back on the upper platform!
      const zombieLeap = this.config.mode === 10 && u.infected ? (u.isAlphaMutant ? -17 : -16) : -14;
      u.vy = u.speedMod === -1 ? -11 : zombieLeap;
      u.animReq[0] = 1;
      u.animReq[1] = -1;
      u.animState = 4;
      u.animFrame = 0;
      this.tickFx.push({ kind: 'jump', x: u.x, y: u.y, unitId: u.id, doubleJump: true });
    }
  }

  private actionLeft(u: UnitInternal): void {
    this.onUnitMoved(u);
    u.dir = 0;
    if (u.speedMod === 0) u.vx -= FRICTION << 1;
    else if (u.speedMod === -1) u.vx -= FRICTION;
    else if (u.speedMod === 1) u.vx -= FRICTION << 2;
    if (u.vx < -u.maxSpeed) u.vx = -u.maxSpeed;
    if (u.inAir === 0) u.animReq[0] = 0;
  }

  private actionRight(u: UnitInternal): void {
    this.onUnitMoved(u);
    u.dir = 1;
    if (u.speedMod === 0) u.vx += FRICTION << 1;
    else if (u.speedMod === -1) u.vx += FRICTION;
    else if (u.speedMod === 1) u.vx += FRICTION << 2;
    if (u.vx > u.maxSpeed) u.vx = u.maxSpeed;
    if (u.inAir === 0) u.animReq[0] = 0;
  }

  private switchWeapon(u: UnitInternal, dir: -1 | 1 = 1): void {
    if (this.config.mode === 6) return; // Locked to current Gun Game tier
    const start = u.weapon;
    let w = start;
    while (true) {
      w = (w + dir + 6) % 6;
      if (w === start) return;
      if (u.ownedWeapons[w] === 1 && u.ammo[w] > 0) {
        u.weapon = w;
        return;
      }
    }
  }

  private fireWeapon(u: UnitInternal): void {
    const w = u.weapon;
    let activeProjs = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (this.projectiles[i].ttl >= 1) activeProjs++;
    }
    if (activeProjs >= 44) {
      return;
    }
    if (u.fireCooldown === 0 && u.ammo[w] > 0) {
      // Firing cancels spawn protection immediately (fair play)
      if (u.spawnProtect > 0) u.spawnProtect = 0;
      const isZombieClaw = this.config.mode === 10 && u.infected && w === 0;
      u.fireCooldown =
        this.mutator === 'instagib'
          ? 7
          : isZombieClaw
            ? u.isAlphaMutant
              ? 5
              : 6
            : WEAPON_COOLDOWNS[w];
      const infiniteSingle =
        this.weaponLoadout === 'mg' ||
        this.weaponLoadout === 'shotgun' ||
        this.weaponLoadout === 'rocket' ||
        this.weaponLoadout === 'plasma' ||
        this.weaponLoadout === 'railgun';
      if (w > 0 && this.mutator !== 'instagib' && this.config.mode !== 6 && !infiniteSingle) {
        u.ammo[w]--;
      }
      for (let i = 0; i < this.projectiles.length; i++) {
        const p = this.projectiles[i];
        if (p.ttl < 1) {
          let frameIdx =
            this.assets.weaponTables[w][0] +
            this.assets.weaponTables[w][11] +
            u.skinOffset;
          if (u.inAir === 1) frameIdx += 11;
          const dirSign = u.dir === 1 ? 1 : -1;
          p.fireDir = dirSign;
          p.originX = u.x;
          p.vx = PROJ_SPEED * dirSign;

          if (w !== 0) {
            const frame = this.assets.animFrames[frameIdx];
            const muzzleDx = frame && frame.length >= 3 ? frame[frame.length - 3] : 0;
            const muzzleDy = frame && frame.length >= 3 ? frame[frame.length - 2] : -18;
            p.x = u.x + muzzleDx * dirSign;
            const sprH = this.assets.unitSprites[WEAPON_SPRITE_IDS[w]]?.h ?? 4;
            p.y = u.y + muzzleDy - (w !== 5 ? (sprH >> 1) + 1 : 3);
          } else {
            p.x = u.x;
            p.y = u.y - this.halfUnitH;
          }

          if (w !== 5) {
            const spr = this.assets.unitSprites[WEAPON_SPRITE_IDS[w]];
            p.w = spr?.w ?? 4;
            p.h = spr?.h ?? 4;
          }
          p.owner = u.id;
          p.weapon = w;
          p.pulse = 0;

          // Fair 16:9 Balanced Weapon Ranges (all strictly <= 260px < 284px half-screen sightline -> ZERO off-screen sniping!)
          const enh = this.enhancedPhysics;
          switch (w) {
            case 0:
              p.damage =
                this.config.mode === 10 && u.infected
                  ? u.isAlphaMutant
                    ? 34
                    : 28
                  : this.config.mode === 6 && u.gunTier === GUN_GAME_ORDER.length - 1
                    ? DMG_MELEE + 3
                    : DMG_MELEE;
              p.ttl = 2;
              p.w = 20;
              p.h = 5;
              // In Infection mode, Mutants emit menacing zombie growls via FX instead of Chainsaw motor buzz!
              if (!(this.config.mode === 10 && u.infected)) {
                this.pushSound(8, u.id);
              }
              break;
            case 1: // Machinegun: snappy 14px/tick ballistic bullets (~210px enh) / 8px/tick classic
              p.vx = (enh ? 14 : PROJ_SPEED) * dirSign;
              p.damage = DMG_MG;
              p.ttl = enh ? 16 : 20;
              break;
            case 2: // Shotgun: punchy 15px/tick close-mid blast (~150px enh) / 8px/tick classic
              p.vx = (enh ? 15 : PROJ_SPEED) * dirSign;
              p.damage = DMG_SHOTGUN;
              p.ttl = enh ? 11 : 20;
              break;
            case 3: // Rocket Launcher: brisk yet dodgeable 11px/tick missile (~231px enh) / 8px/tick classic
              p.vx = (enh ? 11 : PROJ_SPEED) * dirSign;
              p.damage = 0;
              p.ttl = enh ? 22 : 20;
              u.vx = u.dir === 0 ? (JUMP_SPEED >> 1) : -(JUMP_SPEED >> 1);
              this.pushSound(1, u.id);
              break;
            case 4: // Plasma Gun: energetic 12px/tick bolts (~192px enh) / 8px/tick classic
              p.vx = (enh ? 12 : PROJ_SPEED) * dirSign;
              p.damage = DMG_PLASMA;
              p.ttl = enh ? 17 : 20;
              break;
            case 5: // Railgun: 260px max (visible on 16:9 screen, wall-clipped, reveals laser trail)
              p.vx = 0;
              p.damage = this.mutator === 'instagib' ? 400 : DMG_RAILGUN;
              p.ttl = 2;
              p.h = 5;
              if (enh) {
                const railRange = 260;
                let maxDist = railRange;
                for (let step = 8; step < railRange; step += 8) {
                  const tx = (p.x + dirSign * step) >> 4;
                  const ty = p.y >> 4;
                  if (this.getTileAt(tx, ty).floorOffset === 2) {
                    maxDist = step;
                    break;
                  }
                }
                p.w = maxDist;
                p.x += dirSign * (maxDist >> 1);
              } else {
                p.w = CLASSIC_W;
                p.x += u.dir === 0 ? -(CLASSIC_W >> 1) : (CLASSIC_W >> 1);
              }
              this.pushSound(5, u.id);
              break;
          }

          if (u.quadTimer > 0) {
            p.damage = Math.round(p.damage * 2.5);
          } else if (this.config.mode === 9 && u.id === this.juggernautSlot) {
            p.damage = Math.round(p.damage * 1.45);
          }
          // Exact pixel-measured barrel bore tip per weapon & faction (so muzzle flashes, sparks & barrel smoke erupt straight out of the barrel hole!)
          const isSol = u.skinOffset > 0;
          const tipDx =
            w === 1 ? (isSol ? 22.5 : 22.8) :
            w === 2 ? (isSol ? 25.2 : 24.0) :
            w === 3 ? (isSol ? 22.2 : 21.5) :
            w === 4 ? (isSol ? 27.5 : 26.5) :
            w === 5 ? (isSol ? 24.2 : 23.2) : 14;
          const tipDy =
            w === 1 ? (isSol ? -13.4 : -14.0) :
            w === 2 ? (isSol ? -15.5 : -14.8) :
            w === 3 ? (isSol ? -15.6 : -15.9) :
            w === 4 ? (isSol ? -18.1 : -18.2) :
            w === 5 ? (isSol ? -17.1 : -17.5) : -16;
          const muzzleX = w === 0 ? p.x : u.x + dirSign * tipDx;
          const muzzleY = w === 0 ? p.y : u.y + tipDy;
          this.tickFx.push({
            kind: 'fire',
            x: muzzleX,
            y: muzzleY,
            dir: u.dir,
            weapon: w,
            owner: u.id,
          });
          break;
        }
      }
    }
    if (u.ammo[w] === 0) {
      this.switchWeapon(u);
    }
  }

  // =========================================================================
  // REBORN 2.0 — Humanized Smart Arena AI (replaces legacy J2ME waypoint AI)
  // =========================================================================

  /** True if (tx, ty) is a real walkable/landable surface (not empty air, not bottom void, not buried inside a solid wall) */
  private isLandableTile(tx: number, ty: number): boolean {
    if (tx < 1 || tx > this.level.width - 2 || ty < 1 || ty > this.level.height - 2) return false;
    const t = this.getTileAt(tx, ty);
    if (t.floorOffset === 0) return false;
    if (t.floorOffset === 2 && this.getTileAt(tx, ty - 1).floorOffset === 2) return false;
    return true;
  }

  /** Returns the Y tile row of the first safe landable surface at/below startTy in column tx, or -1 if lethal void pit */
  private findSafeFloorY(tx: number, startTy: number): number {
    if (tx < 1 || tx > this.level.width - 2) return -1;
    const maxSafeY = this.level.height - 2;
    for (let y = Math.max(1, startTy); y <= maxSafeY; y++) {
      if (this.isLandableTile(tx, y)) return y;
    }
    return -1;
  }

  private hasFloorBelow(tx: number, ty: number, maxDrop = 4): boolean {
    if (tx < 1 || tx > this.level.width - 2) return false;
    const maxY = Math.min(this.level.height - 2, ty + maxDrop);
    for (let y = Math.max(1, ty); y <= maxY; y++) {
      if (this.isLandableTile(tx, y)) return true;
    }
    return false;
  }

  /** Checks all the way down to the bottom safe row (height - 2) to distinguish a safe drop from a lethal void pit */
  private hasSafeDropBelow(tx: number, ty: number): boolean {
    return this.findSafeFloorY(tx, ty) >= 0;
  }

  /** Scans across a pit gap for a realistic, unobstructed landing ledge within jump/double-jump reach */
  private findJumpableLanding(
    tx: number,
    ty: number,
    dirSign: number
  ): { dist: number; landCol: number; landRow: number; needDouble: boolean } | null {
    const canDouble = this.enhancedPhysics || this.mutator === 'low_grav';
    const maxJumpTiles = canDouble ? 8 : 5;
    const minDy = canDouble ? -3 : -2;
    const maxSafeY = this.level.height - 2;
    for (let d = 2; d <= maxJumpTiles; d++) {
      const lx = tx + dirSign * d;
      if (lx < 2 || lx > this.level.width - 3) return null;
      // Stop scanning if a solid vertical wall blocks jump trajectory
      if (
        d <= 4 &&
        ty >= 2 &&
        this.getTileAt(lx, ty - 1).floorOffset === 2 &&
        this.getTileAt(lx, ty - 2).floorOffset === 2
      ) {
        return null;
      }
      const maxDown = d <= 4 ? maxSafeY : Math.min(maxSafeY, ty + 4);
      for (let ly = Math.max(1, ty + minDy); ly <= maxDown; ly++) {
        if (this.isLandableTile(lx, ly)) {
          const needDouble = canDouble && (d >= 5 || ly <= ty - 2);
          return { dist: d, landCol: lx, landRow: ly, needDouble };
        }
      }
    }
    return null;
  }

  private canJumpGap(tx: number, ty: number, dirSign: number): boolean {
    return this.findJumpableLanding(tx, ty, dirSign) !== null;
  }

  /**
   * Simulates the exact parabolic fall trajectory from (x, y, vx, vy) using engine gravity.
   * Returns true if the unit lands cleanly on a solid tile before hitting the bottom death void!
   */
  private predictsSafeLanding(x: number, y: number, vx: number, vy: number): boolean {
    const W = this.level.width;
    const maxSafeY = this.level.height - 2;
    const grav = this.mutator === 'low_grav' ? 1 : GRAVITY;
    let sx = x;
    let sy = y;
    let svy = vy;
    for (let step = 0; step < 28; step++) {
      svy = Math.min(JUMP_SPEED, svy + grav);
      sx += vx;
      sy += svy;
      const col = sx >> 4;
      const row = sy >> 4;
      if (col < 1 || col > W - 2 || row > maxSafeY) return false;
      if (svy > 0 && row >= 1 && this.isLandableTile(col, row)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks if jumping from (x, y) in `dirSign` can physically land on a solid platform (either with single jump,
   * mid-air brake onto a lower pillar, or Enhanced Double Jump at apex).
   */
  private canJumpSafelyAcross(u: UnitInternal, dirSign: number): { ok: boolean; needDouble: boolean } {
    const spd = u.maxSpeed * dirSign;
    const initVy = -JUMP_SPEED;
    // 1. Standard full-speed jump across gap
    if (this.predictsSafeLanding(u.x, u.y, spd, initVy)) {
      return { ok: true, needDouble: false };
    }
    // 2. Jump and air-brake at apex onto a closer stepping stone
    const grav = this.mutator === 'low_grav' ? 1 : GRAVITY;
    let sx = u.x;
    let sy = u.y;
    let svy = initVy;
    for (let t = 0; t < 12; t++) {
      svy = Math.min(JUMP_SPEED, svy + grav);
      sx += spd;
      sy += svy;
      if (svy >= -2 && this.predictsSafeLanding(sx, sy, 0, svy)) {
        return { ok: true, needDouble: false };
      }
      // 3. Enhanced Double Jump at apex!
      if ((this.enhancedPhysics || this.mutator === 'low_grav') && svy >= 0) {
        const djVy = this.mutator === 'low_grav' ? -11 : -14;
        if (this.predictsSafeLanding(sx, sy, spd, djVy) || this.predictsSafeLanding(sx, sy, Math.trunc(spd * 0.5), djVy)) {
          return { ok: true, needDouble: true };
        }
        break;
      }
    }
    return { ok: false, needDouble: false };
  }

  /** Finds a reachable landing strictly in `dir` (forward crossing) or falls back to nearest safe column in either direction */
  private findAirRescueColumn(
    fromCol: number,
    fromRow: number,
    wantDir: number,
    vy: number,
    hasDoubleJump: boolean
  ): { col: number; floorY: number; forward: boolean } | null {
    const canDouble = hasDoubleJump && (this.enhancedPhysics || this.mutator === 'low_grav');
    const dir = wantDir >= 0 ? 1 : -1;
    // 1. Prefer committing FORWARD across the gap if a reachable landing exists ahead!
    const maxForwardDist = canDouble ? 7 : vy <= 2 ? 5 : 3;
    const maxForwardUp = canDouble ? 4 : vy < 0 ? 2 : 0;
    const minForwardY = Math.max(1, fromRow - maxForwardUp);
    for (let d = 1; d <= maxForwardDist; d++) {
      const col = fromCol + dir * d;
      if (col < 2 || col > this.level.width - 3) break;
      const fy = this.findSafeFloorY(col, minForwardY);
      if (fy >= 0) {
        return { col, floorY: fy, forward: true };
      }
    }
    // 2. Forward gap unreachable (e.g. knocked off cliff or falling too low): emergency steer to nearest safe ledge!
    const maxUp = canDouble ? 5 : 2;
    const minReachY = Math.max(1, fromRow - maxUp);
    let best: { col: number; floorY: number; score: number } | null = null;
    for (let d = 1; d <= 10; d++) {
      for (const sDir of [dir, -dir]) {
        const col = fromCol + sDir * d;
        if (col < 2 || col > this.level.width - 3) continue;
        const fy = this.findSafeFloorY(col, minReachY);
        if (fy < 0) continue;
        const score = d + (fy < fromRow ? (fromRow - fy) * 1.4 : 0);
        if (!best || score < best.score) {
          best = { col, floorY: fy, score };
        }
      }
      if (best && best.score <= d + 0.5) break;
    }
    return best ? { col: best.col, floorY: best.floorY, forward: false } : null;
  }

  private hasClearShot(x1: number, x2: number, y: number): boolean {
    if (!this.enhancedPhysics) return true;
    const step = x2 > x1 ? 16 : -16;
    const ty = y >> 4;
    let cx = x1 + step;
    let guard = 0;
    while ((step > 0 ? cx < x2 : cx > x2) && guard++ < 24) {
      if (this.getTileAt(cx >> 4, ty).floorOffset === 2) return false;
      cx += step;
    }
    return true;
  }

  private selectBestWeaponForRange(u: UnitInternal, dist: number): void {
    if (this.config.mode === 6) {
      u.weapon = GUN_GAME_ORDER[Math.max(0, Math.min(GUN_GAME_ORDER.length - 1, u.gunTier))];
      return;
    }
    if (this.mutator === 'instagib') {
      u.weapon = 5;
      return;
    }
    const canUse = (w: number) => u.ownedWeapons[w] === 1 && u.ammo[w] > 0;
    let order: number[];
    if (dist < 42) {
      // Close quarters: avoid self-rocketing!
      order = [2, 0, 4, 1, 5, 3];
    } else if (dist < 135) {
      // Mid-range sweet spot
      order = [3, 4, 2, 5, 1, 0];
    } else {
      // Long range
      order = [5, 3, 4, 1, 2, 0];
    }
    for (const w of order) {
      if (canUse(w)) {
        u.weapon = w;
        return;
      }
    }
  }

  /** Scans left vs right along current platform to find the nearest safe drop-off edge */
  private findNearestDropDir(tx: number, ty: number, fallbackDir: number): number {
    for (let d = 1; d <= 18; d++) {
      const rx = tx + d;
      const lx = tx - d;
      const rightEdge =
        rx < this.level.width - 2 &&
        !this.hasFloorBelow(rx, ty, 1) &&
        this.hasSafeDropBelow(rx, ty);
      const leftEdge =
        lx > 1 &&
        !this.hasFloorBelow(lx, ty, 1) &&
        this.hasSafeDropBelow(lx, ty);
      if (rightEdge && !leftEdge) return 1;
      if (leftEdge && !rightEdge) return -1;
      if (rightEdge && leftEdge) return fallbackDir;
    }
    return fallbackDir;
  }

  /** Scans left vs right along current platform to find the nearest jumpable upper ledge (dy = 2..5) */
  private findNearestClimbDir(tx: number, ty: number, fallbackDir: number): number {
    const maxClimb = this.enhancedPhysics ? 5 : 3;
    const hasLedgeAbove = (cx: number): boolean => {
      for (let dy = 2; dy <= maxClimb; dy++) {
        if (ty - dy >= 1 && this.getTileAt(cx, ty - dy).floorOffset !== 0) return true;
      }
      return false;
    };
    for (let d = 1; d <= 18; d++) {
      const rx = tx + d;
      const lx = tx - d;
      const rOk = rx < this.level.width - 2 && this.hasFloorBelow(rx, ty, 2) && hasLedgeAbove(rx);
      const lOk = lx > 1 && this.hasFloorBelow(lx, ty, 2) && hasLedgeAbove(lx);
      if (rOk && !lOk) return 1;
      if (lOk && !rOk) return -1;
      if (rOk && lOk) return fallbackDir;
    }
    return fallbackDir;
  }

  private runAiForUnit(u: UnitInternal): void {
    const diff = this.botDifficulty;
    const dodgeChance = diff === 'easy' ? 24 : diff === 'nightmare' ? 92 : 64;
    const fireChance = diff === 'easy' ? 50 : diff === 'nightmare' ? 96 : 82;
    const thinkInterval = diff === 'easy' ? 11 : diff === 'nightmare' ? 5 : 8;
    const isFlagCarrier =
      this.config.mode === 3 &&
      (this.flags[0].carrier === u.id || this.flags[1].carrier === u.id);

    if (u.aiDodgeCd > 0) u.aiDodgeCd--;
    if (u.aiTurnCd > 0) u.aiTurnCd--;
    if (u.aiFlipTimer > 0) {
      u.aiFlipTimer--;
      if (u.aiFlipTimer === 0) u.aiFlipCount = 0;
    }
    if (u.aiCommitTicks > 0) u.aiCommitTicks--;
    if (u.aiClimbBoostTicks > 0) u.aiClimbBoostTicks--;
    if (u.aiDetourTicks > 0) {
      u.aiDetourTicks--;
      // Detour succeeded as soon as we land on a different vertical deck!
      if (u.inAir === 0 && Math.abs(u.y - u.aiDetourOriginY) >= 28) {
        u.aiDetourTicks = 0;
        u.aiCommitTicks = 0;
      }
    }

    // 1. Stuck detection & recovery
    if (Math.abs(u.x - u.aiLastX) < 2 && u.inAir === 0) {
      u.aiStuckTicks++;
    } else {
      u.aiStuckTicks = 0;
    }
    u.aiLastX = u.x;

    // 2. Dodge incoming hostile rockets / plasma (ground jump OR mid-air double-jump!)
    if (u.aiDodgeCd === 0 && (u.inAir === 0 || (this.enhancedPhysics && u.airJumpsLeft > 0))) {
      for (const p of this.projectiles) {
        if (p.ttl < 1 || p.weapon < 3 || p.weapon > 4) continue;
        const owner = this.units[p.owner];
        if (!owner || owner.team === u.team) continue;
        const dx = u.x - p.x;
        const headingToward = (dx > 0 && p.vx > 0) || (dx < 0 && p.vx < 0);
        if (headingToward && Math.abs(dx) < 125 && Math.abs(p.y - (u.y - 18)) < 28) {
          if (this.rand(100) < dodgeChance) {
            // Don't reflex-hop blindly into a void pit if standing on a narrow cliff edge!
            const nextCol = Math.max(1, Math.min(this.level.width - 2, (u.x + u.vx * 3) >> 4));
            if (u.inAir === 1 || this.hasSafeDropBelow(nextCol, this.cT)) {
              if (u.inAir === 1) u.jumpWasHeld = false;
              this.actionJump(u);
              u.aiDodgeCd = 13;
              break;
            }
          }
        }
      }
    }

    // 2b. Humanized Frag Grenade Evade: flee & hop away from nearby ticking grenades!
    if (this.grenades.length > 0) {
      const evadeChance = diff === 'nightmare' ? 88 : diff === 'normal' ? 62 : 25;
      for (const g of this.grenades) {
        if (g.fuse <= 0 || g.fuse > 18) continue;
        const isThreat = g.team !== u.team || (g.owner === u.id && g.fuse <= 11);
        if (!isThreat) continue;
        const dx = u.x - g.x;
        const dy = Math.abs(g.y - (u.y - 14));
        if (Math.abs(dx) <= 58 && dy <= 42 && this.rand(100) < evadeChance) {
          const awayDir = dx >= 0 ? 1 : -1;
          const safeAway = this.hasFloorBelow(this.cS + awayDir, this.cT, 3);
          const fleeDir = safeAway ? awayDir : -awayDir;
          if (this.hasFloorBelow(this.cS + fleeDir, this.cT, 3)) {
            if (fleeDir < 0) this.actionLeft(u);
            else this.actionRight(u);
          }
          if (u.aiDodgeCd === 0 && g.fuse <= 12 && (u.inAir === 0 || (this.enhancedPhysics && u.airJumpsLeft > 0))) {
            if (u.inAir === 1) u.jumpWasHeld = false;
            this.actionJump(u);
            u.aiDodgeCd = 10;
          }
          u.aiPatrolDir = fleeDir;
          u.aiCommitTicks = 4;
          return;
        }
      }
    }

    // 2c. Humanized Reactive Turn-Around after taking fire from behind (~230-310ms human reaction delay!)
    if (u.aiReactTicks > 0) {
      u.aiReactTicks--;
      if (u.aiReactTicks === 0 && u.aiReactDir !== 0) {
        u.dir = u.aiReactDir > 0 ? 1 : 0;
        u.aiPatrolDir = u.aiReactDir;
        u.aiCommitTicks = 0;
        u.aiTurnCd = 0;
        u.aiReactDir = 0;
      }
    }

    // 3. Re-evaluate tactical objective periodically
    u.aiThinkTimer--;
    if (u.aiThinkTimer <= 0) {
      u.aiThinkTimer = thinkInterval + this.rand(4);
      let goalFound = false;

      // 3a. CTF tactical roles
      if (this.config.mode === 3) {
        const myTeam = u.team;
        const enemyTeam = 1 - myTeam;
        const myFlag = this.flags[myTeam];
        const enemyFlag = this.flags[enemyTeam];
        const baseSpr = this.assets.unitSprites[FLAG_SPRITE_BASE - 1];
        const poleSpr = this.assets.unitSprites[98];
        const myHomeX = myFlag.baseX + (baseSpr.w >> 1) - 3;

        if (enemyFlag.carrier === u.id) {
          u.aiTargetX = myFlag.baseX;
          u.aiTargetY = myFlag.baseY;
          goalFound = true;
        } else if (myFlag.carrier !== -1) {
          const carrier = this.units[myFlag.carrier];
          if (carrier && carrier.alive === 1) {
            u.aiTargetX = carrier.x;
            u.aiTargetY = carrier.y;
            goalFound = true;
          }
        } else if (Math.abs(myFlag.x - myHomeX) > 20 && myFlag.carrier === -1) {
          u.aiTargetX = myFlag.x;
          u.aiTargetY = myFlag.y + poleSpr.h;
          goalFound = true;
        } else if (enemyFlag.carrier === -1 && this.rand(100) < 70) {
          u.aiTargetX = enemyFlag.x;
          u.aiTargetY = enemyFlag.y + poleSpr.h;
          goalFound = true;
        } else if (enemyFlag.carrier !== -1) {
          const ally = this.units[enemyFlag.carrier];
          if (ally && ally.alive === 1) {
            u.aiTargetX = ally.x;
            u.aiTargetY = ally.y;
            goalFound = true;
          }
        }
      }

      // 3a-2. KOTH / Team KOTH: rush AND actively hold the active Hill Beacon!
      if (!goalFound && (this.config.mode === 7 || this.config.mode === 8)) {
        const inHill =
          Math.abs(u.x - this.hillX) <= this.hillRadius - 6 && Math.abs(u.y - this.hillY) <= 40;
        if (!inHill || this.hillContested || u.hp > 35) {
          // Spread teammates across distinct hold lanes inside the Hill instead of stacking/marching in lockstep
          const spreadAnchor = (((u.id * 19) % 5) - 2) * 12;
          const jitter = inHill ? this.rand(13) - 6 : this.rand(17) - 8;
          const maxOff = Math.max(8, this.hillRadius - 12);
          const patrolOffset = Math.max(-maxOff, Math.min(maxOff, spreadAnchor + jitter));
          u.aiTargetX = this.hillX + patrolOffset;
          u.aiTargetY = this.hillY;
          goalFound = true;
        }
      }

      // 3a-3. Juggernaut: Hunters swarm the Boss!
      if (!goalFound && this.config.mode === 9 && u.id !== this.juggernautSlot && this.juggernautSlot >= 0) {
        const boss = this.units[this.juggernautSlot];
        if (boss && boss.alive === 1) {
          u.aiTargetX = boss.x;
          u.aiTargetY = boss.y;
          goalFound = true;
        }
      }

      // 3a-4. Gun Game: Arena hunters swarm the Final-Tier Golden Chainsaw Leader Bounty!
      if (!goalFound && this.config.mode === 6 && u.gunTier < GUN_GAME_ORDER.length - 1) {
        const bounty = this.units.find(
          (other) => other.id !== u.id && other.alive === 1 && other.gunTier === GUN_GAME_ORDER.length - 1
        );
        if (bounty && this.rand(100) < 70) {
          u.aiTargetX = bounty.x;
          u.aiTargetY = bounty.y;
          goalFound = true;
        }
      }

      // 3b. Humanized Combat Threat & Arsenal Assessment (Fight vs Loot vs Airdrop!)
      let powerWeaponCount = 0;
      for (let w = 2; w <= 5; w++) {
        if (u.ownedWeapons[w] === 1 && u.ammo[w] > 0) powerWeaponCount++;
      }
      let immediateEnemyThreat = false;
      for (const other of this.units) {
        if (other.id === u.id || other.team === u.team || other.alive === 0) continue;
        if (Math.abs(other.x - u.x) < 120 && Math.abs(other.y - u.y) < 42) {
          immediateEnemyThreat = true;
          break;
        }
      }
      const needsHealthUrgent = u.poisonTicks > 0 || u.hp <= u.maxHp * 0.42;
      const needsWeaponUpgrade = powerWeaponCount === 0;
      // Well-armed healthy bots finish an active close-range duel instead of turning their back for random loot!
      const busyInCloseDuel = immediateEnemyThreat && !needsHealthUrgent && !needsWeaponUpgrade;

      // 3b-1. Resource, Weapon, Survival & Ammo Control (reachable across adjacent tiers via jump/drop!)
      if (!goalFound && !busyInCloseDuel && this.mutator !== 'instagib' && this.config.mode !== 6 && !(this.config.mode === 10 && u.infected)) {
        const restrictWeapons =
          this.weaponLoadout !== 'all' && this.weaponLoadout !== 'full';
        const mapPxH = this.level.height << 4;
        const lanePrefY =
          u.aiLane === 0 ? mapPxH * 0.28 : u.aiLane === 1 ? mapPxH * 0.55 : mapPxH * 0.8;
        let bestScore = 0;
        let bestPk: PickupInternal | null = null;
        for (const pk of this.pickups) {
          if (pk.respawnTimer !== 0) continue;
          const dy = Math.abs(pk.y - u.y);
          if (dy > 96) continue;
          const dist = Math.abs(pk.x - u.x) + dy * 1.9;
          if (dist > 340) continue;
          let prio = 0;
          if (pk.type === 0 && u.poisonTicks > 0) prio = 310; // Urgent Bio-Cure Medkit when poisoned!
          else if (pk.type === 7) prio = 245; // Quad Damage!
          else if (pk.type === 0 && u.hp < u.maxHp * 0.68) prio = u.hp < 38 ? 245 : 175;
          else if (pk.type === 1 && u.armor < 50) prio = 120;
          else if (!restrictWeapons && pk.type > 8) {
            const wIdx = pk.type - 7;
            // Smart power-weapon preference: Railgun (5) & Rocket (3) > Plasma (4) & Shotgun (2); huge boost if still on starter MG!
            const tierVal = wIdx === 5 ? 58 : wIdx === 3 ? 52 : wIdx === 4 ? 44 : 36;
            const starterBoost = needsWeaponUpgrade ? 55 : powerWeaponCount >= 2 ? -35 : 0;
            if (u.ownedWeapons[wIdx] === 0) prio = Math.max(0, 118 + tierVal + starterBoost);
            else if (u.ammo[wIdx] < 18) prio = 92 + Math.round(tierVal * 0.5);
          } else if (!restrictWeapons && pk.type > 1 && pk.type < 7) {
            const wIdx = pk.type - 1;
            if (u.ownedWeapons[wIdx] === 1 && u.ammo[wIdx] < 22) {
              prio = 90 + wIdx * 10;
            }
          }
          if (prio <= 0) continue;
          // Squad lane affinity + deterministic bot jitter so teammates fan out across upper/mid/lower pickups!
          const laneBias = Math.abs(pk.y - lanePrefY) * 0.18;
          const botSpread = ((u.id * 29 + (pk.x >> 3)) % 22);
          const score = prio - dist * 0.42 - laneBias + botSpread;
          if (score > bestScore) {
            bestScore = score;
            bestPk = pk;
          }
        }
        // Bots also opportunistically hunt dropped weapons & armor from fallen fighters!
        let bestLoot: LootDropInternal | null = null;
        for (const ld of this.lootDrops) {
          if (ld.pickupDelay > 0 || ld.ttl <= 10) continue;
          const dy = Math.abs(ld.y - u.y);
          if (dy > 72) continue;
          const dist = Math.abs(ld.x - u.x) + dy * 1.8;
          if (dist > 220) continue;
          let prio = 0;
          if (ld.kind === 'quad' && ld.ttl > 26) {
            prio = 235;
          } else if (ld.kind === 'armor' && u.armor < 65) {
            prio = 130;
          } else if (ld.kind === 'weapon' && !restrictWeapons && ld.weapon !== undefined) {
            const w = ld.weapon;
            const tierVal = w === 5 ? 58 : w === 3 ? 52 : w === 4 ? 44 : 36;
            const starterBoost = needsWeaponUpgrade ? 55 : powerWeaponCount >= 2 ? -30 : 0;
            if (u.ownedWeapons[w] === 0 && w >= 2) prio = Math.max(0, 128 + tierVal + starterBoost);
            else if (u.ammo[w] < 22) prio = 95 + Math.round(tierVal * 0.5);
          }
          if (prio <= 0) continue;
          const score = prio - dist * 0.45;
          if (score > bestScore) {
            bestScore = score;
            bestPk = null;
            bestLoot = ld;
          }
        }
        if (bestLoot) {
          u.aiTargetX = bestLoot.x;
          u.aiTargetY = bestLoot.y;
          goalFound = true;
        } else if (bestPk) {
          u.aiTargetX = bestPk.x;
          u.aiTargetY = bestPk.y;
          goalFound = true;
        }
      }

      // 3b-2. Humanized Tactical Airdrop Contestation (need-driven, squad-capped so bots NEVER swarm robotically!)
      if (!goalFound && !busyInCloseDuel && this.airdropCrates.length > 0 && !(this.config.mode === 10 && u.infected)) {
        const isTeamMode =
          this.config.mode === 1 || this.config.mode === 3 || this.config.mode === 5 || this.config.mode === 8;
        const maxSeekersPerTeam = isTeamMode ? 2 : 1;
        let bestCrate: AirdropCrateInternal | null = null;
        let bestCrateScore = 0;
        for (const cr of this.airdropCrates) {
          if (cr.ttl <= 12) continue;
          // Bots react to landed crates OR anticipate a crate about to touch down (final 90px of parachute descent!)
          const isSoonLanding = cr.state === 'parachute' && cr.targetY - cr.y <= 90;
          if (cr.state !== 'landed' && !isSoonLanding) continue;

          // Count how many teammates are already rushing this crate — cap to keep squad combat organic!
          let teamSeekers = 0;
          for (const mate of this.units) {
            if (mate.id === u.id || mate.alive === 0) continue;
            if (isTeamMode && mate.team !== u.team) continue;
            if (
              Math.abs(mate.aiTargetX - cr.x) < 52 &&
              Math.abs(mate.aiTargetY - cr.targetY) < 52
            ) {
              teamSeekers++;
            }
          }
          if (teamSeekers >= maxSeekersPerTeam) continue;

          const dist = Math.abs(cr.x - u.x) + Math.abs(cr.targetY - u.y) * 1.55;
          // Evaluate genuine bot need + individual personality so only relevant bots peel off for the drop!
          const personalityAffinity = (u.id + cr.id) % 3; // 0 = eager hunter, 1 = balanced, 2 = fighter-first
          let desire = 0;
          let maxDist = 260;
          if (cr.kind === 'medic') {
            if (u.poisonTicks > 0 || u.hp < u.maxHp * 0.72) {
              desire = u.hp < u.maxHp * 0.45 ? 290 : 210;
              maxDist = 440;
            } else {
              desire = 70;
              maxDist = 115; // Full-HP bots mostly leave Medic drops for injured teammates!
            }
          } else if (cr.kind === 'arsenal') {
            if (needsWeaponUpgrade) {
              desire = 270;
              maxDist = 450;
            } else if (powerWeaponCount === 1 || personalityAffinity === 0) {
              desire = 195;
              maxDist = 340;
            } else {
              desire = 110;
              maxDist = 175;
            }
          } else {
            // 'overcharge' (Quad Damage): high priority for opportunists, ignored by fighter-first bots far away
            desire = personalityAffinity === 2 ? 140 : 255;
            maxDist = personalityAffinity === 2 ? 200 : 440;
          }
          if (dist > maxDist) continue;
          const score = desire - dist * 0.45 - teamSeekers * 45;
          if (score > bestCrateScore) {
            bestCrateScore = score;
            bestCrate = cr;
          }
        }
        if (bestCrate) {
          // Stand slightly off-center while parachute is still descending so the bot doesn't accidentally get crushed!
          const standOffX =
            bestCrate.state === 'parachute' ? (u.x < bestCrate.x ? -22 : 22) : 0;
          u.aiTargetX = bestCrate.x + standOffX;
          u.aiTargetY = bestCrate.targetY;
          goalFound = true;
        }
      }

      // 3c. Smart Target Selection (prefer same-tier, squad lane altitude, wounded targets, flag carriers & Boss!)
      if (!goalFound) {
        const mapPxH = this.level.height << 4;
        const lanePrefY =
          u.aiLane === 0 ? mapPxH * 0.28 : u.aiLane === 1 ? mapPxH * 0.55 : mapPxH * 0.8;
        let nearest: UnitInternal | null = null;
        let bestScore = Infinity;
        for (const other of this.units) {
          if (other.id === u.id || other.team === u.team || other.alive === 0) continue;
          let score =
            Math.abs(other.x - u.x) +
            Math.abs(other.y - u.y) * 2.1 +
            Math.abs(other.y - lanePrefY) * 0.45 +
            ((u.id * 41 + other.id * 19) % 85);
          if (other.hp < 45) score -= 75; // Finish weakened opponents!
          if (
            this.config.mode === 3 &&
            (this.flags[0].carrier === other.id || this.flags[1].carrier === other.id)
          ) {
            score -= 130;
          }
          if (this.config.mode === 9 && other.id === this.juggernautSlot) {
            score -= 110;
          }
          if (score < bestScore) {
            bestScore = score;
            nearest = other;
          }
        }
        if (nearest) {
          u.targetUnit = nearest.id;
          u.aiTargetX = nearest.x;
          u.aiTargetY = nearest.y;
        } else {
          if (u.x < 64) u.aiPatrolDir = 1;
          else if (u.x > this.maxRightX - 48) u.aiPatrolDir = -1;
          u.aiTargetX = u.x + u.aiPatrolDir * 200;
          u.aiTargetY = u.y;
        }
      }
    }

    // 4. Combat targeting, Jump-Shots & Dynamic Human-Like Positioning
    let combatEnemy: UnitInternal | null = null;
    let combatDist = Infinity;
    let jumpShotEnemy: UnitInternal | null = null;
    for (const enemy of this.units) {
      if (enemy.id === u.id || enemy.team === u.team || enemy.alive === 0) continue;
      if (enemy.spawnProtect > 0 && diff !== 'nightmare') continue;
      const dx = Math.abs(enemy.x - u.x);
      const dy = Math.abs(enemy.y - u.y);
      if (dx < 255 && dy < 34 && dx < combatDist) {
        if (this.hasClearShot(u.x, enemy.x, u.y - 18)) {
          combatDist = dx;
          combatEnemy = enemy;
        }
      } else if (
        diff !== 'easy' &&
        u.inAir === 0 &&
        dx > 22 &&
        dx < 155 &&
        u.y - enemy.y >= 28 &&
        u.y - enemy.y <= 54 &&
        !jumpShotEnemy
      ) {
        if (this.hasClearShot(u.x, enemy.x, enemy.y - 18)) {
          jumpShotEnemy = enemy;
        }
      }
    }

    // Opportunistic pro Jump-Shot against an enemy perched just above!
    if (!combatEnemy && jumpShotEnemy && u.inAir === 0 && this.rand(100) < (diff === 'nightmare' ? 35 : 18)) {
      u.dir = jumpShotEnemy.x >= u.x ? 1 : 0;
      this.selectBestWeaponForRange(u, Math.abs(jumpShotEnemy.x - u.x));
      this.actionJump(u);
    }

    let firedThisTick = false;
    let firedDir = u.dir;

    if (combatEnemy) {
      this.selectBestWeaponForRange(u, combatDist);
      const enemyRight = combatEnemy.x >= u.x ? 1 : 0;
      const enemyDir = enemyRight === 1 ? 1 : -1;

      const maxRange =
        u.weapon === 0
          ? 28
          : u.weapon === 5
            ? 250
            : u.weapon === 3
              ? 215
              : u.weapon === 1
                ? 198
                : u.weapon === 4
                  ? 184
                  : 145;
      if (combatDist <= maxRange && this.rand(100) < fireChance) {
        u.dir = enemyRight;
        this.fireWeapon(u);
        firedThisTick = true;
        firedDir = enemyRight;
      }

      // Flag carriers fire opportunistically while sprinting home — never stop to duel!
      if (!isFlagCarrier) {
        const lowHpRetreat = u.hp < 35 && u.quadTimer === 0 && combatDist < 145 && combatEnemy.hp > 40;
        const respectQuad = diff !== 'easy' && combatEnemy.quadTimer > 0 && u.quadTimer === 0 && combatDist < 155;
        const tooCloseForHeavy =
          (u.weapon === 3 && combatDist < 74) || (u.weapon === 5 && combatDist < 78);

        if (u.inAir === 0 && (lowHpRetreat || respectQuad || tooCloseForHeavy)) {
          // Tactical back-pedal / kiting while keeping aim on enemy!
          const awayDir = -enemyDir;
          if (this.hasFloorBelow(this.cS + awayDir, this.cT, 3)) {
            if (awayDir < 0) this.actionLeft(u);
            else this.actionRight(u);
            u.dir = enemyRight;
            if (diff !== 'easy' && this.rand(100) < (respectQuad ? 22 : 12)) this.actionJump(u);
            return;
          }
        }

        // Aggressive push with Shotgun (> 85px) or finishing a wounded enemy (< 40 HP)!
        const wantPush =
          !respectQuad &&
          ((u.weapon === 2 && combatDist > 82) ||
            (u.weapon >= 1 && u.weapon !== 3 && combatEnemy.hp < 40 && u.hp > 50 && combatDist > 52));
        if (u.inAir === 0 && wantPush && this.hasFloorBelow(this.cS + enemyDir, this.cT, 2)) {
          if (enemyDir < 0) this.actionLeft(u);
          else this.actionRight(u);
          u.dir = enemyRight;
          return;
        }

        // Dynamic mid-range combat stance (human-like micro-strafe + tactical hop instead of frozen turret!)
        if (u.inAir === 0 && u.weapon >= 1 && combatDist >= 30 && combatDist <= 165) {
          const enemyAimingAtMe =
            (combatEnemy.dir === 1 && combatEnemy.x < u.x) ||
            (combatEnemy.dir === 0 && combatEnemy.x > u.x);
          const hopProb = diff === 'nightmare' ? (enemyAimingAtMe ? 22 : 12) : diff === 'normal' ? (enemyAimingAtMe ? 14 : 8) : 4;
          const safeToHop =
            this.hasSafeDropBelow(this.cS, this.cT) &&
            this.hasSafeDropBelow(Math.max(1, Math.min(this.level.width - 2, (u.x + u.vx * 3) >> 4)), this.cT);
          if (safeToHop && this.rand(100) < hopProb) {
            this.actionJump(u);
          } else if (diff !== 'easy') {
            const strafePhase = ((this.tick >> 3) + u.id) & 3;
            const strafeDir = strafePhase === 0 ? -enemyDir : strafePhase === 2 ? enemyDir : 0;
            if (
              strafeDir !== 0 &&
              (strafeDir !== enemyDir || combatDist > 64) &&
              this.hasFloorBelow(this.cS + strafeDir, this.cT, 2)
            ) {
              if (strafeDir < 0) this.actionLeft(u);
              else this.actionRight(u);
            }
          }
          u.dir = enemyRight;
          return;
        }

        // Only turn toward enemy if grounded AND turn cooldown allows it (or aggressive charge with Chainsaw!)
        if (u.weapon === 0 && u.inAir === 0 && combatDist > 12) {
          u.aiPatrolDir = enemyDir;
          u.aiCommitTicks = 0;
        } else if (u.inAir === 0 && u.aiTurnCd === 0 && u.aiCommitTicks === 0 && combatDist > 44) {
          if (u.aiPatrolDir !== enemyDir) {
            u.aiPatrolDir = enemyDir;
            u.aiTurnCd = 16;
          }
        }
      }
    }

    // Opportunistic Bot Tactical Frag Grenade Throw (targets enemies below, KOTH clusters, or mid-range cover!)
    if (
      this.grenadesAllowed() &&
      u.grenades > 0 &&
      u.grenadeCooldown === 0 &&
      diff !== 'easy' &&
      this.rand(100) < (diff === 'nightmare' ? 7 : 3)
    ) {
      let lobDir = -1;
      let lobLow = false;
      for (const enemy of this.units) {
        if (enemy.id === u.id || enemy.team === u.team || enemy.alive === 0 || enemy.spawnProtect > 0) continue;
        const dx = enemy.x - u.x;
        const absDx = Math.abs(dx);
        const dy = enemy.y - u.y;
        // Enemy below on lower deck -> underhand drop lob!
        if (dy >= 20 && dy <= 115 && absDx >= 18 && absDx <= 110) {
          lobDir = dx >= 0 ? 1 : 0;
          lobLow = absDx < 64;
          break;
        }
        // Enemy in mid-range duel -> standard arc frag!
        if (Math.abs(dy) <= 32 && absDx >= 64 && absDx <= 145) {
          lobDir = dx >= 0 ? 1 : 0;
          lobLow = false;
          break;
        }
      }
      if (
        lobDir !== -1 ||
        ((this.config.mode === 7 || this.config.mode === 8) &&
          Math.abs(this.hillX - u.x) >= 48 &&
          Math.abs(this.hillX - u.x) <= 135 &&
          this.hillY >= u.y - 16)
      ) {
        u.dir = lobDir !== -1 ? lobDir : this.hillX >= u.x ? 1 : 0;
        this.throwGrenade(u, lobLow);
      }
    }

    // 5. Smooth Committed Platform Navigation (Hill Flow-Field + Safe Drop-Through + Anti-Treadmill Detour!)
    let wantDir = u.aiPatrolDir;
    let holdPosition = false;
    let flowGuided = false;
    let flowWantJump = false;

    const isKoth = this.config.mode === 7 || this.config.mode === 8;
    const targetingHill =
      isKoth &&
      Math.abs(u.aiTargetX - this.hillX) <= this.hillRadius + 16 &&
      Math.abs(u.aiTargetY - this.hillY) <= 24;
    const inHillNow =
      isKoth &&
      Math.abs(u.x - this.hillX) <= this.hillRadius - 4 &&
      Math.abs(u.y - this.hillY) <= 44;

    if (targetingHill && !inHillNow && u.inAir === 0) {
      // Grounded-only shortest-path Hill Flow Field: never reverse mid-air during a jump!
      const flow = this.lookupHillFlow(this.cS, this.cT);
      if (flow.action >= 2) {
        flowGuided = true;
        u.aiDetourTicks = 0;
        if (flow.action === 2) {
          wantDir = -1;
          u.aiPatrolDir = -1;
        } else if (flow.action === 3) {
          wantDir = 1;
          u.aiPatrolDir = 1;
        } else if (flow.action === 4 || flow.action === 8) {
          if (flow.dir !== 0) {
            wantDir = flow.dir;
            u.aiPatrolDir = flow.dir;
          } else {
            holdPosition = true; // Straight-up climb onto directly overhead ledge!
          }
          this.actionJump(u);
          flowWantJump = true;
          if (flow.action === 8) u.aiClimbBoostTicks = 12;
        } else if (flow.action === 5) {
          if (this.actionDropThrough(u)) {
            u.aiCommitTicks = 8;
            return;
          }
        } else if (flow.action === 6) {
          wantDir = -1;
          u.aiPatrolDir = -1;
          this.actionJump(u);
          flowWantJump = true;
        } else if (flow.action === 7) {
          wantDir = 1;
          u.aiPatrolDir = 1;
          this.actionJump(u);
          flowWantJump = true;
        }
      }
    } else if (targetingHill && !inHillNow && u.inAir === 1) {
      // Mid-air during a flow-guided jump: keep committed horizontal trajectory until landing!
      flowGuided = true;
    } else if (targetingHill && inHillNow && u.inAir === 0) {
      // Smart Hill-Hold: stay INSIDE the Hill Beacon zone instead of sprinting 50+ px past it!
      flowGuided = true;
      const dxHill = this.hillX - u.x;
      const dxSpot = u.aiTargetX - u.x;
      if (Math.abs(dxHill) > this.hillRadius - 14) {
        wantDir = dxHill > 0 ? 1 : -1;
        u.aiPatrolDir = wantDir;
      } else if (Math.abs(dxSpot) > 14 && u.aiTurnCd === 0) {
        const desired = dxSpot > 0 ? 1 : -1;
        if (desired !== u.aiPatrolDir) {
          u.aiPatrolDir = desired;
          u.aiTurnCd = 6;
        }
        wantDir = u.aiPatrolDir;
      } else if (Math.abs(dxSpot) <= 10) {
        holdPosition = true;
      }
    }

    if (!flowGuided && u.inAir === 0 && u.aiCommitTicks <= 0) {
      const dxTarget = u.aiTargetX - u.x;
      const dyTarget = u.aiTargetY - u.y;
      const absDx = Math.abs(dxTarget);
      const absDy = Math.abs(dyTarget);

      // Human-like Safe Drop-Through when target is below us on a thin platform (works even across distant lanes!)
      const dropPathBlocked =
        absDx >= 160 && !this.hasFloorBelow(this.cS + (dxTarget > 0 ? 2 : -2), this.cT, 2);
      if (
        dyTarget > 26 &&
        (absDx < 160 || u.aiDetourTicks > 0 || dropPathBlocked) &&
        this.hasSafeDropBelow(this.cS, this.cT + 1)
      ) {
        if (this.actionDropThrough(u)) {
          u.aiCommitTicks = 10;
          u.aiDetourTicks = 0;
          return;
        }
      }

      if (u.aiDetourTicks === 0) {
        if (absDy > 26 && absDx < 64) {
          // Target is directly ABOVE or BELOW us on another floor!
          const navDir =
            dyTarget > 0
              ? this.findNearestDropDir(this.cS, this.cT, u.aiPatrolDir)
              : this.findNearestClimbDir(this.cS, this.cT, u.aiPatrolDir);
          wantDir = navDir;
          u.aiPatrolDir = navDir;
          u.aiCommitTicks = 20;
          u.aiTurnCd = 18;
        } else if (absDx > 48 && u.aiTurnCd === 0) {
          const desired = dxTarget > 0 ? 1 : -1;
          if (desired !== u.aiPatrolDir) {
            u.aiPatrolDir = desired;
            u.aiTurnCd = 18;
          }
          wantDir = u.aiPatrolDir;
        }
      }
    }

    // Anti-stuck escape (only triggers if truly blocked horizontally, never while deliberately holding Hill!)
    if (!holdPosition && u.aiStuckTicks >= 6) {
      if (u.inAir === 0) {
        this.actionJump(u);
      }
      if (u.aiStuckTicks >= 12) {
        u.aiPatrolDir = -u.aiPatrolDir;
        wantDir = u.aiPatrolDir;
        u.aiCommitTicks = 18;
        u.aiTurnCd = 16;
        u.aiStuckTicks = 0;
      }
    }

    // World edge guards (hard override)
    if (u.x < 44) {
      wantDir = 1;
      u.aiPatrolDir = 1;
      u.aiCommitTicks = 16;
      u.aiTurnCd = 14;
      holdPosition = false;
    } else if (u.x > this.maxRightX - 28) {
      wantDir = -1;
      u.aiPatrolDir = -1;
      u.aiCommitTicks = 16;
      u.aiTurnCd = 14;
      holdPosition = false;
    }

    // Wall ahead? Jump over it!
    const nextTileX = this.cS + wantDir;
    const wallAhead =
      !holdPosition &&
      this.cT > 0 &&
      this.getTileAt(nextTileX, this.cT - 1).floorOffset === 2;
    if (wallAhead && u.inAir === 0) {
      this.actionJump(u);
    }

    // Cliff / ledge handling: distinguish SAFE lower-floor drop from LETHAL pit, and jump BEFORE the 1-tick windup walks off the edge!
    const standingOverAir = u.inAir === 0 && this.getTileAt(this.cS, this.cT).floorOffset === 0;
    const edgeProbeX = u.x + wantDir * 10;
    const edgeProbeCol = Math.max(1, Math.min(this.level.width - 2, edgeProbeX >> 4));
    const lookAheadCol = edgeProbeCol !== this.cS ? edgeProbeCol : nextTileX;
    const immediateFloor = this.hasFloorBelow(lookAheadCol, this.cT, 2);
    let jumpWindupHold = false;
    let airRescueActive = false;

    const onVeryLip = (wantDir > 0 && (u.x & 15) >= 11) || (wantDir < 0 && (u.x & 15) <= 5);
    if (!holdPosition && u.inAir === 0 && u.animReq[1] === 1 && !this.hasSafeDropBelow(lookAheadCol, this.cT)) {
      // Currently in the 1-tick ground jump windup at a pit edge: keep forward momentum without slipping off before takeoff!
      if (onVeryLip) {
        jumpWindupHold = true;
        u.vx = Math.sign(wantDir) * Math.min(3, Math.abs(u.vx));
      }
    } else if (!holdPosition && standingOverAir && this.hasSafeDropBelow(this.cS, this.cT) && !this.hasSafeDropBelow(nextTileX, this.cT)) {
      // Already stepped cleanly into a safe drop column next to a pit: fall straight down instead of reversing back onto the ledge!
      holdPosition = true;
      u.vx = 0;
    } else if (!holdPosition && u.inAir === 0 && !immediateFloor) {
      const safeDrop =
        this.hasSafeDropBelow(lookAheadCol, this.cT) &&
        this.hasSafeDropBelow(nextTileX, this.cT);
      const wantToDrop = u.aiTargetY > u.y + 18 || u.aiFlipCount >= 1 || u.aiDetourTicks > 0;
      const jumpPlan = this.canJumpSafelyAcross(u, wantDir);

      if (flowGuided && flowWantJump && jumpPlan.ok) {
        // Flow field already triggered exact gap jump from this ledge!
        if (jumpPlan.needDouble) u.aiClimbBoostTicks = 12;
        if (!safeDrop && u.animReq[1] === 1 && onVeryLip) {
          jumpWindupHold = true;
          u.vx = Math.sign(wantDir) * Math.min(3, Math.abs(u.vx));
        }
      } else if (safeDrop && wantToDrop) {
        // Confidently drop off ledge to lower platform!
        u.aiFlipCount = 0;
        u.aiCommitTicks = Math.max(u.aiCommitTicks, 10);
      } else if (jumpPlan.ok) {
        // Physics-verified safe gap jump to opposite platform/pillar!
        this.actionJump(u);
        if (jumpPlan.needDouble) u.aiClimbBoostTicks = 12;
        if (!safeDrop && onVeryLip) {
          jumpWindupHold = true;
          u.vx = Math.sign(wantDir) * Math.min(3, Math.abs(u.vx));
        }
        u.aiFlipCount = 0;
        u.aiCommitTicks = Math.max(u.aiCommitTicks, 12);
      } else if (safeDrop) {
        // Safe ground below: jump-carry forward or drop smoothly
        if (u.aiTargetY <= u.y + 16 && this.rand(100) < 65) {
          this.actionJump(u);
        }
        u.aiCommitTicks = Math.max(u.aiCommitTicks, 10);
      } else {
        // True lethal pit ahead with NO reachable landing! Brake hard & turn away cleanly (ZERO lemming walk-offs!)
        u.vx = 0;
        u.aiFlipCount++;
        u.aiFlipTimer = 90;
        if (u.aiFlipCount >= 2) {
          // Boxed in between two pits: first try dropping through or climbing up before leaping!
          if (this.hasSafeDropBelow(this.cS, this.cT + 1) && this.actionDropThrough(u)) {
            u.aiFlipCount = 0;
            u.aiDetourTicks = 0;
            u.aiCommitTicks = 10;
            return;
          }
          let climbed = false;
          const maxClimb = this.enhancedPhysics ? 5 : 3;
          for (let dy = 2; dy <= maxClimb; dy++) {
            if (this.cT - dy >= 1 && this.isLandableTile(this.cS, this.cT - dy)) {
              this.actionJump(u);
              if (dy >= 4) u.aiClimbBoostTicks = 12;
              climbed = true;
              break;
            }
          }
          if (!climbed) {
            wantDir = -wantDir;
            u.aiPatrolDir = wantDir;
          }
          u.aiFlipCount = 0;
          u.aiDetourTicks = 45;
          u.aiDetourOriginY = u.y;
          u.aiCommitTicks = 18;
          u.aiTurnCd = 16;
        } else {
          wantDir = -wantDir;
          u.aiPatrolDir = wantDir;
          u.aiTargetX = u.x + wantDir * 240;
          u.aiDetourTicks = 55;
          u.aiDetourOriginY = u.y;
          u.aiCommitTicks = 28;
          u.aiTurnCd = 20;
        }
      }
    }

    // Physics-Verified Mid-Air Landing & Pit-Rescue Controller:
    // Predicts exact parabolic touchdown every tick — brakes cleanly onto narrow pillars, commits forward across gaps,
    // and saves Double Jump for the exact moment it guarantees a safe landing!
    if (u.inAir === 1) {
      const fwdVx = wantDir * u.maxSpeed;
      const backVx = -wantDir * u.maxSpeed;
      const hasDouble = (this.enhancedPhysics || (this.config.mode === 10 && u.infected)) && u.airJumpsLeft > 0;
      const djVy = this.config.mode === 10 && u.infected ? (u.isAlphaMutant ? -17 : -16) : this.mutator === 'low_grav' ? -11 : -14;

      const fwdSafe = this.predictsSafeLanding(u.x, u.y, fwdVx, u.vy);
      if (fwdSafe) {
        // Forward trajectory already lands cleanly on a solid platform — keep cruising forward!
        if (this.findSafeFloorY(this.cS, this.cT) < 0) {
          airRescueActive = true; // Keep forward air momentum even if firing sideways!
        }
      } else {
        // Continuing full-speed forward will fall into a VOID PIT! Evaluate human recovery options in priority order:
        const brakeSafe = this.predictsSafeLanding(u.x, u.y, 0, u.vy);
        const curFloorY = this.findSafeFloorY(this.cS, this.cT);

        // Option 1: Double-jump FORWARD cleanly reaches the next platform (only fire once past rising peak so we get max reach!)
        const djFwdSafe = hasDouble && this.predictsSafeLanding(u.x, u.y, fwdVx, djVy);
        if (djFwdSafe && u.vy >= -2) {
          u.jumpWasHeld = false;
          this.actionJump(u);
          airRescueActive = true;
        } else if (brakeSafe && curFloorY >= 0 && (u.vy > 0 || !djFwdSafe)) {
          // Option 2: Right above a safe stepping stone/pillar — AIR-BRAKE cleanly to land squarely on it instead of overshooting!
          u.vx = Math.trunc(u.vx * 0.25);
          holdPosition = true;
        } else if (hasDouble && u.vy >= 0 && this.predictsSafeLanding(u.x, u.y, Math.trunc(fwdVx * 0.5), djVy)) {
          // Option 3: Half-speed forward double-jump reaches a nearby pillar!
          u.jumpWasHeld = false;
          this.actionJump(u);
          u.vx = Math.trunc(fwdVx * 0.5);
          airRescueActive = true;
        } else if (this.predictsSafeLanding(u.x, u.y, backVx, u.vy)) {
          // Option 4: Forward is impossible, steering BACK lands safely on the previous platform!
          wantDir = -wantDir;
          u.aiPatrolDir = wantDir;
          holdPosition = false;
          airRescueActive = true;
        } else if (hasDouble && this.predictsSafeLanding(u.x, u.y, backVx, djVy)) {
          // Option 5: Emergency Double-Jump BACK onto the safe ledge!
          wantDir = -wantDir;
          u.aiPatrolDir = wantDir;
          holdPosition = false;
          airRescueActive = true;
          if (u.vy >= -2) {
            u.jumpWasHeld = false;
            this.actionJump(u);
          }
        } else {
          // Option 6: Last-resort directional rescue toward nearest solid column + emergency double-jump!
          const rescue = this.findAirRescueColumn(this.cS, this.cT, wantDir, u.vy, hasDouble);
          if (rescue) {
            const steer = rescue.col > this.cS ? 1 : rescue.col < this.cS ? -1 : 0;
            if (steer !== 0) {
              wantDir = steer;
              u.aiPatrolDir = steer;
              holdPosition = false;
              airRescueActive = true;
            }
          }
          if (hasDouble && u.vy >= 2) {
            u.jumpWasHeld = false;
            this.actionJump(u);
          }
        }
      }
    }

    // Climb upward when underneath/approaching a jumpable upper ledge (also active during pit-escape detour!)
    const wantClimb = !flowGuided && (u.aiTargetY < u.y - 24 || u.aiFlipCount >= 1 || u.aiDetourTicks > 0);
    if (wantClimb && u.inAir === 0) {
      let ledgeDy = 0;
      const maxClimb = this.enhancedPhysics ? 5 : 3;
      for (let dx = 0; dx <= 2; dx++) {
        const lx = this.cS + dx * wantDir;
        for (let dy = 2; dy <= maxClimb; dy++) {
          if (this.cT - dy >= 1 && this.getTileAt(lx, this.cT - dy).floorOffset !== 0) {
            ledgeDy = dy;
            break;
          }
        }
        if (ledgeDy > 0) break;
      }
      if (ledgeDy > 0 && (u.aiDetourTicks > 0 || this.rand(100) < 75)) {
        this.actionJump(u);
        if (ledgeDy >= 4) u.aiClimbBoostTicks = 12;
      }
    } else if (
      this.enhancedPhysics &&
      (u.aiTargetY < u.y - 44 || u.aiClimbBoostTicks > 0) &&
      u.inAir === 1 &&
      u.vy >= 0 &&
      u.airJumpsLeft > 0
    ) {
      u.jumpWasHeld = false;
      this.actionJump(u);
      u.aiClimbBoostTicks = 0;
    }

    // Apply horizontal movement — NEVER overwrite facing direction backwards on a firing tick, and NEVER drop air-rescue steering!
    if (jumpWindupHold) {
      if (firedThisTick) u.dir = firedDir;
    } else if (holdPosition) {
      // Standing watch inside the Hill Zone (or air-braking cleanly onto a narrow pillar!)
      if (!firedThisTick && u.inAir === 0) {
        u.dir = this.hillX >= (this.mapPixelW >> 1) ? 0 : 1;
      } else if (firedThisTick) {
        u.dir = firedDir;
      }
    } else if (airRescueActive) {
      // Over a void pit: ALWAYS steer to safety first, even while firing sideways!
      if (wantDir < 0) this.actionLeft(u);
      else this.actionRight(u);
      if (firedThisTick) u.dir = firedDir;
    } else if (firedThisTick) {
      const moveMatchesAim = (firedDir === 1 && wantDir > 0) || (firedDir === 0 && wantDir < 0);
      if (moveMatchesAim) {
        if (wantDir < 0) this.actionLeft(u);
        else this.actionRight(u);
      }
      u.dir = firedDir;
    } else {
      if (wantDir < 0) this.actionLeft(u);
      else this.actionRight(u);
    }
  }

  private onLmsUnitDied(victimId: number): void {
    const count = this.units.length;
    if (this.lmsDeathsThisRound === count - 1) return;
    this.units[victimId].frags += this.lmsDeathsThisRound;
    this.lmsDeathsThisRound++;
    if (this.lmsDeathsThisRound === count - 1) {
      for (let i = 0; i < count; i++) {
        if (this.units[i].alive === 1) {
          this.units[i].frags += this.lmsDeathsThisRound;
          break;
        }
      }
      this.lmsDeathsThisRound = 0;
      this.startNextLmsRound();
    }
  }

  private awardLmsSurvivors(): void {
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].alive === 1) {
        this.units[i].frags += this.lmsDeathsThisRound;
        this.lmsDeathsThisRound++;
      }
    }
  }

  /**
   * Explicit Single-Player-only round skip for LMS / Team LMS after the player has been eliminated.
   * Never triggered by accidental Fire/Space/Click inputs and locked off in Multiplayer!
   */
  skipLmsRound(): boolean {
    if (this.matchOver || (this.config.mode !== 4 && this.config.mode !== 5)) return false;
    for (const u of this.units) {
      if (u.isHuman && u.alive === 1) return false;
    }
    if (this.config.mode === 4) {
      this.awardLmsSurvivors();
      this.startNextLmsRound();
      return true;
    }
    // Team LMS: credit the team currently holding more survivors (or draw if equal)
    let aliveS = 0;
    let aliveM = 0;
    for (const u of this.units) {
      if (u.alive !== 1) continue;
      if (u.team === 0) aliveS++;
      else aliveM++;
    }
    if (aliveS !== aliveM) {
      const winTeam = aliveS > aliveM ? 0 : 1;
      this.teamScores[winTeam]++;
      this.pushAnnounce(
        winTeam === 0 ? 'SOLDIERS WIN ROUND!' : 'MUTANTS WIN ROUND!',
        winTeam === 0 ? 'cyan' : 'red',
        `SCORE ${this.teamScores[0]} - ${this.teamScores[1]}`
      );
      if (this.config.roundLimit > 0 && this.teamScores[winTeam] >= this.config.roundLimit) {
        this.endMatch(winTeam === 0 ? 3 : 4);
        return true;
      }
    } else {
      this.pushAnnounce('ROUND SKIPPED', 'gold', `SCORE ${this.teamScores[0]} - ${this.teamScores[1]}`);
    }
    this.startNextLmsRound();
    return true;
  }

  private startNextLmsRound(): void {
    if (this.round < this.config.roundLimit) {
      this.round++;
    } else {
      this.endMatch(5);
      return;
    }
    this.lmsDeathsThisRound = 0;
    // Alternate team starting sides every round in Team LMS (fair halftime swap on asymmetric maps!)
    if (this.config.mode === 5 && this.round > 1) {
      this.teamSideFlipped = !this.teamSideFlipped;
    }
    this.shuffleSpawnPools();
    for (let i = 0; i < this.units.length; i++) {
      this.units[i].spawnIdx = i;
      this.respawnUnit(i);
    }
    for (const pk of this.pickups) {
      pk.respawnTimer = 0;
    }
    this.roundBannerTimer = 30;
    this.timeMin = this.config.timeLimitMin;
    this.timeMs = 0;
    for (const p of this.projectiles) p.ttl = 0;
    for (const ef of this.effects) ef.ttl = 0;
    this.lootDrops = [];
    this.grenades = [];
    this.airdropPlane = null;
    this.airdropCrates = [];
    this.airdropTimer =
      this.airdropMode === 'chaos'
        ? 90 + this.rand(30)
        : this.airdropMode === 'normal'
          ? 200 + this.rand(65)
          : 0;
  }

  private stepGrenades(): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse--;

      // Gravity & horizontal motion with wall bounce
      g.vy = Math.min(15, g.vy + GRAVITY);
      g.x += g.vx;
      if (g.x < 16) {
        g.x = 16;
        g.vx = Math.abs(g.vx) * 0.62;
        if (Math.abs(g.vx) >= 2) this.tickFx.push({ kind: 'grenade_bounce', x: g.x, y: g.y, speed: Math.abs(g.vx) });
      } else if (g.x > this.mapPixelW - 16) {
        g.x = this.mapPixelW - 16;
        g.vx = -Math.abs(g.vx) * 0.62;
        if (Math.abs(g.vx) >= 2) this.tickFx.push({ kind: 'grenade_bounce', x: g.x, y: g.y, speed: Math.abs(g.vx) });
      }

      const htx = Math.floor(g.x) >> 4;
      const hty = Math.floor(g.y) >> 4;
      if (this.getTileAt(htx, hty).floorOffset === 2) {
        g.vx = -g.vx * 0.6;
        g.x += g.vx;
        if (Math.abs(g.vx) >= 2) {
          this.tickFx.push({ kind: 'grenade_bounce', x: g.x, y: g.y, speed: Math.abs(g.vx) });
        }
      }

      // Vertical motion & solid platform/slope bounce!
      g.y += g.vy;
      if (g.y < 10) {
        g.y = 10;
        g.vy = Math.abs(g.vy) * 0.4;
      }
      if (g.y >= this.mapPixelH - 8) {
        this.grenades.splice(i, 1);
        continue;
      }

      if (g.vy > 0) {
        const tx = Math.floor(g.x) >> 4;
        const ty = Math.floor(g.y) >> 4;
        const tile = this.getTileAt(tx, ty);
        if (tile.floorOffset !== 0) {
          const localX = g.x - (tx << 4);
          let surfY = (ty << 4) + tile.floorOffset;
          if (tile.slope === 2) surfY = (ty << 4) + (localX >> 1) + tile.floorOffset;
          else if (tile.slope === -2) surfY = (ty << 4) + ((16 - localX) >> 1) + tile.floorOffset;
          if (g.y >= surfY - 2) {
            const impactSpd = Math.abs(g.vy);
            g.y = surfY - 1;
            if (impactSpd >= 4) {
              g.vy = -Math.max(2, Math.floor(impactSpd * 0.52));
              g.vx = g.vx * 0.72 + (tile.slope === 2 ? 1.1 : tile.slope === -2 ? -1.1 : 0);
              this.tickFx.push({ kind: 'grenade_bounce', x: g.x, y: g.y, speed: impactSpd });
            } else {
              // Rolling gently along floor/ramp until fuse expires!
              g.vy = 0;
              g.vx = g.vx * 0.78 + (tile.slope === 2 ? 0.65 : tile.slope === -2 ? -0.65 : 0);
              if (Math.abs(g.vx) < 0.35 && tile.slope === 0) g.vx = 0;
            }
          }
        }
      }

      // Detonate when fuse reaches 0!
      if (g.fuse <= 0) {
        this.detonateGrenade(g);
        this.grenades.splice(i, 1);
      }
    }
  }

  private detonateGrenade(g: GrenadeInternal): void {
    const owner = this.units[g.owner];
    const quadMult = owner && owner.quadTimer > 0 ? 2 : 1;
    const blastRadius = 58;

    this.spawnEffect(g.x, g.y, 3, g.owner, true);
    this.tickFx.push({ kind: 'grenade_explode', x: g.x, y: g.y, owner: g.owner });
    // Frag blast can shred nearby parachutes or crack open landed Airdrop crates!
    this.applyBlastToAirdrops(g.x, g.y, blastRadius, g.owner);

    for (let j = 0; j < this.units.length; j++) {
      const victim = this.units[j];
      if (victim.alive !== 1 || victim.spawnProtect > 0) continue;
      const isSelf = j === g.owner;
      // Respect team friendly-fire off (self-damage allowed at 50% for tactical Grenade Jumps!)
      if (!isSelf && owner && victim.team === owner.team) continue;

      const vCenterY = victim.y - (victim.height >> 1);
      const dist = Math.hypot(victim.x - g.x, vCenterY - g.y);
      if (dist > blastRadius) continue;

      const falloff = dist <= 20 ? 1.0 : Math.max(0.28, 1 - (dist - 20) / (blastRadius - 12));
      const baseDmg = Math.round(88 * falloff * quadMult * (isSelf ? 0.5 : 1));
      const prevHp = victim.hp;
      const prevArmor = victim.armor;

      victim.armor -= baseDmg >> 2;
      if (victim.armor < 0) {
        victim.hp += victim.armor << 2;
        victim.armor = 0;
      } else {
        victim.hp -= baseDmg >> 1;
      }
      const fragDealt = Math.max(0, (prevHp - Math.max(0, victim.hp)) + (prevArmor - victim.armor));
      this.recordAssistDamage(g.owner, victim, fragDealt);

      // Radial explosive concussion knockback launching fighters visibly outward & upward!
      const pushDir = victim.x >= g.x ? 1 : -1;
      const zombieBonus = this.config.mode === 10 && victim.infected ? 1.35 : 1.0;
      const kb = Math.max(6, Math.round(13 * falloff * zombieBonus));
      victim.vx = Math.max(-20, Math.min(20, Math.round(victim.vx * 0.35) + pushDir * kb));
      victim.vy = Math.min(victim.vy, -Math.max(6, Math.round(11 * falloff)));
      victim.inAir = 1;
      if (this.config.mode === 10 && victim.infected) {
        victim.regenCooldown = 48;
      }
      if (victim.hp > 0) {
        victim.animReq[0] = 2; // Air-flung stagger posture!
      }

      const totalDealt = Math.max(0, prevHp - Math.max(0, victim.hp) + (prevArmor - victim.armor));
      if (totalDealt > 0) {
        this.tickFx.push({
          kind: 'hit',
          x: victim.x,
          y: vCenterY,
          damage: totalDealt,
          weapon: 6, // Frag Grenade!
          attacker: g.owner,
          victim: j,
          killed: victim.hp <= 0,
          dir: pushDir,
          victimSkin: victim.skinOffset,
        });
      }

      if (this.rand(3) === 0 && victim.hp > 0) {
        victim.burnTimer = Math.min(120, victim.burnTimer + 35);
        victim.burnSprite = 43;
      }
      this.updateHealthBar(victim);

      if (victim.hp <= 0) {
        victim.animReq[0] = victim.hp > GIB_THRESHOLD ? 4 : 5;
        victim.burnTimer = 0;
        victim.animReq[1] = -1;
        victim.hp = 0;
        victim.alive = 0;
        this.spawnDeathLoot(victim);
        victim.respawnTimer = this.respawnTicks;

        if (isSelf) {
          victim.frags -= 1;
          victim.lastKillerName = victim.name;
          victim.lastKillerWeapon = 6;
          this.addKillFeed(g.owner, j, 6);
          if (this.config.mode === 4) {
            this.onLmsUnitDied(j);
          } else {
            this.onModeKill(g.owner, j);
          }
        } else {
          if (this.config.mode === 4) {
            this.onLmsUnitDied(j);
          } else if (this.config.mode !== 6 && owner) {
            owner.frags++;
          }
          victim.lastKillerName = owner?.name ?? 'GRENADE';
          victim.lastKillerWeapon = 6;
          this.addKillFeed(g.owner, j, 6);
          this.recordKillMetrics(g.owner, j);
          this.onModeKill(g.owner, j);
        }
        victim.deaths++;
        if (this.flags[0].carrier === j) this.flags[0].carrier = -1;
        if (this.flags[1].carrier === j) this.flags[1].carrier = -1;
        this.pushSound(4, j, true);
      }
    }
  }

  /**
   * Golden Loot Drop on Death: pops out the victim's active weapon (+ ammo) & ~50% of remaining armor
   * in physical parabolic arcs that bounce onto platforms, last ~9s, and blink in the final 3s!
   */
  private spawnDeathLoot(victim: UnitInternal): void {
    if (this.mutator === 'instagib') return;
    if (victim.y >= this.mapPixelH - 16) return; // Don't drop inside bottom void pit

    const restrictWeapons =
      this.config.mode === 6 ||
      (this.weaponLoadout !== 'all' && this.weaponLoadout !== 'full');
    const baseDir = this.rand(2) === 0 ? 1 : -1;

    // 1. Drop victim's active weapon (MG 1..Railgun 5) with fair ammo reserve
    if (!restrictWeapons && victim.weapon >= 1 && victim.weapon <= 5) {
      const w = victim.weapon;
      const ammoAmt = Math.max(10, Math.min(30, Math.round(victim.ammo[w] * 0.5) + 6));
      this.lootDrops.push({
        id: this.nextLootId++,
        x: victim.x,
        y: Math.max(16, victim.y - 12),
        vx: baseDir * (2 + this.rand(3)),
        vy: -(6 + this.rand(4)),
        kind: 'weapon',
        weapon: w,
        amount: ammoAmt,
        ttl: 117, // ~9.0s at 77ms/tick (final 39 ticks = ~3.0s blink!)
        pickupDelay: 4,
        inAir: true,
        bounced: false,
      });
    }

    // 2. Drop ~50% of victim's remaining armor (min 10) popping in the opposite arc!
    if (victim.armor >= 10) {
      const armorAmt = Math.max(10, Math.min(50, Math.round(victim.armor * 0.5)));
      this.lootDrops.push({
        id: this.nextLootId++,
        x: victim.x,
        y: Math.max(16, victim.y - 12),
        vx: -baseDir * (2 + this.rand(3)),
        vy: -(5 + this.rand(4)),
        kind: 'armor',
        amount: armorAmt,
        ttl: 117,
        pickupDelay: 4,
        inAir: true,
        bounced: false,
      });
    }

    // 3. Quake III-Style Quad Drop-on-Death: if the fallen carrier still had >2s of Quad left,
    // pop out a glowing Quad Orb carrying ONLY the remaining time so the slayer can claim it!
    if (victim.quadTimer > 26) {
      const remQuad = victim.quadTimer;
      victim.quadTimer = 0;
      this.lootDrops.push({
        id: this.nextLootId++,
        x: victim.x,
        y: Math.max(16, victim.y - 16),
        vx: (this.rand(3) - 1) * 2,
        vy: -(7 + this.rand(3)),
        kind: 'quad',
        amount: remQuad,
        ttl: remQuad, // Continues ticking down on the arena floor; blinks in final 4s!
        pickupDelay: 5,
        inAir: true,
        bounced: false,
      });
    } else {
      victim.quadTimer = 0;
    }

    // Hard cap active drops to keep 16P/32P arenas clean & crisp
    while (this.lootDrops.length > 24) {
      this.lootDrops.shift();
    }
  }

  private stepLootDrops(): void {
    const restrictWeapons =
      this.config.mode === 6 ||
      (this.weaponLoadout !== 'all' && this.weaponLoadout !== 'full');

    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      const d = this.lootDrops[i];
      d.ttl--;
      if (d.ttl <= 0) {
        this.lootDrops.splice(i, 1);
        continue;
      }
      if (d.pickupDelay > 0) d.pickupDelay--;

      // Parabolic flight & single-bounce floor settling
      if (d.inAir) {
        d.vy = Math.min(14, d.vy + GRAVITY);
        d.x += d.vx;
        if (d.x < 18) {
          d.x = 18;
          d.vx = Math.abs(d.vx) * 0.5;
        } else if (d.x > this.mapPixelW - 18) {
          d.x = this.mapPixelW - 18;
          d.vx = -Math.abs(d.vx) * 0.5;
        }
        // Horizontal wall bounce
        const htx = Math.floor(d.x) >> 4;
        const hty = Math.floor(d.y) >> 4;
        if (this.getTileAt(htx, hty).floorOffset === 2) {
          d.vx = -d.vx * 0.5;
          d.x += d.vx;
        }

        d.y += d.vy;
        if (d.y >= this.mapPixelH - 12) {
          // Fell into bottom death void
          this.lootDrops.splice(i, 1);
          continue;
        }
        if (d.vy > 0) {
          const tx = Math.floor(d.x) >> 4;
          const ty = Math.floor(d.y) >> 4;
          const tile = this.getTileAt(tx, ty);
          if (tile.floorOffset !== 0) {
            const localX = d.x - (tx << 4);
            let surfY = (ty << 4) + tile.floorOffset;
            if (tile.slope === 2) surfY = (ty << 4) + (localX >> 1) + tile.floorOffset;
            else if (tile.slope === -2) surfY = (ty << 4) + ((16 - localX) >> 1) + tile.floorOffset;
            if (d.y >= surfY - 2) {
              d.y = surfY;
              if (!d.bounced && d.vy >= 5) {
                d.bounced = true;
                d.vy = -Math.max(3, Math.floor(d.vy * 0.42));
                d.vx = Math.trunc(d.vx * 0.6);
              } else {
                d.inAir = false;
                d.vx = 0;
                d.vy = 0;
              }
            }
          }
        }
      }

      // Live fighter collection check
      if (d.pickupDelay > 0) continue;
      let collected = false;
      for (const u of this.units) {
        if (u.alive !== 1 || (this.config.mode === 10 && u.infected)) continue;
        if (Math.abs(u.x - d.x) <= 16 && u.y >= d.y - 10 && u.y - u.height <= d.y + 8) {
          if (d.kind === 'quad') {
            u.quadTimer = Math.max(u.quadTimer, Math.max(20, d.ttl));
            this.pushAnnounce('QUAD DAMAGE!', 'cyan', `${u.name.toUpperCase()} — RECOVERED`);
            this.tickFx.push({ kind: 'pickup', x: d.x, y: d.y - 8, unitId: u.id, itemType: 7 });
            collected = true;
            break;
          } else if (d.kind === 'armor') {
            if (u.armor < u.maxArmor) {
              u.armor = Math.min(u.maxArmor, u.armor + d.amount);
              this.pushSound(6, u.id);
              if (u.id === this.localSlot) this.hudFlash[3] = 10;
              this.tickFx.push({ kind: 'pickup', x: d.x, y: d.y - 8, unitId: u.id, itemType: 1 });
              collected = true;
              break;
            }
          } else if (d.kind === 'weapon' && !restrictWeapons && d.weapon !== undefined) {
            const w = d.weapon;
            const hadWeapon = u.ownedWeapons[w] === 1;
            if (!hadWeapon || u.ammo[w] < 100 || (this.grenadesAllowed() && u.grenades < 3)) {
              u.ownedWeapons[w] = 1;
              u.ammo[w] = Math.min(100, u.ammo[w] + d.amount);
              if (this.grenadesAllowed() && u.grenades < 3) u.grenades++;
              if (!hadWeapon && u.weapon < w) {
                u.weapon = w;
              }
              this.pushSound(hadWeapon ? 6 : 7, u.id);
              this.tickFx.push({ kind: 'pickup', x: d.x, y: d.y - 8, unitId: u.id, itemType: 10 });
              collected = true;
              break;
            }
          }
        }
      }
      if (collected) {
        this.lootDrops.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // TACTICAL AIRDROP SYSTEM (Cargo Plane + Shootable Parachute + Crush Kills!)
  // =========================================================================

  private pickAirdropKind(): AirdropKind {
    // Mode-aware smart selection so loot always stays thrilling & balanced
    if (this.config.mode === 10) {
      // Infection: Survivor Rescue Crates (Medic/Bio-Cure or Heavy Arsenal ammo!)
      return this.rand(100) < 55 ? 'medic' : 'arsenal';
    }
    if (this.config.mode === 6 || this.mutator === 'instagib') {
      // Gun Game / Instagib: never grant unauthorized weapons -> Overcharge or Medic!
      return this.rand(100) < 50 ? 'overcharge' : 'medic';
    }
    if (this.weaponLoadout === 'chainsaw') {
      return this.rand(100) < 55 ? 'overcharge' : 'medic';
    }
    const r = this.rand(100);
    if (r < 44) return 'arsenal';
    if (r < 74) return 'overcharge';
    return 'medic';
  }

  /** Selects a verified, reachable flat platform deck with open sky overhead (never pit, wall, or spawn edge!) */
  private findAirdropSpot(): { x: number; y: number } | null {
    const W = this.level.width;
    const H = this.level.height;
    const marginX = Math.max(6, Math.floor(W * 0.16));
    const openSkySpots: Array<{ x: number; y: number }> = [];
    const fallbackSpots: Array<{ x: number; y: number }> = [];

    for (let tx = marginX; tx <= W - 1 - marginX; tx++) {
      for (let ty = 4; ty <= H - 3; ty++) {
        const here = this.getTileAt(tx, ty);
        if (!here || here.floorOffset <= 0 || here.floorOffset === 2 || here.slope !== 0) continue;
        // Require a clean 3-tile-wide flat landing pad with 3 tiles of clear headroom
        const left = this.getTileAt(tx - 1, ty);
        const right = this.getTileAt(tx + 1, ty);
        if (!left || left.floorOffset <= 0 || left.floorOffset === 2) continue;
        if (!right || right.floorOffset <= 0 || right.floorOffset === 2) continue;
        if (
          this.getTileAt(tx, ty - 1).floorOffset !== 0 ||
          this.getTileAt(tx, ty - 2).floorOffset !== 0 ||
          this.getTileAt(tx, ty - 3).floorOffset !== 0
        ) {
          continue;
        }
        const px = (tx << 4) + 8;
        const py = (ty << 4) + here.floorOffset;
        // Avoid dropping directly on top of another active crate or right on top of the active KOTH hill
        if (this.airdropCrates.some((c) => Math.abs(c.x - px) < 96 && Math.abs(c.targetY - py) < 48)) {
          continue;
        }
        if ((this.config.mode === 7 || this.config.mode === 8) && Math.hypot(px - this.hillX, py - this.hillY) < 72) {
          continue;
        }

        // Check whether sky above this pad is 100% open up to row 1
        let clearSky = true;
        for (let sy = ty - 1; sy >= 1; sy--) {
          if (this.getTileAt(tx, sy).floorOffset !== 0) {
            clearSky = false;
            break;
          }
        }
        if (clearSky) {
          openSkySpots.push({ x: px, y: py });
        } else {
          fallbackSpots.push({ x: px, y: py });
        }
      }
    }

    const pool = openSkySpots.length > 0 ? openSkySpots : fallbackSpots;
    if (pool.length === 0) return null;
    return pool[this.rand(pool.length)];
  }

  private spawnAirdropPlane(): void {
    const spot = this.findAirdropSpot();
    if (!spot) return;

    const kind = this.pickAirdropKind();
    const dir: -1 | 1 = this.rand(2) === 0 ? 1 : -1;
    const startX = dir === 1 ? -110 : this.mapPixelW + 110;
    // Calm, unmistakable heavy cargo turboprop cruise speed (~169 px/s -> visible across 16:9 viewport for ~4.4s!)
    const speed = 13;
    // Measure highest solid platform across the arena so plane ALWAYS flies high in the open sky above all roofs!
    let topSolidTy = this.level.height;
    for (let tx = 2; tx < this.level.width - 2; tx++) {
      for (let ty = 0; ty < this.level.height; ty++) {
        if (this.getTileAt(tx, ty).floorOffset !== 0) {
          if (ty < topSolidTy) topSolidTy = ty;
          break;
        }
      }
    }
    const topSolidPx = topSolidTy << 4;
    const planeY = Math.max(-28, Math.min(8, topSolidPx - 84));

    this.airdropPlane = {
      id: this.nextAirdropId++,
      x: startX,
      y: planeY,
      vx: dir * speed,
      dir,
      dropX: spot.x,
      dropY: spot.y,
      dropped: false,
      kind,
    };

    const sub =
      kind === 'arsenal'
        ? this.config.mode === 10
          ? 'SURVIVOR AMMO & BIO-CURE'
          : 'HEAVY ARSENAL CRATE'
        : kind === 'overcharge'
          ? 'OVERCHARGE QUAD CRATE'
          : 'COMBAT MEDIC OVERHEAL';
    const col = kind === 'arsenal' ? 'gold' : kind === 'overcharge' ? 'cyan' : 'green';
    this.pushAnnounce('AIRDROP INCOMING!', col, sub);
    this.tickFx.push({
      kind: 'airdrop_plane',
      x: spot.x,
      y: spot.y,
      dir,
      crateKind: kind,
    });
  }

  private applyBlastToAirdrops(bx: number, by: number, radius: number, attackerSlot: number): void {
    for (let i = this.airdropCrates.length - 1; i >= 0; i--) {
      const cr = this.airdropCrates[i];
      if (cr.state === 'parachute') {
        if (Math.hypot(cr.x - bx, cr.y - 26 - by) <= radius + 24) {
          cr.state = 'falling';
          cr.vy = Math.max(cr.vy, 5);
          cr.lastHitter = attackerSlot;
          this.tickFx.push({ kind: 'airdrop_chute_rip', x: cr.x, y: cr.y - 28, attacker: attackerSlot });
        }
      } else if (cr.state === 'landed') {
        if (Math.hypot(cr.x - bx, cr.y - 10 - by) <= radius + 16) {
          this.damageAirdropCrate(i, 40, attackerSlot);
        }
      }
    }
  }

  private damageAirdropCrate(crateIdx: number, dmg: number, attackerSlot: number): void {
    const cr = this.airdropCrates[crateIdx];
    if (!cr || cr.state !== 'landed') return;
    cr.hp -= dmg;
    if (cr.hp > 0) return;

    const attacker = attackerSlot >= 0 && attackerSlot < this.units.length ? this.units[attackerSlot] : null;
    // In Infection mode, Infected Mutants smashing a crate DESTROY it to deny Survivors!
    if (this.config.mode === 10 && attacker && attacker.infected) {
      this.tickFx.push({ kind: 'airdrop_destroy', x: cr.x, y: cr.y - 10, crateKind: cr.kind });
      this.airdropCrates.splice(crateIdx, 1);
      return;
    }

    // Metal Slug style crack-open! If shooter is close (< 72px), award directly; otherwise pop collectible loot!
    if (attacker && attacker.alive === 1 && Math.hypot(attacker.x - cr.x, attacker.y - cr.y) <= 72) {
      this.grantAirdropReward(attacker, cr);
      this.airdropCrates.splice(crateIdx, 1);
      return;
    }

    // Crack open at range -> burst into glowing physical loot drops around the smashed crate!
    this.tickFx.push({ kind: 'airdrop_destroy', x: cr.x, y: cr.y - 10, crateKind: cr.kind });
    const allowWeaponLoot =
      this.mutator !== 'instagib' &&
      this.config.mode !== 6 &&
      (this.weaponLoadout === 'all' || this.weaponLoadout === 'full');
    if (cr.kind === 'arsenal' && allowWeaponLoot) {
      const heavyPool = [3, 4, 5]; // Rocket, Plasma, Railgun
      const chosenW = heavyPool[this.rand(heavyPool.length)];
      this.lootDrops.push({
        id: this.nextLootId++,
        x: cr.x - 4,
        y: cr.y - 10,
        vx: -2.4,
        vy: -7,
        kind: 'weapon',
        weapon: chosenW,
        amount: chosenW === 5 ? 10 : chosenW === 3 ? 12 : 30,
        ttl: 160,
        pickupDelay: 4,
        inAir: true,
        bounced: false,
      });
    }
    this.lootDrops.push({
      id: this.nextLootId++,
      x: cr.x + 4,
      y: cr.y - 10,
      vx: 2.4,
      vy: -6,
      kind: 'armor',
      amount: 50,
      ttl: 160,
      pickupDelay: 4,
      inAir: true,
      bounced: false,
    });
    if (this.lootDrops.length > 20) this.lootDrops.splice(0, this.lootDrops.length - 20);
    this.airdropCrates.splice(crateIdx, 1);
  }

  private grantAirdropReward(u: UnitInternal, cr: AirdropCrateInternal): void {
    let label = 'SUPPLY CRATE!';
    const allowWeaponGrant =
      this.mutator !== 'instagib' &&
      this.config.mode !== 6 &&
      (this.weaponLoadout === 'all' || this.weaponLoadout === 'full');

    if (cr.kind === 'arsenal') {
      if (this.config.mode === 10) {
        // Infection Survivor Rescue Pack: Bio-Cure + Armor + Shotgun/Railgun ammo + Frag!
        if (u.poisonTicks > 0) {
          u.poisonTicks = 0;
          this.tickFx.push({ kind: 'cured', x: u.x, y: u.y - (u.height >> 1), unitId: u.id });
        }
        u.armor = Math.min(u.maxArmor, u.armor + 50);
        u.ownedWeapons[2] = 1;
        u.ammo[2] = Math.min(100, u.ammo[2] + 24);
        u.ownedWeapons[5] = 1;
        u.ammo[5] = Math.min(100, u.ammo[5] + 6);
        if (this.grenadesAllowed()) u.grenades = Math.min(3, u.grenades + 1);
        label = '+ARMOR +HEAVY AMMO!';
      } else if (allowWeaponGrant) {
        const heavyOrder = [5, 3, 4]; // Railgun, Rocket, Plasma
        const unowned = heavyOrder.filter((w) => u.ownedWeapons[w] === 0);
        const chosenW = unowned.length > 0 ? unowned[this.rand(unowned.length)] : heavyOrder[this.rand(heavyOrder.length)];
        u.ownedWeapons[chosenW] = 1;
        const ammoBonus = chosenW === 5 ? 12 : chosenW === 3 ? 16 : 40;
        u.ammo[chosenW] = Math.min(100, u.ammo[chosenW] + ammoBonus);
        if (u.weapon < chosenW) u.weapon = chosenW;
        u.armor = Math.min(u.maxArmor, u.armor + 35);
        if (this.grenadesAllowed()) u.grenades = Math.min(3, u.grenades + 2);
        label = chosenW === 5 ? 'RAILGUN + FRAGS!' : chosenW === 3 ? 'ROCKETS + FRAGS!' : 'PLASMA + FRAGS!';
      } else {
        // Gun Game / single-weapon loadout fallback: Armor + HP + Frags
        u.armor = Math.min(u.maxArmor, u.armor + 50);
        u.hp = Math.min(u.maxHp + 25, u.hp + 35);
        if (this.grenadesAllowed()) u.grenades = Math.min(3, u.grenades + 2);
        if (u.weapon > 0) u.ammo[u.weapon] = Math.min(100, u.ammo[u.weapon] + 35);
        label = '+50 ARMOR + FRAGS!';
      }
      if (u.id === this.localSlot) this.hudFlash[1] = 12;
    } else if (cr.kind === 'overcharge') {
      u.quadTimer = Math.max(u.quadTimer, QUAD_DURATION_TICKS); // 18s Quad Damage!
      u.armor = Math.min(u.maxArmor, u.armor + 50);
      if (u.id === this.localSlot) this.hudFlash[3] = 12;
      this.pushAnnounce('QUAD DAMAGE!', 'cyan', `${u.name.toUpperCase()} — AIRDROP`);
      label = 'QUAD DAMAGE +50 ARMOR!';
    } else {
      // Combat Medic: Full HP + Overheal (+35 above maxHp) + Armor + Bio-Cure!
      if (u.poisonTicks > 0) {
        u.poisonTicks = 0;
        this.tickFx.push({ kind: 'cured', x: u.x, y: u.y - (u.height >> 1), unitId: u.id });
      }
      const overhealCap = u.maxHp + 35;
      u.hp = Math.min(overhealCap, Math.max(u.hp + 75, u.maxHp + 25));
      u.armor = Math.min(u.maxArmor, u.armor + 65);
      if (u.id === this.localSlot) this.hudFlash[2] = 12;
      label = 'OVERHEAL +65 ARMOR!';
    }

    this.updateHealthBar(u);
    this.tickFx.push({
      kind: 'airdrop_open',
      x: cr.x,
      y: cr.y - 12,
      unitId: u.id,
      crateKind: cr.kind,
      label,
    });
  }

  private crushUnitWithAirdrop(victimIdx: number, cr: AirdropCrateInternal): void {
    const victim = this.units[victimIdx];
    if (!victim || victim.alive === 0) return;

    const hitterSlot =
      cr.lastHitter >= 0 &&
      cr.lastHitter < this.units.length &&
      cr.lastHitter !== victimIdx &&
      this.units[cr.lastHitter].team !== victim.team
        ? cr.lastHitter
        : -1;

    victim.hp = -100;
    victim.armor = 0;
    this.updateHealthBar(victim);
    victim.animReq[0] = 5; // Heavy gibbed crush!
    victim.burnTimer = 0;
    victim.animReq[1] = -1;
    victim.hp = 0;
    victim.alive = 0;
    victim.vx = 0;
    victim.vy = 0;
    victim.respawnTimer = this.respawnTicks;
    this.spawnDeathLoot(victim);

    this.tickFx.push({
      kind: 'hit',
      x: victim.x,
      y: victim.y - (victim.height >> 1),
      damage: 400,
      weapon: 6, // Heavy gib FX!
      attacker: hitterSlot,
      victim: victimIdx,
      killed: true,
      dir: 0,
      victimSkin: victim.skinOffset,
    });
    this.pushSound(4, victimIdx);

    if (hitterSlot >= 0) {
      const killer = this.units[hitterSlot];
      killer.frags++;
      victim.deaths++;
      victim.lastKillerName = `${killer.name} (Airdrop)`;
      victim.lastKillerWeapon = 7;
      this.addKillFeed(hitterSlot, victimIdx, 7);
      if (this.config.mode === 4) this.onLmsUnitDied(victimIdx);
      else this.onModeKill(hitterSlot, victimIdx);
    } else {
      victim.deaths++;
      victim.lastKillerName = 'Airdrop';
      victim.lastKillerWeapon = 7;
      this.addKillFeed(-1, victimIdx, 7);
      if (this.config.mode === 4) this.onLmsUnitDied(victimIdx);
      else if (this.config.mode === 5) this.checkTeamLmsRoundEnd();
      else if (this.config.mode === 10) this.checkInfectionState();
    }

    this.pushAnnounce('CRUSHED!', 'red', `${victim.name.toUpperCase()} FLATTENED BY AIRDROP!`);
  }

  private stepAirdrops(): void {
    const mode = this.airdropMode;
    if (mode === 'off') return;

    // 1. Schedule next cargo plane flyby
    const maxCrates = mode === 'chaos' ? 3 : 2;
    const infectionPaused = this.config.mode === 10 && this.infectionCountdownTicks > 0;
    if (!this.airdropPlane && !infectionPaused && this.airdropCrates.length < maxCrates) {
      this.airdropTimer--;
      if (this.airdropTimer <= 0) {
        this.spawnAirdropPlane();
        this.airdropTimer =
          mode === 'chaos' ? 235 + this.rand(75) : 470 + this.rand(130);
      }
    }

    // 2. Advance active cargo plane & release crate over dropX
    if (this.airdropPlane) {
      const pl = this.airdropPlane;
      const prevX = pl.x;
      pl.x += pl.vx;
      if (!pl.dropped) {
        const crossed =
          (pl.dir === 1 && prevX <= pl.dropX && pl.x >= pl.dropX) ||
          (pl.dir === -1 && prevX >= pl.dropX && pl.x <= pl.dropX);
        if (crossed) {
          pl.dropped = true;
          this.airdropCrates.push({
            id: this.nextAirdropId++,
            x: pl.dropX,
            y: pl.y + 18,
            vy: 2.4,
            kind: pl.kind,
            state: 'parachute',
            hp: 35,
            maxHp: 35,
            swayPhase: 0,
            ttl: 340,
            targetY: pl.dropY,
            lastHitter: -1,
          });
          this.tickFx.push({ kind: 'airdrop_deploy', x: pl.dropX, y: pl.y + 18, crateKind: pl.kind });
        }
      }
      if (pl.x < -180 || pl.x > this.mapPixelW + 180) {
        this.airdropPlane = null;
      }
    }

    // 3. Step all active Airdrop crates (parachute descent, shootable chute, fast crush fall, landed claim/crack!)
    for (let i = this.airdropCrates.length - 1; i >= 0; i--) {
      const cr = this.airdropCrates[i];

      if (cr.state === 'parachute' || cr.state === 'falling') {
        if (cr.state === 'parachute') {
          cr.swayPhase += 0.24;
          cr.vy = 2.4;
          // Check projectiles shooting the parachute canopy!
          for (let pIdx = 0; pIdx < this.projectiles.length; pIdx++) {
            const p = this.projectiles[pIdx];
            if (p.ttl < 1 || p.weapon === 0) continue;
            const halfW = p.weapon === 5 ? p.w >> 1 : Math.max(8, p.w >> 1);
            const chuteX = cr.x + Math.sin(cr.swayPhase) * 6;
            const chuteY = cr.y - 28;
            if (Math.abs(p.x - chuteX) <= halfW + 20 && Math.abs(p.y - chuteY) <= 18) {
              cr.state = 'falling';
              cr.vy = 5;
              cr.lastHitter = p.owner;
              if (p.weapon !== 5) p.ttl = 0;
              this.tickFx.push({ kind: 'airdrop_chute_rip', x: chuteX, y: chuteY, attacker: p.owner });
              break;
            }
          }
        } else {
          // Parachute shredded -> heavy freefall!
          cr.vy = Math.min(18, cr.vy + 3);
        }

        const prevY = cr.y;
        cr.y += cr.vy;

        // Crush check during fast chute-less freefall!
        if (cr.state === 'falling' && cr.vy >= 8) {
          for (let uIdx = 0; uIdx < this.units.length; uIdx++) {
            const u = this.units[uIdx];
            if (u.alive !== 1 || u.spawnProtect > 0) continue;
            const uTop = u.y - u.height;
            if (Math.abs(u.x - cr.x) <= 20 && cr.y >= uTop && prevY <= u.y) {
              this.crushUnitWithAirdrop(uIdx, cr);
            }
          }
        }

        // Floor landing check (land smoothly onto targetY or first floor tile at/near targetY)
        let landedY: number | null = null;
        if (cr.y >= cr.targetY) {
          landedY = cr.targetY;
        } else if (cr.y >= 56) {
          const tx = Math.floor(cr.x) >> 4;
          const ty = Math.floor(cr.y) >> 4;
          const tile = this.getTileAt(tx, ty);
          if (tile.floorOffset !== 0) {
            const surfY = (ty << 4) + tile.floorOffset;
            if (prevY <= surfY + 4 && cr.y >= surfY) {
              landedY = surfY;
            }
          }
        }

        if (landedY !== null) {
          const wasHeavy = cr.state === 'falling';
          cr.y = landedY;
          cr.vy = 0;
          cr.state = 'landed';
          cr.ttl = 325; // ~25 seconds on the ground before despawning!
          this.tickFx.push({
            kind: 'airdrop_land',
            x: cr.x,
            y: cr.y,
            heavy: wasHeavy,
            crateKind: cr.kind,
          });
        } else if (cr.y >= this.mapPixelH - 8) {
          // Fell into bottom void (safety guard)
          this.airdropCrates.splice(i, 1);
          continue;
        }
      } else {
        // Landed crate: countdown despawn, allow shoot-to-crack OR instant touch-to-claim!
        cr.ttl--;
        if (cr.ttl <= 0) {
          this.airdropCrates.splice(i, 1);
          continue;
        }

        // Check projectiles & melee hitting landed crate (Metal Slug crack-open / Mutant smash!)
        let destroyed = false;
        for (let pIdx = 0; pIdx < this.projectiles.length; pIdx++) {
          const p = this.projectiles[pIdx];
          if (p.ttl < 1) continue;
          const halfW = p.weapon === 5 ? p.w >> 1 : Math.max(8, p.w >> 1);
          if (Math.abs(p.x - cr.x) <= halfW + 14 && Math.abs(p.y - (cr.y - 10)) <= 16) {
            const dmg = p.weapon === 3 ? 40 : Math.max(12, p.damage);
            if (p.weapon !== 5 && p.weapon !== 0) p.ttl = 0;
            this.damageAirdropCrate(i, dmg, p.owner);
            if (!this.airdropCrates[i] || this.airdropCrates[i].id !== cr.id) {
              destroyed = true;
              break;
            }
          }
        }
        if (destroyed) continue;

        // Instant arcade touch claim!
        for (let uIdx = 0; uIdx < this.units.length; uIdx++) {
          const u = this.units[uIdx];
          if (u.alive !== 1) continue;
          // In Infection mode, Infected Mutants must slash/smash the crate instead of claiming Survivor loot
          if (this.config.mode === 10 && u.infected) continue;
          if (Math.abs(u.x - cr.x) <= 22 && Math.abs(u.y - cr.y) <= 26) {
            this.grantAirdropReward(u, cr);
            this.airdropCrates.splice(i, 1);
            break;
          }
        }
      }
    }
  }

  private sortScoreboard(byDeathsAsc: boolean): void {
    const order = this.units.map((u) => u.id);
    if (byDeathsAsc) {
      order.sort((a, b) => this.units[a].deaths - this.units[b].deaths);
    } else {
      order.sort((a, b) => this.units[b].frags - this.units[a].frags);
    }
    this.sortedOrder = order;
  }

  private endMatch(reason: number): void {
    this.matchOver = true;
    this.matchEndReason = reason;
    this.sortScoreboard(reason === 1);
  }

  step(dtMs: number = GAME_TICK_MS): GameSnapshot {
    this.tickSounds = [];
    this.tickFx = [];
    if (this.matchOver) {
      return this.getSnapshot();
    }

    this.tick++;

    // Synchronized Pre-Match Countdown (3... 2... 1... FIGHT!) — holds all players & bots fairly at spawn!
    if (this.countdownTicks > 0) {
      this.countdownTicks--;
      this.latchedFire.clear();
      this.latchedJump.clear();
      this.latchedDown.clear();
      this.latchedGrenade.clear();
      for (const u of this.units) {
        u.vx = 0;
        u.wantFire = 0;
        if (u.inAir === 1) {
          u.vy = Math.min(JUMP_SPEED, u.vy + GRAVITY);
          u.y += u.vy;
          this.clampAndUpdateTile(u);
          if (u.vy > 0) {
            const floorOff = this.getTileAt(this.cS, this.cT).floorOffset;
            if (floorOff !== 0) {
              u.y = (this.cT << 4) + floorOff;
              u.inAir = 0;
              u.vy = 0;
              this.applySlope(u);
            }
          }
        }
      }
      if (this.countdownTicks === 0) {
        this.fightBannerTicks = 13;
      }
      return this.getSnapshot();
    }
    if (this.fightBannerTicks > 0) {
      this.fightBannerTicks--;
    }

    // Apply human inputs first (matching e.java run() before i())

    for (const u of this.units) {
      if (!u.isHuman) continue;
      const inp = this.inputs.get(u.id);
      const fireLatched = this.latchedFire.delete(u.id);
      const jumpLatched = this.latchedJump.delete(u.id);
      const downLatched = this.latchedDown.delete(u.id);
      const grenadeLatched = this.latchedGrenade.delete(u.id);
      const switchLatchedDir = this.latchedSwitch.get(u.id);
      if (switchLatchedDir !== undefined) this.latchedSwitch.delete(u.id);
      const selectLatched = this.latchedSelect.get(u.id);
      if (selectLatched !== undefined) this.latchedSelect.delete(u.id);

      if (u.alive === 1) {
        if (u.mutationStun > 0) {
          u.wantFire = 0;
        } else if (inp || fireLatched || jumpLatched || downLatched || grenadeLatched || switchLatchedDir !== undefined || selectLatched !== undefined) {
          const wantJump = !!(inp?.jump || jumpLatched);
          if (wantJump) this.actionJump(u);
          u.jumpWasHeld = wantJump;
          const wantDown = !!(inp?.down || downLatched);
          if (!wantDown) {
            u.downWasHeld = false;
          } else if (u.inAir === 0) {
            if (this.actionDropThrough(u)) {
              u.downWasHeld = true;
            } else {
              u.animReq[0] = 3;
              u.animReq[1] = -1;
            }
          }
          if (inp?.left) this.actionLeft(u);
          if (inp?.right) this.actionRight(u);
          if (inp?.fire || fireLatched) u.wantFire = 1;

          // Detect weapon switch / direct weapon select FIRST so pressing Q / E / 1-6 / Wheel / Gamepad R1/Y cleanly CANCELS a charging grenade!
          const prevSw = this.prevSwitchPressed.get(u.id) ?? false;
          const wantSwitch = !!(inp?.switchWeapon || switchLatchedDir !== undefined);
          const triggerSwitch = wantSwitch && !prevSw;
          const switchDir: -1 | 1 = switchLatchedDir ?? (inp?.switchWeaponDir === -1 ? -1 : 1);
          const selW = selectLatched ?? inp?.selectWeapon;
          const triggerSelect = selW !== undefined && selW >= 0 && selW < 6;

          const holdingGr = !!inp?.grenade;
          if (!holdingGr) u.grenadeCancelled = false;

          if ((triggerSwitch || triggerSelect) && (u.grenadeCharge > 0 || holdingGr)) {
            // Cancel Frag Grenade throw cleanly when swapping weapons!
            u.grenadeCharge = 0;
            u.grenadeCancelled = true;
          } else {
            // Chargeable Frag Grenade Throw: tap for short lob, hold to charge power up to 1.0s, release to throw!
            const canChargeGr =
              !u.grenadeCancelled &&
              this.grenadesAllowed() &&
              !(this.config.mode === 10 && u.infected) &&
              u.grenades > 0 &&
              u.grenadeCooldown === 0;
            const tappedGr = grenadeLatched && !holdingGr;
            if (holdingGr && canChargeGr) {
              u.grenadeLowLob = wantDown;
              if (u.grenadeCharge === 0) {
                u.grenadeCharge = 1;
              } else {
                u.grenadeCharge++;
                if (u.grenadeCharge >= 14) {
                  this.throwGrenade(u, u.grenadeLowLob, 1.0);
                }
              }
            } else if (u.grenadeCharge > 0) {
              if (canChargeGr) {
                const pwr = Math.max(0, Math.min(1, (u.grenadeCharge - 1) / 11));
                this.throwGrenade(u, u.grenadeLowLob, pwr);
              } else {
                u.grenadeCharge = 0;
              }
            } else if (tappedGr && canChargeGr) {
              this.throwGrenade(u, wantDown, 0);
            }
          }
          this.prevGrenadePressed.set(u.id, holdingGr);

          if (triggerSwitch) {
            this.switchWeapon(u, switchDir);
          }
          this.prevSwitchPressed.set(u.id, !!inp?.switchWeapon);

          if (
            this.config.mode !== 6 &&
            triggerSelect &&
            u.ownedWeapons[selW!] === 1 &&
            u.ammo[selW!] > 0
          ) {
            u.weapon = selW!;
          }
        }
      } else {
        u.grenadeCharge = 0;
        u.grenadeCancelled = false;
      }
    }

    // Advance AI round-robin index (ae)
    this.aiTurnSlot++;
    if (this.aiTurnSlot >= this.units.length) {
      this.aiTurnSlot = 0;
    }

    // Per-unit physics, AI, pickups, animations (exact port of i())
    for (let idx = 0; idx < this.units.length; idx++) {
      const u = this.units[idx];
      if (u.animLock > 1) u.animLock = 0;

      // Infection mode: mutation stun, toxic bleed poison on wounded Soldiers, & Alpha Mutant Regen!
      if (this.config.mode === 10 && u.alive === 1) {
        if (u.mutationStun > 0) {
          u.mutationStun--;
          u.vx = 0;
          u.wantFire = 0;
        }
        if (!u.infected && u.poisonTicks > 0) {
          u.poisonTicks--;
          u.poisonAcc--;
          if (u.poisonAcc <= 0) {
            u.poisonAcc = 8; // ~0.62s per toxic tick (~22 HP total over 7s, floors safely at 10 HP!)
            if (u.hp > 10) {
              u.hp = Math.max(10, u.hp - 2);
              this.updateHealthBar(u);
            }
          }
        }
        if (u.isAlphaMutant && u.hp < u.maxHp) {
          if (u.regenCooldown > 0) {
            u.regenCooldown--;
          } else if ((this.tick & 1) === 0) {
            u.hp = Math.min(u.maxHp, u.hp + 1);
            this.updateHealthBar(u);
          }
        }
      }

      // Respawn timer
      if (u.alive === 0) {
        if (u.respawnTimer < 2) {
          this.respawnUnit(idx);
        }
        if (this.config.mode !== 4 && this.config.mode !== 5) {
          u.respawnTimer--;
        }
      }

      // Vertical physics
      if (u.inAir === 1) {
        if (u.y < u.fallPeakY) u.fallPeakY = u.y;
        if (u.vy < JUMP_SPEED) {
          if (u.speedMod === 0) u.vy += GRAVITY;
          else if (u.speedMod === -1) u.vy += GRAVITY >> 1;
          else if (u.speedMod === 1) u.vy += GRAVITY << 1;
        } else {
          u.vy = JUMP_SPEED;
        }
        u.y += u.vy;
        if (u.y < u.fallPeakY) u.fallPeakY = u.y;
        this.clampAndUpdateTile(u);

        if (u.vy > 0) {
          if (u.alive === 1) u.animReq[0] = 2;
          const floorOff = this.getTileAt(this.cS, this.cT).floorOffset;
          if (floorOff !== 0 && this.cT > u.dropThroughTileY) {
            if (u.alive === 1) u.animReq[0] = 3;
            const impactVy = u.vy;
            u.y = (this.cT << 4) + floorOff;
            const fallPx = Math.max(0, Math.round(u.y - u.fallPeakY));
            u.fallPeakY = u.y;
            u.inAir = 0;
            u.vy = 0;
            u.airJumpsLeft = 1;
            u.dropThroughTileY = -1;
            if (impactVy >= 4) {
              this.tickFx.push({ kind: 'land', x: u.x, y: u.y, unitId: u.id, fallPx, impactVy });
            }
            this.applySlope(u);
          }
        }
      } else {
        u.fallPeakY = u.y;
        this.clampAndUpdateTile(u);
        const tile = this.getTileAt(this.cS, this.cT);
        if (tile.floorOffset === 0) {
          u.aiState[1] = 0;
          u.inAir = 1;
          u.vy = 0;
        } else if (tile.slope === 0) {
          u.y = (this.cT << 4) + tile.floorOffset;
        }
      }

      // Horizontal physics & side wall checks
      u.x += u.vx;
      if (u.vx !== 0) {
        if (u.vx > 0) {
          if (!this.applySlope(u) && u.x - this.aw + (u.width >> 1) >= 16) {
            this.cS++;
            if (this.cT !== 0) this.cT--;
            if (this.cT > 0 && this.getTileAt(this.cS, this.cT).floorOffset === 2) {
              u.x = this.aw + 16 - (u.width >> 1);
            }
          }
          u.vx -= FRICTION;
          if (u.vx < 0) u.vx = 0;
        } else {
          if (!this.applySlope(u) && u.x - this.aw - (u.width >> 1) <= 0) {
            this.cS--;
            this.cT--;
            if (this.cT > 0 && this.getTileAt(this.cS, this.cT).floorOffset === 2) {
              u.x = this.aw + (u.width >> 1);
            }
          }
          u.vx += FRICTION;
          if (u.vx > 0) u.vx = 0;
        }
      }

      this.clampAndUpdateTile(u);

      // Bot AI (paused briefly during initial outbreak mutation stun!)
      if (u.alive === 1 && !u.isHuman && u.mutationStun === 0) {
        this.runAiForUnit(u);
      }

      // Shadow raycast downward (cU)
      let sy = this.cT;
      while (
        sy < this.level.height - 1 &&
        this.getTileAt(this.cS, sy).floorOffset === 0
      ) {
        sy++;
      }
      u.shadowY = sy << 4;
      u.shadowClip = 0;
      const rightTile = this.getTileAt(this.cS + 1, sy);
      if (rightTile.floorOffset === 0 || rightTile.slope !== 0) {
        u.shadowClip = u.x - (this.cS << 4) + (u.width >> 1);
      }
      const leftTile = this.getTileAt(this.cS - 1, sy);
      if (leftTile.floorOffset === 0 || leftTile.slope !== 0) {
        u.shadowClip = -u.x + (this.cS << 4) + 16 + (u.width >> 1);
      }

      // Human fire trigger
      if (u.wantFire === 1) {
        u.wantFire = 0;
        if (u.isHuman && u.alive === 1) {
          this.fireWeapon(u);
        }
      }

      // Animation state machine (e.java lines 732-820) + Chainsaw walk-swing fix!
      const effCooldown =
        this.mutator === 'instagib'
          ? 7
          : this.config.mode === 10 && u.infected && u.weapon === 0
            ? u.isAlphaMutant
              ? 5
              : 6
            : WEAPON_COOLDOWNS[u.weapon];
      const firingNow = u.fireCooldown === effCooldown && u.fireCooldown > 0;
      if (u.animReq[1] === -1) {
        switch (u.animReq[0]) {
          case -1:
            u.animState = 1;
            u.animLock = 0;
            break;
          case 0:
            // Keep chainsaw swing frames cycling smoothly while walking + holding fire!
            if (u.animState !== 0 && u.animLock !== 1 && !(u.weapon === 0 && firingNow && u.animState === 2)) {
              u.animFrame = -1;
            }
            u.animState = 0;
            u.animReq[0] = -1;
            break;
          case 1:
            if (!(u.weapon === 0 && firingNow && u.animState === 2)) {
              u.animFrame = 0;
            }
            u.animState = 4;
            u.animLock = 0;
            break;
          case 2:
            if (!(u.weapon === 0 && firingNow && u.animState === 2)) {
              u.animFrame = 1;
            }
            u.animState = 4;
            u.animLock = 0;
            break;
          case 3:
            u.animState = 4;
            u.animFrame = 2;
            u.animReq[0] = -1;
            u.animLock = 0;
            break;
          case 4:
            if (u.animState !== 5) u.animFrame = -1;
            u.animState = 5;
            u.animLock = 0;
            if (u.vx !== 0 || u.inAir !== 0) {
              u.animFrame = -1;
            } else if (u.animFrame > 0) {
              u.animFrame = 0;
            }
            break;
          case 5:
            if (u.animState !== 6) u.animFrame = -1;
            u.animState = 6;
            u.animLock = 0;
            if (u.animFrame > 1) u.animFrame = 1;
            break;
        }
        if (firingNow) {
          u.animState = 2;
          // Chainsaw (weapon 0) has empty st7/st8 frames in ca.bin; keep animState=2 so mid-air sawing animates cleanly!
          if (u.weapon !== 0) {
            if (u.animReq[0] === 2) u.animState = 8;
            if (u.animReq[0] === 1) u.animState = 7;
          }
        }
      } else if (u.animFrame > -1) {
        u.animLock = 0;
        u.animReq[1] = -1;
        u.animReq[0] = 1;
        u.inAir = 1;
        const baseJump =
          this.config.mode === 10 && u.infected
            ? u.isAlphaMutant
              ? JUMP_SPEED + 3
              : JUMP_SPEED + 2
            : JUMP_SPEED;
        if (u.speedMod === 0) u.vy = -baseJump;
        else if (u.speedMod === -1) u.vy = -baseJump + (baseJump >> 2);
        else if (u.speedMod === 1) u.vy = -(baseJump << 1);
      }

      if (u.animLock === 0) {
        u.animFrame++;
      }
      const maxFrames = this.assets.weaponTables[u.weapon][8 + (u.animState << 1)];
      if (u.animFrame >= maxFrames) {
        u.animFrame = 0;
      }

      // Pickups check (disabled in Instagib mutator & skipped for Infected Mutants)
      if (u.alive === 1 && this.mutator !== 'instagib' && !(this.config.mode === 10 && u.infected)) {
        for (const pk of this.pickups) {
          if (pk.tileY === this.cT && pk.tileX === this.cS && pk.respawnTimer === 0) {
            const restrictWeapons =
              this.config.mode === 6 ||
              (this.weaponLoadout !== 'all' && this.weaponLoadout !== 'full');
            if (pk.type > 1 && pk.type < 7) {
              if (restrictWeapons) continue; // Weapon/ammo pickups disabled in Gun Game / restricted loadouts
              this.pushSound(6, u.id);
              pk.respawnTimer = 80;
              const wIdx = pk.type - 1;
              u.ammo[wIdx] = Math.min(100, u.ammo[wIdx] + 30);
              if (this.grenadesAllowed() && u.grenades < 3) u.grenades++;
            } else if (pk.type > 8) {
              if (restrictWeapons) continue;
              this.pushSound(7, u.id);
              const wIdx = pk.type - 7;
              pk.respawnTimer = WEAPON_RESPAWN_TICKS[wIdx] ?? 100;
              u.ownedWeapons[wIdx] = 1;
              u.ammo[wIdx] = Math.min(100, u.ammo[wIdx] + 30);
              if (u.weapon < wIdx) u.weapon = wIdx;
            } else {
              pk.respawnTimer = 80;
              switch (pk.type) {
                case 0: // Medkit (also acts as Bio-Cure antidote for Toxic Bleed in Infection!)
                  this.pushSound(6, u.id);
                  if (u.id === this.localSlot) this.hudFlash[2] = 10;
                  if (u.aiState[0] === 4) u.aiState[0] = 1;
                  u.hp = Math.min(u.maxHp, u.hp + 30);
                  this.updateHealthBar(u);
                  if (u.poisonTicks > 0) {
                    u.poisonTicks = 0;
                    u.poisonAcc = 0;
                    this.tickFx.push({ kind: 'cured', x: u.x, y: u.y - (u.height >> 1), unitId: u.id });
                  }
                  this.tickFx.push({ kind: 'pickup', x: u.x, y: u.y - (u.height >> 1), unitId: u.id, itemType: 0 });
                  break;
                case 1: // Armor
                  this.pushSound(6, u.id);
                  if (u.id === this.localSlot) this.hudFlash[3] = 10;
                  u.armor = Math.min(u.maxArmor, u.armor + 30);
                  this.tickFx.push({ kind: 'pickup', x: u.x, y: u.y - (u.height >> 1), unitId: u.id, itemType: 1 });
                  break;
                case 7: // Quad Damage
                  u.quadTimer = QUAD_DURATION_TICKS;
                  pk.respawnTimer = QUAD_RESPAWN_TICKS;
                  this.pushAnnounce('QUAD DAMAGE!', 'cyan', u.name.toUpperCase());
                  this.tickFx.push({ kind: 'pickup', x: u.x, y: u.y - (u.height >> 1), unitId: u.id, itemType: 7 });
                  break;
              }
            }
          }
        }
      }

      // Cooldowns & timers
      if (u.fireCooldown > 0) u.fireCooldown--;
      if (u.grenadeCooldown > 0) u.grenadeCooldown--;
      if (u.quadTimer > 0) {
        if (u.alive !== 1) {
          u.quadTimer = 0;
        } else {
          u.quadTimer--;
          if (u.quadTimer === 0) {
            this.tickFx.push({ kind: 'quad_expire', x: u.x, y: u.y - (u.height >> 1), unitId: u.id });
          }
        }
      }
      if (u.meleeHit > 0) u.meleeHit--;
      if (u.spawnProtect > 0) u.spawnProtect--;
      if (u.burnTimer > 0) {
        u.burnTimer--;
        u.burnAnim = (u.burnAnim + 1) % 3;
      }

      // Check frag / survival / juggernaut win conditions (fragLimit === 0 means pure TIME ONLY!)
      if (this.config.fragLimit > 0) {
        if (this.config.mode === 0 || this.config.mode === 1) {
          if (u.frags >= this.config.fragLimit) this.endMatch(0);
        } else if (this.config.mode === 7) {
          const kothLimit = Math.max(60, this.config.fragLimit);
          if (u.frags >= kothLimit) this.endMatch(0);
        } else if (this.config.mode === 9) {
          const juggLimit = Math.max(30, this.config.fragLimit);
          if (u.frags >= juggLimit) this.endMatch(0);
        }
      }
      if (
        this.config.mode === 2 &&
        this.config.deathLimit > 0 &&
        u.deaths >= this.config.deathLimit
      ) {
        this.endMatch(1);
      }
    }

    // Match timer update
    if (this.config.timeLimitMin > 0) {
      this.timeMs -= dtMs;
      if (this.timeMs < 0 && this.timeMin > 0) {
        this.timeMin--;
        this.timeMs = 60000 + this.timeMs;
      }
      if (this.timeMin <= 0 && this.timeMs <= 0) {
        this.timeMin = 0;
        this.timeMs = 0;
        if (this.config.mode === 4 || this.config.mode === 5) {
          this.startNextLmsRound();
        } else if (this.config.mode === 10) {
          // Survivors held out until timer hit 0:00!
          this.teamScores[0]++;
          for (const u of this.units) {
            if (!u.infected) u.frags += 5;
          }
          this.pushAnnounce('SURVIVORS WIN ROUND!', 'cyan', 'HUMANITY HELD THE LINE!');
          this.startNextInfectionRound();
        } else {
          this.endMatch(2);
        }
      }
    }

    // Infection Outbreak 10-second suspense countdown!
    if (this.config.mode === 10 && this.infectionCountdownTicks > 0) {
      this.infectionCountdownTicks--;
      if (this.infectionCountdownTicks === 0) {
        this.triggerInfectionOutbreak();
      }
    }

    // CTF win conditions
    if (this.config.mode === 3 && this.config.flagLimit > 0) {
      if (this.flagScores[0] >= this.config.flagLimit) this.endMatch(3);
      if (this.flagScores[1] >= this.config.flagLimit) this.endMatch(4);
    }

    // King of the Hill (7 = FFA, 8 = Team KOTH) zone scoring & 25s rotation
    if (this.config.mode === 7 || this.config.mode === 8) {
      this.hillTimer--;
      if (this.hillTimer <= 0) {
        this.relocateHill(false);
      }
      const inside: UnitInternal[] = [];
      for (const u of this.units) {
        if (u.alive === 1 && Math.abs(u.x - this.hillX) <= this.hillRadius && Math.abs(u.y - this.hillY) <= 44) {
          inside.push(u);
        }
      }
      if (this.config.mode === 7) {
        if (inside.length === 0) {
          this.hillOwnerTeam = -1;
          this.hillOwnerSlot = -1;
          this.hillContested = false;
        } else if (inside.length === 1) {
          const holder = inside[0];
          this.hillOwnerTeam = 2;
          this.hillOwnerSlot = holder.id;
          this.hillContested = false;
          this.hillTickAcc++;
          if (this.hillTickAcc >= 13) {
            // +1 Hill Point per full 1.0 second of uncontested control
            this.hillTickAcc = 0;
            holder.frags++;
            if (this.config.fragLimit > 0) {
              const limit = Math.max(60, this.config.fragLimit);
              if (holder.frags >= limit) this.endMatch(0);
            }
          }
        } else {
          this.hillContested = true;
        }
      } else {
        const hasBlue = inside.some((u) => u.team === 0);
        const hasRed = inside.some((u) => u.team === 1);
        if (hasBlue && hasRed) {
          this.hillContested = true;
        } else if (hasBlue || hasRed) {
          const team = hasBlue ? 0 : 1;
          this.hillOwnerTeam = team;
          this.hillOwnerSlot = inside[0].id;
          this.hillContested = false;
          this.hillTickAcc++;
          if (this.hillTickAcc >= 13) {
            // +1 Team Hill Point per full 1.0 second of uncontested hold
            this.hillTickAcc = 0;
            this.teamScores[team]++;
            for (const u of inside) u.frags++;
            if (this.config.fragLimit > 0) {
              const limit = Math.max(75, this.config.fragLimit);
              if (this.teamScores[team] >= limit) {
                this.endMatch(team === 0 ? 3 : 4);
              }
            }
          }
        } else {
          this.hillOwnerTeam = -1;
          this.hillOwnerSlot = -1;
          this.hillContested = false;
        }
      }
    }

    // Juggernaut Boss survival bonus points (+1 every ~5 seconds so Boss stays pressured to fight!)
    if (this.config.mode === 9 && this.juggernautSlot >= 0) {
      const boss = this.units[this.juggernautSlot];
      if (boss && boss.alive === 1) {
        // Dynamically rescale Boss maxHp proportionally if live player count changes mid-boss-life!
        const liveStats = this.getJuggernautStats();
        if (boss.maxHp !== liveStats.maxHp) {
          const hpRatio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 1;
          boss.maxHp = liveStats.maxHp;
          boss.hpScale = Math.floor((65536 + (liveStats.maxHp >> 1)) / liveStats.maxHp);
          boss.hp = Math.max(1, Math.min(liveStats.maxHp, Math.round(liveStats.maxHp * hpRatio)));
          boss.armor = Math.min(liveStats.armor, boss.armor);
          this.updateHealthBar(boss);
        }
        this.juggTickAcc++;
        if (this.juggTickAcc >= 65) {
          this.juggTickAcc = 0;
          boss.frags++;
          if (this.config.fragLimit > 0) {
            const juggLimit = Math.max(30, this.config.fragLimit);
            if (boss.frags >= juggLimit) this.endMatch(0);
          }
        }
      }
    }

    // Projectiles update & hit detection (e.java lines 952-1105)
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.ttl < 1) continue;
      p.ttl--;
      if (p.ttl < 1) continue;

      p.pulse = p.weapon === 4 && p.pulse === 0 ? 1 : 0;
      if (p.weapon === 3) {
        this.spawnEffect(p.x - p.vx, p.y + this.bobOffset, 7, p.owner);
      }
      const prevX = p.x;
      const ownerMod = this.units[p.owner]?.speedMod ?? 0;
      if (ownerMod === 0) p.x += p.vx;
      else if (ownerMod === 1) p.x += p.vx << 1;
      else if (ownerMod === -1) p.x += p.vx >> 1;

      // Enhanced Physics: Swept solid-wall scan (<= 7px sub-steps so fast 11-15px/tick shots NEVER tunnel!)
      let hitWall = false;
      let wallHitX = p.x;
      if (this.enhancedPhysics && p.weapon >= 1 && p.weapon <= 4) {
        const travel = p.x - prevX;
        const steps = Math.max(1, Math.ceil(Math.abs(travel) / 7));
        const pty = p.y >> 4;
        for (let s = 1; s <= steps; s++) {
          const sx = Math.round(prevX + (travel * s) / steps);
          if (this.getTileAt(sx >> 4, pty).floorOffset === 2) {
            hitWall = true;
            wallHitX = sx;
            break;
          }
        }
      }

      const endX = hitWall ? wallHitX : p.x;
      const isMovingShot = p.weapon >= 1 && p.weapon <= 4;
      const x1 = (isMovingShot ? Math.min(prevX, endX) : p.x) - (p.w >> 1);
      const y1 = p.y - (p.h >> 1);
      const x2 = (isMovingShot ? Math.max(prevX, endX) : p.x) + (p.w >> 1);
      const y2 = p.y + (p.h >> 1);

      // Strict Closest-Target-First Priority (swept along flight path so fast bullets NEVER tunnel!)
      const rayDir = p.vx !== 0 ? Math.sign(p.vx) : p.fireDir || (this.units[p.owner]?.dir === 1 ? 1 : -1);
      const originX =
        p.weapon === 0
          ? (this.units[p.owner]?.x ?? p.x)
          : isMovingShot
            ? prevX
            : rayDir > 0
              ? x1
              : x2;

      let hitIdx = -1;
      let bestDistX = Number.POSITIVE_INFINITY;
      let bestDistY = Number.POSITIVE_INFINITY;
      for (let j = 0; j < this.units.length; j++) {
        const target = this.units[j];
        if (
          target.team !== this.units[p.owner].team &&
          target.alive === 1 &&
          target.spawnProtect === 0 &&
          x1 < target.x + this.halfUnitW &&
          x2 > target.x - this.halfUnitW &&
          y1 < target.y &&
          y2 > target.y - target.height
        ) {
          const dx = Math.abs(target.x - originX);
          const dy = Math.abs((target.y - (target.height >> 1)) - p.y);
          if (dx < bestDistX || (dx === bestDistX && dy < bestDistY)) {
            bestDistX = dx;
            bestDistY = dy;
            hitIdx = j;
          }
        }
      }

      // If no fighter was hit before the wall, impact/detonate cleanly on the solid wall!
      if (hitIdx === -1 && hitWall) {
        p.x = wallHitX;
        if (p.weapon === 3) {
          this.pushSound(0, -1);
          this.spawnEffect(p.x, p.y, 3, p.owner);
        } else {
          this.spawnEffect(p.x, p.y, p.weapon === 4 ? 4 : 0, p.owner);
        }
        this.tickFx.push({
          kind: 'impact',
          x: p.x,
          y: p.y,
          weapon: p.weapon,
          dir: p.vx !== 0 ? Math.sign(p.vx) : 1,
        });
        p.ttl = 0;
        continue;
      }

      if (hitIdx !== -1) {
        const victim = this.units[hitIdx];
        if (p.weapon < 3) {
          this.spawnEffect(p.x, p.y, 0, p.owner);
        } else if (p.weapon === 3 || p.weapon === 5) {
          this.pushSound(0, -1);
          this.spawnEffect(victim.x, victim.y, p.weapon, p.owner);
          if (this.rand(2) === 0) {
            victim.burnTimer = Math.min(200, victim.burnTimer + 50);
            victim.burnSprite = 43;
          }
        } else if (p.weapon === 4) {
          this.spawnEffect(victim.x, victim.y, 4, p.owner);
          if (this.rand(2) === 0) {
            victim.burnTimer = Math.min(100, victim.burnTimer + 50);
            victim.burnSprite = 46;
          }
        }

        if (p.weapon !== 5) {
          p.ttl = 0;
        } else if (rayDir > 0) {
          p.w = Math.max(4, Math.abs(victim.x - x1));
          p.x = x1 + (p.w >> 1);
        } else {
          p.w = Math.max(4, Math.abs(x2 - victim.x));
          p.x = x2 - (p.w >> 1);
        }

        // Enhanced Shotgun realistic distance falloff: devastating point-blank (<=48px -> 1.55x),
        // strong close-mid (48..95px -> 1.55x..1.0x), tapering at max range (95..165px -> 1.0x..0.50x)
        let effectiveDamage = p.damage;
        let shotgunDist = 64;
        if (this.enhancedPhysics && p.weapon === 2) {
          shotgunDist = Math.abs(victim.x - p.originX);
          let mult = 1.0;
          if (shotgunDist <= 48) {
            mult = 1.55;
          } else if (shotgunDist <= 95) {
            mult = 1.55 - ((shotgunDist - 48) / 47) * 0.55;
          } else {
            mult = Math.max(0.5, 1.0 - ((shotgunDist - 95) / 70) * 0.5);
          }
          effectiveDamage = Math.max(12, Math.round(p.damage * mult));
        }

        // Armor & HP damage
        const prevHp = victim.hp;
        const prevArmor = victim.armor;
        victim.armor -= effectiveDamage >> 2;
        if (victim.armor < 0) {
          victim.hp += victim.armor << 2;
          victim.armor = 0;
        } else {
          victim.hp -= effectiveDamage >> 1;
        }
        const totalDealt = Math.max(0, (prevHp - Math.max(0, victim.hp)) + (prevArmor - victim.armor));
        this.recordAssistDamage(p.owner, victim, totalDealt);
        if (totalDealt > 0 || p.weapon === 3) {
          this.tickFx.push({
            kind: 'hit',
            x: victim.x,
            y: victim.y - (victim.height >> 1),
            damage: totalDealt,
            weapon: p.weapon,
            attacker: p.owner,
            victim: hitIdx,
            killed: victim.hp <= 0,
            dir: p.vx !== 0 ? Math.sign(p.vx) : this.units[p.owner]?.dir === 1 ? 1 : -1,
            victimSkin: victim.skinOffset,
          });
        }

        const attacker = this.units[p.owner];
        // Trigger natural human-delayed turn-around when a bot is shot from behind!
        if (!victim.isHuman && victim.alive === 1 && victim.hp > 0 && attacker && p.owner !== hitIdx && victim.aiReactTicks === 0) {
          const fromDir = attacker.x >= victim.x ? 1 : -1;
          const facingDir = victim.dir === 1 ? 1 : -1;
          if (fromDir !== facingDir) {
            const bDiff = this.config.botDifficulty ?? 'normal';
            victim.aiReactDir = fromDir;
            victim.aiReactTicks = bDiff === 'nightmare' ? 2 : bDiff === 'normal' ? 4 : 6;
          }
        }
        if (attacker.weapon === 0 && attacker.animState === 2 && attacker.animFrame > 0) {
          attacker.meleeHit = 1;
        }
        // Infection combat physics: Mutant Toxic Bleed infection on hit + CS 1.6 Zombie Pushback!
        if (this.config.mode === 10 && victim.hp > 0) {
          if (attacker.infected && !victim.infected) {
            victim.poisonTicks = 91; // ~7.0s Toxic Bleed (~22 HP drained, cured by Medkit!)
            victim.poisonAcc = 8;
          } else if (!attacker.infected && victim.infected) {
            victim.regenCooldown = 48; // Interrupt Alpha Mutant regen for ~3.7s!
            const pushDir = p.vx !== 0 ? Math.sign(p.vx) : attacker.dir === 1 ? 1 : -1;
            if (p.weapon === 2) {
              victim.vx = Math.max(-16, Math.min(16, victim.vx + pushDir * 10));
              victim.vy = Math.min(victim.vy, -5);
              victim.inAir = 1;
            } else if (p.weapon === 3) {
              victim.vx = Math.max(-18, Math.min(18, victim.vx + pushDir * 13));
              victim.vy = Math.min(victim.vy, -8);
              victim.inAir = 1;
            } else if (p.weapon === 5) {
              victim.vx = Math.max(-16, Math.min(16, victim.vx + pushDir * 11));
              victim.vy = Math.min(victim.vy, -4);
              victim.inAir = 1;
            } else if (p.weapon === 1 || p.weapon === 4) {
              victim.vx = Math.max(-12, Math.min(12, victim.vx + pushDir * 3));
            }
          }
        }
        this.updateHealthBar(victim);

        if (victim.hp <= 0) {
          let kb = 0;
          if (p.weapon === 2 && this.enhancedPhysics) {
            kb = shotgunDist <= 56 ? (JUMP_SPEED >> 1) + 4 : shotgunDist > 105 ? JUMP_SPEED >> 2 : JUMP_SPEED >> 1;
          } else if (p.weapon === 1 || p.weapon === 2 || p.weapon === 4) {
            kb = JUMP_SPEED >> 1;
          } else if (p.weapon === 5) {
            kb = (JUMP_SPEED >> 1) + (JUMP_SPEED >> 2);
          }

          if (victim.hp > GIB_THRESHOLD) {
            victim.animReq[0] = 4;
            if (p.vx > 0) {
              victim.vx = kb;
              victim.dir = 0;
            } else {
              victim.vx = -kb;
              victim.dir = 1;
            }
          } else {
            victim.animReq[0] = 5;
          }

          victim.burnTimer = 0;
          victim.animReq[1] = -1;
          victim.hp = 0;
          victim.alive = 0;
          this.spawnDeathLoot(victim);
          victim.respawnTimer = this.respawnTicks;
          if (this.config.mode === 4) {
            this.onLmsUnitDied(hitIdx);
          } else if (this.config.mode !== 6) {
            attacker.frags++;
          }
          victim.deaths++;
          victim.lastKillerName = attacker.name;
          victim.lastKillerWeapon = p.weapon;
          this.addKillFeed(p.owner, hitIdx, p.weapon);
          this.recordKillMetrics(p.owner, hitIdx);
          this.onModeKill(p.owner, hitIdx);
          if (this.flags[0].carrier === hitIdx || this.flags[1].carrier === hitIdx) {
            this.pushAnnounce('FLAG CARRIER KILLED!', 'gold', attacker.name.toUpperCase());
          }
          if (this.flags[0].carrier === hitIdx) this.flags[0].carrier = -1;
          if (this.flags[1].carrier === hitIdx) this.flags[1].carrier = -1;
          this.pushSound(4, hitIdx, true);
        }
      }
    }

    // Pickup respawn timers + Physical Death Loot Drops + Live Bouncing Frag Grenades!
    for (const pk of this.pickups) {
      if (pk.respawnTimer > 0) pk.respawnTimer--;
    }
    this.stepLootDrops();
    this.stepGrenades();
    this.stepAirdrops();

    // CTF flags logic (e.java lines 1116-1197)
    if (this.config.mode === 3) {
      const baseSpr = this.assets.unitSprites[FLAG_SPRITE_BASE - 1];
      const poleSpr = this.assets.unitSprites[98];
      for (let f = 0; f < 2; f++) {
        const fl = this.flags[f];
        const flagSpr = this.assets.unitSprites[FLAG_SPRITE_BASE + f];
        const fx1 = fl.x;
        const fy1 = fl.y - flagSpr.h;
        const fx2 = fl.x + flagSpr.w;
        const fy2 = fl.y + poleSpr.h;
        const tx = fx1 >> 4;
        const ty = (fl.y + poleSpr.h) >> 4;

        const homeX = fl.baseX + (baseSpr.w >> 1) - 3;
        const homeY = fl.baseY - poleSpr.h + (baseSpr.h >> 1) - 3;

        for (let j = 0; j < this.units.length; j++) {
          const u = this.units[j];
          if (
            u.alive === 1 &&
            fx1 < u.x + (u.width >> 1) &&
            fx2 > u.x - (u.width >> 1) &&
            fy1 < u.y &&
            fy2 > u.y - u.height
          ) {
            if (u.team === f) {
              // Own flag: return if dropped, or capture enemy flag if at base
              if (fl.x !== homeX || fl.y !== homeY) {
                fl.x = homeX;
                fl.y = homeY;
              } else {
                const other = 1 - f;
                if (this.flags[other].carrier === j) {
                  this.hudFlash[f] = 10;
                  this.flagScores[f]++;
                  this.flags[other].x = this.flags[other].baseX + (baseSpr.w >> 1) - 3;
                  this.flags[other].y = this.flags[other].baseY - poleSpr.h + (baseSpr.h >> 1) - 3;
                  u.aiState[0] = 0;
                  this.flags[other].carrier = -1;
                  this.pushSound(3, -1, true);
                  this.pushAnnounce(
                    f === 0 ? 'SOLDIERS SCORE!' : 'MUTANTS SCORE!',
                    f === 0 ? 'cyan' : 'red',
                    `${u.name.toUpperCase()} CAPTURED THE FLAG`
                  );
                }
              }
            } else if (fl.carrier === -1) {
              // Grab enemy flag
              fl.carrier = j;
              u.aiState[0] = 5;
              this.pushSound(u.team === 0 ? 3 : 2, -1, true);
              this.pushAnnounce(
                f === 0 ? 'SOLDIER FLAG TAKEN!' : 'MUTANT FLAG TAKEN!',
                f === 0 ? 'red' : 'cyan',
                u.name.toUpperCase()
              );
            }
          }
        }

        if (fl.carrier !== -1) {
          const c = this.units[fl.carrier];
          fl.x = c.x;
          fl.y = c.y - c.height - (poleSpr.h >> 1);
        } else if (ty > this.level.height - 3) {
          fl.x = homeX;
          fl.y = homeY;
        } else if (this.getTileAt(tx, ty).floorOffset === 0) {
          fl.y += 2;
        }
      }
    }

    // Effects update & explosion splash damage (e.java lines 1201-1280)
    for (let i = 0; i < this.effects.length; i++) {
      const ef = this.effects[i];
      if (ef.ttl < 1) continue;
      ef.ttl--;
      if (ef.ttl < 1) continue;

      if (!ef.noSplash && (ef.type === 2 || ef.type === 3) && ef.ttl === EFFECT_FRAMES[ef.type].length) {
        this.applyBlastToAirdrops(ef.x, ef.y, this.splashRadius, ef.owner);
        for (let j = 0; j < this.units.length; j++) {
          const victim = this.units[j];
          if (victim.alive === 0 || victim.spawnProtect > 0) continue;
          const dist = Math.abs(victim.x - ef.x) + Math.abs(victim.y - this.halfUnitH - ef.y);
          if (dist < this.splashRadius) {
            if (this.rand(2) === 0) {
              victim.burnTimer = Math.min(100, victim.burnTimer + 50);
              victim.burnSprite = 43;
            }
            victim.vx =
              victim.x - ef.x > 0
                ? (JUMP_SPEED >> 1) + (JUMP_SPEED >> 2)
                : -(JUMP_SPEED >> 1) - (JUMP_SPEED >> 2);
            // Enhanced Physics: Real Rocket Jump launch & reduced self-damage for shooter!
            let splashDmg = Math.max(0, DMG_ROCKET_SPLASH - dist);
            if (this.enhancedPhysics && j === ef.owner) {
              victim.inAir = 1;
              victim.vy = -18;
              splashDmg = Math.floor(splashDmg * 0.25);
            }
            const prevHp = victim.hp;
            const prevArmor = victim.armor;
            victim.armor -= splashDmg;
            if (victim.armor < 0) {
              victim.hp += victim.armor << 2;
              victim.armor = 0;
            } else {
              victim.hp -= splashDmg >> 1;
            }
            const totalDealt = Math.max(0, (prevHp - Math.max(0, victim.hp)) + (prevArmor - victim.armor));
            this.recordAssistDamage(ef.owner, victim, totalDealt);
            if (totalDealt > 0) {
              this.tickFx.push({
                kind: 'hit',
                x: victim.x,
                y: victim.y - (victim.height >> 1),
                damage: totalDealt,
                weapon: 3,
                attacker: ef.owner,
                victim: j,
                killed: victim.hp <= 0,
                dir: victim.x >= ef.x ? 1 : -1,
                victimSkin: victim.skinOffset,
              });
            }
            this.updateHealthBar(victim);

            if (victim.hp <= 0) {
              if (victim.alive === 1 && victim.hp > GIB_THRESHOLD && victim.animReq[0] !== 4) {
                victim.animReq[0] = 4;
                if (victim.x - ef.x > 0) {
                  victim.vx = JUMP_SPEED;
                  victim.dir = 0;
                } else {
                  victim.vx = -JUMP_SPEED;
                  victim.dir = 1;
                }
              } else {
                victim.animReq[0] = 5;
              }
              victim.burnTimer = 0;
              victim.animReq[1] = -1;
              victim.hp = 0;
              victim.alive = 0;
              this.spawnDeathLoot(victim);
              victim.respawnTimer = this.respawnTicks;

              if (j === ef.owner) {
                victim.frags -= 2;
              }
              if (this.config.mode === 4) {
                this.onLmsUnitDied(j);
              } else if (this.config.mode !== 6 && this.units[ef.owner]) {
                this.units[ef.owner].frags++;
              }
              victim.deaths++;
              victim.lastKillerName = this.units[ef.owner]?.name ?? 'ARENA';
              victim.lastKillerWeapon = 3;
              this.addKillFeed(ef.owner, j, 3);
              this.recordKillMetrics(ef.owner, j);
              this.onModeKill(ef.owner, j);
              if (this.flags[0].carrier === j || this.flags[1].carrier === j) {
                const killerName = this.units[ef.owner]?.name ?? 'ARENA';
                if (ef.owner !== j) {
                  this.pushAnnounce('FLAG CARRIER KILLED!', 'gold', killerName.toUpperCase());
                }
              }
              if (this.flags[0].carrier === j) this.flags[0].carrier = -1;
              if (this.flags[1].carrier === j) this.flags[1].carrier = -1;
              this.pushSound(4, j, true);
            }
          }
        }
      }
    }

    // Global animation oscillation (be, aV, cM, bA)
    if (this.bobOffset > 1 || this.bobOffset < -1) {
      this.bobDir = -this.bobDir;
    }
    this.animPhase = (this.animPhase + 1) % 3;
    this.bobOffset += this.bobDir;
    if (this.roundBannerTimer > 0) this.roundBannerTimer--;
    for (let i = 0; i < 4; i++) {
      if (this.hudFlash[i] > 0) this.hudFlash[i]--;
    }

    // Prune expired taunts & old announcements
    this.taunts = this.taunts.filter((t) => t.expiresTick > this.tick);
    this.announcements = this.announcements.filter((a) => this.tick - a.tick < 42);

    this.sortScoreboard(this.config.mode === 2);

    return this.getSnapshot();
  }

  getSnapshot(): GameSnapshot {
    const units: UnitSnapshot[] = this.units.map((u) => {
      let mask = 0;
      for (let w = 0; w < 6; w++) {
        if (u.ownedWeapons[w]) mask |= 1 << w;
      }
      const lootDrops: LootDropSnapshot[] = this.lootDrops.map((d) => ({
      id: d.id,
      x: d.x,
      y: d.y,
      kind: d.kind,
      weapon: d.weapon,
      amount: d.amount,
      ttl: d.ttl,
    }));

    const grenades: GrenadeSnapshot[] = this.grenades.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      vx: g.vx,
      vy: g.vy,
      owner: g.owner,
      team: g.team,
      fuse: g.fuse,
    }));

    return {
        id: u.id,
        name: u.name,
        isHuman: u.isHuman,
        x: u.x,
        y: u.y,
        vx: u.vx,
        vy: u.vy,
        dir: u.dir,
        hp: u.hp,
        maxHp: u.maxHp,
        armor: u.armor,
        maxArmor: u.maxArmor,
        weapon: u.weapon,
        ammo: u.ammo[u.weapon],
        ownedWeapons: mask,
        allAmmo: Array.from(u.ammo),
        width: u.width,
        height: u.height,
        inAir: u.inAir,
        alive: u.alive,
        animState: u.animState,
        animFrame: u.animFrame,
        skinOffset: u.skinOffset,
        burnTimer: u.burnTimer,
        burnSprite: u.burnSprite,
        burnAnim: u.burnAnim,
        hpBarWidth: u.hpBarWidth,
        hpBarColor: u.hpBarColor,
        team: u.team,
        quadTimer: u.quadTimer,
        frags: u.frags,
        assists: u.assists,
        deaths: u.deaths,
        streak: u.streak,
        bestStreak: u.bestStreak,
        spawnProtect: u.spawnProtect,
        respawnTimer: u.respawnTimer,
        lastKillerName: u.lastKillerName,
        lastKillerWeapon: u.lastKillerWeapon,
        shadowY: u.shadowY,
        shadowClip: u.shadowClip,
        meleeHit: u.meleeHit,
        grenades: this.grenadesAllowed() && !(this.config.mode === 10 && u.infected) ? u.grenades : undefined,
        grenadeCharge: u.grenadeCharge > 0 ? Math.min(1, (u.grenadeCharge - 1) / 11) : undefined,
        gunTier: this.config.mode === 6 ? u.gunTier : undefined,
        gunTierKills: this.config.mode === 6 ? u.gunTierKills : undefined,
        isGunLeader:
          this.config.mode === 6 ? u.gunTier === GUN_GAME_ORDER.length - 1 : undefined,
        isJuggernaut: this.config.mode === 9 ? u.id === this.juggernautSlot : undefined,
        infected: this.config.mode === 10 ? u.infected : undefined,
        isAlphaMutant: this.config.mode === 10 ? u.isAlphaMutant : undefined,
        poisonTicks: this.config.mode === 10 && !u.infected && u.poisonTicks > 0 ? u.poisonTicks : undefined,
        isLastSurvivor:
          this.config.mode === 10 && this.lastSurvivorAnnounced && !u.infected ? true : undefined,
        airJumpsLeft: u.airJumpsLeft,
        jumpWasHeld: u.jumpWasHeld,
        downWasHeld: u.downWasHeld,
        dropThroughTileY: u.dropThroughTileY,
        jumpDelay: u.animReq[1] === 1 ? (u.animFrame < 0 ? 2 : 1) : 0,
        maxSpeed: u.maxSpeed,
        speedMod: u.speedMod,
      };
    });

    const projectiles = this.projectiles
      .filter((p) => p.ttl >= 1)
      .map((p) => ({
        x: p.x,
        y: p.y,
        vx: p.vx,
        owner: p.owner,
        ttl: p.ttl,
        w: p.w,
        h: p.h,
        weapon: p.weapon,
        pulse: p.pulse,
      }));

    const effects = this.effects
      .filter((e) => e.ttl >= 1)
      .map((e) => ({
        x: e.x,
        y: e.y,
        type: e.type,
        ttl: e.ttl,
      }));

    const restrictMapPickups =
      this.config.mode === 6 ||
      (this.weaponLoadout !== 'all' && this.weaponLoadout !== 'full');
    const pickups =
      this.mutator === 'instagib'
        ? []
        : this.pickups
            .filter((p) => !restrictMapPickups || p.type === 0 || p.type === 1 || p.type === 7)
            .map((p) => ({
              x: p.x,
              y: p.y,
              type: p.type,
              respawnTimer: p.respawnTimer,
            }));

    const hill: HillSnapshot | null =
      this.config.mode === 7 || this.config.mode === 8
        ? {
            x: this.hillX,
            y: this.hillY,
            radius: this.hillRadius,
            ownerTeam: this.hillOwnerTeam,
            ownerSlot: this.hillOwnerSlot,
            contested: this.hillContested,
            rotateSec: Math.max(0, Math.ceil((this.hillTimer * GAME_TICK_MS) / 1000)),
          }
        : null;

    const lootDrops: LootDropSnapshot[] = this.lootDrops.map((d) => ({
      id: d.id,
      x: d.x,
      y: d.y,
      kind: d.kind,
      weapon: d.weapon,
      amount: d.amount,
      ttl: d.ttl,
    }));

    const grenades: GrenadeSnapshot[] = this.grenades.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      vx: g.vx,
      vy: g.vy,
      owner: g.owner,
      team: g.team,
      fuse: g.fuse,
    }));

    return {
      tick: this.tick,
      mode: this.config.mode,
      mutator: this.mutator,
      weaponLoadout: this.weaponLoadout,
      enhancedPhysics: this.enhancedPhysics,
      mapIndex: this.config.mapIndex,
      mapWidth: this.level.width,
      mapHeight: this.level.height,
      timeMin: this.timeMin,
      timeMs: this.timeMs,
      round: this.round,
      roundBannerTimer: this.roundBannerTimer,
      preMatchCountdown:
        this.countdownTicks > 0
          ? this.countdownTicks
          : this.fightBannerTicks > 0
            ? -this.fightBannerTicks
            : 0,
      animPhase: this.animPhase,
      bobOffset: this.bobOffset,
      matchOver: this.matchOver,
      matchEndReason: this.matchEndReason,
      flagScores: [this.flagScores[0], this.flagScores[1]],
      teamScores:
        this.config.mode === 1 || this.config.mode === 5 || this.config.mode === 8 || this.config.mode === 10
          ? [this.teamScores[0], this.teamScores[1]]
          : undefined,
      hill,
      juggernautSlot: this.config.mode === 9 ? this.juggernautSlot : undefined,
      gunKillsPerTier: this.config.mode === 6 ? this.gunKillsPerTier : undefined,
      infectionPhase:
        this.config.mode === 10 ? (this.infectionCountdownTicks > 0 ? 'countdown' : 'active') : undefined,
      infectionCountdownSec:
        this.config.mode === 10 && this.infectionCountdownTicks > 0
          ? Math.min(10, Math.max(1, Math.ceil((this.infectionCountdownTicks * GAME_TICK_MS) / 1000)))
          : undefined,
      survivorCount:
        this.config.mode === 10 ? this.units.filter((u) => !u.infected).length : undefined,
      infectedCount:
        this.config.mode === 10 ? this.units.filter((u) => u.infected).length : undefined,
      hudFlash: [this.hudFlash[0], this.hudFlash[1], this.hudFlash[2], this.hudFlash[3]],
      flags: [
        { ...this.flags[0] },
        { ...this.flags[1] },
      ],
      units,
      projectiles,
      effects,
      pickups,
      lootDrops: lootDrops.length > 0 ? lootDrops : undefined,
      grenades: grenades.length > 0 ? grenades : undefined,
      airdropPlane: this.airdropPlane ? { ...this.airdropPlane } : undefined,
      airdropCrates:
        this.airdropCrates.length > 0
          ? this.airdropCrates.map((c) => ({
              id: c.id,
              x: c.x,
              y: c.y,
              vy: c.vy,
              kind: c.kind,
              state: c.state,
              hp: c.hp,
              maxHp: c.maxHp,
              swayPhase: c.swayPhase,
              ttl: c.ttl,
              targetY: c.targetY,
            }))
          : undefined,
      sortedOrder: [...this.sortedOrder],
      sounds: [...this.tickSounds],
      killFeed: [...this.killFeed],
      announcements: [...this.announcements],
      taunts: [...this.taunts],
      fxEvents: [...this.tickFx],
    };
  }
}
