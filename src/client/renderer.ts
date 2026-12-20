import { LevelData } from '../shared/assets';
import { EFFECT_FRAMES } from '../shared/engine';
import {
  AirdropCrateSnapshot,
  AirdropKind,
  AirdropPlaneSnapshot,
  ChatMessage,
  CombatFxEvent,
  GAME_TICK_MS,
  GUN_GAME_ORDER,
  GameSnapshot,
  HillSnapshot,
  MUTATOR_NAMES,
  UnitSnapshot,
  WEAPON_LOADOUT_NAMES,
  WEAPON_NAMES,
  isTeamMode,
} from '../shared/types';
import { ClientAssets, SpritePack } from './assetLoader';
import { BitmapFont } from './font';

const FLAG_SPRITE_BASE = 103;
const JUMP_SPEED = 16;

function colorHex(c: number): string {
  return '#' + (c & 0xffffff).toString(16).padStart(6, '0');
}

export interface RenderOptions {
  hdMode: boolean;
  detailLevel: 0 | 1 | 2;
  smoothInterp: boolean;
  showNametags: boolean;
  showScoreboard: boolean;
  isMultiplayer: boolean;
  pingMs: number;
  bgTheme: 0 | 1 | 2 | 3;
  tileTheme: 0 | 1 | 2 | 3;
  lookDown: boolean;
  enhancedFx: boolean;
  bloodMode?: 'bloody' | 'classic' | 'off';
  showRadar: boolean;
  cameraMode?: 'centered' | 'classic';
  touchPadVisible?: boolean;
  chatMessages?: ChatMessage[];
  predictedLocalPos?: { x: number; y: number; dir?: number; vx?: number; vy?: number; inAir?: number } | null;
  latestLocalUnit?: UnitSnapshot | null;
  spectateSlot?: number;
  spectateBottomFrac?: number;
  frozen?: boolean;
}

interface RailTrail {
  x: number;
  y: number;
  w: number;
  h: number;
  life: number;
  maxLife: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  kind:
    | 'dot'
    | 'shell_mg'
    | 'shell_sg'
    | 'cell_rail'
    | 'ring'
    | 'smoke'
    | 'pixel'
    | 'blood'
    | 'blood_mist'
    | 'gib'
    | 'sprite_gib'
    | 'shard'
    | 'debris'
    | 'spark'
    | 'plus'
    | 'blast_star'
    | 'land_wave'
    | 'air_ring';
  bounced?: boolean;
  bouncesLeft?: number;
  gibType?: number;
  spriteIdx?: number;
  imgKey?: string;
  nonBloody?: boolean;
  settled?: boolean;
  rot?: number;
  vrot?: number;
}

interface MuzzleFlash {
  owner: number;
  x: number;
  y: number;
  dir: number;
  weapon: number;
  life: number;
  maxLife: number;
}

interface RailRing {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  delay: number;
}

interface ScorchMark {
  x: number;
  y: number;
  rx: number;
  ry: number;
  slopeAngle: number;
  life: number;
  maxLife: number;
  snapped?: boolean;
}

interface SpawnBeam {
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

interface DynamicLight {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  life: number;
  maxLife: number;
}

interface AmbientMote {
  nx: number; // normalized 0..1 screen space
  ny: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  variant: number; // 0 = primary (snow/bubble), 1 = secondary (ember/dust)
}

interface BloodAnim {
  x: number;
  y: number;
  dir: number; // 1 = right, -1 = left
  kind: 'spray' | 'burst';
  age: number;
  dur: number;
  scale: number;
  rot: number;
}

interface BloodStain {
  x: number;
  y: number;
  rx: number;
  ry: number;
  slopeAngle: number;
  life: number;
  maxLife: number;
  seed: number;
  toxic?: boolean;
}

interface WallBloodSplatter {
  x: number;
  y: number;
  tx: number;
  ty: number;
  scale: number;
  rot: number;
  variant: number;
  dripLen: number;
  maxDripLen: number;
  dripSpeed: number;
  life: number;
  maxLife: number;
  seed: number;
  toxic?: boolean;
}

interface CorpseTrack {
  diedAtMs: number;
  landedAtMs: number | null;
  lastX: number;
  lastY: number;
  skinOffset: number;
  gibbed: boolean;
  puddleSeed: number;
  dissolveBurstSpawned: boolean;
  lastPuffMs: number;
  lastDripMs: number;
}

interface DamageFloat {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  big: boolean;
}

interface WeaponSpringState {
  kickX: number;
  kickVx: number;
  kickY: number;
  kickVy: number;
  rot: number;
  rotV: number;
  stiffness: number;
  damping: number;
  rotStiffness: number;
  rotDamping: number;
  swayPhase: number;
  swayAmp: number;
  airTilt: number;
}

interface ElectroDeath {
  life: number;
  maxLife: number;
  dir: number;
  skinOffset: number;
  weapon: number;
  smokeSpawned: boolean;
}

interface ExplosionAnim {
  x: number;
  y: number;
  age: number;
  dur: number;
  size: number;
  rot: number;
}

export class GameRenderer {
  readonly assets: ClientAssets;
  readonly font: BitmapFont;

  private pack: SpritePack;
  camX = 0;
  camY = 0;
  private camAnchorX = 0;
  private camInitialized = false;
  private lastCamSlot = -99;
  private lastCamAlive = 0;

  // Client-side 60fps Juice & Radar Cache
  private particles: Particle[] = [];
  private bloodStains: BloodStain[] = [];
  private bloodAnims: BloodAnim[] = [];
  private explosionAnims: ExplosionAnim[] = [];
  private clawSlashAnims: { x: number; y: number; dir: number; age: number; dur: number; scale: number; flipY: boolean }[] = [];
  private toxicBloodCache = new Map<string, HTMLCanvasElement>();
  private glowStamps = new Map<string, HTMLCanvasElement>();
  private xrayFlashCache = new Map<string, HTMLCanvasElement>();
  private wallSplatters: WallBloodSplatter[] = [];
  private wallSplatterDecals: HTMLCanvasElement[] | null = null;
  private wallSplatterDecalsToxic: HTMLCanvasElement[] | null = null;
  private dynamicLights: DynamicLight[] = [];
  private ambientMotes: AmbientMote[] = [];
  private lastTileTheme = 0;
  private lastBgTheme = 0;
  private fxBudget = 1;
  private camKickX = 0;
  private camKickY = 0;
  private microZoom = 0;
  private localHurtBlood = 0;
  private scorchMarks: ScorchMark[] = [];
  private muzzleFlashes: MuzzleFlash[] = [];
  private railRings: RailRing[] = [];
  private spawnBeams: SpawnBeam[] = [];
  private dmgFloats: DamageFloat[] = [];
  private railTrails: RailTrail[] = [];
  private hitFlashTimers = new Map<number, number>();
  private recoilOffsets = new Map<number, number>();
  private weaponSprings = new Map<number, WeaponSpringState>();
  private electroDeaths = new Map<number, ElectroDeath>();
  private corpseTracks = new Map<number, CorpseTrack>();
  private bleedTimers = new Map<number, number>();
  private burnFxTimers = new Map<number, number>();
  private bloodySteps = new Map<number, number>();
  private lastStepX = new Map<number, number>();
  private prevUnitVx = new Map<number, number>();
  private mgSmokeCounter = 0;
  private shakeMag = 0;
  private damageFlash = 0;
  private hitmarkerTimer = 0;
  private hitmarkerKill = false;
  private lastFxFrameMs = performance.now();
  private simNowMs = performance.now();
  private radarCacheLevel: LevelData | null = null;
  private radarCacheCanvas: HTMLCanvasElement | null = null;
  private previewCache = new Map<string, HTMLCanvasElement>();
  private kfWeaponIcons = new Map<number, HTMLCanvasElement>();
  private fragSprite: HTMLCanvasElement | null = null;
  private grenadeRot = new Map<number, number>();
  private grenadeThrowTimers = new Map<number, number>();
  private zombieSlashTimers = new Map<number, number>();
  private tauntSeenMs = new Map<string, number>();
  private tauntArmCancelled = new Set<string>();
  private armBusyUntilMs = new Map<number, number>();
  private lastRenderedWeapon = new Map<number, number>();
  private youTagLife = 0;
  private youTagMax = 4.2;
  private youTagPending = true;
  private youTagLastRound = -1;
  private youTagLastAlive = -1;

  constructor(assets: ClientAssets) {
    this.assets = assets;
    this.pack = assets.hd;
    this.font = new BitmapFont(assets.data.fontGlyphs, assets.hd.fontImage, assets.hd.scale);
  }

  setHdMode(hd: boolean): void {
    this.pack = hd ? this.assets.hd : this.assets.classic;
    this.font.setPack(this.pack.fontImage, this.pack.scale);
  }

  getPack(): SpritePack {
    return this.pack;
  }

  resetCamera(): void {
    this.camInitialized = false;
    this.camAnchorX = 0;
    this.lastCamSlot = -99;
    this.lastCamAlive = 0;
    this.particles = [];
    this.bloodStains = [];
    this.bloodAnims = [];
    this.explosionAnims = [];
    this.clawSlashAnims = [];
    this.wallSplatters = [];
    this.dynamicLights = [];
    this.camKickX = 0;
    this.camKickY = 0;
    this.microZoom = 0;
    this.localHurtBlood = 0;
    this.scorchMarks = [];
    this.muzzleFlashes = [];
    this.railRings = [];
    this.spawnBeams = [];
    this.dmgFloats = [];
    this.railTrails = [];
    this.hitFlashTimers.clear();
    this.recoilOffsets.clear();
    this.weaponSprings.clear();
    this.electroDeaths.clear();
    this.corpseTracks.clear();
    this.bleedTimers.clear();
    this.burnFxTimers.clear();
    this.bloodySteps.clear();
    this.lastStepX.clear();
    this.prevUnitVx.clear();
    this.grenadeRot.clear();
    this.grenadeThrowTimers.clear();
    this.zombieSlashTimers.clear();
    this.tauntSeenMs.clear();
    this.tauntArmCancelled.clear();
    this.armBusyUntilMs.clear();
    this.lastRenderedWeapon.clear();
    this.youTagLife = 0;
    this.youTagMax = 4.2;
    this.youTagPending = true;
    this.youTagLastRound = -1;
    this.youTagLastAlive = -1;
    this.shakeMag = 0;
    this.damageFlash = 0;
    this.hitmarkerTimer = 0;
  }

  captureSnapshotTrails(snap: GameSnapshot, enabled: boolean): void {
    if (!enabled) return;
    for (const p of snap.projectiles) {
      if (p.weapon === 5) {
        this.railTrails.push({
          x: p.x - (p.w >> 1),
          y: p.y - (p.h >> 1),
          w: p.w,
          h: p.h,
          life: 0.42,
          maxLife: 0.42,
        });
        // Quake III Arena-style Railgun Spiral Energy Rings along the ionized beam!
        const ringCount = Math.max(4, Math.min(9, Math.floor(p.w / 24)));
        const startX = p.x - (p.w >> 1);
        for (let i = 0; i < ringCount; i++) {
          this.railRings.push({
            x: startX + ((i + 0.5) / ringCount) * p.w,
            y: p.y,
            life: 0.42,
            maxLife: 0.42,
            delay: i * 0.015,
          });
        }
        if (this.railRings.length > 40) {
          this.railRings.splice(0, this.railRings.length - 40);
        }
        // Ionized spark flecks along rail beam
        const steps = Math.max(4, Math.min(18, Math.floor(p.w / 14)));
        for (let i = 0; i < steps; i++) {
          this.particles.push({
            x: startX + (p.w * i) / steps,
            y: p.y + (Math.random() - 0.5) * 4,
            vx: (Math.random() - 0.5) * 1.0,
            vy: -(0.4 + Math.random() * 1.1),
            gravity: 0.02,
            size: 1.6,
            color: i % 2 === 0 ? '#ffe84d' : '#ff5533',
            life: 0.35 + Math.random() * 0.2,
            maxLife: 0.55,
            kind: 'spark',
          });
        }
      } else if (p.weapon === 3) {
        // Thick rocket smoke plume
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            x: p.x - Math.sign(p.vx) * 6 + (Math.random() - 0.5) * 4,
            y: p.y + (Math.random() - 0.5) * 4,
            vx: -Math.sign(p.vx) * (0.4 + Math.random() * 0.8),
            vy: -(0.3 + Math.random() * 0.6),
            gravity: -0.015,
            size: 3.2 + Math.random() * 2.2,
            color: i === 0 ? '#ff9933' : '#94a3b8',
            life: 0.38 + Math.random() * 0.22,
            maxLife: 0.6,
            kind: 'dot',
          });
        }
      }
    }
  }

  private getWeaponSpring(unitId: number): WeaponSpringState {
    let s = this.weaponSprings.get(unitId);
    if (!s) {
      s = {
        kickX: 0,
        kickVx: 0,
        kickY: 0,
        kickVy: 0,
        rot: 0,
        rotV: 0,
        stiffness: 220,
        damping: 20,
        rotStiffness: 180,
        rotDamping: 18,
        swayPhase: unitId * 1.1,
        swayAmp: 0,
        airTilt: 0,
      };
      this.weaponSprings.set(unitId, s);
    }
    return s;
  }

  private triggerWeaponRecoil(unitId: number, weapon: number): void {
    const s = this.getWeaponSpring(unitId);
    if (weapon === 0) {
      // Chainsaw / Melee: grounded steady motor lunge (natural mechanical weight, zero frantic arm jitter!)
      s.kickX = Math.min(1.1, s.kickX + 0.42);
      s.kickVx = 3.2;
      s.rot = Math.max(-0.07, s.rot - 0.018);
      s.stiffness = 140;
      s.damping = 22;
      s.rotStiffness = 150;
      s.rotDamping = 22;
    } else if (weapon === 1) {
      // Machinegun: snappy rapid chatter back-and-forth + tight vertical tremor
      s.kickX = Math.max(-3.0, s.kickX - 1.75);
      s.kickVx = -16;
      s.kickY = (Math.random() - 0.5) * 1.4;
      s.kickVy = (Math.random() - 0.5) * 12;
      s.rot = Math.max(-0.105, s.rot - 0.042);
      s.rotV = -0.65;
      s.stiffness = 380;
      s.damping = 27;
      s.rotStiffness = 340;
      s.rotDamping = 24;
    } else if (weapon === 2) {
      // Shotgun: heavy punch back + crisp ~-12.3 deg muzzle climb + smooth weighty recovery
      s.kickX = -4.5;
      s.kickVx = -30;
      s.kickY = -1.0;
      s.kickVy = -9;
      s.rot = -0.215;
      s.rotV = -1.65;
      s.stiffness = 155;
      s.damping = 16.5;
      s.rotStiffness = 135;
      s.rotDamping = 14.5;
    } else if (weapon === 3) {
      // Rocket Launcher: massive tube kickback + heavy ~-14 deg lift + slow weighted settle
      s.kickX = -5.4;
      s.kickVx = -34;
      s.kickY = -1.3;
      s.kickVy = -11;
      s.rot = -0.245;
      s.rotV = -1.95;
      s.stiffness = 115;
      s.damping = 14.5;
      s.rotStiffness = 105;
      s.rotDamping = 13.0;
    } else if (weapon === 4) {
      // Plasma Gun: rapid ionized pulse kick + tight vertical vibration
      s.kickX = Math.max(-3.4, s.kickX - 2.1);
      s.kickVx = -20;
      s.kickY = (Math.random() - 0.5) * 1.5;
      s.kickVy = (Math.random() - 0.5) * 14;
      s.rot = Math.max(-0.1, s.rot - 0.038);
      s.rotV = -0.55;
      s.stiffness = 360;
      s.damping = 26;
      s.rotStiffness = 320;
      s.rotDamping = 24;
    } else if (weapon === 5) {
      // Railgun: razor-sharp electromagnetic kick + crisp upward snap + deliberate heavy recovery
      s.kickX = -5.8;
      s.kickVx = -44;
      s.kickY = -0.9;
      s.kickVy = -10;
      s.rot = -0.195;
      s.rotV = -2.2;
      s.stiffness = 130;
      s.damping = 17.5;
      s.rotStiffness = 120;
      s.rotDamping = 16.0;
    }
  }

  ingestFxEvents(
    events: CombatFxEvent[],
    mySlot: number,
    enabled: boolean,
    bloodMode: 'bloody' | 'classic' | 'off' = 'bloody',
    snap?: GameSnapshot
  ): void {
    if (!events || events.length === 0) return;
    if (!enabled) {
      // Even with Enhanced FX off, still drive crisp Zombie Claw Slash visuals in Infection Mode!
      for (const ev of events) {
        if (ev.kind === 'fire') {
          this.armBusyUntilMs.set(ev.owner, this.simNowMs + 420);
        } else if (ev.kind === 'grenade_throw') {
          this.armBusyUntilMs.set(ev.owner, this.simNowMs + 450);
        } else if (ev.kind === 'pickup' && ((ev.itemType >= 3 && ev.itemType <= 6) || ev.itemType === 10)) {
          this.armBusyUntilMs.set(ev.unitId, this.simNowMs + 320);
        }
        if (ev.kind === 'fire' && ev.weapon === 0 && snap?.mode === 10 && snap.units[ev.owner]?.infected) {
          const dirSign = ev.dir === 1 ? 1 : -1;
          this.zombieSlashTimers.set(ev.owner, 0.36);
          this.clawSlashAnims.push({
            x: ev.x + dirSign * 4,
            y: ev.y - 3,
            dir: dirSign,
            age: 0,
            dur: 0.28,
            scale: snap.units[ev.owner]?.isAlphaMutant ? 1.15 : 0.98,
            flipY: ((Math.floor(this.simNowMs / 380) + ev.owner) & 1) === 1,
          });
          if (this.clawSlashAnims.length > 24) this.clawSlashAnims.shift();
        }
      }
      return;
    }
    for (const ev of events) {
      // Track upper-body combat busy state BEFORE off-screen culling so taunt arm waves always cancel cleanly!
      if (ev.kind === 'fire') {
        this.armBusyUntilMs.set(ev.owner, this.simNowMs + 420);
      } else if (ev.kind === 'grenade_throw') {
        this.armBusyUntilMs.set(ev.owner, this.simNowMs + 450);
      } else if (ev.kind === 'pickup' && ((ev.itemType >= 3 && ev.itemType <= 6) || ev.itemType === 10)) {
        this.armBusyUntilMs.set(ev.unitId, this.simNowMs + 320);
      }
      // Off-screen FX culling: skip spawning invisible transient particles far outside the camera in 24-32P chaos!
      if (
        (ev.kind === 'fire' && ev.owner !== mySlot && !this.isNearCamera(ev.x, ev.y, 130)) ||
        (ev.kind === 'hit' && ev.attacker !== mySlot && ev.victim !== mySlot && !ev.killed && !this.isNearCamera(ev.x, ev.y, 130)) ||
        ((ev.kind === 'jump' || ev.kind === 'land' || ev.kind === 'grenade_bounce') && !this.isNearCamera(ev.x, ev.y, 120)) ||
        ((ev.kind === 'impact' || ev.kind === 'grenade_explode') && !this.isNearCamera(ev.x, ev.y, 165))
      ) {
        continue;
      }
      if (ev.kind === 'fire') {
        const dirSign = ev.dir === 1 ? 1 : -1;

        // 1. 60fps Per-Weapon Spring Recoil (independent weapon+arm kickback, vertical jolt & muzzle climb!)
        this.triggerWeaponRecoil(ev.owner, ev.weapon);
        // Subtle whole-body shoulder absorption on heavy shots so the fighter feels planted with real mass
        const bodyKick =
          ev.weapon === 5 ? 1.5 : ev.weapon === 3 ? 1.4 : ev.weapon === 2 ? 1.1 : ev.weapon === 4 ? 0.45 : ev.weapon === 1 ? 0.25 : 0;
        if (bodyKick > 0) {
          this.recoilOffsets.set(ev.owner, -dirSign * bodyKick);
        }

        // 2. Hand-Inked Comic-Metal Muzzle Flash (welded directly to barrel bore!) + Muzzle Sparks
        if (ev.weapon >= 1) {
          // Keep at most 1 live flash per owner so rapid fire always snaps cleanly to the latest shot
          for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
            if (this.muzzleFlashes[i].owner === ev.owner) {
              this.muzzleFlashes.splice(i, 1);
            }
          }
          this.muzzleFlashes.push({
            owner: ev.owner,
            x: ev.x,
            y: ev.y,
            dir: dirSign,
            weapon: ev.weapon,
            life: ev.weapon === 1 ? 0.065 : 0.095,
            maxLife: ev.weapon === 1 ? 0.065 : 0.095,
          });
          if (this.muzzleFlashes.length > 24) this.muzzleFlashes.shift();

          const sparkColor = ev.weapon === 4 ? '#67e8f9' : ev.weapon === 5 ? '#fde047' : '#ffe84d';
          const sparkN = ev.weapon === 2 ? 7 : ev.weapon === 1 ? 3 : 5;
          for (let i = 0; i < sparkN; i++) {
            this.particles.push({
              x: ev.x,
              y: ev.y + (Math.random() - 0.5) * 1.5,
              vx: dirSign * (2.8 + Math.random() * 4.8),
              vy: (Math.random() - 0.5) * (ev.weapon === 2 ? 3.8 : 2.2),
              gravity: 0.05,
              size: 1.6 + Math.random() * 1.4,
              color: i === 0 ? '#ffffff' : sparkColor,
              life: 0.12 + Math.random() * 0.09,
              maxLife: 0.21,
              kind: 'spark',
            });
          }
        } else {
          // 0: ZOMBIE CLAW SLASH (Infection Mode) vs CHAINSAW!
          const attackerUnit = snap?.units[ev.owner];
          const isZombieSlash = snap?.mode === 10 && !!attackerUnit?.infected;
          if (isZombieSlash) {
            this.zombieSlashTimers.set(ev.owner, 0.36);
            const flipSlash = ((Math.floor(this.simNowMs / 380) + ev.owner) & 1) === 1;
            this.clawSlashAnims.push({
              x: ev.x + dirSign * 4,
              y: ev.y - 3,
              dir: dirSign,
              age: 0,
              dur: 0.28,
              scale: attackerUnit?.isAlphaMutant ? 1.15 : 0.98,
              flipY: flipSlash,
            });
            if (this.clawSlashAnims.length > 24) this.clawSlashAnims.shift();
            // Visceral toxic-venom & blood slash droplets flying off claws (NO chainsaw sparks!)
            for (let i = 0; i < 4; i++) {
              this.particles.push({
                x: ev.x + dirSign * (3 + Math.random() * 5),
                y: ev.y - 2 + (Math.random() - 0.5) * 8,
                vx: dirSign * (1.8 + Math.random() * 2.8),
                vy: (flipSlash ? -1 : 1) * (0.6 + Math.random() * 1.4) - 0.5,
                gravity: 0.16,
                size: 1.5 + Math.random() * 0.8,
                color: i % 2 === 0 ? '#4ade80' : '#dc2626',
                life: 0.18 + Math.random() * 0.12,
                maxLife: 0.3,
                kind: 'dot',
              });
            }
          } else {
            // CHAINSAW: metallic friction sparks!
            this.zombieSlashTimers.set(ev.owner, 0.22);
            for (let i = 0; i < 3; i++) {
              this.particles.push({
                x: ev.x + dirSign * 4,
                y: ev.y + (Math.random() - 0.5) * 5,
                vx: dirSign * (1.4 + Math.random() * 2.8),
                vy: -(0.8 + Math.random() * 2.0),
                gravity: 0.14,
                size: 1.5,
                color: i === 0 ? '#ffffff' : '#facc15',
                life: 0.14 + Math.random() * 0.1,
                maxLife: 0.24,
                kind: 'spark',
              });
            }
          }
        }

        // 3. Weapon-Specific Physical Casings, Backblast, Coolant Vent & Warm Barrel Smoke!
        if (ev.weapon === 1) {
          // MG: sleek brass casing that bounces & settles on the platform deck!
          this.particles.push({
            x: ev.x - dirSign * 6,
            y: ev.y - 2,
            vx: -dirSign * (1.2 + Math.random() * 1.6),
            vy: -(2.1 + Math.random() * 1.4),
            gravity: 0.22,
            size: 2.3,
            color: '#facc15',
            life: 2.4 + Math.random() * 0.6,
            maxLife: 3.0,
            kind: 'shell_mg',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: -dirSign * (12 + Math.random() * 10),
          });
          // Delicate rising barrel smoke wisp every 2nd shot
          this.mgSmokeCounter++;
          if (this.mgSmokeCounter % 2 === 0) {
            this.particles.push({
              x: ev.x + dirSign * 3,
              y: ev.y - 1,
              vx: dirSign * 0.25 + (Math.random() - 0.5) * 0.2,
              vy: -(0.38 + Math.random() * 0.28),
              gravity: -0.009,
              size: 2.6,
              color: '#cbd5e1',
              life: 0.48,
              maxLife: 0.48,
              kind: 'smoke',
            });
          }
        } else if (ev.weapon === 2) {
          // SHOTGUN: heavy two-tone red-and-brass hull + barrel smoke puff!
          this.particles.push({
            x: ev.x - dirSign * 7,
            y: ev.y - 2,
            vx: -dirSign * (1.4 + Math.random() * 1.5),
            vy: -(2.4 + Math.random() * 1.5),
            gravity: 0.23,
            size: 2.9,
            color: '#ef4444',
            life: 2.7 + Math.random() * 0.6,
            maxLife: 3.3,
            kind: 'shell_sg',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: -dirSign * (10 + Math.random() * 8),
          });
          for (let s = 0; s < 2; s++) {
            this.particles.push({
              x: ev.x + dirSign * 4,
              y: ev.y - 1 + (Math.random() - 0.5) * 3,
              vx: dirSign * (0.45 + s * 0.3),
              vy: -(0.3 + Math.random() * 0.35),
              gravity: -0.01,
              size: 3.2 + s * 1.0,
              color: s === 0 ? '#e2e8f0' : '#94a3b8',
              life: 0.52 + Math.random() * 0.2,
              maxLife: 0.72,
              kind: 'smoke',
            });
          }
        } else if (ev.weapon === 3) {
          // ROCKET LAUNCHER: Fiery Backblast flash, billowing dark exhaust smoke & hot embers shooting OUT THE REAR tube!
          const rearX = ev.x - dirSign * 17;
          for (let b = 0; b < 8; b++) {
            this.particles.push({
              x: rearX + (Math.random() - 0.5) * 3,
              y: ev.y + (Math.random() - 0.5) * 4,
              vx: -dirSign * (2.0 + Math.random() * 3.2),
              vy: (Math.random() - 0.5) * 1.6 - 0.25,
              gravity: -0.011,
              size: b < 2 ? 4.2 : 4.8 + Math.random() * 2.5,
              color: b === 0 ? '#fde047' : b < 3 ? '#ff7b00' : b < 6 ? '#94a3b8' : '#475569',
              life: (b < 3 ? 0.22 : 0.44) + Math.random() * 0.28,
              maxLife: b < 3 ? 0.4 : 0.72,
              kind: 'smoke',
            });
          }
          for (let e = 0; e < 4; e++) {
            this.particles.push({
              x: rearX,
              y: ev.y + (Math.random() - 0.5) * 3,
              vx: -dirSign * (3.2 + Math.random() * 3.8),
              vy: (Math.random() - 0.5) * 2.4 - 0.3,
              gravity: 0.08,
              size: 1.5 + Math.random() * 1.0,
              color: e === 0 ? '#ffffff' : '#fb923c',
              life: 0.16 + Math.random() * 0.12,
              maxLife: 0.28,
              kind: 'spark',
            });
          }
          // Warm muzzle smoke forward
          this.particles.push({
            x: ev.x + dirSign * 4,
            y: ev.y - 1,
            vx: dirSign * 0.5,
            vy: -0.45,
            gravity: -0.012,
            size: 4.0,
            color: '#cbd5e1',
            life: 0.6,
            maxLife: 0.6,
            kind: 'smoke',
          });
        } else if (ev.weapon === 4) {
          // PLASMA GUN: Cyan coolant vapor + ionized micro-sparks venting from side cooling ports!
          for (let c = 0; c < 3; c++) {
            this.particles.push({
              x: ev.x - dirSign * 5,
              y: ev.y - 2,
              vx: -dirSign * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.4,
              vy: -(0.55 + Math.random() * 0.7),
              gravity: -0.012,
              size: c === 0 ? 3.0 : 2.2,
              color: c === 0 ? '#67e8f9' : '#38bdf8',
              life: 0.34 + Math.random() * 0.16,
              maxLife: 0.5,
              kind: c === 0 ? 'smoke' : 'spark',
            });
          }
        } else if (ev.weapon === 5) {
          // RAILGUN: Glowing hot ejected Energy Cell + rising white heat-smoke wisps!
          this.particles.push({
            x: ev.x - dirSign * 7,
            y: ev.y - 2,
            vx: -dirSign * (1.3 + Math.random() * 1.4),
            vy: -(2.3 + Math.random() * 1.4),
            gravity: 0.21,
            size: 3.1,
            color: '#f97316',
            life: 2.8 + Math.random() * 0.6,
            maxLife: 3.4,
            kind: 'cell_rail',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: -dirSign * (11 + Math.random() * 7),
          });
          for (let s = 0; s < 3; s++) {
            this.particles.push({
              x: ev.x + dirSign * (2 + s * 3),
              y: ev.y - 1,
              vx: dirSign * 0.35 + (Math.random() - 0.5) * 0.3,
              vy: -(0.45 + Math.random() * 0.4),
              gravity: -0.014,
              size: 3.0 + s * 0.7,
              color: s === 0 ? '#fef08a' : '#e2e8f0',
              life: 0.55 + Math.random() * 0.25,
              maxLife: 0.8,
              kind: 'smoke',
            });
          }
        }

        // Subtle recoil screen shake + Dynamic Combat Muzzle Light!
        const lCol: [number, number, number] =
          ev.weapon === 4 ? [56, 189, 248] : ev.weapon === 5 ? [255, 68, 56] : [255, 168, 52];
        this.pushDynamicLight(
          ev.x + dirSign * 4,
          ev.y,
          ev.weapon === 3 || ev.weapon === 5 ? 64 : ev.weapon === 2 ? 52 : 38,
          lCol[0],
          lCol[1],
          lCol[2],
          ev.weapon === 3 || ev.weapon === 5 ? 0.42 : 0.28,
          0.14
        );
        if (ev.owner === mySlot) {
          if (ev.weapon === 2) this.shakeMag = Math.max(this.shakeMag, 2.5);
          else if (ev.weapon === 3) this.shakeMag = Math.max(this.shakeMag, 4.0);
          else if (ev.weapon === 5) this.shakeMag = Math.max(this.shakeMag, 4.5);
          else if (ev.weapon === 1) this.shakeMag = Math.max(this.shakeMag, 0.9);
        }
      } else if (ev.kind === 'hit') {
        // Floating comic damage number
        if (ev.damage > 0) {
          this.dmgFloats.push({
            x: ev.x + (Math.random() - 0.5) * 10,
            y: ev.y - 8,
            vy: -24,
            text: ev.killed ? `-${ev.damage}!` : `-${ev.damage}`,
            color: ev.killed ? '#ff3b30' : ev.damage >= 35 ? '#ffe84d' : '#ffffff',
            life: 0.72,
            maxLife: 0.72,
            big: ev.killed || ev.damage >= 35,
          });
        }
        // Impact sparks / plasma / explosion particles
        const sparkCount = ev.weapon === 3 || ev.weapon === 6 ? 14 : ev.weapon === 4 ? 10 : ev.killed ? 7 : 4;
        for (let i = 0; i < sparkCount; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.4 + Math.random() * (ev.killed ? 4.8 : 3.2);
          const col =
            ev.weapon === 4
              ? i % 2 === 0
                ? '#38bdf8'
                : '#e0f2fe'
              : ev.weapon === 3 || ev.weapon === 6
                ? i % 2 === 0
                  ? '#ff6b00'
                  : '#ffe84d'
                : i % 2 === 0
                  ? '#ffe84d'
                  : '#ff9500';
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 1.1,
            gravity: 0.14,
            size: ev.killed ? 2.4 : 1.8,
            color: col,
            life: 0.24 + Math.random() * 0.22,
            maxLife: 0.46,
            kind: 'dot',
          });
        }
        // Weapon-specific directional vivid comic blood & gore physics (#f80000 / #c80000 / #880000)!
        if (bloodMode !== 'off') {
          const isExtra = bloodMode === 'bloody';
          const scale = isExtra ? 1.45 : 0.48;
          const hitDir = ev.dir && ev.dir !== 0 ? Math.sign(ev.dir) : 1;
          const bloodPalette = ['#f80000', '#f80000', '#e00000', '#c80000', '#980000'];

          // Trigger visceral comic crimson screen-edge pulse when LOCAL player takes damage!
          if (ev.victim === mySlot && ev.damage > 0) {
            const dmgBoost = Math.min(1, (ev.damage / 42) * (isExtra ? 1.15 : 0.65));
            this.localHurtBlood = Math.min(1, Math.max(this.localHurtBlood, dmgBoost));
            // Subtle directional camera kick on taking heavy damage
            if (ev.damage >= 20) {
              this.camKickX += hitDir * Math.min(5.5, ev.damage * 0.08);
            }
          }
          // Zero-freeze Impact Punch on LOCAL heavy kills (directional camera kick + subtle micro-zoom + kill flash!)
          if (ev.killed && ev.attacker === mySlot) {
            const isHeavy = ev.weapon === 0 || ev.weapon === 2 || ev.weapon === 3 || ev.weapon === 5 || ev.weapon === 6;
            if (isHeavy) {
              const isPointBlankSg = ev.weapon === 2 && ev.damage >= 40;
              this.camKickX += hitDir * (ev.weapon === 3 || ev.weapon === 6 ? 6.5 : isPointBlankSg ? 5.6 : 4.2);
              this.camKickY -= 1.8;
              this.microZoom = Math.min(0.032, Math.max(this.microZoom, ev.weapon === 3 || ev.weapon === 6 || isPointBlankSg ? 0.026 : 0.02));
              this.pushDynamicLight(ev.x, ev.y, 76, 255, 215, 75, 0.58, 0.16);
            }
          }
          // Metal Slug 2-Frame X-Ray Electrocution Death on Plasma (4) & Railgun (5) Kills!
          if (ev.killed && (ev.weapon === 4 || ev.weapon === 5)) {
            this.electroDeaths.set(ev.victim, {
              life: 0.37,
              maxLife: 0.37,
              dir: hitDir >= 0 ? 1 : -1,
              skinOffset: ev.victimSkin ?? 110,
              weapon: ev.weapon,
              smokeSpawned: false,
            });
            this.pushDynamicLight(
              ev.x,
              ev.y - 14,
              78,
              ev.weapon === 5 ? 150 : 75,
              238,
              255,
              0.78,
              0.36
            );
            for (let s = 0; s < 10; s++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 2.0 + Math.random() * 3.8;
              this.particles.push({
                x: ev.x + (Math.random() - 0.5) * 10,
                y: ev.y - 14 + (Math.random() - 0.5) * 18,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 0.8,
                gravity: 0.08,
                size: 1.5 + Math.random() * 1.2,
                color: s % 3 === 0 ? '#ffffff' : ev.weapon === 5 && s % 3 === 1 ? '#fde047' : '#38bdf8',
                life: 0.22 + Math.random() * 0.16,
                maxLife: 0.38,
                kind: 'spark',
              });
            }
          }

          // Real Hand-Painted 1:1 Severed Body Parts & Gear Gibs (Soldier Boot/Helmet/Backpack/Ribs + Mutant Goggled Helmet/Carrot Nose!)
          if (ev.killed) {
            const isSoldierVictim = (ev.victimSkin ?? 110) > 0;
            const isHeavyGibKill =
              isExtra && (ev.weapon === 0 || ev.weapon === 2 || ev.weapon === 3 || ev.weapon === 5 || ev.weapon === 6);
            type GibChoice = { spriteIdx?: number; imgKey?: string; nonBloody?: boolean; bouncy?: boolean };
            if (isHeavyGibKill) {
              const pool: GibChoice[] = isSoldierVictim
                ? [
                    { spriteIdx: 88 },
                    { spriteIdx: 96 },
                    { imgKey: 'gib_soldier_boot' },
                    { imgKey: 'gib_soldier_helmet', nonBloody: true },
                    { imgKey: 'gib_soldier_backpack', nonBloody: true },
                    { imgKey: 'gib_soldier_ribs' },
                  ]
                : [
                    { spriteIdx: 18 },
                    { spriteIdx: 22 },
                    { spriteIdx: 25 },
                    { imgKey: 'gib_mutant_helmet', nonBloody: true },
                    { imgKey: 'gib_mutant_carrot', nonBloody: true, bouncy: true },
                    { imgKey: 'gib_mutant_bandolier', nonBloody: true },
                    { imgKey: 'gib_mutant_ribs' },
                  ];
              // Fisher-Yates shuffle so every heavy kill spawns a fresh non-repeating mix!
              for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i];
                pool[i] = pool[j];
                pool[j] = tmp;
              }
              const limbCount =
                this.fxBudget < 0.7
                  ? 2
                  : ev.weapon === 3 || ev.weapon === 6 || (ev.weapon === 2 && ev.damage >= 40)
                    ? 4
                    : ev.weapon === 2 && ev.damage < 22
                      ? 1
                      : 3;
              for (let lb = 0; lb < Math.min(limbCount, pool.length); lb++) {
                const pick = pool[lb];
                const spreadDir = lb === 0 ? hitDir : lb === 1 ? -hitDir : (Math.random() < 0.5 ? 1 : -1);
                this.particles.push({
                  x: ev.x + (Math.random() - 0.5) * 8,
                  y: ev.y - (lb === 0 ? 10 : 4) + (Math.random() - 0.5) * 6,
                  vx: spreadDir * (1.8 + Math.random() * 2.9) + hitDir * 0.9,
                  vy: -(3.2 + Math.random() * (pick.bouncy ? 3.4 : 2.8)),
                  gravity: pick.bouncy ? 0.2 : 0.22,
                  size: 1.0,
                  color: '#f80000',
                  life: 3.4 + Math.random() * 1.1,
                  maxLife: 4.5,
                  kind: 'sprite_gib',
                  spriteIdx: pick.spriteIdx,
                  imgKey: pick.imgKey,
                  nonBloody: pick.nonBloody,
                  bounced: false,
                  bouncesLeft: pick.bouncy ? 3 : 2,
                  settled: false,
                  rot: (Math.random() - 0.5) * 1.2,
                  vrot: spreadDir * (pick.bouncy ? 11 + Math.random() * 10 : 7 + Math.random() * 8),
                });
              }
            } else if (Math.random() < 0.58) {
              // Iconic non-bloody gear pop-off on standard kills (Helmet / Backpack / Rolling Carrot Nose!)
              const gearPool: GibChoice[] = isSoldierVictim
                ? [
                    { imgKey: 'gib_soldier_helmet', nonBloody: true },
                    { imgKey: 'gib_soldier_backpack', nonBloody: true },
                  ]
                : [
                    { imgKey: 'gib_mutant_helmet', nonBloody: true },
                    { imgKey: 'gib_mutant_carrot', nonBloody: true, bouncy: true },
                    { imgKey: 'gib_mutant_bandolier', nonBloody: true },
                  ];
              const pick = gearPool[Math.floor(Math.random() * gearPool.length)];
              const spreadDir = Math.random() < 0.65 ? hitDir : -hitDir;
              this.particles.push({
                x: ev.x + (Math.random() - 0.5) * 6,
                y: ev.y - 12,
                vx: spreadDir * (1.5 + Math.random() * 2.2),
                vy: -(3.0 + Math.random() * 2.2),
                gravity: pick.bouncy ? 0.2 : 0.22,
                size: 1.0,
                color: '#ffffff',
                life: 3.2 + Math.random() * 0.9,
                maxLife: 4.1,
                kind: 'sprite_gib',
                imgKey: pick.imgKey,
                nonBloody: true,
                bounced: false,
                bouncesLeft: pick.bouncy ? 3 : 2,
                settled: false,
                rot: (Math.random() - 0.5) * 0.9,
                vrot: spreadDir * (pick.bouncy ? 12 + Math.random() * 8 : 6 + Math.random() * 7),
              });
            }
          }

          const pushDrop = (vx: number, vy: number, size: number, life: number, ox = 0, oy = 0) => {
            this.particles.push({
              x: ev.x + ox,
              y: ev.y + oy,
              vx,
              vy,
              gravity: 0.21,
              size,
              color: bloodPalette[Math.floor(Math.random() * bloodPalette.length)],
              life,
              maxLife: life,
              kind: 'blood',
            });
          };

          const pushBloodAnim = (kind: 'spray' | 'burst', scaleMul: number, dur: number, ox = 0, oy = 0) => {
            this.bloodAnims.push({
              x: ev.x + ox,
              y: ev.y + oy,
              dir: hitDir >= 0 ? 1 : -1,
              kind,
              age: 0,
              dur: isExtra ? dur * 1.24 : dur,
              scale: scaleMul * (isExtra ? 1.44 : 0.92),
              rot: kind === 'burst' ? (Math.random() - 0.5) * 1.4 : (Math.random() - 0.5) * 0.36,
            });
            if (this.bloodAnims.length > 48) this.bloodAnims.shift();
          };

          const pushGibs = (n: number, power = 1) => {
            if (!isExtra) return;
            const total = Math.max(1, Math.round(n * 1.35 * this.fxBudget));
            for (let g = 0; g < total; g++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = (2.1 + Math.random() * 4.4) * power;
              this.particles.push({
                x: ev.x + (Math.random() - 0.5) * 8,
                y: ev.y + (Math.random() - 0.5) * 8,
                vx: Math.cos(ang) * spd + hitDir * 1.45,
                vy: -(2.3 + Math.random() * 3.8) * power,
                gravity: 0.23,
                size: 5.0 + Math.random() * 3.4,
                color: g % 2 === 0 ? '#f80000' : '#b80000',
                life: 1.55 + Math.random() * 0.85,
                maxLife: 2.4,
                kind: 'gib',
                bounced: false,
                bouncesLeft: 2,
                gibType: g % 3, // 0 = chunky gore, 1 = bone-tipped comic meat, 2 = crimson rib/chunk
              });
            }
          };

          if (ev.weapon === 0) {
            // CHAINSAW: violent double directional arterial PNG spray + heavy crimson shower!
            pushBloodAnim('spray', ev.killed ? 1.22 : 0.96, 0.24, hitDir * 5, -2);
            if (ev.killed) {
              pushBloodAnim('burst', 1.25, 0.32, 0, -2);
              if (isExtra) pushBloodAnim('spray', 0.95, 0.22, -hitDir * 4, -5);
            }
            const n = Math.max(4, Math.round((ev.killed ? 24 : 13) * scale));
            for (let i = 0; i < n; i++) {
              const backSpray = isExtra && i % 3 === 0;
              pushDrop(
                backSpray
                  ? -hitDir * (1.4 + Math.random() * 3.5)
                  : hitDir * (1.7 + Math.random() * 4.8) + (Math.random() - 0.5) * 2.0,
                -(2.2 + Math.random() * 4.6),
                (ev.killed ? 2.9 : 2.3) + Math.random() * 1.7,
                0.52 + Math.random() * 0.48,
                (Math.random() - 0.5) * 6,
                (Math.random() - 0.5) * 8
              );
            }
            if (isExtra && !ev.killed) pushGibs(2, 0.85);
            if (ev.killed) pushGibs(6, 1.2);
          } else if (ev.weapon === 1) {
            // MACHINEGUN: snappy exit-wound directional PNG blood spurt!
            pushBloodAnim('spray', ev.killed ? 1.08 : 0.78, 0.22, hitDir * 6, -1);
            if (ev.killed) pushBloodAnim('burst', 0.98, 0.28, 0, -1);
            const n = Math.max(3, Math.round((ev.killed ? 16 : 7) * scale));
            for (let i = 0; i < n; i++) {
              pushDrop(
                hitDir * (2.2 + Math.random() * 5.0),
                (Math.random() - 0.5) * 3.0 - 1.1,
                (ev.killed ? 2.6 : 2.0) + Math.random() * 1.4,
                0.46 + Math.random() * 0.4,
                hitDir * 3,
                (Math.random() - 0.5) * 6
              );
            }
            if (ev.killed) pushGibs(4, 0.95);
          } else if (ev.weapon === 2) {
            // SHOTGUN: heavy close-range directional buckshot blood cone PNG + double burst on kill!
            pushBloodAnim('spray', ev.killed ? 1.32 : 1.08, 0.26, hitDir * 7, -1);
            if (ev.killed) {
              pushBloodAnim('burst', 1.28, 0.32, 0, -2);
              if (isExtra) pushBloodAnim('spray', 1.05, 0.24, hitDir * 12, -5);
            }
            const n = Math.max(6, Math.round((ev.killed ? 28 : 15) * scale));
            for (let i = 0; i < n; i++) {
              pushDrop(
                hitDir * (2.8 + Math.random() * 6.2),
                (Math.random() - 0.5) * 4.8 - 1.6,
                (ev.killed ? 3.0 : 2.4) + Math.random() * 1.8,
                0.52 + Math.random() * 0.48,
                hitDir * 2,
                (Math.random() - 0.5) * 9
              );
            }
            if (ev.killed) pushGibs(7, 1.25);
          } else if (ev.weapon === 3 || ev.weapon === 6) {
            // ROCKET / FRAG GRENADE: massive radial explosion PNG blood burst + flying comic meat gibs!
            pushBloodAnim('burst', ev.killed ? 1.46 : 1.12, 0.34, 0, -2);
            if (ev.killed) {
              pushBloodAnim('spray', 1.22, 0.26, hitDir * 6, -3);
              if (isExtra) pushBloodAnim('burst', 1.15, 0.3, (Math.random() - 0.5) * 10, -8);
            }
            const n = Math.max(7, Math.round((ev.killed ? 34 : 16) * scale));
            for (let i = 0; i < n; i++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 2.2 + Math.random() * (ev.killed ? 6.6 : 4.6);
              pushDrop(
                Math.cos(ang) * spd,
                Math.sin(ang) * spd - 2.8,
                (ev.killed ? 3.2 : 2.5) + Math.random() * 1.8,
                0.56 + Math.random() * 0.5,
                (Math.random() - 0.5) * 9,
                (Math.random() - 0.5) * 9
              );
            }
            if (ev.killed) pushGibs(9, 1.38);
          } else if (ev.weapon === 4) {
            // PLASMA: searing ionized crimson blood spray PNG!
            pushBloodAnim('spray', ev.killed ? 1.12 : 0.86, 0.23, hitDir * 5, -1);
            if (ev.killed) pushBloodAnim('burst', 1.1, 0.3, 0, -1);
            const n = Math.max(4, Math.round((ev.killed ? 18 : 9) * scale));
            for (let i = 0; i < n; i++) {
              pushDrop(
                hitDir * (1.8 + Math.random() * 4.4) + (Math.random() - 0.5) * 2.0,
                (Math.random() - 0.5) * 3.4 - 1.3,
                2.2 + Math.random() * 1.5,
                0.46 + Math.random() * 0.4,
                0,
                (Math.random() - 0.5) * 6
              );
            }
            if (ev.killed) pushGibs(5, 1.05);
          } else {
            // RAILGUN (5): hyper-velocity piercing arterial exit jet PNG + radial burst!
            pushBloodAnim('spray', ev.killed ? 1.42 : 1.16, 0.26, hitDir * 9, -1);
            if (ev.killed) {
              pushBloodAnim('burst', 1.34, 0.32, 0, -2);
              if (isExtra) pushBloodAnim('spray', 1.12, 0.24, hitDir * 15, -4);
            }
            const n = Math.max(6, Math.round((ev.killed ? 28 : 14) * scale));
            for (let i = 0; i < n; i++) {
              const jet = i < n * 0.72;
              pushDrop(
                jet ? hitDir * (4.6 + Math.random() * 6.8) : (Math.random() - 0.5) * 4.4,
                jet ? (Math.random() - 0.5) * 2.4 - 0.8 : -(1.9 + Math.random() * 3.4),
                (ev.killed ? 3.1 : 2.5) + Math.random() * 1.7,
                0.54 + Math.random() * 0.48,
                hitDir * (jet ? 5 : 0),
                (Math.random() - 0.5) * 6
              );
            }
            if (ev.killed) pushGibs(7, 1.28);
          }
        }
        // Shockwave ring + Broken Comic Armor/Helmet Shards on Heavy Kills!
        if (ev.killed || ev.weapon === 3 || ev.weapon === 5 || ev.weapon === 6) {
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 6,
            color: ev.weapon === 3 || ev.weapon === 6 ? '#ff8800' : '#ffe84d',
            life: 0.24,
            maxLife: 0.24,
            kind: 'ring',
          });
        }
        if (ev.killed && (ev.weapon === 0 || ev.weapon === 2 || ev.weapon === 3 || ev.weapon === 5 || ev.weapon === 6)) {
          const isSoldier = (ev.victimSkin ?? 110) > 0;
          const shardColors = isSoldier ? ['#7d8c37', '#c2a538', '#4d5c1e'] : ['#38bdf8', '#94a3b8', '#b91c1c'];
          const shardN = ev.weapon === 3 || ev.weapon === 6 ? 4 : 3;
          for (let sh = 0; sh < shardN; sh++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 3.0;
            this.particles.push({
              x: ev.x + (Math.random() - 0.5) * 6,
              y: ev.y - 2 + (Math.random() - 0.5) * 6,
              vx: Math.cos(ang) * spd,
              vy: -(2.0 + Math.random() * 2.5),
              gravity: 0.22,
              size: 2.6 + Math.random() * 1.4,
              color: shardColors[sh % shardColors.length],
              life: 1.5 + Math.random() * 0.6,
              maxLife: 2.1,
              kind: 'shard',
              bounced: false,
              settled: false,
              rot: Math.random() * 6,
              vrot: (Math.random() - 0.5) * 20,
            });
          }
        }
        if (ev.weapon === 0) {
          const isZombieBite = snap?.mode === 10 && !!snap.units[ev.attacker]?.infected;
          if (isZombieBite) {
            // SAVAGE ZOMBIE CLAW / BITE IMPACT: crimson/venom flesh splatter + camera shock (+ extra heavy tear on lethal kill!)
            const biteDir = ev.dir && ev.dir !== 0 ? Math.sign(ev.dir) : 1;
            if (ev.killed) {
              this.clawSlashAnims.push({
                x: ev.x,
                y: ev.y - 2,
                dir: biteDir,
                age: 0,
                dur: 0.3,
                scale: 1.28,
                flipY: (Math.floor(this.simNowMs / 260) & 1) === 1,
              });
              if (this.clawSlashAnims.length > 24) this.clawSlashAnims.shift();
            }
            if (ev.attacker === mySlot || ev.victim === mySlot) {
              this.shakeMag = Math.max(this.shakeMag, ev.killed ? 5.0 : 2.8);
            }
            for (let sp = 0; sp < 7; sp++) {
              this.particles.push({
                x: ev.x + (Math.random() - 0.5) * 4,
                y: ev.y + (Math.random() - 0.5) * 6,
                vx: biteDir * (1.4 + Math.random() * 3.4) + (Math.random() - 0.5) * 1.4,
                vy: -(1.2 + Math.random() * 2.6),
                gravity: 0.19,
                size: 1.9 + Math.random() * 1.1,
                color: sp % 3 === 0 ? '#4ade80' : sp % 2 === 0 ? '#ef4444' : '#991b1b',
                life: 0.26 + Math.random() * 0.18,
                maxLife: 0.44,
                kind: 'blood',
              });
            }
          } else {
            // Chainsaw impact metallic tear sparks!
            for (let sp = 0; sp < 5; sp++) {
              this.particles.push({
                x: ev.x,
                y: ev.y,
                vx: (ev.dir ?? 1) * (1.5 + Math.random() * 3.4),
                vy: -(1.2 + Math.random() * 2.5),
                gravity: 0.14,
                size: 1.8,
                color: sp % 2 === 0 ? '#ffffff' : '#facc15',
                life: 0.18 + Math.random() * 0.12,
                maxLife: 0.3,
                kind: 'spark',
              });
            }
          }
        }
        if (ev.weapon === 3) {
          // Rocket hit scorch mark + 4-frame hand-inked Metal Slug blast animation!
          this.explosionAnims.push({
            x: ev.x,
            y: ev.y - 4,
            age: 0,
            dur: 0.28,
            size: ev.killed ? 56 : 44,
            rot: (Math.random() - 0.5) * 0.8,
          });
          if (this.explosionAnims.length > 24) this.explosionAnims.shift();
          this.scorchMarks.push({
            x: ev.x,
            y: ev.y + 10,
            rx: 10 + Math.random() * 4,
            ry: 3.2,
            slopeAngle: 0,
            life: 6.5,
            maxLife: 6.5,
          });
          if (this.scorchMarks.length > 20) this.scorchMarks.shift();
        }
        // White hit-flash timer + explosive blast stagger jolt on victim sprite!
        this.hitFlashTimers.set(ev.victim, ev.weapon === 6 || ev.weapon === 3 ? 0.18 : 0.12);
        if (ev.weapon === 6 || ev.weapon === 3) {
          this.recoilOffsets.set(ev.victim, (ev.dir && ev.dir !== 0 ? Math.sign(ev.dir) : 1) * 5.8);
        }
        // Local player feedback
        if (ev.attacker === mySlot && ev.victim !== mySlot) {
          this.hitmarkerTimer = ev.killed ? 0.24 : 0.14;
          this.hitmarkerKill = ev.killed;
        }
        if (ev.victim === mySlot) {
          const isBlast = ev.weapon === 3 || ev.weapon === 6;
          this.damageFlash = Math.min(1, this.damageFlash + (isBlast ? 0.72 : 0.55));
          this.shakeMag = Math.max(this.shakeMag, ev.killed ? 8.5 : isBlast ? 6.8 : 3.5);
        } else if (ev.weapon === 3) {
          this.shakeMag = Math.max(this.shakeMag, 3.2);
        }
      } else if (ev.kind === 'jump') {
        if (ev.doubleJump) {
          // Hand-inked 2-frame Metal Slug mid-air Double-Jump wind shock ring beneath boots!
          this.particles.push({
            x: ev.x,
            y: ev.y + 1,
            vx: 0,
            vy: 0.14,
            gravity: 0,
            size: 36,
            color: '#bae6fd',
            life: 0.28,
            maxLife: 0.28,
            kind: 'air_ring',
          });
        } else {
          // Subtle compact comic takeoff dust kick beneath boots on ground jump!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 24,
            color: '#d6d3c4',
            life: 0.19,
            maxLife: 0.19,
            kind: 'land_wave',
          });
        }
        for (let i = 0; i < (ev.doubleJump ? 8 : 5); i++) {
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 10,
            y: ev.y - 1,
            vx: (Math.random() - 0.5) * 2.4,
            vy: -(0.5 + Math.random() * 1.2),
            gravity: 0.04,
            size: 2.2,
            color: ev.doubleJump ? '#7dd3fc' : '#d6e3b8',
            life: 0.25 + Math.random() * 0.12,
            maxLife: 0.37,
            kind: 'dot',
          });
        }
      } else if (ev.kind === 'land') {
        const fallPx = ev.fallPx ?? 0;
        if (fallPx >= 24) {
          const ws = this.getWeaponSpring(ev.unitId);
          const dip = Math.min(1, fallPx / 110);
          ws.kickVy += 10 + dip * 16;
          ws.rotV += 0.55 + dip * 0.9;
        }
        const isSlam = fallPx >= 124;
        const isHeavy = fallPx >= 74;
        if (isHeavy) {
          // Heavy Landing Dust Wave + Ground Shock Ellipse + Bouncing Floor Grit (Zero Fall Damage!)
          const intensity = Math.min(1, (fallPx - 70) / 90);
          // 1. Hand-inked 2-frame Metal Slug twin ground dust shockwave hugging the platform deck!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: isSlam ? 52 : 42,
            color: isSlam ? '#f4ead2' : '#d6d3c4',
            life: isSlam ? 0.34 : 0.28,
            maxLife: isSlam ? 0.34 : 0.28,
            kind: 'land_wave',
          });
          // 2. Twin sideways billowing dust clouds kicking outward left & right from boots
          const billowPairs = isSlam ? 5 : 3;
          for (let side = -1; side <= 1; side += 2) {
            for (let b = 0; b < billowPairs; b++) {
              const spd = (1.5 + b * 0.62 + Math.random() * 0.9) * (1 + intensity * 0.45);
              this.particles.push({
                x: ev.x + side * (4 + b * 2.2),
                y: ev.y - 1.5 - Math.random() * 2,
                vx: side * spd,
                vy: -(0.35 + Math.random() * (isSlam ? 1.15 : 0.75)),
                gravity: -0.012,
                size: (isSlam ? 5.2 : 4.1) + Math.random() * 2.4,
                color: b % 2 === 0 ? '#e2decb' : '#b8b29b',
                life: 0.34 + Math.random() * 0.22,
                maxLife: 0.56,
                kind: 'smoke',
              });
            }
          }
          // 3. Crisp comic dust flecks & tiny bouncing stone/metal floor grit pebbles
          const speckCount = isSlam ? 14 : 9;
          for (let i = 0; i < speckCount; i++) {
            const side = i % 2 === 0 ? 1 : -1;
            this.particles.push({
              x: ev.x + (Math.random() - 0.5) * 14,
              y: ev.y - 1,
              vx: side * (1.2 + Math.random() * (isSlam ? 3.8 : 2.5)),
              vy: -(0.8 + Math.random() * (isSlam ? 2.6 : 1.7)),
              gravity: 0.14,
              size: 1.9 + Math.random() * 1.1,
              color: i % 3 === 0 ? '#f1ecd8' : '#cbd5b1',
              life: 0.28 + Math.random() * 0.18,
              maxLife: 0.46,
              kind: 'dot',
            });
          }
          const pebbleCount = isSlam ? 6 : 3;
          for (let g = 0; g < pebbleCount; g++) {
            const side = g % 2 === 0 ? 1 : -1;
            this.particles.push({
              x: ev.x + side * (3 + Math.random() * 6),
              y: ev.y - 2,
              vx: side * (1.4 + Math.random() * (isSlam ? 3.0 : 2.1)),
              vy: -(2.1 + Math.random() * (isSlam ? 2.4 : 1.6)),
              gravity: 0.24,
              size: 1.8 + Math.random() * 1.0,
              color: g % 2 === 0 ? '#78716c' : '#a8a29e',
              life: 0.55 + Math.random() * 0.28,
              maxLife: 0.83,
              kind: 'debris',
              rot: Math.random() * Math.PI * 2,
              vrot: (Math.random() - 0.5) * 14,
            });
          }
          // 4. Subtle tactile camera thud ONLY for the local player's own heavy landing!
          if (ev.unitId === mySlot) {
            const thudShake = isSlam ? 2.5 : 1.35 + intensity * 0.65;
            this.shakeMag = Math.max(this.shakeMag, thudShake);
          }
        } else {
          if (fallPx >= 32) {
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: 0,
              vy: 0,
              gravity: 0,
              size: 28,
              color: '#d6d3c4',
              life: 0.22,
              maxLife: 0.22,
              kind: 'land_wave',
            });
          }
          for (let i = 0; i < 6; i++) {
            this.particles.push({
              x: ev.x + (Math.random() - 0.5) * 12,
              y: ev.y - 1,
              vx: (Math.random() - 0.5) * 2.8,
              vy: -(0.4 + Math.random() * 0.9),
              gravity: 0.06,
              size: 2.3,
              color: '#cbd5b1',
              life: 0.24 + Math.random() * 0.12,
              maxLife: 0.36,
              kind: 'dot',
            });
          }
        }
      } else if (ev.kind === 'pickup') {
        if (ev.itemType === 0) {
          // MEDKIT: Rising bright green comic '+' crosses + soft heal ring!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 6,
            color: '#4ade80',
            life: 0.28,
            maxLife: 0.28,
            kind: 'ring',
          });
          for (let i = 0; i < 4; i++) {
            this.particles.push({
              x: ev.x + (Math.random() - 0.5) * 16,
              y: ev.y + (Math.random() - 0.5) * 8,
              vx: (Math.random() - 0.5) * 0.35,
              vy: -(0.65 + Math.random() * 0.55),
              gravity: -0.004,
              size: 3.8 + Math.random() * 1.2,
              color: i === 0 ? '#bbf7d0' : '#22c55e',
              life: 0.65 + Math.random() * 0.25,
              maxLife: 0.9,
              kind: 'plus',
            });
          }
        } else if (ev.itemType === 1) {
          // ARMOR: Golden-blue tactical shield pulse + bright armor glint sparks!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 7,
            color: '#facc15',
            life: 0.28,
            maxLife: 0.28,
            kind: 'ring',
          });
          for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * Math.PI * 2;
            this.particles.push({
              x: ev.x + Math.cos(ang) * 4,
              y: ev.y + Math.sin(ang) * 4,
              vx: Math.cos(ang) * 2.2,
              vy: Math.sin(ang) * 2.2 - 0.6,
              gravity: 0.04,
              size: 2.0,
              color: i % 2 === 0 ? '#ffe84d' : '#38bdf8',
              life: 0.34,
              maxLife: 0.34,
              kind: 'spark',
            });
          }
        } else if (ev.itemType === 7) {
          // QUAD DAMAGE: Dramatic Quake III double cyan shockwave + electric burst!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 8,
            color: '#38bdf8',
            life: 0.36,
            maxLife: 0.36,
            kind: 'ring',
          });
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 3,
            color: '#e0f2fe',
            life: 0.26,
            maxLife: 0.26,
            kind: 'ring',
          });
          for (let i = 0; i < 14; i++) {
            const ang = (i / 14) * Math.PI * 2;
            const spd = 2.0 + Math.random() * 3.0;
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.6,
              gravity: 0.03,
              size: 2.2,
              color: i % 2 === 0 ? '#ffffff' : '#38bdf8',
              life: 0.42 + Math.random() * 0.2,
              maxLife: 0.62,
              kind: 'spark',
            });
          }
        } else if (ev.itemType === 10) {
          // DROPPED WEAPON LOOT: Snappy golden-amber collect ring + glint sparks!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 6,
            color: '#ffe84d',
            life: 0.24,
            maxLife: 0.24,
            kind: 'ring',
          });
          for (let i = 0; i < 7; i++) {
            const ang = (i / 7) * Math.PI * 2;
            this.particles.push({
              x: ev.x + Math.cos(ang) * 3,
              y: ev.y + Math.sin(ang) * 3,
              vx: Math.cos(ang) * 2.0,
              vy: Math.sin(ang) * 2.0 - 0.8,
              gravity: 0.05,
              size: 1.9,
              color: i % 2 === 0 ? '#ffffff' : '#ffe84d',
              life: 0.3,
              maxLife: 0.3,
              kind: 'spark',
            });
          }
        }
      } else if (ev.kind === 'quad_expire') {
        // QUAD DAMAGE POWER-DOWN POP: Expanding cyan discharge ring + fading electric sparks so everyone sees it end!
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 10,
          color: '#38bdf8',
          life: 0.32,
          maxLife: 0.32,
          kind: 'ring',
        });
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
          const spd = 1.4 + Math.random() * 2.4;
          this.particles.push({
            x: ev.x + Math.cos(ang) * 5,
            y: ev.y + Math.sin(ang) * 7,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.8,
            gravity: 0.04,
            size: 1.8,
            color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#38bdf8' : '#2563eb',
            life: 0.32 + Math.random() * 0.16,
            maxLife: 0.48,
            kind: 'spark',
          });
        }
        for (let s = 0; s < 3; s++) {
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 10,
            y: ev.y + (Math.random() - 0.5) * 12,
            vx: (Math.random() - 0.5) * 0.6,
            vy: -(0.6 + Math.random() * 0.6),
            gravity: -0.01,
            size: 4.0 + Math.random() * 2.0,
            color: '#93c5fd',
            life: 0.38,
            maxLife: 0.38,
            kind: 'smoke',
          });
        }
      } else if (ev.kind === 'impact') {
        const backDir = -(ev.dir && ev.dir !== 0 ? Math.sign(ev.dir) : 1);
        if (ev.weapon === 3) {
          // ROCKET WALL/FLOOR IMPACT: 4-frame comic explosion + scorch mark + flying stone/metal debris + dark blast smoke!
          this.explosionAnims.push({
            x: ev.x,
            y: ev.y,
            age: 0,
            dur: 0.3,
            size: 54,
            rot: (Math.random() - 0.5) * 1.2,
          });
          if (this.explosionAnims.length > 24) this.explosionAnims.shift();
          this.scorchMarks.push({
            x: ev.x,
            y: ev.y,
            rx: 9.5 + Math.random() * 3.5,
            ry: 7.5 + Math.random() * 2.5,
            slopeAngle: 0,
            life: 7.0,
            maxLife: 7.0,
          });
          if (this.scorchMarks.length > 20) this.scorchMarks.shift();
          for (let d = 0; d < 7; d++) {
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: backDir * (1.2 + Math.random() * 3.6) + (Math.random() - 0.5) * 2.4,
              vy: -(1.8 + Math.random() * 3.4),
              gravity: 0.23,
              size: 2.0 + Math.random() * 1.6,
              color: d % 2 === 0 ? '#57534e' : '#3f3f46',
              life: 0.8 + Math.random() * 0.45,
              maxLife: 1.25,
              kind: 'debris',
              bounced: false,
              settled: false,
              rot: Math.random() * 6,
              vrot: (Math.random() - 0.5) * 18,
            });
          }
          // Rocket explosion shockwave ring + dynamic blast light + rising dark smoke plume!
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: 0,
            vy: 0,
            gravity: 0,
            size: 8,
            color: '#ff9500',
            life: 0.26,
            maxLife: 0.26,
            kind: 'ring',
          });
          this.pushDynamicLight(ev.x, ev.y, 88, 255, 130, 32, 0.55, 0.26);
          for (let s = 0; s < 8; s++) {
            this.particles.push({
              x: ev.x + (Math.random() - 0.5) * 10,
              y: ev.y + (Math.random() - 0.5) * 10,
              vx: (Math.random() - 0.5) * 1.4,
              vy: -(0.55 + Math.random() * 1.2),
              gravity: -0.014,
              size: 5.5 + Math.random() * 3.8,
              color: s < 2 ? '#ff6b00' : s < 5 ? '#3f3f46' : '#18181b',
              life: 0.58 + Math.random() * 0.42,
              maxLife: 1.0,
              kind: 'smoke',
            });
          }
          for (let sh = 0; sh < 6; sh++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 2.4 + Math.random() * 4.4;
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 1.4,
              gravity: 0.16,
              size: 1.8 + Math.random() * 1.0,
              color: sh % 2 === 0 ? '#fef08a' : '#ff6b00',
              life: 0.28 + Math.random() * 0.22,
              maxLife: 0.5,
              kind: 'spark',
            });
          }
        } else if (ev.weapon === 4) {
          // PLASMA WALL IMPACT: Electric cyan arc sparks + blue glow flash!
          this.pushDynamicLight(ev.x, ev.y, 44, 56, 189, 248, 0.36, 0.14);
          for (let s = 0; s < 8; s++) {
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: backDir * (1.4 + Math.random() * 3.4) + (Math.random() - 0.5) * 1.8,
              vy: (Math.random() - 0.5) * 3.4,
              gravity: 0.06,
              size: 1.8,
              color: s % 2 === 0 ? '#ffffff' : '#38bdf8',
              life: 0.22 + Math.random() * 0.14,
              maxLife: 0.36,
              kind: 'spark',
            });
          }
        } else {
          // MG / SHOTGUN WALL IMPACT: Metallic ricochet sparks + theme-matched material chips (Snow vs Brick/Steel)!
          this.pushDynamicLight(ev.x, ev.y, 26, 255, 224, 110, 0.22, 0.09);
          for (let s = 0; s < 6; s++) {
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: backDir * (1.8 + Math.random() * 3.8),
              vy: (Math.random() - 0.5) * 3.2 - 0.8,
              gravity: 0.15,
              size: 1.7,
              color: s === 0 ? '#ffffff' : '#ffe84d',
              life: 0.18 + Math.random() * 0.12,
              maxLife: 0.3,
              kind: 'spark',
            });
          }
          const chipPalette =
            this.lastTileTheme === 3
              ? ['#d97706', '#4ade80', '#92400e']
              : this.lastTileTheme === 2
                ? ['#f0f9ff', '#7dd3fc', '#64748b']
                : this.lastTileTheme === 1
                  ? ['#e0f2fe', '#bae6fd', '#94a3b8']
                  : ['#a16207', '#78716c', '#d6d3d1'];
          for (let c = 0; c < 3; c++) {
            this.particles.push({
              x: ev.x,
              y: ev.y,
              vx: backDir * (1.0 + Math.random() * 2.4) + (Math.random() - 0.5) * 1.2,
              vy: -(1.2 + Math.random() * 2.0),
              gravity: 0.22,
              size: 1.8 + Math.random() * 1.1,
              color: chipPalette[c % chipPalette.length],
              life: 0.38 + Math.random() * 0.25,
              maxLife: 0.63,
              kind: 'pixel',
            });
          }
        }
      } else if (ev.kind === 'grenade_throw') {
        // Trigger 240ms custom hand-inked throwing follow-through arm animation + throw recoil & pin glint!
        this.grenadeThrowTimers.set(ev.owner, 0.24);
        this.recoilOffsets.set(ev.owner, ev.dir * 1.8);
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: -ev.dir * (0.8 + Math.random() * 1.4),
            vy: -(1.2 + Math.random() * 1.2),
            gravity: 0.18,
            size: 1.5,
            color: i === 0 ? '#facc15' : '#e2e8f0',
            life: 0.25,
            maxLife: 0.25,
            kind: 'spark',
          });
        }
      } else if (ev.kind === 'grenade_bounce') {
        // Tiny dust & metallic clink sparks right off the bounce point!
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 4,
            y: ev.y,
            vx: (Math.random() - 0.5) * 2.2,
            vy: -(0.6 + Math.random() * 1.3),
            gravity: 0.12,
            size: 1.5,
            color: i === 0 ? '#ffe84d' : '#cbd5b1',
            life: 0.22,
            maxLife: 0.22,
            kind: i === 0 ? 'spark' : 'dot',
          });
        }
      } else if (ev.kind === 'grenade_explode') {
        // Massive Comic Frag Detonation: 4-Frame Metal Slug Explosion + Dynamic Blast Glow + Double Shockwave + Shrapnel + Debris + Scorch Crater!
        this.pushDynamicLight(ev.x, ev.y, 108, 255, 138, 30, 0.65, 0.34);
        this.explosionAnims.push({
          x: ev.x,
          y: ev.y - 4,
          age: 0,
          dur: 0.34,
          size: 66,
          rot: (Math.random() - 0.5) * 0.9,
        });
        if (this.explosionAnims.length > 24) this.explosionAnims.shift();
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 11,
          color: '#ff6b00',
          life: 0.34,
          maxLife: 0.34,
          kind: 'ring',
        });
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 5,
          color: '#ffffff',
          life: 0.22,
          maxLife: 0.22,
          kind: 'ring',
        });
        // 16 blazing radial shrapnel sparks!
        for (let s = 0; s < 16; s++) {
          const ang = (s / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
          const spd = 3.0 + Math.random() * 5.0;
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 1.3,
            gravity: 0.16,
            size: 2.0 + Math.random() * 1.3,
            color: s % 3 === 0 ? '#ffffff' : s % 2 === 0 ? '#ffe84d' : '#ff6b00',
            life: 0.28 + Math.random() * 0.22,
            maxLife: 0.5,
            kind: 'spark',
          });
        }
        // 12 billowing comic fireball & dark blast smoke puffs
        for (let m = 0; m < 12; m++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.5 + Math.random() * 2.4;
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 12,
            y: ev.y + (Math.random() - 0.5) * 9,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.9,
            gravity: -0.012,
            size: m < 5 ? 7.0 + Math.random() * 3.2 : 6.0 + Math.random() * 3.8,
            color: m < 2 ? '#fef08a' : m < 6 ? '#ff5500' : m < 9 ? '#52525b' : '#27272a',
            life: 0.44 + Math.random() * 0.36,
            maxLife: 0.8,
            kind: 'smoke',
          });
        }
        // 8 bouncing stone/steel rubble debris chunks
        for (let d = 0; d < 8; d++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.6 + Math.random() * 3.8;
          this.particles.push({
            x: ev.x,
            y: ev.y - 2,
            vx: Math.cos(ang) * spd,
            vy: -(2.4 + Math.random() * 3.6),
            gravity: 0.23,
            size: 2.1 + Math.random() * 1.5,
            color: d % 2 === 0 ? '#57534e' : '#3f3f46',
            life: 0.9 + Math.random() * 0.45,
            maxLife: 1.35,
            kind: 'debris',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: (Math.random() - 0.5) * 20,
          });
        }
        // Blast scorch crater (snaps cleanly to solid platform floor!)
        this.scorchMarks.push({
          x: ev.x,
          y: ev.y + 4,
          rx: 13 + Math.random() * 4,
          ry: 3.6,
          slopeAngle: 0,
          life: 7.5,
          maxLife: 7.5,
        });
        if (this.scorchMarks.length > 20) this.scorchMarks.shift();
        // Distance-aware concussive camera shake (massive up close, crisp mid-screen, 0 far off-screen!)
        const camDist = Math.hypot(ev.x - (this.camX + 180), ev.y - (this.camY + 110));
        if (camDist < 140) this.shakeMag = Math.max(this.shakeMag, 7.2);
        else if (camDist < 280) this.shakeMag = Math.max(this.shakeMag, 4.5);
        else if (camDist < 420) this.shakeMag = Math.max(this.shakeMag, 2.0);
      } else if (ev.kind === 'outbreak') {
        // BIOHAZARD MUTATION BITE BURST: Crossed Double Claw Slash + Neon Toxic Shockwaves + Bio-Spores + Dark Acid Fog!
        this.clawSlashAnims.push({ x: ev.x, y: ev.y, dir: 1, age: 0, dur: 0.3, scale: 1.25, flipY: false });
        this.clawSlashAnims.push({ x: ev.x, y: ev.y, dir: -1, age: 0, dur: 0.3, scale: 1.25, flipY: true });
        while (this.clawSlashAnims.length > 24) this.clawSlashAnims.shift();
        this.pushDynamicLight(ev.x, ev.y, 76, 54, 235, 110, 0.62, 0.34);
        const outCamDist = Math.hypot(ev.x - (this.camX + 160), ev.y - (this.camY + 120));
        if (outCamDist < 240) this.shakeMag = Math.max(this.shakeMag, 4.6);
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 8,
          color: '#22c55e',
          life: 0.38,
          maxLife: 0.38,
          kind: 'ring',
        });
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 4,
          color: '#ef4444',
          life: 0.28,
          maxLife: 0.28,
          kind: 'ring',
        });
        for (let i = 0; i < 18; i++) {
          const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
          const spd = 2.0 + Math.random() * 4.2;
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 1.2,
            gravity: 0.16,
            size: 2.0 + Math.random() * 1.4,
            color: i % 3 === 0 ? '#86efac' : i % 2 === 0 ? '#22c55e' : '#dc2626',
            life: 0.45 + Math.random() * 0.32,
            maxLife: 0.77,
            kind: i % 3 === 1 ? 'blood' : 'dot',
          });
        }
        for (let m = 0; m < 10; m++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.4 + Math.random() * 1.8;
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 10,
            y: ev.y + (Math.random() - 0.5) * 10,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.75,
            gravity: -0.015,
            size: 6.5 + Math.random() * 3.5,
            color: m < 4 ? '#22c55e' : m < 7 ? '#15803d' : '#18181b',
            life: 0.55 + Math.random() * 0.35,
            maxLife: 0.9,
            kind: 'smoke',
          });
        }
        const camDist = Math.hypot(ev.x - (this.camX + 180), ev.y - (this.camY + 110));
        if (camDist < 180) this.shakeMag = Math.max(this.shakeMag, 6.2);
        else if (camDist < 340) this.shakeMag = Math.max(this.shakeMag, 3.2);
      } else if (ev.kind === 'cured') {
        // BIO-ANTIDOTE CURE BURST: Sparkling emerald-cyan cleanse ring + floating CURED! popup!
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 6,
          color: '#34d399',
          life: 0.3,
          maxLife: 0.3,
          kind: 'ring',
        });
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          this.particles.push({
            x: ev.x + Math.cos(ang) * 4,
            y: ev.y + Math.sin(ang) * 4,
            vx: Math.cos(ang) * 1.6,
            vy: Math.sin(ang) * 1.6 - 1.1,
            gravity: -0.02,
            size: i % 2 === 0 ? 3.2 : 2.0,
            color: i % 2 === 0 ? '#4ade80' : '#38bdf8',
            life: 0.45 + Math.random() * 0.18,
            maxLife: 0.63,
            kind: i % 2 === 0 ? 'plus' : 'spark',
          });
        }
        this.dmgFloats.push({
          x: ev.x,
          y: ev.y - 12,
          vy: -22,
          text: 'CURED!',
          color: '#4ade80',
          life: 0.9,
          maxLife: 0.9,
          big: true,
        });
      } else if (ev.kind === 'airdrop_plane') {
        const ac = this.airdropAccent(ev.crateKind);
        for (let i = 0; i < 8; i++) {
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 8,
            y: ev.y - 2,
            vx: (Math.random() - 0.5) * 1.6,
            vy: -(1.4 + Math.random() * 2.2),
            gravity: -0.015,
            size: 3.5 + Math.random() * 2.5,
            color: i % 2 === 0 ? ac.main : '#ffffff',
            life: 0.5 + Math.random() * 0.35,
            maxLife: 0.85,
            kind: 'smoke',
          });
        }
      } else if (ev.kind === 'airdrop_deploy') {
        const ac = this.airdropAccent(ev.crateKind);
        this.particles.push({
          x: ev.x,
          y: ev.y - 14,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 7,
          color: ac.main,
          life: 0.32,
          maxLife: 0.32,
          kind: 'ring',
        });
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          this.particles.push({
            x: ev.x,
            y: ev.y - 14,
            vx: Math.cos(ang) * 1.8,
            vy: Math.sin(ang) * 1.2 - 0.5,
            gravity: -0.01,
            size: 4.5 + Math.random() * 2,
            color: '#f1f5f9',
            life: 0.45 + Math.random() * 0.2,
            maxLife: 0.65,
            kind: 'smoke',
          });
        }
      } else if (ev.kind === 'airdrop_chute_rip') {
        // Shredded parachute canvas scraps fluttering down + snap ring!
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 6,
          color: '#fde047',
          life: 0.26,
          maxLife: 0.26,
          kind: 'ring',
        });
        for (let i = 0; i < 12; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.2 + Math.random() * 2.8;
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 16,
            y: ev.y + (Math.random() - 0.5) * 10,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.8,
            gravity: 0.055,
            size: 2.6 + Math.random() * 1.8,
            color: i % 3 === 0 ? '#f8fafc' : i % 3 === 1 ? '#d4d4d8' : '#f59e0b',
            life: 0.9 + Math.random() * 0.55,
            maxLife: 1.45,
            kind: 'debris',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: (Math.random() - 0.5) * 14,
          });
        }
      } else if (ev.kind === 'airdrop_land') {
        const ac = this.airdropAccent(ev.crateKind);
        const burstN = ev.heavy ? 16 : 9;
        this.particles.push({
          x: ev.x,
          y: ev.y - 4,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: ev.heavy ? 10 : 6,
          color: ac.main,
          life: ev.heavy ? 0.42 : 0.28,
          maxLife: ev.heavy ? 0.42 : 0.28,
          kind: 'ring',
        });
        for (let i = 0; i < burstN; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          this.particles.push({
            x: ev.x + side * (4 + Math.random() * 8),
            y: ev.y - 2,
            vx: side * (1.2 + Math.random() * (ev.heavy ? 3.8 : 2.2)),
            vy: -(0.8 + Math.random() * (ev.heavy ? 3.0 : 1.5)),
            gravity: 0.08,
            size: (ev.heavy ? 5.8 : 4.2) + Math.random() * 2.4,
            color: i % 3 === 0 ? ac.main : '#cbd5e1',
            life: 0.45 + Math.random() * 0.35,
            maxLife: 0.8,
            kind: 'smoke',
          });
        }
        this.pushDynamicLight(ev.x, ev.y - 10, ev.heavy ? 95 : 64, ac.rgb[0], ac.rgb[1], ac.rgb[2], ev.heavy ? 0.65 : 0.4, 0.35);
        const camDist = Math.hypot(ev.x - (this.camX + 180), ev.y - (this.camY + 110));
        if (ev.heavy) {
          if (camDist < 220) this.shakeMag = Math.max(this.shakeMag, 8.2);
          else if (camDist < 460) this.shakeMag = Math.max(this.shakeMag, 4.4);
        } else if (camDist < 200) {
          this.shakeMag = Math.max(this.shakeMag, 2.8);
        }
      } else if (ev.kind === 'airdrop_open') {
        const ac = this.airdropAccent(ev.crateKind);
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 8,
          color: ac.main,
          life: 0.38,
          maxLife: 0.38,
          kind: 'ring',
        });
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          const spd = 1.6 + Math.random() * 2.8;
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 1.4,
            gravity: 0.08,
            size: i % 2 === 0 ? 3.2 : 2.2,
            color: i % 3 === 0 ? '#ffffff' : ac.main,
            life: 0.55 + Math.random() * 0.28,
            maxLife: 0.83,
            kind: ev.crateKind === 'medic' && i % 3 === 0 ? 'plus' : 'spark',
          });
        }
        this.pushDynamicLight(ev.x, ev.y, 92, ac.rgb[0], ac.rgb[1], ac.rgb[2], 0.65, 0.32);
        this.dmgFloats.push({
          x: ev.x,
          y: ev.y - 16,
          vy: -24,
          text: ev.label,
          color: ac.main,
          life: 1.35,
          maxLife: 1.35,
          big: true,
        });
      } else if (ev.kind === 'airdrop_destroy') {
        this.explosionAnims.push({
          x: ev.x,
          y: ev.y - 6,
          age: 0,
          dur: 0.3,
          size: 52,
          rot: (Math.random() - 0.5) * 0.8,
        });
        if (this.explosionAnims.length > 24) this.explosionAnims.shift();
        const ac = this.airdropAccent(ev.crateKind);
        for (let i = 0; i < 12; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.8 + Math.random() * 3.8;
          this.particles.push({
            x: ev.x + (Math.random() - 0.5) * 10,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: -(2.2 + Math.random() * 3.4),
            gravity: 0.22,
            size: 2.5 + Math.random() * 1.8,
            color: i % 3 === 0 ? ac.main : i % 2 === 0 ? '#57534e' : '#3f6212',
            life: 0.85 + Math.random() * 0.45,
            maxLife: 1.3,
            kind: 'debris',
            bounced: false,
            settled: false,
            rot: Math.random() * 6,
            vrot: (Math.random() - 0.5) * 18,
          });
        }
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          gravity: 0,
          size: 7,
          color: ac.main,
          life: 0.3,
          maxLife: 0.3,
          kind: 'ring',
        });
      }
    }
    const baseCap = bloodMode === 'bloody' ? 460 : 360;
    const maxParticles = Math.round(baseCap * (0.72 + this.fxBudget * 0.28));
    this.trimParticles(maxParticles);
  }

  /**
   * Trims excess transient particles without EVER evicting active flying/settled severed limb sprites (`sprite_gib`)!
   * Prevents heads/limbs from vanishing mid-air during heavy firefights or corpse splashes.
   */
  private trimParticles(cap: number): void {
    if (this.particles.length <= cap) return;
    let excess = this.particles.length - cap;
    for (let i = 0; i < this.particles.length && excess > 0; ) {
      if (this.particles[i].kind === 'sprite_gib') {
        i++;
      } else {
        this.particles.splice(i, 1);
        excess--;
      }
    }
    // Separate gentle cap on sprite_gib itself (evict oldest settled first, max 28 active at once)
    let gibCount = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].kind === 'sprite_gib') gibCount++;
    }
    if (gibCount > 28) {
      let dropGibs = gibCount - 28;
      for (let i = 0; i < this.particles.length && dropGibs > 0; ) {
        if (this.particles[i].kind === 'sprite_gib' && this.particles[i].settled) {
          this.particles.splice(i, 1);
          dropGibs--;
        } else {
          i++;
        }
      }
    }
  }

  private stepClientFx(dtSec: number, level?: LevelData, bloodMode: 'bloody' | 'classic' | 'off' = 'bloody'): void {
    const scale60 = dtSec * 60;
    const isMaxBlood = bloodMode === 'bloody';
    const maxStains = isMaxBlood ? 240 : 56;
    const maxWallSplats = isMaxBlood ? 95 : 24;
    if (this.localHurtBlood > 0) {
      this.localHurtBlood = Math.max(0, this.localHurtBlood - dtSec * 1.45);
    }
    const mapPxH = level ? level.height << 4 : 9999;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dtSec;
      if (p.life <= 0) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }
      if (p.kind === 'ring') {
        p.size += 110 * dtSec;
      } else if (p.kind === 'land_wave') {
        p.size += 38 * dtSec;
      } else if (p.kind === 'air_ring') {
        p.size += 34 * dtSec;
        p.y += p.vy * scale60;
      } else if (p.kind === 'sprite_gib') {
        if (!p.settled) {
          const prevX = p.x;
          const prevY = p.y;
          p.x += p.vx * scale60;
          p.y += p.vy * scale60;
          p.vx *= Math.pow(0.992, scale60);
          p.vy = Math.min(11, p.vy + p.gravity * scale60);
          p.rot = (p.rot ?? 0) + (p.vrot ?? 8) * dtSec;

          // Never fade out a severed head/limb mid-air before it hits a deck (unless it fell into the bottom pit!)
          if (p.y > mapPxH + 36) {
            p.life = 0;
            continue;
          } else if (p.life < 1.35) {
            p.life = 1.35;
          }

          if (isMaxBlood && !p.nonBloody && Math.random() < 0.42 * this.fxBudget && this.particles.length < 460) {
            this.particles.push({
              x: p.x,
              y: p.y,
              vx: p.vx * 0.2 + (Math.random() - 0.5) * 0.7,
              vy: p.vy * 0.15 - 0.25,
              gravity: 0.21,
              size: 1.4 + Math.random() * 0.9,
              color: Math.random() < 0.65 ? '#f80000' : '#c80000',
              life: 0.38 + Math.random() * 0.24,
              maxLife: 0.62,
              kind: 'blood',
            });
          }

          const gSpr = p.spriteIdx ? this.assets.data.unitSprites[p.spriteIdx] : null;
          const gImg = p.imgKey ? this.pack.images[p.imgKey] : null;
          let restOff = 7;
          if (gSpr) {
            restOff = Math.round(Math.min(gSpr.w, gSpr.h) * 0.36 * (p.size || 1));
          } else if (gImg && gImg.complete && gImg.naturalWidth > 0) {
            const lw = gImg.naturalWidth / this.pack.scale;
            const lh = gImg.naturalHeight / this.pack.scale;
            restOff = Math.max(2, Math.round(Math.min(lw, lh) * 0.36 * (p.size || 1)));
          }

          if (level) {
            // Side-wall bounce off solid wall blocks (floorOffset === 2)
            const wallTx = Math.floor(p.x + Math.sign(p.vx) * restOff * 0.6) >> 4;
            const wallTy = Math.floor(p.y) >> 4;
            if (wallTx >= 0 && wallTx < level.width && wallTy >= 0 && wallTy < level.height) {
              const wallTile = this.assets.data.tiles[level.tiles[wallTx][wallTy]];
              if (wallTile && wallTile.floorOffset === 2) {
                p.x = prevX;
                p.vx = -p.vx * 0.55;
                p.vrot = -(p.vrot ?? 6) * 0.6;
              }
            }

            // Continuous swept floor/slope collision (prevFootY -> footY) so fast-falling gibs NEVER tunnel through thin decks!
            const prevFootY = prevY + restOff;
            const footY = p.y + restOff;
            if (p.vy > 0.2 && footY < mapPxH - 10) {
              const tx = Math.floor(p.x) >> 4;
              if (tx >= 0 && tx < level.width) {
                const startTy = Math.max(0, Math.min(level.height - 2, Math.floor(prevFootY) >> 4));
                const endTy = Math.max(startTy, Math.min(level.height - 2, Math.floor(footY) >> 4));
                for (let ty = startTy; ty <= endTy; ty++) {
                  const tile = this.assets.data.tiles[level.tiles[tx][ty]];
                  if (!tile || tile.floorOffset === 0) continue;
                  const localX = p.x - (tx << 4);
                  let surfY = (ty << 4) + tile.floorOffset;
                  if (tile.slope === 2) surfY = (ty << 4) + localX * 0.5 + tile.floorOffset;
                  else if (tile.slope === -2) surfY = (ty << 4) + (16 - localX) * 0.5 + tile.floorOffset;
                  if (prevFootY <= surfY + 8 && footY >= surfY - 2) {
                    const slopeAngle =
                      tile.slope === 2 ? Math.atan2(1, 2) : tile.slope === -2 ? -Math.atan2(1, 2) : 0;
                    if (!p.nonBloody) {
                      this.bloodStains.push({
                        x: p.x,
                        y: surfY + 0.5,
                        rx: 4.5 + Math.random() * 2.4,
                        ry: 1.8 + Math.random() * 0.7,
                        slopeAngle,
                        life: isMaxBlood ? 26 + Math.random() * 6 : 6.5,
                        maxLife: 32,
                        seed: Math.random() * 100,
                      });
                      if (this.bloodStains.length > maxStains) this.bloodStains.shift();
                    }
                    const rem = p.bouncesLeft ?? 0;
                    if (rem > 0 && Math.abs(p.vy) > 1.1) {
                      p.bouncesLeft = rem - 1;
                      p.y = surfY - restOff - 1;
                      p.vy = -Math.abs(p.vy) * 0.45;
                      p.vx *= 0.65;
                      p.vrot = (p.vrot ?? 8) * 0.6;
                    } else {
                      p.settled = true;
                      p.y = surfY - restOff;
                      p.vx = 0;
                      p.vy = 0;
                      p.vrot = 0;
                      // Give settled head/limb a clean ~2.6s rest on the deck before smooth fade-out!
                      p.life = Math.max(p.life, 2.6);
                    }
                    break;
                  }
                }
              }
            }
          }
        }
      } else if (p.kind === 'smoke' || p.kind === 'blood_mist') {
        p.x += p.vx * scale60;
        p.y += p.vy * scale60;
        p.vx *= Math.pow(0.92, scale60);
        p.vy += p.gravity * scale60;
        p.size += (p.kind === 'blood_mist' ? 14.0 : 5.5) * dtSec;
      } else if (p.kind === 'blood' || p.kind === 'gib') {
        p.x += p.vx * scale60;
        p.y += p.vy * scale60;
        p.vx *= Math.pow(p.kind === 'gib' ? 0.99 : 0.985, scale60);
        p.vy += p.gravity * scale60;
        // Flying gibs shed continuous crimson blood droplets mid-air in BLOODY (MAX)!
        if (isMaxBlood && p.kind === 'gib' && Math.random() < 0.36 && this.particles.length < 460) {
          this.particles.push({
            x: p.x,
            y: p.y,
            vx: p.vx * 0.2 + (Math.random() - 0.5) * 0.6,
            vy: p.vy * 0.2 - 0.3,
            gravity: 0.21,
            size: 1.2 + Math.random() * 0.9,
            color: Math.random() < 0.6 ? '#f80000' : '#c80000',
            life: 0.36 + Math.random() * 0.22,
            maxLife: 0.58,
            kind: 'blood',
          });
        }
        // Splat fast blood droplets onto vertical walls & pillars with sliding gravity drips!
        if (level && bloodMode !== 'off' && p.kind === 'blood' && Math.abs(p.vx) > 1.05 && p.y < mapPxH - 14) {
          const wtx = Math.floor(p.x) >> 4;
          const wty = Math.floor(p.y) >> 4;
          if (wtx >= 0 && wtx < level.width && wty >= 0 && wty < level.height) {
            const wTid = level.tiles[wtx][wty];
            const wTile = this.assets.data.tiles[wTid];
            // Solid wall block OR structural background pillar/tower (non-sky, non-cloud tiles!)
            const isWallOrPillar =
              wTile &&
              (wTile.floorOffset === 2 || (wTid > 0 && (wTid < 60 || wTid > 65) && wTile.floorOffset === 0));
            if (isWallOrPillar && Math.random() < (isMaxBlood ? 0.14 : 0.06)) {
              // Anti-clumping guard: never stack splatters into ugly red berry clusters!
              let tooClose = false;
              for (let k = this.wallSplatters.length - 1; k >= 0; k--) {
                const ex = this.wallSplatters[k];
                if (Math.abs(ex.x - p.x) < 10 && Math.abs(ex.y - p.y) < 10) {
                  tooClose = true;
                  break;
                }
              }
              if (!tooClose) {
                const isToxic = p.color === '#22c55e' || p.color === '#4ade80' || p.color === '#86efac';
                const splatLife = isMaxBlood ? 20 + Math.random() * 7 : 6.5 + Math.random() * 2.5;
                this.wallSplatters.push({
                  x: p.x,
                  y: p.y,
                  tx: wtx,
                  ty: wty,
                  scale: isMaxBlood ? 0.72 + Math.random() * 0.42 : 0.55 + Math.random() * 0.28,
                  rot: Math.atan2(p.vy, p.vx) + (Math.random() - 0.5) * 0.8,
                  variant: Math.floor(Math.random() * 6),
                  dripLen: 0,
                  maxDripLen: isMaxBlood ? 4 + Math.random() * 9 : 2 + Math.random() * 4,
                  dripSpeed: 2.2 + Math.random() * 2.8,
                  life: splatLife,
                  maxLife: splatLife,
                  seed: Math.random() * 100,
                  toxic: isToxic,
                });
                const maxCleanSplats = isMaxBlood ? 85 : 18;
                if (this.wallSplatters.length > maxCleanSplats) {
                  this.wallSplatters.shift();
                }
              }
              if (wTile.floorOffset === 2) {
                const last = this.particles.length - 1;
                if (i !== last) this.particles[i] = this.particles[last];
                this.particles.pop();
                continue;
              }
            }
          }
        }
        // Splat falling blood droplets (or bounce comic gib chunks!) onto real solid platform decks!
        if (level && p.vy > 0.35 && p.y < mapPxH - 14) {
          const tx = Math.floor(p.x) >> 4;
          const ty = Math.floor(p.y) >> 4;
          if (tx >= 0 && tx < level.width && ty >= 0 && ty < level.height) {
            const tile = this.assets.data.tiles[level.tiles[tx][ty]];
            if (tile && tile.floorOffset !== 0) {
              const localX = p.x - (tx << 4);
              let surfY = (ty << 4) + tile.floorOffset;
              if (tile.slope === 2) surfY = (ty << 4) + (localX * 0.5) + tile.floorOffset;
              else if (tile.slope === -2) surfY = (ty << 4) + ((16 - localX) * 0.5) + tile.floorOffset;
              if (p.y >= surfY - 1 && p.y <= surfY + 9) {
                const slopeAngle =
                  tile.slope === 2 ? Math.atan2(1, 2) : tile.slope === -2 ? -Math.atan2(1, 2) : 0;
                const rad = Math.min(isMaxBlood ? 7.2 : 5.0, (isMaxBlood ? 1.9 : 1.5) + p.size * (p.kind === 'gib' ? 1.25 : 0.95));
                const isToxic = p.color === '#22c55e' || p.color === '#4ade80' || p.color === '#86efac';
                const stainLife = isMaxBlood ? 24 + Math.random() * 8 : 5.5 + Math.random() * 2.2;
                this.bloodStains.push({
                  x: p.x,
                  y: surfY + 0.5,
                  rx: rad,
                  ry: Math.max(0.9, rad * 0.35),
                  slopeAngle,
                  life: stainLife,
                  maxLife: stainLife,
                  seed: Math.random() * 100,
                  toxic: isToxic,
                });
                if (this.bloodStains.length > maxStains) {
                  this.bloodStains.shift();
                }
                const bouncesRem = p.bouncesLeft ?? (p.bounced ? 0 : 1);
                if (p.kind === 'gib' && bouncesRem > 0) {
                  p.bounced = true;
                  p.bouncesLeft = bouncesRem - 1;
                  p.y = surfY - 1.6;
                  p.vy = -Math.max(1.3, Math.abs(p.vy) * 0.48);
                  p.vx *= 0.66;
                } else {
                  const last = this.particles.length - 1;
                  if (i !== last) this.particles[i] = this.particles[last];
                  this.particles.pop();
                }
                continue;
              }
            }
          }
        }
      } else if (
        p.kind === 'shell_mg' ||
        p.kind === 'shell_sg' ||
        p.kind === 'cell_rail' ||
        p.kind === 'shard' ||
        p.kind === 'debris'
      ) {
        if (!p.settled) {
          p.x += p.vx * scale60;
          p.y += p.vy * scale60;
          p.vx *= Math.pow(0.99, scale60);
          p.vy += p.gravity * scale60;
          p.rot = (p.rot ?? 0) + (p.vrot ?? 10) * dtSec;
          // Hot Railgun energy cell emits tiny rising steam wisps while flying!
          if (p.kind === 'cell_rail' && Math.random() < 0.22 && this.particles.length < 340) {
            this.particles.push({
              x: p.x,
              y: p.y - 1,
              vx: (Math.random() - 0.5) * 0.2,
              vy: -0.35,
              gravity: -0.008,
              size: 1.8,
              color: '#e2e8f0',
              life: 0.26,
              maxLife: 0.26,
              kind: 'smoke',
            });
          }
          if (level && p.vy > 0.25 && p.y < mapPxH - 12) {
            const tx = Math.floor(p.x) >> 4;
            const ty = Math.floor(p.y) >> 4;
            if (tx >= 0 && tx < level.width && ty >= 0 && ty < level.height) {
              const tile = this.assets.data.tiles[level.tiles[tx][ty]];
              if (tile && tile.floorOffset !== 0) {
                const localX = p.x - (tx << 4);
                let surfY = (ty << 4) + tile.floorOffset;
                if (tile.slope === 2) surfY = (ty << 4) + localX * 0.5 + tile.floorOffset;
                else if (tile.slope === -2) surfY = (ty << 4) + (16 - localX) * 0.5 + tile.floorOffset;
                if (p.y >= surfY - 1 && p.y <= surfY + 9) {
                  p.y = surfY - 0.7;
                  if (!p.bounced && Math.abs(p.vy) > 1.0) {
                    p.bounced = true;
                    p.vy = -Math.abs(p.vy) * (p.kind === 'shell_mg' ? 0.48 : 0.38);
                    p.vx *= 0.58;
                    p.vrot = (p.vrot ?? 8) * 0.55;
                    // Crisp metallic micro-spark when hot shell casings bounce on steel/stone!
                    if ((p.kind === 'shell_mg' || p.kind === 'shell_sg') && this.fxBudget >= 0.7 && this.particles.length < 440) {
                      this.particles.push({
                        x: p.x,
                        y: surfY - 1,
                        vx: (Math.random() - 0.5) * 1.4,
                        vy: -(0.8 + Math.random() * 1.1),
                        gravity: 0.16,
                        size: 1.1,
                        color: '#fef08a',
                        life: 0.14,
                        maxLife: 0.14,
                        kind: 'spark',
                      });
                    }
                  } else {
                    p.settled = true;
                    p.vx = 0;
                    p.vy = 0;
                    p.rot = 0;
                  }
                }
              }
            }
          }
        }
      } else {
        p.x += p.vx * scale60;
        p.y += p.vy * scale60;
        p.vy += p.gravity * scale60;
      }
    }
    for (let i = this.bloodAnims.length - 1; i >= 0; i--) {
      this.bloodAnims[i].age += dtSec;
      if (this.bloodAnims[i].age >= this.bloodAnims[i].dur) {
        this.bloodAnims.splice(i, 1);
      }
    }
    for (let i = this.explosionAnims.length - 1; i >= 0; i--) {
      this.explosionAnims[i].age += dtSec;
      if (this.explosionAnims[i].age >= this.explosionAnims[i].dur) {
        this.explosionAnims.splice(i, 1);
      }
    }
    for (let i = this.clawSlashAnims.length - 1; i >= 0; i--) {
      this.clawSlashAnims[i].age += dtSec;
      if (this.clawSlashAnims[i].age >= this.clawSlashAnims[i].dur) {
        this.clawSlashAnims.splice(i, 1);
      }
    }
    for (let i = this.bloodStains.length - 1; i >= 0; i--) {
      this.bloodStains[i].life -= dtSec;
      if (this.bloodStains[i].life <= 0) {
        this.bloodStains.splice(i, 1);
      }
    }
    for (let i = this.wallSplatters.length - 1; i >= 0; i--) {
      const ws = this.wallSplatters[i];
      ws.life -= dtSec;
      if (ws.dripLen < ws.maxDripLen) {
        ws.dripLen = Math.min(ws.maxDripLen, ws.dripLen + ws.dripSpeed * dtSec);
      }
      if (ws.life <= 0) {
        this.wallSplatters.splice(i, 1);
      }
    }
    for (let i = this.dynamicLights.length - 1; i >= 0; i--) {
      this.dynamicLights[i].life -= dtSec;
      if (this.dynamicLights[i].life <= 0) {
        this.dynamicLights.splice(i, 1);
      }
    }
    this.stepAmbientMotes(dtSec);
    for (let i = this.scorchMarks.length - 1; i >= 0; i--) {
      const sc = this.scorchMarks[i];
      if (!sc.snapped && level) {
        sc.snapped = true;
        // Snap scorch mark strictly to an actual solid wall/floor tile (NEVER float in mid-air!)
        const tx = Math.floor(sc.x) >> 4;
        const baseTy = Math.floor(sc.y) >> 4;
        let placed = false;
        for (let dy = 0; dy <= 2; dy++) {
          const ty = baseTy + dy;
          if (tx >= 0 && tx < level.width && ty >= 0 && ty < level.height) {
            const tile = this.assets.data.tiles[level.tiles[tx][ty]];
            if (tile && tile.floorOffset !== 0) {
              const localX = sc.x - (tx << 4);
              let surfY = (ty << 4) + tile.floorOffset;
              if (tile.slope === 2) surfY = (ty << 4) + localX * 0.5 + tile.floorOffset;
              else if (tile.slope === -2) surfY = (ty << 4) + (16 - localX) * 0.5 + tile.floorOffset;
              sc.y = surfY + 0.5;
              sc.slopeAngle = tile.slope === 2 ? Math.atan2(1, 2) : tile.slope === -2 ? -Math.atan2(1, 2) : 0;
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          this.scorchMarks.splice(i, 1);
          continue;
        }
      }
      sc.life -= dtSec;
      if (sc.life <= 0) this.scorchMarks.splice(i, 1);
    }
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life -= dtSec;
      if (this.muzzleFlashes[i].life <= 0) this.muzzleFlashes.splice(i, 1);
    }
    for (let i = this.railRings.length - 1; i >= 0; i--) {
      const r = this.railRings[i];
      if (r.delay > 0) {
        r.delay -= dtSec;
      } else {
        r.life -= dtSec;
        if (r.life <= 0) this.railRings.splice(i, 1);
      }
    }
    for (let i = this.spawnBeams.length - 1; i >= 0; i--) {
      this.spawnBeams[i].life -= dtSec;
      if (this.spawnBeams[i].life <= 0) this.spawnBeams.splice(i, 1);
    }
    for (const [uid, off] of this.recoilOffsets.entries()) {
      const next = off * Math.pow(0.0004, dtSec);
      if (Math.abs(next) < 0.08) this.recoilOffsets.delete(uid);
      else this.recoilOffsets.set(uid, next);
    }
    // 60fps Sub-Stepped Damped Harmonic Spring Integration for independent weapon kickback & muzzle climb!
    const springSubDt = Math.min(dtSec, 0.04) * 0.5;
    for (const s of this.weaponSprings.values()) {
      for (let step = 0; step < 2; step++) {
        const ax = -s.stiffness * s.kickX - s.damping * s.kickVx;
        s.kickVx += ax * springSubDt;
        s.kickX += s.kickVx * springSubDt;

        const ay = -s.stiffness * s.kickY - s.damping * s.kickVy;
        s.kickVy += ay * springSubDt;
        s.kickY += s.kickVy * springSubDt;

        const ar = -s.rotStiffness * s.rot - s.rotDamping * s.rotV;
        s.rotV += ar * springSubDt;
        s.rot += s.rotV * springSubDt;
      }
      if (s.kickX < -7.5) s.kickX = -7.5;
      else if (s.kickX > 3.5) s.kickX = 3.5;
      if (s.kickY < -4.0) s.kickY = -4.0;
      else if (s.kickY > 4.0) s.kickY = 4.0;
      if (s.rot < -0.34) s.rot = -0.34;
      else if (s.rot > 0.24) s.rot = 0.24;
      if (Math.abs(s.kickX) < 0.015 && Math.abs(s.kickVx) < 0.05) {
        s.kickX = 0;
        s.kickVx = 0;
      }
      if (Math.abs(s.kickY) < 0.015 && Math.abs(s.kickVy) < 0.05) {
        s.kickY = 0;
        s.kickVy = 0;
      }
      if (Math.abs(s.rot) < 0.002 && Math.abs(s.rotV) < 0.01) {
        s.rot = 0;
        s.rotV = 0;
      }
    }
    for (let i = this.dmgFloats.length - 1; i >= 0; i--) {
      const d = this.dmgFloats[i];
      d.life -= dtSec;
      if (d.life <= 0) {
        this.dmgFloats.splice(i, 1);
        continue;
      }
      d.y += d.vy * dtSec;
      d.vy *= 0.94;
    }
    for (let i = this.railTrails.length - 1; i >= 0; i--) {
      this.railTrails[i].life -= dtSec;
      if (this.railTrails[i].life <= 0) this.railTrails.splice(i, 1);
    }
    for (const [uid, rem] of this.hitFlashTimers.entries()) {
      const next = rem - dtSec;
      if (next <= 0) this.hitFlashTimers.delete(uid);
      else this.hitFlashTimers.set(uid, next);
    }
    for (const [uid, rem] of this.grenadeThrowTimers.entries()) {
      const next = rem - dtSec;
      if (next <= 0) this.grenadeThrowTimers.delete(uid);
      else this.grenadeThrowTimers.set(uid, next);
    }
    for (const [uid, rem] of this.zombieSlashTimers.entries()) {
      const next = rem - dtSec;
      if (next <= 0) this.zombieSlashTimers.delete(uid);
      else this.zombieSlashTimers.set(uid, next);
    }
    for (const [uid, ed] of this.electroDeaths.entries()) {
      ed.life -= dtSec;
      if (ed.life <= 0) this.electroDeaths.delete(uid);
    }
    this.shakeMag *= Math.pow(0.001, dtSec);
    if (this.shakeMag < 0.15) this.shakeMag = 0;
    this.camKickX *= Math.pow(0.0002, dtSec);
    this.camKickY *= Math.pow(0.0002, dtSec);
    if (Math.abs(this.camKickX) < 0.08) this.camKickX = 0;
    if (Math.abs(this.camKickY) < 0.08) this.camKickY = 0;
    this.microZoom *= Math.pow(0.00015, dtSec);
    if (this.microZoom < 0.0008) this.microZoom = 0;
    this.damageFlash = Math.max(0, this.damageFlash - dtSec * 2.6);
    if (this.youTagLife > 0) this.youTagLife = Math.max(0, this.youTagLife - dtSec);
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dtSec);
  }

  /** Pre-renders 6 organic jagged comic blood/acid splatter decal stamps (zero round circles!) */
  private getWallSplatterDecals(toxic: boolean): HTMLCanvasElement[] {
    if (toxic && this.wallSplatterDecalsToxic) return this.wallSplatterDecalsToxic;
    if (!toxic && this.wallSplatterDecals) return this.wallSplatterDecals;

    const list: HTMLCanvasElement[] = [];
    const darkCol = toxic ? '#0f5132' : '#5e0202';
    const midCol = toxic ? '#15803d' : '#9c0606';
    const brightCol = toxic ? '#22c55e' : '#cc0e0e';

    for (let v = 0; v < 6; v++) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const g = c.getContext('2d')!;
      const cx = 32;
      const cy = 32;
      // Deterministic PRNG per variant so all 6 decals look uniquely hand-splattered
      let s = (v + 1) * 9301 + 49297;
      const rnd = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };

      // 1. Irregular jagged wet core using spiky radial polygon with smooth concave valleys
      const spikes = 9 + (v % 4);
      const drawCore = (ox: number, oy: number, sc: number, col: string) => {
        g.fillStyle = col;
        g.beginPath();
        let prevAng = -Math.PI;
        for (let i = 0; i <= spikes; i++) {
          const ang = (i / spikes) * Math.PI * 2;
          const tipR = (7.5 + ((i * 7 + v * 3) % 5) * 2.1) * sc;
          const valR = (3.4 + ((i * 5 + v * 2) % 3) * 0.9) * sc;
          const midAng = (prevAng + ang) * 0.5;
          const vx = cx + ox + Math.cos(midAng) * valR;
          const vy = cy + oy + Math.sin(midAng) * valR;
          const tx = cx + ox + Math.cos(ang) * tipR;
          const ty = cy + oy + Math.sin(ang) * tipR;
          if (i === 0) g.moveTo(tx, ty);
          else g.quadraticCurveTo(vx, vy, tx, ty);
          prevAng = ang;
        }
        g.closePath();
        g.fill();
      };
      drawCore(0.8, 1.0, 1.04, darkCol);
      drawCore(0, 0, 1.0, midCol);
      drawCore(-0.5, -0.5, 0.72, brightCol);

      // 2. High-velocity tapered splatter streaks radiating outward (natural splatter physics!)
      const streakCount = 6 + (v % 3);
      for (let i = 0; i < streakCount; i++) {
        const ang = (i / streakCount) * Math.PI * 2 + (rnd() - 0.5) * 0.55;
        const startR = 5 + rnd() * 4;
        const len = 8 + rnd() * 14;
        const wBase = 1.1 + rnd() * 1.6;
        const tipR = 0.7 + rnd() * 1.3;
        g.save();
        g.translate(cx, cy);
        g.rotate(ang);
        g.fillStyle = i % 2 === 0 ? midCol : darkCol;
        g.beginPath();
        g.moveTo(startR, -wBase);
        g.lineTo(startR + len, -tipR * 0.65);
        g.arc(startR + len, 0, tipR, -Math.PI * 0.5, Math.PI * 0.5);
        g.lineTo(startR, wBase);
        g.closePath();
        g.fill();
        g.restore();
      }

      // 3. Fine scattered micro-droplets & mist flecks around the splatter
      const speckCount = 12 + (v % 5);
      for (let i = 0; i < speckCount; i++) {
        const ang = rnd() * Math.PI * 2;
        const dist = 10 + rnd() * 18;
        const rx = 0.8 + rnd() * 1.9;
        const ry = 0.5 + rnd() * 0.9;
        g.save();
        g.translate(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist);
        g.rotate(ang);
        g.fillStyle = i % 3 === 0 ? brightCol : i % 2 === 0 ? midCol : darkCol;
        g.beginPath();
        g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      list.push(c);
    }

    if (toxic) this.wallSplatterDecalsToxic = list;
    else this.wallSplatterDecals = list;
    return list;
  }

  private pushDynamicLight(
    x: number,
    y: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    life: number
  ): void {
    this.dynamicLights.push({ x, y, radius, r, g, b, alpha, life, maxLife: life });
    if (this.dynamicLights.length > 26) {
      this.dynamicLights.shift();
    }
  }

  private stepAmbientMotes(dtSec: number): void {
    if (this.ambientMotes.length === 0) {
      for (let i = 0; i < 36; i++) {
        const variant = i < 22 ? 0 : 1;
        this.ambientMotes.push({
          nx: Math.random(),
          ny: Math.random(),
          vx: variant === 0 ? 0.008 + Math.random() * 0.014 : -0.012 + Math.random() * 0.024,
          vy: variant === 0 ? 0.032 + Math.random() * 0.048 : -(0.038 + Math.random() * 0.062),
          size: variant === 0 ? 1.1 + Math.random() * 1.4 : 0.9 + Math.random() * 1.3,
          phase: Math.random() * Math.PI * 2,
          variant,
        });
      }
    }
    for (const m of this.ambientMotes) {
      m.nx += m.vx * dtSec;
      m.ny += m.vy * dtSec;
      if (m.nx > 1.03) m.nx = -0.03;
      if (m.nx < -0.03) m.nx = 1.03;
      if (m.ny > 1.03) m.ny = -0.03;
      if (m.ny < -0.03) m.ny = 1.03;
    }
  }

  /** Theme-aware 60 FPS ambient atmosphere (Toxic sewage bubbles/mist on Industrial maps; Snowflakes + Fire Embers on Ruins!) */
  private drawAmbientAtmosphere(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    S: number,
    bgTheme: number,
    nowMs: number
  ): void {
    if (this.ambientMotes.length === 0) return;
    const cw = viewW * S;
    const ch = viewH * S;
    const t = nowMs * 0.001;
    ctx.save();
    for (const m of this.ambientMotes) {
      const sway = Math.sin(t * 1.8 + m.phase) * 0.012;
      if (bgTheme === 0) {
        // Industrial Toxic Foundry: gentle rising toxic-green bubbles/mist from the lower sewage + faint dust
        const px = ((m.nx + sway + 1) % 1) * cw;
        const py = (1 - m.ny) * ch; // invert so variant 0 rises gently from sewage
        if (m.variant === 0) {
          // Only visible in lower 55% of screen (rising off the toxic river!)
          if (py < ch * 0.42) continue;
          const fade = Math.min(1, (py - ch * 0.42) / (ch * 0.25)) * Math.min(1, (ch - py) / (ch * 0.1));
          const rad = m.size * S * 0.85;
          ctx.fillStyle = `rgba(134, 239, 172, ${(0.28 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const rad = m.size * S * 0.55;
          ctx.fillStyle = 'rgba(216, 180, 254, 0.16)';
          ctx.fillRect(px, py, rad, rad);
        }
      } else if (bgTheme === 3) {
        // Emerald Jungle Temple: warm glowing sunlit fireflies / pollen motes + gently tumbling emerald leaves!
        const drift = Math.sin(t * 1.6 + m.phase) * 0.022;
        const px = ((m.nx + drift + 1) % 1) * cw;
        const py = m.variant === 0 ? ((1 - m.ny) * ch) : (m.ny * ch);
        if (m.variant === 0) {
          // Warm golden-amber jungle fireflies drifting gently upward
          const glow = 0.45 + 0.45 * Math.sin(t * 5.2 + m.phase * 1.7);
          const rad = m.size * S * 0.78;
          ctx.fillStyle = `rgba(253, 224, 71, ${(0.52 * glow).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Delicate tumbling tropical emerald leaves drifting downward
          const lw = m.size * S * 1.35;
          const lh = m.size * S * 0.62;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(t * 1.8 + m.phase);
          ctx.fillStyle = m.phase > Math.PI ? 'rgba(74, 222, 128, 0.42)' : 'rgba(134, 239, 172, 0.34)';
          ctx.beginPath();
          ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (bgTheme === 2) {
        // Arctic Outpost: crisp wind-swept snowfall + subtle shimmering polar frost & aurora-cyan motes!
        const windDrift = Math.sin(t * 1.4 + m.phase) * 0.018 + (m.variant === 0 ? 0.012 : 0.005);
        const px = ((m.nx + windDrift + 1) % 1) * cw;
        const py = m.ny * ch;
        if (m.variant === 0) {
          const rad = m.size * S * 0.88;
          const a = 0.44 + 0.22 * Math.sin(t * 2.8 + m.phase);
          ctx.fillStyle = `rgba(240, 249, 255, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const shimmer = 0.4 + 0.4 * Math.sin(t * 4.5 + m.phase);
          const rad = m.size * S * 0.65;
          ctx.fillStyle =
            m.phase > Math.PI
              ? `rgba(110, 231, 183, ${(0.28 * shimmer).toFixed(3)})`
              : `rgba(125, 211, 252, ${(0.34 * shimmer).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Snow Ruins: crisp drifting icy snowflakes + rising warm embers from the burning city behind!
        const px = ((m.nx + sway + 1) % 1) * cw;
        const py = m.ny * ch;
        if (m.variant === 0) {
          const rad = m.size * S * 0.72;
          const a = 0.36 + 0.18 * Math.sin(t * 2.5 + m.phase);
          ctx.fillStyle = `rgba(224, 242, 254, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        } else {
          if (py < ch * 0.22) continue;
          const flicker = 0.55 + 0.45 * Math.sin(t * 9 + m.phase);
          const rad = m.size * S * 0.75;
          ctx.fillStyle = `rgba(255, 148, 42, ${(0.48 * flicker).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  private lastCamX = 0;
  private lastCamY = 0;
  private lastViewW = 0;
  private lastViewH = 0;
  private mapCacheLevel: LevelData | null = null;
  private mapCacheKey = '';
  private mapCachePadX = 16;
  private mapCachePadY = 16;
  private mapCacheChunks: { x0: number; canvas: HTMLCanvasElement }[] = [];

  private isNearCamera(wx: number, wy: number, margin = 140): boolean {
    if (this.lastViewW <= 0) return true;
    return (
      wx >= this.lastCamX - margin &&
      wx <= this.lastCamX + this.lastViewW + margin &&
      wy >= this.lastCamY - margin &&
      wy <= this.lastCamY + this.lastViewH + margin
    );
  }

  /** Pre-bakes static arena tiles into GPU-safe 32-tile (<=2176px) offscreen chunks (replaces 400+ drawImage/frame with 1-2!) */
  private getStaticMapChunks(
    level: LevelData,
    tileSheet: HTMLImageElement,
    tileTheme: number,
    S: number,
    skipClouds: boolean
  ): { x0: number; canvas: HTMLCanvasElement }[] {
    const key = `${tileTheme}_${S}_${skipClouds ? 1 : 0}`;
    if (this.mapCacheLevel === level && this.mapCacheKey === key && this.mapCacheChunks.length > 0) {
      return this.mapCacheChunks;
    }
    const CHUNK_COLS = 32;
    const padX = this.mapCachePadX;
    const padY = this.mapCachePadY;
    const mapPxH = level.height << 4;
    const chunks: { x0: number; canvas: HTMLCanvasElement }[] = [];

    for (let c0 = 0; c0 < level.width; c0 += CHUNK_COLS) {
      const c1 = Math.min(level.width, c0 + CHUNK_COLS);
      const chunkW = ((c1 - c0) << 4) + padX * 2;
      const chunkH = mapPxH + padY * 2;
      const c = document.createElement('canvas');
      c.width = chunkW * S;
      c.height = chunkH * S;
      const gx = c.getContext('2d')!;
      gx.imageSmoothingEnabled = S > 1;
      for (let col = c0; col < c1; col++) {
        const lx = ((col - c0) << 4) + padX;
        for (let row = 0; row < level.height; row++) {
          const tid = level.tiles[col][row];
          if (tid === 0) continue;
          if (skipClouds && tid >= 60 && tid <= 65) continue;
          const td = this.assets.data.tiles[tid];
          if (!td || td.sw <= 0 || td.sh <= 0) continue;
          const ly = (row << 4) + padY;
          gx.drawImage(
            tileSheet,
            td.sx * S,
            td.sy * S,
            td.sw * S,
            td.sh * S,
            Math.floor((lx + td.dx) * S),
            Math.floor((ly + td.dy) * S),
            td.sw * S,
            td.sh * S
          );
        }
      }
      chunks.push({ x0: c0 << 4, canvas: c });
    }
    this.mapCacheLevel = level;
    this.mapCacheKey = key;
    this.mapCacheChunks = chunks;
    return chunks;
  }

  private vignetteCache = new Map<string, HTMLCanvasElement>();

  /** Lazily pre-baked 128x128 radial vignette stamp (eliminates per-frame full-screen createRadialGradient spikes!) */
  private getVignetteStamp(kind: 'damage' | 'poison' | 'zombie' | 'blood_max' | 'blood_std'): HTMLCanvasElement {
    const cached = this.vignetteCache.get(kind);
    if (cached) return cached;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const gx = c.getContext('2d')!;
    const g =
      kind === 'blood_max'
        ? gx.createRadialGradient(64, 64, 43, 64, 64, 92)
        : kind === 'blood_std'
          ? gx.createRadialGradient(64, 64, 52, 64, 64, 92)
          : gx.createRadialGradient(64, 64, 41, 64, 64, 86);
    if (kind === 'damage') {
      g.addColorStop(0, 'rgba(255, 0, 0, 0)');
      g.addColorStop(1, 'rgba(220, 10, 10, 1)');
    } else if (kind === 'poison') {
      g.addColorStop(0, 'rgba(22, 163, 74, 0)');
      g.addColorStop(1, 'rgba(34, 197, 94, 1)');
    } else if (kind === 'zombie') {
      g.addColorStop(0, 'rgba(22, 163, 74, 0)');
      g.addColorStop(1, 'rgba(21, 128, 61, 1)');
    } else if (kind === 'blood_max') {
      g.addColorStop(0, 'rgba(180, 0, 0, 0)');
      g.addColorStop(0.68, 'rgba(170, 0, 0, 0.42)');
      g.addColorStop(1, 'rgba(130, 0, 0, 1)');
    } else {
      g.addColorStop(0, 'rgba(180, 0, 0, 0)');
      g.addColorStop(0.68, 'rgba(170, 0, 0, 0.41)');
      g.addColorStop(1, 'rgba(130, 0, 0, 1)');
    }
    gx.fillStyle = g;
    gx.fillRect(0, 0, 128, 128);
    this.vignetteCache.set(kind, c);
    return c;
  }

  /** Lazily pre-baked 64x64 radial glow texture stamp (replaces per-frame createRadialGradient & shadowBlur — 20x faster!) */
  private getGlowStamp(r: number, g: number, b: number): HTMLCanvasElement {
    const qr = Math.round(r / 16) * 16;
    const qg = Math.round(g / 16) * 16;
    const qb = Math.round(b / 16) * 16;
    const key = `${qr}_${qg}_${qb}`;
    let c = this.glowStamps.get(key);
    if (!c) {
      c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const gx = c.getContext('2d')!;
      const grad = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, `rgba(${qr},${qg},${qb},1)`);
      grad.addColorStop(0.42, `rgba(${qr},${qg},${qb},0.42)`);
      grad.addColorStop(1, `rgba(${qr},${qg},${qb},0)`);
      gx.fillStyle = grad;
      gx.fillRect(0, 0, 64, 64);
      this.glowStamps.set(key, c);
    }
    return c;
  }

  private drawGlowStamp(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radiusPx: number,
    r: number,
    g: number,
    b: number,
    alpha: number
  ): void {
    if (alpha <= 0.01 || radiusPx <= 0.5) return;
    const stamp = this.getGlowStamp(r, g, b);
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * Math.min(1, alpha);
    ctx.drawImage(stamp, cx - radiusPx, cy - radiusPx, radiusPx * 2, radiusPx * 2);
    ctx.globalAlpha = prevAlpha;
  }

  /** Lazily pre-baked high-voltage overexposed Frame B of X-Ray sprites (eliminates per-frame ctx.filter GPU flush!) */
  private getXrayFlashSprite(key: string, isRail: boolean): HTMLCanvasElement | null {
    const base = this.pack.images[key];
    if (!base || !base.complete || base.naturalWidth <= 0) return null;
    const cKey = `${this.pack.scale}_${key}_${isRail ? 'r' : 'p'}`;
    let cached = this.xrayFlashCache.get(cKey);
    if (!cached) {
      cached = document.createElement('canvas');
      cached.width = base.naturalWidth;
      cached.height = base.naturalHeight;
      const gx = cached.getContext('2d')!;
      gx.drawImage(base, 0, 0);
      // Additive double-brighten pass for blazing high-voltage Metal Slug flash without ctx.filter!
      gx.globalCompositeOperation = 'lighter';
      gx.drawImage(base, 0, 0);
      gx.globalCompositeOperation = 'source-atop';
      gx.fillStyle = isRail ? 'rgba(254, 240, 138, 0.52)' : 'rgba(186, 230, 253, 0.52)';
      gx.fillRect(0, 0, cached.width, cached.height);
      this.xrayFlashCache.set(cKey, cached);
    }
    return cached;
  }

  /** Map smoke particle color to our 4-cell hand-inked comic smoke sheet (0=white, 1=tan dust, 2=gray, 3=charcoal) */
  private pickSmokeCell(color: string): number {
    if (
      color === '#f8fafc' ||
      color === '#e2e8f0' ||
      color === '#cbd5e1' ||
      color === '#ffffff' ||
      color === '#67e8f9' ||
      color === '#fef08a'
    ) {
      return 0;
    }
    if (
      color === '#f4ead2' ||
      color === '#d6d3c4' ||
      color === '#d6c8a8' ||
      color === '#a8a29e' ||
      color === '#fde047' ||
      color === '#ff7b00' ||
      color === '#fb923c'
    ) {
      return 1;
    }
    if (
      color === '#475569' ||
      color === '#334155' ||
      color === '#1e293b' ||
      color === '#18181b' ||
      color === '#0f172a'
    ) {
      return 3;
    }
    return 2;
  }

  /** Additive Dynamic Combat Glow around live rockets, plasma bolts, rail beams, muzzle flashes & explosions (zero-gradient GPU stamps!) */
  private drawDynamicCombatGlow(
    ctx: CanvasRenderingContext2D,
    snap: GameSnapshot,
    cf: number,
    cg: number,
    viewW: number,
    viewH: number,
    S: number,
    t: number,
    smoothInterp: boolean
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const drawLight = (wx: number, wy: number, radLogical: number, r: number, g: number, b: number, a: number) => {
      if (wx + radLogical < cf || wx - radLogical > cf + viewW || wy + radLogical < cg || wy - radLogical > cg + viewH) {
        return;
      }
      this.drawGlowStamp(ctx, (wx - cf) * S, (wy - cg) * S, radLogical * S, r, g, b, a);
    };

    // 1. Timed burst lights (muzzle flashes, rocket/frag blasts, plasma wall hits)
    for (const dl of this.dynamicLights) {
      const frac = Math.max(0, dl.life / dl.maxLife);
      drawLight(dl.x, dl.y, dl.radius * (0.8 + frac * 0.25), dl.r, dl.g, dl.b, dl.alpha * frac);
    }

    // 2. Real-time traveling lights on live Rockets & Plasma Bolts!
    for (const p of snap.projectiles) {
      if (p.weapon === 3) {
        const px = smoothInterp ? p.x + p.vx * (t - 1) : p.x;
        drawLight(px, p.y, 44, 255, 130, 30, 0.34);
      } else if (p.weapon === 4) {
        const px = smoothInterp ? p.x + p.vx * (t - 1) : p.x;
        drawLight(px, p.y, 38, 38, 210, 255, 0.32);
      }
    }

    ctx.restore();
  }

  /** Spawns subtle pixel-dissolve motes + soft smoke puffs as a fallen corpse vanishes */
  private spawnCorpseDissolvePuff(x: number, y: number, skinOffset: number, burst: boolean): void {
    const soldierColors = ['#c2a538', '#7d8c37', '#facc15', '#d6e3b8', '#94a3b8'];
    const mutantColors = ['#38bdf8', '#991b1b', '#84cc16', '#94a3b8', '#cbd5e1'];
    const palette = skinOffset > 0 ? soldierColors : mutantColors;

    if (burst) {
      for (let i = 0; i < 9; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 18,
          y: y - 2 - Math.random() * 9,
          vx: (Math.random() - 0.5) * 1.15,
          vy: -(0.55 + Math.random() * 1.15),
          gravity: -0.01,
          size: 1.8 + Math.random() * 1.4,
          color: palette[i % palette.length],
          life: 0.42 + Math.random() * 0.28,
          maxLife: 0.7,
          kind: 'pixel',
        });
      }
      for (let i = 0; i < 4; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y - 3 - Math.random() * 5,
          vx: (Math.random() - 0.5) * 0.45,
          vy: -(0.32 + Math.random() * 0.42),
          gravity: -0.008,
          size: 3.4 + Math.random() * 1.8,
          color: i % 2 === 0 ? '#a1a1aa' : '#71717a',
          life: 0.52 + Math.random() * 0.24,
          maxLife: 0.76,
          kind: 'smoke',
        });
      }
    } else {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y - 2 - Math.random() * 8,
        vx: (Math.random() - 0.5) * 0.45,
        vy: -(0.45 + Math.random() * 0.65),
        gravity: -0.006,
        size: 1.6 + Math.random() * 1.0,
        color: palette[Math.floor(Math.random() * palette.length)],
        life: 0.36 + Math.random() * 0.22,
        maxLife: 0.58,
        kind: 'pixel',
      });
      if (Math.random() < 0.65) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 12,
          y: y - 3 - Math.random() * 4,
          vx: (Math.random() - 0.5) * 0.25,
          vy: -(0.22 + Math.random() * 0.28),
          gravity: -0.005,
          size: 2.5 + Math.random() * 1.3,
          color: '#94a3b8',
          life: 0.44 + Math.random() * 0.2,
          maxLife: 0.64,
          kind: 'smoke',
        });
      }
    }

    this.trimParticles(320);
  }

  /** Crisp comic blood splash when a fallen fighter impacts the platform surface */
  private spawnCorpseLandingSplash(x: number, y: number, gibbed: boolean): void {
    const count = gibbed ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const side = (i % 2 === 0 ? 1 : -1) * (0.7 + Math.random() * 1.9);
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y - 1.5,
        vx: side,
        vy: -(1.1 + Math.random() * 1.7),
        gravity: 0.22,
        size: 1.5 + Math.random() * 1.3,
        color: i % 3 === 0 ? '#c80000' : '#f80000',
        life: 0.36 + Math.random() * 0.24,
        maxLife: 0.6,
        kind: 'blood',
      });
    }
    this.trimParticles(320);
  }

  /**
   * Asset-matched vivid comic blood puddle (#f80000 / #c80000 / #880000 + crisp black ink rim)
   * beneath a grounded corpse, clamped to solid platform tiles, angled on slopes, dripping off open ledges,
   * and fading out smoothly in lockstep with the corpse!
   */
  private drawCorpsePuddle(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    posX: number,
    posY: number,
    track: CorpseTrack,
    corpseAlpha: number,
    cf: number,
    cg: number,
    S: number,
    nowMs: number,
    enhancedFx: boolean
  ): void {
    if (track.landedAtMs === null || corpseAlpha <= 0.01) return;
    const mapPxH = level.height << 4;
    if (posY >= mapPxH - 12) return; // Never draw over lethal void pit

    const tx = Math.floor(posX) >> 4;
    const ty = Math.floor(posY) >> 4;
    if (tx < 0 || tx >= level.width || ty < 0 || ty >= level.height) return;

    const getTile = (cx: number, cy: number) => {
      if (cx < 0 || cx >= level.width || cy < 0 || cy >= level.height) return this.assets.data.tiles[0];
      return this.assets.data.tiles[level.tiles[cx][cy]] ?? this.assets.data.tiles[0];
    };

    let floorRow = ty;
    let curTile = getTile(tx, floorRow);
    if (curTile.floorOffset === 0 && ty + 1 < level.height) {
      const belowTile = getTile(tx, ty + 1);
      if (belowTile.floorOffset !== 0 && Math.abs(((ty + 1) << 4) + belowTile.floorOffset - posY) <= 10) {
        floorRow = ty + 1;
        curTile = belowTile;
      }
    }
    if (curTile.floorOffset === 0) return;

    // Clamp horizontal puddle span strictly to contiguous platform deck so liquid never floats past a ledge!
    let leftLimit = tx * 16 + 1.5;
    let rightLimit = (tx + 1) * 16 - 1.5;
    const hasSupport = (cx: number) =>
      getTile(cx, floorRow).floorOffset !== 0 ||
      (curTile.slope !== 0 && (getTile(cx, floorRow - 1).floorOffset !== 0 || getTile(cx, floorRow + 1).floorOffset !== 0));
    const hasLeftSupport = hasSupport(tx - 1);
    const hasRightSupport = hasSupport(tx + 1);
    if (hasLeftSupport) leftLimit = (tx - 1) * 16 + 1.5;
    if (hasRightSupport) rightLimit = (tx + 2) * 16 - 1.5;

    const puddleAgeSec = Math.max(0, (nowMs - track.landedAtMs) / 1000);
    const spread = 1 - Math.pow(1 - Math.min(1, puddleAgeSec / 0.85), 2.3);
    const baseHalfW = (track.gibbed ? 14.5 : 11.2) * (0.32 + 0.68 * spread);
    const maxLeft = Math.max(2, posX - leftLimit);
    const maxRight = Math.max(2, rightLimit - posX);
    const leftW = Math.min(baseHalfW, maxLeft);
    const rightW = Math.min(baseHalfW, maxRight);
    const totalHalfW = (leftW + rightW) * 0.5;
    if (totalHalfW < 2.5) return;

    // Subtle live blood drip off open cliff edges when puddle reaches the very rim of a bridge!
    if (enhancedFx && corpseAlpha > 0.35 && spread > 0.65 && nowMs - track.lastDripMs >= 520) {
      const atLeftCliff = !hasLeftSupport && baseHalfW >= maxLeft - 0.5;
      const atRightCliff = !hasRightSupport && baseHalfW >= maxRight - 0.5;
      if (atLeftCliff || atRightCliff) {
        track.lastDripMs = nowMs;
        const dripX = atLeftCliff ? leftLimit - 0.5 : rightLimit + 0.5;
        this.particles.push({
          x: dripX,
          y: posY + 1.5,
          vx: (atLeftCliff ? -0.15 : 0.15) + (Math.random() - 0.5) * 0.12,
          vy: 0.45,
          gravity: 0.16,
          size: 1.65,
          color: '#f80000',
          life: 0.65,
          maxLife: 0.65,
          kind: 'blood',
        });
      }
    }

    const centerX = posX + (rightW - leftW) * 0.5;
    const sx = (centerX - cf) * S;
    const sy = (posY - cg + 0.5) * S;
    const rx = totalHalfW * S;
    const ry = (track.gibbed ? 3.2 : 2.5) * (0.45 + 0.55 * spread) * S;
    const slopeAngle =
      curTile.slope === 2 ? Math.atan2(1, 2) : curTile.slope === -2 ? -Math.atan2(1, 2) : 0;

    // Fast GPU-blitted Hand-Inked Comic Blood Puddle PNG (replaces 12 vector ellipses with 1 drawImage!)
    const decalImg = this.getBloodSheet('blood_decals', false);
    const cellIdx = Math.floor(track.puddleSeed) % 2 === 0 ? 2 : 3;
    ctx.save();
    ctx.globalAlpha = Math.min(0.96, corpseAlpha * 0.96);
    ctx.translate(sx, sy);
    if (slopeAngle !== 0) ctx.rotate(slopeAngle);
    if (decalImg) {
      const cw = decalImg.width >> 2;
      const ch = decalImg.height;
      const dw = rx * 2.35;
      const dh = ry * 3.8;
      ctx.drawImage(decalImg, cellIdx * cw, 0, cw, ch, -dw * 0.5, -dh * 0.52, dw, dh);
    } else {
      ctx.fillStyle = '#c80000';
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Returns either the real crimson blood PNG sheet or a lazily cached toxic-green tinted copy for Infection acid blood */
  private getBloodSheet(
    key: 'blood_spray' | 'blood_burst' | 'blood_decals' | 'blood_gibs',
    toxic: boolean
  ): HTMLImageElement | HTMLCanvasElement | null {
    const base = this.pack.images[key];
    if (!base || !base.complete || base.naturalWidth <= 0) return null;
    if (!toxic) return base;
    const cacheKey = `${this.pack.scale}_${key}`;
    const cached = this.toxicBloodCache.get(cacheKey);
    if (cached) return cached;
    const c = document.createElement('canvas');
    c.width = base.naturalWidth;
    c.height = base.naturalHeight;
    const g = c.getContext('2d')!;
    g.filter = 'hue-rotate(112deg) saturate(1.25) brightness(1.06)';
    g.drawImage(base, 0, 0);
    g.filter = 'none';
    this.toxicBloodCache.set(cacheKey, c);
    return c;
  }

  /** Returns a 100% unified, tightly cropped CS-style 4x HD comic-vector gun silhouette for ALL 6 weapons! */
  private getKillFeedWeaponIcon(weapon: number): HTMLCanvasElement {
    const cached = this.kfWeaponIcons.get(weapon);
    if (cached) return cached;

    // Tight 120x40 canvas (3:1 aspect) — every weapon spans ~x=4..116 with ZERO dead side margins!
    const cw = 120;
    const ch = 40;
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.lineJoin = 'round';
    g.lineCap = 'round';

    if (weapon === 0) {
      // 0: CHAINSAW — yellow motor + toothed steel blade with crimson blood tip
      g.fillStyle = '#000';
      for (let x = 48; x <= 108; x += 9) {
        g.fillRect(x, 8, 5, 6);
        g.fillRect(x + 2, 26, 5, 6);
      }
      g.fillStyle = '#e2e8f0';
      for (let x = 49; x <= 107; x += 9) {
        g.fillRect(x, 9, 3, 4);
        g.fillRect(x + 2, 27, 3, 4);
      }
      g.beginPath();
      g.roundRect(44, 11, 72, 18, [2, 9, 9, 2]);
      g.fillStyle = '#cbd5e1';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#94a3b8';
      g.fillRect(52, 18, 44, 4);
      g.fillStyle = '#ef4444';
      g.beginPath();
      g.arc(107, 20, 4.8, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.roundRect(5, 11, 16, 19, 4);
      g.lineWidth = 4.5;
      g.strokeStyle = '#000';
      g.stroke();
      g.lineWidth = 2.2;
      g.strokeStyle = '#78350f';
      g.stroke();
      g.beginPath();
      g.roundRect(18, 7, 30, 26, 5);
      g.fillStyle = '#facc15';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#ca8a04';
      g.fillRect(22, 22, 22, 8);
      g.fillStyle = '#475569';
      g.fillRect(28, 3, 15, 6);
      g.lineWidth = 2.6;
      g.strokeRect(28, 3, 15, 6);
    } else if (weapon === 1) {
      // 1: MACHINEGUN (AK-47) — wood stock, curved mag, steel receiver & sight
      g.beginPath();
      g.moveTo(4, 18);
      g.lineTo(32, 12);
      g.lineTo(32, 23);
      g.lineTo(4, 30);
      g.closePath();
      g.fillStyle = '#b45309';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.moveTo(60, 20);
      g.quadraticCurveTo(67, 33, 76, 37);
      g.lineTo(65, 38);
      g.quadraticCurveTo(55, 32, 51, 20);
      g.closePath();
      g.fillStyle = '#ca8a04';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.moveTo(38, 21);
      g.lineTo(45, 21);
      g.lineTo(41, 34);
      g.lineTo(33, 33);
      g.closePath();
      g.fillStyle = '#78350f';
      g.fill();
      g.lineWidth = 3.2;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.roundRect(30, 9, 46, 13, 2);
      g.fillStyle = '#94a3b8';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#e2e8f0';
      g.fillRect(34, 12, 38, 3);
      g.beginPath();
      g.roundRect(72, 11, 22, 10, 2);
      g.fillStyle = '#d97706';
      g.fill();
      g.lineWidth = 3.2;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#cbd5e1';
      g.fillRect(94, 13, 22, 5);
      g.lineWidth = 2.8;
      g.strokeRect(94, 13, 22, 5);
      g.fillStyle = '#e2e8f0';
      g.fillRect(107, 6, 5, 8);
      g.lineWidth = 2.4;
      g.strokeRect(107, 6, 5, 8);
    } else if (weapon === 2) {
      // 2: PUMP SHOTGUN — curved wood grip, long heavy steel barrel & wood pump slide
      g.beginPath();
      g.moveTo(5, 29);
      g.quadraticCurveTo(14, 15, 34, 13);
      g.lineTo(34, 24);
      g.quadraticCurveTo(22, 24, 15, 35);
      g.closePath();
      g.fillStyle = '#b45309';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#000';
      g.stroke();
      // Under-barrel tube
      g.fillStyle = '#64748b';
      g.fillRect(58, 19, 48, 6);
      g.lineWidth = 3;
      g.strokeRect(58, 19, 48, 6);
      // Long top barrel
      g.beginPath();
      g.roundRect(32, 11, 84, 9, 2);
      g.fillStyle = '#cbd5e1';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#f8fafc';
      g.fillRect(36, 13, 74, 2.5);
      // Receiver
      g.beginPath();
      g.roundRect(31, 11, 29, 14, 2);
      g.fillStyle = '#94a3b8';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      // Wood pump slide
      g.beginPath();
      g.roundRect(66, 18, 28, 10, 3);
      g.fillStyle = '#d97706';
      g.fill();
      g.lineWidth = 3.3;
      g.strokeStyle = '#000';
      g.stroke();
      // Muzzle bead
      g.fillStyle = '#ffe84d';
      g.fillRect(111, 7, 4, 5);
      g.lineWidth = 2;
      g.strokeRect(111, 7, 4, 5);
    } else if (weapon === 3) {
      // 3: ROCKET LAUNCHER — olive/orange warhead tube + red-tipped rocket + ammo rack
      g.beginPath();
      g.roundRect(5, 11, 18, 18, 3);
      g.fillStyle = '#78350f';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      // Under-slung rocket magazine
      g.beginPath();
      g.roundRect(42, 22, 24, 14, 3);
      g.fillStyle = '#65a30d';
      g.fill();
      g.lineWidth = 3.2;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#dc2626';
      g.fillRect(54, 24, 10, 10);
      // Main launcher body
      g.beginPath();
      g.roundRect(18, 9, 78, 18, 4);
      g.fillStyle = '#94a3b8';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      // Heavy orange barrel shroud
      g.beginPath();
      g.roundRect(58, 7, 40, 22, 4);
      g.fillStyle = '#ea580c';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#facc15';
      g.fillRect(64, 11, 26, 5);
      // Protruding red-tipped warhead nose
      g.beginPath();
      g.moveTo(98, 10);
      g.quadraticCurveTo(116, 12, 116, 18);
      g.quadraticCurveTo(116, 24, 98, 26);
      g.closePath();
      g.fillStyle = '#ef4444';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
    } else if (weapon === 4) {
      // 4: PLASMA GUN — futuristic steel chassis + glowing cyan energy core + vented muzzle
      // Rear grip & stock
      g.beginPath();
      g.roundRect(5, 13, 20, 15, 3);
      g.fillStyle = '#92400e';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.moveTo(32, 24);
      g.lineTo(42, 24);
      g.lineTo(38, 36);
      g.lineTo(28, 35);
      g.closePath();
      g.fillStyle = '#78350f';
      g.fill();
      g.lineWidth = 3.2;
      g.strokeStyle = '#000';
      g.stroke();
      // Futuristic main hull
      g.beginPath();
      g.roundRect(22, 7, 68, 22, 7);
      g.fillStyle = '#64748b';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#cbd5e1';
      g.fillRect(28, 10, 56, 4);
      // Glowing cyan plasma energy cell window
      g.beginPath();
      g.roundRect(42, 13, 24, 12, 3);
      g.fillStyle = '#0284c7';
      g.fill();
      g.lineWidth = 2.8;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#38bdf8';
      g.fillRect(45, 15, 18, 8);
      g.fillStyle = '#e0f2fe';
      g.fillRect(49, 17, 10, 4);
      // Ribbed green/cyan plasma emitter barrel
      g.beginPath();
      g.roundRect(88, 11, 28, 14, 3);
      g.fillStyle = '#84cc16';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      g.fillStyle = '#38bdf8';
      g.fillRect(108, 14, 6, 8);
    } else if (weapon === 5) {
      // 5: RAILGUN — heavy silver dual-rail cannon + blazing gold/orange induction coils!
      // Rear stock & pistol grip
      g.beginPath();
      g.roundRect(4, 15, 22, 16, 3);
      g.fillStyle = '#92400e';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.moveTo(30, 26);
      g.lineTo(39, 26);
      g.lineTo(35, 37);
      g.lineTo(26, 36);
      g.closePath();
      g.fillStyle = '#78350f';
      g.fill();
      g.lineWidth = 3.2;
      g.strokeStyle = '#000';
      g.stroke();
      // Main breech housing
      g.beginPath();
      g.roundRect(22, 10, 32, 20, 4);
      g.fillStyle = '#94a3b8';
      g.fill();
      g.lineWidth = 3.6;
      g.strokeStyle = '#000';
      g.stroke();
      // Twin electromagnetic rails (top & bottom)
      g.beginPath();
      g.roundRect(50, 8, 66, 9, 2);
      g.fillStyle = '#e2e8f0';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      g.roundRect(50, 23, 66, 9, 2);
      g.fillStyle = '#cbd5e1';
      g.fill();
      g.lineWidth = 3.4;
      g.strokeStyle = '#000';
      g.stroke();
      // Blazing red/gold plasma induction core between the twin rails!
      g.fillStyle = '#ef4444';
      g.fillRect(52, 16, 60, 8);
      g.fillStyle = '#facc15';
      g.fillRect(56, 17.5, 54, 5);
      g.fillStyle = '#ffffff';
      g.fillRect(62, 19, 44, 2);
      // Vertical energy coil rings
      g.fillStyle = '#f97316';
      for (let x = 62; x <= 96; x += 14) {
        g.fillRect(x, 6, 6, 28);
        g.lineWidth = 2.4;
        g.strokeStyle = '#000';
        g.strokeRect(x, 6, 6, 28);
        g.fillStyle = '#fde047';
        g.fillRect(x + 1.5, 13, 3, 14);
        g.fillStyle = '#f97316';
      }
    } else if (weapon === 6) {
      // 6: FRAG GRENADE — iconic military pineapple frag + comic explosion burst rays!
      // Stylized comic blast star behind right side
      g.save();
      g.beginPath();
      const bx = 76;
      const by = 20;
      const rays = 8;
      for (let i = 0; i < rays * 2; i++) {
        const ang = (i / (rays * 2)) * Math.PI * 2;
        const rad = i % 2 === 0 ? 18 : 9;
        const px = bx + Math.cos(ang) * rad * 1.35;
        const py = by + Math.sin(ang) * rad;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillStyle = '#ff6b00';
      g.fill();
      g.lineWidth = 2.6;
      g.strokeStyle = '#000';
      g.stroke();
      g.beginPath();
      for (let i = 0; i < rays * 2; i++) {
        const ang = (i / (rays * 2)) * Math.PI * 2 + 0.2;
        const rad = i % 2 === 0 ? 11 : 5;
        const px = bx + Math.cos(ang) * rad * 1.25;
        const py = by + Math.sin(ang) * rad;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillStyle = '#fde047';
      g.fill();
      g.restore();

      // Crisp tilted real hand-inked military pineapple grenade PNG on left-center!
      const fragPng = this.getFragGrenadeSprite();
      g.save();
      g.translate(42, 21);
      g.rotate(-0.22);
      g.drawImage(fragPng, -17, -17, 34, 34);
      g.restore();
    } else if (weapon === 7) {
      // 7: AIRDROP CRUSH — heavy falling military supply crate PNG + downward impact burst!
      const cratePng = this.pack.images['airdrop_crate'];
      g.save();
      // Downward speed streaks above crate
      g.strokeStyle = '#fde047';
      g.lineWidth = 2.6;
      for (const sx of [46, 60, 74]) {
        g.beginPath();
        g.moveTo(sx, 2);
        g.lineTo(sx, 12);
        g.stroke();
      }
      if (cratePng && cratePng.complete && cratePng.naturalWidth > 0) {
        g.drawImage(cratePng, 40, 10, 40, 30);
      } else {
        g.fillStyle = '#fbbf24';
        g.fillRect(42, 12, 36, 26);
      }
      g.restore();
    }

    this.kfWeaponIcons.set(weapon, c);
    return c;
  }

  /** Authentic Hand-Inked Military Comic Pineapple Frag Grenade PNG Sprite (HD 64x64 / Classic 16x16 with fallback!) */
  private getFragGrenadeSprite(): HTMLImageElement | HTMLCanvasElement {
    const png = this.pack.images['frag_grenade'];
    if (png && png.complete && png.naturalWidth > 0) return png;
    if (this.fragSprite) return this.fragSprite;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.lineJoin = 'round';
    g.lineCap = 'round';

    g.translate(32, 36);

    // Yellow safety spoon lever wrapping right side
    g.beginPath();
    g.moveTo(5, -24);
    g.lineTo(18, -16);
    g.lineTo(20, 4);
    g.lineTo(13, 6);
    g.lineTo(11, -12);
    g.lineTo(4, -17);
    g.closePath();
    g.fillStyle = '#facc15';
    g.fill();
    g.lineWidth = 4.2;
    g.strokeStyle = '#000000';
    g.stroke();

    // Circular yellow pull-ring pin on left
    g.beginPath();
    g.arc(-13, -19, 6.8, 0, Math.PI * 2);
    g.lineWidth = 5;
    g.strokeStyle = '#000000';
    g.stroke();
    g.lineWidth = 2.6;
    g.strokeStyle = '#fde047';
    g.stroke();

    // Steel fuse neck
    g.fillStyle = '#94a3b8';
    g.fillRect(-8, -26, 16, 11);
    g.fillStyle = '#e2e8f0';
    g.fillRect(-5, -24, 5, 7);
    g.lineWidth = 4;
    g.strokeStyle = '#000000';
    g.strokeRect(-8, -26, 16, 11);

    // Olive-drab segmented pineapple shell body
    g.beginPath();
    g.ellipse(0, 3, 17, 20, 0, 0, Math.PI * 2);
    g.fillStyle = '#5d7018';
    g.fill();

    // Bottom-right comic shadow crescent
    g.save();
    g.clip();
    g.fillStyle = '#2b3609';
    g.beginPath();
    g.ellipse(7, 9, 16, 19, 0, 0, Math.PI * 2);
    g.fill();
    // Top-left bright olive highlight
    g.fillStyle = '#8ca629';
    g.beginPath();
    g.ellipse(-6, -3, 7, 13, -0.2, 0, Math.PI * 2);
    g.fill();
    // Pineapple waffle groove lines
    g.strokeStyle = '#1f2806';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(-17, -4); g.lineTo(17, -4);
    g.moveTo(-17, 6); g.lineTo(17, 6);
    g.moveTo(-6, -17); g.lineTo(-6, 23);
    g.moveTo(6, -17); g.lineTo(6, 23);
    g.stroke();
    g.restore();

    // Bold 2008-authentic outer comic black outline!
    g.beginPath();
    g.ellipse(0, 3, 17, 20, 0, 0, Math.PI * 2);
    g.lineWidth = 4.6;
    g.strokeStyle = '#000000';
    g.stroke();

    this.fragSprite = c;
    return c;
  }

  private getRealArenaPreviewCanvas(level: LevelData, mapIndex: number): HTMLCanvasElement {
    const key = `${mapIndex}_${level.width}_${level.height}`;
    const cached = this.previewCache.get(key);
    if (cached) return cached;

    // Render the REAL in-game HD arena panorama (actual background + bridges + girders + clouds + flags!)
    const hdPack = this.assets.hd;
    const S = hdPack.scale;
    const theme = (mapIndex % 4) as 0 | 1 | 2 | 3;
    const tileSheet = hdPack.tileSheets[theme] ?? hdPack.tileSheets[0];
    const bg = hdPack.bgImages[theme] ?? hdPack.bgImages[0];

    const worldW = level.width * 16;
    const worldH = level.height * 16;
    // Crisp high-DPI panorama buffer (0.5x world -> 1024x160 for 128x20 maps, ultra sharp!)
    const scale = 0.5;
    const cw = Math.max(320, Math.round(worldW * scale));
    const ch = Math.max(80, Math.round(worldH * scale));
    const off = document.createElement('canvas');
    off.width = cw;
    off.height = ch;
    const octx = off.getContext('2d')!;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';

    // 1. Real HD Arena Background tiled cleanly across the full width (all 4 themes natively seamless!)
    if (bg) {
      const bgScale = ch / bg.height;
      const drawW = Math.ceil(bg.width * bgScale);
      for (let bx = 0; bx < cw; bx += drawW) {
        octx.drawImage(bg, bx, 0, drawW + 1, ch);
      }
      // Subtle dark contrast glaze so bridges & platforms pop razor-sharp
      octx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      octx.fillRect(0, 0, cw, ch);
    } else {
      octx.fillStyle = theme === 0 ? '#1b0b34' : theme === 2 ? '#0d1e2d' : theme === 3 ? '#102418' : '#2c1d12';
      octx.fillRect(0, 0, cw, ch);
    }

    // 2. Real HD Map Tiles (bridges, snow/toxic decks, brick foundations, columns, clouds!)
    if (tileSheet) {
      for (let col = 0; col < level.width; col++) {
        const wx = col << 4;
        for (let row = 0; row < level.height; row++) {
          const tid = level.tiles[col][row];
          if (tid === 0) continue;
          const td = this.assets.data.tiles[tid];
          if (!td || td.sw <= 0 || td.sh <= 0) continue;
          const wy = row << 4;
          octx.drawImage(
            tileSheet,
            td.sx * S,
            td.sy * S,
            td.sw * S,
            td.sh * S,
            (wx + td.dx) * scale,
            (wy + td.dy) * scale,
            td.sw * scale,
            td.sh * scale
          );
        }
      }
    }

    // 3. Real CTF Flag Beacons on CTF-capable arenas (0..4 and 11..14)
    if (mapIndex < 5 || mapIndex >= 11) {
      const bases = [
        { pos: level.flagBase[0], col: '#3b82f6', glow: 'rgba(59,130,246,0.55)' },
        { pos: level.flagBase[1], col: '#ef4444', glow: 'rgba(239,68,68,0.55)' },
      ];
      for (const b of bases) {
        if (!b.pos) continue;
        const fx = b.pos[0] * scale;
        const fy = b.pos[1] * scale;
        octx.save();
        octx.fillStyle = b.glow;
        octx.beginPath();
        octx.arc(fx, fy - 5, 9, 0, Math.PI * 2);
        octx.fill();
        // Flag pole + pennant
        octx.fillStyle = '#ffffff';
        octx.fillRect(fx - 1, fy - 14, 2, 14);
        octx.fillStyle = b.col;
        octx.beginPath();
        octx.moveTo(fx + 1, fy - 14);
        octx.lineTo(fx + 11, fy - 10);
        octx.lineTo(fx + 1, fy - 6);
        octx.closePath();
        octx.fill();
        octx.strokeStyle = '#000';
        octx.lineWidth = 1;
        octx.stroke();
        octx.restore();
      }
    }

    // 4. Subtle Quad Damage cyan diamond beacon
    for (const pk of level.pickups) {
      if (pk.type !== 7) continue;
      const px = pk.tileX * 16 * scale;
      const py = pk.tileY * 16 * scale;
      octx.save();
      octx.fillStyle = '#38bdf8';
      octx.strokeStyle = '#000';
      octx.lineWidth = 1.5;
      octx.beginPath();
      octx.moveTo(px, py - 5);
      octx.lineTo(px + 5, py);
      octx.lineTo(px, py + 5);
      octx.lineTo(px - 5, py);
      octx.closePath();
      octx.fill();
      octx.stroke();
      octx.restore();
    }

    this.previewCache.set(key, off);
    return off;
  }

  renderArenaPreview(target: HTMLCanvasElement, level: LevelData, mapIndex: number): void {
    const pctx = target.getContext('2d');
    if (!pctx) return;
    const w = target.width;
    const h = target.height;
    const pano = this.getRealArenaPreviewCanvas(level, mapIndex);

    pctx.save();
    pctx.clearRect(0, 0, w, h);
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    // Fill entire preview frame cleanly showing the full real arena panorama
    pctx.drawImage(pano, 0, 0, pano.width, pano.height, 0, 0, w, h);
    // Subtle crisp inner vignette framing
    const vig = pctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(0,0,0,0.22)');
    vig.addColorStop(0.18, 'rgba(0,0,0,0)');
    vig.addColorStop(0.84, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.32)');
    pctx.fillStyle = vig;
    pctx.fillRect(0, 0, w, h);
    pctx.restore();
  }

  private getRadarMapCanvas(level: LevelData): HTMLCanvasElement {
    if (this.radarCacheLevel === level && this.radarCacheCanvas) {
      return this.radarCacheCanvas;
    }
    const c = document.createElement('canvas');
    c.width = level.width;
    c.height = level.height;
    const rctx = c.getContext('2d')!;
    rctx.fillStyle = '#091003';
    rctx.fillRect(0, 0, c.width, c.height);
    for (let x = 0; x < level.width; x++) {
      for (let y = 0; y < level.height; y++) {
        const tid = level.tiles[x][y];
        if (tid === 0) continue;
        const td = this.assets.data.tiles[tid];
        if (td && td.floorOffset !== 0) {
          rctx.fillStyle = '#5f8a1e';
          rctx.fillRect(x, y, 1, 1);
        } else {
          rctx.fillStyle = '#253809';
          rctx.fillRect(x, y, 1, 1);
        }
      }
    }
    this.radarCacheLevel = level;
    this.radarCacheCanvas = c;
    return c;
  }

  private getHillPalette(h: HillSnapshot, nowMs: number): {
    main: string;
    bright: string;
    dark: string;
    rgb: string;
    statusText: string;
  } {
    if (h.contested) {
      const flash = Math.sin(nowMs * 0.028) > 0;
      return {
        main: flash ? '#ff7b00' : '#ff2e1f',
        bright: '#fff3b0',
        dark: '#7c1d05',
        rgb: flash ? '255, 123, 0' : '255, 46, 31',
        statusText: 'CONTESTED!',
      };
    }
    if (h.ownerTeam === 0) {
      return {
        main: '#38bdf8',
        bright: '#e0f2fe',
        dark: '#0c4a6e',
        rgb: '56, 189, 248',
        statusText: 'SOLDIERS ZONE',
      };
    }
    if (h.ownerTeam === 1) {
      return {
        main: '#ff3b30',
        bright: '#fecaca',
        dark: '#7f1d1d',
        rgb: '255, 59, 48',
        statusText: 'MUTANTS ZONE',
      };
    }
    if (h.ownerTeam === 2) {
      return {
        main: '#ffe84d',
        bright: '#fef9c3',
        dark: '#713f12',
        rgb: '255, 232, 77',
        statusText: 'HILL HELD',
      };
    }
    return {
      main: '#a5f3fc',
      bright: '#ffffff',
      dark: '#164e63',
      rgb: '165, 243, 252',
      statusText: 'CAPTURE ZONE',
    };
  }

  /**
   * Call of Duty Hardpoint × Industrial Comic Arcade Capture Zone:
   * Steel bolted emitter pylons, scrolling 45° electric hatched forcefield curtain,
   * live crackling plasma lightning arc, rising sparks, inward floor chevrons & tactical overhead plate!
   */
  private drawHillCaptureZone(
    ctx: CanvasRenderingContext2D,
    h: HillSnapshot,
    cf: number,
    cg: number,
    S: number,
    nowMs: number
  ): void {
    const pal = this.getHillPalette(h, nowMs);
    const hx = (h.x - cf) * S;
    const hy = (h.y - cg) * S;
    const hr = h.radius * S;
    const zoneH = 48 * S;
    const topY = hy - zoneH;
    const leftX = hx - hr;
    const rightX = hx + hr;
    const width = hr * 2;
    const pulse = 0.72 + 0.28 * Math.sin(nowMs * 0.01);

    ctx.save();

    // 1. Clipped Electric Volumetric Forcefield + Scrolling 45° Diagonal Hardpoint Hatching!
    ctx.save();
    ctx.beginPath();
    ctx.rect(leftX, topY, width, zoneH + 2 * S);
    ctx.clip();

    // Base glowing vertical plasma shaft
    const shaftGrad = ctx.createLinearGradient(hx, topY, hx, hy + 2 * S);
    shaftGrad.addColorStop(0, `rgba(${pal.rgb}, 0.03)`);
    shaftGrad.addColorStop(0.55, `rgba(${pal.rgb}, 0.16)`);
    shaftGrad.addColorStop(1, `rgba(${pal.rgb}, 0.42)`);
    ctx.fillStyle = shaftGrad;
    ctx.fillRect(leftX, topY, width, zoneH + 2 * S);

    // Animated diagonal electric scan-stripes (Call of Duty Hardpoint electric curtain!)
    const stripeSpacing = 11 * S;
    const scrollPx = ((nowMs * 0.038 * S) % stripeSpacing);
    ctx.strokeStyle = `rgba(${pal.rgb}, ${(0.22 + 0.14 * pulse).toFixed(2)})`;
    ctx.lineWidth = Math.max(1.2, 1.3 * S);
    ctx.beginPath();
    for (let x = leftX - zoneH - stripeSpacing; x < rightX + stripeSpacing; x += stripeSpacing) {
      const sx0 = x + scrollPx;
      ctx.moveTo(sx0, hy + 2 * S);
      ctx.lineTo(sx0 + zoneH * 0.85, topY);
    }
    ctx.stroke();

    // Counter-diagonal faint tech grid
    ctx.strokeStyle = `rgba(${pal.rgb}, 0.11)`;
    ctx.lineWidth = Math.max(1, 0.8 * S);
    ctx.beginPath();
    for (let x = leftX - zoneH; x < rightX + zoneH; x += stripeSpacing * 2) {
      const sx0 = x - scrollPx * 0.5;
      ctx.moveTo(sx0, topY);
      ctx.lineTo(sx0 + zoneH * 0.85, hy + 2 * S);
    }
    ctx.stroke();

    // Rising horizontal hologram scanline wave
    const sweepFrac = ((nowMs * 0.00075) % 1);
    const sweepY = hy - sweepFrac * zoneH;
    const sweepGrad = ctx.createLinearGradient(hx, sweepY - 5 * S, hx, sweepY + 4 * S);
    sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
    sweepGrad.addColorStop(0.5, `rgba(${pal.rgb}, 0.48)`);
    sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(leftX, sweepY - 5 * S, width, 9 * S);

    // Rising electric energy sparks inside the zone
    for (let i = 0; i < 8; i++) {
      const seed = i * 1.73 + 0.4;
      const life = ((nowMs * 0.00055 + seed) % 1);
      const px = leftX + ((Math.sin(seed * 9.1) * 0.44 + 0.5) * width) + Math.sin(nowMs * 0.006 + i) * 3 * S;
      const py = hy - life * zoneH;
      const alpha = Math.sin(life * Math.PI) * 0.9;
      ctx.fillStyle = i % 2 === 0 ? pal.bright : pal.main;
      ctx.globalAlpha = alpha;
      const sz = (1.3 + (i % 3) * 0.45) * S;
      ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz * 1.5);
    }
    ctx.restore();

    // 2. Live Crackling Electric Lightning Arc connecting the Left & Right Emitter Pylons!
    const arcY = topY + 4 * S;
    const segs = 12;
    const timeStep = Math.floor(nowMs / 55);
    const drawBolt = (amp: number, color: string, lw: number, glow: number) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(leftX + 2 * S, arcY);
      for (let i = 1; i < segs; i++) {
        const frac = i / segs;
        const bx = leftX + 2 * S + frac * (width - 4 * S);
        const jitter = Math.sin(timeStep * 13.7 + i * 4.3 + amp) * amp * S;
        ctx.lineTo(bx, arcY + jitter);
      }
      ctx.lineTo(rightX - 2 * S, arcY);
      if (glow > 0) {
        // Zero-shadowBlur 2-pass neon halo (25x faster than 40px Gaussian shadowBlur!)
        ctx.save();
        ctx.globalAlpha = 0.26;
        ctx.lineWidth = lw * 2.8;
        ctx.stroke();
        ctx.restore();
      }
      ctx.stroke();
      ctx.restore();
    };
    const boltAmp = h.contested ? 3.8 : 2.1;
    drawBolt(boltAmp, pal.main, Math.max(2, 2.2 * S), 10 * S);
    drawBolt(boltAmp * 0.65, pal.bright, Math.max(1, 0.95 * S), 0);

    // 3. Holographic Industrial Floor Capture Strip + Scrolling Inward Chevrons (>>>  <<<)
    const padH = 4.5 * S;
    ctx.fillStyle = '#090d03';
    ctx.fillRect(leftX, hy - 1.5 * S, width, padH);
    ctx.fillStyle = `rgba(${pal.rgb}, ${(0.75 + 0.25 * pulse).toFixed(2)})`;
    ctx.fillRect(leftX + 1 * S, hy - 0.5 * S, width - 2 * S, padH - 2 * S);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(1, 0.9 * S);
    ctx.strokeRect(leftX, hy - 1.5 * S, width, padH);

    // Animated chevrons sliding inward toward center of zone
    const chevStep = 10 * S;
    const chevOff = (nowMs * 0.028 * S) % chevStep;
    ctx.strokeStyle = pal.bright;
    ctx.lineWidth = Math.max(1.2, 1.1 * S);
    ctx.beginPath();
    for (let d = chevOff; d < hr - 8 * S; d += chevStep) {
      // Left side '>' pointing right
      const lx = leftX + 6 * S + d;
      ctx.moveTo(lx - 2 * S, hy - 1.2 * S);
      ctx.lineTo(lx + 1.2 * S, hy + 0.6 * S);
      ctx.lineTo(lx - 2 * S, hy + 2.4 * S);
      // Right side '<' pointing left
      const rx = rightX - 6 * S - d;
      ctx.moveTo(rx + 2 * S, hy - 1.2 * S);
      ctx.lineTo(rx - 1.2 * S, hy + 0.6 * S);
      ctx.lineTo(rx + 2 * S, hy + 2.4 * S);
    }
    ctx.stroke();

    // 4. Industrial Bolted Steel Emitter Pylons (Left & Right — matches Total Tournament comic style!)
    const drawPylon = (px: number) => {
      const pw = 6.5 * S;
      const ph = 20 * S;
      const baseTop = hy - ph;
      // Vertical energy guide beam up to top arc
      ctx.save();
      ctx.strokeStyle = `rgba(${pal.rgb}, 0.65)`;
      ctx.lineWidth = Math.max(1.5, 1.4 * S);
      ctx.setLineDash([3 * S, 2.5 * S]);
      ctx.lineDashOffset = -(nowMs * 0.03 * S);
      ctx.beginPath();
      ctx.moveTo(px, baseTop);
      ctx.lineTo(px, arcY);
      ctx.stroke();
      ctx.restore();

      // Top plasma emitter node orb at arc height (pre-baked glow stamp, zero shadowBlur!)
      ctx.save();
      const rgbParts = pal.rgb.split(',').map((v) => Number(v.trim()) || 0);
      this.drawGlowStamp(ctx, px, arcY, 10 * S, rgbParts[0], rgbParts[1], rgbParts[2], 0.72);
      ctx.fillStyle = pal.main;
      ctx.beginPath();
      ctx.arc(px, arcY, 3.2 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.bright;
      ctx.beginPath();
      ctx.arc(px, arcY, 1.5 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(1, 0.8 * S);
      ctx.beginPath();
      ctx.arc(px, arcY, 3.2 * S, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Heavy bolted steel base tower
      ctx.fillStyle = '#334214';
      ctx.fillRect(px - pw * 0.5, baseTop, pw, ph + 2 * S);
      ctx.fillStyle = '#5c7322';
      ctx.fillRect(px - pw * 0.5 + 1 * S, baseTop + 1 * S, pw * 0.35, ph);
      // Hazard yellow-black base cap
      ctx.fillStyle = '#facc15';
      ctx.fillRect(px - pw * 0.72, hy - 3.5 * S, pw * 1.44, 5.5 * S);
      ctx.fillStyle = '#111';
      ctx.fillRect(px - pw * 0.35, hy - 3.5 * S, pw * 0.32, 5.5 * S);
      ctx.fillRect(px + pw * 0.25, hy - 3.5 * S, pw * 0.3, 5.5 * S);
      // Glowing vertical core slit inside pylon
      ctx.fillStyle = pal.main;
      ctx.fillRect(px - 1.1 * S, baseTop + 3 * S, 2.2 * S, ph - 8 * S);
      // Crisp comic black outlines
      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(1, 1.0 * S);
      ctx.strokeRect(px - pw * 0.5, baseTop, pw, ph + 2 * S);
      ctx.strokeRect(px - pw * 0.72, hy - 3.5 * S, pw * 1.44, 5.5 * S);
    };
    drawPylon(leftX);
    drawPylon(rightX);

    // 5. Overhead Tactical Industrial Status Plate (with glowing beacon diamond + countdown!)
    const badgeY = topY - 12 * S;
    ctx.font = `900 ${Math.round(7.2 * S)}px "Impact", "Arial Black", sans-serif`;
    const statusLabel = `${pal.statusText}  ${h.rotateSec}S`;
    const textW = ctx.measureText(statusLabel).width;
    const plateW = textW + 22 * S;
    const plateH = 12 * S;
    const plateX = hx - plateW * 0.5;

    ctx.fillStyle = 'rgba(10, 16, 3, 0.92)';
    ctx.fillRect(plateX, badgeY, plateW, plateH);
    // Colored side accent rails
    ctx.fillStyle = pal.main;
    ctx.fillRect(plateX, badgeY, 3 * S, plateH);
    ctx.fillRect(plateX + plateW - 3 * S, badgeY, 3 * S, plateH);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(1.2, 1.1 * S);
    ctx.strokeRect(plateX, badgeY, plateW, plateH);

    // Glowing mini diamond beacon icon inside plate
    const iconX = plateX + 8.5 * S;
    const iconY = badgeY + plateH * 0.5;
    ctx.fillStyle = pal.main;
    ctx.beginPath();
    ctx.moveTo(iconX, iconY - 3 * S);
    ctx.lineTo(iconX + 3 * S, iconY);
    ctx.lineTo(iconX, iconY + 3 * S);
    ctx.lineTo(iconX - 3 * S, iconY);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(1.2, 1.1 * S);
    ctx.strokeText(statusLabel, plateX + 14.5 * S, badgeY + plateH * 0.54);
    ctx.fillStyle = pal.bright;
    ctx.fillText(statusLabel, plateX + 14.5 * S, badgeY + plateH * 0.54);

    ctx.restore();
  }

  /** Foreground translucent energy veil drawn OVER fighters standing inside KOTH Capture Zone so they look immersed INSIDE it! */
  private drawHillZoneForeground(
    ctx: CanvasRenderingContext2D,
    h: HillSnapshot,
    cf: number,
    cg: number,
    S: number,
    nowMs: number
  ): void {
    const hx = (h.x - cf) * S;
    const hy = (h.y - cg) * S;
    const r = h.radius * S;
    const zoneH = 54 * S;
    const leftX = hx - r;
    const rightX = hx + r;
    const topY = hy - zoneH;
    const pal = this.getHillPalette(h, nowMs);
    const pulse = 0.78 + 0.22 * Math.sin(nowMs * 0.008);

    ctx.save();
    // 1. Translucent foreground energy atmosphere washing gently across fighters inside the zone
    const fgGrad = ctx.createLinearGradient(0, hy, 0, topY);
    fgGrad.addColorStop(0, `rgba(${pal.rgb}, ${(0.22 * pulse).toFixed(2)})`);
    fgGrad.addColorStop(0.55, `rgba(${pal.rgb}, ${(0.13 * pulse).toFixed(2)})`);
    fgGrad.addColorStop(1, `rgba(${pal.rgb}, 0.02)`);
    ctx.fillStyle = fgGrad;
    ctx.fillRect(leftX, topY, r * 2, zoneH);

    // 2. Foreground diagonal holographic energy scanlines passing IN FRONT of fighters!
    ctx.save();
    ctx.beginPath();
    ctx.rect(leftX, topY, r * 2, zoneH);
    ctx.clip();
    ctx.strokeStyle = `rgba(${pal.rgb}, ${(0.2 * pulse).toFixed(2)})`;
    ctx.lineWidth = Math.max(1, 1.1 * S);
    const scanShift = (nowMs * 0.028 * S) % (12 * S);
    for (let sx = leftX - zoneH + scanShift; sx < rightX + zoneH; sx += 12 * S) {
      ctx.beginPath();
      ctx.moveTo(sx, hy);
      ctx.lineTo(sx + zoneH * 0.45, topY);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Crisp glowing foreground horizontal perimeter beam at floor edge
    ctx.strokeStyle = `rgba(${pal.rgb}, ${(0.72 * pulse).toFixed(2)})`;
    ctx.lineWidth = Math.max(1.2, 1.4 * S);
    ctx.beginPath();
    ctx.moveTo(leftX + 3 * S, hy - 0.8 * S);
    ctx.lineTo(rightX - 3 * S, hy - 0.8 * S);
    ctx.stroke();
    ctx.restore();
  }

  /** Subtle electric rim shimmer & ambient zone light wash on a fighter capturing the Hill Zone */
  private drawZoneFighterShimmer(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    h: HillSnapshot,
    S: number,
    nowMs: number
  ): void {
    const pal = this.getHillPalette(h, nowMs);
    ctx.save();
    // Soft ambient tinted veil glazing the fighter's silhouette so they absorb the zone's color naturally!
    const cx = sx * S;
    const cy = (sy - unitH * 0.48) * S;
    const rad = Math.max(halfW + 3, unitH * 0.56) * S;
    const g = ctx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    g.addColorStop(0, `rgba(${pal.rgb}, 0.28)`);
    g.addColorStop(0.65, `rgba(${pal.rgb}, 0.16)`);
    g.addColorStop(1, `rgba(${pal.rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();

    // 3 quick rising electric motes hugging the fighter
    for (let i = 0; i < 3; i++) {
      const p = ((nowMs * 0.0014 + i * 0.33) % 1);
      const mx = (sx + Math.sin(nowMs * 0.01 + i * 2.1) * (halfW * 0.65)) * S;
      const my = (sy - p * unitH) * S;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      ctx.fillStyle = i === 0 ? pal.bright : pal.main;
      ctx.fillRect(mx - 1 * S, my - 1.5 * S, 2 * S, 3 * S);
    }
    ctx.restore();
  }

  /** Sci-Fi Tactical Spawn Shield Back Aura & Floor Projector Ring (1 GPU glow stamp, zero clip/loops!) */
  private drawSpawnShieldBack(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    protectTicks: number,
    S: number,
    nowMs: number
  ): void {
    const expiring = protectTicks < 12;
    const flicker = expiring ? (Math.sin(nowMs * 0.045) > -0.2 ? 0.85 : 0.25) : 1;
    const cx = sx * S;
    const cy = (sy - 18.75) * S;

    ctx.save();
    ctx.globalAlpha = flicker;
    // Soft translucent inner glow behind fighter (snug 1:1 match to fx_shield.png!)
    this.drawGlowStamp(
      ctx,
      cx,
      cy,
      20 * S,
      expiring ? 250 : 56,
      expiring ? 204 : 189,
      expiring ? 21 : 248,
      0.22
    );

    // Holographic base projector ring beneath fighter's boots
    ctx.strokeStyle = expiring ? '#facc15' : '#38bdf8';
    ctx.lineWidth = Math.max(1.2, 1.0 * S);
    ctx.beginPath();
    ctx.ellipse(cx, (sy + 0.8) * S, 16.5 * S, 3.0 * S, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  /** Hand-Inked Comic-Metal Hexagonal Energy Shield Bubble (Front Layer — exact 1:1 snug 39x46.5 logical fit!) */
  private drawSpawnShieldFront(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    _halfW: number,
    _unitH: number,
    protectTicks: number,
    S: number,
    nowMs: number
  ): void {
    const expiring = protectTicks < 12;
    const flicker = expiring ? (Math.sin(nowMs * 0.045) > -0.2 ? 0.94 : 0.25) : 0.96;
    const pulse = 1 + Math.sin(nowMs * 0.008) * 0.02;
    const cx = sx * S;
    const cy = (sy - 18.75) * S;
    const dw = 39 * pulse * S;
    const dh = 46.5 * pulse * S;

    ctx.save();
    ctx.globalAlpha = flicker;
    const shieldSheet = this.pack.images['fx_shield'];
    if (shieldSheet && shieldSheet.complete && shieldSheet.naturalWidth > 0) {
      const cw = shieldSheet.naturalWidth >> 1;
      const ch = shieldSheet.naturalHeight;
      const cell = expiring ? 1 : 0; // 0 = Cyan Active Shield, 1 = Gold Expiring Warning Shield!
      ctx.drawImage(shieldSheet, cell * cw, 0, cw, ch, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    } else {
      ctx.strokeStyle = expiring ? '#ffe84d' : '#38bdf8';
      ctx.lineWidth = Math.max(1.4, 1.2 * S);
      ctx.beginPath();
      ctx.ellipse(cx, cy, dw * 0.44, dh * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Crisp, ultra-readable snug comic steel plate perched directly above a fighter's HP bar (matching GG bubble readability!) */
  private drawComicTagPlate(
    ctx: CanvasRenderingContext2D,
    cx: number,
    hpTopY: number,
    S: number,
    label: string,
    bgHex: string,
    borderHex: string,
    textHex: string,
    drawCrown = false
  ): void {
    ctx.save();
    ctx.font = `900 ${Math.round(7.4 * S)}px "Segoe UI", "Trebuchet MS", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width + 9 * S;
    const th = 10.5 * S;
    const bx = cx - tw * 0.5;
    const by = hpTopY - th - 2.2 * S; // Snug 2.2px standard gap above the health bar!
    const midY = by + th * 0.52;

    // Thick comic outer ink + solid military plate + colored accent rim
    ctx.fillStyle = '#000000';
    ctx.fillRect(bx - 1.1 * S, by - 1.1 * S, tw + 2.2 * S, th + 2.2 * S);
    ctx.fillStyle = bgHex;
    ctx.fillRect(bx, by, tw, th);
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = Math.max(1, 0.85 * S);
    ctx.strokeRect(bx + 0.4 * S, by + 0.4 * S, tw - 0.8 * S, th - 0.8 * S);

    // Crisp high-contrast text (zero muddiness!)
    ctx.lineWidth = Math.max(1.2, 1.0 * S);
    ctx.strokeStyle = '#000000';
    ctx.strokeText(label, cx, midY);
    ctx.fillStyle = textHex;
    ctx.fillText(label, cx, midY);

    if (drawCrown) {
      const crW = 9.5 * S;
      const crH = 5.0 * S;
      const crY = by - 1.2 * S;
      ctx.beginPath();
      ctx.moveTo(cx - crW * 0.5, crY);
      ctx.lineTo(cx - crW * 0.5, crY - crH * 0.85);
      ctx.lineTo(cx - crW * 0.18, crY - crH * 0.32);
      ctx.lineTo(cx, crY - crH);
      ctx.lineTo(cx + crW * 0.18, crY - crH * 0.32);
      ctx.lineTo(cx + crW * 0.5, crY - crH * 0.85);
      ctx.lineTo(cx + crW * 0.5, crY);
      ctx.closePath();
      ctx.fillStyle = '#ffe84d';
      ctx.fill();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1, 0.75 * S);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Blazing Golden-Amber Boss Aura & Natural Rising Fire Embers + Snug BOSS Plate for Juggernaut Mode */
  private drawJuggernautAura(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    S: number,
    nowMs: number
  ): void {
    const cx = sx * S;
    const baseY = sy * S;
    const bodyCy = (sy - unitH * 0.5) * S;
    const hpTopY = (sy - unitH - 10) * S;
    const t = nowMs * 0.0032;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1. Warm pulsating golden-amber Boss heat aura behind the armored Juggernaut!
    this.drawGlowStamp(ctx, cx, bodyCy, (24 + pulse * 3) * S, 255, 160, 24, 0.34 + pulse * 0.12);
    this.drawGlowStamp(ctx, cx, baseY - 6 * S, 16 * S, 255, 110, 16, 0.24);

    // 2. Natural swirling fiery glowing embers drifting upward along heat currents (zero crude vector diamonds!)
    for (let i = 0; i < 9; i++) {
      const cycle = (t + i * 0.37) % 1;
      const alpha = Math.sin(cycle * Math.PI);
      if (alpha <= 0.05) continue;
      const side = (i % 2 === 0 ? -1 : 1) * (0.45 + ((i * 37) % 10) * 0.075);
      const sway = Math.sin(cycle * 7.5 + i * 2.1) * 3.8 * S;
      const ex = cx + side * (halfW + 3) * S + sway;
      const ey = baseY - (2 + cycle * (unitH + 8)) * S;
      const emberR = (1.1 + (1 - cycle) * 1.1) * S;

      // Soft warm fiery halo around each rising spark
      this.drawGlowStamp(ctx, ex, ey, emberR * 3.6, 255, i % 3 === 0 ? 210 : 120, 20, alpha * 0.58);
      // Crisp glowing hot spark core (elongated subtly along upward drift!)
      ctx.globalAlpha = alpha * 0.95;
      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#fef08a' : '#fb923c';
      ctx.beginPath();
      ctx.ellipse(ex, ey, emberR * 0.65, emberR * 1.15, sway * 0.02, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this.drawComicTagPlate(ctx, cx, hpTopY, S, '★ BOSS', '#5c1404', '#ffe84d', '#ffe84d', true);
  }

  /** Hand-Inked Comic Golden-Crimson Bounty Sparks & Crown Plate for Gun Game Final Tier */
  private drawGunLeaderAura(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    S: number,
    nowMs: number
  ): void {
    const cx = sx * S;
    const baseY = sy * S;
    const hpTopY = (sy - unitH - 10) * S;
    const t = nowMs * 0.009;

    ctx.save();
    // Comic corner target brackets framing the bounty fighter (crisp military HUD, zero blurry glow!)
    const padX = (halfW + 3.5) * S;
    const topY = (sy - unitH - 2) * S;
    const brk = 5.5 * S;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2.2, 2.0 * S);
    const drawBrackets = () => {
      ctx.beginPath();
      // Top-left
      ctx.moveTo(cx - padX, topY + brk); ctx.lineTo(cx - padX, topY); ctx.lineTo(cx - padX + brk, topY);
      // Top-right
      ctx.moveTo(cx + padX - brk, topY); ctx.lineTo(cx + padX, topY); ctx.lineTo(cx + padX, topY + brk);
      // Bottom-left
      ctx.moveTo(cx - padX, baseY - brk); ctx.lineTo(cx - padX, baseY); ctx.lineTo(cx - padX + brk, baseY);
      // Bottom-right
      ctx.moveTo(cx + padX - brk, baseY); ctx.lineTo(cx + padX, baseY); ctx.lineTo(cx + padX, baseY - brk);
      ctx.stroke();
    };
    drawBrackets();
    ctx.strokeStyle = Math.floor(nowMs / 180) % 2 === 0 ? '#ffe84d' : '#ff3b30';
    ctx.lineWidth = Math.max(1.1, 1.0 * S);
    drawBrackets();

    // Rising inked golden sparks
    for (let i = 0; i < 4; i++) {
      const ph = (t + i * 1.57) % 3.14;
      const sxp = cx + Math.sin(i * 2.1 + t * 0.5) * (halfW + 1) * S;
      const syp = baseY - (ph / 3.14) * unitH * 0.8 * S;
      const r = (2.2 - (ph / 3.14) * 1.2) * S;
      ctx.fillStyle = '#ffe84d';
      ctx.fillRect(sxp - r * 0.5, syp - r * 0.5, r, r);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(0.6, 0.5 * S);
      ctx.strokeRect(sxp - r * 0.5, syp - r * 0.5, r, r);
    }
    ctx.restore();

    this.drawComicTagPlate(ctx, cx, hpTopY, S, 'BOUNTY', '#7f1d1d', '#ffe84d', '#ffe84d', true);
  }

  /** Radioactive Bio-Glow & Rising Toxic Spore Motes Aura for ALPHA MUTANT (zero crude vector triangles!) */
  private drawAlphaMutantAura(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    S: number,
    nowMs: number
  ): void {
    const cx = sx * S;
    const baseY = sy * S;
    const bodyCy = (sy - unitH * 0.5) * S;
    const hpTopY = (sy - unitH - 10) * S;
    const t = nowMs * 0.0028;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.008);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 1. Eerie pulsing toxic green radiation glow around the Alpha Mutant
    this.drawGlowStamp(ctx, cx, bodyCy, (22 + pulse * 3) * S, 48, 224, 96, 0.3 + pulse * 0.12);

    // 2. Natural rising toxic spore motes & glowing acid bubbles
    for (let i = 0; i < 8; i++) {
      const cycle = (t + i * 0.41) % 1;
      const alpha = Math.sin(cycle * Math.PI);
      if (alpha <= 0.05) continue;
      const side = (i % 2 === 0 ? -1 : 1) * (0.4 + ((i * 29) % 10) * 0.075);
      const sway = Math.sin(cycle * 6.5 + i * 1.9) * 3.5 * S;
      const bx = cx + side * (halfW + 3) * S + sway;
      const by = baseY - (2 + cycle * (unitH + 6)) * S;
      const rad = (1.2 + (1 - cycle) * 1.2) * S;

      this.drawGlowStamp(ctx, bx, by, rad * 3.4, 74, 222, 128, alpha * 0.52);
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = i % 3 === 0 ? '#dcfce7' : '#4ade80';
      ctx.beginPath();
      ctx.arc(bx, by, rad * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this.drawComicTagPlate(ctx, cx, hpTopY, S, '☣ ALPHA', '#052e16', '#4ade80', '#86efac', false);
  }

  /** Hand-Inked Comic Heroic Shield Chevrons & Snug LAST SURVIVOR Plate */
  private drawLastSurvivorAura(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    halfW: number,
    unitH: number,
    S: number,
    nowMs: number
  ): void {
    const cx = sx * S;
    const baseY = sy * S;
    const hpTopY = (sy - unitH - 10) * S;
    const t = nowMs * 0.008;

    ctx.save();
    // Rising comic shield chevrons flanking the last human standing (real floor shadow handles cyan-gold tint!)
    for (let i = 0; i < 4; i++) {
      const side = i < 2 ? -1 : 1;
      const ph = (t + (i % 2) * 1.57) % 3.14;
      const frac = ph / 3.14;
      const fx = cx + side * (halfW + 2.5) * S;
      const fy = baseY - frac * unitH * 0.8 * S - 3 * S;
      const sz = 2.8 * S;
      ctx.globalAlpha = Math.max(0, 1 - frac);
      ctx.beginPath();
      ctx.moveTo(fx - sz, fy + sz * 0.5);
      ctx.lineTo(fx, fy - sz * 0.5);
      ctx.lineTo(fx + sz, fy + sz * 0.5);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(2, 1.8 * S);
      ctx.stroke();
      ctx.strokeStyle = i % 2 === 0 ? '#38bdf8' : '#ffe84d';
      ctx.lineWidth = Math.max(1, 0.9 * S);
      ctx.stroke();
    }
    ctx.restore();

    this.drawComicTagPlate(ctx, cx, hpTopY, S, 'LAST SURVIVOR', '#0c4a6e', '#ffe84d', '#ffffff', true);
  }

  drawHudSprite(ctx: CanvasRenderingContext2D, idx: number, x: number, y: number): void {
    const spr = this.assets.data.hudSprites[idx];
    if (!spr || spr.w <= 0 || spr.h <= 0) return;
    const sheet = this.pack.hudSheets[spr.sheet];
    if (!sheet) return;
    const S = this.pack.scale;
    ctx.drawImage(
      sheet,
      spr.x * S,
      spr.y * S,
      spr.w * S,
      spr.h * S,
      Math.floor(x * S),
      Math.floor(y * S),
      spr.w * S,
      spr.h * S
    );
  }

  private drawUnitSprite(
    ctx: CanvasRenderingContext2D,
    idx: number,
    x: number,
    y: number,
    dir: number // 1 or -1
  ): void {
    const spr = this.assets.data.unitSprites[idx];
    if (!spr || spr.w <= 0 || spr.h <= 0) return;
    let dx = x;
    if (spr.xoff !== 0) {
      dx = dir === 1 ? dx + spr.xoff : dx + spr.xoff * dir - spr.w;
    }
    const dy = y + spr.yoff;
    const baseSheet = this.pack.unitSheets[spr.sheet];
    if (!baseSheet) return;
    const S = this.pack.scale;

    if (dir === -1 && spr.sheet < 5) {
      const flipped = this.pack.unitSheets[spr.sheet + 9];
      const sx = baseSheet.width - (spr.w + spr.x) * S;
      ctx.drawImage(
        flipped,
        sx,
        spr.y * S,
        spr.w * S,
        spr.h * S,
        Math.floor(dx * S),
        Math.floor(dy * S),
        spr.w * S,
        spr.h * S
      );
    } else {
      ctx.drawImage(
        baseSheet,
        spr.x * S,
        spr.y * S,
        spr.w * S,
        spr.h * S,
        Math.floor(dx * S),
        Math.floor(dy * S),
        spr.w * S,
        spr.h * S
      );
    }
  }

  private drawUnitSpriteRaw(ctx: CanvasRenderingContext2D, idx: number, x: number, y: number): void {
    const spr = this.assets.data.unitSprites[idx];
    if (!spr || spr.w <= 0 || spr.h <= 0) return;
    const sheet = this.pack.unitSheets[spr.sheet];
    if (!sheet) return;
    const S = this.pack.scale;
    ctx.drawImage(
      sheet,
      spr.x * S,
      spr.y * S,
      spr.w * S,
      spr.h * S,
      Math.floor((x + spr.xoff) * S),
      Math.floor((y + spr.yoff) * S),
      spr.w * S,
      spr.h * S
    );
  }

  private drawHudBox(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    borderColor: number,
    fillColor: number,
    digits: number,
    alignRight: boolean
  ): void {
    const S = this.pack.scale;
    const hSprites = this.assets.data.hudSprites;
    const digitW = hSprites[1].w;
    const digitH = hSprites[1].h;
    const boxW = (digitW + 1) * Math.abs(digits) + 8;
    let bx = x;
    if (alignRight) {
      bx -= boxW;
      if (digits < 0) bx -= boxW;
    }
    ctx.fillStyle = colorHex(fillColor);
    ctx.fillRect(bx * S, y * S, boxW * S, (digitH + 6) * S);
    ctx.strokeStyle = colorHex(borderColor);
    ctx.lineWidth = S;
    ctx.strokeRect((bx + 1.5) * S, (y + 1.5) * S, (boxW - 2) * S, (digitH + 4) * S);
    ctx.strokeStyle = '#000000';
    ctx.strokeRect((bx + 0.5) * S, (y + 0.5) * S, boxW * S, (digitH + 6) * S);
  }

  private drawHudNumber(ctx: CanvasRenderingContext2D, str: string, x: number, y: number): void {
    if (str.length === 0) return;
    if (str[0] === '0') {
      this.drawHudSprite(ctx, str.charCodeAt(0) - 37, x, y);
      return;
    }
    const digitW = this.assets.data.hudSprites[1].w;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code >= 48 && code <= 57) {
        this.drawHudSprite(ctx, code - 47, x + i * (digitW + 1), y);
      }
    }
  }

  private lerpUnit(prev: UnitSnapshot | undefined, curr: UnitSnapshot, alpha: number): { x: number; y: number } {
    if (!prev || Math.abs(curr.x - prev.x) > 64 || Math.abs(curr.y - prev.y) > 64) {
      return { x: curr.x, y: curr.y };
    }
    return {
      x: prev.x + (curr.x - prev.x) * alpha,
      y: prev.y + (curr.y - prev.y) * alpha,
    };
  }

  updateCamera(
    snap: GameSnapshot,
    prevSnap: GameSnapshot | null,
    alpha: number,
    mySlot: number,
    viewW: number,
    viewH: number,
    lookDown: boolean,
    smoothInterp: boolean,
    cameraMode: 'centered' | 'classic' = 'centered',
    predictedPos?: { x: number; y: number } | null,
    dtSec = 1 / 60
  ): void {
    const u = snap.units[mySlot] ?? snap.units[0];
    if (!u) return;
    const prevU = smoothInterp ? prevSnap?.units[mySlot] : undefined;
    const pos =
      predictedPos && u.alive === 1
        ? predictedPos
        : this.lerpUnit(prevU, u, smoothInterp ? alpha : 1);

    const mapPxW = snap.mapWidth << 4;
    const mapPxH = snap.mapHeight << 4;
    const maxCamX = Math.max(0, mapPxW - viewW);
    const maxCamY = Math.max(0, mapPxH - viewH);

    const respawned = this.lastCamAlive === 0 && u.alive === 1;
    const targetSwitched = this.lastCamSlot !== mySlot;

    if (cameraMode === 'classic') {
      // Legacy 2008 J2ME aggressive direction-lead camera
      const leadX = viewW >> 2;
      const targetX = u.dir === 1 ? pos.x - leadX : pos.x - viewW + leadX;
      const targetY = pos.y - (viewH - u.height);
      const farAway = Math.hypot(targetX - this.camX, targetY - this.camY) > viewW * 0.65;

      if (!this.camInitialized || respawned || targetSwitched || farAway) {
        this.camX = targetX;
        this.camY = targetY;
        this.camAnchorX = pos.x;
        this.camInitialized = true;
      } else {
        const dx = targetX - this.camX;
        const stepX = smoothInterp
          ? Math.max(JUMP_SPEED * 0.45, Math.abs(dx) * 0.22)
          : JUMP_SPEED;
        if (Math.abs(dx) <= stepX) this.camX = targetX;
        else this.camX += Math.sign(dx) * stepX;

        if (lookDown) {
          const downStep = smoothInterp ? JUMP_SPEED * 0.4 : JUMP_SPEED;
          if (this.camY + downStep < pos.y - u.height) {
            this.camY += downStep;
          }
        } else {
          const dy = targetY - this.camY;
          const stepY = smoothInterp
            ? Math.max(JUMP_SPEED * 0.45, Math.abs(dy) * 0.24)
            : JUMP_SPEED;
          if (Math.abs(dy) <= stepY) this.camY = targetY;
          else this.camY += Math.sign(dy) * stepY;
        }
      }
    } else {
      // MODERN PRO 2D ARENA CAMERA: Centered Anchor + Horizontal Deadzone (zero turn-around whip!)
      const deadHalfX = Math.min(26, Math.round(viewW * 0.05));
      const baseTargetX = pos.x - viewW * 0.5;
      // Comfortable balanced vertical framing (keeps both ceiling threats & lower platforms visible!)
      const baseTargetY = pos.y - viewH * 0.62;
      const farAway = Math.hypot(baseTargetX - this.camX, baseTargetY - this.camY) > viewW * 0.65;

      if (!this.camInitialized || respawned || targetSwitched || farAway) {
        this.camAnchorX = pos.x;
        this.camX = baseTargetX;
        this.camY = baseTargetY;
        this.camInitialized = true;
      } else {
        // Only push horizontal anchor once player walks past the deadzone — turning left/right moves cam by 0px!
        if (pos.x > this.camAnchorX + deadHalfX) {
          this.camAnchorX = pos.x - deadHalfX;
        } else if (pos.x < this.camAnchorX - deadHalfX) {
          this.camAnchorX = pos.x + deadHalfX;
        }
        const targetX = this.camAnchorX - viewW * 0.5;
        const baseEaseX = smoothInterp ? 0.16 : 0.34;
        const easeX = 1 - Math.pow(1 - baseEaseX, Math.min(3, dtSec * 60));
        const dx = targetX - this.camX;
        if (Math.abs(dx) < 0.35) this.camX = targetX;
        else this.camX += dx * easeX;

        const desiredY = lookDown
          ? Math.min(pos.y - u.height * 1.5, baseTargetY + viewH * 0.26)
          : baseTargetY;
        const dy = desiredY - this.camY;
        // Subtle vertical deadzone (±10px) prevents tiny slope jitters while staying snappy on jumps/drops
        if (lookDown || Math.abs(dy) > 10) {
          const baseEaseY = smoothInterp ? 0.14 : 0.3;
          const easeY = 1 - Math.pow(1 - baseEaseY, Math.min(3, dtSec * 60));
          this.camY += dy * easeY;
        }
      }
    }

    this.lastCamSlot = mySlot;
    this.lastCamAlive = u.alive;

    if (this.camX < 0) this.camX = 0;
    if (this.camX > maxCamX) this.camX = maxCamX;
    if (mapPxH <= viewH) {
      // Anchor arena ground flush to bottom of zoomed-out viewport (extra open sky overhead, ZERO black bars!)
      this.camY = mapPxH - viewH;
    } else {
      if (this.camY < 0) this.camY = 0;
      if (this.camY > maxCamY) this.camY = maxCamY;
    }
  }

  // viewW / viewH are LOGICAL coordinates (e.g. 480x320 or 240x320); canvas pixel size is (viewW*S, viewH*S)
  renderGame(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    level: LevelData,
    snap: GameSnapshot,
    prevSnap: GameSnapshot | null,
    alpha: number,
    mySlot: number,
    opts: RenderOptions
  ): void {
    this.setHdMode(opts.hdMode);
    const S = this.pack.scale;
    const t = opts.smoothInterp ? alpha : 1;
    const camTargetSlot = opts.spectateSlot !== undefined && opts.spectateSlot >= 0 ? opts.spectateSlot : mySlot;
    const isFrozen = !!opts.frozen;
    const wallNowMs = performance.now();
    const rawDtSec = Math.min(0.08, Math.max(0.001, (wallNowMs - this.lastFxFrameMs) / 1000));
    this.lastFxFrameMs = wallNowMs;
    const dtSec = isFrozen ? 0 : rawDtSec;
    if (!isFrozen) {
      this.simNowMs += dtSec * 1000;
    }
    const nowMs = this.simNowMs;

    if (!isFrozen) {
      this.updateCamera(
        snap,
        prevSnap,
        t,
        camTargetSlot,
        viewW,
        viewH,
        opts.lookDown,
        opts.smoothInterp,
        opts.cameraMode ?? 'centered',
        camTargetSlot === mySlot ? opts.predictedLocalPos : null,
        dtSec
      );
    }

    if (opts.enhancedFx && !isFrozen) {
      this.lastTileTheme = opts.tileTheme;
      this.lastBgTheme = opts.bgTheme;
      // Auto-Budget 60 FPS Lock: automatically scales particle density cleanly in 24P-32P chaos & small screens!
      const crowdScale = snap.units.length >= 22 ? 0.62 : snap.units.length >= 14 ? 0.8 : 1.0;
      this.fxBudget = viewW < 360 ? crowdScale * 0.85 : crowdScale;
      this.stepClientFx(dtSec, level, opts.bloodMode ?? 'bloody');
    } else if (!isFrozen) {
      // Keep Zombie Claw Slash visuals & timers stepping cleanly even when Enhanced FX is disabled!
      for (const [uid, rem] of this.zombieSlashTimers.entries()) {
        const next = rem - dtSec;
        if (next <= 0) this.zombieSlashTimers.delete(uid);
        else this.zombieSlashTimers.set(uid, next);
      }
      for (let i = this.clawSlashAnims.length - 1; i >= 0; i--) {
        this.clawSlashAnims[i].age += dtSec;
        if (this.clawSlashAnims[i].age >= this.clawSlashAnims[i].dur) {
          this.clawSlashAnims.splice(i, 1);
        }
      }
    }

    const shakeX = !isFrozen && opts.enhancedFx && this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;
    const shakeY = !isFrozen && opts.enhancedFx && this.shakeMag > 0 ? (Math.random() - 0.5) * 2 * this.shakeMag : 0;
    const cf = (opts.smoothInterp ? this.camX : Math.floor(this.camX)) + shakeX + (opts.enhancedFx ? this.camKickX : 0);
    const cg = (opts.smoothInterp ? this.camY : Math.floor(this.camY)) + shakeY + (opts.enhancedFx ? this.camKickY : 0);
    const mapPxW = snap.mapWidth << 4;
    const mapPxH = snap.mapHeight << 4;
    const maxCamY = Math.max(0, mapPxH - viewH);

    // Subtle zero-freeze Impact Micro-Zoom on heavy local kills (applied to world space, restored before HUD!)
    const applyWorldZoom = opts.enhancedFx && this.microZoom > 0.001;
    if (applyWorldZoom) {
      const z = 1 + this.microZoom;
      ctx.save();
      ctx.translate((viewW * S) * 0.5, (viewH * S) * 0.5);
      ctx.scale(z, z);
      ctx.translate(-(viewW * S) * 0.5, -(viewH * S) * 0.5);
    }

    ctx.imageSmoothingEnabled = opts.hdMode;
    if (opts.hdMode) {
      ctx.imageSmoothingQuality = 'high';
    }

    // 1. Background (AI HD 2K or Classic — scales cleanly to cover zoomed-out viewH with zero black bars!)
    if (opts.detailLevel === 2) {
      const bg = this.pack.bgImages[opts.bgTheme] ?? this.pack.bgImages[0];
      if (bg) {
        const bgScaleY = Math.max(1, (viewH * S) / Math.max(1, bg.height));
        const drawBgW = Math.ceil(bg.width * bgScaleY);
        const drawBgH = Math.ceil(bg.height * bgScaleY);
        const bgLogicalW = drawBgW / S;
        const bgLogicalH = drawBgH / S;
        const scrollX = (bgLogicalW * cf) / Math.max(1, mapPxW);
        const startTile = Math.floor(scrollX / bgLogicalW);
        // Gentle grounded vertical parallax (0.22x camera) — never divides by tiny maxCamY so BG never jumps on Jump!
        const maxBgShiftY = Math.max(0, bgLogicalH - viewH);
        const bgY = maxBgShiftY <= 0 ? 0 : -Math.min(maxBgShiftY, Math.max(0, cg) * 0.22);
        const count = Math.ceil(viewW / bgLogicalW) + 2;
        for (let i = startTile; i < startTile + count; i++) {
          ctx.drawImage(
            bg,
            Math.floor((i * bgLogicalW - scrollX) * S),
            Math.floor(bgY * S),
            drawBgW + 1,
            drawBgH
          );
        }
      }
    } else if (opts.detailLevel === 1) {
      const grad = ctx.createLinearGradient(0, 0, 0, viewH * S);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, '#00ff00');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, viewW * S, viewH * S);
    } else {
      ctx.fillStyle = '#008000';
      ctx.fillRect(0, 0, viewW * S, viewH * S);
    }

    // 2a. Gently Drifting Sky Clouds (ALL tiles 60..65 at EVERY altitude drawn BEHIND steel towers & bridges!)
    if (opts.enhancedFx) {
      this.drawAmbientAtmosphere(ctx, viewW, viewH, S, opts.bgTheme, nowMs);
    }
    const tileSheet = this.pack.tileSheets[opts.tileTheme] ?? this.pack.tileSheets[0];
    this.lastCamX = cf;
    this.lastCamY = cg;
    this.lastViewW = viewW;
    this.lastViewH = viewH;
    const startCol = Math.max(0, Math.floor(cf) >> 4);
    const startRow = Math.max(0, Math.floor(cg) >> 4);
    const endCol = Math.min(level.width, startCol + Math.ceil(viewW / 16) + 2);
    const endRow = Math.min(level.height, Math.max(0, Math.floor(cg) >> 4) + Math.ceil(viewH / 16) + 3);

    if (opts.enhancedFx && mapPxW > 0) {
      const cloudDrift = (nowMs * 0.0052) % mapPxW;
      for (let col = 0; col < level.width; col++) {
        const rawX = ((col << 4) + cloudDrift) % mapPxW;
        // Seamless cylindrical wrap across mapPxW boundary so multi-tile clouds never clip in half at x=0!
        for (let wrap = -1; wrap <= 1; wrap++) {
          const sx = rawX + wrap * mapPxW - cf;
          if (sx < -32 || sx > viewW + 32) continue;
          for (let row = startRow; row < endRow; row++) {
            const tid = level.tiles[col][row];
            if (tid < 60 || tid > 65) continue;
            const td = this.assets.data.tiles[tid];
            if (!td || td.sw <= 0 || td.sh <= 0) continue;
            const sy = (row << 4) - cg;
            ctx.drawImage(
              tileSheet,
              td.sx * S,
              td.sy * S,
              td.sw * S,
              td.sh * S,
              Math.floor((sx + td.dx) * S),
              Math.floor((sy + td.dy) * S),
              td.sw * S,
              td.sh * S
            );
          }
        }
      }
      // High-altitude parallax sky clouds when zoomed-out sky extends above row 0 (cg < -24)
      // Always pair-draws complete 2-row clouds (even top tile 60/62/64 + odd bottom tile 61/63/65) so NO cloud can EVER clip in half!
      if (cg < -24) {
        const hiDrift = (nowMs * 0.0033 + mapPxW * 0.37) % mapPxW;
        const hiShiftY = Math.max(48, Math.round(-cg * 0.62));
        const hiMaxRow = Math.min(5, level.height - 1);
        for (let col = 0; col < level.width; col++) {
          const rawX = ((col << 4) + hiDrift) % mapPxW;
          for (let wrap = -1; wrap <= 1; wrap++) {
            const sx = rawX + wrap * mapPxW - cf;
            if (sx < -32 || sx > viewW + 32) continue;
            for (let row = 0; row < hiMaxRow; row++) {
              const topTid = level.tiles[col][row];
              if (topTid < 60 || topTid > 64 || (topTid & 1) !== 0) continue;
              const botTid = level.tiles[col][row + 1];
              if (botTid < 61 || botTid > 65 || (botTid & 1) !== 1) continue;
              const tdTop = this.assets.data.tiles[topTid];
              const tdBot = this.assets.data.tiles[botTid];
              if (!tdTop || !tdBot || tdTop.sw <= 0 || tdBot.sw <= 0) continue;
              const syTop = (row << 4) - hiShiftY - cg;
              // Visibility check applies to the WHOLE 2-row cloud at once!
              if (syTop < -32 || syTop + 26 > -cg) continue;
              ctx.drawImage(
                tileSheet,
                tdTop.sx * S,
                tdTop.sy * S,
                tdTop.sw * S,
                tdTop.sh * S,
                Math.floor((sx + tdTop.dx) * S),
                Math.floor((syTop + tdTop.dy) * S),
                tdTop.sw * S,
                tdTop.sh * S
              );
              ctx.drawImage(
                tileSheet,
                tdBot.sx * S,
                tdBot.sy * S,
                tdBot.sw * S,
                tdBot.sh * S,
                Math.floor((sx + tdBot.dx) * S),
                Math.floor((syTop + 16 + tdBot.dy) * S),
                tdBot.sw * S,
                tdBot.sh * S
              );
            }
          }
        }
      }
    }

    // 2a-2. Tactical Airdrop Cargo Plane (swoops cleanly across the open sky behind tall girders & fighters!)
    if (snap.airdropPlane) {
      this.drawAirdropPlane(ctx, snap.airdropPlane, prevSnap?.airdropPlane ?? null, cf, cg, viewW, viewH, S, t, nowMs, opts.smoothInterp, opts.enhancedFx && !isFrozen);
    }

    // 2b. Main Arena Map Tiles (xBRZ 4x HD or Classic)
    // Extend ANY top-border structural pillars/girders (e.g. tile 47 or matching stacked column at row 0)
    // seamlessly off the very top edge when zoomed-out sky is visible (cg < 0), with zero sub-pixel seams!
    if (cg < 0) {
      const topExtraRow = Math.floor(cg / 16) - 2;
      const baseZeroY = Math.floor(-cg * S);
      const tilePx = 16 * S;
      for (let col = startCol; col < endCol; col++) {
        const topTid = level.tiles[col][0];
        if (topTid === 0 || (topTid >= 60 && topTid <= 65)) continue;
        // Extend pillars (tile 47) or any continuous vertical column reaching row 0
        if (topTid !== 47 && level.tiles[col][1] !== topTid) continue;
        const tdTop = this.assets.data.tiles[topTid];
        if (!tdTop || tdTop.sw <= 0 || tdTop.sh <= 0) continue;
        const dxPx = Math.floor(((col << 4) - cf + tdTop.dx) * S);
        for (let row = -1; row >= topExtraRow; row--) {
          const dyPx = baseZeroY + row * tilePx + Math.floor(tdTop.dy * S);
          ctx.drawImage(
            tileSheet,
            tdTop.sx * S,
            tdTop.sy * S,
            tdTop.sw * S,
            tdTop.sh * S,
            dxPx,
            dyPx,
            tdTop.sw * S,
            tdTop.sh * S
          );
        }
      }
    }
    // Draw pre-baked static arena tile chunks (1-2 drawImage calls instead of 400+ per frame!)
    if (tileSheet && tileSheet.complete && tileSheet.naturalWidth > 0) {
      const mapChunks = this.getStaticMapChunks(level, tileSheet, opts.tileTheme, S, opts.enhancedFx);
      const padX = this.mapCachePadX;
      const padY = this.mapCachePadY;
      for (const ch of mapChunks) {
        const chunkLogicalW = ch.canvas.width / S;
        const drawX = ch.x0 - padX - cf;
        if (drawX + chunkLogicalW < -16 || drawX > viewW + 16) continue;
        ctx.drawImage(
          ch.canvas,
          Math.floor(drawX * S),
          Math.floor((-padY - cg) * S)
        );
      }
    }

    // 3. CTF Flags & Pickups (True 60 FPS smooth wave, carried interpolation & pickup bob!)
    const uSprites = this.assets.data.unitSprites;
    if (snap.mode === 3) {
      const halfFlagW = (uSprites[FLAG_SPRITE_BASE + 1]?.w ?? 16) >> 1;
      const flagH = uSprites[FLAG_SPRITE_BASE]?.h ?? 16;
      const flagPhase = opts.smoothInterp ? Math.floor(nowMs / 110) % 3 : snap.animPhase;
      const resolveFlagPos = (f: typeof snap.flags[0]) => {
        if (f.carrier !== -1) {
          const cu = snap.units[f.carrier];
          if (cu) {
            const cPrev = opts.smoothInterp ? prevSnap?.units[f.carrier] : undefined;
            const cPos =
              f.carrier === mySlot && opts.predictedLocalPos && cu.alive === 1
                ? opts.predictedLocalPos
                : this.lerpUnit(cPrev, cu, t);
            return { x: cPos.x + (f.x - cu.x), y: cPos.y + (f.y - cu.y) };
          }
        }
        return { x: f.x, y: f.y };
      };

      const f0 = snap.flags[0];
      const f0p = resolveFlagPos(f0);
      if (f0.baseX + 16 > cf && f0.baseX < cf + viewW && f0.baseY > cg && f0.baseY < cg + viewH) {
        this.drawUnitSpriteRaw(ctx, FLAG_SPRITE_BASE + 3, f0.baseX - cf - 2, f0.baseY - cg - 3);
      }
      if (f0p.x + halfFlagW > cf && f0p.x - halfFlagW < cf + viewW && f0p.y > cg && f0p.y - flagH < cg + viewH) {
        let fDir = 1;
        let off = uSprites[FLAG_SPRITE_BASE + 1]?.w ?? 16;
        if (f0.carrier !== -1) {
          fDir = snap.units[f0.carrier]?.dir === 1 ? 1 : -1;
          if (fDir === -1) off = 2;
        }
        this.drawUnitSprite(ctx, FLAG_SPRITE_BASE + flagPhase, f0p.x - cf - off + 2, f0p.y - cg - flagH - 2, fDir);
        this.drawUnitSprite(ctx, 98, f0p.x - cf, f0p.y - cg - 2, fDir);
      }

      const f1 = snap.flags[1];
      const f1p = resolveFlagPos(f1);
      if (f1.baseX + 16 > cf && f1.baseX < cf + viewW && f1.baseY > cg && f1.baseY < cg + viewH) {
        this.drawUnitSpriteRaw(ctx, FLAG_SPRITE_BASE - 1, f1.baseX - cf - 2, f1.baseY - cg - 3);
      }
      if (f1p.x + halfFlagW > cf && f1p.x - halfFlagW < cf + viewW && f1p.y > cg && f1p.y - flagH < cg + viewH) {
        let fDir = 1;
        let off = uSprites[FLAG_SPRITE_BASE + 1]?.w ?? 16;
        if (f1.carrier !== -1) {
          fDir = snap.units[f1.carrier]?.dir === 1 ? 1 : -1;
          if (fDir === -1) off = 2;
        }
        this.drawUnitSprite(ctx, FLAG_SPRITE_BASE + flagPhase - 4, f1p.x - cf - off + 2, f1p.y - cg - flagH - 2, fDir);
        this.drawUnitSprite(ctx, 98, f1p.x - cf, f1p.y - cg - 2, fDir);
      }
    }

    // Pickups (Silky 60 FPS sine-wave float + Quad Damage energy beacon)
    for (const pk of snap.pickups) {
      if (pk.respawnTimer !== 0) continue;
      if (pk.x + 32 > cf && pk.x < cf + viewW && pk.y + 16 > cg && pk.y - 16 < cg + viewH) {
        const spr = uSprites[pk.type + 69];
        if (!spr) continue;
        const bob = opts.smoothInterp
          ? Math.sin(nowMs * 0.0058 + pk.x * 0.045) * 2.4 - 1.4
          : snap.bobOffset;
        const shX = pk.x - cf - bob * 0.25;
        const shY = pk.y - cg + 2;
        const shW = spr.w + bob * 0.5;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.beginPath();
        ctx.ellipse((shX + shW / 2) * S, (shY + 2) * S, Math.max(2, shW / 2) * S, 2 * S, 0, 0, Math.PI * 2);
        ctx.fill();
        if (opts.enhancedFx && pk.type === 7) {
          const qPulse = 0.35 + 0.25 * Math.sin(nowMs * 0.011);
          const qx = (pk.x - cf + spr.w * 0.5) * S;
          const qy = (pk.y - cg - spr.h * 0.5 + bob) * S;
          ctx.save();
          ctx.fillStyle = `rgba(56, 189, 248, ${qPulse.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(qx, qy, spr.w * 0.72 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        this.drawUnitSpriteRaw(ctx, pk.type + 69, pk.x - cf, pk.y - cg - spr.h + bob);
      }
    }

    // 3a-2. Physical Death Loot Drops (Active Weapon + Remaining Armor + Dropped Quad Orb — 60 FPS arc + despawn blink!)
    if (snap.lootDrops && snap.lootDrops.length > 0) {
      for (const ld of snap.lootDrops) {
        const isQuadDrop = ld.kind === 'quad';
        // Arcade despawn blink (Quad blinks in final 4.0s / 52 ticks; weapon/armor in final 3.0s / 39 ticks!)
        const blinkStart = isQuadDrop ? 52 : 39;
        if (ld.ttl <= blinkStart) {
          const blinkRate = ld.ttl <= (isQuadDrop ? 26 : 16) ? 0.056 : 0.028;
          if (Math.sin(nowMs * blinkRate + ld.id * 1.7) < -0.1) continue;
        }
        const prevLd = opts.smoothInterp ? prevSnap?.lootDrops?.find((p) => p.id === ld.id) : undefined;
        const lx = prevLd ? prevLd.x + (ld.x - prevLd.x) * t : ld.x;
        const ly = prevLd ? prevLd.y + (ld.y - prevLd.y) * t : ld.y;
        if (lx + 24 < cf || lx - 24 > cf + viewW || ly + 20 < cg || ly - 24 > cg + viewH) continue;

        const sprId =
          isQuadDrop
            ? 76
            : ld.kind === 'armor'
              ? 70
              : ld.weapon === 1
                ? 71
                : (ld.weapon ?? 2) + 76; // 2->78 Shotgun, 3->79 Rocket, 4->80 Plasma, 5->81 Railgun
        const spr = uSprites[sprId];
        if (!spr) continue;

        const bob = opts.smoothInterp ? Math.sin(nowMs * (isQuadDrop ? 0.01 : 0.0075) + ld.id * 1.3) * (isQuadDrop ? 2.6 : 1.8) - 1.4 : 0;
        const drawX = lx - cf - spr.w * 0.5;
        const drawY = ly - cg - spr.h + bob;

        // Ground shadow beneath dropped loot (electric blue shadow for dropped Quad!)
        ctx.fillStyle = isQuadDrop ? 'rgba(14, 116, 255, 0.55)' : 'rgba(0, 0, 0, 0.55)';
        ctx.beginPath();
        ctx.ellipse((lx - cf) * S, (ly - cg + 1.5) * S, Math.max(4, spr.w * (isQuadDrop ? 0.58 : 0.45)) * S, 1.9 * S, 0, 0, Math.PI * 2);
        ctx.fill();

        // Zero-lag cached GPU glow beacon so dropped Quad / weapon / armor pops clearly off corpses!
        if (opts.enhancedFx || isQuadDrop) {
          const pulse = 0.28 + 0.18 * Math.sin(nowMs * 0.012 + ld.id);
          const cx = (lx - cf) * S;
          const cy = (ly - cg - spr.h * 0.5 + bob) * S;
          const rad = Math.max(spr.w, spr.h) * (isQuadDrop ? 0.92 : 0.66) * S;
          if (isQuadDrop) {
            this.drawGlowStamp(ctx, cx, cy, rad, 32, 160, 255, pulse * 1.65);
          } else if (ld.kind === 'armor') {
            this.drawGlowStamp(ctx, cx, cy, rad, 56, 189, 248, pulse * 1.3);
          } else {
            this.drawGlowStamp(ctx, cx, cy, rad, 255, 224, 64, pulse * 1.3);
          }
        }

        this.drawUnitSpriteRaw(ctx, sprId, drawX, drawY);
      }
    }

    // 3b. King of the Hill (FFA & Team KOTH) — CoD-Style Electric Industrial Capture Zone!
    if (snap.hill) {
      this.drawHillCaptureZone(ctx, snap.hill, cf, cg, S, nowMs);
    }

    // 3b-2. Tactical Airdrop Signal Flares & Supply Crates (Parachute + Freefall + Landed Crate!)
    this.drawAirdropWorld(ctx, snap, prevSnap, cf, cg, viewW, viewH, S, t, nowMs, opts.smoothInterp, opts.enhancedFx && !isFrozen);

    // 3c. Temporary Rocket Blast Scorch Marks & Comic Blood Splatter Stains on Platform Surfaces!
    if (opts.enhancedFx && this.scorchMarks.length > 0) {
      for (const sc of this.scorchMarks) {
        if (sc.x + 20 < cf || sc.x - 20 > cf + viewW || sc.y + 20 < cg || sc.y - 20 > cg + viewH) continue;
        const fade = sc.life < 1.8 ? Math.max(0, sc.life / 1.8) : 1;
        const sx = (sc.x - cf) * S;
        const sy = (sc.y - cg) * S;
        ctx.save();
        ctx.globalAlpha = fade * 0.56;
        ctx.translate(sx, sy);
        if (sc.slopeAngle !== 0) ctx.rotate(sc.slopeAngle);
        ctx.fillStyle = '#18181b';
        ctx.beginPath();
        ctx.ellipse(0, 0, sc.rx * S, sc.ry * S, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09090b';
        ctx.beginPath();
        ctx.ellipse(0, 0, sc.rx * 0.62 * S, sc.ry * 0.62 * S, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    const bloodMode = opts.bloodMode ?? 'bloody';
    if (opts.enhancedFx && bloodMode !== 'off' && this.bloodStains.length > 0) {
      const decalRed = this.getBloodSheet('blood_decals', false);
      const decalToxic = this.getBloodSheet('blood_decals', true);
      ctx.save();
      for (const st of this.bloodStains) {
        if (st.x + 12 < cf || st.x - 12 > cf + viewW || st.y + 12 < cg || st.y - 12 > cg + viewH) continue;
        const fade = st.life < 1.5 ? Math.max(0, st.life / 1.5) : 1;
        const sx = (st.x - cf) * S;
        const sy = (st.y - cg) * S;
        const dw = st.rx * 2.4 * S;
        const dh = Math.max(2.4 * S, st.ry * 3.8 * S);
        const sheet = st.toxic ? decalToxic : decalRed;
        ctx.globalAlpha = fade * 0.9;
        if (sheet) {
          const cw = sheet.width >> 2;
          const ch = sheet.height;
          const cell = (Math.floor(st.seed) & 1) === 0 ? 2 : 3;
          if (st.slopeAngle !== 0) {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(st.slopeAngle);
            ctx.drawImage(sheet, cell * cw, 0, cw, ch, -dw * 0.5, -dh * 0.52, dw, dh);
            ctx.restore();
          } else {
            // Fast path: ZERO save/translate/rotate/restore for 95% of flat deck stains!
            ctx.drawImage(sheet, cell * cw, 0, cw, ch, sx - dw * 0.5, sy - dh * 0.52, dw, dh);
          }
        } else {
          ctx.fillStyle = st.toxic ? '#4ade80' : '#f80000';
          ctx.fillRect(sx - st.rx * S, sy - st.ry * S, st.rx * 2 * S, st.ry * 2 * S);
        }
      }
      ctx.restore();
    }

    // 3b. Organic Hand-Inked Comic Wall Blood Splatter PNG Decals (single clip pass, skipped when fully inside tile!)
    if (opts.enhancedFx && bloodMode !== 'off' && this.wallSplatters.length > 0) {
      const decalRed = this.getBloodSheet('blood_decals', false);
      const decalToxic = this.getBloodSheet('blood_decals', true);
      for (const ws of this.wallSplatters) {
        if (ws.x + 18 < cf || ws.x - 18 > cf + viewW || ws.y + 22 < cg || ws.y - 18 > cg + viewH) continue;
        const tid = level.tiles[ws.tx]?.[ws.ty] ?? 0;
        const td = this.assets.data.tiles[tid];
        if (!td || td.sw <= 0 || td.sh <= 0) continue;

        const sheet = ws.toxic ? decalToxic : decalRed;
        if (!sheet) continue;

        const fade = ws.life < 2.2 ? Math.max(0, ws.life / 2.2) : 1;
        const tileLeft = ((ws.tx << 4) + td.dx - cf) * S;
        const tileTop = ((ws.ty << 4) + td.dy - cg) * S;
        const tileW = td.sw * S;
        const belowTid = level.tiles[ws.tx]?.[ws.ty + 1] ?? 0;
        const belowTd = this.assets.data.tiles[belowTid];
        const hasBelowSurface = belowTid > 0 && (belowTid < 60 || belowTid > 65) && belowTd && belowTd.sh > 0;
        const clipH = (td.sh + (hasBelowSurface ? belowTd.sh : 0)) * S;

        const sx = (ws.x - cf) * S;
        const sy = (ws.y - cg) * S;
        const drawSz = 16 * ws.scale * S;
        const halfSz = drawSz * 0.5;
        const dLen = ws.dripLen > 0.8 ? ws.dripLen * S : 0;
        const needsClip =
          sx - halfSz < tileLeft ||
          sx + halfSz > tileLeft + tileW ||
          sy - halfSz < tileTop ||
          sy + Math.max(halfSz, dLen) > tileTop + clipH;

        ctx.save();
        if (needsClip) {
          ctx.beginPath();
          ctx.rect(tileLeft, tileTop, tileW, clipH);
          ctx.clip();
        }
        ctx.globalAlpha = fade * 0.86;
        ctx.translate(sx, sy);
        ctx.rotate(ws.rot);
        const cw = sheet.width >> 2;
        const ch = sheet.height;
        const cell = ws.variant & 1; // 0 = radial wall splat, 1 = directional wall smear
        ctx.drawImage(sheet, cell * cw, 0, cw, ch, -halfSz, -halfSz, drawSz, drawSz);

        if (dLen > 0) {
          ctx.rotate(-ws.rot);
          const dW = Math.max(0.8, 0.9 * ws.scale * S);
          ctx.fillStyle = ws.toxic ? '#15803d' : '#990000';
          ctx.fillRect(-dW * 0.5, 0, dW, dLen);
        }
        ctx.restore();
      }
    }

    // 4. Units — Sync corpse lifecycle tracking first, then render Dead Corpses BEHIND Live Fighters!
    const isLmsMode = snap.mode === 4 || snap.mode === 5;
    for (let i = 0; i < snap.units.length; i++) {
      const u = snap.units[i];
      if (u.alive === 1) {
        const prevTrack = this.corpseTracks.get(u.id);
        if (prevTrack) {
          if (
            opts.enhancedFx &&
            !prevTrack.dissolveBurstSpawned &&
            prevTrack.lastX + 24 > cf &&
            prevTrack.lastX - 24 < cf + viewW &&
            prevTrack.lastY > cg &&
            prevTrack.lastY - 32 < cg + viewH
          ) {
            this.spawnCorpseDissolvePuff(prevTrack.lastX, prevTrack.lastY, prevTrack.skinOffset, true);
          }
          // Spawn Teleport / Energy Warp Beam right where the newly respawned fighter materializes!
          if (opts.enhancedFx) {
            this.spawnBeams.push({
              x: u.x,
              y: u.y,
              color: u.skinOffset > 0 ? '#38bdf8' : '#ff4d4f',
              life: 0.34,
              maxLife: 0.34,
            });
            if (this.spawnBeams.length > 16) this.spawnBeams.shift();
          }
          this.corpseTracks.delete(u.id);
          this.bloodySteps.delete(u.id);
        }
      } else {
        const prevU = opts.smoothInterp ? prevSnap?.units[i] : undefined;
        const cPos = this.lerpUnit(prevU, u, t);
        let tr = this.corpseTracks.get(u.id);
        if (!tr) {
          // Dramatic Environmental Void Pit Splash (Acid on Factory; Glacial Ocean on Arctic; Turquoise Waterfall on Jungle; Molten Embers on Ruins!)
          if (opts.enhancedFx && u.y >= mapPxH - 28 && this.particles.length < 440) {
            const isAcid = opts.bgTheme === 0;
            const isArctic = opts.bgTheme === 2;
            const isJungle = opts.bgTheme === 3;
            const splashY = mapPxH - 10;
            const splashN = Math.round(14 * this.fxBudget);
            for (let sp = 0; sp < splashN; sp++) {
              this.particles.push({
                x: cPos.x + (Math.random() - 0.5) * 14,
                y: splashY,
                vx: (Math.random() - 0.5) * 3.8,
                vy: -(2.8 + Math.random() * 4.4),
                gravity: 0.21,
                size: 2.0 + Math.random() * 1.8,
                color: isAcid
                  ? sp % 3 === 0
                    ? '#86efac'
                    : sp % 2 === 0
                      ? '#4ade80'
                      : '#16a34a'
                  : isArctic
                    ? sp % 3 === 0
                      ? '#f0f9ff'
                      : sp % 2 === 0
                        ? '#7dd3fc'
                        : '#0ea5e9'
                    : isJungle
                      ? sp % 3 === 0
                        ? '#ecfdf5'
                        : sp % 2 === 0
                          ? '#34d399'
                          : '#0d9488'
                      : sp % 3 === 0
                        ? '#fef08a'
                        : sp % 2 === 0
                          ? '#ff6b00'
                          : '#dc2626',
                life: 0.45 + Math.random() * 0.35,
                maxLife: 0.8,
                kind: isAcid || isArctic || isJungle ? 'dot' : 'spark',
              });
            }
            for (let sm = 0; sm < 5; sm++) {
              this.particles.push({
                x: cPos.x + (Math.random() - 0.5) * 12,
                y: splashY - 4,
                vx: (Math.random() - 0.5) * 0.8,
                vy: -(0.8 + Math.random() * 1.1),
                gravity: -0.015,
                size: 5.5 + Math.random() * 3.5,
                color: isAcid ? '#4ade80' : isArctic ? '#bae6fd' : isJungle ? '#a7f3d0' : '#3f3f46',
                life: 0.65 + Math.random() * 0.35,
                maxLife: 1.0,
                kind: 'smoke',
              });
            }
            this.pushDynamicLight(
              cPos.x,
              splashY - 6,
              64,
              isAcid ? 74 : isArctic ? 56 : isJungle ? 52 : 255,
              isAcid ? 222 : isArctic ? 189 : isJungle ? 211 : 110,
              isAcid ? 128 : isArctic ? 248 : isJungle ? 153 : 25,
              0.48,
              0.32
            );
          }
          tr = {
            diedAtMs: nowMs,
            landedAtMs: u.inAir === 0 ? nowMs : null,
            lastX: cPos.x,
            lastY: cPos.y,
            skinOffset: u.skinOffset,
            gibbed: u.animState === 6,
            puddleSeed: (u.id * 17.37 + nowMs * 0.013) % 1000,
            dissolveBurstSpawned: false,
            lastPuffMs: 0,
            lastDripMs: 0,
          };
          this.corpseTracks.set(u.id, tr);
        } else {
          tr.lastX = cPos.x;
          tr.lastY = cPos.y;
          tr.skinOffset = u.skinOffset;
          if (u.animState === 6) tr.gibbed = true;
          if (tr.landedAtMs === null && u.inAir === 0) {
            tr.landedAtMs = nowMs;
            if (
              opts.enhancedFx &&
              bloodMode !== 'off' &&
              cPos.x + 24 > cf &&
              cPos.x - 24 < cf + viewW &&
              cPos.y > cg &&
              cPos.y - 24 < cg + viewH
            ) {
              this.spawnCorpseLandingSplash(cPos.x, cPos.y, tr.gibbed);
            }
          } else if (u.inAir === 1) {
            // Knocked off ledge while dead — wait until settled on lower floor
            tr.landedAtMs = null;
          }
        }
      }
    }

    // Pass 0 = Fallen Corpses (background layer with blood/oil puddle, 0.78 dim & 1.5s fade-out + dissolve)
    // Pass 1 = Live Fighters (foreground layer — always crisp and unobstructed in 16P/32P chaos!)
    for (let pass = 0; pass < 2; pass++) {
      const wantAlive = pass === 1 ? 1 : 0;
      for (let i = 0; i < snap.units.length; i++) {
        // For our own local player in MP, read non-delayed latestLocalUnit so weapon, fire, HP & facing have ZERO interp-buffer lag!
        const rawU = snap.units[i];
        const u =
          i === mySlot && opts.latestLocalUnit && opts.latestLocalUnit.id === rawU.id
            ? opts.latestLocalUnit
            : rawU;
        if (u.alive !== wantAlive) continue;

        const isLocalPred = i === mySlot && !!opts.predictedLocalPos && u.alive === 1;
        const prevU = opts.smoothInterp ? prevSnap?.units[i] : undefined;
        const pos = isLocalPred ? opts.predictedLocalPos! : this.lerpUnit(prevU, u, t);

        if (
          pos.x + u.width <= cf ||
          pos.x - u.width >= cf + viewW ||
          pos.y <= cg ||
          pos.y - u.height >= cg + viewH
        ) {
          continue;
        }

        const sx = pos.x - cf;
        const sy = pos.y - cg;
        const halfW = u.width >> 1;

        let corpseAlpha = 1;
        if (u.alive === 0) {
          const track = this.corpseTracks.get(u.id);
          if (track) {
            const timeDeadSec = Math.max(0, (nowMs - track.diedAtMs) / 1000);
            // Smoothly dim fallen corpses to 0.78 opacity after 2.0s so live fighters pop out instantly!
            const dimFrac = Math.max(0, Math.min(1, (timeDeadSec - 2.0) / 0.75));
            const baseAlpha = 1.0 - dimFrac * 0.22; // 1.00 -> 0.78

            // Smooth 1.5s fade-out before respawn + subtle Pixel Dissolve & Smoke Puffs!
            let fadeMult = 1.0;
            if (!isLmsMode) {
              const remTicks = Math.max(0, u.respawnTimer - 1 - (opts.smoothInterp ? t : 0));
              const remainingSec = remTicks * (GAME_TICK_MS / 1000);
              if (remainingSec < 1.5) {
                fadeMult = Math.max(0, Math.min(1, remainingSec / 1.5));
                if (opts.enhancedFx) {
                  if (remainingSec <= 0.24 && !track.dissolveBurstSpawned) {
                    track.dissolveBurstSpawned = true;
                    this.spawnCorpseDissolvePuff(pos.x, pos.y, u.skinOffset, true);
                  } else if (remainingSec > 0.2 && remainingSec <= 1.35 && nowMs - track.lastPuffMs >= 95) {
                    track.lastPuffMs = nowMs;
                    this.spawnCorpseDissolvePuff(pos.x, pos.y, u.skinOffset, false);
                  }
                }
              }
            }
            corpseAlpha = baseAlpha * fadeMult;
            if (corpseAlpha <= 0.01) continue;

            // Spreading vivid comic blood puddle under grounded corpse (fades cleanly with body!)
            if (opts.enhancedFx && bloodMode !== 'off' && u.inAir === 0) {
              this.drawCorpsePuddle(
                ctx,
                level,
                pos.x,
                pos.y,
                track,
                corpseAlpha,
                cf,
                cg,
                S,
                nowMs,
                opts.enhancedFx && bloodMode === 'bloody'
              );
            }
          }
        }

        if (u.alive === 1) {
          // 1. Skid / Hard-Turn Dust Puff when reversing sprint direction on the ground!
          const prevVx = this.prevUnitVx.get(u.id) ?? 0;
          if (opts.enhancedFx && u.inAir === 0 && prevVx * u.vx < 0 && Math.abs(prevVx) >= 3) {
            for (let sk = 0; sk < 4; sk++) {
              this.particles.push({
                x: pos.x + (Math.random() - 0.5) * 6,
                y: pos.y - 1,
                vx: Math.sign(prevVx) * (0.7 + Math.random() * 1.4),
                vy: -(0.4 + Math.random() * 0.9),
                gravity: 0.04,
                size: 2.1,
                color: '#d6e3b8',
                life: 0.24 + Math.random() * 0.1,
                maxLife: 0.34,
                kind: 'smoke',
              });
            }
          }
          this.prevUnitVx.set(u.id, u.vx);

          // 2. Bloody Footprints! Walking over a fresh blood pool/stain coats boots for 4 crimson steps!
          if (opts.enhancedFx && bloodMode === 'bloody' && u.inAir === 0 && pos.y < (snap.mapHeight << 4) - 14) {
            let steppedInBlood = false;
            for (const tr of this.corpseTracks.values()) {
              if (tr.landedAtMs !== null && Math.abs(pos.x - tr.lastX) < 13 && Math.abs(pos.y - tr.lastY) < 6) {
                steppedInBlood = true;
                break;
              }
            }
            if (!steppedInBlood) {
              for (const st of this.bloodStains) {
                if (st.rx >= 3.0 && Math.abs(pos.x - st.x) < 7 && Math.abs(pos.y - st.y) < 5) {
                  steppedInBlood = true;
                  break;
                }
              }
            }
            if (steppedInBlood) {
              this.bloodySteps.set(u.id, 4);
              this.lastStepX.set(u.id, pos.x);
            } else {
              const remSteps = this.bloodySteps.get(u.id) ?? 0;
              if (remSteps > 0) {
                const lx = this.lastStepX.get(u.id) ?? pos.x;
                if (Math.abs(pos.x - lx) >= 11) {
                  this.lastStepX.set(u.id, pos.x);
                  this.bloodySteps.set(u.id, remSteps - 1);
                  const tx = Math.floor(pos.x) >> 4;
                  const ty = Math.floor(pos.y) >> 4;
                  const tDef =
                    tx >= 0 && tx < level.width && ty >= 0 && ty < level.height
                      ? this.assets.data.tiles[level.tiles[tx][ty]]
                      : undefined;
                  if (tDef && tDef.floorOffset !== 0) {
                    const slopeAngle =
                      tDef.slope === 2 ? Math.atan2(1, 2) : tDef.slope === -2 ? -Math.atan2(1, 2) : 0;
                    this.bloodStains.push({
                      x: pos.x,
                      y: pos.y + 0.5,
                      rx: 1.9 + remSteps * 0.25,
                      ry: 0.72,
                      slopeAngle,
                      life: 4.5,
                      maxLife: 4.5,
                      seed: pos.x,
                    });
                    if (this.bloodStains.length > (bloodMode === 'bloody' ? 190 : 56)) this.bloodStains.shift();
                  }
                }
              }
            }
          }

          // 3. Live Fire Embers / Smoke OR Plasma Electric Shock Sparks when burning!
          if (opts.enhancedFx && u.burnTimer > 0) {
            const lastBurn = this.burnFxTimers.get(u.id) ?? 0;
            if (nowMs - lastBurn >= 105) {
              this.burnFxTimers.set(u.id, nowMs);
              if (u.burnSprite === 46) {
                // Electric Plasma shock sparks
                this.particles.push({
                  x: pos.x + (Math.random() - 0.5) * 14,
                  y: pos.y - u.height * (0.25 + Math.random() * 0.65),
                  vx: (Math.random() - 0.5) * 2.0,
                  vy: -(0.6 + Math.random() * 1.4),
                  gravity: 0.04,
                  size: 1.8,
                  color: Math.random() < 0.5 ? '#ffffff' : '#38bdf8',
                  life: 0.22,
                  maxLife: 0.22,
                  kind: 'spark',
                });
              } else {
                // Fire embers + dark rising burn smoke
                this.particles.push({
                  x: pos.x + (Math.random() - 0.5) * 10,
                  y: pos.y - u.height * (0.35 + Math.random() * 0.55),
                  vx: (Math.random() - 0.5) * 0.7,
                  vy: -(0.7 + Math.random() * 0.9),
                  gravity: -0.012,
                  size: 2.6,
                  color: Math.random() < 0.55 ? '#ff7b00' : '#3f3f46',
                  life: 0.36 + Math.random() * 0.16,
                  maxLife: 0.52,
                  kind: 'smoke',
                });
              }
            }
          }

          // 4. Health-based Active Bleeding! Wounded (<58% HP) & Critical (<25% HP) fighters drip crimson blood as they run!
          if (opts.enhancedFx && bloodMode !== 'off' && u.maxHp > 0) {
            const hpRatio = u.hp / u.maxHp;
            if (hpRatio < 0.58 && u.hp > 0) {
              const critical = hpRatio < 0.25;
              const moving = Math.abs(u.vx) > 0.6 || u.inAir === 1;
              const baseInterval =
                bloodMode === 'bloody'
                  ? critical
                    ? moving
                      ? 175
                      : 260
                    : moving
                      ? 380
                      : 560
                  : critical
                    ? 420
                    : 780;
              const lastBleed = this.bleedTimers.get(u.id) ?? 0;
              if (nowMs - lastBleed >= baseInterval) {
                this.bleedTimers.set(u.id, nowMs);
                const drops = critical && bloodMode === 'bloody' ? 2 : 1;
                for (let b = 0; b < drops; b++) {
                  this.particles.push({
                    x: pos.x + (Math.random() - 0.5) * 9,
                    y: pos.y - u.height * (0.28 + Math.random() * 0.35),
                    vx: -u.vx * 0.14 + (Math.random() - 0.5) * 0.55,
                    vy: critical ? 0.35 + Math.random() * 0.5 : 0.25 + Math.random() * 0.35,
                    gravity: 0.18,
                    size: (critical ? 1.75 : 1.35) + Math.random() * 0.6,
                    color: b === 0 ? '#f80000' : '#c80000',
                    life: 0.55 + Math.random() * 0.25,
                    maxLife: 0.8,
                    kind: 'blood',
                  });
                }
                this.trimParticles(320);
              }
            }
          }

          // 5. Infection Mode Biohazard Dripping (Mutants drip dark blood & toxic acid; Poisoned Soldiers bubble venom!)
          if (opts.enhancedFx && snap.mode === 10) {
            const isZombie = !!u.infected;
            const isPoisoned = !isZombie && (u.poisonTicks ?? 0) > 0;
            if (isZombie || isPoisoned) {
              const bioKey = 1000 + u.id;
              const lastBio = this.bleedTimers.get(bioKey) ?? 0;
              const bioInterval = u.isAlphaMutant ? 190 : isPoisoned ? 220 : 300;
              if (nowMs - lastBio >= bioInterval) {
                this.bleedTimers.set(bioKey, nowMs);
                // Dripping 50/50 random mix of crimson blood & vivid toxic green acid (BOTH splat onto decks!)
                const isGreenAcid = Math.random() < 0.52;
                this.particles.push({
                  x: pos.x + (Math.random() - 0.5) * 10,
                  y: pos.y - u.height * (0.25 + Math.random() * 0.42),
                  vx: -u.vx * 0.12 + (Math.random() - 0.5) * 0.5,
                  vy: 0.3 + Math.random() * 0.45,
                  gravity: 0.17,
                  size: (u.isAlphaMutant ? 1.85 : 1.45) + Math.random() * 0.5,
                  color: isGreenAcid
                    ? isPoisoned
                      ? '#4ade80'
                      : '#22c55e'
                    : bloodMode !== 'off'
                      ? '#c80000'
                      : '#22c55e',
                  life: 0.52 + Math.random() * 0.22,
                  maxLife: 0.74,
                  kind: 'blood',
                });
                // Rising toxic green bio-spore mist on Alpha Mutants & Poisoned Soldiers!
                if (u.isAlphaMutant || isPoisoned) {
                  this.particles.push({
                    x: pos.x + (Math.random() - 0.5) * 10,
                    y: pos.y - u.height * (0.45 + Math.random() * 0.35),
                    vx: (Math.random() - 0.5) * 0.4,
                    vy: -(0.35 + Math.random() * 0.45),
                    gravity: -0.01,
                    size: 3.4 + Math.random() * 2.0,
                    color: isPoisoned ? '#86efac' : '#22c55e',
                    life: 0.42 + Math.random() * 0.2,
                    maxLife: 0.62,
                    kind: 'smoke',
                  });
                }
              }
            }
          }

          const barColor =
            u.isJuggernaut
              ? 0xfacc15
              : snap.mode === 10
                ? u.infected
                  ? u.isAlphaMutant
                    ? 0x22c55e
                    : 0x84cc16
                  : (u.poisonTicks ?? 0) > 0
                    ? 0x4ade80
                    : 0x2563eb
                : isTeamMode(snap.mode)
                  ? u.team === 0
                    ? 0x2563eb
                    : 0xef4444
                  : u.hpBarColor;

          // Crisp vector health bar (pulsing toxic neon-green rim when poisoned!)
          ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
          ctx.fillRect((sx - halfW) * S, (sy - u.height - 10) * S, u.width * S, 5 * S);
          ctx.fillStyle = colorHex(barColor);
          ctx.fillRect((sx - halfW + 1) * S, (sy - u.height - 9.5) * S, Math.max(0, u.hpBarWidth - 1) * S, 4 * S);
          ctx.strokeStyle =
            (u.poisonTicks ?? 0) > 0 && Math.floor(nowMs / 180) % 2 === 0 ? '#4ade80' : '#000000';
          ctx.lineWidth = Math.max(1, S * ((u.poisonTicks ?? 0) > 0 ? 0.9 : 0.6));
          ctx.strokeRect((sx - halfW) * S, (sy - u.height - 10) * S, u.width * S, 5 * S);

          // Chargeable Frag Grenade Throw Power Gauge + Tactile Parabolic Preview Dots!
          if (u.grenadeCharge !== undefined && u.grenadeCharge >= 0) {
            const pwr = Math.max(0, Math.min(1, u.grenadeCharge));
            const dirSign = (isLocalPred && opts.predictedLocalPos?.dir !== undefined ? opts.predictedLocalPos.dir : u.dir) === 1 ? 1 : -1;
            const barW = 28 * S;
            const barH = 4.2 * S;
            const bx = (sx - 14) * S;
            const by = (sy - u.height - 16.5) * S;
            ctx.save();
            ctx.fillStyle = '#000000';
            ctx.fillRect(bx - 1 * S, by - 1 * S, barW + 2 * S, barH + 2 * S);
            ctx.fillStyle = '#1f2937';
            ctx.fillRect(bx, by, barW, barH);
            ctx.fillStyle = pwr < 0.45 ? '#4ade80' : pwr < 0.8 ? '#facc15' : '#ef4444';
            ctx.fillRect(bx, by, Math.max(2 * S, barW * (0.14 + pwr * 0.86)), barH);

            // Subtle parabolic aim arc dots (local player only so arena stays clean!)
            if (u.id === mySlot) {
              const pvx = dirSign * (6.8 + pwr * 7.2) + Math.trunc(u.vx * 0.4);
              const pvy = -(5.8 + pwr * 6.0);
              let ax = sx + dirSign * 6;
              let ay = sy - Math.max(14, u.height - 6);
              let vySim = pvy;
              for (let step = 1; step <= 6; step++) {
                vySim = Math.min(15, vySim + 2);
                ax += pvx;
                ay += vySim;
                const dotR = Math.max(1.2, (2.2 - step * 0.2) * S);
                ctx.globalAlpha = Math.max(0.25, 0.9 - step * 0.11);
                ctx.fillStyle = '#000000';
                ctx.beginPath();
                ctx.arc(ax * S, ay * S, dotR + 0.6 * S, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = pwr > 0.78 ? '#ff6b00' : '#ffe84d';
                ctx.beginPath();
                ctx.arc(ax * S, ay * S, dotR, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            ctx.restore();
          }

          // Ground shadow ellipse (altitude-reactive alpha & width so jump landing depth is crystal clear!)
          if (u.shadowY !== (snap.mapHeight << 4) - 16) {
            const altGap = Math.max(0, u.shadowY - pos.y);
            const shW = u.width - altGap - u.shadowClip;
            if (shW > 2) {
              const shX = sx - halfW + (altGap >> 1) + (u.shadowClip >> 1);
              const shY = u.shadowY - cg;
              const shAlpha = opts.enhancedFx ? Math.max(0.16, 0.54 - altGap * 0.0045) : 0.5;
              const shRy = opts.enhancedFx ? Math.max(2.0, 4.0 - altGap * 0.02) : 4;
              ctx.fillStyle = `rgba(0,0,0,${shAlpha.toFixed(2)})`;
              ctx.beginPath();
              ctx.ellipse((shX + shW / 2) * S, (shY + 4) * S, (shW / 2) * S, shRy * S, 0, 0, Math.PI * 2);
              ctx.fill();
              if (u.isAlphaMutant || u.isLastSurvivor || u.isJuggernaut) {
                ctx.fillStyle = u.isAlphaMutant
                  ? 'rgba(34, 197, 94, 0.34)'
                  : u.isLastSurvivor
                    ? 'rgba(56, 189, 248, 0.30)'
                    : 'rgba(245, 158, 11, 0.28)';
                ctx.beginPath();
                ctx.ellipse((shX + shW / 2) * S, (shY + 4) * S, (shW / 2) * S, shRy * S, 0, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }

        // Animated Hand-Inked Blue Quad Damage Power Aura (HD + Classic, with 2-stage Expiration Warning Blink!)
        let quadAuraVis = 0;
        if (u.alive === 1 && u.quadTimer > 0) {
          if (u.quadTimer > 52) {
            // Steady active blazing aura (> 4.0s remaining)
            quadAuraVis = 1.0;
          } else if (u.quadTimer > 26) {
            // Warning Phase 1 (4.0s -> 2.0s): unmistakable medium blink (~5 Hz)
            quadAuraVis = Math.sin(nowMs * 0.032 + u.id) > -0.15 ? 0.95 : 0.18;
          } else {
            // Warning Phase 2 (final 2.0s): urgent rapid flicker (~11 Hz) before power-down!
            quadAuraVis = Math.sin(nowMs * 0.072 + u.id) > -0.05 ? 1.0 : 0.0;
          }
          if (quadAuraVis > 0.02) {
            const qx = sx * S;
            const qy = (sy - u.height * 0.5) * S;
            const qPulse = 0.88 + 0.12 * Math.sin(nowMs * 0.018 + u.id);
            ctx.save();
            ctx.globalAlpha = quadAuraVis;
            // Electric blue ambient aura shadow & ground reflection (zero-lag GPU glow stamp!)
            this.drawGlowStamp(ctx, qx, qy, 26 * S, 32, 148, 255, 0.56 * qPulse);
            this.drawGlowStamp(ctx, qx, (sy + 1) * S, 18 * S, 56, 189, 248, 0.42 * qPulse);

            const quadImg = this.pack.images['fx_quad_aura'];
            if (quadImg && quadImg.complete && quadImg.naturalWidth > 0) {
              const fw = quadImg.naturalWidth / 4;
              const fh = quadImg.naturalHeight;
              const qFrame = (Math.floor(nowMs / 72) + u.id) & 3;
              // Sized cleanly around both Soldier & Mutant (46x54 logical px, swirling base ring under boots!)
              const drawW = 46 * S * (0.97 + 0.03 * qPulse);
              const drawH = 54 * S * (0.98 + 0.02 * qPulse);
              ctx.drawImage(
                quadImg,
                qFrame * fw,
                0,
                fw,
                fh,
                Math.round(qx - drawW * 0.5),
                Math.round((sy + 3.5) * S - drawH),
                Math.round(drawW),
                Math.round(drawH)
              );
            }
            ctx.restore();
          }
        }

        // Juggernaut Boss, Gun Game Bounty, Alpha Mutant, OR Last Survivor Heroic Aura!
        if (u.alive === 1 && u.isJuggernaut) {
          this.drawJuggernautAura(ctx, sx, sy, halfW, u.height, S, nowMs);
        } else if (u.alive === 1 && u.isGunLeader) {
          this.drawGunLeaderAura(ctx, sx, sy, halfW, u.height, S, nowMs);
        } else if (u.alive === 1 && u.isAlphaMutant) {
          this.drawAlphaMutantAura(ctx, sx, sy, halfW, u.height, S, nowMs);
        } else if (u.alive === 1 && u.isLastSurvivor) {
          this.drawLastSurvivorAura(ctx, sx, sy, halfW, u.height, S, nowMs);
        }

        // Spawn Protection — Back Hexagonal Honeycomb Forcefield Dome!
        if (u.alive === 1 && u.spawnProtect > 0) {
          this.drawSpawnShieldBack(ctx, sx, sy, halfW, u.height, u.spawnProtect, S, nowMs);
        }

        // Active Hill Zone check (foreground energy veil overlays fighters so they step genuinely INSIDE the zone!)
        const inActiveHill =
          u.alive === 1 &&
          !!snap.hill &&
          Math.abs(pos.x - snap.hill.x) <= snap.hill.radius &&
          Math.abs(pos.y - snap.hill.y) <= 44;

        // Composite character sprite parts (local MP player uses instant 0ms predicted facing & walk legs!)
        const effDir = isLocalPred && opts.predictedLocalPos?.dir !== undefined ? opts.predictedLocalPos.dir : u.dir;
        const effVx = isLocalPred && opts.predictedLocalPos?.vx !== undefined ? opts.predictedLocalPos.vx : u.vx;
        const effInAir = isLocalPred && opts.predictedLocalPos?.inAir !== undefined ? opts.predictedLocalPos.inAir : u.inAir;
        const wRow = this.assets.data.weaponTables[u.weapon];
        let useAnimState = u.animState;
        let useAnimFrame = u.animFrame;
        if (isLocalPred && u.alive === 1 && u.animState === 0 && effInAir === 0 && Math.abs(effVx) > 0.5) {
          const walkCount = Math.max(1, wRow[8]);
          useAnimState = 0;
          useAnimFrame = Math.abs(Math.floor(pos.x / 6)) % walkCount;
        }
        const frameIdx =
          wRow[0] + wRow[7 + (useAnimState << 1)] + useAnimFrame + u.skinOffset;
        const frame = this.assets.data.animFrames[frameIdx];
        const dirSign = effDir === 0 ? -1 : 1;

        // Metal Slug 2-Frame X-Ray Electrocution Death (370ms high-voltage strobe on Plasma & Railgun kills!)
        const electro = u.alive === 0 && opts.enhancedFx ? this.electroDeaths.get(u.id) : undefined;
        if (electro) {
          const xrayKey = electro.skinOffset > 0 ? 'xray_soldier' : 'xray_mutant';
          const xrayImg = this.pack.images[xrayKey];
          if (xrayImg && xrayImg.complete && xrayImg.naturalWidth > 0) {
            const xw = xrayImg.naturalWidth / S;
            const xh = xrayImg.naturalHeight / S;
            const strobeOn = (Math.floor(nowMs / 42) & 1) === 1;
            const jitX = Math.sin(nowMs * 0.24 + u.id * 2.1) * 1.5;
            const jitY = Math.cos(nowMs * 0.29 + u.id * 1.7) * 0.9;
            const drawCx = sx + jitX;
            const drawFootY = sy + jitY;

            ctx.save();
            // Electric aura halo behind spasming skeleton (zero-gradient GPU glow stamp!)
            this.drawGlowStamp(
              ctx,
              drawCx * S,
              (drawFootY - xh * 0.5) * S,
              24 * S,
              strobeOn ? 224 : 56,
              strobeOn ? 242 : 189,
              254,
              strobeOn ? 0.72 : 0.44
            );

            ctx.translate(Math.floor(drawCx * S), Math.floor(drawFootY * S));
            if (dirSign === -1) ctx.scale(-1, 1);
            const drawXrayImg =
              (strobeOn ? this.getXrayFlashSprite(xrayKey, electro.weapon === 5) : null) ?? xrayImg;
            ctx.drawImage(drawXrayImg, Math.floor((-xw * 0.5) * S), Math.floor(-xh * S), xw * S, xh * S);

            // 3 Jagged high-voltage lightning bolts crackling off the skeleton during the strobe!
            const boltSeed = Math.floor(nowMs / 36) + u.id * 13;
            for (let b = 0; b < 3; b++) {
              const a0 = ((boltSeed * 1.7 + b * 2.1) % (Math.PI * 2));
              const bx0 = Math.cos(a0) * 6 * S;
              const by0 = (-xh * 0.5 + Math.sin(a0) * 9) * S;
              const bx1 = bx0 + Math.cos(a0 + 0.35) * 9 * S;
              const by1 = by0 + Math.sin(a0 + 0.35) * 9 * S;
              const bx2 = bx1 + Math.cos(a0 - 0.4) * 8 * S;
              const by2 = by1 + Math.sin(a0 - 0.4) * 8 * S;
              ctx.strokeStyle =
                b === 0 ? '#ffffff' : electro.weapon === 5 && b === 1 ? '#fde047' : '#38bdf8';
              ctx.lineWidth = Math.max(1.2, (strobeOn ? 1.5 : 1.0) * S);
              ctx.beginPath();
              ctx.moveTo(bx0, by0);
              ctx.lineTo(bx1, by1);
              ctx.lineTo(bx2, by2);
              ctx.stroke();
            }
            ctx.restore();

            // Puff charred electrical smoke straight up right as the skeleton finishes electrocution & drops!
            if (electro.life < 0.065 && !electro.smokeSpawned) {
              electro.smokeSpawned = true;
              for (let sm = 0; sm < 4; sm++) {
                this.particles.push({
                  x: pos.x + (Math.random() - 0.5) * 10,
                  y: pos.y - 10 - sm * 5,
                  vx: (Math.random() - 0.5) * 0.5,
                  vy: -(0.55 + Math.random() * 0.6),
                  gravity: -0.015,
                  size: 3.6 + Math.random() * 2.2,
                  color: sm === 0 ? '#94a3b8' : '#334155',
                  life: 0.65 + Math.random() * 0.3,
                  maxLife: 0.95,
                  kind: 'smoke',
                });
              }
            }
          }
        } else if (frame) {
          const hitFlashRem = opts.enhancedFx ? (this.hitFlashTimers.get(u.id) ?? 0) : 0;
          const flashing = hitFlashRem > 0;
          const applyCorpseAlpha = u.alive === 0 && corpseAlpha < 0.995;
          if (applyCorpseAlpha) {
            ctx.save();
            ctx.globalAlpha = corpseAlpha;
          }
          // Run-and-gun / Run-and-saw AND Mid-Air Chainsaw leg animation!
          // 1. Grounded moving + attack: substitute animated running legs (st0) + natural stride bob.
          // 2. Mid-air Chainsaw attack (w=0, st=2, inAir=1): substitute tucked airborne jump/fall legs (st4 f1/f2) + lift upper body!
          let altLegFrame: number[] | undefined;
          let bodyOffsetY = 0;
          if (u.alive === 1 && u.animState === 2) {
            if (u.inAir === 0 && Math.abs(u.vx) > 0) {
              const walkCount = Math.max(1, wRow[8]);
              const walkIdx = Math.abs(Math.floor(pos.x / 6)) % walkCount;
              altLegFrame = this.assets.data.animFrames[wRow[0] + wRow[7] + walkIdx + u.skinOffset];
              bodyOffsetY = walkIdx === 2 ? -2 : walkIdx === 1 || walkIdx === 3 ? -1 : 0;
            } else if (u.weapon === 0 && u.inAir === 1) {
              const jumpLegIdx = u.vy < 0 ? 1 : 2; // st4 f1 = rising tucked legs (id=3), f2 = falling legs (id=7)
              altLegFrame = this.assets.data.animFrames[wRow[0] + wRow[15] + jumpLegIdx + u.skinOffset];
              bodyOffsetY = -7;
            }
          }
          const isChargingGrenade = u.alive === 1 && (u.grenadeCharge ?? 0) > 0;
          const throwAnimRem = u.alive === 1 ? (this.grenadeThrowTimers.get(u.id) ?? 0) : 0;
          const zombieSlashRem = u.alive === 1 ? (this.zombieSlashTimers.get(u.id) ?? 0) : 0;
          const prevWpn = this.lastRenderedWeapon.get(u.id);
          const weaponChanged = u.alive === 1 && prevWpn !== undefined && prevWpn !== u.weapon;
          if (u.alive === 1) {
            this.lastRenderedWeapon.set(u.id, u.weapon);
          } else {
            this.lastRenderedWeapon.delete(u.id);
          }
          const armActionNow =
            u.animState === 2 ||
            isChargingGrenade ||
            throwAnimRem > 0 ||
            zombieSlashRem > 0 ||
            weaponChanged;
          if (armActionNow) {
            this.armBusyUntilMs.set(u.id, Math.max(this.armBusyUntilMs.get(u.id) ?? 0, nowMs + 380));
          }
          const armBusyNow = armActionNow || (this.armBusyUntilMs.get(u.id) ?? 0) > nowMs;

          const taunt = u.alive === 1 ? snap.taunts?.find((tb) => tb.unitId === u.id) : undefined;
          let isTauntFistPump = false;
          if (taunt) {
            const tKey = `${taunt.unitId}:${taunt.expiresTick}`;
            if (armBusyNow) {
              // Firing, throwing/charging grenade, or switching/picking up a weapon immediately cancels (or skips) the wave arm — speech bubble stays!
              this.tauntArmCancelled.add(tKey);
              if (this.tauntArmCancelled.size > 64) {
                const oldest = this.tauntArmCancelled.values().next().value;
                if (oldest) this.tauntArmCancelled.delete(oldest);
              }
            } else if (!this.tauntArmCancelled.has(tKey) && taunt.expiresTick - snap.tick > 8) {
              isTauntFistPump = true;
            }
          }
          let isVictoryWinner = false;
          if (u.alive === 1 && snap.matchOver) {
            if (snap.mode === 1 || snap.mode === 8) {
              const ts = snap.teamScores;
              if (ts && ts[0] !== ts[1]) {
                isVictoryWinner = u.team === (ts[0] > ts[1] ? 0 : 1);
              } else {
                isVictoryWinner = snap.sortedOrder[0] === u.id;
              }
            } else if (snap.mode === 3) {
              const fs = snap.flagScores;
              if (fs[0] !== fs[1]) {
                isVictoryWinner = u.team === (fs[0] > fs[1] ? 0 : 1);
              } else {
                isVictoryWinner = snap.sortedOrder[0] === u.id;
              }
            } else if (snap.mode === 10) {
              isVictoryWinner = (snap.survivorCount ?? 0) > 0 ? !u.infected : !!u.infected;
            } else {
              isVictoryWinner = snap.sortedOrder[0] === u.id;
            }
          }
          const isInfectedMutant = u.alive === 1 && snap.mode === 10 && !!u.infected;
          const isGoldSawLeader = u.alive === 1 && snap.mode === 6 && !!u.isGunLeader && u.weapon === 0;
          const customArmMode:
            | 'none'
            | 'grenade_charge'
            | 'grenade_throw'
            | 'zombie_idle'
            | 'zombie_slash'
            | 'goldsaw'
            | 'taunt' = isChargingGrenade
            ? 'grenade_charge'
            : throwAnimRem > 0
              ? 'grenade_throw'
              : isInfectedMutant && zombieSlashRem > 0
                ? 'zombie_slash'
                : isVictoryWinner || isTauntFistPump
                  ? 'taunt'
                  : isInfectedMutant
                    ? 'zombie_idle'
                    : isGoldSawLeader
                      ? 'goldsaw'
                      : 'none';
          let torsoYDelta = 0;

          // 60fps Weapon Spring Recoil, Muzzle Climb & Running/Airborne Weapon Sway!
          let weaponOffX = 0;
          let weaponOffY = 0;
          let weaponRot = 0;
          let runSwayX = 0;
          let runSwayY = 0;
          let runSwayRot = 0;
          let airSwayTilt = 0;
          if (u.alive === 1 && opts.enhancedFx) {
            const ws = this.getWeaponSpring(u.id);
            const absVx = Math.abs(u.vx);
            if (u.inAir === 0 && absVx > 0.1) {
              const speedRatio = Math.min(1.25, absVx / 3.2);
              ws.swayPhase += dtSec * (9.2 + speedRatio * 5.6);
              ws.swayAmp += (Math.min(1, speedRatio) - ws.swayAmp) * Math.min(1, dtSec * 12);
              ws.airTilt += (0 - ws.airTilt) * Math.min(1, dtSec * 14);
            } else if (u.inAir === 1) {
              ws.swayAmp += (0 - ws.swayAmp) * Math.min(1, dtSec * 10);
              const targetAirTilt = Math.max(-0.1, Math.min(0.11, -u.vy * 0.014));
              ws.airTilt += (targetAirTilt - ws.airTilt) * Math.min(1, dtSec * 11);
            } else {
              ws.swayAmp += (0 - ws.swayAmp) * Math.min(1, dtSec * 10);
              ws.airTilt += (0 - ws.airTilt) * Math.min(1, dtSec * 14);
            }

            const breath = Math.sin(nowMs * 0.0042 + u.id * 1.9);
            const idleY = breath * 0.45 * (1 - ws.swayAmp);
            const idleRot = breath * 0.014 * (1 - ws.swayAmp);

            runSwayX = Math.cos(ws.swayPhase) * 1.15 * ws.swayAmp;
            runSwayY = Math.abs(Math.sin(ws.swayPhase)) * 1.25 * ws.swayAmp;
            runSwayRot = Math.sin(ws.swayPhase) * 0.048 * ws.swayAmp;
            airSwayTilt = ws.airTilt;

            let sawX = 0;
            let sawY = 0;
            let sawRot = 0;
            if (u.weapon === 0) {
              if (u.animState === 2) {
                const bite = u.meleeHit > 0 ? 1.55 : 1.0;
                sawX = 1.1 + Math.sin(nowMs * 0.048 + u.id) * 0.42 * bite;
                sawY = Math.cos(nowMs * 0.056 + u.id) * 0.36 * bite;
                sawRot = -0.075;
              } else {
                sawX = Math.sin(nowMs * 0.032 + u.id) * 0.2;
                sawY = Math.cos(nowMs * 0.038 + u.id) * 0.16;
              }
            }

            weaponOffX = ws.kickX + runSwayX + sawX;
            weaponOffY = ws.kickY + runSwayY + idleY + sawY + (u.inAir === 1 ? -airSwayTilt * 7 : 0);
            weaponRot = ws.rot + runSwayRot + idleRot + airSwayTilt + sawRot;
          }

          let partLen = frame.length;
          if (u.weapon === 0 && u.meleeHit === 0 && u.animState === 2 && u.animFrame > 0) {
            partLen = Math.max(0, partLen - 3);
          }
          for (let k = 0; k < partLen; k += 3) {
            let pdx = frame[k];
            let pdy = frame[k + 1];
            let sprId = frame[k + 2];
            if (sprId === 0) continue;
            let spr = uSprites[sprId];
            if (!spr || spr.w <= 0 || spr.h <= 0) continue;

            if (altLegFrame) {
              if (k === 0 && spr.sheet === 1 && altLegFrame.length >= 3 && altLegFrame[2] !== 0) {
                const legSpr = uSprites[altLegFrame[2]];
                if (legSpr && legSpr.w > 0 && legSpr.h > 0) {
                  pdx = altLegFrame[0];
                  pdy = altLegFrame[1];
                  sprId = altLegFrame[2];
                  spr = legSpr;
                }
              } else {
                pdy += bodyOffsetY;
              }
            }

            // Track exact torso vertical bob (idle torso bottom pdy === -11) so custom arms lock pixel-perfect onto shoulder!
            if (sprId === 13 || sprId === 86) {
              torsoYDelta = pdy + 11;
            } else if (customArmMode !== 'none' && spr.sheet !== 1) {
              // Swap out the standard weapon-arm layer whenever a custom mode/grenade arm is active!
              continue;
            } else if (
              u.alive === 1 &&
              opts.enhancedFx &&
              spr.sheet === 0 &&
              (sprId === 52 || sprId === 53 || sprId === 55 || sprId === 56)
            ) {
              // Replace legacy baked 2008 muzzle-flash sprites with our barrel-welded hand-inked fx_muzzle.png!
              continue;
            }

            const recoilX = u.alive === 1 && opts.enhancedFx ? (this.recoilOffsets.get(u.id) ?? 0) : 0;
            let drawX = dirSign * pdx + sx + recoilX;
            const drawY = pdy + sy - spr.h;

            // Battle-Damaged Low-HP Torso Swap (HP <= 35%): cracked goggles, scuffed helmet & blood smears!
            if (u.alive === 1 && u.maxHp > 0 && u.hp / u.maxHp <= 0.35 && (sprId === 13 || sprId === 86)) {
              const hurtImg = this.pack.images[sprId === 86 ? 'torso_soldier_hurt' : 'torso_mutant_hurt'];
              if (hurtImg && hurtImg.complete && hurtImg.naturalWidth > 0) {
                if (dirSign === -1) {
                  drawX -= spr.w;
                  ctx.save();
                  ctx.translate(Math.floor((drawX + spr.w) * S), Math.floor(drawY * S));
                  ctx.scale(-1, 1);
                  ctx.drawImage(hurtImg, 0, 0, spr.w * S, spr.h * S);
                  ctx.restore();
                } else {
                  ctx.drawImage(hurtImg, Math.floor(drawX * S), Math.floor(drawY * S), spr.w * S, spr.h * S);
                }
                continue;
              }
            }

            const baseSheet = this.pack.unitSheets[spr.sheet];
            if (!baseSheet) continue;

            // Apply shoulder-pivot spring recoil + muzzle climb + running sway ONLY to the weapon-arm & muzzle-flash layer!
            const isFaceGlowOverlay =
              sprId === 28 || sprId === 29 || sprId === 30 || sprId === 87 || sprId === 97;
            const isWeaponArmLayer =
              u.alive === 1 &&
              opts.enhancedFx &&
              spr.sheet !== 1 &&
              sprId !== 13 &&
              sprId !== 86 &&
              !isFaceGlowOverlay;
            const applyWeaponTransform =
              isWeaponArmLayer &&
              (Math.abs(weaponRot) > 0.001 || Math.abs(weaponOffX) > 0.02 || Math.abs(weaponOffY) > 0.02);

            if (applyWeaponTransform) {
              const pivotScreenX = (sx + recoilX + dirSign * -9) * S;
              const pivotScreenY = (sy + torsoYDelta - 20) * S;
              ctx.save();
              ctx.translate(pivotScreenX, pivotScreenY);
              if (weaponRot !== 0) {
                ctx.rotate(dirSign * weaponRot);
              }
              ctx.translate(
                dirSign * weaponOffX * S - pivotScreenX,
                weaponOffY * S - pivotScreenY
              );
            }

            if (dirSign === -1 && spr.sheet < 5) {
              drawX -= spr.w;
              const flipped = this.pack.unitSheets[spr.sheet + 9];
              const srcX = baseSheet.width - (spr.w + spr.x) * S;
              ctx.drawImage(
                flipped,
                srcX,
                spr.y * S,
                spr.w * S,
                spr.h * S,
                Math.floor(drawX * S),
                Math.floor(drawY * S),
                spr.w * S,
                spr.h * S
              );
            } else {
              ctx.drawImage(
                baseSheet,
                spr.x * S,
                spr.y * S,
                spr.w * S,
                spr.h * S,
                Math.floor(drawX * S),
                Math.floor(drawY * S),
                spr.w * S,
                spr.h * S
              );
            }

            if (applyWeaponTransform) {
              ctx.restore();
            }
          }

          // Barrel-Welded Hand-Inked Muzzle Flash (locked pixel-exact to the real barrel bore + live spring recoil!)
          if (u.alive === 1 && opts.enhancedFx && customArmMode === 'none' && this.muzzleFlashes.length > 0) {
            const mf = this.muzzleFlashes.find((m) => m.owner === u.id && m.weapon === u.weapon);
            const muzSheet = mf ? this.pack.images['fx_muzzle'] : null;
            if (mf && muzSheet && muzSheet.complete && muzSheet.naturalWidth > 0) {
              const isSol = u.skinOffset > 0;
              const w = mf.weapon;
              const tipX =
                w === 1 ? (isSol ? 22.5 : 22.8) :
                w === 2 ? (isSol ? 25.2 : 24.0) :
                w === 3 ? (isSol ? 22.2 : 21.5) :
                w === 4 ? (isSol ? 27.5 : 26.5) :
                w === 5 ? (isSol ? 24.2 : 23.2) : 22;
              const tipY =
                w === 1 ? (isSol ? -13.4 : -14.0) :
                w === 2 ? (isSol ? -15.5 : -14.8) :
                w === 3 ? (isSol ? -15.6 : -15.9) :
                w === 4 ? (isSol ? -18.1 : -18.2) :
                w === 5 ? (isSol ? -17.1 : -17.5) : -15;
              const frac = Math.max(0, mf.life / mf.maxLife);
              const recoilX = this.recoilOffsets.get(u.id) ?? 0;
              const cw = muzSheet.naturalWidth >> 2;
              const ch = muzSheet.naturalHeight;
              const cell = w === 3 ? 1 : w === 4 ? 2 : w === 5 ? 3 : 0;
              const baseSz =
                (w === 5 ? 25 : w === 3 ? 24 : w === 2 ? 21 : w === 4 ? 20 : 17) *
                (0.84 + frac * 0.28) *
                S;
              const pivotScreenX = (sx + recoilX + dirSign * -9) * S;
              const pivotScreenY = (sy + torsoYDelta - 20) * S;

              ctx.save();
              ctx.globalAlpha = Math.min(1, frac * 1.75);
              // Apply the EXACT same shoulder-pivot spring recoil + muzzle climb as the gun barrel!
              ctx.translate(pivotScreenX, pivotScreenY);
              if (weaponRot !== 0) ctx.rotate(dirSign * weaponRot);
              ctx.translate(dirSign * weaponOffX * S - pivotScreenX, weaponOffY * S - pivotScreenY);

              // Anchor flush onto the barrel bore (-2.0px tuck so blast erupts straight out of the bore hole!)
              ctx.translate((sx + recoilX + dirSign * (tipX - 2.0)) * S, (sy + torsoYDelta + tipY) * S);
              if (dirSign === -1) ctx.scale(-1, 1);
              ctx.drawImage(muzSheet, cell * cw, 0, cw, ch, 0, -baseSz * 0.5, baseSz, baseSz);
              ctx.restore();
            }
          }

          // Custom Hand-Inked Arm Overlay: Grenade Charge/Throw, Taunt/Victory Fist-Pump, Infection Claws & Golden Chainsaw!
          if (customArmMode !== 'none') {
            const isSoldier = u.skinOffset > 0;
            const armKey =
              customArmMode === 'grenade_charge'
                ? isSoldier
                  ? 'arm_soldier_charge'
                  : 'arm_mutant_charge'
                : customArmMode === 'grenade_throw'
                  ? isSoldier
                    ? 'arm_soldier_throw'
                    : 'arm_mutant_throw'
                  : customArmMode === 'taunt'
                    ? isSoldier
                      ? 'arm_soldier_taunt'
                      : 'arm_mutant_taunt'
                    : customArmMode === 'zombie_slash'
                      ? 'arm_zombie_slash'
                      : customArmMode === 'zombie_idle'
                        ? 'arm_zombie_idle'
                        : isSoldier
                          ? 'arm_soldier_goldsaw'
                          : 'arm_mutant_goldsaw';
            const armImg = this.pack.images[armKey];
            if (armImg && armImg.complete && armImg.naturalWidth > 0) {
              const armW = armImg.naturalWidth / S;
              const armH = armImg.naturalHeight / S;
              const recoilX = opts.enhancedFx ? (this.recoilOffsets.get(u.id) ?? 0) : 0;
              let aDx = isSoldier ? -15 : -16;
              let aTop = -24;
              let armRot = 0;
              if (customArmMode === 'grenade_charge') {
                const pull = Math.min(1, u.grenadeCharge ?? 0);
                aDx = -24 - pull * 1.8;
                aTop = -35 - pull * 1.1;
              } else if (customArmMode === 'grenade_throw') {
                const lunge = Math.max(0, (throwAnimRem - 0.14) / 0.1) * 2.0;
                aDx = (isSoldier ? -14 : -15) + lunge;
                aTop = -24;
              } else if (customArmMode === 'taunt') {
                const pumpWave = Math.sin(nowMs * 0.022 + u.id * 1.3);
                const pumpLift = Math.max(0, pumpWave);
                aDx = (isSoldier ? -14 : -15) + pumpLift * 0.7;
                aTop = (isSoldier ? -24 : -23) - pumpLift * 1.8;
                armRot = -pumpWave * 0.13;
              } else if (customArmMode === 'zombie_idle') {
                aDx = -15;
                aTop = -24 + Math.sin(nowMs * 0.0085 + u.id) * 0.7;
              } else if (customArmMode === 'zombie_slash') {
                // Smooth 3-phase weighty zombie claw swipe: wind-up (0..0.24) -> strike (0.24..0.58) -> natural recovery (0.58..1.0)!
                const p = 1 - Math.max(0, Math.min(1, zombieSlashRem / 0.36));
                if (p < 0.24) {
                  const w = Math.sin((p / 0.24) * Math.PI * 0.5);
                  aDx = -15 - w * 1.2;
                  aTop = -24 - w * 1.6;
                  armRot = -0.34 * w;
                } else if (p < 0.58) {
                  const s = (p - 0.24) / 0.34;
                  const ease = 0.5 - 0.5 * Math.cos(s * Math.PI);
                  aDx = -16.2 + ease * 5.0;
                  aTop = -25.6 + ease * 2.8;
                  armRot = -0.34 + ease * 0.60;
                } else {
                  const r = (p - 0.58) / 0.42;
                  const ease = 0.5 - 0.5 * Math.cos(r * Math.PI);
                  aDx = -11.2 - ease * 3.8;
                  aTop = -22.8 - ease * 1.2;
                  armRot = 0.26 * (1 - ease);
                }
              } else if (customArmMode === 'goldsaw') {
                const isSawing = u.animState === 2;
                const bite = isSawing && u.meleeHit > 0 ? 1.4 : 1.0;
                const vibX = isSawing ? Math.sin(nowMs * 0.11) * 0.9 * bite : Math.sin(nowMs * 0.05) * 0.3;
                const vibY = isSawing ? Math.cos(nowMs * 0.13) * 0.8 * bite : 0;
                aDx = (isSoldier ? -15 : -16) + vibX + runSwayX;
                aTop = -24 + vibY + runSwayY;
                armRot = (isSawing ? -0.14 : 0) + runSwayRot + airSwayTilt;
              }

              const anchorX = sx + recoilX;
              const anchorY = sy + torsoYDelta;
              const pivotX = -9; // Shoulder pivot in right-facing local space
              const pivotY = -20;

              ctx.save();
              ctx.translate(Math.floor(anchorX * S), Math.floor(anchorY * S));
              if (dirSign === -1) ctx.scale(-1, 1);
              if (armRot !== 0) {
                ctx.translate(pivotX * S, pivotY * S);
                ctx.rotate(armRot);
                ctx.translate(-pivotX * S, -pivotY * S);
              }
              ctx.drawImage(armImg, Math.floor(aDx * S), Math.floor(aTop * S), armW * S, armH * S);

              // Gleaming 4-point specular star glint dancing along the 24K Golden Chainsaw blade!
              if (customArmMode === 'goldsaw') {
                const glintPhase = (nowMs * 0.004 + u.id * 1.7) % (Math.PI * 2);
                const glintStr = Math.pow(Math.max(0, Math.sin(glintPhase)), 4);
                if (glintStr > 0.12) {
                  const gx = (aDx + 28 + Math.cos(glintPhase * 0.5) * 6) * S;
                  const gy = (aTop + 8) * S;
                  const gr = (3.5 + glintStr * 3.5) * S;
                  ctx.globalAlpha = Math.min(1, glintStr * 1.15);
                  ctx.fillStyle = '#ffffff';
                  ctx.beginPath();
                  ctx.moveTo(gx, gy - gr);
                  ctx.lineTo(gx + gr * 0.26, gy - gr * 0.26);
                  ctx.lineTo(gx + gr, gy);
                  ctx.lineTo(gx + gr * 0.26, gy + gr * 0.26);
                  ctx.lineTo(gx, gy + gr);
                  ctx.lineTo(gx - gr * 0.26, gy + gr * 0.26);
                  ctx.lineTo(gx - gr, gy);
                  ctx.lineTo(gx - gr * 0.26, gy - gr * 0.26);
                  ctx.closePath();
                  ctx.fill();
                }
              }
              ctx.restore();
            }
          }

          // Juggernaut Boss Heavy Armored Helmet + Obsidian-Gold Spiked Shoulder Pauldron Overlay!
          if (u.alive === 1 && u.isJuggernaut) {
            const isSoldier = u.skinOffset > 0;
            const recoilX = opts.enhancedFx ? (this.recoilOffsets.get(u.id) ?? 0) : 0;
            const anchorX = sx + recoilX;
            const anchorY = sy + torsoYDelta;
            const jHelm = this.pack.images['jugg_helmet'];
            const jPaul = this.pack.images['jugg_pauldron'];

            if (jHelm && jHelm.complete && jHelm.naturalWidth > 0) {
              const hw = jHelm.naturalWidth / S;
              const hh = jHelm.naturalHeight / S;
              const hx = -10;
              const hy = isSoldier ? -40 : -39;
              ctx.save();
              ctx.translate(Math.floor(anchorX * S), Math.floor(anchorY * S));
              if (dirSign === -1) ctx.scale(-1, 1);
              ctx.drawImage(jHelm, Math.floor(hx * S), Math.floor(hy * S), hw * S, hh * S);
              // Subtle 24K gold specular glint on the Boss war-helm crest
              const gPhase = (nowMs * 0.0032 + u.id * 2.3) % (Math.PI * 2);
              const gStr = Math.pow(Math.max(0, Math.sin(gPhase)), 6);
              if (gStr > 0.15) {
                const gx = (hx + 12.5) * S;
                const gy = (hy + 6.5) * S;
                const gr = (2.2 + gStr * 2.8) * S;
                ctx.globalAlpha = Math.min(1, gStr);
                ctx.fillStyle = '#fef08a';
                ctx.beginPath();
                ctx.moveTo(gx, gy - gr);
                ctx.lineTo(gx + gr * 0.25, gy - gr * 0.25);
                ctx.lineTo(gx + gr, gy);
                ctx.lineTo(gx + gr * 0.25, gy + gr * 0.25);
                ctx.lineTo(gx, gy + gr);
                ctx.lineTo(gx - gr * 0.25, gy + gr * 0.25);
                ctx.lineTo(gx - gr, gy);
                ctx.lineTo(gx - gr * 0.25, gy - gr * 0.25);
                ctx.closePath();
                ctx.fill();
              }
              ctx.restore();
            }

            if (jPaul && jPaul.complete && jPaul.naturalWidth > 0 && customArmMode !== 'grenade_charge') {
              const pw = jPaul.naturalWidth / S;
              const ph = jPaul.naturalHeight / S;
              const pxOff = isSoldier ? -16 : -17;
              const pyOff = -26;
              ctx.save();
              ctx.translate(Math.floor(anchorX * S), Math.floor(anchorY * S));
              if (dirSign === -1) ctx.scale(-1, 1);
              if (opts.enhancedFx && customArmMode === 'none') {
                const pRot = weaponRot * 0.45;
                if (Math.abs(pRot) > 0.002) {
                  ctx.translate(-9 * S, -20 * S);
                  ctx.rotate(pRot);
                  ctx.translate(9 * S, 20 * S);
                }
                ctx.translate(weaponOffX * 0.45 * S, weaponOffY * 0.45 * S);
              }
              ctx.drawImage(jPaul, Math.floor(pxOff * S), Math.floor(pyOff * S), pw * S, ph * S);
              ctx.restore();
            }
          }

          if (applyCorpseAlpha) {
            ctx.restore();
          }
          // Zero-ctx.filter Additive Impact Flash Burst (eliminates 5MP GPU pipeline flush on every bullet hit!)
          if (flashing && u.alive === 1) {
            const flashAlpha = Math.min(0.88, hitFlashRem * 7.5);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            this.drawGlowStamp(ctx, sx * S, (sy - u.height * 0.54) * S, 18 * S, 255, 245, 210, flashAlpha);
            ctx.restore();
          }
        }

        // Spawn Protection — Front Orbital Shield Arcs & Rim Specular (wraps over the fighter in 3D!)
        if (u.alive === 1 && u.spawnProtect > 0) {
          this.drawSpawnShieldFront(ctx, sx, sy, halfW, u.height, u.spawnProtect, S, nowMs);
        }

        // Quad Damage — Foreground Crackling Electric Blue Arcs (synced to aura blink so power feels alive in 3D!)
        if (u.alive === 1 && u.quadTimer > 0 && quadAuraVis > 0.25) {
          const qx = sx * S;
          const qy = (sy - u.height * 0.52) * S;
          const arcStep = Math.floor(nowMs / 70);
          const isLowQuad = u.quadTimer <= 26;
          ctx.save();
          ctx.globalAlpha = quadAuraVis * 0.9;
          for (let a = 0; a < 2; a++) {
            const ang0 = ((arcStep * 2.3 + a * 3.14 + u.id * 1.7) % (Math.PI * 2));
            const ang1 = ang0 + 0.78;
            const rx = 14.5 * S;
            const ry = 18.5 * S;
            const x0 = qx + Math.cos(ang0) * rx * 0.72;
            const y0 = qy + Math.sin(ang0) * ry * 0.72;
            const xm = qx + Math.cos((ang0 + ang1) * 0.5) * rx + Math.sin(arcStep * 11 + a) * 2.5 * S;
            const ym = qy + Math.sin((ang0 + ang1) * 0.5) * ry + Math.cos(arcStep * 7 + a) * 2.5 * S;
            const x1 = qx + Math.cos(ang1) * rx * 0.95;
            const y1 = qy + Math.sin(ang1) * ry * 0.95;
            ctx.strokeStyle = isLowQuad || a === 0 ? '#f0f9ff' : '#38bdf8';
            ctx.lineWidth = Math.max(1, 1.0 * S);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(xm, ym);
            ctx.lineTo(x1, y1);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Subtle electric foreground shimmer over fighter when capturing the Hill Zone!
        if (inActiveHill && snap.hill) {
          this.drawZoneFighterShimmer(ctx, sx, sy, halfW, u.height, snap.hill, S, nowMs);
        }

        // Burn / electric effect
        if (u.burnTimer > 0) {
          const burnH = uSprites[46]?.h ?? 16;
          const by = u.inAir === 0 ? sy - burnH : sy - burnH - 12;
          this.drawUnitSprite(ctx, u.burnSprite + u.burnAnim, sx, by, dirSign);
        }

        // Crisp HD Multiplayer nametag
        if (opts.showNametags && u.alive === 1 && (u.isHuman || opts.isMultiplayer)) {
          const tagY = (sy - u.height - 14) * S;
          ctx.font = `700 ${Math.round(7.5 * S)}px "Segoe UI", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          const tw = ctx.measureText(u.name).width + 8 * S * 0.5;
          const th = 9 * S;
          ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.fillRect(sx * S - tw / 2, tagY - th + 2 * S, tw, th);
          ctx.fillStyle = u.id === mySlot ? '#fde047' : u.isHuman ? '#38bdf8' : '#e2e8f0';
          ctx.fillText(u.name, sx * S, tagY);
        }

        // Compact & Crystal-Clear Comic Taunt Speech Bubble (with smooth elastic pop-in & float-out animations!)
        const taunt = snap.taunts?.find((tb) => tb.unitId === u.id);
        if (taunt && u.alive === 1) {
          const tKey = `${taunt.unitId}:${taunt.expiresTick}`;
          let firstMs = this.tauntSeenMs.get(tKey);
          if (firstMs === undefined) {
            firstMs = nowMs;
            this.tauntSeenMs.set(tKey, firstMs);
            if (this.tauntSeenMs.size > 48) {
              const firstKey = this.tauntSeenMs.keys().next().value;
              if (firstKey) this.tauntSeenMs.delete(firstKey);
            }
          }
          const ageSec = (nowMs - firstMs) / 1000;
          const remTicks = Math.max(0, taunt.expiresTick - snap.tick);
          // Elastic comic pop-in (0..0.24s) & smooth float-shrink fade-out (final ~5 ticks ≈ 0.38s)
          let animScale = 1;
          let animAlpha = 1;
          let animOffY = 0;
          if (ageSec < 0.24) {
            const p = Math.max(0, Math.min(1, ageSec / 0.24));
            // Back-out spring overshoot (0.2 -> 1.15 -> 1.0)
            animScale = p < 0.65 ? 0.2 + (p / 0.65) * 0.95 : 1.15 - ((p - 0.65) / 0.35) * 0.15;
            animAlpha = Math.min(1, p * 1.8);
            animOffY = (1 - p) * 6 * S;
          } else if (remTicks <= 5) {
            const outP = Math.max(0, Math.min(1, 1 - remTicks / 5));
            animScale = 1 - outP * 0.34;
            animAlpha = Math.max(0, 1 - outP);
            animOffY = -outP * 7.5 * S;
          }

          const hasTag = opts.showNametags && (u.isHuman || opts.isMultiplayer);
          const hasRolePlate = !!(u.isJuggernaut || u.isGunLeader || u.isAlphaMutant || u.isLastSurvivor);
          ctx.save();
          ctx.font = `800 ${Math.round(6.6 * S)}px "Segoe UI", Arial, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const padX = 4.2 * S;
          const accentW = 2.0 * S;
          const textW = ctx.measureText(taunt.text).width;
          const bw = textW + padX * 2 + accentW;
          const bh = 10.5 * S;
          const rawBy = (sy - u.height - (hasRolePlate ? 25 : hasTag ? 22 : 13)) * S;
          const by = Math.max(bh + 20 * S, rawBy);
          const rawBx = sx * S - bw * 0.5;
          const bx = Math.max(4 * S, Math.min(viewW * S - bw - 4 * S, rawBx));
          const tailX = Math.max(bx + accentW + 3.5 * S, Math.min(bx + bw - 3.5 * S, sx * S));

          // Transform around bottom tail anchor for authentic speech-bubble pop!
          ctx.globalAlpha = Math.max(0, Math.min(1, animAlpha));
          ctx.translate(tailX, by + animOffY);
          ctx.scale(animScale, animScale);
          ctx.translate(-tailX, -by);

          // Subtle comic drop shadow
          ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
          ctx.fillRect(bx + 1.1 * S, by - bh + 1.1 * S, bw, bh);

          // High-contrast bright cream-gold comic card
          const cardGrad = ctx.createLinearGradient(bx, by - bh, bx, by);
          cardGrad.addColorStop(0, '#ffffff');
          cardGrad.addColorStop(1, '#fef08a');
          ctx.fillStyle = cardGrad;
          ctx.fillRect(bx, by - bh, bw, bh);

          // Faction accent stripe on left edge
          ctx.fillStyle = u.skinOffset > 0 ? '#2563eb' : '#dc2626';
          ctx.fillRect(bx, by - bh, accentW, bh);

          // Crisp comic ink outline
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = Math.max(1, S * 0.85);
          ctx.strokeRect(bx, by - bh, bw, bh);

          // Compact speech-bubble pointer pointing down to the HP bar
          ctx.beginPath();
          ctx.moveTo(tailX - 2.1 * S, by - 0.5 * S);
          ctx.lineTo(tailX + 2.1 * S, by - 0.5 * S);
          ctx.lineTo(tailX, by + 2.4 * S);
          ctx.closePath();
          ctx.fillStyle = '#fef08a';
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(tailX - 2.1 * S, by);
          ctx.lineTo(tailX, by + 2.4 * S);
          ctx.lineTo(tailX + 2.1 * S, by);
          ctx.stroke();

          // Crisp legible bold sans-serif text centered inside the compact card
          ctx.fillStyle = '#0a0a0a';
          ctx.fillText(taunt.text, bx + accentW + (bw - accentW) * 0.5, by - bh * 0.47);
          ctx.restore();
        }

        // Animated Comic "YOU" Pointer Tag above local player's own fighter on Match Start, New Round & Respawn!
        if (u.id === mySlot) {
          if (
            this.youTagPending ||
            (snap.round !== this.youTagLastRound && this.youTagLastRound !== -1) ||
            (u.alive === 1 && this.youTagLastAlive === 0)
          ) {
            if (u.alive === 1) {
              const isMatchOrRoundStart = this.youTagPending || snap.round !== this.youTagLastRound;
              this.youTagMax = isMatchOrRoundStart ? 4.2 : 2.5;
              this.youTagLife = this.youTagMax;
              this.youTagPending = false;
            }
          }
          this.youTagLastRound = snap.round;
          this.youTagLastAlive = u.alive;

          if (u.alive === 1 && this.youTagLife > 0 && !taunt) {
            const elapsed = this.youTagMax - this.youTagLife;
            let yScale = 1;
            let yAlpha = 1;
            let yOff = Math.sin(nowMs * 0.011) * 2.1 * S;
            if (elapsed < 0.26) {
              const p = Math.max(0, Math.min(1, elapsed / 0.26));
              yScale = p < 0.65 ? 0.25 + (p / 0.65) * 0.93 : 1.18 - ((p - 0.65) / 0.35) * 0.18;
              yAlpha = Math.min(1, p * 1.9);
              yOff -= (1 - p) * 7 * S;
            } else if (this.youTagLife < 0.38) {
              const outP = Math.max(0, Math.min(1, 1 - this.youTagLife / 0.38));
              yScale = 1 - outP * 0.42;
              yAlpha = Math.max(0, 1 - outP);
              yOff -= outP * 9 * S;
            }

            const hasRolePlate = !!(u.isJuggernaut || u.isGunLeader || u.isAlphaMutant || u.isLastSurvivor);
            const hasChargeBar = u.grenadeCharge !== undefined && u.grenadeCharge >= 0;
            const anchorX = sx * S;
            const anchorY = (sy - u.height - (hasRolePlate ? 26 : hasChargeBar ? 21 : 14)) * S;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, yAlpha));
            ctx.translate(anchorX, anchorY + yOff);
            ctx.scale(yScale, yScale);

            ctx.font = `900 ${Math.round(7.4 * S)}px "Segoe UI", "Trebuchet MS", Arial, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const lbl = 'YOU';
            const bw = ctx.measureText(lbl).width + 10 * S;
            const bh = 11 * S;
            const bx = -bw * 0.5;
            const by = -bh - 3.2 * S;

            // Drop shadow + bold golden-yellow comic tag + pointer arrow
            ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
            ctx.fillRect(bx + 1.2 * S, by + 1.2 * S, bw, bh);
            const g = ctx.createLinearGradient(0, by, 0, by + bh);
            g.addColorStop(0, '#fef08a');
            g.addColorStop(1, '#f59e0b');
            ctx.fillStyle = g;
            ctx.fillRect(bx, by, bw, bh);
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = Math.max(1.2, 1.0 * S);
            ctx.strokeRect(bx, by, bw, bh);

            // Crisp downward comic triangle pointing directly at your fighter!
            ctx.beginPath();
            ctx.moveTo(-3.2 * S, by + bh - 0.5 * S);
            ctx.lineTo(3.2 * S, by + bh - 0.5 * S);
            ctx.lineTo(0, by + bh + 3.4 * S);
            ctx.closePath();
            ctx.fillStyle = '#f59e0b';
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(-3.2 * S, by + bh);
            ctx.lineTo(0, by + bh + 3.4 * S);
            ctx.lineTo(3.2 * S, by + bh);
            ctx.stroke();

            ctx.fillStyle = '#0a0a0a';
            ctx.fillText(lbl, 0, by + bh * 0.53);
            ctx.restore();
          }
        }
      }
    }

    // 5a. Fading Ionized Railgun Trails + Quake III Spiral Energy Rings + Spawn Teleport Warp Beams!
    if (opts.enhancedFx && this.spawnBeams.length > 0) {
      for (const sb of this.spawnBeams) {
        const frac = Math.max(0, sb.life / sb.maxLife);
        const bx = (sb.x - cf) * S;
        const by = (sb.y - cg) * S;
        const beamW = (18 * frac + 2) * S;
        const beamH = 72 * S;
        ctx.save();
        ctx.globalAlpha = frac * 0.72;
        const grad = ctx.createLinearGradient(bx, by - beamH, bx, by);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.55, sb.color);
        grad.addColorStop(1, '#ffffff');
        ctx.fillStyle = grad;
        ctx.fillRect(bx - beamW * 0.5, by - beamH, beamW, beamH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx - beamW * 0.16, by - beamH * 0.75, beamW * 0.32, beamH * 0.75);
        ctx.restore();
      }
    }
    if (opts.enhancedFx && this.railTrails.length > 0) {
      for (const rt of this.railTrails) {
        const frac = Math.max(0, rt.life / rt.maxLife);
        const rx = (rt.x - cf) * S;
        const ry = (rt.y - cg) * S;
        const rw = rt.w * S;
        const rh = Math.max(1, rt.h * S * frac);
        const cy = ry + (rt.h * S - rh) * 0.5;
        ctx.save();
        // Zero-shadowBlur 3-layer glowing railgun trail!
        ctx.globalAlpha = frac * 0.26;
        ctx.fillStyle = '#ff3b30';
        ctx.fillRect(rx, cy - rh * 0.8, rw, rh * 2.6);
        ctx.globalAlpha = frac * 0.85;
        ctx.fillStyle = '#ff3b30';
        ctx.fillRect(rx, cy, rw, rh);
        ctx.fillStyle = '#fff59d';
        ctx.fillRect(rx, cy + rh * 0.3, rw, rh * 0.4);
        ctx.restore();
      }
    }
    if (opts.enhancedFx && this.railRings.length > 0) {
      for (const rr of this.railRings) {
        if (rr.delay > 0) continue;
        const frac = Math.max(0, rr.life / rr.maxLife);
        const prog = 1 - frac;
        const rx = (rr.x - cf) * S;
        const ry = (rr.y - cg) * S;
        const radY = (3.5 + prog * 11.5) * S;
        const radX = (1.6 + prog * 3.8) * S;
        ctx.save();
        ctx.globalAlpha = frac * 0.88;
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = Math.max(1.2, 2.0 * S * frac);
        ctx.beginPath();
        ctx.ellipse(rx, ry, radX, radY, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(0.8, 0.9 * S * frac);
        ctx.beginPath();
        ctx.ellipse(rx, ry, radX * 0.86, radY * 0.86, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    // 5b. Muzzle flashes are now rendered barrel-welded inside the unit render pass (zero gap, follows recoil!)

    // 4c. Foreground KOTH Capture Zone Energy Veil (drawn OVER fighters so players step physically INSIDE the illuminated field!)
    if (snap.hill) {
      this.drawHillZoneForeground(ctx, snap.hill, cf, cg, S, nowMs);
    }

    // 5. Projectiles (True 60 FPS sub-tick interpolation + HD motion tracers & glowing Railgun laser!)
    for (const p of snap.projectiles) {
      if (p.weapon === 5) {
        const rx = (p.x - cf - (p.w >> 1)) * S;
        const ry = (p.y - cg - (p.h >> 1)) * S;
        const rw = p.w * S;
        const rh = p.h * S;
        if (opts.hdMode) {
          ctx.save();
          // Zero-shadowBlur 4-layer neon Railgun beam (crisper & 20x faster than 16px Gaussian shadowBlur!)
          ctx.globalAlpha = 0.24;
          ctx.fillStyle = '#ff2200';
          ctx.fillRect(rx, ry - rh * 0.9, rw, rh * 2.8);
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = '#ff3b30';
          ctx.fillRect(rx, ry - rh * 0.35, rw, rh * 1.7);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ff1a1a';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.fillStyle = '#ffff44';
          ctx.fillRect(rx, ry + rh * 0.25, rw, rh * 0.5);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(rx, ry + rh * 0.4, rw, rh * 0.2);
          ctx.restore();
        } else {
          ctx.fillStyle = '#ff0000';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.fillStyle = '#ffff00';
          ctx.fillRect(rx, ry + Math.floor(rh / 4) + 1, rw, Math.max(1, Math.floor(rh / 2) - 1));
        }
      } else if (p.weapon !== 0) {
        // Sub-tick 60 FPS continuous flight: smoothly bridges prevSnap -> currSnap using exact velocity p.vx!
        const projX = opts.smoothInterp ? p.x + p.vx * (t - 1) : p.x;
        const projY = p.y;
        if (projX + 24 > cf && projX - 24 < cf + viewW && projY + 16 > cg && projY - 16 < cg + viewH) {
          const dirSign = p.vx > 0 || p.weapon === 1 ? 1 : -1;
          const moveDir = p.vx >= 0 ? 1 : -1;

          // Smooth 60 FPS velocity tracer / jet exhaust behind bullets, rockets & plasma
          if (opts.enhancedFx && Math.abs(p.vx) > 0) {
            // Metal Slug style volumetric white/gray smoke puffs behind live flying rockets!
            if (p.weapon === 3 && Math.random() < 0.62 * this.fxBudget && this.particles.length < 460) {
              this.particles.push({
                x: projX - moveDir * 7 + (Math.random() - 0.5) * 2,
                y: projY + (Math.random() - 0.5) * 2,
                vx: -moveDir * (0.4 + Math.random() * 0.5),
                vy: -(0.22 + Math.random() * 0.35),
                gravity: -0.008,
                size: 3.4 + Math.random() * 2.2,
                color: Math.random() < 0.55 ? '#e2e8f0' : '#94a3b8',
                life: 0.38 + Math.random() * 0.24,
                maxLife: 0.62,
                kind: 'smoke',
              });
            }
            // Electric micro-lightning sparks crackling off live Plasma Bolts!
            if (p.weapon === 4 && Math.random() < 0.36 * this.fxBudget && this.particles.length < 440) {
              this.particles.push({
                x: projX + (Math.random() - 0.5) * 4,
                y: projY + (Math.random() - 0.5) * 4,
                vx: (Math.random() - 0.5) * 1.6,
                vy: (Math.random() - 0.5) * 1.6,
                gravity: 0,
                size: 1.4,
                color: Math.random() < 0.5 ? '#e0f2fe' : '#38bdf8',
                life: 0.14,
                maxLife: 0.14,
                kind: 'spark',
              });
            }
            const tailLen = p.weapon === 3 ? 18 : p.weapon === 4 ? 14 : 16;
            const headSx = (projX - cf) * S;
            const tailSx = (projX - moveDir * tailLen - cf) * S;
            const midSy = (projY - cg) * S;
            ctx.save();
            const grad = ctx.createLinearGradient(headSx, midSy, tailSx, midSy);
            if (p.weapon === 3) {
              // Rocket flame plume
              grad.addColorStop(0, 'rgba(255, 240, 120, 0.92)');
              grad.addColorStop(0.45, 'rgba(255, 110, 20, 0.72)');
              grad.addColorStop(1, 'rgba(180, 60, 20, 0)');
              ctx.lineWidth = Math.max(2, 3.2 * S);
            } else if (p.weapon === 4) {
              // Plasma ionized core trail
              grad.addColorStop(0, 'rgba(125, 255, 255, 0.9)');
              grad.addColorStop(0.5, 'rgba(34, 211, 238, 0.55)');
              grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
              ctx.lineWidth = Math.max(2, 3.6 * S);
            } else {
              // Machinegun / Shotgun golden tracer streak
              grad.addColorStop(0, 'rgba(255, 250, 180, 0.92)');
              grad.addColorStop(0.55, 'rgba(255, 190, 40, 0.55)');
              grad.addColorStop(1, 'rgba(255, 120, 0, 0)');
              ctx.lineWidth = Math.max(1.5, 1.8 * S);
            }
            ctx.strokeStyle = grad;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(headSx, midSy);
            ctx.lineTo(tailSx, midSy);
            ctx.stroke();
            ctx.restore();
          }

          const pulseFrame =
            p.weapon === 4 && opts.smoothInterp ? Math.floor(nowMs / 55) % 2 : p.pulse;
          this.drawUnitSprite(
            ctx,
            60 + p.weapon + pulseFrame,
            projX - cf - (p.w >> 1),
            projY - cg - (p.h >> 1),
            dirSign
          );
        }
      }
    }

    // 5c. Live Bouncing Frag Grenades (60 FPS interpolation, spin, fuse smoke, blinking red LED & danger ring!)
    if (snap.grenades && snap.grenades.length > 0) {
      const fragImg = this.getFragGrenadeSprite();
      const activeIds = new Set<number>();
      for (const g of snap.grenades) {
        activeIds.add(g.id);
        const prevG = opts.smoothInterp ? prevSnap?.grenades?.find((pg) => pg.id === g.id) : undefined;
        const gx = prevG ? prevG.x + (g.x - prevG.x) * t : g.x;
        const gy = prevG ? prevG.y + (g.y - prevG.y) * t : g.y;
        if (gx + 24 < cf || gx - 24 > cf + viewW || gy + 24 < cg || gy - 24 > cg + viewH) continue;

        // Spin proportional to live velocity
        const prevRot = this.grenadeRot.get(g.id) ?? 0;
        const nextRot = prevRot + (g.vx * 0.8 + (Math.abs(g.vy) > 1 ? Math.sign(g.vx || 1) * 2.4 : 0)) * dtSec * 3.5;
        this.grenadeRot.set(g.id, nextRot);

        // Emit subtle white fuse-smoke wisp while flying/ticking
        if (opts.enhancedFx && Math.random() < 0.32 && this.particles.length < 340) {
          this.particles.push({
            x: gx + (Math.random() - 0.5) * 2,
            y: gy - 5,
            vx: -g.vx * 0.08 + (Math.random() - 0.5) * 0.25,
            vy: -(0.35 + Math.random() * 0.35),
            gravity: -0.008,
            size: 2.0,
            color: g.fuse <= 10 ? '#fde047' : '#e2e8f0',
            life: 0.28,
            maxLife: 0.28,
            kind: 'smoke',
          });
        }

        const sx = (gx - cf) * S;
        const sy = (gy - cg - 4) * S;
        const sz = 11.5 * S;

        // Urgent danger pulse ring in the final ~0.9s (fuse <= 12)!
        const fastBlink = g.fuse <= 12;
        const blinkOn = Math.sin(nowMs * (fastBlink ? 0.048 : 0.02)) > 0;
        if (fastBlink) {
          const dangerFrac = 1 - g.fuse / 12;
          ctx.save();
          ctx.strokeStyle = blinkOn ? 'rgba(255, 42, 31, 0.85)' : 'rgba(255, 232, 77, 0.45)';
          ctx.lineWidth = Math.max(1.2, 1.3 * S);
          ctx.beginPath();
          ctx.arc(sx, sy, (8 + dangerFrac * 9) * S, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Crisp ground contact shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
        ctx.beginPath();
        ctx.ellipse(sx, (gy - cg + 0.8) * S, 4.5 * S, 1.6 * S, 0, 0, Math.PI * 2);
        ctx.fill();

        // Draw spinning 4x HD comic Frag Grenade!
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(nextRot);
        ctx.drawImage(fragImg, -sz * 0.5, -sz * 0.5, sz, sz);
        // Live blinking hot red/white fuse spark LED on top neck!
        if (blinkOn) {
          ctx.fillStyle = '#ff2a1f';
          ctx.beginPath();
          ctx.arc(0, -sz * 0.34, 2.2 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, -sz * 0.34, 1.0 * S, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      for (const id of this.grenadeRot.keys()) {
        if (!activeIds.has(id)) this.grenadeRot.delete(id);
      }
    }

    // 6. Effects (with smooth 60 FPS fade-out on final tick!)
    for (const ef of snap.effects) {
      if (ef.x > cf && ef.x < cf + viewW && ef.y > cg && ef.y < cg + viewH) {
        const frames = EFFECT_FRAMES[ef.type];
        if (!frames) continue;
        const sprId = frames[Math.max(0, Math.min(frames.length - 1, ef.ttl - 1))];
        const spr = uSprites[sprId];
        if (!spr) continue;
        const ey = ef.y - cg - (ef.type === 7 ? spr.h >> 1 : spr.h);
        const fadeLast = opts.enhancedFx && opts.smoothInterp && ef.ttl <= 1;
        if (fadeLast) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.12, 1 - t * 0.88);
        }
        this.drawUnitSpriteRaw(ctx, sprId, ef.x - cf - (spr.w >> 1), ey);
        if (fadeLast) {
          ctx.restore();
        }
      }
    }

    // 6b. 60fps Enhanced Particles & Floating Comic Damage Numbers
    if (opts.enhancedFx) {
      for (const p of this.particles) {
        const px = (p.x - cf) * S;
        const py = (p.y - cg) * S;
        if (px < -30 * S || px > (viewW + 30) * S || py < -30 * S || py > (viewH + 30) * S) continue;
        const frac = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = frac;
        if (p.kind === 'blast_star') {
          // Bold hand-inked 2008 comic explosion flash starburst!
          const grow = 0.6 + (1 - frac) * 0.85;
          const outerR = p.size * S * 0.55 * grow;
          const innerR = outerR * 0.48;
          const pts = 10;
          ctx.translate(px, py);
          ctx.rotate(p.rot ?? 0);
          ctx.globalAlpha = Math.min(1, frac * 1.8);
          ctx.beginPath();
          for (let i = 0; i < pts * 2; i++) {
            const r = i % 2 === 0 ? outerR : innerR;
            const a = (i / (pts * 2)) * Math.PI * 2;
            const sx = Math.cos(a) * r;
            const sy = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fillStyle = '#ff6b00';
          ctx.fill();
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = Math.max(1.4, 1.0 * S);
          ctx.stroke();
          // Inner hot yellow-white core burst
          ctx.beginPath();
          ctx.arc(0, 0, innerR * 0.82, 0, Math.PI * 2);
          ctx.fillStyle = frac > 0.5 ? '#ffffff' : '#fef08a';
          ctx.fill();
        } else if (p.kind === 'ring') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, 2.2 * S * frac);
          ctx.beginPath();
          ctx.arc(px, py, p.size * S * 0.45, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === 'land_wave') {
          const dustSheet = this.pack.images['fx_dust'];
          if (dustSheet && dustSheet.complete && dustSheet.naturalWidth > 0) {
            const cw = dustSheet.naturalWidth >> 2;
            const ch = dustSheet.naturalHeight;
            const prog = 1 - frac;
            const cell = prog < 0.48 ? 2 : 3; // Frame 2: Heavy slam dust -> Frame 3: Rolling ground dust!
            const dw = p.size * S;
            const dh = dw * 0.5;
            ctx.globalAlpha = Math.min(0.95, frac * 1.45);
            ctx.drawImage(dustSheet, cell * cw, 0, cw, ch, px - dw * 0.5, py - dh + 0.5 * S, dw, dh);
          } else {
            const rx = p.size * S * 0.45;
            const ry = Math.max(1.8, p.size * S * 0.12);
            ctx.globalAlpha = frac * 0.72;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(1.0, 1.45 * S * frac);
            ctx.beginPath();
            ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else if (p.kind === 'shell_mg' || p.kind === 'shell_sg' || p.kind === 'cell_rail') {
          ctx.globalAlpha = p.life < 0.6 ? Math.max(0, p.life / 0.6) : 1;
          ctx.translate(px, py);
          ctx.rotate(p.rot ?? 0);
          const w = p.size * S;
          const h = p.size * (p.kind === 'cell_rail' ? 0.62 : 0.52) * S;
          if (p.kind === 'shell_sg') {
            // Red plastic shotgun hull + brass base rim!
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(-w * 0.5, -h * 0.5, w * 0.72, h);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(w * 0.22, -h * 0.5, w * 0.28, h);
          } else if (p.kind === 'cell_rail') {
            // Glowing hot orange/gold Railgun energy cell!
            ctx.fillStyle = '#f97316';
            ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
            ctx.fillStyle = '#fef08a';
            ctx.fillRect(-w * 0.22, -h * 0.32, w * 0.44, h * 0.64);
          } else {
            // Sleek metallic brass MG casing
            ctx.fillStyle = '#facc15';
            ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
            ctx.fillStyle = '#fef9c3';
            ctx.fillRect(-w * 0.4, -h * 0.4, w * 0.7, h * 0.32);
          }
          ctx.strokeStyle = '#000';
          ctx.lineWidth = Math.max(0.6, 0.45 * S);
          ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
        } else if (p.kind === 'shard' || p.kind === 'debris') {
          ctx.globalAlpha = p.life < 0.45 ? Math.max(0, p.life / 0.45) : 1;
          ctx.translate(px, py);
          ctx.rotate(p.rot ?? 0);
          const sz = p.size * S;
          ctx.beginPath();
          ctx.moveTo(-sz * 0.55, -sz * 0.3);
          ctx.lineTo(sz * 0.45, -sz * 0.48);
          ctx.lineTo(sz * 0.55, sz * 0.35);
          ctx.lineTo(-sz * 0.35, sz * 0.48);
          ctx.closePath();
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.strokeStyle = '#000';
          ctx.lineWidth = Math.max(0.7, 0.45 * S);
          ctx.stroke();
        } else if (p.kind === 'spark') {
          const speed = Math.hypot(p.vx, p.vy);
          const len = Math.max(2, (p.size + speed * 1.1) * S);
          ctx.globalAlpha = Math.min(1, frac * 1.4);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1, 0.9 * S);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px, py);
          const ang = speed > 0.1 ? Math.atan2(p.vy, p.vx) : 0;
          ctx.lineTo(px - Math.cos(ang) * len, py - Math.sin(ang) * len);
          ctx.stroke();
        } else if (p.kind === 'air_ring') {
          // Hand-inked 2-frame comic mid-air Double-Jump wind shock ring beneath boots!
          const dustSheet = this.pack.images['fx_dust'];
          if (dustSheet && dustSheet.complete && dustSheet.naturalWidth > 0) {
            const cw = dustSheet.naturalWidth >> 2;
            const ch = dustSheet.naturalHeight;
            const prog = 1 - frac;
            const cell = prog < 0.45 ? 0 : 1; // Frame 0: Compact wind burst -> Frame 1: Expanding wind ring!
            const dw = p.size * S;
            const dh = dw * 0.5;
            ctx.globalAlpha = Math.min(0.95, frac * 1.45);
            ctx.drawImage(dustSheet, cell * cw, 0, cw, ch, px - dw * 0.5, py - dh * 0.42, dw, dh);
          } else {
            ctx.globalAlpha = frac * 0.78;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(1.2, 1.4 * S * frac);
            ctx.beginPath();
            ctx.ellipse(px, py, p.size * S * 0.45, p.size * 0.14 * S, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else if (p.kind === 'sprite_gib' && (p.spriteIdx || p.imgKey)) {
          if (bloodMode === 'off' && !p.nonBloody) {
            ctx.restore();
            continue;
          }
          const fade = p.life < 0.7 ? Math.max(0, p.life / 0.7) : 1;
          const sc = p.size || 1;
          if (p.imgKey) {
            const gImg = this.pack.images[p.imgKey];
            if (gImg && gImg.complete && gImg.naturalWidth > 0) {
              const dw = gImg.naturalWidth * sc;
              const dh = gImg.naturalHeight * sc;
              ctx.globalAlpha = fade;
              ctx.translate(px, py);
              ctx.rotate(p.rot ?? 0);
              ctx.drawImage(gImg, -dw * 0.5, -dh * 0.5, dw, dh);
            }
          } else if (p.spriteIdx) {
            const gSpr = this.assets.data.unitSprites[p.spriteIdx];
            const gSheet = gSpr ? this.pack.unitSheets[gSpr.sheet] : null;
            if (gSpr && gSheet) {
              const dw = gSpr.w * sc * S;
              const dh = gSpr.h * sc * S;
              ctx.globalAlpha = fade;
              ctx.translate(px, py);
              ctx.rotate(p.rot ?? 0);
              ctx.drawImage(gSheet, gSpr.x * S, gSpr.y * S, gSpr.w * S, gSpr.h * S, -dw * 0.5, -dh * 0.5, dw, dh);
            }
          }
        } else if (p.kind === 'plus') {
          // Crisp bright green comic '+' heal cross!
          const r = p.size * S * 0.55;
          const tBar = Math.max(1.2, r * 0.42);
          ctx.globalAlpha = Math.min(1, frac * 1.5);
          ctx.fillStyle = '#000';
          ctx.fillRect(px - r - 0.6 * S, py - tBar - 0.6 * S, (r + 0.6 * S) * 2, (tBar + 0.6 * S) * 2);
          ctx.fillRect(px - tBar - 0.6 * S, py - r - 0.6 * S, (tBar + 0.6 * S) * 2, (r + 0.6 * S) * 2);
          ctx.fillStyle = p.color;
          ctx.fillRect(px - r, py - tBar, r * 2, tBar * 2);
          ctx.fillRect(px - tBar, py - r, tBar * 2, r * 2);
        } else if (p.kind === 'blood' || p.kind === 'gib') {
          if (bloodMode === 'off') {
            ctx.restore();
            continue;
          }
          const isToxicDrop = p.color === '#22c55e' || p.color === '#4ade80' || p.color === '#86efac';
          const gibSheet = this.getBloodSheet('blood_gibs', isToxicDrop);
          if (p.kind === 'gib') {
            // Single GPU drawImage blit of hand-inked comic meat / bone / rib chunk!
            const sz = Math.max(5.5 * S, p.size * S * (0.85 + frac * 0.26));
            ctx.globalAlpha = Math.min(1, frac * 1.45);
            ctx.translate(px, py);
            ctx.rotate(p.life * 14 + p.vx);
            if (gibSheet) {
              const cw = gibSheet.width >> 2;
              const ch = gibSheet.height;
              const cell = 1 + ((p.gibType ?? 0) % 3); // 1=meat hunk, 2=bone-tipped meat, 3=rib
              ctx.drawImage(gibSheet, cell * cw, 0, cw, ch, -sz * 0.5, -sz * 0.5, sz, sz);
            } else {
              ctx.fillStyle = p.color;
              ctx.fillRect(-sz * 0.4, -sz * 0.4, sz * 0.8, sz * 0.8);
            }
          } else {
            // Single GPU drawImage blit of hand-inked glossy teardrop blood droplet!
            const speed = Math.hypot(p.vx, p.vy);
            const dw = Math.max(3.6 * S, p.size * S * (0.68 + frac * 0.55) * Math.min(2.0, 1 + speed * 0.15));
            const dh = Math.max(2.7 * S, p.size * S * (0.68 + frac * 0.48) * 0.84);
            ctx.globalAlpha = Math.min(1, frac * 1.4);
            ctx.translate(px, py);
            if (speed > 0.35) ctx.rotate(Math.atan2(p.vy, p.vx));
            if (gibSheet) {
              const cw = gibSheet.width >> 2;
              const ch = gibSheet.height;
              ctx.drawImage(gibSheet, 0, 0, cw, ch, -dw * 0.5, -dh * 0.5, dw, dh);
            } else {
              ctx.fillStyle = p.color;
              ctx.fillRect(-dw * 0.5, -dh * 0.5, dw, dh);
            }
          }
        } else if (p.kind === 'blood_mist') {
          if (bloodMode === 'off') {
            ctx.restore();
            continue;
          }
          ctx.globalAlpha = frac * 0.36;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1.5, p.size * S * 0.5), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'smoke') {
          const smkSheet = this.pack.images['fx_smoke'];
          if (smkSheet && smkSheet.complete && smkSheet.naturalWidth > 0) {
            const cw = smkSheet.naturalWidth >> 2;
            const ch = smkSheet.naturalHeight;
            const cell = this.pickSmokeCell(p.color);
            const sz = Math.max(4 * S, p.size * S * 1.45);
            ctx.globalAlpha = Math.min(0.82, frac * 0.78);
            ctx.translate(px, py);
            ctx.rotate((p.rot ?? p.x * 0.08) + (1 - frac) * 0.55);
            ctx.drawImage(smkSheet, cell * cw, 0, cw, ch, -sz * 0.5, -sz * 0.5, sz, sz);
          } else {
            ctx.globalAlpha = frac * 0.42;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(1, p.size * S * 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (p.kind === 'pixel') {
          ctx.globalAlpha = frac * 0.92;
          const sz = p.size * S * (0.45 + frac * 0.55);
          ctx.fillStyle = p.color;
          ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
          if (sz >= 2.2) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
            ctx.lineWidth = Math.max(0.6, 0.35 * S);
            ctx.strokeRect(px - sz / 2, py - sz / 2, sz, sz);
          }
        } else {
          ctx.fillStyle = p.color;
          const sz = p.size * S * (0.4 + frac * 0.6);
          ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
        }
        ctx.restore();
      }

      // 6b. 4-Frame Hand-Inked Animated Comic Blood Sprays & Radial Kill Bursts (single GPU drawImage each!)
      if (bloodMode !== 'off' && this.bloodAnims.length > 0) {
        const spraySheet = this.getBloodSheet('blood_spray', false);
        const burstSheet = this.getBloodSheet('blood_burst', false);
        for (const ba of this.bloodAnims) {
          if (ba.x + 48 < cf || ba.x - 48 > cf + viewW || ba.y + 48 < cg || ba.y - 48 > cg + viewH) continue;
          const sheet = ba.kind === 'burst' ? burstSheet : spraySheet;
          if (!sheet) continue;
          const prog = Math.min(0.999, ba.age / ba.dur);
          const frameIdx = Math.floor(prog * 4);
          const fade = prog > 0.72 ? Math.max(0, (1 - prog) / 0.28) : 1;
          const cw = sheet.width >> 2;
          const ch = sheet.height;
          const baseSz = (ba.kind === 'burst' ? 48 : 42) * ba.scale * S;
          const bx = (ba.x - cf) * S;
          const by = (ba.y - cg) * S;
          ctx.save();
          ctx.globalAlpha = fade * 0.96;
          ctx.translate(bx, by);
          if (ba.kind === 'spray' && ba.dir < 0) ctx.scale(-1, 1);
          if (ba.rot !== 0) ctx.rotate(ba.rot);
          ctx.drawImage(sheet, frameIdx * cw, 0, cw, ch, -baseSz * 0.5, -baseSz * 0.5, baseSz, baseSz);
          ctx.restore();
        }
      }

      // 6c. 4-Frame Hand-Inked Metal Slug Comic Fireball Explosions (single GPU drawImage each!)
      if (this.explosionAnims.length > 0) {
        const expSheet = this.pack.images['fx_explosion'];
        if (expSheet && expSheet.complete && expSheet.naturalWidth > 0) {
          const cw = expSheet.naturalWidth >> 2;
          const ch = expSheet.naturalHeight;
          for (const ex of this.explosionAnims) {
            if (ex.x + ex.size < cf || ex.x - ex.size > cf + viewW || ex.y + ex.size < cg || ex.y - ex.size > cg + viewH) {
              continue;
            }
            const prog = Math.min(0.999, ex.age / ex.dur);
            const frameIdx = Math.floor(prog * 4);
            const fade = prog > 0.78 ? Math.max(0, (1 - prog) / 0.22) : 1;
            const sz = ex.size * (0.86 + prog * 0.28) * S;
            const bx = (ex.x - cf) * S;
            const by = (ex.y - cg) * S;
            ctx.save();
            ctx.globalAlpha = fade;
            ctx.translate(bx, by);
            if (ex.rot !== 0) ctx.rotate(ex.rot);
            ctx.drawImage(expSheet, frameIdx * cw, 0, cw, ch, -sz * 0.5, -sz * 0.5, sz, sz);
            ctx.restore();
          }
        }
      }

      for (const d of this.dmgFloats) {
        const dx = (d.x - cf) * S;
        const dy = (d.y - cg) * S;
        const frac = Math.max(0, d.life / d.maxLife);
        ctx.save();
        ctx.globalAlpha = Math.min(1, frac * 1.5);
        ctx.font = `900 ${Math.round((d.big ? 10.5 : 8.5) * S)}px "Impact", "Arial Black", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = Math.max(1.5, 1.5 * S);
        ctx.strokeStyle = '#000000';
        ctx.strokeText(d.text, dx, dy);
        ctx.fillStyle = d.color;
        ctx.fillText(d.text, dx, dy);
        ctx.restore();
      }

      // Red damage vignette (plus subtle low-HP heartbeat pulse when critically wounded in Bloody mode!)
      const localU = mySlot >= 0 ? snap.units[mySlot] : undefined;
      const lowHpPulse =
        bloodMode === 'bloody' && localU && localU.alive === 1 && localU.maxHp > 0 && localU.hp / localU.maxHp < 0.3
          ? (0.14 + 0.12 * Math.pow(Math.max(0, Math.sin(nowMs * 0.0068)), 2)) * (1 - localU.hp / (localU.maxHp * 0.35))
          : 0;
      const vigStrength = Math.max(this.damageFlash * 0.55, lowHpPulse);
      if (vigStrength > 0.02) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.62, vigStrength);
        ctx.drawImage(this.getVignetteStamp('damage'), 0, 0, viewW * S, viewH * S);
        ctx.restore();
      }

      // Infection Mode Biohazard Atmosphere: Predator Zombie Vision OR Pulsing Toxic Poison Vignette!
      if (snap.mode === 10 && localU && localU.alive === 1) {
        const isPoisonedSelf = !localU.infected && (localU.poisonTicks ?? 0) > 0;
        if (localU.infected || isPoisonedSelf) {
          const bioPulse = isPoisonedSelf
            ? 0.24 + 0.16 * Math.pow(Math.max(0, Math.sin(nowMs * 0.009)), 2)
            : 0.22 + 0.05 * Math.sin(nowMs * 0.004);
          ctx.save();
          ctx.globalAlpha = bioPulse;
          ctx.drawImage(this.getVignetteStamp(isPoisonedSelf ? 'poison' : 'zombie'), 0, 0, viewW * S, viewH * S);
          ctx.restore();

          if (isPoisonedSelf) {
            const pLabel = '☣ TOXIC BLEED — FIND MEDKIT TO CURE! ☣';
            ctx.save();
            ctx.font = `900 ${Math.round(7.2 * S)}px "Impact", "Arial Black", sans-serif`;
            ctx.textAlign = 'center';
            const pw = ctx.measureText(pLabel).width + 12 * S;
            const py = (viewH - 31) * S;
            ctx.fillStyle = 'rgba(5, 46, 22, 0.9)';
            ctx.fillRect((viewW * S) / 2 - pw / 2, py - 8 * S, pw, 10.5 * S);
            ctx.strokeStyle = '#4ade80';
            ctx.lineWidth = Math.max(1, 0.8 * S);
            ctx.strokeRect((viewW * S) / 2 - pw / 2, py - 8 * S, pw, 10.5 * S);
            ctx.fillStyle = '#86efac';
            ctx.fillText(pLabel, (viewW * S) / 2, py);
            ctx.restore();
          }
        }
      }

      // Crisp Hitmarker indicator when local player lands a hit
      if (this.hitmarkerTimer > 0) {
        const cx = (viewW * S) / 2;
        const cy = 28 * S;
        const sz = (this.hitmarkerKill ? 5.5 : 4) * S;
        ctx.save();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(2, 2.2 * S);
        ctx.beginPath();
        ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx + sz, cy + sz);
        ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx - sz, cy + sz);
        ctx.stroke();
        ctx.strokeStyle = this.hitmarkerKill ? '#ff3b30' : '#ffe84d';
        ctx.lineWidth = Math.max(1, 1.2 * S);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6a-2. 4-Frame Hand-Inked Savage Zombie Claw Slash Arcs (works in BOTH HD/Enhanced & Classic FX!)
    if (this.clawSlashAnims.length > 0) {
      const clawSheet = this.pack.images['fx_claw_slash'];
      if (clawSheet && clawSheet.complete && clawSheet.naturalWidth > 0) {
        const cw = clawSheet.naturalWidth >> 2;
        const ch = clawSheet.naturalHeight;
        for (const cs of this.clawSlashAnims) {
          if (cs.x + 48 < cf || cs.x - 48 > cf + viewW || cs.y + 48 < cg || cs.y - 48 > cg + viewH) {
            continue;
          }
          const prog = Math.min(0.999, cs.age / cs.dur);
          const frameIdx = Math.floor(prog * 4);
          const fade = prog > 0.75 ? Math.max(0, (1 - prog) / 0.25) : 1;
          const dw = 34 * cs.scale * S;
          const dh = 38 * cs.scale * S;
          const bx = (cs.x - cf) * S;
          const by = (cs.y - cg) * S;
          ctx.save();
          ctx.globalAlpha = fade;
          ctx.translate(bx, by);
          ctx.scale(cs.dir < 0 ? -1 : 1, cs.flipY ? -1 : 1);
          ctx.drawImage(clawSheet, frameIdx * cw, 0, cw, ch, -dw * 0.44, -dh * 0.5, dw, dh);
          ctx.restore();
        }
      }
    }

    // 6b. Dynamic Combat Additive Glow Pass (illuminates walls, snow & fighters around rockets, plasma, blasts & muzzle flashes!)
    if (opts.enhancedFx) {
      this.drawDynamicCombatGlow(ctx, snap, cf, cg, viewW, viewH, S, t, opts.smoothInterp);
    }

    // Restore world micro-zoom before HUD & Screen-Edge Vignette so HUD stays 100% razor-locked!
    if (applyWorldZoom) {
      ctx.restore();
    }

    // 6c. Low-HP & Heavy-Hit Comic Blood Screen-Edge Vignette (scales cleanly with BLOOD & GORE setting!)
    const localMe = mySlot >= 0 ? snap.units[mySlot] : undefined;
    if (opts.enhancedFx && bloodMode !== 'off' && localMe && localMe.alive === 1) {
      const lowHpRatio = localMe.hp <= 35 ? Math.max(0, (35 - localMe.hp) / 35) : 0;
      const pulse = lowHpRatio > 0 ? 0.65 + 0.35 * Math.sin(nowMs * (0.008 + lowHpRatio * 0.007)) : 0;
      const intensity = Math.min(1, Math.max(this.localHurtBlood * 0.85, lowHpRatio * pulse * 0.95));
      if (intensity > 0.03) {
        const isMax = bloodMode === 'bloody';
        const cw = viewW * S;
        const ch = viewH * S;
        ctx.save();
        ctx.globalAlpha = intensity * (isMax ? 0.58 : 0.34);
        ctx.drawImage(this.getVignetteStamp(isMax ? 'blood_max' : 'blood_std'), 0, 0, cw, ch);
        ctx.globalAlpha = 1;

        // Subtle comic crimson corner droplets on heavy damage or critical HP in BLOODY (MAX)
        if (isMax && intensity > 0.22) {
          ctx.globalAlpha = Math.min(0.68, (intensity - 0.18) * 0.85);
          const drops: [number, number, number][] = [
            [0.04, 0.14, 7.5], [0.09, 0.07, 4.5], [0.03, 0.84, 8.5], [0.11, 0.91, 5.0],
            [0.95, 0.12, 7.0], [0.91, 0.22, 4.2], [0.96, 0.85, 8.0], [0.89, 0.92, 4.8],
          ];
          for (const [nx, ny, rad] of drops) {
            const dx = nx * cw;
            const dy = ny * ch;
            const dr = rad * S * (0.75 + intensity * 0.35);
            ctx.fillStyle = '#c80000';
            ctx.beginPath();
            ctx.arc(dx, dy, dr, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f80000';
            ctx.beginPath();
            ctx.arc(dx - dr * 0.15, dy - dr * 0.15, dr * 0.62, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    // 7. Authentic HUD (rendered at native 4x HD!)
    this.renderHud(ctx, viewW, viewH, snap, mySlot, opts);

    // 7b. Tactical Radar / Minimap HUD
    if (opts.showRadar && viewW >= 320) {
      this.renderRadar(ctx, viewW, viewH, level, snap, mySlot, !!opts.touchPadVisible);
    }

    // 8. Live Scoreboard is now rendered via the redesigned HD Industrial Bunker DOM overlay (#screen-scoreboard)!
  }

  private renderHud(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    snap: GameSnapshot,
    mySlot: number,
    opts: RenderOptions
  ): void {
    const isSpectator = mySlot < 0;
    const specSlot = opts.spectateSlot !== undefined && opts.spectateSlot >= 0 ? opts.spectateSlot : 0;
    const me = isSpectator ? snap.units[specSlot] ?? snap.units[0] : snap.units[mySlot] ?? snap.units[0];
    if (!me) return;
    const S = this.pack.scale;
    const hs = this.assets.data.hudSprites;
    const uSprites = this.assets.data.unitSprites;
    const halfW = viewW >> 1;
    const digitW = hs[1].w;
    const digitH = hs[1].h;
    const hudBoxH = digitH + 6;
    const boxWFor = (digits: number) => (digitW + 1) * digits + 8;
    const numWidth = (str: string) =>
      str.length === 0 ? 0 : str[0] === '0' ? digitW : str.length * (digitW + 1) - 1;
    const boxW3 = boxWFor(3);

    // Armor icon + box (mathematically centered inside exact box bounds!)
    this.drawHudSprite(ctx, 18, 0, 0);
    const armorBoxX = hs[18].w - 1;
    this.drawHudBox(ctx, armorBoxX, 0, 0x2d4700, 0x172400, 3, false);
    const armorStr = `${me.armor}`;
    if (snap.hudFlash[3] === 0 || snap.animPhase === 1) {
      this.drawHudNumber(
        ctx,
        armorStr,
        armorBoxX + ((boxW3 - numWidth(armorStr)) >> 1),
        (hudBoxH - digitH) >> 1
      );
    }

    // Bottom HUD: Health + Weapon & Ammo (mathematically centered!)
    const ammoBoxX = halfW + hs[17].w - 1;
    const hpBoxRightX = halfW - hs[17].w;
    const botBoxY = viewH - hudBoxH;
    this.drawHudBox(ctx, ammoBoxX, botBoxY, 0x2d4700, 0x172400, 3, false);
    this.drawHudBox(ctx, hpBoxRightX, botBoxY, 0x2d4700, 0x172400, 3, true);
    this.drawHudSprite(ctx, 17, halfW - hs[17].w, viewH - hs[17].h);
    this.drawHudSprite(ctx, 21 + me.weapon, halfW, viewH - hs[17].h);

    const hpStr = `${me.hp}`;
    if (snap.hudFlash[2] === 0 || snap.animPhase === 1) {
      this.drawHudNumber(
        ctx,
        hpStr,
        hpBoxRightX - boxW3 + ((boxW3 - numWidth(hpStr)) >> 1),
        botBoxY + ((hudBoxH - digitH) >> 1)
      );
    }

    const ammoStr = `${me.ammo}`;
    this.drawHudNumber(
      ctx,
      ammoStr,
      ammoBoxX + ((boxW3 - numWidth(ammoStr)) >> 1),
      botBoxY + ((hudBoxH - digitH) >> 1)
    );

    // Frag Grenade HUD Counter (seamless native industrial olive box right beside Ammo!)
    if (me.grenades !== undefined) {
      const gBoxX = ammoBoxX + boxW3 + 3;
      const gBoxW = 28;
      ctx.save();
      ctx.fillStyle = '#2d4700';
      ctx.fillRect(gBoxX * S, botBoxY * S, gBoxW * S, hudBoxH * S);
      ctx.fillStyle = '#172400';
      ctx.fillRect((gBoxX + 1.2) * S, (botBoxY + 1.2) * S, (gBoxW - 2.4) * S, (hudBoxH - 2.4) * S);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1, S * 0.7);
      ctx.strokeRect(gBoxX * S, botBoxY * S, gBoxW * S, hudBoxH * S);
      const fragIco = this.getFragGrenadeSprite();
      const icoSz = Math.min(13.5, hudBoxH - 3) * S;
      ctx.drawImage(
        fragIco,
        (gBoxX + 2.5) * S,
        botBoxY * S + (hudBoxH * S - icoSz) * 0.5,
        icoSz,
        icoSz
      );
      ctx.font = `900 ${Math.round(9.5 * S)}px "Impact", "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(1.2, 1.3 * S);
      ctx.strokeStyle = '#000000';
      const gTxt = String(me.grenades);
      const gx = (gBoxX + 20.5) * S;
      const gy = (botBoxY + hudBoxH * 0.54) * S;
      ctx.strokeText(gTxt, gx, gy);
      ctx.fillStyle = me.grenades > 0 ? '#ffe84d' : '#ff3b30';
      ctx.fillText(gTxt, gx, gy);
      ctx.restore();
    }

    // Quad Damage HUD Icon + Shrinking Electric-Blue Timer Bar + Warning Blink in Final 4 Seconds!
    if (me.quadTimer > 0) {
      const qSpr = uSprites[76];
      const qW = qSpr?.w ?? 16;
      const qH = qSpr?.h ?? 16;
      const qX = halfW - (qW >> 1);
      const qY = this.font.getLineHeight();
      const qWarn = me.quadTimer <= 52;
      const qCrit = me.quadTimer <= 26;
      const blinkOn = !qWarn || Math.sin(this.simNowMs * (qCrit ? 0.068 : 0.032)) > -0.15;
      if (blinkOn) {
        this.drawUnitSpriteRaw(ctx, 76, qX, qY);
      }
      // Crisp countdown progress bar & seconds badge directly below icon
      const remSec = Math.max(1, Math.ceil((me.quadTimer * 77) / 1000));
      const frac = Math.max(0, Math.min(1, me.quadTimer / 234));
      const barW = 28 * S;
      const barH = 3.2 * S;
      const bx = Math.round(halfW * S - barW * 0.5);
      const by = Math.round((qY + qH + 2) * S);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = qCrit ? (blinkOn ? '#f87171' : '#ffffff') : qWarn ? '#7dd3fc' : '#38bdf8';
      ctx.fillRect(bx, by, Math.max(1, Math.round(barW * frac)), barH);
      ctx.font = `900 ${Math.round(6.8 * S)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(1.5, 1.8 * S);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
      const qTxt = `${remSec}s`;
      const ty = by + barH + 1.5 * S;
      ctx.strokeText(qTxt, halfW * S, ty);
      ctx.fillStyle = qCrit ? (blinkOn ? '#fca5a5' : '#ffffff') : qWarn ? '#e0f2fe' : '#7dd3fc';
      ctx.fillText(qTxt, halfW * S, ty);
      ctx.restore();
    }

    // Team Scores HUD (TDM=1, CTF=3, Team LMS=5, Team KOTH=8, Infection=10 live Survivors Blue vs Infected Red!)
    const hasTeamBox = isTeamMode(snap.mode) || snap.mode === 10;
    let teamTotalW = 0;
    if (hasTeamBox) {
      const scores: [number, number] =
        snap.mode === 3
          ? snap.flagScores
          : snap.mode === 10
            ? [snap.survivorCount ?? 0, snap.infectedCount ?? 0]
            : (snap.teamScores ?? [0, 0]);
      const s0 = `${scores[0]}`;
      const s1 = `${scores[1]}`;
      const teamDigits = Math.max(2, s0.length, s1.length);
      const teamBoxW = boxWFor(teamDigits);
      teamTotalW = teamBoxW * 2;
      // On mobile with touch top-bar, anchor team scores cleanly next to Armor (top-left) so zero overlap!
      const boxRightX = opts.touchPadVisible ? armorBoxX + boxW3 + teamTotalW + 8 : viewW;
      this.drawHudBox(ctx, boxRightX, 0, 0xff0000, 0x9e0000, teamDigits, true);
      this.drawHudBox(ctx, boxRightX, 0, 0x0084ff, 0x000f7f, -teamDigits, true);

      if (snap.hudFlash[1] === 0 || snap.animPhase === 1) {
        this.drawHudNumber(
          ctx,
          s1,
          boxRightX - teamBoxW + ((teamBoxW - numWidth(s1)) >> 1),
          (hudBoxH - digitH) >> 1
        );
      }
      if (snap.hudFlash[0] === 0 || snap.animPhase === 1) {
        this.drawHudNumber(
          ctx,
          s0,
          boxRightX - teamTotalW + ((teamBoxW - numWidth(s0)) >> 1),
          (hudBoxH - digitH) >> 1
        );
      }

      if (snap.mode === 3 && snap.animPhase > 0) {
        if (snap.flags[0].carrier !== -1) {
          this.drawUnitSpriteRaw(
            ctx,
            FLAG_SPRITE_BASE + snap.animPhase,
            boxRightX - teamTotalW + (teamBoxW >> 1) - ((uSprites[100]?.w ?? 10) >> 1),
            hudBoxH + 2
          );
        }
        if (snap.flags[1].carrier !== -1) {
          this.drawUnitSpriteRaw(
            ctx,
            FLAG_SPRITE_BASE + snap.animPhase - 4,
            boxRightX - teamBoxW + (teamBoxW >> 1) - ((uSprites[100]?.w ?? 10) >> 1),
            hudBoxH + 2
          );
        }
      }
    }

    // Timer
    const sec = Math.max(0, Math.floor(snap.timeMs / 1000));
    const timerStr = `${snap.timeMin}:${sec < 10 ? '0' : ''}${sec}`;
    this.font.draw(ctx, timerStr, halfW - (this.font.measure(timerStr) >> 1), 1, 20);

    // Active Mode / Mutator / Enhanced Physics Pill below timer
    const badgeParts: string[] = [];
    let isGunFinalSelf = false;
    let gunBountyName: string | null = null;
    if (snap.mode === 6) {
      const tierIdx = Math.max(0, Math.min(GUN_GAME_ORDER.length - 1, me.gunTier ?? 0));
      const kPerTier = snap.gunKillsPerTier ?? 3;
      const tierKills = me.gunTierKills ?? 0;
      const curW = GUN_GAME_ORDER[tierIdx];
      const wShort =
        curW === 0
          ? 'GOLDEN SAW'
          : curW === 1
            ? 'MG'
            : curW === 2
              ? 'SHOTGUN'
              : curW === 3
                ? 'ROCKET'
                : curW === 4
                  ? 'PLASMA'
                  : 'RAILGUN';
      if (tierIdx === GUN_GAME_ORDER.length - 1) {
        isGunFinalSelf = true;
        badgeParts.push(`★ FINAL 6/6 • GOLDEN SAW • 1 KILL TO WIN ★`);
      } else {
        const pips = '●'.repeat(Math.min(kPerTier, tierKills)) + '○'.repeat(Math.max(0, kPerTier - tierKills));
        badgeParts.push(`TIER ${tierIdx + 1}/6 • ${wShort} ${pips}`);
      }
      const otherLeader = snap.units.find((u) => u.isGunLeader && u.id !== me.id);
      if (otherLeader) gunBountyName = otherLeader.name.toUpperCase();
    } else if (snap.mode === 7 || snap.mode === 8) {
      badgeParts.push(snap.hill?.contested ? 'HILL CONTESTED!' : `HILL ${snap.hill?.rotateSec ?? 0}S`);
    } else if (snap.mode === 9) {
      const boss = snap.juggernautSlot !== undefined ? snap.units[snap.juggernautSlot] : null;
      badgeParts.push(boss ? `BOSS: ${boss.name.toUpperCase()}` : 'JUGGERNAUT');
    } else if (snap.mode === 10) {
      if (snap.infectionPhase === 'countdown') {
        const secLeft = snap.infectionCountdownSec ?? 10;
        badgeParts.push(`☣ OUTBREAK IN ${secLeft}S — FIND COVER!`);
      } else {
        badgeParts.push(`INFECTION • RD ${snap.round}`);
      }
    }
    if (snap.weaponLoadout && snap.weaponLoadout !== 'all' && snap.mode !== 6) {
      badgeParts.push(WEAPON_LOADOUT_NAMES[snap.weaponLoadout]);
    }
    if (snap.mutator && snap.mutator !== 'classic') badgeParts.push(MUTATOR_NAMES[snap.mutator]);
    if (snap.enhancedPhysics) badgeParts.push('ENHANCED');
    if (badgeParts.length > 0) {
      const mLabel = badgeParts.join('  •  ');
      ctx.save();
      ctx.font = `800 ${Math.round(7.4 * S)}px "Segoe UI", "Trebuchet MS", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const mw = ctx.measureText(mLabel).width + 12 * S;
      const mh = 11.5 * S;
      const my = 14.5 * S;
      const isUrgent = snap.mode === 10 && snap.infectionPhase === 'countdown' && (snap.infectionCountdownSec ?? 10) <= 3;
      ctx.fillStyle = isGunFinalSelf
        ? 'rgba(146, 64, 14, 0.94)'
        : isUrgent
          ? 'rgba(153, 27, 27, 0.94)'
          : 'rgba(14, 20, 14, 0.88)';
      ctx.fillRect(halfW * S - mw / 2, my, mw, mh);
      // Left & right tactical accent bars
      const accent = isGunFinalSelf ? '#ffe84d' : snap.mode === 10 ? '#4ade80' : '#ef4444';
      ctx.fillStyle = accent;
      ctx.fillRect(halfW * S - mw / 2, my, 2.2 * S, mh);
      ctx.fillRect(halfW * S + mw / 2 - 2.2 * S, my, 2.2 * S, mh);
      ctx.strokeStyle = isGunFinalSelf ? '#ffe84d' : '#000000';
      ctx.lineWidth = Math.max(1, S * 0.75);
      ctx.strokeRect(halfW * S - mw / 2, my, mw, mh);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.2, 1.0 * S);
      ctx.strokeText(mLabel, halfW * S, my + mh * 0.53);
      ctx.fillStyle = isGunFinalSelf ? '#ffffff' : '#fde047';
      ctx.fillText(mLabel, halfW * S, my + mh * 0.53);
      ctx.restore();
    }
    if (gunBountyName) {
      const bLabel = `★ HUNT BOUNTY: ${gunBountyName} (GOLDEN SAW) ★`;
      ctx.save();
      ctx.font = `800 ${Math.round(6.8 * S)}px "Segoe UI", "Trebuchet MS", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const bw = ctx.measureText(bLabel).width + 10 * S;
      const bh = 10.5 * S;
      const by = 27.5 * S;
      ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
      ctx.fillRect(halfW * S - bw / 2, by, bw, bh);
      ctx.strokeStyle = '#ffe84d';
      ctx.lineWidth = Math.max(1, S * 0.65);
      ctx.strokeRect(halfW * S - bw / 2, by, bw, bh);
      ctx.fillStyle = '#ffe84d';
      ctx.fillText(bLabel, halfW * S, by + bh * 0.53);
      ctx.restore();
    }

    // Comic-Metal Off-Screen Airdrop Edge Radar Pointer (shows direction & type of active Airdrops!)
    if (!snap.matchOver && (snap.airdropPlane || (snap.airdropCrates && snap.airdropCrates.length > 0))) {
      this.drawOffscreenAirdropIndicators(ctx, snap, this.camX, this.camY, viewW, viewH, S, this.simNowMs);
    }

    // Comic-Metal Arena Announcer Banner (FIRST BLOOD / DOUBLE KILL / GODLIKE / CTF!)
    const isNarrowHud = viewW < 340;
    const isSpectateBarUp = !snap.matchOver && (mySlot < 0 || (me != null && me.alive === 0));
    let announcerActive = false;
    if (snap.announcements && snap.announcements.length > 0) {
      const latest = snap.announcements[snap.announcements.length - 1];
      const age = snap.tick - latest.tick;
      if (age >= 0 && age < 32) {
        announcerActive = true;
        const alphaFade = age > 24 ? (32 - age) / 8 : 1;
        const popScale = age < 3 ? 1.2 - age * 0.06 : 1.0;
        const colorMap = {
          gold: '#ffe84d',
          red: '#ff3b30',
          cyan: '#38bdf8',
          green: '#4ade80',
        };
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alphaFade));
        // When top Spectate Bar is visible, shift Announcer cleanly underneath it so ZERO overlap ever occurs!
        const mainFontPx = Math.round((isNarrowHud ? 12.2 : 16) * S);
        const baseBannerY = isNarrowHud
          ? (gunBountyName ? 48 * S : 39 * S)
          : (gunBountyName ? 57 * S : 46 * S);
        let bannerY = isSpectateBarUp ? baseBannerY + (isNarrowHud ? 46 : 44) * S : baseBannerY;
        if (isSpectateBarUp && opts.spectateBottomFrac && opts.spectateBottomFrac > 0) {
          // Place Announcer cleanly right beneath the measured Spectate Bar bottom (never overlapping AND never drifting too low!)
          bannerY = Math.max(
            baseBannerY,
            opts.spectateBottomFrac * viewH * S + mainFontPx * 0.95 + 4 * S
          );
        }
        ctx.translate(halfW * S, bannerY);
        ctx.scale(popScale, popScale);
        ctx.textAlign = 'center';
        ctx.font = `900 ${mainFontPx}px "Impact", "Arial Black", sans-serif`;
        ctx.lineWidth = Math.max(2, (isNarrowHud ? 1.9 : 2.4) * S);
        ctx.strokeStyle = '#000000';
        ctx.strokeText(latest.text, 0, 0);
        ctx.fillStyle = colorMap[latest.color];
        ctx.fillText(latest.text, 0, 0);
        if (latest.subtext) {
          ctx.font = `900 ${Math.round((isNarrowHud ? 7.0 : 8.5) * S)}px "Impact", "Arial Black", sans-serif`;
          ctx.lineWidth = Math.max(1.4, 1.3 * S);
          ctx.strokeText(latest.subtext, 0, (isNarrowHud ? 8.8 : 11) * S);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(latest.subtext, 0, (isNarrowHud ? 8.8 : 11) * S);
        }
        ctx.restore();
      }
    }

    // Auto-Fading In-Game Chat Feed (shows 7s then fades out cleanly — never clutters!)
    if (opts.chatMessages && opts.chatMessages.length > 0) {
      const nowMs = Date.now();
      const visible = opts.chatMessages.filter((m) => nowMs - m.timestamp < 7500).slice(-4);
      if (visible.length > 0) {
        ctx.font = `700 ${Math.round(7.5 * S)}px "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = 'left';
        let cy = (viewH - 26 - (visible.length - 1) * 10) * S;
        for (const msg of visible) {
          const age = nowMs - msg.timestamp;
          const fade = age > 5800 ? Math.max(0, (7500 - age) / 1700) : 1;
          const tag = msg.teamOnly ? '[TEAM] ' : '';
          const prefix = msg.faction === 'system' ? '[SYS] ' : `${tag}${msg.sender}: `;
          const full = `${prefix}${msg.text}`;
          const mw = ctx.measureText(full).width + 6 * S;
          ctx.save();
          ctx.globalAlpha = fade;
          ctx.fillStyle = msg.teamOnly ? 'rgba(10, 45, 25, 0.74)' : 'rgba(0,0,0,0.62)';
          ctx.fillRect(4 * S, cy - 7.5 * S, mw, 9.5 * S);
          ctx.fillStyle =
            msg.teamOnly
              ? '#4ade80'
              : msg.faction === 'system'
                ? '#facc15'
                : msg.faction === 'soldier'
                  ? '#60a5fa'
                  : '#f87171';
          ctx.fillText(prefix, 7 * S, cy);
          const pw = ctx.measureText(prefix).width;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(msg.text, 7 * S + pw, cy);
          ctx.restore();
          cy += 10 * S;
        }
      }
    }

    // Note: Elimination / Respawn / Spectator controls are handled by the interactive #spectate-bar overlay
    // so mobile & desktop users get clickable PREV/NEXT buttons with zero double-banner overlap!

    // Synchronized Multiplayer Pre-Match Countdown Overlay (3... 2... 1... FIGHT!)
    if (snap.preMatchCountdown && snap.preMatchCountdown !== 0) {
      const cd = snap.preMatchCountdown;
      const isFight = cd < 0;
      const num = isFight ? 'FIGHT!' : String(Math.ceil(cd / 13));
      const frac = isFight ? Math.min(1, -cd / 13) : ((cd - 1) % 13) / 13;
      const popScale = isFight ? 1.0 + (1 - frac) * 0.25 : 0.92 + frac * 0.38;

      ctx.save();
      ctx.translate(halfW * S, (viewH * 0.44) * S);
      ctx.scale(popScale, popScale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round((isFight ? 36 : 46) * S)}px "Impact", "Arial Black", sans-serif`;
      ctx.lineWidth = Math.max(3, 3.6 * S);
      ctx.strokeStyle = '#000000';
      ctx.strokeText(num, 0, 0);
      ctx.fillStyle = isFight ? '#4ade80' : cd <= 13 ? '#ff3b30' : '#ffe84d';
      ctx.fillText(num, 0, 0);

      if (!isFight) {
        ctx.font = `900 ${Math.round(8.5 * S)}px "Impact", "Arial Black", sans-serif`;
        ctx.lineWidth = Math.max(1.5, 1.4 * S);
        ctx.strokeText('GET READY • SYNCHRONIZED START', 0, 26 * S);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('GET READY • SYNCHRONIZED START', 0, 26 * S);
      }
      ctx.restore();
    }

    // Industrial Comic-Metal ROUND Deployment Plate (replaces legacy thin red 2008 strip!)
    if (snap.roundBannerTimer > 0) {
      const fade = snap.roundBannerTimer < 6 ? snap.roundBannerTimer / 6 : 1;
      const pop = snap.roundBannerTimer > 22 ? 1.12 - (26 - snap.roundBannerTimer) * 0.03 : 1;
      const title = `ROUND ${snap.round}`;
      const sub =
        snap.mode === 10
          ? 'BIOHAZARD OUTBREAK'
          : snap.mode === 5
            ? 'TEAM LAST MAN STANDING'
            : 'LAST MAN STANDING';
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fade));
      ctx.translate(halfW * S, 64 * S);
      ctx.scale(pop, pop);
      const pw = 136 * S;
      const ph = 30 * S;
      const px = -pw * 0.5;
      const py = -ph * 0.5;
      // Heavy comic drop shadow + olive-steel armored plate
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(px + 2.5 * S, py + 2.5 * S, pw, ph);
      ctx.fillStyle = '#172112';
      ctx.fillRect(px, py, pw, ph);
      // Hazard accent top & bottom bars
      const stripeCol = snap.mode === 10 ? '#4ade80' : '#facc15';
      ctx.fillStyle = stripeCol;
      ctx.fillRect(px, py, pw, 2.5 * S);
      ctx.fillRect(px, py + ph - 2.5 * S, pw, 2.5 * S);
      // Crisp outer black ink frame
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.8, 1.6 * S);
      ctx.strokeRect(px, py, pw, ph);
      // Bold headline + crisp sans-serif subtitle
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(13.5 * S)}px "Impact", "Arial Black", sans-serif`;
      ctx.lineWidth = Math.max(2, 2.0 * S);
      ctx.strokeStyle = '#000000';
      ctx.strokeText(title, 0, -3.5 * S);
      ctx.fillStyle = stripeCol;
      ctx.fillText(title, 0, -3.5 * S);

      ctx.font = `800 ${Math.round(6.6 * S)}px "Segoe UI", "Trebuchet MS", Arial, sans-serif`;
      ctx.lineWidth = Math.max(1.2, 1.0 * S);
      ctx.strokeText(sub, 0, 8.2 * S);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillText(sub, 0, 8.2 * S);
      ctx.restore();
    }

    // CTF Flag Status Tactical Pills (Top-Left, Blue & Red — unified with Kill Feed & Fighters Pill!)
    let leftStackY = (hs[18].h + 5) * S;
    if (snap.mode === 3) {
      const nowPulse = 0.55 + 0.45 * Math.sin(this.simNowMs * 0.015);
      const pillH = 12.5 * S;
      const bx = 3 * S;
      ctx.font = `900 ${Math.round(6.6 * S)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const flagMeta = [
        { f: snap.flags[0], teamColor: '#3b82f6', textCol: '#93c5fd', label: 'BLUE FLAG' },
        { f: snap.flags[1], teamColor: '#ef4444', textCol: '#fca5a5', label: 'RED FLAG' },
      ];

      for (const fm of flagMeta) {
        const carrier = fm.f.carrier >= 0 ? snap.units[fm.f.carrier] : undefined;
        const isStolen = !!carrier;
        const isDropped = !isStolen && Math.abs(fm.f.x - fm.f.baseX) > 22;
        const statusTxt = isStolen
          ? `STOLEN: ${carrier!.name.toUpperCase().slice(0, 11)}`
          : isDropped
            ? 'DROPPED!'
            : 'AT BASE';
        const txtW = ctx.measureText(statusTxt).width;
        const iconW = 11 * S;
        const pillW = 5 * S + iconW + 3 * S + txtW + 5 * S;
        const midY = leftStackY + pillH * 0.5;

        ctx.save();
        ctx.fillStyle = isStolen
          ? 'rgba(42, 22, 4, 0.92)'
          : isDropped
            ? 'rgba(38, 28, 4, 0.9)'
            : 'rgba(10, 15, 3, 0.85)';
        ctx.fillRect(bx, leftStackY, pillW, pillH);
        ctx.strokeStyle = isStolen
          ? `rgba(255, 232, 77, ${nowPulse.toFixed(2)})`
          : isDropped
            ? `rgba(251, 146, 60, ${nowPulse.toFixed(2)})`
            : '#000000';
        ctx.lineWidth = Math.max(1, S * (isStolen || isDropped ? 0.85 : 0.65));
        ctx.strokeRect(bx, leftStackY, pillW, pillH);

        // Left faction color bar
        ctx.fillStyle = fm.teamColor;
        ctx.fillRect(bx, leftStackY, 2.4 * S, pillH);

        // Crisp Comic Vector Flag Icon (pole + waving pennant with black outline!)
        const fx = bx + 5.2 * S;
        const fy = leftStackY + 2.4 * S;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1, 0.8 * S);
        // Flagpole
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(fx, fy, 1.3 * S, 8 * S);
        // Waving pennant
        ctx.fillStyle = fm.teamColor;
        ctx.beginPath();
        ctx.moveTo(fx + 1.3 * S, fy + 0.2 * S);
        ctx.lineTo(fx + 8.6 * S, fy + 1.6 * S);
        ctx.lineTo(fx + 7.2 * S, fy + 3.2 * S);
        ctx.lineTo(fx + 8.6 * S, fy + 4.8 * S);
        ctx.lineTo(fx + 1.3 * S, fy + 5.6 * S);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Status text
        ctx.fillStyle = isStolen ? '#ffe84d' : isDropped ? '#fb923c' : fm.textCol;
        ctx.fillText(statusTxt, fx + iconW, midY + 0.3 * S);
        ctx.restore();

        leftStackY += pillH + 2 * S;
      }
      leftStackY += 2 * S;
    }

    // Counter-Strike / Quake Pro Tactical Kill Feed (Unified Tight-Cropped 4x HD Guns + Compact Narrow-Screen Guard!)
    if (snap.killFeed.length > 0) {
      ctx.font = `900 ${Math.round((isNarrowHud ? 5.4 : 7.0) * S)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      let ky = isNarrowHud
        ? Math.max(
            leftStackY,
            (isSpectateBarUp
              ? announcerActive
                ? gunBountyName
                  ? 110
                  : 100
                : 72
              : announcerActive
                ? gunBountyName
                  ? 63
                  : 54
                : gunBountyName
                  ? 40
                  : 27) * S
          )
        : leftStackY;
      const rowH = (isNarrowHud ? 10.4 : 13.2) * S;
      const gunW = (isNarrowHud ? 18.5 : 26.5) * S;
      const gunH = (isNarrowHud ? 7.4 : 10.6) * S;
      const gunSlotW = (isNarrowHud ? 16.2 : 22.8) * S;
      const compactW = (isNarrowHud ? 9.5 : 13.0) * S;
      const skullSz = (isNarrowHud ? 8.0 : 10.2) * S;
      const kfSheet = this.pack.images['kf_weapons'];
      const recent = snap.killFeed.slice(isNarrowHud ? -3 : -4);

      for (const ev of recent) {
        const age = snap.tick - ev.time;
        if (age > 85) continue;
        const fade = age > 68 ? Math.max(0, (85 - age) / 17) : 1;
        const hasKiller = ev.killerId >= 0;
        const isAirdropCrush = ev.weapon === 7;
        const isFall = ev.weapon < 0 || (!hasKiller && !isAirdropCrush);
        const isZombieClaw = ev.weapon === 0 && snap.mode === 10 && ev.killerTeam === 1;
        const kfIdx = isZombieClaw ? 8 : Math.max(0, Math.min(8, ev.weapon));
        const isCompactIcon = kfIdx >= 6; // Frag, Airdrop Crate, Zombie Claw
        const involvesMe = ev.killerId === mySlot || ev.victimId === mySlot;

        const maxNameChars = isNarrowHud ? 7 : 12;
        const killerTxt = !hasKiller ? '' : ev.killerName.toUpperCase().slice(0, maxNameChars);
        const victimTxt = ev.victimName.toUpperCase().slice(0, maxNameChars);
        const kW = !hasKiller ? 0 : ctx.measureText(killerTxt).width;
        const vW = ctx.measureText(victimTxt).width;
        const iconSlotW = isFall ? skullSz : isCompactIcon ? compactW : gunSlotW;
        const padL = 4.0 * S;
        const gap = 1.8 * S;
        const totalW = padL + (!hasKiller ? 0 : kW + gap) + iconSlotW + gap + vW + 3.8 * S;
        const bx = 3 * S;
        const midY = ky + rowH * 0.5;

        ctx.save();
        ctx.globalAlpha = fade;

        // Industrial dark kill pill with black outline (gold border if YOU are involved!)
        ctx.fillStyle = involvesMe ? 'rgba(34, 46, 6, 0.92)' : 'rgba(10, 15, 3, 0.84)';
        ctx.fillRect(bx, ky, totalW, rowH);
        ctx.strokeStyle = involvesMe ? '#ffe84d' : '#000000';
        ctx.lineWidth = Math.max(1, S * (involvesMe ? 0.75 : 0.65));
        ctx.strokeRect(bx, ky, totalW, rowH);

        // Left faction accent strip
        ctx.fillStyle = !hasKiller
          ? '#f59e0b'
          : ev.killerTeam === 0
            ? '#3b82f6'
            : '#ef4444';
        ctx.fillRect(bx, ky, 2.2 * S, rowH);

        let curX = bx + padL;

        // Killer name (Gold if YOU, Blue Soldier, Red Mutant)
        if (hasKiller) {
          ctx.fillStyle =
            ev.killerId === mySlot
              ? '#ffe84d'
              : ev.killerTeam === 0
                ? '#7dd3fc'
                : '#fca5a5';
          ctx.fillText(killerTxt, curX, midY + 0.4 * S);
          curX += kW + gap;
        }

        // Authentic 4x HD Weapon / Frag / Airdrop / Zombie Claw Sprite Atlas (or HD Skull for Void Fall)
        if (isFall) {
          const wSpr = hs[30];
          const wSheet = wSpr ? this.pack.hudSheets[wSpr.sheet] : null;
          if (wSpr && wSheet) {
            ctx.drawImage(
              wSheet,
              wSpr.x * S,
              wSpr.y * S,
              wSpr.w * S,
              wSpr.h * S,
              curX,
              midY - skullSz * 0.5,
              skullSz,
              skullSz
            );
          }
        } else if (kfSheet && kfSheet.complete && kfSheet.naturalWidth > 0) {
          const cellW = kfSheet.naturalWidth / 9;
          const cellH = kfSheet.naturalHeight;
          // Draw full 2.5:1 cell centered inside iconSlotW so guns & compact icons both keep 1:1 native aspect!
          const drawW = gunW;
          const drawH = gunH;
          const drawX = curX + (iconSlotW - drawW) * 0.5;
          ctx.drawImage(
            kfSheet,
            kfIdx * cellW,
            0,
            cellW,
            cellH,
            drawX,
            midY - drawH * 0.5,
            drawW,
            drawH
          );
        } else {
          const gunCanvas = this.getKillFeedWeaponIcon(Math.max(0, Math.min(5, ev.weapon)));
          ctx.drawImage(gunCanvas, curX, midY - gunH * 0.5, gunW, gunH);
        }
        curX += iconSlotW + gap;

        // Victim name
        ctx.fillStyle =
          ev.victimId === mySlot
            ? '#ffe84d'
            : ev.victimTeam === 0
              ? '#93c5fd'
              : '#f87171';
        ctx.fillText(victimTxt, curX, midY + 0.4 * S);

        ctx.restore();
        ky += rowH + 2 * S;
      }
      ctx.textBaseline = 'alphabetic';
    }

    // Sleek Tactical Top-Right HUD Pills (100% Unified with Kill Feed Aesthetic!)
    {
      const ctfOffset =
        !opts.touchPadVisible && hasTeamBox
          ? teamTotalW + 5
          : 0;
      const py = opts.touchPadVisible ? 30 : 2.5;
      const plateH = 13.5;
      let rightCursor = viewW - 4 - ctfOffset;
      ctx.textBaseline = 'middle';

      // 1. Signal Bars + Ping Tactical Pill (Multiplayer)
      if (opts.isMultiplayer && opts.pingMs >= 0) {
        const pTxt = `${opts.pingMs}MS`;
        ctx.font = `900 ${Math.round(6.8 * S)}px "Segoe UI", system-ui, sans-serif`;
        const txtW = ctx.measureText(pTxt).width / S;
        const plateW = Math.max(38, 19 + txtW);
        const px = rightCursor - plateW;
        rightCursor = px - 3;

        const bars = opts.pingMs < 65 ? 4 : opts.pingMs < 120 ? 3 : opts.pingMs < 200 ? 2 : 1;
        const sigCol =
          bars === 4 ? '#4ade80' : bars === 3 ? '#a3e635' : bars === 2 ? '#facc15' : '#ff3b30';

        ctx.fillStyle = 'rgba(10, 15, 3, 0.86)';
        ctx.fillRect(px * S, py * S, plateW * S, plateH * S);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1, S * 0.7);
        ctx.strokeRect(px * S, py * S, plateW * S, plateH * S);
        // Colored left accent strip matching Kill Feed!
        ctx.fillStyle = sigCol;
        ctx.fillRect(px * S, py * S, 2.2 * S, plateH * S);

        for (let b = 0; b < 4; b++) {
          const bh = 2.6 + b * 1.7;
          const bx = px + 4.4 + b * 2.6;
          const by = py + plateH - 2.6 - bh;
          ctx.fillStyle = b < bars ? sigCol : 'rgba(255,255,255,0.18)';
          ctx.fillRect(bx * S, by * S, 1.8 * S, bh * S);
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(pTxt, (px + plateW - 3.2) * S, (py + plateH * 0.5 + 0.3) * S);
      }

      // 2. Live Fighters Count Tactical Pill (using authentic 4x HD Dual-Fighters icon from s1.png!)
      const fSpr = hs[29];
      const fSheet = fSpr ? this.pack.hudSheets[fSpr.sheet] : null;

      if (isTeamMode(snap.mode)) {
        // TEAM MODES (TDM / CTF / Team LMS / Team KOTH): Crisp Split Blue vs Red Alive Squad Plate!
        let blueAlive = 0;
        let redAlive = 0;
        for (const u of snap.units) {
          if (u.alive !== 1) continue;
          if (u.team === 0) blueAlive++;
          else redAlive++;
        }
        const bTxt = String(blueAlive);
        const rTxt = String(redAlive);
        ctx.font = `900 ${Math.round(7.4 * S)}px "Segoe UI", system-ui, sans-serif`;
        const numColW = Math.max(13, Math.ceil(Math.max(ctx.measureText(bTxt).width, ctx.measureText(rTxt).width) / S) + 4);
        const midIcoW = 12;
        const pPlateW = 2.2 + numColW + midIcoW + numColW + 2.2;
        const ppx = rightCursor - pPlateW;

        // Left half: deep tactical blue compartment (Soldiers alive)
        const midX = ppx + 2.2 + numColW;
        ctx.fillStyle = 'rgba(11, 28, 66, 0.9)';
        ctx.fillRect(ppx * S, py * S, (2.2 + numColW + midIcoW * 0.5) * S, plateH * S);
        // Right half: deep tactical crimson compartment (Mutants alive)
        ctx.fillStyle = 'rgba(66, 12, 14, 0.9)';
        ctx.fillRect((midX + midIcoW * 0.5) * S, py * S, (midIcoW * 0.5 + numColW + 2.2) * S, plateH * S);

        // Center dark steel emblem socket for authentic Dual-Fighters icon
        ctx.fillStyle = 'rgba(10, 14, 5, 0.95)';
        ctx.fillRect(midX * S, py * S, midIcoW * S, plateH * S);
        ctx.strokeStyle = 'rgba(255, 232, 77, 0.35)';
        ctx.lineWidth = Math.max(0.8, 0.45 * S);
        ctx.beginPath();
        ctx.moveTo(midX * S, py * S);
        ctx.lineTo(midX * S, (py + plateH) * S);
        ctx.moveTo((midX + midIcoW) * S, py * S);
        ctx.lineTo((midX + midIcoW) * S, (py + plateH) * S);
        ctx.stroke();

        // Crisp Blue left accent strip & Red right accent strip
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(ppx * S, py * S, 2.2 * S, plateH * S);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect((ppx + pPlateW - 2.2) * S, py * S, 2.2 * S, plateH * S);

        // Outer black comic border
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1, S * 0.75);
        ctx.strokeRect(ppx * S, py * S, pPlateW * S, plateH * S);

        // Authentic 4x HD Dual-Fighters icon centered in socket
        if (fSpr && fSheet) {
          const icoSz = 9.2 * S;
          ctx.drawImage(
            fSheet,
            fSpr.x * S,
            fSpr.y * S,
            fSpr.w * S,
            fSpr.h * S,
            (midX + (midIcoW - 9.2) * 0.5) * S,
            (py + (plateH - 9.2) * 0.5) * S,
            icoSz,
            icoSz
          );
        }

        // Crisp outlined Blue & Red alive counts
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.2, 1.3 * S);
        ctx.strokeStyle = '#000000';
        const textY = (py + plateH * 0.5 + 0.4) * S;
        const bCenterX = (ppx + 2.2 + numColW * 0.5) * S;
        const rCenterX = (midX + midIcoW + numColW * 0.5) * S;

        ctx.strokeText(bTxt, bCenterX, textY);
        ctx.fillStyle = blueAlive > 0 ? '#7dd3fc' : '#64748b';
        ctx.fillText(bTxt, bCenterX, textY);

        ctx.strokeText(rTxt, rCenterX, textY);
        ctx.fillStyle = redAlive > 0 ? '#fca5a5' : '#64748b';
        ctx.fillText(rTxt, rCenterX, textY);
      } else {
        const aliveCount = snap.units.filter((u) => u.alive === 1).length;
        const countText =
          opts.isMultiplayer && snap.humanCount !== undefined && snap.maxSlots !== undefined
            ? `${snap.humanCount}/${snap.maxSlots}`
            : `${aliveCount}/${snap.units.length}`;
        ctx.font = `900 ${Math.round(7.0 * S)}px "Segoe UI", system-ui, sans-serif`;
        const cTxtW = ctx.measureText(countText).width / S;
        const pPlateW = Math.max(36, 18.5 + cTxtW);
        const ppx = rightCursor - pPlateW;

        ctx.fillStyle = 'rgba(10, 15, 3, 0.86)';
        ctx.fillRect(ppx * S, py * S, pPlateW * S, plateH * S);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1, S * 0.7);
        ctx.strokeRect(ppx * S, py * S, pPlateW * S, plateH * S);
        // Gold left accent strip matching Kill Feed!
        ctx.fillStyle = '#ffe84d';
        ctx.fillRect(ppx * S, py * S, 2.2 * S, plateH * S);

        if (fSpr && fSheet) {
          const icoSz = 9.5 * S;
          ctx.drawImage(
            fSheet,
            fSpr.x * S,
            fSpr.y * S,
            fSpr.w * S,
            fSpr.h * S,
            (ppx + 4.2) * S,
            (py + (plateH - 9.5) * 0.5) * S,
            icoSz,
            icoSz
          );
        } else {
          ctx.fillStyle = '#ffe84d';
          ctx.beginPath();
          ctx.arc((ppx + 8.5) * S, (py + 4.8) * S, 2.2 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect((ppx + 5.3) * S, (py + 7.5) * S, 6.4 * S, 3.6 * S);
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffe84d';
        ctx.fillText(countText, (ppx + pPlateW - 3.2) * S, (py + plateH * 0.5 + 0.3) * S);
      }
      ctx.textBaseline = 'alphabetic';
    }

    // Authentic in-canvas weapon strip (hidden when spectating; moves safely clear of mobile D-pad!)
    if (viewW >= 360 && !isSpectator && me.alive === 1) {
      const slotW = opts.touchPadVisible ? 12 : 14;
      const slotH = opts.touchPadVisible ? 12 : 14;
      const ownedList: number[] = [];
      for (let w = 0; w < 6; w++) {
        if ((me.ownedWeapons & (1 << w)) !== 0) ownedList.push(w);
      }
      const totalStripW = ownedList.length * (slotW + 2) - 2;
      const baseX = opts.touchPadVisible
        ? Math.max(4, Math.floor(halfW - totalStripW / 2))
        : 4;
      const baseY = opts.touchPadVisible ? viewH - 35 : viewH - slotH - 3;

      for (let idx = 0; idx < ownedList.length; idx++) {
        const w = ownedList[idx];
        const active = me.weapon === w;
        const wx = opts.touchPadVisible ? baseX + idx * (slotW + 2) : baseX + w * (slotW + 2);
        ctx.fillStyle = active ? 'rgba(195, 16, 16, 0.9)' : 'rgba(20, 32, 4, 0.76)';
        ctx.fillRect(wx * S, baseY * S, slotW * S, slotH * S);
        ctx.strokeStyle = active ? '#ffe84d' : '#000000';
        ctx.lineWidth = Math.max(1, S * 0.7);
        ctx.strokeRect(wx * S, baseY * S, slotW * S, slotH * S);

        const wSpr = hs[21 + w];
        const wSheet = this.pack.hudSheets[wSpr.sheet];
        if (wSpr && wSheet) {
          ctx.drawImage(
            wSheet,
            wSpr.x * S,
            wSpr.y * S,
            wSpr.w * S,
            wSpr.h * S,
            (wx + 1) * S,
            (baseY + 1) * S,
            (slotW - 2) * S,
            (slotH - 2) * S
          );
        }
      }
    }
  }

  private renderRadar(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    level: LevelData,
    snap: GameSnapshot,
    mySlot: number,
    touchPadVisible = false
  ): void {
    const S = this.pack.scale;
    const radW = touchPadVisible ? 78 : 92;
    const radH = Math.max(16, Math.min(32, Math.round((level.height / level.width) * radW * 1.45)));
    // On mobile with touch pad active, dock radar top-right beneath the utility bar so thumbs NEVER cover it!
    const rx = viewW - radW - 4;
    const ry = touchPadVisible ? 46 : viewH - radH - 6;

    // Industrial steel radar housing
    ctx.fillStyle = 'rgba(10, 16, 2, 0.84)';
    ctx.fillRect((rx - 2) * S, (ry - 2) * S, (radW + 4) * S, (radH + 4) * S);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(1, S);
    ctx.strokeRect((rx - 2) * S, (ry - 2) * S, (radW + 4) * S, (radH + 4) * S);
    ctx.strokeStyle = '#8f991a';
    ctx.lineWidth = Math.max(1, 0.5 * S);
    ctx.strokeRect((rx - 1) * S, (ry - 1) * S, (radW + 2) * S, (radH + 2) * S);

    // Pre-baked arena platform silhouette
    const mapCanvas = this.getRadarMapCanvas(level);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.9;
    ctx.drawImage(mapCanvas, rx * S, ry * S, radW * S, radH * S);
    ctx.restore();

    const mapPxW = snap.mapWidth << 4;
    const mapPxH = snap.mapHeight << 4;
    const toRx = (wx: number) => (rx + (wx / mapPxW) * radW) * S;
    const toRy = (wy: number) => (ry + (wy / mapPxH) * radH) * S;

    // Quad Damage diamond (distinct glowing purple/magenta rotated diamond so it never looks like a Blue Soldier!)
    for (const pk of snap.pickups) {
      if (pk.type === 7 && pk.respawnTimer === 0) {
        const qx = toRx(pk.x);
        const qy = toRy(pk.y);
        const qd = 2.4 * S;
        ctx.save();
        ctx.fillStyle = '#e879f9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, 0.45 * S);
        ctx.beginPath();
        ctx.moveTo(qx, qy - qd);
        ctx.lineTo(qx + qd, qy);
        ctx.lineTo(qx, qy + qd);
        ctx.lineTo(qx - qd, qy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // CTF Flags
    if (snap.mode === 3) {
      for (let f = 0; f < 2; f++) {
        const fl = snap.flags[f];
        ctx.fillStyle = f === 0 ? '#3b82f6' : '#ef4444';
        ctx.fillRect(toRx(fl.x) - 1.8 * S, toRy(fl.y) - 2.5 * S, 3.6 * S, 3.6 * S);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(1, 0.4 * S);
        ctx.strokeRect(toRx(fl.x) - 1.8 * S, toRy(fl.y) - 2.5 * S, 3.6 * S, 3.6 * S);
      }
    }

    // KOTH Hill Beacon on Radar
    if (snap.hill) {
      const hx = toRx(snap.hill.x);
      const hy = toRy(snap.hill.y - 16);
      ctx.strokeStyle = snap.hill.contested
        ? '#ff8800'
        : snap.hill.ownerTeam === 0
          ? '#38bdf8'
          : snap.hill.ownerTeam === 1
            ? '#ff3b30'
            : '#ffe84d';
      ctx.lineWidth = Math.max(1, 0.9 * S);
      ctx.beginPath();
      ctx.arc(hx, hy, 4.2 * S, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Tactical Airdrop Plane & Crates on Radar!
    if (snap.airdropPlane) {
      const px = toRx(Math.max(0, Math.min(snap.mapWidth * 16, snap.airdropPlane.x)));
      const py = toRy(Math.max(0, snap.airdropPlane.y));
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(px + snap.airdropPlane.dir * 3.2 * S, py);
      ctx.lineTo(px - snap.airdropPlane.dir * 2.2 * S, py - 2.0 * S);
      ctx.lineTo(px - snap.airdropPlane.dir * 2.2 * S, py + 2.0 * S);
      ctx.closePath();
      ctx.fill();
    }
    if (snap.airdropCrates && snap.airdropCrates.length > 0) {
      const pulse = 0.65 + 0.35 * Math.sin(this.simNowMs * 0.012);
      for (const cr of snap.airdropCrates) {
        const ac = this.airdropAccent(cr.kind);
        const cx = toRx(cr.x);
        const cy = toRy(cr.y - 8);
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.fillStyle = ac.main;
        ctx.fillRect(cx - 2.2 * S, cy - 2.2 * S, 4.4 * S, 4.4 * S);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(0.8, 0.45 * S);
        ctx.strokeRect(cx - 2.2 * S, cy - 2.2 * S, 4.4 * S, 4.4 * S);
        ctx.restore();
      }
    }

    // Fighters
    const me = snap.units[mySlot];
    for (const u of snap.units) {
      if (u.alive === 0) continue;
      const ux = toRx(u.x);
      const uy = toRy(u.y - (u.height >> 1));
      if (snap.mode === 10) {
        if (u.isAlphaMutant) {
          ctx.fillStyle = '#4ade80';
          ctx.beginPath();
          ctx.arc(ux, uy, 3.0 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ff3b30';
          ctx.lineWidth = Math.max(1, 0.8 * S);
          ctx.stroke();
        } else if (u.isLastSurvivor) {
          ctx.fillStyle = '#ffe84d';
          ctx.beginPath();
          ctx.arc(ux, uy, 3.0 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1, 0.8 * S);
          ctx.stroke();
        } else if (u.id === mySlot) {
          ctx.fillStyle = '#ffe84d';
          ctx.beginPath();
          ctx.arc(ux, uy, 2.3 * S, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#000';
          ctx.lineWidth = Math.max(1, 0.5 * S);
          ctx.stroke();
        } else {
          ctx.fillStyle = u.infected ? '#22c55e' : '#60a5fa';
          ctx.beginPath();
          ctx.arc(ux, uy, 1.8 * S, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (u.isJuggernaut || u.isGunLeader) {
        ctx.fillStyle = '#ffe84d';
        ctx.beginPath();
        ctx.arc(ux, uy, 3.0 * S, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = Math.max(1, 0.8 * S);
        ctx.stroke();
      } else if (u.id === mySlot) {
        ctx.fillStyle = '#ffe84d';
        ctx.beginPath();
        ctx.arc(ux, uy, 2.3 * S, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = Math.max(1, 0.5 * S);
        ctx.stroke();
      } else {
        const isAlly = (isTeamMode(snap.mode) || snap.mode === 9) && me && u.team === me.team;
        ctx.fillStyle = isAlly ? '#60a5fa' : '#ff3b30';
        ctx.beginPath();
        ctx.arc(ux, uy, 1.7 * S, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  renderScoreboardOverlay(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    snap: GameSnapshot,
    mySlot: number
  ): void {
    const S = this.pack.scale;
    const hs = this.assets.data.hudSprites;
    const padX = Math.floor(viewW / 13);
    const rowH = hs[20].h + (hs[20].h >> 1);
    const startY = 24;
    const maxRows = Math.min(snap.sortedOrder.length, Math.floor((viewH - 48) / rowH));

    ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
    ctx.fillRect(0, 0, viewW * S, viewH * S);

    const title = snap.matchOver ? 'MATCH OVER' : 'SCOREBOARD';
    this.font.draw(ctx, title, (viewW >> 1) - (this.font.measure(title) >> 1), 4, 20);

    const colW = hs[27].w + 5;
    this.drawHudSprite(ctx, 30, viewW - padX - (colW >> 1) - (hs[27].w >> 1) - 1, 2);
    this.drawHudSprite(ctx, 27, viewW - padX - (colW >> 1) - (hs[27].w >> 1) - colW - 1, 2);

    const lh = this.font.getLineHeight();
    for (let i = 0; i < maxRows; i++) {
      const uid = snap.sortedOrder[i];
      const u = snap.units[uid];
      if (!u) continue;
      const ry = startY + i * rowH;
      const isMutant = u.skinOffset === 0;

      ctx.fillStyle = isMutant ? '#b40f11' : '#426600';
      ctx.fillRect(padX * S, ry * S, (viewW - padX * 2) * S, rowH * S);
      ctx.fillStyle = isMutant ? '#5e0000' : '#172200';
      ctx.fillRect(
        (padX + 2) * S,
        (ry + (rowH >> 1) - (hs[20].h >> 1)) * S,
        (viewW - padX * 2 - 4) * S,
        hs[20].h * S
      );

      if (uid === mySlot) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = S;
        ctx.strokeRect((padX + 1.5) * S, (ry + 1.5) * S, (viewW - padX * 2 - 3) * S, (rowH - 3) * S);
      }

      // Authentic subtle Kills / Deaths column separator boxes (matching original J2ME scoreboard)
      const colDeathsX = viewW - padX - colW - 1;
      const colFragsX = colDeathsX - colW - 1;
      ctx.fillStyle = isMutant ? 'rgba(60, 0, 0, 0.55)' : 'rgba(12, 20, 0, 0.55)';
      ctx.fillRect(colFragsX * S, (ry + 2) * S, (colW - 1) * S, (rowH - 4) * S);
      ctx.fillRect(colDeathsX * S, (ry + 2) * S, (colW - 1) * S, (rowH - 4) * S);

      const iconId = isMutant ? 20 : 19;
      const iconX = padX + 4;
      const iconY = ry + (rowH >> 1) - (hs[iconId].h >> 1);
      if (uid === mySlot) {
        // Authentic red/gold portrait frame highlight on the local player's head icon
        ctx.fillStyle = '#b40f11';
        ctx.fillRect((iconX - 1.5) * S, (iconY - 1.5) * S, (hs[iconId].w + 3) * S, (hs[iconId].h + 3) * S);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = Math.max(1, S * 0.7);
        ctx.strokeRect((iconX - 1.5) * S, (iconY - 1.5) * S, (hs[iconId].w + 3) * S, (hs[iconId].h + 3) * S);
      }
      this.drawHudSprite(ctx, iconId, iconX, iconY);

      ctx.font = `700 ${Math.round(9 * S)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillStyle = uid === mySlot ? '#fde047' : '#ffffff';
      const pingVal = snap.pings?.[uid];
      const pingTag = pingVal !== undefined ? `  [${pingVal}ms]` : u.isHuman ? '' : '  [BOT]';
      ctx.fillText(`${u.name.slice(0, 12)}${pingTag}`, (padX + hs[iconId].w + 8) * S, (ry + (rowH >> 1) + 3) * S);

      const fragsStr = `${u.frags}`;
      const deathsStr = `${u.deaths}`;
      this.font.draw(
        ctx,
        deathsStr,
        viewW - padX - (this.font.measure(deathsStr) >> 1) - (colW >> 1),
        ry + (rowH >> 1) - (lh >> 1),
        20
      );
      this.font.draw(
        ctx,
        fragsStr,
        viewW - padX - (this.font.measure(fragsStr) >> 1) - (colW >> 1) - colW,
        ry + (rowH >> 1) - (lh >> 1),
        20
      );
    }

    ctx.strokeStyle = '#bcb501';
    ctx.lineWidth = S;
    ctx.strokeRect((padX + 0.5) * S, (startY + 0.5) * S, (viewW - padX * 2) * S, maxRows * rowH * S);
  }

  // =========================================================================
  // TACTICAL AIRDROP RENDERING (Cargo Plane, Signal Flare, Parachute & Crate!)
  // =========================================================================

  private airdropAccent(kind: AirdropKind): {
    main: string;
    dark: string;
    rgb: [number, number, number];
    tag: string;
  } {
    if (kind === 'overcharge') {
      return { main: '#38bdf8', dark: '#0284c7', rgb: [56, 189, 248], tag: 'QUAD' };
    }
    if (kind === 'medic') {
      return { main: '#4ade80', dark: '#15803d', rgb: [74, 222, 128], tag: 'MEDIC' };
    }
    return { main: '#fbbf24', dark: '#b45309', rgb: [251, 191, 36], tag: 'ARSENAL' };
  }

  /**
   * Computes a consistent, high-altitude sky lane for the Airdrop Cargo Plane across ALL 15 maps
   * and ALL aspect ratios/resolutions (640x480, 800x600, 720p, 1080p, 1440p, 4K, portrait & landscape!):
   * Always flies cleanly BELOW the top HUD bar (~40-52px from screen top = ~12% down) and HIGH above roofs!
   */
  private computeAirdropSkyY(worldPlaneY: number, cg: number, viewH: number): number {
    const desiredScreenY = Math.max(38, Math.min(54, Math.round(viewH * 0.125)));
    if (cg < 0) {
      // Zoomed-out view with open sky above y=0 (maps 320..416px on 720p/1080p/1440p/4K or 640x480):
      // Keep the plane soaring HIGH in the upper sky band instead of low near the rooftops!
      return cg + desiredScreenY;
    }
    if (cg <= 48) {
      // Near top of a taller map (or Classic 3:4): keep plane cleanly visible right below the top HUD!
      return Math.max(worldPlaneY, cg + desiredScreenY);
    }
    // Deep inside a tall vertical arena (e.g. lower levels of Map 4): plane stays high up in the real sky!
    return Math.max(24, worldPlaneY);
  }

  private drawAirdropPlane(
    ctx: CanvasRenderingContext2D,
    plane: AirdropPlaneSnapshot,
    prevPlane: AirdropPlaneSnapshot | null,
    cf: number,
    cg: number,
    viewW: number,
    viewH: number,
    S: number,
    t: number,
    nowMs: number,
    smoothInterp: boolean,
    enhancedFx: boolean
  ): void {
    const px =
      smoothInterp && prevPlane && prevPlane.id === plane.id
        ? prevPlane.x + (plane.x - prevPlane.x) * t
        : plane.x;
    const bob = Math.sin(nowMs * 0.008) * 1.8;
    const baseSkyY = this.computeAirdropSkyY(plane.y, cg, viewH);
    const py = baseSkyY + bob;

    const planeW = 108;
    const planeH = 52;
    const sx = px - cf;
    const sy = py - cg;

    // Emit soft turboprop exhaust trail puffs in world space while flying overhead
    if (enhancedFx && Math.random() < 0.45 * this.fxBudget && this.particles.length < 440) {
      this.particles.push({
        x: px - plane.dir * 8,
        y: py + 4 + (Math.random() - 0.5) * 3,
        vx: -plane.dir * (0.9 + Math.random() * 0.8),
        vy: (Math.random() - 0.5) * 0.25,
        gravity: -0.004,
        size: 4.5 + Math.random() * 2.8,
        color: Math.random() < 0.6 ? '#e2e8f0' : '#94a3b8',
        life: 0.55 + Math.random() * 0.3,
        maxLife: 0.85,
        kind: 'smoke',
      });
    }

    if (sx + planeW < -20 || sx - planeW > viewW + 20 || sy + planeH < -20 || sy - planeH > viewH + 20) {
      return;
    }

    const img = this.pack.images['airdrop_plane'];
    ctx.save();
    ctx.translate(sx * S, sy * S);
    if (plane.dir === -1) ctx.scale(-1, 1);

    // Subtle open cargo-bay warm glow right before/as the crate drops!
    if (!plane.dropped && Math.abs(plane.x - plane.dropX) < 110) {
      const ac = this.airdropAccent(plane.kind);
      const bayGrad = ctx.createRadialGradient(-28 * S, 18 * S, 2 * S, -28 * S, 18 * S, 24 * S);
      bayGrad.addColorStop(0, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},0.65)`);
      bayGrad.addColorStop(1, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},0)`);
      ctx.fillStyle = bayGrad;
      ctx.beginPath();
      ctx.arc(-28 * S, 18 * S, 24 * S, 0, Math.PI * 2);
      ctx.fill();
    }

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, (-planeW * 0.5) * S, (-planeH * 0.5) * S, planeW * S, planeH * S);
    }

    // Live spinning turboprop motion-blur disc overlay right at the engine spinner!
    const propSpin = (nowMs * 0.055) % (Math.PI * 2);
    const propH = (11 + Math.abs(Math.sin(propSpin)) * 5) * S;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.42)';
    ctx.beginPath();
    ctx.ellipse(22 * S, 1 * S, 2.2 * S, propH, 0, 0, Math.PI * 2);
    ctx.fill();

    // Blinking red tail beacon & wingtip strobe light
    const blinkOn = Math.floor(nowMs / 240) % 2 === 0;
    if (blinkOn) {
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath();
      ctx.arc(-43 * S, -23 * S, 2.4 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(4 * S, 3 * S, 1.9 * S, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawAirdropWorld(
    ctx: CanvasRenderingContext2D,
    snap: GameSnapshot,
    prevSnap: GameSnapshot | null,
    cf: number,
    cg: number,
    viewW: number,
    viewH: number,
    S: number,
    t: number,
    nowMs: number,
    smoothInterp: boolean,
    enhancedFx: boolean
  ): void {
    // 1. Ground Signal Flare & Landing Zone Chevrons (active while plane approaches OR crate is descending!)
    const beacons: Array<{ x: number; y: number; kind: AirdropKind }> = [];
    if (snap.airdropPlane && !snap.airdropPlane.dropped) {
      beacons.push({ x: snap.airdropPlane.dropX, y: snap.airdropPlane.dropY, kind: snap.airdropPlane.kind });
    }
    if (snap.airdropCrates) {
      for (const cr of snap.airdropCrates) {
        if (cr.state !== 'landed') {
          beacons.push({ x: cr.x, y: cr.targetY, kind: cr.kind });
        }
      }
    }

    for (const b of beacons) {
      const ac = this.airdropAccent(b.kind);
      // Rising colored signal smoke column!
      if (enhancedFx && Math.random() < 0.38 * this.fxBudget && this.particles.length < 440) {
        this.particles.push({
          x: b.x + (Math.random() - 0.5) * 5,
          y: b.y - 4,
          vx: (Math.random() - 0.5) * 0.45 + Math.sin(nowMs * 0.004) * 0.25,
          vy: -(1.1 + Math.random() * 0.9),
          gravity: -0.012,
          size: 4.2 + Math.random() * 2.6,
          color: Math.random() < 0.72 ? ac.main : '#f8fafc',
          life: 0.75 + Math.random() * 0.4,
          maxLife: 1.15,
          kind: 'smoke',
        });
      }

      const bx = b.x - cf;
      const by = b.y - cg;
      if (bx + 36 < 0 || bx - 36 > viewW || by + 24 < 0 || by - 64 > viewH) continue;

      const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.014);
      ctx.save();
      // Vertical soft target guide beam
      const beamGrad = ctx.createLinearGradient(bx * S, (by - 58) * S, bx * S, by * S);
      beamGrad.addColorStop(0, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},0)`);
      beamGrad.addColorStop(1, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},${(0.32 * pulse).toFixed(2)})`);
      ctx.fillStyle = beamGrad;
      ctx.fillRect((bx - 13) * S, (by - 58) * S, 26 * S, 58 * S);

      // Pulsing ground target pad brackets
      ctx.strokeStyle = ac.main;
      ctx.lineWidth = Math.max(1.2, 1.3 * S);
      ctx.globalAlpha = 0.55 + 0.45 * pulse;
      ctx.beginPath();
      ctx.moveTo((bx - 16) * S, (by - 4) * S);
      ctx.lineTo((bx - 16) * S, (by - 1) * S);
      ctx.lineTo((bx - 8) * S, (by - 1) * S);
      ctx.moveTo((bx + 16) * S, (by - 4) * S);
      ctx.lineTo((bx + 16) * S, (by - 1) * S);
      ctx.lineTo((bx + 8) * S, (by - 1) * S);
      ctx.stroke();

      // Tiny glowing signal flare canister on the deck
      ctx.fillStyle = '#27272a';
      ctx.fillRect((bx - 3) * S, (by - 4) * S, 6 * S, 4 * S);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bx * S, (by - 4) * S, (2.2 + pulse * 1.1) * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Render all active Airdrop Supply Crates
    if (!snap.airdropCrates || snap.airdropCrates.length === 0) return;
    const crateImg = this.pack.images['airdrop_crate'];
    const crateW = 26;
    const crateH = 20;

    for (const cr of snap.airdropCrates) {
      // Last-3s blink before despawn when landed
      if (cr.state === 'landed' && cr.ttl <= 39 && Math.floor(nowMs / 100) % 2 === 0) continue;

      const prevCr = smoothInterp
        ? prevSnap?.airdropCrates?.find((p) => p.id === cr.id)
        : undefined;
      const cxRaw = prevCr ? prevCr.x + (cr.x - prevCr.x) * t : cr.x;
      let cyRaw = prevCr ? prevCr.y + (cr.y - prevCr.y) * t : cr.y;
      // Seamlessly align the first half of parachute descent with the high-sky cargo plane altitude on zoomed-out viewports
      // so the crate visually drops straight out of the cargo bay door at EVERY resolution (640x480 .. 4K)!
      if (cr.state === 'parachute' && cg < 0) {
        const refPlaneY = snap.airdropPlane?.y ?? -16;
        const visualPlaneY = this.computeAirdropSkyY(refPlaneY, cg, viewH);
        const startWorldY = refPlaneY + 18;
        const startVisualY = visualPlaneY + 18;
        if (startVisualY < startWorldY) {
          const span = Math.max(48, cr.targetY - startWorldY);
          const prog = Math.max(0, Math.min(1, (cyRaw - startWorldY) / span));
          const ease = 1 - Math.pow(1 - prog, 1.45);
          cyRaw = startVisualY + (cr.targetY - startVisualY) * ease;
        }
      }
      const swayPhase = prevCr ? prevCr.swayPhase + (cr.swayPhase - prevCr.swayPhase) * t : cr.swayPhase;
      const swayX = cr.state === 'parachute' ? Math.sin(swayPhase) * 6 : 0;
      const swayTilt = cr.state === 'parachute' ? Math.sin(swayPhase) * 0.14 : cr.state === 'falling' ? 0.12 : 0;

      const sx = cxRaw + swayX - cf;
      const sy = cyRaw - cg;
      if (sx + 40 < 0 || sx - 40 > viewW || sy + 20 < 0 || sy - 64 > viewH) continue;

      const ac = this.airdropAccent(cr.kind);
      const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.01);

      ctx.save();
      // Landed vertical glowing beacon & ground shadow
      if (cr.state === 'landed') {
        const beamH = 42;
        const grad = ctx.createLinearGradient(sx * S, (sy - crateH - beamH) * S, sx * S, sy * S);
        grad.addColorStop(0, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},0)`);
        grad.addColorStop(1, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},${(0.28 * pulse).toFixed(2)})`);
        ctx.fillStyle = grad;
        ctx.fillRect((sx - 13) * S, (sy - crateH - beamH) * S, 26 * S, (crateH + beamH) * S);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(sx * S, (sy + 0.5) * S, 14 * S, 3 * S, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (cr.state === 'falling') {
        // High-speed freefall danger streaks (shoot-chute crush drop!)
        ctx.strokeStyle = 'rgba(255, 110, 40, 0.72)';
        ctx.lineWidth = Math.max(1.2, 1.3 * S);
        for (const ox of [-10, 0, 10]) {
          ctx.beginPath();
          ctx.moveTo((sx + ox) * S, (sy - crateH - 4) * S);
          ctx.lineTo((sx + ox) * S, (sy - crateH - 22 - (ox === 0 ? 8 : 0)) * S);
          ctx.stroke();
        }
      }

      ctx.translate(sx * S, (sy - crateH * 0.5) * S);
      if (swayTilt !== 0) ctx.rotate(swayTilt);

      // Hand-inked Comic Military Parachute Canopy + Taut Shroud Cords!
      if (cr.state === 'parachute') {
        const canopyY = -28 * S;
        const canopyR = 20 * S;
        // Shroud cords connecting crate corners up to canopy rim
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1, 0.9 * S);
        for (const cordX of [-16, -7, 7, 16]) {
          ctx.beginPath();
          ctx.moveTo((cordX < 0 ? -9 : 9) * S, (-crateH * 0.45) * S);
          ctx.lineTo(cordX * S, canopyY);
          ctx.stroke();
        }
        // Parachute dome base fill (cream/tactical with color-coded center stripe!)
        ctx.beginPath();
        ctx.arc(0, canopyY, canopyR, Math.PI, 0, false);
        ctx.closePath();
        ctx.fillStyle = '#f1f5f9';
        ctx.fill();

        // Colored tactical center panel & rib panels
        ctx.save();
        ctx.clip();
        ctx.fillStyle = ac.main;
        ctx.fillRect(-7.5 * S, canopyY - canopyR, 15 * S, canopyR);
        ctx.fillStyle = ac.dark;
        ctx.fillRect(-canopyR, canopyY - 4 * S, canopyR * 2, 4 * S);
        // Comic rib lines
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1, 0.85 * S);
        for (const rx of [-10, -4.5, 4.5, 10]) {
          ctx.beginPath();
          ctx.moveTo(rx * S, canopyY);
          ctx.quadraticCurveTo(rx * 0.65 * S, canopyY - canopyR * 0.65, 0, canopyY - canopyR);
          ctx.stroke();
        }
        ctx.restore();

        // Bold Metal-Slug comic outline around canopy
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1.2, 1.3 * S);
        ctx.beginPath();
        ctx.arc(0, canopyY, canopyR, Math.PI, 0, false);
        ctx.closePath();
        ctx.stroke();
      }

      // Color-coded aura glow behind crate
      const halo = ctx.createRadialGradient(0, 0, 3 * S, 0, 0, 18 * S);
      halo.addColorStop(0, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},${(0.46 * pulse).toFixed(2)})`);
      halo.addColorStop(1, `rgba(${ac.rgb[0]},${ac.rgb[1]},${ac.rgb[2]},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 18 * S, 0, Math.PI * 2);
      ctx.fill();

      // Draw actual hand-inked PNG supply crate sprite!
      if (crateImg && crateImg.complete && crateImg.naturalWidth > 0) {
        ctx.drawImage(crateImg, (-crateW * 0.5) * S, (-crateH * 0.5) * S, crateW * S, crateH * S);
      } else {
        ctx.fillStyle = '#3f4f3c';
        ctx.fillRect((-crateW * 0.5) * S, (-crateH * 0.5) * S, crateW * S, crateH * S);
      }

      // Colored emblem indicator LED bar on top rim of crate so Arsenal / Quad / Medic pops instantly!
      ctx.fillStyle = ac.main;
      ctx.fillRect(-6 * S, (-crateH * 0.5 + 1.5) * S, 12 * S, 2.2 * S);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(0.8, 0.5 * S);
      ctx.strokeRect(-6 * S, (-crateH * 0.5 + 1.5) * S, 12 * S, 2.2 * S);

      // Compact HP crack bar if a player partially shot the landed crate
      if (cr.state === 'landed' && cr.hp < cr.maxHp) {
        const frac = Math.max(0, cr.hp / cr.maxHp);
        const bw = 22 * S;
        const bh = 2.6 * S;
        ctx.fillStyle = 'rgba(0,0,0,0.8)';
        ctx.fillRect(-bw * 0.5, (-crateH * 0.5 - 6) * S, bw, bh);
        ctx.fillStyle = ac.main;
        ctx.fillRect(-bw * 0.5 + 0.5 * S, (-crateH * 0.5 - 5.5) * S, (bw - S) * frac, bh - S);
      }

      ctx.restore();

      // Tiny crisp floating tag above landed crate
      if (cr.state === 'landed') {
        ctx.save();
        ctx.font = `900 ${Math.round(5.8 * S)}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(1.2, 1.1 * S);
        const ty = (sy - crateH - 4 - Math.sin(nowMs * 0.008) * 1.5) * S;
        ctx.strokeText(`★ ${ac.tag}`, sx * S, ty);
        ctx.fillStyle = ac.main;
        ctx.fillText(`★ ${ac.tag}`, sx * S, ty);
        ctx.restore();
      }
    }
  }

  private drawOffscreenAirdropIndicators(
    ctx: CanvasRenderingContext2D,
    snap: GameSnapshot,
    cf: number,
    cg: number,
    viewW: number,
    viewH: number,
    S: number,
    nowMs: number
  ): void {
    const targets: Array<{ x: number; y: number; kind: AirdropKind }> = [];
    if (snap.airdropCrates) {
      for (const cr of snap.airdropCrates) {
        targets.push({ x: cr.x, y: cr.y - 10, kind: cr.kind });
      }
    }
    if (snap.airdropPlane && !snap.airdropPlane.dropped) {
      targets.push({ x: snap.airdropPlane.dropX, y: snap.airdropPlane.dropY - 12, kind: snap.airdropPlane.kind });
    }
    if (targets.length === 0) return;

    const pulse = 0.72 + 0.28 * Math.sin(nowMs * 0.012);
    let shown = 0;
    for (const tg of targets) {
      if (shown >= 2) break;
      const sx = tg.x - cf;
      const sy = tg.y - cg;
      if (sx >= 10 && sx <= viewW - 10 && sy >= 10 && sy <= viewH - 10) continue;

      shown++;
      const ac = this.airdropAccent(tg.kind);
      const isLeft = sx < 10;
      const isRight = sx > viewW - 10;
      const ix = isLeft ? 28 : isRight ? viewW - 28 : Math.max(36, Math.min(viewW - 36, sx));
      const iy = Math.max(44, Math.min(viewH - 42, sy));

      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.translate(ix * S, iy * S);
      const label = `${isLeft ? '◀ ' : ''}★ ${ac.tag}${isRight ? ' ▶' : ''}`;
      ctx.font = `900 ${Math.round(6.6 * S)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pw = ctx.measureText(label).width + 8 * S;
      const ph = 11.5 * S;
      ctx.fillStyle = 'rgba(12, 16, 26, 0.88)';
      ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
      ctx.strokeStyle = ac.main;
      ctx.lineWidth = Math.max(1, 0.9 * S);
      ctx.strokeRect(-pw * 0.5, -ph * 0.5, pw, ph);
      ctx.fillStyle = ac.main;
      ctx.fillText(label, 0, 0.5 * S);
      ctx.restore();
    }
  }
}
