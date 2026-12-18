export type GameMode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
// 0: Deathmatch, 1: Team Deathmatch, 2: Survival, 3: Capture the Flag, 4: Last Man Standing
// 5: Team LMS, 6: Gun Game, 7: King of the Hill (FFA), 8: Team KOTH, 9: Juggernaut, 10: Infection

export const TOTAL_MODES = 11;

export function isTeamMode(mode: GameMode): boolean {
  return mode === 1 || mode === 3 || mode === 5 || mode === 8;
}

export const GUN_GAME_ORDER = [1, 2, 4, 3, 5, 0] as const; // Classic Arms Race: MG -> Shotgun -> Plasma -> Rocket -> Railgun -> GOLDEN CHAINSAW!

export type Mutator = 'classic' | 'instagib' | 'low_grav' | 'vampire';
export type BotDifficulty = 'easy' | 'normal' | 'nightmare';
export type AirdropMode = 'off' | 'normal' | 'chaos';
export type AirdropKind = 'arsenal' | 'overcharge' | 'medic';

export const AIRDROP_MODES: AirdropMode[] = ['off', 'normal', 'chaos'];
export const AIRDROP_MODE_NAMES: Record<AirdropMode, string> = {
  off: 'OFF',
  normal: 'NORMAL',
  chaos: 'CHAOS',
};
export type WeaponLoadout =
  | 'all'
  | 'basic'
  | 'chainsaw'
  | 'mg'
  | 'shotgun'
  | 'rocket'
  | 'plasma'
  | 'railgun'
  | 'full';

export const WEAPON_LOADOUTS: WeaponLoadout[] = [
  'all',
  'basic',
  'chainsaw',
  'mg',
  'shotgun',
  'rocket',
  'plasma',
  'railgun',
  'full',
];

export const WEAPON_LOADOUT_NAMES: Record<WeaponLoadout, string> = {
  all: 'ALL (ARENA)',
  basic: 'BASIC (SAW+MG)',
  chainsaw: 'CHAINSAW ONLY',
  mg: 'MG ONLY',
  shotgun: 'SHOTGUN ONLY',
  rocket: 'ROCKET ONLY',
  plasma: 'PLASMA ONLY',
  railgun: 'RAILGUN ONLY',
  full: 'FULL ARSENAL',
};

export const MUTATOR_NAMES: Record<Mutator, string> = {
  classic: 'CLASSIC',
  instagib: 'INSTAGIB',
  low_grav: 'LOW GRAVITY',
  vampire: 'VAMPIRE',
};

export const BOT_DIFF_NAMES: Record<BotDifficulty, string> = {
  easy: 'EASY',
  normal: 'NORMAL',
  nightmare: 'NIGHTMARE',
};

export const MODE_NAMES: Record<GameMode, { en: string; fa: string }> = {
  0: { en: 'Deathmatch', fa: 'دث‌مچ (همه با همه)' },
  1: { en: 'Team Deathmatch', fa: 'تیم دث‌مچ' },
  2: { en: 'Survival', fa: 'بقا (کمترین مرگ)' },
  3: { en: 'Capture the Flag', fa: 'تسخیر پرچم (CTF)' },
  4: { en: 'Last Man Standing', fa: 'آخرین بازمانده' },
  5: { en: 'Team LMS', fa: 'آخرین تیم بازمانده' },
  6: { en: 'Gun Game', fa: 'مسابقه اسلحه' },
  7: { en: 'King of the Hill', fa: 'پادشاه تپه (انفرادی)' },
  8: { en: 'Team KOTH', fa: 'پادشاه تپه (تیمی)' },
  9: { en: 'Juggernaut', fa: 'شکار غول (باس)' },
  10: { en: 'Infection', fa: 'آلودگی میوتنتی (زامبی)' },
};

export const WEAPON_NAMES = [
  'Gauntlet',
  'Machinegun',
  'Shotgun',
  'Rocket Launcher',
  'Plasma Gun',
  'Railgun',
  'Frag Grenade',
  'Airdrop',
] as const;

export const ARENA_NAMES = [
  'TOXIC FOUNDRY',
  'SLAG REACTOR',
  'SKY BRIDGES',
  'ACID WORKS',
  'IRON CITADEL',
  'ASHEN RUINS',
  'RUST CANYON',
  'POWER CORE',
  'WASTELAND TOWER',
  'CHEMICAL DECK',
  'OMEGA ARENA',
  'SKY CITADEL [NEW]',
  'TWIN FORTRESS [NEW]',
  'THE GAUNTLET [NEW]',
  'TITAN COLOSSEUM [32P]',
] as const;

export const TOTAL_MAPS = ARENA_NAMES.length;
export const MAX_PLAYERS = 32;

export function getValidMapsForMode(mode: GameMode): number[] {
  if (mode === 3) {
    // Classic CTF maps (0..4) + all 4 new symmetrical Reborn CTF arenas (11..14)
    return [0, 1, 2, 3, 4, 11, 12, 13, 14];
  }
  return Array.from({ length: TOTAL_MAPS }, (_, i) => i);
}

export const TAUNT_LINES = [
  'GG!',
  'NICE SHOT!',
  'COME GET SOME!',
  'TOO EASY!',
  'WATCH OUT!',
  'NEED BACKUP!',
  'EAT ROCKET!',
  'UNSTOPPABLE!',
  'BOOM! HEADSHOT!',
  'TRY HARDER!',
  'MY ARENA!',
  'OUTPLAYED!',
  'NO MERCY!',
  'LUCKY SHOT!',
  'DEFEND THE FLAG!',
  'COVER THE CARRIER!',
] as const;

export const QUICK_TAUNT_PICKS = [
  'GG!',
  'NICE SHOT!',
  'COME GET SOME!',
  'NEED BACKUP!',
  'TOO EASY!',
  'WATCH OUT!',
  'EAT ROCKET!',
  'UNSTOPPABLE!',
] as const;

export const GAME_TICK_MS = 77; // Authentic J2ME tick (~13 Hz)
export const CLASSIC_W = 240;
export const CLASSIC_H = 320;

export interface PlayerInput {
  left: boolean;
  right: boolean;
  jump: boolean;
  down: boolean;
  fire: boolean;
  grenade?: boolean;
  switchWeapon?: boolean;
  switchWeaponDir?: -1 | 1; // +1 = next/right (E / Wheel Down), -1 = prev/left (Q / Wheel Up)
  selectWeapon?: number; // 0..5 direct selection
}

export interface MatchConfig {
  mode: GameMode;
  mapIndex: number; // 0..14 (0..4 + 11..14 for CTF)
  playerCount: number; // 2..32
  soldierCount: number; // team 0 balance
  mutantCount: number; // team 1 balance
  fragLimit: number; // F (DM/TDM)
  deathLimit: number; // D (Survival)
  flagLimit: number; // E (CTF)
  roundLimit: number; // G (LMS)
  timeLimitMin: number; // H (minutes)
  localIsSoldier: boolean; // L (true = Soldier/slot 0, false = Mutant/last slot)
  allWeaponsCheat?: boolean; // aK (#85 cheat)
  mutator?: Mutator;
  botDifficulty?: BotDifficulty;
  enhancedPhysics?: boolean;
  respawnDelaySec?: number; // Respawn cooldown in seconds (e.g. 2..15s)
  weaponLoadout?: WeaponLoadout;
  airdrops?: AirdropMode;
  gunKillsPerTier?: number; // Gun Game kills per firearm tier (2..6, default 3; Final Golden Chainsaw is always 1!)
  preMatchCountdownSec?: number; // Synchronized MP 3-2-1-FIGHT pre-match countdown
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  mode: 0,
  mapIndex: 0,
  playerCount: 6,
  soldierCount: 3,
  mutantCount: 3,
  fragLimit: 15,
  deathLimit: 20,
  flagLimit: 10,
  roundLimit: 20,
  timeLimitMin: 5,
  localIsSoldier: true,
  allWeaponsCheat: false,
  mutator: 'classic',
  botDifficulty: 'normal',
  enhancedPhysics: true,
  respawnDelaySec: 10,
  weaponLoadout: 'all',
  airdrops: 'normal',
  gunKillsPerTier: 3,
};

export interface UnitSnapshot {
  id: number;
  name: string;
  isHuman: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number; // 0 = left, 1 = right
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  weapon: number; // 0..5
  ammo: number;
  ownedWeapons: number; // bitmask
  allAmmo: number[]; // length 6
  width: number;
  height: number;
  inAir: number;
  alive: number;
  animState: number;
  animFrame: number;
  skinOffset: number; // 0 (Mutant) or 110 (Soldier)
  burnTimer: number;
  burnSprite: number;
  burnAnim: number;
  hpBarWidth: number;
  hpBarColor: number;
  team: number;
  quadTimer: number;
  frags: number;
  assists?: number;
  deaths: number;
  streak: number;
  bestStreak: number;
  spawnProtect: number;
  respawnTimer: number;
  lastKillerName: string;
  lastKillerWeapon: number;
  shadowY: number;
  shadowClip: number;
  meleeHit: number;
  grenades?: number;
  grenadeCharge?: number; // 0..1 normalized hold-to-charge throw power!
  gunTier?: number;
  gunTierKills?: number;
  isGunLeader?: boolean;
  isJuggernaut?: boolean;
  infected?: boolean;
  isAlphaMutant?: boolean;
  poisonTicks?: number;
  isLastSurvivor?: boolean;
  // Compact authoritative physics sync for bit-exact Client-Side Prediction (zero jump rubber-banding!)
  airJumpsLeft?: number;
  jumpWasHeld?: boolean;
  downWasHeld?: boolean;
  dropThroughTileY?: number;
  jumpDelay?: number; // 0 = ready, 1 = launches end of tick, 2 = crouch frame (launches end of next tick)
  maxSpeed?: number;
  speedMod?: number;
}

export interface HillSnapshot {
  x: number;
  y: number;
  radius: number;
  ownerTeam: number; // -1 none, 0 soldier/blue, 1 mutant/red, 2 ffa player
  ownerSlot: number; // unit id holding hill (or -1)
  contested: boolean;
  rotateSec: number;
}

export interface ProjectileSnapshot {
  x: number;
  y: number;
  vx: number;
  owner: number;
  ttl: number;
  w: number;
  h: number;
  weapon: number;
  pulse: number;
}

export interface EffectSnapshot {
  x: number;
  y: number;
  type: number;
  ttl: number;
}

export interface PickupSnapshot {
  x: number;
  y: number;
  type: number;
  respawnTimer: number;
}

export interface LootDropSnapshot {
  id: number;
  x: number;
  y: number;
  kind: 'weapon' | 'armor' | 'quad';
  weapon?: number; // 1..5 (MG ammo, Shotgun, Rocket, Plasma, Railgun)
  amount: number;
  ttl: number; // Remaining ticks (~117 = 9.0s for loot; remaining Quad ticks for dropped Quad!)
}

export interface GrenadeSnapshot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: number;
  team: number;
  fuse: number; // Ticks remaining (starts at 28 ≈ 2.15s)
}

export interface AirdropPlaneSnapshot {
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

export interface AirdropCrateSnapshot {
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
}

export interface FlagSnapshot {
  x: number;
  y: number;
  carrier: number;
  baseX: number;
  baseY: number;
}

export interface KillFeedEvent {
  id: number;
  killerId: number;
  victimId: number;
  killerTeam: number; // 0 = Soldier, 1 = Mutant, -1 = Arena/Void
  victimTeam: number; // 0 = Soldier, 1 = Mutant
  killerName: string;
  victimName: string;
  weapon: number;
  time: number;
}

export interface SoundEvent {
  soundId: number;
  vibrate?: boolean;
  targetSlot?: number;
}

export type CombatFxEvent =
  | { kind: 'fire'; x: number; y: number; dir: number; weapon: number; owner: number }
  | { kind: 'hit'; x: number; y: number; damage: number; weapon: number; attacker: number; victim: number; killed: boolean; dir?: number; victimSkin?: number }
  | { kind: 'jump'; x: number; y: number; unitId: number; doubleJump?: boolean }
  | { kind: 'land'; x: number; y: number; unitId: number; fallPx?: number; impactVy?: number }
  | { kind: 'pickup'; x: number; y: number; unitId: number; itemType: number }
  | { kind: 'impact'; x: number; y: number; weapon: number; dir?: number }
  | { kind: 'grenade_throw'; x: number; y: number; dir: number; owner: number }
  | { kind: 'grenade_bounce'; x: number; y: number; speed: number }
  | { kind: 'grenade_explode'; x: number; y: number; owner: number }
  | { kind: 'outbreak'; x: number; y: number; unitId: number }
  | { kind: 'cured'; x: number; y: number; unitId: number }
  | { kind: 'quad_expire'; x: number; y: number; unitId: number }
  | { kind: 'airdrop_plane'; x: number; y: number; dir: -1 | 1; crateKind: AirdropKind }
  | { kind: 'airdrop_deploy'; x: number; y: number; crateKind: AirdropKind }
  | { kind: 'airdrop_chute_rip'; x: number; y: number; attacker?: number }
  | { kind: 'airdrop_land'; x: number; y: number; heavy: boolean; crateKind: AirdropKind }
  | { kind: 'airdrop_open'; x: number; y: number; unitId: number; crateKind: AirdropKind; label: string }
  | { kind: 'airdrop_destroy'; x: number; y: number; crateKind: AirdropKind };

export interface AnnouncerEvent {
  id: number;
  text: string;
  subtext?: string;
  color: 'gold' | 'red' | 'cyan' | 'green';
  tick: number;
}

export interface TauntBubble {
  unitId: number;
  text: string;
  expiresTick: number;
}

export interface ChatMessage {
  id: number;
  sender: string;
  faction: 'soldier' | 'mutant' | 'spectator' | 'system';
  teamOnly?: boolean;
  text: string;
  timestamp: number;
}

export interface MapVoteOption {
  id: number;
  mode: GameMode;
  mapIndex: number;
  mutator: Mutator;
  votes: number;
}

export interface VoteState {
  active: boolean;
  secondsLeft: number;
  options: MapVoteOption[];
  myVote: number | null;
}

export interface GameSnapshot {
  tick: number;
  mode: GameMode;
  mutator: Mutator;
  weaponLoadout?: WeaponLoadout;
  enhancedPhysics: boolean;
  mapIndex: number;
  mapWidth: number;
  mapHeight: number;
  timeMin: number;
  timeMs: number;
  round: number;
  roundBannerTimer: number;
  preMatchCountdown?: number; // >0 = remaining countdown ticks (3..2..1), <0 = FIGHT! flash ticks
  animPhase: number;
  bobOffset: number;
  matchOver: boolean;
  matchEndReason: number;
  flagScores: [number, number];
  teamScores?: [number, number];
  hill?: HillSnapshot | null;
  juggernautSlot?: number;
  gunKillsPerTier?: number;
  infectionPhase?: 'countdown' | 'active';
  infectionCountdownSec?: number;
  survivorCount?: number;
  infectedCount?: number;
  hudFlash: [number, number, number, number];
  flags: [FlagSnapshot, FlagSnapshot];
  units: UnitSnapshot[];
  projectiles: ProjectileSnapshot[];
  effects: EffectSnapshot[];
  pickups: PickupSnapshot[];
  lootDrops?: LootDropSnapshot[];
  grenades?: GrenadeSnapshot[];
  airdropPlane?: AirdropPlaneSnapshot | null;
  airdropCrates?: AirdropCrateSnapshot[];
  sortedOrder: number[];
  sounds: SoundEvent[];
  killFeed: KillFeedEvent[];
  announcements: AnnouncerEvent[];
  taunts: TauntBubble[];
  fxEvents: CombatFxEvent[];
  pings?: Record<number, number>;
  humanCount?: number;
  maxSlots?: number;
}

// ---- Multiplayer Protocol & Global Server Directory ----

export interface GlobalServerEntry {
  id: string;
  name: string;
  url: string; // HTTP(S) base URL (for /api/health ping)
  wsUrl: string; // WS(S) URL (for gameplay connection)
  region: string; // e.g. 'IR', 'EU', 'US', 'RU', 'AS', 'ME', 'LOCAL'
  players: number;
  maxPlayers: number;
  rooms: number;
  version: string;
  lastSeen?: number;
  pingMs?: number;
}

export interface RoomSummary {
  code: string;
  name: string;
  mode: GameMode;
  mutator: Mutator;
  mapIndex: number;
  humanCount: number;
  maxPlayers: number;
  fillBots: boolean;
  status: 'lobby' | 'playing';
  hostName: string;
  hasPassword?: boolean;
  locked?: boolean;
}

export type LobbyFaction = 'soldier' | 'mutant' | 'spectator';

export interface LobbyPlayer {
  clientId: string;
  name: string;
  faction: LobbyFaction;
  ready: boolean;
  isHost: boolean;
  slotIndex: number;
}

export interface RoomState {
  code: string;
  name: string;
  hostClientId: string;
  status: 'lobby' | 'playing';
  fillBots: boolean;
  hasPassword?: boolean;
  locked?: boolean;
  isP2P?: boolean;
  config: MatchConfig;
  players: LobbyPlayer[];
}

export type ClientMessage =
  | { type: 'list_rooms' }
  | { type: 'create_room'; playerName: string; roomName: string; faction: LobbyFaction; fillBots: boolean; config: MatchConfig; password?: string }
  | { type: 'join_room'; code: string; playerName: string; faction: LobbyFaction; password?: string }
  | { type: 'leave_room' }
  | { type: 'update_room'; config?: Partial<MatchConfig>; fillBots?: boolean }
  | { type: 'set_faction'; faction: LobbyFaction }
  | { type: 'toggle_ready' }
  | { type: 'start_match' }
  | { type: 'restart_match' }
  | { type: 'return_lobby' }
  | { type: 'input'; input: PlayerInput; seq?: number }
  | { type: 'chat'; text: string; teamOnly?: boolean }
  | { type: 'taunt'; text?: string }
  | { type: 'vote_map'; optionId: number }
  | { type: 'kick_player'; targetClientId: string }
  | { type: 'ban_player'; targetClientId: string }
  | { type: 'toggle_lock' }
  | { type: 'transfer_host'; targetClientId: string }
  | { type: 'auto_balance' }
  | { type: 'ping'; t: number; lastRtt?: number };

export type ServerMessage =
  | { type: 'welcome'; clientId: string; lanUrls: string[] }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'room_state'; room: RoomState }
  | { type: 'room_left' }
  | { type: 'match_started'; mapIndex: number; mode: GameMode; mySlot: number }
  | { type: 'snapshot'; snapshot: GameSnapshot; mySlot: number; ackSeq?: number }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'vote_state'; vote: VoteState }
  | { type: 'error'; message: string }
  | { type: 'pong'; t: number };
