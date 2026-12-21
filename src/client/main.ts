import './style.css';
import { LevelData, loadLevelData } from '../shared/assets';
import { GameEngine } from '../shared/engine';
import {
  ARENA_NAMES,
  BOT_DIFF_NAMES,
  BotDifficulty,
  CLASSIC_H,
  CLASSIC_W,
  ChatMessage,
  DEFAULT_MATCH_CONFIG,
  GAME_TICK_MS,
  GameMode,
  GameSnapshot,
  GlobalServerEntry,
  LobbyFaction,
  MAX_PLAYERS,
  MODE_NAMES,
  MUTATOR_NAMES,
  MatchConfig,
  Mutator,
  PlayerInput,
  QUICK_TAUNT_PICKS,
  RoomState,
  RoomSummary,
  TOTAL_MODES,
  VoteState,
  AIRDROP_MODES,
  AIRDROP_MODE_NAMES,
  AirdropMode,
  WEAPON_LOADOUTS,
  WEAPON_LOADOUT_NAMES,
  WEAPON_NAMES,
  WeaponLoadout,
  getValidMapsForMode,
  isTeamMode,
} from '../shared/types';
import { ClientAssets, loadClientAssets } from './assetLoader';
import { RetroMidiAudio } from './audio';
import { MultiplayerClient } from './net';
import { LocalPredictor } from './prediction';
import { GameRenderer } from './renderer';
import { GamepadController, GamepadCombatState } from './gamepad';

type AppView = 'title' | 'sp_setup' | 'mp_lobby' | 'playing_sp' | 'playing_mp';

interface SavedProfile {
  callsign: string;
  faction: 'soldier' | 'mutant';
  hdMode: boolean;
  viewportMode: 'auto' | '16:9' | 'classic';
  cameraMode: 'centered' | 'classic';
  cameraZoom: 'close' | 'balanced' | 'wide';
  fpsCap: 60 | 30 | 13;
  smoothInterp: boolean;
  enhancedFx: boolean;
  bloodMode: 'bloody' | 'classic' | 'off';
  showRadar: boolean;
  touchPadMode: 'auto' | 'on' | 'off';
  touchScale: number;
  sfxVol: number;
  musVol: number;
  annVol: number;
  totalFrags: number;
  totalWins: number;
  bestStreak: number;
}

const STORAGE_KEY = 'tt_reborn_profile_v1';
const FPS_CAPS = [60, 30, 13] as const;
const MUTATORS: Mutator[] = ['classic', 'instagib', 'low_grav', 'vampire'];
const BOT_DIFFS: BotDifficulty[] = ['easy', 'normal', 'nightmare'];
const RESPAWN_DELAYS = [3, 5, 8, 10, 15] as const;

const RANDOM_CALLSIGNS = [
  'VIPER', 'BLITZ', 'PHANTOM', 'TITAN', 'NOVA', 'COBALT', 'FROST', 'VENOM',
  'STRIKER', 'RAPTOR', 'GHOST', 'HAVOC', 'REAPER', 'CYBER', 'RAZOR', 'APEX',
  'SHADOW', 'FALCON', 'NITRO', 'OMEGA', 'STORM', 'SCORCH', 'KRAKEN', 'VORTEX',
  'LYNX', 'COBRA', 'RONIN', 'DELTA', 'SPARK', 'FURY', 'PULSE', 'HAWK',
  'DRIFT', 'TORCH', 'SHARD', 'NEXUS', 'WOLF', 'JACKAL', 'BANDIT', 'NOMAD',
] as const;

function generateRandomCallsign(): string {
  const base = RANDOM_CALLSIGNS[Math.floor(Math.random() * RANDOM_CALLSIGNS.length)];
  const num = 10 + Math.floor(Math.random() * 90);
  return `${base}${num}`.slice(0, 14);
}

function loadProfile(): SavedProfile {
  const defaults: SavedProfile = {
    callsign: generateRandomCallsign(),
    faction: 'soldier',
    hdMode: true,
    viewportMode: 'auto',
    cameraMode: 'centered',
    cameraZoom: 'wide',
    fpsCap: 60,
    smoothInterp: true,
    enhancedFx: true,
    bloodMode: 'bloody',
    showRadar: true,
    touchPadMode: 'auto',
    touchScale: 100,
    sfxVol: 70,
    musVol: 50,
    annVol: 80,
    totalFrags: 0,
    totalWins: 0,
    bestStreak: 0,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    const merged: SavedProfile = { ...defaults, ...parsed };
    if (!merged.callsign || merged.callsign.trim().toUpperCase() === 'PLAYER') {
      merged.callsign = generateRandomCallsign();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
    }
    if (parsed.cameraZoom !== 'close' && parsed.cameraZoom !== 'balanced' && parsed.cameraZoom !== 'wide') {
      merged.cameraZoom = 'wide';
    }
    if (parsed.fpsCap !== 60 && parsed.fpsCap !== 30 && parsed.fpsCap !== 13) {
      merged.fpsCap = merged.smoothInterp ? 60 : 13;
    }
    merged.smoothInterp = merged.fpsCap > 13;
    merged.touchScale = Math.max(75, Math.min(150, Number(merged.touchScale) || 100));
    return merged;
  } catch {
    return defaults;
  }
}

const profile = loadProfile();
function saveProfile(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

// Screens
const screenBoot = document.getElementById('screen-boot')!;
const bootProgress = document.getElementById('boot-progress')!;
const screenTitle = document.getElementById('screen-title')!;
const screenSp = document.getElementById('screen-sp')!;
const screenMp = document.getElementById('screen-mp')!;
const screenOptions = document.getElementById('screen-options')!;
const screenPause = document.getElementById('screen-pause')!;
const screenPostmatch = document.getElementById('screen-postmatch')!;
const hudCornerHint = document.getElementById('hud-corner-hint')!;
const tauntPicker = document.getElementById('taunt-picker')!;
const tauntPickerGrid = document.getElementById('taunt-picker-grid')!;
const touchControls = document.getElementById('touch-controls')!;
const ingameChatBox = document.getElementById('ingame-chat-box')!;
const ingameChatMode = document.getElementById('ingame-chat-mode')!;
const ingameChatInput = document.getElementById('ingame-chat-input') as HTMLInputElement;

// Title & Career elements
const titleFxCanvas = document.getElementById('title-fx-canvas') as HTMLCanvasElement | null;
const menuBtnSp = document.getElementById('menu-btn-sp')!;
const menuBtnMp = document.getElementById('menu-btn-mp')!;
const menuBtnOptions = document.getElementById('menu-btn-options')!;
const liveOnlinePill = document.getElementById('live-online-pill');
const liveOnlineText = document.getElementById('live-online-text');
const mpLiveBadge = document.getElementById('mp-live-badge');

interface TitleParticle {
  kind: 'snow' | 'ember';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  hue: number;
}
const titleParticles: TitleParticle[] = [];
let lastTitleFxMs = 0;

function initTitleParticles(): void {
  if (titleParticles.length > 0) return;
  // 34 icy snowflakes on the left (Mutant tundra side)
  for (let i = 0; i < 34; i++) {
    titleParticles.push({
      kind: 'snow',
      x: Math.random() * 0.52,
      y: Math.random(),
      vx: 0.008 + Math.random() * 0.016,
      vy: 0.035 + Math.random() * 0.06,
      r: 1.1 + Math.random() * 2.1,
      alpha: 0.35 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      hue: 198 + Math.random() * 14,
    });
  }
  // 38 glowing fire embers on the right (Soldier burning warzone side)
  for (let i = 0; i < 38; i++) {
    titleParticles.push({
      kind: 'ember',
      x: 0.44 + Math.random() * 0.56,
      y: Math.random(),
      vx: -0.018 + Math.random() * 0.036,
      vy: -(0.045 + Math.random() * 0.085),
      r: 1.2 + Math.random() * 2.3,
      alpha: 0.45 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      hue: 18 + Math.random() * 32,
    });
  }
}

function tickTitleFx(now: number): void {
  if (!titleFxCanvas || appView !== 'title' || optionsOpen) return;
  const rect = titleFxCanvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(rect.width * dpr);
  const ch = Math.round(rect.height * dpr);
  if (titleFxCanvas.width !== cw || titleFxCanvas.height !== ch) {
    titleFxCanvas.width = cw;
    titleFxCanvas.height = ch;
  }
  const fctx = titleFxCanvas.getContext('2d');
  if (!fctx) return;
  initTitleParticles();
  const dt = lastTitleFxMs ? Math.min(0.06, (now - lastTitleFxMs) / 1000) : 0.016;
  lastTitleFxMs = now;
  const t = now * 0.001;

  fctx.clearRect(0, 0, cw, ch);
  for (const p of titleParticles) {
    if (p.kind === 'snow') {
      p.x += (p.vx + Math.sin(t * 1.4 + p.phase) * 0.012) * dt;
      p.y += p.vy * dt;
      if (p.y > 1.04) {
        p.y = -0.04;
        p.x = Math.random() * 0.5;
      }
      if (p.x > 0.56) p.x = -0.02;
      const px = p.x * cw;
      const py = p.y * ch;
      const edgeFade = Math.max(0, 1 - Math.max(0, (p.x - 0.42) / 0.14));
      const a = p.alpha * edgeFade * (0.75 + 0.25 * Math.sin(t * 2.2 + p.phase));
      fctx.fillStyle = `hsla(${p.hue}, 90%, 92%, ${a.toFixed(3)})`;
      fctx.beginPath();
      fctx.arc(px, py, p.r * dpr, 0, Math.PI * 2);
      fctx.fill();
    } else {
      p.x += (p.vx + Math.sin(t * 2.4 + p.phase) * 0.018) * dt;
      p.y += p.vy * dt;
      if (p.y < -0.05) {
        p.y = 1.04;
        p.x = 0.46 + Math.random() * 0.54;
      }
      if (p.x < 0.4) p.x = 0.98;
      if (p.x > 1.04) p.x = 0.48;
      const px = p.x * cw;
      const py = p.y * ch;
      const flicker = 0.65 + 0.35 * Math.sin(t * 8 + p.phase);
      const topFade = Math.min(1, p.y / 0.28);
      const leftFade = Math.min(1, Math.max(0, (p.x - 0.4) / 0.12));
      const a = p.alpha * flicker * topFade * leftFade;
      const rad = p.r * dpr;
      fctx.save();
      fctx.globalCompositeOperation = 'lighter';
      const grad = fctx.createRadialGradient(px, py, 0, px, py, rad * 2.8);
      grad.addColorStop(0, `hsla(${p.hue + 14}, 100%, 76%, ${a.toFixed(3)})`);
      grad.addColorStop(0.45, `hsla(${p.hue}, 100%, 54%, ${(a * 0.65).toFixed(3)})`);
      grad.addColorStop(1, `hsla(${p.hue}, 100%, 45%, 0)`);
      fctx.fillStyle = grad;
      fctx.beginPath();
      fctx.arc(px, py, rad * 2.8, 0, Math.PI * 2);
      fctx.fill();
      fctx.restore();
    }
  }
}
const statFrags = document.getElementById('stat-frags')!;
const statWins = document.getElementById('stat-wins')!;
const statStreak = document.getElementById('stat-streak')!;

// SP Setup elements
const spPickSoldier = document.getElementById('sp-pick-soldier')!;
const spPickMutant = document.getElementById('sp-pick-mutant')!;
const spValMode = document.getElementById('sp-val-mode')!;
const spValMap = document.getElementById('sp-val-map')!;
const spMapPreview = document.getElementById('sp-map-preview') as HTMLCanvasElement;
const spValPlayers = document.getElementById('sp-val-players')!;
const spRowBalance = document.getElementById('sp-row-balance')!;
const spValBalance = document.getElementById('sp-val-balance')!;
const spRowLimit = document.getElementById('sp-row-limit')!;
const spIcoLimit = document.getElementById('sp-ico-limit')!;
const spLblLimit = document.getElementById('sp-lbl-limit')!;
const spValLimit = document.getElementById('sp-val-limit')!;
const spValTime = document.getElementById('sp-val-time')!;
const spValMutator = document.getElementById('sp-val-mutator')!;
const spValPhys = document.getElementById('sp-val-phys')!;
const spValDiff = document.getElementById('sp-val-diff')!;
const spRowRespawn = document.getElementById('sp-row-respawn')!;
const spValRespawn = document.getElementById('sp-val-respawn')!;
const spRowWeapons = document.getElementById('sp-row-weapons')!;
const spValWeapons = document.getElementById('sp-val-weapons')!;
const spValAirdrops = document.getElementById('sp-val-airdrops')!;
const spIntelText = document.getElementById('sp-intel-text')!;
const spBtnBack = document.getElementById('sp-btn-back')!;
const spBtnFight = document.getElementById('sp-btn-fight')!;

// Faction Deployment Loading Splash elements
const screenDeploy = document.getElementById('screen-deploy')!;
const deployBackdrop = document.getElementById('deploy-backdrop')!;
const deployModeBadge = document.getElementById('deploy-mode-badge')!;
const deployArenaName = document.getElementById('deploy-arena-name')!;
const deployArtImg = document.getElementById('deploy-art-img') as HTMLImageElement;
const deployFactionTag = document.getElementById('deploy-faction-tag')!;
const deployMapPreview = document.getElementById('deploy-map-preview') as HTMLCanvasElement;
const deploySpecTeams = document.getElementById('deploy-spec-teams')!;
const deploySpecPhys = document.getElementById('deploy-spec-phys')!;
const deploySpecWpn = document.getElementById('deploy-spec-wpn')!;
const deploySpecMut = document.getElementById('deploy-spec-mut')!;
const deployTipText = document.getElementById('deploy-tip-text')!;
const deployStatus = document.getElementById('deploy-status')!;
const deployHint = document.getElementById('deploy-hint')!;
const deployBarFill = document.getElementById('deploy-bar-fill')!;
const deployBarPct = document.getElementById('deploy-bar-pct')!;
const gpToast = document.getElementById('gp-toast')!;

const DEPLOY_TIPS = [
  'DOUBLE-JUMP IN ENHANCED PHYSICS TO DODGE ROCKETS AND CLAIM HIGH GROUND.',
  'HOLD DOWN + JUMP TO DROP QUICKLY THROUGH ELEVATED PLATFORMS.',
  'PRESS F IN COMBAT TO DROP A COMIC TAUNT BUBBLE ABOVE YOUR FIGHTER.',
  'SPAWN PROTECTION LASTS 6S WHILE STILL AND DROPS IMMEDIATELY WHEN YOU FIRE.',
  'USE Q / E, NUMBER KEYS 1-6, OR MOUSE WHEEL TO SWAP WEAPONS INSTANTLY.',
  'PICK UP QUAD DAMAGE FOR MASSIVE EXPLOSIVE MULTI-KILL STREAKS.',
] as const;

// MP Lobby elements
const mpLed = document.getElementById('mp-led')!;
const mpName = document.getElementById('mp-name') as HTMLInputElement;
const mpServerUrl = document.getElementById('mp-server-url') as HTMLInputElement;
const btnMpConnect = document.getElementById('btn-mp-connect')!;
const mpLanStrip = document.getElementById('mp-lan-strip')!;
const mpErrStrip = document.getElementById('mp-err-strip')!;
const mpBrowserView = document.getElementById('mp-browser-view')!;
const mpBrowserActions = document.getElementById('mp-browser-actions')!;
const mpRoomView = document.getElementById('mp-room-view')!;
const mpRoomName = document.getElementById('mp-room-name') as HTMLInputElement;
const mpRoomPass = document.getElementById('mp-room-pass') as HTMLInputElement;
const mpValMode = document.getElementById('mp-val-mode')!;
const mpValMap = document.getElementById('mp-val-map')!;
const mpMapPreview = document.getElementById('mp-map-preview') as HTMLCanvasElement;
const mpValPlayers = document.getElementById('mp-val-players')!;
const mpRowBalance = document.getElementById('mp-row-balance')!;
const mpValBalance = document.getElementById('mp-val-balance')!;
const mpValFaction = document.getElementById('mp-val-faction')!;
const mpValMutator = document.getElementById('mp-val-mutator')!;
const mpRowWeapons = document.getElementById('mp-row-weapons')!;
const mpValWeapons = document.getElementById('mp-val-weapons')!;
const mpValAirdrops = document.getElementById('mp-val-airdrops')!;
const mpValPhys = document.getElementById('mp-val-phys')!;
const mpRowRespawn = document.getElementById('mp-row-respawn')!;
const mpValRespawn = document.getElementById('mp-val-respawn')!;
const mpValBots = document.getElementById('mp-val-bots')!;
const btnCreateRoom = document.getElementById('btn-create-room')!;
const btnHostP2P = document.getElementById('btn-host-p2p')!;
const mpTabArenas = document.getElementById('mp-tab-arenas')!;
const mpTabGlobal = document.getElementById('mp-tab-global')!;
const mpTabP2P = document.getElementById('mp-tab-p2p')!;
const mpPanelArenas = document.getElementById('mp-panel-arenas')!;
const mpPanelGlobal = document.getElementById('mp-panel-global')!;
const mpPanelP2P = document.getElementById('mp-panel-p2p')!;
const btnRefreshRooms = document.getElementById('btn-refresh-rooms')!;
const mpJoinCode = document.getElementById('mp-join-code') as HTMLInputElement;
const mpJoinPass = document.getElementById('mp-join-pass') as HTMLInputElement;
const btnJoinCode = document.getElementById('btn-join-code')!;
const mpRoomList = document.getElementById('mp-room-list')!;
const mpMasterUrl = document.getElementById('mp-master-url') as HTMLInputElement;
const btnScanGlobal = document.getElementById('btn-scan-global')!;
const mpGlobalList = document.getElementById('mp-global-list')!;
const mpP2PCode = document.getElementById('mp-p2p-code') as HTMLInputElement;
const mpP2PPass = document.getElementById('mp-p2p-pass') as HTMLInputElement;
const btnJoinP2P = document.getElementById('btn-join-p2p')!;
const mpP2PStatus = document.getElementById('mp-p2p-status')!;
const mpBtnBack = document.getElementById('mp-btn-back')!;

const rmTitle = document.getElementById('rm-title')!;
const rmMeta = document.getElementById('rm-meta')!;
const rmCodeLbl = document.getElementById('rm-code-lbl')!;
const rmCode = document.getElementById('rm-code')!;
const btnToggleLock = document.getElementById('btn-toggle-lock')!;
const btnCopyInvite = document.getElementById('btn-copy-invite')!;
const btnAutoBalance = document.getElementById('btn-auto-balance')!;
const rmPlayers = document.getElementById('rm-players')!;
const rmChatLog = document.getElementById('rm-chat-log')!;
const rmChatInput = document.getElementById('rm-chat-input') as HTMLInputElement;
const rmChatSend = document.getElementById('rm-chat-send')!;
const rmHostControls = document.getElementById('rm-host-controls')!;
const rmValMode = document.getElementById('rm-val-mode')!;
const rmValMutator = document.getElementById('rm-val-mutator')!;
const rmRowWeapons = document.getElementById('rm-row-weapons')!;
const rmValWeapons = document.getElementById('rm-val-weapons')!;
const rmValAirdrops = document.getElementById('rm-val-airdrops')!;
const rmValPhys = document.getElementById('rm-val-phys')!;
const rmValMap = document.getElementById('rm-val-map')!;
const rmValPlayers = document.getElementById('rm-val-players')!;
const rmRowBalance = document.getElementById('rm-row-balance')!;
const rmValBalance = document.getElementById('rm-val-balance')!;
const rmRowLimit = document.getElementById('rm-row-limit')!;
const rmValLimit = document.getElementById('rm-val-limit')!;
const rmRowDiff = document.getElementById('rm-row-diff')!;
const rmValDiff = document.getElementById('rm-val-diff')!;
const rmRowRespawn = document.getElementById('rm-row-respawn')!;
const rmValRespawn = document.getElementById('rm-val-respawn')!;
const rmValBots = document.getElementById('rm-val-bots')!;
const btnRmSoldier = document.getElementById('btn-rm-soldier')!;
const btnRmMutant = document.getElementById('btn-rm-mutant')!;
const btnRmSpectator = document.getElementById('btn-rm-spectator')!;
const btnLeaveRoom = document.getElementById('btn-leave-room')!;
const rmReadySummary = document.getElementById('rm-ready-summary')!;
const btnMpReady = document.getElementById('btn-mp-ready')!;
const btnMpStart = document.getElementById('btn-mp-start')!;

// Interactive Spectate & Respawn Bar
const spectateBar = document.getElementById('spectate-bar')!;
const specTimerWrap = document.getElementById('spec-timer-wrap')!;
const specStatus = document.getElementById('spec-status')!;
const specTimerVal = document.getElementById('spec-timer-val')!;
const specTimerFill = document.getElementById('spec-timer-fill')!;
const specTargetName = document.getElementById('spec-target-name')!;
const specBtnPrev = document.getElementById('spec-btn-prev')!;
const specBtnNext = document.getElementById('spec-btn-next')!;
const specBtnSkip = document.getElementById('spec-btn-skip')!;

// Redesigned HD Industrial Comic Scoreboard
const screenScoreboard = document.getElementById('screen-scoreboard')!;
const sbMode = document.getElementById('sb-mode')!;
const sbArena = document.getElementById('sb-arena')!;
const sbClock = document.getElementById('sb-clock')!;
const sbTeamBar = document.getElementById('sb-team-bar')!;
const sbScoreS = document.getElementById('sb-score-s')!;
const sbScoreM = document.getElementById('sb-score-m')!;
const sbBody = document.getElementById('sb-body')!;
const sbFooter = document.getElementById('sb-footer')!;
const sbBtnBack = document.getElementById('sb-btn-back')!;
const sbBtnResume = document.getElementById('sb-btn-resume')!;
const sbBtnClose = document.getElementById('sb-btn-close')!;

let scoreboardFromPause = false;
let tauntPickerOpen = false;
let lastScoreboardRenderMs = 0;

// Post-match elements
const pmHeadline = document.getElementById('pm-headline')!;
const pmTimer = document.getElementById('pm-timer')!;
const pmTeamBar = document.getElementById('pm-team-bar')!;
const pmScoreS = document.getElementById('pm-score-s')!;
const pmScoreM = document.getElementById('pm-score-m')!;
const pmMvpImg = document.getElementById('pm-mvp-img') as HTMLImageElement;
const pmMvpName = document.getElementById('pm-mvp-name')!;
const pmMvpStats = document.getElementById('pm-mvp-stats')!;
const pmBoard = document.getElementById('pm-board')!;
const pmVoteSection = document.getElementById('pm-vote-section')!;
const pmVoteCards = document.getElementById('pm-vote-cards')!;
const pmSpActions = document.getElementById('pm-sp-actions')!;
const pmBtnExit = document.getElementById('pm-btn-exit')!;
const pmBtnRematch = document.getElementById('pm-btn-rematch')!;
const pmBtnNext = document.getElementById('pm-btn-next')!;

// Options elements
const optValHd = document.getElementById('opt-val-hd')!;
const optValWide = document.getElementById('opt-val-wide')!;
const optValCam = document.getElementById('opt-val-cam')!;
const optValZoom = document.getElementById('opt-val-zoom')!;
const optValFps = document.getElementById('opt-val-fps')!;
const optValFx = document.getElementById('opt-val-fx')!;
const optValBlood = document.getElementById('opt-val-blood')!;
const optValRadar = document.getElementById('opt-val-radar')!;
const optValTouch = document.getElementById('opt-val-touch')!;
const optTouchSize = document.getElementById('opt-touch-size') as HTMLInputElement;
const optValTouchSize = document.getElementById('opt-val-touch-size')!;
const optSfxVol = document.getElementById('opt-sfx-vol') as HTMLInputElement;
const optValSfx = document.getElementById('opt-val-sfx')!;
const optMusVol = document.getElementById('opt-mus-vol') as HTMLInputElement;
const optValMus = document.getElementById('opt-val-mus')!;
const optAnnVol = document.getElementById('opt-ann-vol') as HTMLInputElement;
const optValAnn = document.getElementById('opt-val-ann')!;
const optBtnFs = document.getElementById('opt-btn-fs')!;
const optBtnClose = document.getElementById('opt-btn-close')!;

// Pause elements
const btnHudPause = document.getElementById('btn-hud-pause')!;
const pauseResume = document.getElementById('pause-resume')!;
const pauseScores = document.getElementById('pause-scores')!;
const pauseRestart = document.getElementById('pause-restart')!;
const pauseSound = document.getElementById('pause-sound')!;
const pauseOptions = document.getElementById('pause-options')!;
const pauseExit = document.getElementById('pause-exit')!;
const pauseLampOk = document.getElementById('pause-lamp-ok')!;
const pauseLampCancel = document.getElementById('pause-lamp-cancel')!;

let deploySplashActive = false;
let deploySplashReady = false;
let deploySplashRaf = 0;
let gpToastTimer = 0;
let gpScoresHeld = false;
let lastGpState: GamepadCombatState = {
  connected: false,
  left: false,
  right: false,
  down: false,
  jump: false,
  fire: false,
  scores: false,
  switchPressed: false,
  grenadePressed: false,
  pausePressed: false,
  tauntPressed: false,
  spectateDir: 0,
  anyConfirmPressed: false,
};
const gamepad = new GamepadController();

// Mobile Landscape & Industrial Touch Elements
const rotateHint = document.getElementById('rotate-hint')!;
const btnGoLandscape = document.getElementById('btn-go-landscape')!;
const btnDismissRotate = document.getElementById('btn-dismiss-rotate')!;
const touchLeftCluster = document.getElementById('touch-left-cluster')!;
const touchDpadZone = document.getElementById('touch-dpad-zone')!;
const tPadUp = touchLeftCluster.querySelector<HTMLElement>('.t-jump-pad')!;
const tPadLeft = touchDpadZone.querySelector<HTMLElement>('.t-left')!;
const tPadRight = touchDpadZone.querySelector<HTMLElement>('.t-right')!;
const tPadDown = touchLeftCluster.querySelector<HTMLElement>('.t-down')!;
const tBtnPause = document.getElementById('t-btn-pause')!;
const tBtnScores = document.getElementById('t-btn-scores')!;
const tBtnTaunt = document.getElementById('t-btn-taunt')!;
const tBtnChat = document.getElementById('t-btn-chat')!;
const tBtnFs = document.getElementById('t-btn-fs')!;

let rotateHintDismissed = false;
let lastTouchEventMs = 0;

// Core instances
let assets!: ClientAssets;
let renderer!: GameRenderer;
let audio!: RetroMidiAudio;
let net!: MultiplayerClient;
let predictor!: LocalPredictor;

let appView: AppView = 'title';
let paused = false;
let optionsOpen = false;
let chatOpen = false;
let chatTeamMode = false;
let postMatchShown = false;
let pendingInviteCode: string | null = null;

let spEngine: GameEngine | null = null;
let activeLevel: LevelData | null = null;
let currSnap: GameSnapshot | null = null;
let prevSnap: GameSnapshot | null = null;
let lastSnapTime = performance.now();
let mySlot = 0;
let spectateSlot = -1;
let lastAnnouncedId = 0;
let lastLocalWeapon = -1;
let lastLocalAlive = 0;
let lastCountdownPhase = -99;
let nextZombieGrowlMs = 0;
// Instant 0ms MP weapon-swap & edge-boost state (eliminates 0-75ms wait on LAN & 100ms feel lag on internet!)
let mpPredictedWeapon: number | null = null;
let mpPredictedWeaponUntil = 0;
let mpLastEdgeMask = 0;
let mpLastEdgeSendMs = 0;
let mpLastLocalPredFireMs = 0;
let mpLocalFireCooldownUntil = 0;
const MP_WPN_COOLDOWN_MS = [165, 160, 580, 860, 245, 1020] as const;

let chatHistory: ChatMessage[] = [];
let currentRoom: RoomState | null = null;

let showScoreboard = false;
let bgTheme: 0 | 1 | 2 | 3 = 0;
let tileTheme: 0 | 1 | 2 | 3 = 0;

// Mouse state
let mouseFire = false;
let mouseJump = false;
let mouseGrenade = false;

const SP_STORAGE_KEY = 'tt_reborn_sp_v1';
const MP_STORAGE_KEY = 'tt_reborn_mp_v1';

// Setup state (SP — persisted across sessions!)
const spState = (() => {
  const def = {
    faction: profile.faction as 'soldier' | 'mutant',
    mode: 0 as GameMode,
    mapIndex: 0,
    players: 6,
    soldierCount: 3,
    limit: 15,
    timeMin: 5,
    mutator: 'classic' as Mutator,
    enhancedPhysics: true,
    botDifficulty: 'normal' as BotDifficulty,
    respawnDelaySec: 10,
    weaponLoadout: 'all' as WeaponLoadout,
    airdrops: 'normal' as AirdropMode,
    gunKillsPerTier: 3,
  };
  try {
    const raw = localStorage.getItem(SP_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        ...def,
        faction: p.faction === 'mutant' ? 'mutant' : 'soldier',
        mode: Number.isInteger(p.mode) && p.mode >= 0 && p.mode < TOTAL_MODES ? (p.mode as GameMode) : def.mode,
        mapIndex: Number.isInteger(p.mapIndex) && p.mapIndex >= 0 && p.mapIndex < ARENA_NAMES.length ? p.mapIndex : def.mapIndex,
        players: Number.isInteger(p.players) ? Math.max(2, Math.min(MAX_PLAYERS, p.players)) : def.players,
        soldierCount: Number.isInteger(p.soldierCount) ? p.soldierCount : def.soldierCount,
        limit: Number.isInteger(p.limit) ? Math.max(5, Math.min(100, p.limit)) : def.limit,
        timeMin: Number.isInteger(p.timeMin) ? Math.max(1, Math.min(30, p.timeMin)) : def.timeMin,
        mutator: MUTATORS.includes(p.mutator) ? (p.mutator as Mutator) : def.mutator,
        enhancedPhysics: typeof p.enhancedPhysics === 'boolean' ? p.enhancedPhysics : def.enhancedPhysics,
        botDifficulty: BOT_DIFFS.includes(p.botDifficulty) ? (p.botDifficulty as BotDifficulty) : def.botDifficulty,
        respawnDelaySec: Number.isInteger(p.respawnDelaySec) ? p.respawnDelaySec : def.respawnDelaySec,
        weaponLoadout: WEAPON_LOADOUTS.includes(p.weaponLoadout) ? (p.weaponLoadout as WeaponLoadout) : def.weaponLoadout,
        airdrops: AIRDROP_MODES.includes(p.airdrops) ? (p.airdrops as AirdropMode) : def.airdrops,
        gunKillsPerTier: Number.isInteger(p.gunKillsPerTier) ? Math.max(2, Math.min(6, p.gunKillsPerTier)) : def.gunKillsPerTier,
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return def;
})();

function saveSpState(): void {
  try {
    localStorage.setItem(SP_STORAGE_KEY, JSON.stringify(spState));
  } catch {
    // ignore storage quota
  }
}

// Host creation state (MP — persisted across sessions!)
const mpHostState = (() => {
  const def = {
    mode: 0 as GameMode,
    mapIndex: 0,
    players: 6,
    soldierCount: 3,
    faction: profile.faction as LobbyFaction,
    mutator: 'classic' as Mutator,
    weaponLoadout: 'all' as WeaponLoadout,
    airdrops: 'normal' as AirdropMode,
    enhancedPhysics: true,
    respawnDelaySec: 10,
    fillBots: true,
  };
  try {
    const raw = localStorage.getItem(MP_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        ...def,
        mode: Number.isInteger(p.mode) && p.mode >= 0 && p.mode < TOTAL_MODES ? (p.mode as GameMode) : def.mode,
        mapIndex: Number.isInteger(p.mapIndex) && p.mapIndex >= 0 && p.mapIndex < ARENA_NAMES.length ? p.mapIndex : def.mapIndex,
        players: Number.isInteger(p.players) ? Math.max(2, Math.min(MAX_PLAYERS, p.players)) : def.players,
        soldierCount: Number.isInteger(p.soldierCount) ? p.soldierCount : def.soldierCount,
        faction: p.faction === 'mutant' || p.faction === 'spectator' ? (p.faction as LobbyFaction) : 'soldier',
        mutator: MUTATORS.includes(p.mutator) ? (p.mutator as Mutator) : def.mutator,
        weaponLoadout: WEAPON_LOADOUTS.includes(p.weaponLoadout) ? (p.weaponLoadout as WeaponLoadout) : def.weaponLoadout,
        airdrops: AIRDROP_MODES.includes(p.airdrops) ? (p.airdrops as AirdropMode) : def.airdrops,
        enhancedPhysics: typeof p.enhancedPhysics === 'boolean' ? p.enhancedPhysics : def.enhancedPhysics,
        respawnDelaySec: Number.isInteger(p.respawnDelaySec) ? p.respawnDelaySec : def.respawnDelaySec,
        fillBots: typeof p.fillBots === 'boolean' ? p.fillBots : def.fillBots,
      };
    }
  } catch {
    // ignore
  }
  return def;
})();

function saveMpHostState(): void {
  try {
    localStorage.setItem(MP_STORAGE_KEY, JSON.stringify(mpHostState));
  } catch {
    // ignore
  }
}

// Inputs
const keysDown = new Set<string>();
const touchDown = new Set<string>();
let queuedWeaponSelect: number | undefined = undefined;
let switchWeaponPulse = false;
let switchWeaponDir: -1 | 1 = 1;
let grenadePulse = false;
let jumpPulse = false;
let downPulse = false;
let firePulse = false;

// Teeworlds-grade adaptive Snapshot Interpolation Buffer for remote players & bots (absorbs Wi-Fi & online jitter!)
interface TimedSnapshot {
  snap: GameSnapshot;
  recvMs: number;
}
let mpSnapBuffer: TimedSnapshot[] = [];
let mpLastSnapRecvMs = 0;
let mpJitterMs = 8;

// Cache parsed LevelData for instant preview thumbnails
const previewLevelCache = new Map<number, LevelData>();
function getPreviewLevel(mapIndex: number): LevelData {
  let lv = previewLevelCache.get(mapIndex);
  if (!lv) {
    lv = loadLevelData(assets.data, mapIndex, 0);
    previewLevelCache.set(mapIndex, lv);
  }
  return lv;
}

function arenaLabel(idx: number): string {
  const base = ARENA_NAMES[idx] ?? `ARENA ${idx + 1}`;
  return `${idx + 1}. ${base}`;
}

function syncCareerUi(): void {
  statFrags.textContent = String(profile.totalFrags);
  statWins.textContent = String(profile.totalWins);
  statStreak.textContent = String(profile.bestStreak);
}

const DESKTOP_ZOOM_H: Record<'close' | 'balanced' | 'wide', number> = {
  close: 296,
  balanced: 356,
  wide: 420,
};
const MOBILE_ZOOM_H: Record<'close' | 'balanced' | 'wide', number> = {
  close: 244,
  balanced: 288,
  wide: 336,
};

function isPortraitTouchDock(): boolean {
  return (
    document.body.classList.contains('portrait-touch-dock') &&
    window.innerHeight > window.innerWidth &&
    window.innerWidth <= 720
  );
}

function getAdaptiveViewH(): number {
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  const z = profile.cameraZoom === 'close' || profile.cameraZoom === 'balanced' ? profile.cameraZoom : 'wide';
  return shortSide <= 500 ? MOBILE_ZOOM_H[z] : DESKTOP_ZOOM_H[z];
}

function getLogicalSize(): { w: number; h: number } {
  const viewH = getAdaptiveViewH();
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  const minW = shortSide <= 500 ? 240 : 316;
  const effH = isPortraitTouchDock() ? Math.max(240, window.innerHeight - 246) : Math.max(1, window.innerHeight);
  const aspect = window.innerWidth / effH;

  // Multiplayer FAIR-PLAY ZOOM LOCK: WIDE (default) caps at exact 746px horizontal sightline; players can also zoom in (BALANCED / CLOSE)!
  if (appView === 'playing_mp') {
    const rawW = Math.round((viewH * aspect) / 2) * 2;
    const lockedW = Math.max(minW, Math.min(746, rawW));
    return { w: lockedW, h: viewH };
  }
  if (profile.viewportMode === 'classic') {
    return { w: CLASSIC_W, h: CLASSIC_H };
  }
  if (profile.viewportMode === '16:9') {
    const w169 = Math.round((viewH * (16 / 9)) / 2) * 2;
    return { w: w169, h: viewH };
  }
  // 'auto' = FULLSCREEN FIT: fills PC 16:9, Tablet, Portrait Dock & 20:9 Phone edge-to-edge with zero black bars!
  const rawW = Math.round((viewH * aspect) / 2) * 2;
  const maxW = shortSide <= 500 ? 768 : 780;
  const clampedW = Math.max(minW, Math.min(maxW, rawW));
  return { w: clampedW, h: viewH };
}

function syncHudPausePosition(): void {
  if (!assets) return;
  const hs = assets.data.hudSprites;
  const armorBoxW = ((hs[1]?.w ?? 9) + 1) * 3 + 8;
  const armorEndLogicalX = (hs[18]?.w ?? 16) - 1 + armorBoxW;
  const armorHLogical = Math.max(hs[18]?.h ?? 18, (hs[1]?.h ?? 12) + 6);
  const { w: logW, h: logH } = getLogicalSize();
  const wrap = hudCornerHint.parentElement;
  if (!wrap) return;
  const wrapRect = wrap.getBoundingClientRect();
  const canRect = canvas.getBoundingClientRect();
  if (canRect.width <= 0 || canRect.height <= 0) return;

  // Exact painted arena sub-rect inside object-fit: contain canvas (works identically in Portrait, Landscape, 16:9, Classic & 4K!)
  const scale = Math.min(canRect.width / Math.max(1, logW), canRect.height / Math.max(1, logH));
  const paintW = logW * scale;
  const paintH = logH * scale;
  const paintLeft = canRect.left - wrapRect.left + (canRect.width - paintW) * 0.5;
  const paintTop = canRect.top - wrapRect.top + (canRect.height - paintH) * 0.5;

  const btnSize = Math.max(22, Math.min(44, Math.round(armorHLogical * scale)));
  const gap = Math.max(4, Math.round(4 * scale));
  const leftPx = Math.round(paintLeft + armorEndLogicalX * scale + gap);
  const topPx = Math.round(paintTop);

  hudCornerHint.style.left = `${leftPx}px`;
  hudCornerHint.style.top = `${topPx}px`;
  btnHudPause.style.width = `${btnSize}px`;
  btnHudPause.style.height = `${btnSize}px`;

  // Anchor Top Spectate Bar cleanly below the painted top HUD (Timer + Mode Badge = ~28 logical px)
  // so it NEVER occludes Pause, Timer, Score, Rank, or Mode Badge on Portrait, Landscape, Classic, or 16:9!
  const specTopPx = Math.round(paintTop + 29 * scale);
  spectateBar.style.top = `${specTopPx}px`;
  spectateBar.style.maxWidth = `${Math.max(220, Math.min(410, Math.round(paintW * 0.92)))}px`;
}

function getActiveQuickTaunts(): string[] {
  const list: string[] = [...QUICK_TAUNT_PICKS];
  if (currSnap?.mode === 3) {
    list[7] = 'DEFEND THE FLAG!';
  }
  return list;
}

function sendPlayerTaunt(text?: string): void {
  if (appView === 'playing_sp' && spEngine) spEngine.triggerTaunt(mySlot, text);
  else if (appView === 'playing_mp') net.sendTaunt(text);
}

function setTauntPickerOpen(open: boolean): void {
  tauntPickerOpen = open;
  tauntPicker.classList.toggle('hidden', !open);
  if (!open) return;
  const list = getActiveQuickTaunts();
  tauntPickerGrid.innerHTML = '';
  list.forEach((line, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'taunt-pick-btn';
    btn.innerHTML = `<span class="taunt-pick-num">${idx + 1}</span><span>${line}</span>`;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      audio?.unlock();
      audio?.playUiClick();
      sendPlayerTaunt(line);
      setTauntPickerOpen(false);
    });
    tauntPickerGrid.appendChild(btn);
  });
}

function getRenderScale(logW: number, logH: number): number {
  if (!profile.hdMode) return 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pxW = Math.max(640, window.innerWidth * dpr);
  const pxH = Math.max(360, window.innerHeight * dpr);
  const needed = Math.max(pxW / Math.max(1, logW), pxH / Math.max(1, logH));
  // Quantize to 0.25 steps between 2.0x and 4.0x: matches native display pixels 1:1 with zero visual loss
  // while cutting fill-rate 2x-3x on 768p/1080p laptops!
  return Math.min(4, Math.max(2, Math.ceil(needed * 4) / 4));
}

function updateCanvasSize(): void {
  const { w, h } = getLogicalSize();
  const scale = getRenderScale(w, h);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.classList.toggle('pixelated', !profile.hdMode);
  syncOptionsUi();
  requestAnimationFrame(() => syncHudPausePosition());
}

function applyAudioVolumes(): void {
  if (!audio) return;
  audio.updateVolumes(profile.sfxVol / 100, profile.musVol / 100, profile.annVol / 100);
}

function syncOptionsUi(): void {
  optValHd.textContent = profile.hdMode ? 'HD REMASTER' : 'CLASSIC PIXEL';
  optValWide.textContent =
    profile.viewportMode === 'auto'
      ? 'FULLSCREEN FIT'
      : profile.viewportMode === '16:9'
        ? '16:9 FULL HD'
        : 'CLASSIC 3:4';
  optValCam.textContent = profile.cameraMode === 'classic' ? 'CLASSIC (2008)' : 'CENTERED (PRO)';
  optValZoom.textContent =
    profile.cameraZoom === 'close'
      ? 'CLOSE (ACTION)'
      : profile.cameraZoom === 'balanced'
        ? 'BALANCED'
        : 'WIDE (DEFAULT)';
  optValFps.textContent =
    profile.fpsCap === 60
      ? 'SMOOTH 60 FPS'
      : profile.fpsCap === 30
        ? 'BALANCED 30 FPS'
        : 'CLASSIC 13 FPS';
  optValFx.textContent = profile.enhancedFx ? 'ON' : 'OFF';
  optValBlood.textContent =
    profile.bloodMode === 'bloody' ? 'BLOODY (MAX)' : profile.bloodMode === 'classic' ? 'STANDARD' : 'OFF';
  optValRadar.textContent = profile.showRadar ? 'ON' : 'OFF';
  optValTouch.textContent =
    profile.touchPadMode === 'on' ? 'ALWAYS ON' : profile.touchPadMode === 'off' ? 'OFF' : 'AUTO';
  optTouchSize.value = String(profile.touchScale);
  optValTouchSize.textContent = `${profile.touchScale}%`;
  optSfxVol.value = String(profile.sfxVol);
  optValSfx.textContent = `${profile.sfxVol}%`;
  optMusVol.value = String(profile.musVol);
  optValMus.textContent = `${profile.musVol}%`;
  optAnnVol.value = String(profile.annVol);
  optValAnn.textContent = `${profile.annVol}%`;
}

function getValidMutatorsForMode(mode: GameMode): readonly Mutator[] {
  // Gun Game (6) & Infection (10) rely on fixed weapon/chainsaw balance, so Instagib conflicts!
  return mode === 6 || mode === 10 ? (['classic', 'low_grav', 'vampire'] as const) : MUTATORS;
}

function syncSpUi(): void {
  spPickSoldier.classList.toggle('selected', spState.faction === 'soldier');
  spPickMutant.classList.toggle('selected', spState.faction === 'mutant');
  const validMaps = getValidMapsForMode(spState.mode);
  if (!validMaps.includes(spState.mapIndex)) spState.mapIndex = validMaps[0];
  const validMuts = getValidMutatorsForMode(spState.mode);
  if (!validMuts.includes(spState.mutator)) spState.mutator = 'classic';

  const isLms = spState.mode === 4 || spState.mode === 5;
  const isGunGame = spState.mode === 6;
  const isInfection = spState.mode === 10;
  const isInstagib = spState.mutator === 'instagib';

  spValMode.textContent = MODE_NAMES[spState.mode].en.toUpperCase();
  spValMap.textContent = arenaLabel(spState.mapIndex);
  spValPlayers.textContent = String(spState.players);
  spState.soldierCount = Math.max(1, Math.min(spState.players - 1, spState.soldierCount));
  spRowBalance.classList.toggle('hidden', !isTeamMode(spState.mode));
  spValBalance.textContent = `${spState.soldierCount}S VS ${spState.players - spState.soldierCount}M`;

  // Context-aware setting visibility (zero contradictions!)
  spRowLimit.classList.toggle('hidden', false);
  spRowRespawn.classList.toggle('hidden', isLms || isInfection);
  spRowWeapons.classList.toggle('hidden', isGunGame || isInfection || isInstagib);

  spLblLimit.textContent = isGunGame
    ? 'KILLS / TIER'
    : spState.mode === 2
      ? 'DEATH LIMIT'
      : spState.mode === 3
        ? 'FLAG LIMIT'
        : isLms || isInfection
          ? 'ROUNDS'
          : spState.mode === 7 || spState.mode === 8
            ? 'HILL SCORE'
            : 'FRAG LIMIT';
  spValLimit.textContent = isGunGame
    ? `${spState.gunKillsPerTier} (${spState.gunKillsPerTier * 5 + 1} TOTAL)`
    : spState.limit === 0
      ? 'TIME ONLY'
      : String(spState.limit);
  spIcoLimit.className =
    spState.mode === 3
      ? 'tt-ico ico-flag'
      : spState.mode === 2
        ? 'tt-ico ico-skull'
        : 'tt-ico ico-frags';
  spValTime.textContent = `${spState.timeMin} MIN`;
  spValMutator.textContent = MUTATOR_NAMES[spState.mutator];
  spValPhys.textContent = spState.enhancedPhysics ? 'ENHANCED' : 'CLASSIC';
  spValDiff.textContent = BOT_DIFF_NAMES[spState.botDifficulty];
  spValRespawn.textContent = `${spState.respawnDelaySec} SEC`;
  spValWeapons.textContent = WEAPON_LOADOUT_NAMES[spState.weaponLoadout];
  spValAirdrops.textContent = AIRDROP_MODE_NAMES[spState.airdrops];

  if (renderer && assets) {
    renderer.renderArenaPreview(spMapPreview, getPreviewLevel(spState.mapIndex), spState.mapIndex);
  }
  updateSpIntel(lastFocusedSpStep);
  saveSpState();
}

const MODE_INTEL: Record<GameMode, string> = {
  0: 'DEATHMATCH (FFA): EVERY FIGHTER FOR THEMSELVES. FIRST TO HIT THE FRAG LIMIT WINS!',
  1: 'TEAM DEATHMATCH: SOLDIERS VS. MUTANTS SQUAD WARFARE. HIGHEST TEAM SCORE WINS!',
  2: 'SURVIVAL: STAY ALIVE! THE FIGHTER WITH THE FEWEST DEATHS AT MATCH END WINS.',
  3: 'CAPTURE THE FLAG: STEAL THE ENEMY FLAG AND RETURN IT TO YOUR BASE TO SCORE!',
  4: 'LAST MAN STANDING: ONE LIFE PER ROUND. OUTLAST EVERY OPPONENT TO WIN THE ROUND!',
  5: 'TEAM LMS: SOLDIERS VS. MUTANTS ELIMINATION ROUNDS — LAST SQUAD STANDING SCORES!',
  6: 'GUN GAME (ARMS RACE): MG → SHOTGUN → PLASMA → ROCKET → RAILGUN → GOLDEN CHAINSAW (1 KILL TO WIN)! KILLING THE LEADER DROPS THEM 1 STEP.',
  7: 'KING OF THE HILL (FFA): HOLD THE GLOWING CAPTURE ZONE TO RACK UP HILL POINTS!',
  8: 'TEAM KOTH: DEFEND THE ROTATING HOLOGRAPHIC HILL ZONE WITH YOUR SQUAD TO SCORE!',
  9: 'JUGGERNAUT: ONE GOLDEN BOSS (280 HP + ARMOR) VS. EVERYONE! SLAY THE BOSS TO BECOME THE NEXT JUGGERNAUT.',
  10: 'INFECTION: 10S COUNTDOWN, THEN 1-2 ALPHA MUTANTS EMERGE! MUTANT HITS CAUSE TOXIC BLEED (CURE WITH MEDKIT). FALLEN HUMANS JOIN THE HORDE!',
};

const MUTATOR_INTEL: Record<Mutator, string> = {
  classic: 'CLASSIC MUTATOR: STANDARD BALANCED ARENA COMBAT, HEALTH & ARMOR RULES.',
  instagib: 'INSTAGIB: ONE-SHOT RAILGUNS ONLY! ZERO PICKUPS — PURE AIM & MOVEMENT SKILL.',
  low_grav: 'LOW GRAVITY: MOON-STYLE HIGH JUMPS & EXTENDED MID-AIR AERIAL DUELS!',
  vampire: 'VAMPIRE: EVERY KILL DRAINS +30 HP BACK INTO YOUR HEALTH BAR TO KEEP STREAKS ALIVE!',
};

const WEAPON_LOADOUT_INTEL: Record<WeaponLoadout, string> = {
  all: 'ALL (ARENA): START WITH CHAINSAW + MG AND COLLECT SHOTGUN, ROCKET, PLASMA & RAILGUN ON THE MAP.',
  basic: 'CLASSIC (MG + SAW): PURE OLD-SCHOOL MACHINEGUN & CHAINSAW DUELS WITH NO HEAVY PICKUPS.',
  chainsaw: 'CHAINSAW ONLY: CHAOTIC CLOSE-QUARTERS MELEE MADNESS — NO GUNS OR GRENADES!',
  mg: 'MACHINEGUNS ONLY: INFINITE-AMMO RAPID-FIRE RIFLE BATTLES ACROSS THE ARENA.',
  shotgun: 'SHOTGUNS ONLY: INFINITE-AMMO CLOSE-RANGE BUCKSHOT CARNAGE!',
  rocket: 'ROCKETS ONLY: INFINITE EXPLOSIVE ROCKET LAUNCHERS — MASTER ROCKET JUMPING!',
  plasma: 'PLASMA ONLY: INFINITE RAPID-FIRE ENERGY PLASMA BOLTS!',
  railgun: 'RAILGUNS ONLY: HIGH-PRECISION LASER SNIPING DUELS WITH INFINITE AMMO.',
  full: 'FULL ARSENAL: SPAWN ARMED WITH ALL 6 WEAPONS + FRAG GRENADES READY TO FIGHT!',
};

const DIFF_INTEL: Record<BotDifficulty, string> = {
  easy: 'EASY BOTS: RELAXED REACTION TIMES — GREAT FOR WARMING UP OR CASUAL PRACTICE.',
  normal: 'NORMAL BOTS: SMART JUMP-SHOTS, MEDKIT HUNTING, KOTH DEFENSE & TACTICAL GRENADES.',
  nightmare: 'NIGHTMARE BOTS: RELENTLESS PRO-LEVEL AIM, ROCKET DODGING, KITING & AGGRESSIVE PUSHES!',
};

let lastFocusedSpStep = 'sp-mode';

function updateSpIntel(stepKey?: string): void {
  const key = stepKey || 'sp-mode';
  lastFocusedSpStep = key;
  switch (key) {
    case 'sp-mode':
      spIntelText.textContent = MODE_INTEL[spState.mode];
      break;
    case 'sp-map':
      spIntelText.textContent = `ARENA: ${arenaLabel(spState.mapIndex)} — LIVE 4X HD PREVIEW SHOWN ON THE LEFT.`;
      break;
    case 'sp-players':
      spIntelText.textContent = `PLAYERS (${spState.players}): TOTAL FIGHTERS IN THE ARENA (SUPPORTS UP TO 32P CHAOS!).`;
      break;
    case 'sp-balance':
      spIntelText.textContent = `TEAM BALANCE (${spState.soldierCount}S VS ${spState.players - spState.soldierCount}M): CUSTOMIZE EQUAL OR ASYMMETRIC SQUAD MATCHUPS!`;
      break;
    case 'sp-limit':
      spIntelText.textContent =
        spState.mode === 6
          ? `KILLS / TIER (${spState.gunKillsPerTier}): KILLS PER FIREARM TIER (${spState.gunKillsPerTier * 5 + 1} TOTAL INCLUDING 1 FINAL GOLDEN CHAINSAW KILL).`
          : spState.mode === 10
            ? `ROUNDS (${spState.limit}): TOTAL INFECTION OUTBREAK ROUNDS PER MATCH.`
            : spState.limit === 0
              ? 'TIME ONLY: NO SCORE CAP — MATCH RUNS UNTIL THE CLOCK HITS 0:00.'
              : `SCORE LIMIT (${spState.limit}): FIRST TO REACH THIS TARGET WINS THE MATCH!`;
      break;
    case 'sp-time':
      spIntelText.textContent = `TIME LIMIT (${spState.timeMin} MIN): MAXIMUM DURATION PER MATCH OR ROUND.`;
      break;
    case 'sp-mutator':
      spIntelText.textContent = MUTATOR_INTEL[spState.mutator];
      break;
    case 'sp-phys':
      spIntelText.textContent = spState.enhancedPhysics
        ? 'ENHANCED PHYSICS: DOUBLE-JUMP, SAFE DROP-THROUGH, FRAG GRENADES, ROCKET JUMP, FAST SHOTS & SOLID WALLS.'
        : 'CLASSIC PHYSICS (2008): PURE ORIGINAL J2ME FEEL — SINGLE JUMP, NO DROP-THROUGH, NO FRAG GRENADES & CLASSIC SPEEDS.';
      break;
    case 'sp-diff':
      spIntelText.textContent = DIFF_INTEL[spState.botDifficulty];
      break;
    case 'sp-respawn':
      spIntelText.textContent = `RESPAWN DELAY (${spState.respawnDelaySec} SEC): SPECTATE TOP FIGHTERS WHILE WAITING TO REDEPLOY.`;
      break;
    case 'sp-weapons':
      spIntelText.textContent = WEAPON_LOADOUT_INTEL[spState.weaponLoadout];
      break;
    case 'sp-airdrops':
      spIntelText.textContent =
        spState.airdrops === 'off'
          ? 'AIRDROPS OFF: PURE CLASSIC ARENA WITH NO CARGO PLANE SUPPLY CRATES.'
          : spState.airdrops === 'chaos'
            ? 'AIRDROPS CHAOS: FREQUENT CARGO PLANES EVERY ~20S! SHOOT PARACHUTES TO SLAM CRATES & CRUSH ENEMIES!'
            : 'AIRDROPS NORMAL: CARGO PLANES DROP HEAVY ARSENAL, OVERCHARGE QUAD & MEDIC OVERHEAL CRATES — SHOOT THE CHUTE TO DROP IT FAST!';
      break;
    default:
      spIntelText.textContent = MODE_INTEL[spState.mode];
      break;
  }
}

function syncMpHostUi(): void {
  const validMaps = getValidMapsForMode(mpHostState.mode);
  if (!validMaps.includes(mpHostState.mapIndex)) mpHostState.mapIndex = validMaps[0];
  const validMuts = getValidMutatorsForMode(mpHostState.mode);
  if (!validMuts.includes(mpHostState.mutator)) mpHostState.mutator = 'classic';

  const isLms = mpHostState.mode === 4 || mpHostState.mode === 5;
  const isGunGame = mpHostState.mode === 6;
  const isInfection = mpHostState.mode === 10;
  const isInstagib = mpHostState.mutator === 'instagib';

  mpValMode.textContent = MODE_NAMES[mpHostState.mode].en.toUpperCase();
  mpValMap.textContent = arenaLabel(mpHostState.mapIndex);
  mpValPlayers.textContent = String(mpHostState.players);
  mpHostState.soldierCount = Math.max(1, Math.min(mpHostState.players - 1, mpHostState.soldierCount));
  mpRowBalance.classList.toggle('hidden', !isTeamMode(mpHostState.mode));
  mpRowRespawn.classList.toggle('hidden', isLms || isInfection);
  mpRowWeapons.classList.toggle('hidden', isGunGame || isInfection || isInstagib);
  mpValBalance.textContent = `${mpHostState.soldierCount}S VS ${mpHostState.players - mpHostState.soldierCount}M`;
  mpValFaction.textContent = mpHostState.faction.toUpperCase();
  mpValMutator.textContent = MUTATOR_NAMES[mpHostState.mutator];
  mpValWeapons.textContent = WEAPON_LOADOUT_NAMES[mpHostState.weaponLoadout];
  mpValAirdrops.textContent = AIRDROP_MODE_NAMES[mpHostState.airdrops];
  mpValPhys.textContent = mpHostState.enhancedPhysics ? 'ENHANCED' : 'CLASSIC';
  mpValRespawn.textContent = `${mpHostState.respawnDelaySec} SEC`;
  mpValBots.textContent = mpHostState.fillBots ? 'ON' : 'OFF';

  if (renderer && assets) {
    renderer.renderArenaPreview(mpMapPreview, getPreviewLevel(mpHostState.mapIndex), mpHostState.mapIndex);
  }
  saveMpHostState();
}

function setPaused(val: boolean): void {
  if (postMatchShown) return;
  paused = val;
  if (paused) audio?.stopChainsawLoop();
  if (!paused) {
    scoreboardFromPause = false;
    showScoreboard = false;
    screenScoreboard.classList.add('hidden');
    tBtnScores.classList.remove('pressed');
  }
  screenPause.classList.toggle('hidden', !paused || optionsOpen || scoreboardFromPause);
  const isHostOrSp =
    appView === 'playing_sp' ||
    (appView === 'playing_mp' && currentRoom?.hostClientId === net.clientId);
  pauseRestart.classList.toggle('hidden', !isHostOrSp);
  if (paused) {
    setTauntPickerOpen(false);
    pauseSound.textContent = audio && !audio.enabled ? 'SOUND OFF' : 'SOUND ON';
    keysDown.clear();
    clearTouchInputs();
    mouseFire = false;
    mouseJump = false;
    mouseGrenade = false;
    grenadePulse = false;
    jumpPulse = false;
    downPulse = false;
    firePulse = false;
  }
  syncSpectateBar();
}

function setScoreboardVisible(visible: boolean, fromPause = false): void {
  showScoreboard = visible;
  scoreboardFromPause = visible && fromPause;
  screenScoreboard.classList.toggle('hidden', !visible);
  sbFooter.classList.toggle('hidden', !scoreboardFromPause);
  tBtnScores.classList.toggle('pressed', showScoreboard);
  if (!showScoreboard) tBtnScores.blur();
  if (visible && currSnap) {
    renderScoreboardDom(currSnap, true);
  }
  if (paused) {
    screenPause.classList.toggle('hidden', optionsOpen || scoreboardFromPause);
  }
}

function renderScoreboardDom(snap: GameSnapshot, force = false): void {
  if (!showScoreboard || snap.matchOver) {
    screenScoreboard.classList.add('hidden');
    return;
  }
  const now = performance.now();
  if (!force && now - lastScoreboardRenderMs < 180) return;
  lastScoreboardRenderMs = now;

  screenScoreboard.classList.remove('hidden');
  sbMode.textContent = MODE_NAMES[snap.mode].en.toUpperCase();
  sbArena.textContent = arenaLabel(snap.mapIndex);
  const sec = Math.max(0, Math.floor(snap.timeMs / 1000));
  sbClock.textContent = `${String(snap.timeMin).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;

  const teamMode = isTeamMode(snap.mode);
  sbTeamBar.classList.toggle('hidden', !teamMode);
  if (teamMode) {
    const scores = snap.mode === 3 ? snap.flagScores : (snap.teamScores ?? [0, 0]);
    sbScoreS.textContent = String(scores[0]);
    sbScoreM.textContent = String(scores[1]);
  }

  const buildRows = (ids: number[], headerClass: string, titleText: string): string => {
    const headHtml = teamMode
      ? `
      <div class="sb-col-head ${headerClass}">
        <span>#</span>
        <span></span>
        <span>${titleText}</span>
        <span class="sb-num-h" title="Kills"><span class="tt-ico ico-frags"></span></span>
        <span class="sb-num-h" title="Assists">A</span>
        <span class="sb-num-h" title="Deaths"><span class="tt-ico ico-skull"></span></span>
      </div>
    `
      : `
      <div class="sb-col-head ${headerClass}">
        <span>#</span>
        <span></span>
        <span>${titleText}</span>
        <span class="sb-num-h" title="Kills"><span class="tt-ico ico-frags"></span></span>
        <span class="sb-num-h" title="Deaths"><span class="tt-ico ico-skull"></span></span>
        <span class="sb-num-h">K/D</span>
      </div>
    `;
    const rowsHtml = ids
      .map((uid, idx) => {
        const u = snap.units[uid];
        if (!u) return '';
        const isSoldier = u.skinOffset > 0;
        const faction = isSoldier ? 'soldier' : 'mutant';
        const isMe = uid === mySlot;
        const kd = u.deaths === 0 ? `${u.frags}.0` : (u.frags / u.deaths).toFixed(1);
        const pingVal = snap.pings?.[uid];
        const tagHtml =
          isMe
            ? `<span class="sb-tag">YOU</span>`
            : pingVal !== undefined
              ? `<span class="sb-tag">${pingVal}ms</span>`
              : u.isHuman
                ? ''
                : `<span class="sb-tag bot">BOT</span>`;
        const dotCls = u.alive === 1 ? 'alive' : 'dead';
        const statsHtml = teamMode
          ? `
            <span class="sb-stat frags">${u.frags}</span>
            <span class="sb-stat assists">${u.assists ?? 0}</span>
            <span class="sb-stat deaths">${u.deaths}</span>
          `
          : `
            <span class="sb-stat frags">${u.frags}</span>
            <span class="sb-stat deaths">${u.deaths}</span>
            <span class="sb-stat kd">${kd}</span>
          `;
        return `
          <div class="sb-row ${faction}${isMe ? ' me' : ''}${u.alive === 0 ? ' dead' : ''}">
            <span class="sb-rank">${idx + 1}</span>
            <div class="sb-avatar"><img src="/assets/hd/${isSoldier ? 'head_soldier' : 'head_mutant'}.png" alt="" /></div>
            <div class="sb-name-cell">
              <span class="sb-dot ${dotCls}"></span>
              <span class="sb-name">${escapeHtml(u.name.toUpperCase())}</span>
              ${tagHtml}
            </div>
            ${statsHtml}
          </div>
        `;
      })
      .join('');
    return `<div class="sb-col">${headHtml}${rowsHtml}</div>`;
  };

  if (teamMode) {
    const soldiers = snap.sortedOrder.filter((uid) => (snap.units[uid]?.skinOffset ?? 0) > 0);
    const mutants = snap.sortedOrder.filter((uid) => (snap.units[uid]?.skinOffset ?? 0) === 0);
    sbBody.innerHTML = `<div class="sb-split">${buildRows(soldiers, 'soldier', 'SOLDIERS SQUAD')}${buildRows(mutants, 'mutant', 'MUTANTS SQUAD')}</div>`;
  } else {
    sbBody.innerHTML = buildRows(snap.sortedOrder, '', 'FIGHTER STANDINGS');
  }
}

function isTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0
  );
}

let rotateHintTimer = 0;

function haptic(ms = 10): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // ignore unsupported vibrate
  }
}

function clearTouchInputs(): void {
  touchDown.clear();
  tPadUp.classList.remove('pressed');
  tPadLeft.classList.remove('pressed');
  tPadRight.classList.remove('pressed');
  tPadDown.classList.remove('pressed');
  touchControls.querySelectorAll('.t-btn.pressed').forEach((el) => el.classList.remove('pressed'));
}

function syncTouchUi(): void {
  const isPlaying = appView === 'playing_sp' || appView === 'playing_mp';
  const showPad =
    profile.touchPadMode === 'on' || (profile.touchPadMode === 'auto' && isTouchDevice());
  touchControls.classList.toggle('active', isPlaying);
  touchControls.classList.toggle('show-pad', showPad);
  touchControls.style.setProperty('--touch-scale', String((profile.touchScale || 100) / 100));
  document.body.classList.toggle('touch-pad-visible', isPlaying && showPad);
  const portraitDock =
    isPlaying &&
    showPad &&
    window.innerHeight > window.innerWidth &&
    window.innerWidth <= 720;
  document.body.classList.toggle('portrait-touch-dock', portraitDock);
  tBtnChat.classList.toggle('hidden', appView !== 'playing_mp');
  tBtnScores.classList.toggle('pressed', showScoreboard);

  const isPortraitPhone =
    !rotateHintDismissed &&
    !gamepad.isActive() &&
    isTouchDevice() &&
    window.innerHeight > window.innerWidth &&
    window.innerWidth <= 680;
  rotateHint.classList.toggle('hidden', !isPortraitPhone);
  if (isPortraitPhone) {
    if (!rotateHintTimer) {
      rotateHintTimer = window.setTimeout(() => {
        rotateHintTimer = 0;
        rotateHintDismissed = true;
        rotateHint.classList.add('hidden');
      }, 15000);
    }
  } else if (rotateHintTimer) {
    clearTimeout(rotateHintTimer);
    rotateHintTimer = 0;
  }
}

async function enterLandscapeFullscreen(toggleOff = false): Promise<void> {
  const root = document.getElementById('game-root')! as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void>;
  };
  try {
    if (document.fullscreenElement) {
      if (toggleOff) {
        await document.exitFullscreen?.();
      }
      return;
    }
    if (root.requestFullscreen) {
      await root.requestFullscreen();
    } else if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
    }
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    await orient?.lock?.('landscape');
  } catch {
    // Some mobile browsers (e.g. iOS Safari) disallow programmatic orientation lock
  }
}

function openOptions(open: boolean): void {
  optionsOpen = open;
  screenOptions.classList.toggle('hidden', !open);
  if (paused) {
    screenPause.classList.toggle('hidden', open);
  }
  syncOptionsUi();
}

function setChatOpen(open: boolean, teamOnly = false): void {
  chatOpen = open;
  chatTeamMode = teamOnly;
  ingameChatBox.classList.toggle('hidden', !open);
  if (open) {
    const isTeam = currSnap && isTeamMode(currSnap.mode);
    chatTeamMode = teamOnly && !!isTeam;
    ingameChatMode.textContent = chatTeamMode ? 'TEAM:' : 'ALL:';
    ingameChatMode.style.color = chatTeamMode ? '#4ade80' : '#ffe84d';
    keysDown.clear();
    ingameChatInput.value = '';
    setTimeout(() => ingameChatInput.focus(), 10);
  } else {
    ingameChatInput.blur();
  }
}

function setAppView(view: AppView): void {
  const prevView = appView;
  const wasPlaying = prevView === 'playing_sp' || prevView === 'playing_mp';
  const nextPlaying = view === 'playing_sp' || view === 'playing_mp';
  if (wasPlaying && !nextPlaying) {
    // Credit the final partial minute of the match before switching state back to menu
    void reportPresence({ force: true });
  }
  appView = view;
  paused = false;
  optionsOpen = false;
  chatOpen = false;
  postMatchShown = false;
  spectateSlot = -1;
  deathTimeMs = 0;
  wasAliveLocal = true;

  screenTitle.classList.toggle('hidden', view !== 'title');
  screenSp.classList.toggle('hidden', view !== 'sp_setup');
  screenMp.classList.toggle('hidden', view !== 'mp_lobby');
  screenPause.classList.add('hidden');
  screenScoreboard.classList.add('hidden');
  screenOptions.classList.add('hidden');
  screenPostmatch.classList.add('hidden');
  ingameChatBox.classList.add('hidden');
  spectateBar.classList.add('hidden');
  document.body.classList.remove('is-spectating');
  setTauntPickerOpen(false);

  const isPlaying = view === 'playing_sp' || view === 'playing_mp';
  if (!isPlaying) audio?.stopChainsawLoop();
  hudCornerHint.classList.toggle('hidden', !isPlaying);
  clearTouchInputs();
  syncTouchUi();

  updateCanvasSize();
  syncHudPausePosition();
  syncCareerUi();

  if (view === 'title' || view === 'sp_setup' || view === 'mp_lobby') {
    audio?.playMenuMusic();
    if (wasPlaying) {
      // Immediately announce return to menu so live SP/MP breakdown updates right away
      void reportPresence({ force: true });
    }
  }
}

const DEATH_CAM_DELAY_MS = 1800; // Hold camera on your fallen fighter for 1.8s like Call of Duty before switching to Spectate!
const SPEC_SWITCH_LOCK_MS = 3500; // Block accidental A/D/Click spectate cycling for 3.5s after death!
let deathTimeMs = 0;
let wasAliveLocal = true;

function getRankedAliveUnits(snap: GameSnapshot): number[] {
  // Always prioritize #1 -> #2 -> #3 on the leaderboard!
  const ranked: number[] = [];
  for (const uid of snap.sortedOrder) {
    const u = snap.units[uid];
    if (u && u.alive === 1) ranked.push(uid);
  }
  if (ranked.length === 0) {
    for (const u of snap.units) {
      if (u.alive === 1) ranked.push(u.id);
    }
  }
  return ranked;
}

function isSpectatingNow(): boolean {
  if ((appView !== 'playing_sp' && appView !== 'playing_mp') || !currSnap || currSnap.matchOver) {
    return false;
  }
  if (mySlot < 0) return true;
  const me = currSnap.units[mySlot];
  return !!me && me.alive === 0;
}

function isSpectateSwitchLocked(): boolean {
  if (mySlot < 0) return false;
  return deathTimeMs > 0 && performance.now() - deathTimeMs < SPEC_SWITCH_LOCK_MS;
}

function cycleSpectate(dir: number, manual = true): void {
  if (!currSnap) return;
  if (manual && isSpectateSwitchLocked()) return;
  const alive = getRankedAliveUnits(currSnap);
  if (alive.length === 0) {
    spectateSlot = -1;
    return;
  }
  const idx = alive.indexOf(spectateSlot);
  if (idx === -1) spectateSlot = alive[0];
  else spectateSlot = alive[(idx + dir + alive.length) % alive.length];
  syncSpectateBar();
}

function syncSpectateBar(): void {
  if (!isSpectatingNow() || paused || postMatchShown || !currSnap) {
    spectateBar.classList.add('hidden');
    document.body.classList.remove('is-spectating');
    return;
  }
  spectateBar.classList.remove('hidden');
  document.body.classList.add('is-spectating');
  syncHudPausePosition();

  const inDeathCam = mySlot >= 0 && deathTimeMs > 0 && performance.now() - deathTimeMs < DEATH_CAM_DELAY_MS;
  const switchLocked = isSpectateSwitchLocked();
  specBtnPrev.style.opacity = switchLocked ? '0.35' : '1';
  specBtnNext.style.opacity = switchLocked ? '0.35' : '1';

  const specUnit = spectateSlot >= 0 ? currSnap.units[spectateSlot] : undefined;
  const rankedAlive = getRankedAliveUnits(currSnap);
  const rankIdx = specUnit ? rankedAlive.indexOf(specUnit.id) : -1;
  const rankPrefix = rankIdx >= 0 ? `#${rankIdx + 1} ` : '';
  specTargetName.textContent = inDeathCam
    ? 'DEATH CAM'
    : specUnit
      ? `${rankPrefix}${specUnit.name.toUpperCase()}`
      : 'ARENA CAM';

  if (mySlot < 0) {
    specStatus.textContent = 'SPECTATOR CAM • A / D OR PREV / NEXT';
    specStatus.classList.add('free-cam');
    specTimerVal.classList.add('hidden');
    specBtnSkip.classList.add('hidden');
    specTimerFill.parentElement!.classList.add('hidden');
  } else {
    const me = currSnap.units[mySlot];
    specStatus.classList.remove('free-cam');
    specTimerVal.classList.remove('hidden');
    const SHORT_WPN = ['SAW', 'MG', 'SG', 'RL', 'PLASMA', 'RAIL', 'FRAG'];
    const killerWpn =
      me && me.lastKillerWeapon >= 0 && me.lastKillerWeapon < SHORT_WPN.length
        ? ` [${SHORT_WPN[me.lastKillerWeapon]}]`
        : '';
    const isWaitingNextRound = (currSnap.mode === 4 || currSnap.mode === 5 || currSnap.mode === 10) && !me?.lastKillerName && (me?.respawnTimer ?? 0) >= 900;
    const elimStr = isWaitingNextRound
      ? 'JOINED MID-ROUND'
      : me?.lastKillerName
        ? `BY ${me.lastKillerName.toUpperCase()}${killerWpn}`
        : 'ELIMINATED';
    specStatus.textContent = elimStr;

    if (currSnap.mode === 4 || currSnap.mode === 5 || isWaitingNextRound) {
      specTimerFill.parentElement!.classList.add('hidden');
      if (appView === 'playing_sp' && !isWaitingNextRound) {
        // Single Player: replace static NEXT ROUND pill with one ultra-crisp SKIP [ENTER] pill!
        specTimerVal.classList.add('hidden');
        specBtnSkip.classList.remove('hidden');
      } else {
        // Multiplayer (or mid-round hot-join): round skip strictly locked off!
        specBtnSkip.classList.add('hidden');
        specTimerVal.classList.remove('hidden');
        specTimerVal.textContent = 'NEXT ROUND';
      }
    } else {
      specBtnSkip.classList.add('hidden');
      specTimerVal.classList.remove('hidden');
      const totalSec =
        appView === 'playing_sp'
          ? spEngine?.config.respawnDelaySec ?? 10
          : currentRoom?.config.respawnDelaySec ?? 10;
      const secsNum = Math.max(0, (me?.respawnTimer ?? 0) * (GAME_TICK_MS / 1000));
      specTimerVal.textContent = `RESPAWN IN ${secsNum.toFixed(1)}S`;
      specTimerFill.parentElement!.classList.remove('hidden');
      const pct = Math.max(0, Math.min(100, (secsNum / Math.max(1, totalSec)) * 100));
      specTimerFill.style.width = `${pct.toFixed(1)}%`;
    }
  }
  specTimerWrap.classList.remove('hidden');
}

function getLocalInput(): PlayerInput {
  if (chatOpen || paused || postMatchShown || deploySplashActive || (currSnap?.preMatchCountdown ?? 0) > 0) {
    return { left: false, right: false, jump: false, down: false, fire: false };
  }
  const inp: PlayerInput = {
    left: keysDown.has('ArrowLeft') || keysDown.has('KeyA') || touchDown.has('left') || lastGpState.left,
    right: keysDown.has('ArrowRight') || keysDown.has('KeyD') || touchDown.has('right') || lastGpState.right,
    jump:
      keysDown.has('ArrowUp') ||
      keysDown.has('KeyW') ||
      touchDown.has('jump') ||
      mouseJump ||
      lastGpState.jump ||
      jumpPulse,
    down:
      keysDown.has('ArrowDown') ||
      keysDown.has('KeyS') ||
      touchDown.has('down') ||
      lastGpState.down ||
      downPulse,
    fire:
      keysDown.has('Space') ||
      keysDown.has('KeyJ') ||
      keysDown.has('Enter') ||
      keysDown.has('ControlLeft') ||
      keysDown.has('ControlRight') ||
      touchDown.has('fire') ||
      mouseFire ||
      lastGpState.fire ||
      firePulse,
    grenade: keysDown.has('KeyC') || mouseGrenade || touchDown.has('grenade') || grenadePulse,
    switchWeapon:
      keysDown.has('KeyQ') ||
      keysDown.has('KeyE') ||
      keysDown.has('Digit0') ||
      touchDown.has('switch') ||
      switchWeaponPulse,
    switchWeaponDir: keysDown.has('KeyQ') ? -1 : switchWeaponDir,
    selectWeapon: queuedWeaponSelect,
  };
  // Dry-fire metallic click when pulling trigger on an empty gun!
  if (inp.fire && currSnap && mySlot >= 0) {
    const meNow = currSnap.units[mySlot];
    if (meNow && meNow.alive === 1 && meNow.weapon > 0 && meNow.ammo <= 0) {
      audio?.playWeaponEmpty();
    }
  }
  switchWeaponPulse = false;
  switchWeaponDir = 1;
  grenadePulse = false;
  jumpPulse = false;
  downPulse = false;
  firePulse = false;
  queuedWeaponSelect = undefined;
  return inp;
}

function processSnapshotAudioAndEvents(snap: GameSnapshot): void {
  renderer.captureSnapshotTrails(snap, profile.enhancedFx);
  if (snap.fxEvents && snap.fxEvents.length > 0) {
    renderer.ingestFxEvents(snap.fxEvents, mySlot, profile.enhancedFx, profile.bloodMode, snap);
  }

  // CoD-Style Death-Cam Hold (1.8s) + Top-Ranked Leaderboard Spectate Priority (#1 -> #2 -> #3)
  const me = mySlot >= 0 ? snap.units[mySlot] : undefined;
  const isDeadLocal = !!me && me.alive === 0;
  if (!snap.matchOver && (mySlot < 0 || isDeadLocal)) {
    if (isDeadLocal && wasAliveLocal) {
      wasAliveLocal = false;
      deathTimeMs = performance.now();
      spectateSlot = -1; // Stay on fallen fighter for 1.8s Death Cam!
    }
    const elapsedSinceDeath = mySlot < 0 ? 99999 : performance.now() - deathTimeMs;
    if (elapsedSinceDeath >= DEATH_CAM_DELAY_MS) {
      const curSpec = spectateSlot >= 0 ? snap.units[spectateSlot] : undefined;
      if (!curSpec || curSpec.alive === 0) {
        // Priority: #1 ranked alive player -> #2 -> #3!
        const ranked = getRankedAliveUnits(snap);
        spectateSlot = ranked.length > 0 ? ranked[0] : -1;
      }
    } else {
      spectateSlot = -1;
    }
  } else {
    wasAliveLocal = true;
    deathTimeMs = 0;
    spectateSlot = -1;
  }
  syncSpectateBar();

  if (audio && audio.enabled) {
    // 1. Synchronized Pre-Match Countdown Audio (3 -> 2 -> 1 -> FIGHT!)
    const cd = snap.preMatchCountdown ?? 0;
    if (cd !== 0) {
      const phase: 3 | 2 | 1 | 0 = cd < 0 ? 0 : (Math.min(3, Math.max(1, Math.ceil(cd / 13))) as 3 | 2 | 1);
      if (phase !== lastCountdownPhase) {
        lastCountdownPhase = phase;
        audio.playCountdownStep(phase);
      }
    } else if (lastCountdownPhase !== -99) {
      lastCountdownPhase = -99;
    }

    // 2. Tactical Weapon Swap Sound (triggers on Q/E, 1-6, Wheel, Touch WPN, Gamepad R1/Y!)
    if (me && me.alive === 1) {
      if (mpPredictedWeapon !== null && (me.weapon === mpPredictedWeapon || performance.now() > mpPredictedWeaponUntil)) {
        mpPredictedWeapon = null;
      }
      if (lastLocalAlive === 1 && lastLocalWeapon >= 0 && me.weapon !== lastLocalWeapon && mpPredictedWeapon === null) {
        audio.playWeaponSwitch();
      }
      if (mpPredictedWeapon === null) lastLocalWeapon = me.weapon;
      lastLocalAlive = 1;
    } else {
      mpPredictedWeapon = null;
      lastLocalAlive = 0;
    }

    const camRef =
      spectateSlot >= 0 && snap.units[spectateSlot]
        ? snap.units[spectateSlot]
        : me;
    const calcSpatial = (wx: number, wy: number, maxDist: number): { gain: number; pan: number } => {
      if (!camRef) return { gain: 0.55, pan: 0 };
      const d = Math.hypot(wx - camRef.x, wy - camRef.y);
      const gain = Math.max(0, 1 - d / maxDist);
      const pan = Math.max(-0.85, Math.min(0.85, (wx - camRef.x) / 340));
      return { gain, pan };
    };

    if (snap.fxEvents && snap.fxEvents.length > 0) {
      for (const fx of snap.fxEvents) {
        if (fx.kind === 'fire') {
          const attacker = snap.units[fx.owner];
          const isZombieMelee = snap.mode === 10 && fx.weapon === 0 && !!attacker?.infected;
          const zLifeKey = `${snap.round ?? 1}_${attacker?.deaths ?? 0}`;
          if (fx.owner === mySlot) {
            const recentlyPredFired =
              appView === 'playing_mp' && performance.now() - mpLastLocalPredFireMs < 260;
            if (!recentlyPredFired) {
              if (isZombieMelee) audio.playZombieClawSwing(1.0, 0, fx.owner, zLifeKey);
              else audio.playWeaponFire(fx.weapon, 1.0, 0);
            }
          } else {
            const sp = calcSpatial(fx.x, fx.y, 440);
            if (isZombieMelee) audio.playZombieClawSwing(sp.gain * 0.72, sp.pan, fx.owner, zLifeKey);
            else audio.playWeaponFire(fx.weapon, sp.gain * 0.52, sp.pan);
          }
        } else if (fx.kind === 'hit') {
          const isZombieBite = snap.mode === 10 && fx.weapon === 0 && !!snap.units[fx.attacker]?.infected;
          const victimIsZombie = snap.mode === 10 && !!snap.units[fx.victim]?.infected;
          if (fx.attacker === mySlot && fx.victim !== mySlot) {
            audio.playHitmarker(fx.killed);
          }
          if (isZombieBite) {
            const involveMe = fx.attacker === mySlot || fx.victim === mySlot;
            const sp = involveMe ? { gain: 1.0, pan: 0 } : calcSpatial(fx.x, fx.y, 480);
            if (fx.killed) {
              audio.playZombieFeedChew(Math.max(0.28, sp.gain * 1.05), sp.pan);
            } else {
              audio.playZombieBiteTear(Math.max(0.26, sp.gain * 1.0), sp.pan);
            }
          }
          if (fx.weapon === 3) {
            const sp = calcSpatial(fx.x, fx.y, 560);
            audio.playExplosion(Math.max(0.14, sp.gain * 0.95), sp.pan);
          }
          if (fx.killed) {
            if (victimIsZombie) {
              const sp = fx.victim === mySlot ? { gain: 1.0, pan: 0 } : calcSpatial(fx.x, fx.y, 480);
              audio.playZombieDeath(Math.max(0.22, sp.gain * 0.85), sp.pan);
            } else if (fx.victim !== mySlot) {
              const sp = calcSpatial(fx.x, fx.y, 420);
              audio.playDeath(sp.gain * 0.6, sp.pan);
            }
          }
        } else if (fx.kind === 'jump' && fx.unitId === mySlot) {
          audio.playJump(fx.doubleJump);
        } else if (fx.kind === 'land') {
          const fpx = fx.fallPx ?? 0;
          if (fx.unitId === mySlot) {
            audio.playLand(fpx, 1.0, 0);
          } else if (fpx >= 82) {
            const sp = calcSpatial(fx.x, fx.y, 340);
            if (sp.gain > 0.12) audio.playLand(fpx, sp.gain * 0.45, sp.pan);
          }
        } else if (fx.kind === 'grenade_throw') {
          if (fx.owner === mySlot) {
            audio.playGrenadeThrow(1.0, 0);
          } else {
            const sp = calcSpatial(fx.x, fx.y, 400);
            audio.playGrenadeThrow(sp.gain * 0.6, sp.pan);
          }
        } else if (fx.kind === 'grenade_bounce') {
          const sp = calcSpatial(fx.x, fx.y, 380);
          const spdScale = Math.min(1, Math.max(0.35, fx.speed / 10));
          audio.playGrenadeBounce(sp.gain * spdScale * 0.9, sp.pan);
        } else if (fx.kind === 'grenade_explode') {
          const sp = calcSpatial(fx.x, fx.y, 640);
          audio.playGrenadeExplode(Math.max(0.2, sp.gain * 1.08), sp.pan);
        } else if (fx.kind === 'outbreak') {
          const sp = calcSpatial(fx.x, fx.y, 720);
          const uOut = snap.units[fx.unitId];
          if (uOut?.isAlphaMutant) {
            audio.playZombieGrowlChase(Math.max(0.4, sp.gain * 1.0), sp.pan);
            audio.playBioOutbreak(Math.max(0.3, sp.gain * 0.9), sp.pan);
          } else {
            audio.playZombieTurnScream(Math.max(0.32, sp.gain * 1.05), sp.pan);
          }
        } else if (fx.kind === 'cured' && fx.unitId === mySlot) {
          audio.playBioCure();
        } else if (fx.kind === 'airdrop_plane') {
          const sp = calcSpatial(fx.x, fx.y, 900);
          audio.playAirdropPlane(fx.dir, sp.pan);
        } else if (fx.kind === 'airdrop_deploy') {
          const sp = calcSpatial(fx.x, fx.y, 820);
          audio.playAirdropDeploy(Math.max(0.35, sp.gain), sp.pan);
        } else if (fx.kind === 'airdrop_chute_rip') {
          const sp = calcSpatial(fx.x, fx.y, 760);
          audio.playAirdropChuteRip(Math.max(0.38, sp.gain), sp.pan);
        } else if (fx.kind === 'airdrop_land') {
          const sp = calcSpatial(fx.x, fx.y, 860);
          audio.playAirdropLand(fx.heavy, Math.max(0.32, sp.gain), sp.pan);
        } else if (fx.kind === 'airdrop_open') {
          if (fx.unitId === mySlot) {
            audio.playAirdropOpen(1.08, 0);
          } else {
            const sp = calcSpatial(fx.x, fx.y, 680);
            audio.playAirdropOpen(Math.max(0.28, sp.gain * 0.85), sp.pan);
          }
        } else if (fx.kind === 'airdrop_destroy') {
          const sp = calcSpatial(fx.x, fx.y, 720);
          audio.playAirdropDestroy(Math.max(0.3, sp.gain * 0.95), sp.pan);
        }
      }
    }

    // Spatial Proximity Zombie Chase Growl in Infection Mode (hear stalking Mutants left/right before they pounce!)
    if (snap.mode === 10 && snap.infectionPhase === 'active' && me && me.alive === 1 && !me.infected) {
      const nowPerf = performance.now();
      if (nowPerf >= nextZombieGrowlMs) {
        let nearestZ: (typeof snap.units)[number] | null = null;
        let nearestD = 270;
        for (const u of snap.units) {
          if (u.alive !== 1 || !u.infected) continue;
          const d = Math.hypot(u.x - me.x, u.y - me.y);
          if (d < nearestD) {
            nearestD = d;
            nearestZ = u;
          }
        }
        if (nearestZ) {
          const sp = calcSpatial(nearestZ.x, nearestZ.y, 320);
          audio.playZombieGrowlChase(Math.max(0.22, sp.gain * 0.72), sp.pan);
          nextZombieGrowlMs = nowPerf + 4600 + Math.random() * 3400;
        } else {
          nextZombieGrowlMs = nowPerf + 1200;
        }
      }
    }

    for (const ev of snap.sounds) {
      if (profile.enhancedFx && (ev.soundId === 0 || ev.soundId === 1 || ev.soundId === 5 || ev.soundId === 8)) {
        continue;
      }
      if (ev.soundId === 4 && snap.mode === 10 && ev.targetSlot === mySlot && me?.infected) {
        continue; // Replaced by studio zombie_death SFX above!
      }
      if (ev.targetSlot === undefined || ev.targetSlot === -1 || ev.targetSlot === mySlot) {
        audio.playSfx(ev.soundId);
        if (ev.vibrate && navigator.vibrate) {
          navigator.vibrate(80);
        }
      }
    }
    if (snap.announcements && snap.announcements.length > 0) {
      for (const ann of snap.announcements) {
        if (ann.id > lastAnnouncedId) {
          lastAnnouncedId = ann.id;
          audio.playAnnouncer(ann.text);
        }
      }
    }
  }

  if (showScoreboard) {
    renderScoreboardDom(snap);
  }
  if (snap.matchOver && !postMatchShown) {
    setScoreboardVisible(false, false);
    openPostMatch(snap);
  }
}

function openPostMatch(snap: GameSnapshot): void {
  postMatchShown = true;
  setChatOpen(false);
  screenPause.classList.add('hidden');
  screenPostmatch.classList.remove('hidden');

  // Persist Career Stats & Play Victory / Defeat Studio Stinger + Xavier Voice!
  const me = snap.units[mySlot];
  let didWin = false;
  if (me) {
    profile.totalFrags += Math.max(0, me.frags);
    if (me.bestStreak > profile.bestStreak) profile.bestStreak = me.bestStreak;
    const mvpId = snap.sortedOrder[0] ?? 0;
    const won =
      snap.mode === 3
        ? (me.team === 0 && snap.flagScores[0] > snap.flagScores[1]) ||
          (me.team === 1 && snap.flagScores[1] > snap.flagScores[0])
        : isTeamMode(snap.mode) && snap.teamScores
          ? (me.team === 0 && snap.teamScores[0] > snap.teamScores[1]) ||
            (me.team === 1 && snap.teamScores[1] > snap.teamScores[0])
          : mvpId === mySlot;
    didWin = won;
    if (won) profile.totalWins++;
    saveProfile();
    syncCareerUi();
  }
  audio?.playMatchEnd(didWin);

  const isMp = appView === 'playing_mp';
  pmVoteSection.classList.toggle('hidden', !isMp);
  pmTimer.classList.toggle('hidden', !isMp);
  pmSpActions.classList.toggle('hidden', isMp);

  if (snap.mode === 3) {
    pmHeadline.textContent =
      snap.flagScores[0] > snap.flagScores[1]
        ? 'SOLDIERS VICTORY!'
        : snap.flagScores[1] > snap.flagScores[0]
          ? 'MUTANTS VICTORY!'
          : 'DRAW MATCH';
  } else if (isTeamMode(snap.mode) && snap.teamScores) {
    pmHeadline.textContent =
      snap.teamScores[0] > snap.teamScores[1]
        ? `SOLDIERS VICTORY! (${snap.teamScores[0]} - ${snap.teamScores[1]})`
        : snap.teamScores[1] > snap.teamScores[0]
          ? `MUTANTS VICTORY! (${snap.teamScores[1]} - ${snap.teamScores[0]})`
          : `DRAW MATCH (${snap.teamScores[0]} - ${snap.teamScores[1]})`;
  } else {
    pmHeadline.textContent = `${MODE_NAMES[snap.mode].en.toUpperCase()} — COMPLETE`;
  }

  const teamMode = isTeamMode(snap.mode);
  pmTeamBar.classList.toggle('hidden', !teamMode);
  if (teamMode) {
    const scores = snap.mode === 3 ? snap.flagScores : (snap.teamScores ?? [0, 0]);
    pmScoreS.textContent = String(scores[0]);
    pmScoreM.textContent = String(scores[1]);
  }

  const pmTeamMode = isTeamMode(snap.mode);
  const mvpId = snap.sortedOrder[0] ?? 0;
  const mvp = snap.units[mvpId] ?? snap.units[0];
  if (mvp) {
    pmMvpImg.src = mvp.skinOffset > 0 ? '/assets/hd/f1.png' : '/assets/hd/f2.png';
    pmMvpName.textContent = mvp.name.toUpperCase();
    const kd = mvp.deaths === 0 ? `${mvp.frags}.0` : (mvp.frags / mvp.deaths).toFixed(2);
    pmMvpStats.innerHTML = pmTeamMode
      ? `
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl"><span class="tt-ico ico-frags"></span>KILLS</span>
        <strong class="mvp-stat-val">${mvp.frags}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl">ASSISTS</span>
        <strong class="mvp-stat-val" style="color:#38bdf8">${mvp.assists ?? 0}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl"><span class="tt-ico ico-skull"></span>DEATHS</span>
        <strong class="mvp-stat-val">${mvp.deaths}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl">BEST STREAK</span>
        <strong class="mvp-stat-val">${mvp.bestStreak}</strong>
      </div>
    `
      : `
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl"><span class="tt-ico ico-frags"></span>KILLS</span>
        <strong class="mvp-stat-val">${mvp.frags}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl"><span class="tt-ico ico-skull"></span>DEATHS</span>
        <strong class="mvp-stat-val">${mvp.deaths}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl">K/D RATIO</span>
        <strong class="mvp-stat-val">${kd}</strong>
      </div>
      <div class="mvp-stat-box">
        <span class="mvp-stat-lbl">BEST STREAK</span>
        <strong class="mvp-stat-val">${mvp.bestStreak}</strong>
      </div>
    `;
  }

  // Call of Duty Style Tabular Final Standings (K/A/D/STRK in Team modes; K/D/K-D/STRK in FFA!)
  const headHtml = pmTeamMode
    ? `
    <div class="sb-col-head">
      <span>#</span>
      <span></span>
      <span>FINAL STANDINGS</span>
      <span class="sb-num-h" title="Kills"><span class="tt-ico ico-frags"></span></span>
      <span class="sb-num-h" title="Assists">A</span>
      <span class="sb-num-h" title="Deaths"><span class="tt-ico ico-skull"></span></span>
      <span class="sb-num-h" title="Best Streak">STRK</span>
    </div>
  `
    : `
    <div class="sb-col-head">
      <span>#</span>
      <span></span>
      <span>FINAL STANDINGS</span>
      <span class="sb-num-h" title="Kills"><span class="tt-ico ico-frags"></span></span>
      <span class="sb-num-h" title="Deaths"><span class="tt-ico ico-skull"></span></span>
      <span class="sb-num-h">K/D</span>
      <span class="sb-num-h" title="Best Streak">STRK</span>
    </div>
  `;
  const rowsHtml = snap.sortedOrder
    .map((uid, rank) => {
      const u = snap.units[uid];
      if (!u) return '';
      const isSoldier = u.skinOffset > 0;
      const faction = isSoldier ? 'soldier' : 'mutant';
      const isMe = uid === mySlot;
      const kd = u.deaths === 0 ? `${u.frags}.0` : (u.frags / u.deaths).toFixed(1);
      const tagHtml = isMe
        ? `<span class="sb-tag">YOU</span>`
        : u.isHuman
          ? ''
          : `<span class="sb-tag bot">BOT</span>`;
      const pmCols = pmTeamMode
        ? `
          <span class="sb-stat frags">${u.frags}</span>
          <span class="sb-stat assists">${u.assists ?? 0}</span>
          <span class="sb-stat deaths">${u.deaths}</span>
          <span class="sb-stat streak">${u.bestStreak}</span>
        `
        : `
          <span class="sb-stat frags">${u.frags}</span>
          <span class="sb-stat deaths">${u.deaths}</span>
          <span class="sb-stat kd">${kd}</span>
          <span class="sb-stat streak">${u.bestStreak}</span>
        `;
      return `
        <div class="sb-row ${faction}${isMe ? ' me' : ''}">
          <span class="sb-rank">${rank + 1}</span>
          <div class="sb-avatar"><img src="/assets/hd/${isSoldier ? 'head_soldier' : 'head_mutant'}.png" alt="" /></div>
          <div class="sb-name-cell">
            <span class="sb-name">${escapeHtml(u.name.toUpperCase())}</span>
            ${tagHtml}
          </div>
          ${pmCols}
        </div>
      `;
    })
    .join('');
  pmBoard.innerHTML = headHtml + rowsHtml;
}

function renderVoteState(vote: VoteState): void {
  if (!vote.active) return;
  pmTimer.textContent = `NEXT IN ${vote.secondsLeft}S`;
  pmTimer.classList.remove('hidden');
  pmVoteSection.classList.remove('hidden');
  pmVoteCards.innerHTML = '';

  for (const opt of vote.options) {
    const btn = document.createElement('button');
    btn.className = `vote-card ${vote.myVote === opt.id ? 'voted' : ''}`;
    btn.innerHTML = `
      <div class="vote-arena">${arenaLabel(opt.mapIndex)}</div>
      <div class="vote-mode">${MODE_NAMES[opt.mode].en.toUpperCase()}</div>
      ${opt.mutator !== 'classic' ? `<div class="vote-mut">${MUTATOR_NAMES[opt.mutator]}</div>` : ''}
      <div class="vote-count">${opt.votes} VOTE${opt.votes === 1 ? '' : 'S'}</div>
    `;
    btn.addEventListener('click', () => {
      net.voteMap(opt.id);
    });
    pmVoteCards.appendChild(btn);
  }
}

function appendChatMessage(msg: ChatMessage): void {
  chatHistory.push(msg);
  if (chatHistory.length > 30) chatHistory.shift();

  const line = document.createElement('div');
  line.className = 'chat-line';
  const cls = msg.faction === 'system' ? 'c-sys' : msg.faction === 'soldier' ? 'c-sol' : 'c-mut';
  const tag = msg.teamOnly ? '[TEAM] ' : '';
  const prefix = msg.faction === 'system' ? '[SYS]' : `${tag}${escapeHtml(msg.sender)}:`;
  line.innerHTML = `<span class="${cls}">${prefix}</span> ${escapeHtml(msg.text)}`;
  rmChatLog.appendChild(line);
  rmChatLog.scrollTop = rmChatLog.scrollHeight;
}

function showGpToast(msg: string): void {
  gpToast.textContent = msg;
  gpToast.classList.remove('hidden');
  if (gpToastTimer) window.clearTimeout(gpToastTimer);
  gpToastTimer = window.setTimeout(() => {
    gpToast.classList.add('hidden');
  }, 3000);
}

function dismissDeploySplash(): void {
  if (!deploySplashActive) return;
  deploySplashActive = false;
  deploySplashReady = false;
  if (deploySplashRaf) {
    cancelAnimationFrame(deploySplashRaf);
    deploySplashRaf = 0;
  }
  deployStatus.classList.remove('ready-blink');
  screenDeploy.classList.add('hidden');
}

interface DeploySplashInfo {
  faction: 'soldier' | 'mutant';
  mode: GameMode;
  mapIndex: number;
  playerCount: number;
  soldierCount: number;
  enhancedPhysics: boolean;
  weaponLoadout: WeaponLoadout;
  mutator: Mutator;
}

function showDeploySplash(info: DeploySplashInfo): void {
  dismissDeploySplash();
  deploySplashActive = true;
  deploySplashReady = false;
  deployBackdrop.style.backgroundImage = `url('/assets/hd/bg${info.mapIndex % 4}.webp')`;
  deployArtImg.src = info.faction === 'mutant' ? '/assets/hd/li2.webp' : '/assets/hd/li1.webp';
  deployFactionTag.textContent = info.faction === 'mutant' ? 'MUTANT // BIO-HUNTER' : 'SOLDIER // VANGUARD';
  deployFactionTag.className = `deploy-faction-tag ${info.faction}`;
  deployModeBadge.textContent = MODE_NAMES[info.mode].en.toUpperCase();
  deployArenaName.textContent = arenaLabel(info.mapIndex);
  deploySpecTeams.textContent = isTeamMode(info.mode)
    ? `${info.soldierCount}S VS ${info.playerCount - info.soldierCount}M`
    : `${info.playerCount} FIGHTERS`;
  deploySpecPhys.textContent = info.enhancedPhysics ? 'ENHANCED' : 'CLASSIC';
  deploySpecWpn.textContent =
    info.mode === 6 ? 'GUN GAME' : WEAPON_LOADOUT_NAMES[info.weaponLoadout];
  deploySpecMut.textContent = MUTATOR_NAMES[info.mutator];
  deployTipText.textContent = DEPLOY_TIPS[Math.floor(Math.random() * DEPLOY_TIPS.length)];

  if (renderer && assets) {
    renderer.renderArenaPreview(deployMapPreview, getPreviewLevel(info.mapIndex), info.mapIndex);
  }

  deployStatus.classList.remove('ready-blink');
  deployStatus.textContent = 'LOADING ARENA...';
  deployHint.textContent = 'PREPARING DEPLOYMENT';
  deployBarFill.style.width = '0%';
  deployBarPct.textContent = '0%';
  screenDeploy.classList.remove('hidden');

  const startMs = performance.now();
  const fillDurationMs = 720;

  const stepSplash = (now: number) => {
    if (!deploySplashActive) return;
    const pct = Math.min(100, Math.round(((now - startMs) / fillDurationMs) * 100));
    deployBarFill.style.width = `${pct}%`;
    deployBarPct.textContent = `${pct}%`;
    if (pct < 100) {
      deploySplashRaf = requestAnimationFrame(stepSplash);
    } else {
      deploySplashRaf = 0;
      deploySplashReady = true;
      deployStatus.textContent = 'PRESS ANY KEY OR CLICK TO DEPLOY!';
      deployStatus.classList.add('ready-blink');
      deployHint.textContent = 'READY • PRESS SPACE / A / CLICK';
    }
  };
  deploySplashRaf = requestAnimationFrame(stepSplash);
}

function startSinglePlayer(config: MatchConfig): void {
  bgTheme = (config.mapIndex % 4) as 0 | 1 | 2 | 3;
  tileTheme = (config.mapIndex % 4) as 0 | 1 | 2 | 3;
  spEngine = new GameEngine(assets.data, config);
  activeLevel = spEngine.level;
  mySlot = spEngine.localSlot;
  spectateSlot = -1;
  prevSnap = null;
  currSnap = spEngine.getSnapshot();
  lastSnapTime = performance.now();
  lastAnnouncedId = 0;
  lastLocalWeapon = -1;
  lastLocalAlive = 0;
  lastCountdownPhase = -99;
  showScoreboard = false;
  renderer.resetCamera();
  setAppView('playing_sp');
  void reportPresence({ matchStarted: true, force: true });
  showDeploySplash({
    faction: config.localIsSoldier ? 'soldier' : 'mutant',
    mode: config.mode,
    mapIndex: config.mapIndex,
    playerCount: config.playerCount,
    soldierCount: config.soldierCount,
    enhancedPhysics: config.enhancedPhysics !== false,
    weaponLoadout: config.weaponLoadout ?? 'all',
    mutator: config.mutator ?? 'classic',
  });
  audio.playArenaMusic(config.mapIndex);
}

function showMpError(msg: string): void {
  mpErrStrip.textContent = msg.toUpperCase();
  mpErrStrip.classList.remove('hidden');
  setTimeout(() => mpErrStrip.classList.add('hidden'), 4500);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

const DEFAULT_MASTER_URL = 'https://tt-reborn-master.erfansh2255.workers.dev';
const PRESENCE_CID_KEY = 'tt_reborn_cid_v1';

let lastMpMode = -1;
let lastMpMapIndex = -1;
let presenceActiveStartMs = Date.now();
let presenceAccumSec = 0;
let presenceInFlight = false;
let lastPresencePingMs = 0;
let presenceStarted = false;

function getAnonymousClientId(): string {
  try {
    const existing = localStorage.getItem(PRESENCE_CID_KEY);
    if (existing && existing.length >= 8) return existing;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        : `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(PRESENCE_CID_KEY, next);
    return next;
  } catch {
    return `ep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getCurrentPresencePayload(): {
  state: 'menu' | 'sp' | 'mp' | 'p2p';
  mode: number;
  mapIndex: number;
} {
  if (appView === 'playing_sp' && spEngine) {
    return {
      state: 'sp',
      mode: spEngine.config.mode,
      mapIndex: spEngine.config.mapIndex,
    };
  }
  if (appView === 'playing_mp') {
    return {
      state: net?.isP2P ? 'p2p' : 'mp',
      mode: lastMpMode >= 0 ? lastMpMode : (currentRoom?.config.mode ?? -1),
      mapIndex: lastMpMapIndex >= 0 ? lastMpMapIndex : (currentRoom?.config.mapIndex ?? -1),
    };
  }
  return { state: 'menu', mode: -1, mapIndex: -1 };
}

function consumePresenceDeltaSec(): number {
  const now = Date.now();
  if (!document.hidden && presenceActiveStartMs > 0) {
    // Avoid inflating SP playtime while singleplayer pause overlay is open
    const isSpPaused = appView === 'playing_sp' && paused;
    if (!isSpPaused) {
      presenceAccumSec += Math.max(0, (now - presenceActiveStartMs) / 1000);
    }
    presenceActiveStartMs = now;
  }
  const delta = Math.max(0, Math.min(90, Math.round(presenceAccumSec)));
  presenceAccumSec = 0;
  return delta;
}

function applyPresenceSummary(data: {
  online?: number;
  menu?: number;
  sp?: number;
  mp?: number;
  p2p?: number;
  liveRooms?: number;
}): void {
  const online = Math.max(0, Number(data.online) || 0);
  const sp = Math.max(0, Number(data.sp) || 0);
  const mpTotal = Math.max(0, (Number(data.mp) || 0) + (Number(data.p2p) || 0));
  const menu = Math.max(0, Number(data.menu) || 0);
  const liveRooms = Math.max(0, Number(data.liveRooms) || 0);

  if (liveOnlinePill && liveOnlineText && online > 0) {
    liveOnlineText.textContent = online >= 2 ? `${online} ONLINE` : '1 PLAYING';
    liveOnlinePill.title = `Live players right now: ${online} (Singleplayer: ${sp} • Multiplayer/P2P: ${mpTotal} • Menu: ${menu})`;
    liveOnlinePill.classList.remove('hidden');
  }
  if (mpLiveBadge) {
    if (liveRooms > 0) {
      mpLiveBadge.textContent = `${liveRooms} LIVE`;
      mpLiveBadge.classList.remove('hidden');
    } else {
      mpLiveBadge.classList.add('hidden');
    }
  }
}

async function reportPresence(opts?: {
  matchStarted?: boolean;
  keepalive?: boolean;
  force?: boolean;
}): Promise<void> {
  const master = getMasterBaseUrl();
  if (!master) return;
  const now = Date.now();
  if (!opts?.force && !opts?.matchStarted && !opts?.keepalive) {
    if (presenceInFlight || now - lastPresencePingMs < 8000) return;
  }

  const { state, mode, mapIndex } = getCurrentPresencePayload();
  const deltaSec = consumePresenceDeltaSec();
  const payload = {
    cid: getAnonymousClientId(),
    state,
    mode,
    mapIndex,
    deltaSec,
    matchStarted: Boolean(opts?.matchStarted),
  };

  if (opts?.keepalive) {
    if (deltaSec <= 0) return;
    try {
      await fetch(`${master}/api/presence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      });
    } catch {
      // silent offline fallback
    }
    return;
  }

  presenceInFlight = true;
  lastPresencePingMs = now;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 5000) : 0;
  try {
    const res = await fetch(`${master}/api/presence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl?.signal,
    });
    if (res.ok) {
      const data = (await res.json()) as {
        online?: number;
        menu?: number;
        sp?: number;
        mp?: number;
        p2p?: number;
        liveRooms?: number;
      };
      applyPresenceSummary(data);
    }
  } catch {
    // Silent fallback when offline or blocked without VPN
  } finally {
    if (timer) window.clearTimeout(timer);
    presenceInFlight = false;
  }
}

function startPresenceTracking(): void {
  if (presenceStarted) return;
  presenceStarted = true;
  presenceActiveStartMs = document.hidden ? 0 : Date.now();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (presenceActiveStartMs > 0) {
        const isSpPaused = appView === 'playing_sp' && paused;
        if (!isSpPaused) {
          presenceAccumSec += Math.max(0, (Date.now() - presenceActiveStartMs) / 1000);
        }
        presenceActiveStartMs = 0;
      }
    } else {
      presenceActiveStartMs = Date.now();
      if (Date.now() - lastPresencePingMs >= 25_000) {
        void reportPresence({ force: true });
      }
    }
  });

  window.addEventListener('pagehide', () => {
    void reportPresence({ keepalive: true, force: true });
  });

  window.setInterval(() => {
    if (!document.hidden) {
      void reportPresence();
    }
  }, 60_000);

  void reportPresence({ force: true });
}

function getMasterBaseUrl(): string {
  const custom = mpMasterUrl?.value?.trim().replace(/\/+$/, '');
  if (custom) return custom;
  const envMaster = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_MASTER_URL?.trim();
  if (envMaster) return envMaster.replace(/\/+$/, '');
  return DEFAULT_MASTER_URL;
}

function setMpTab(tab: 'arenas' | 'global' | 'p2p'): void {
  mpTabArenas.classList.toggle('active', tab === 'arenas');
  mpTabGlobal.classList.toggle('active', tab === 'global');
  mpTabP2P.classList.toggle('active', tab === 'p2p');
  mpPanelArenas.classList.toggle('hidden', tab !== 'arenas');
  mpPanelGlobal.classList.toggle('hidden', tab !== 'global');
  mpPanelP2P.classList.toggle('hidden', tab !== 'p2p');
  if (tab === 'global') {
    void scanGlobalServers();
  }
}

async function scanGlobalServers(): Promise<void> {
  const master = getMasterBaseUrl();
  mpGlobalList.innerHTML = '<div class="list-empty">SCANNING GLOBAL DIRECTORY...</div>';
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3200);
    const res = await fetch(`${master}/api/servers`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('Directory unavailable');
    const data = (await res.json()) as { servers?: GlobalServerEntry[] };
    const servers = data.servers ?? [];
    if (servers.length === 0) {
      mpGlobalList.innerHTML = '<div class="list-empty">NO PUBLIC SERVERS ONLINE — HOST YOUR OWN OR USE P2P!</div>';
      return;
    }

    // Measure live real RTT ping directly from user's browser to every community server in parallel!
    await Promise.all(
      servers.map(async (srv) => {
        const t0 = performance.now();
        try {
          const pCtrl = new AbortController();
          const pTimer = window.setTimeout(() => pCtrl.abort(), 2500);
          const hRes = await fetch(`${srv.url.replace(/\/+$/, '')}/api/health`, {
            signal: pCtrl.signal,
            cache: 'no-store',
          });
          clearTimeout(pTimer);
          if (hRes.ok) {
            srv.pingMs = Math.max(1, Math.round(performance.now() - t0));
          }
        } catch {
          srv.pingMs = -1;
        }
      })
    );

    servers.sort((a, b) => {
      const pa = a.pingMs && a.pingMs > 0 ? a.pingMs : 9999;
      const pb = b.pingMs && b.pingMs > 0 ? b.pingMs : 9999;
      return b.players - a.players || pa - pb;
    });

    mpGlobalList.innerHTML = '';
    for (const srv of servers) {
      const row = document.createElement('div');
      row.className = 'arcade-row';
      const reg = (srv.region || 'EU').toUpperCase();
      const regCls = reg === 'IR' || reg === 'ME' ? 'reg-ir' : reg === 'LOCAL' ? 'reg-local' : '';
      const pingText = srv.pingMs && srv.pingMs > 0 ? `${srv.pingMs}ms` : '---';
      const pingCls =
        !srv.pingMs || srv.pingMs < 0 ? 'bad' : srv.pingMs < 75 ? 'good' : srv.pingMs < 140 ? 'mid' : 'bad';
      row.innerHTML = `
        <div>
          <span class="region-badge ${regCls}">${escapeHtml(reg)}</span>
          <strong>${escapeHtml(srv.name)}</strong>
          <div class="arcade-row-sub">${srv.players}/${srv.maxPlayers} PLAYERS &bull; ${srv.rooms} ROOMS &bull; V${escapeHtml(srv.version || '3.2')}</div>
        </div>
        <div>
          <span class="srv-ping ${pingCls}">${pingText}</span>
          <button class="metal-mini-btn accent">CONNECT</button>
        </div>
      `;
      row.querySelector('button')!.addEventListener('click', () => {
        mpServerUrl.value = srv.wsUrl;
        setMpTab('arenas');
        net.connect(srv.wsUrl);
      });
      mpGlobalList.appendChild(row);
    }
  } catch {
    mpGlobalList.innerHTML =
      '<div class="list-empty">MASTER DIRECTORY OFFLINE — USE LAN, DIRECT URL OR P2P!</div>';
  }
}

function renderRoomList(rooms: RoomSummary[]): void {
  if (rooms.length === 0) {
    mpRoomList.innerHTML = '<div class="list-empty">NO ACTIVE ARENAS FOUND</div>';
    return;
  }
  mpRoomList.innerHTML = '';
  for (const r of rooms) {
    const mutTag = r.mutator !== 'classic' ? ` • ${MUTATOR_NAMES[r.mutator]}` : '';
    const pwBadge = r.hasPassword ? `<span class="lock-pill">&#128274; PASS</span>` : '';
    const lockedBadge = r.locked ? `<span class="lock-pill">LOCKED</span>` : '';
    const row = document.createElement('div');
    row.className = 'arcade-row';
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(r.name)}</strong> [${r.code}]${pwBadge}${lockedBadge}
        <div class="arcade-row-sub">${MODE_NAMES[r.mode].en.toUpperCase()}${mutTag} &bull; ${arenaLabel(r.mapIndex)} &bull; ${r.humanCount}/${r.maxPlayers} ${r.fillBots ? '+BOTS' : ''} &bull; ${r.status.toUpperCase()}</div>
      </div>
      <button class="metal-mini-btn accent" ${r.locked ? 'disabled' : ''}>${r.locked ? 'LOCKED' : 'JOIN'}</button>
    `;
    row.querySelector('button')!.addEventListener('click', () => {
      if (r.locked) return;
      if (r.hasPassword && !mpJoinPass.value.trim()) {
        mpJoinCode.value = r.code;
        mpJoinPass.focus();
        showMpError('ENTER ROOM PASSWORD IN THE PASS FIELD TO JOIN.');
        return;
      }
      net.joinRoom(r.code, mpName.value.trim() || profile.callsign, mpHostState.faction, mpJoinPass.value.trim());
    });
    mpRoomList.appendChild(row);
  }
}

function renderRoomState(room: RoomState): void {
  currentRoom = room;
  mpBrowserView.classList.add('hidden');
  mpBrowserActions.classList.add('hidden');
  mpRoomView.classList.remove('hidden');

  const isHost = room.hostClientId === net.clientId;
  const mutStr = room.config.mutator && room.config.mutator !== 'classic' ? ` • ${MUTATOR_NAMES[room.config.mutator]}` : '';
  const teamSplitStr = isTeamMode(room.config.mode)
    ? ` • ${room.config.soldierCount}S VS ${room.config.playerCount - room.config.soldierCount}M`
    : '';
  const flagsStr = `${room.isP2P ? ' [DIRECT P2P]' : ''}${room.hasPassword ? ' [🔒 PRIVATE]' : ''}${room.locked ? ' [LOCKED]' : ''}`;
  rmTitle.textContent = `${room.name.toUpperCase()}${flagsStr}`;
  rmCodeLbl.textContent = room.isP2P ? 'P2P CODE' : 'CODE';
  rmCode.textContent = room.code;
  rmMeta.textContent = `${MODE_NAMES[room.config.mode].en.toUpperCase()}${mutStr}${teamSplitStr} • ${arenaLabel(room.config.mapIndex)} • ${room.players.length}/${room.config.playerCount} HUMANS ${room.fillBots ? '+ AI BOTS' : ''}`;

  btnToggleLock.classList.toggle('hidden', !isHost);
  btnToggleLock.textContent = room.locked ? '🔒 LOCKED' : '🔓 OPEN';
  btnToggleLock.classList.toggle('is-locked', !!room.locked);

  rmPlayers.innerHTML = '';
  let readyCount = 0;
  for (const p of room.players) {
    if (p.ready || p.isHost) readyCount++;
    const row = document.createElement('div');
    row.className = 'arcade-row';
    const hostBtnHtml =
      isHost && !p.isHost && !room.isP2P
        ? `<button class="host-btn" data-host="${p.clientId}" title="Transfer Host">HOST</button>`
        : '';
    const kickHtml =
      isHost && !p.isHost
        ? `<button class="kick-btn" data-kick="${p.clientId}" title="Kick (60s Cooldown)">KICK</button><button class="ban-btn" data-ban="${p.clientId}" title="Ban from Arena">BAN</button>`
        : '';
    const readyBadge = p.isHost
      ? `<span class="ready-tag is-ready">HOST</span>`
      : p.ready
        ? `<span class="ready-tag is-ready">READY</span>`
        : `<span class="ready-tag not-ready">WAITING</span>`;
    const fLabel = p.faction === 'spectator' ? 'SPEC' : p.faction.toUpperCase();
    const headHtml =
      p.faction === 'spectator'
        ? ''
        : `<img src="/assets/hd/${p.faction === 'mutant' ? 'head_mutant' : 'head_soldier'}.png" class="lobby-head-ico" alt="" />`;
    row.innerHTML = `
      <span class="lobby-player-wrap">${headHtml}<strong>${escapeHtml(p.name)}</strong></span>
      <span>${readyBadge}<span class="faction-tag ${p.faction}">${fLabel}</span>${hostBtnHtml}${kickHtml}</span>
    `;
    const hBtn = row.querySelector<HTMLButtonElement>('.host-btn');
    if (hBtn) {
      hBtn.addEventListener('click', () => net.transferHost(hBtn.dataset.host!));
    }
    const kBtn = row.querySelector<HTMLButtonElement>('.kick-btn');
    if (kBtn) {
      kBtn.addEventListener('click', () => net.kickPlayer(kBtn.dataset.kick!));
    }
    const bBtn = row.querySelector<HTMLButtonElement>('.ban-btn');
    if (bBtn) {
      bBtn.addEventListener('click', () => net.banPlayer(bBtn.dataset.ban!));
    }
    rmPlayers.appendChild(row);
  }

  const meInRoom = room.players.find((p) => p.clientId === net.clientId);
  const allReady = readyCount >= room.players.length;
  rmReadySummary.textContent = `READY ${readyCount}/${room.players.length}`;
  rmReadySummary.classList.toggle('waiting', !allReady);

  rmHostControls.classList.toggle('hidden', !isHost);
  btnMpStart.classList.toggle('hidden', !isHost);
  btnAutoBalance.classList.toggle('hidden', !isHost);
  btnMpReady.classList.toggle('hidden', isHost);
  if (!isHost && meInRoom) {
    btnMpReady.textContent = meInRoom.ready ? '✓ READY (CANCEL)' : 'READY UP!';
    btnMpReady.classList.toggle('is-ready-btn', meInRoom.ready);
  }

  if (isHost) {
    const isLms = room.config.mode === 4 || room.config.mode === 5;
    const isGunGame = room.config.mode === 6;
    const isInfection = room.config.mode === 10;
    const isInstagib = (room.config.mutator ?? 'classic') === 'instagib';

    rmValMode.textContent = MODE_NAMES[room.config.mode].en.toUpperCase();
    rmValMutator.textContent = MUTATOR_NAMES[room.config.mutator ?? 'classic'];
    rmRowWeapons.classList.toggle('hidden', isGunGame || isInfection || isInstagib);
    rmValWeapons.textContent = WEAPON_LOADOUT_NAMES[room.config.weaponLoadout ?? 'all'];
    rmValAirdrops.textContent = AIRDROP_MODE_NAMES[room.config.airdrops ?? 'normal'];
    rmValPhys.textContent = room.config.enhancedPhysics ? 'ENHANCED' : 'CLASSIC';
    rmValMap.textContent = arenaLabel(room.config.mapIndex);
    rmValPlayers.textContent = String(room.config.playerCount);
    const sc = Math.max(1, Math.min(room.config.playerCount - 1, room.config.soldierCount));
    rmRowBalance.classList.toggle('hidden', !isTeamMode(room.config.mode));
    rmValBalance.textContent = `${sc}S VS ${room.config.playerCount - sc}M`;
    rmRowLimit.classList.toggle('hidden', false);
    const lim =
      room.config.mode === 2
        ? room.config.deathLimit
        : room.config.mode === 3
          ? room.config.flagLimit
          : isLms || isInfection
            ? room.config.roundLimit
            : room.config.fragLimit;
    const gunK = Math.max(2, Math.min(6, room.config.gunKillsPerTier ?? 3));
    rmValLimit.textContent = isGunGame
      ? `${gunK} KILLS/TIER`
      : isInfection
        ? `${lim} RDS`
        : lim === 0
          ? 'TIME ONLY'
          : String(lim);
    rmRowDiff.classList.toggle('hidden', !room.fillBots);
    rmValDiff.textContent = BOT_DIFF_NAMES[room.config.botDifficulty ?? 'normal'];
    rmRowRespawn.classList.toggle('hidden', isLms || isInfection);
    rmValRespawn.textContent = `${room.config.respawnDelaySec ?? 10} SEC`;
    rmValBots.textContent = room.fillBots ? 'ON' : 'OFF';
  }
}

function isStaticCdnHost(): boolean {
  const h = window.location.hostname.toLowerCase();
  return (
    h.endsWith('.pages.dev') ||
    h.endsWith('.github.io') ||
    h.endsWith('.netlify.app') ||
    h.endsWith('.vercel.app') ||
    h.endsWith('.cloudflarepages.dev')
  );
}

function setupMultiplayer(): void {
  // Seamless Auto-Reconnect State (survives Wi-Fi -> 4G drops and restores live match + exact score!)
  let lastActiveMpSession: {
    serverUrl: string;
    roomCode: string;
    password: string;
    faction: LobbyFaction;
  } | null = null;
  let reconnectTimer = 0;
  let reconnectAttempts = 0;
  let isAutoReconnecting = false;

  const cancelAutoReconnect = (): void => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    }
    reconnectAttempts = 0;
    isAutoReconnecting = false;
  };

  const triggerAutoReconnectAttempt = (): void => {
    if (!lastActiveMpSession || net.isP2P) {
      cancelAutoReconnect();
      return;
    }
    if (net.status === 'connected' || net.status === 'connecting') return;
    if (reconnectAttempts >= 10) {
      lastActiveMpSession = null;
      cancelAutoReconnect();
      showMpError('RECONNECT FAILED — SERVER UNREACHABLE');
      return;
    }
    reconnectAttempts++;
    isAutoReconnecting = true;
    showMpError(`CONNECTION LOST — RECONNECTING (${reconnectAttempts}/10)...`);
    net.connect(lastActiveMpSession.serverUrl || undefined);
  };

  window.addEventListener('online', () => {
    if (lastActiveMpSession && net.status === 'disconnected' && !net.isP2P) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = 0;
      }
      triggerAutoReconnectAttempt();
    }
  });

  net = new MultiplayerClient({
    onStatusChange: (status) => {
      const p2pStandby = status === 'disconnected' && !mpServerUrl.value.trim() && isStaticCdnHost();
      mpLed.textContent =
        status === 'connected'
          ? net.isP2P
            ? 'P2P LIVE'
            : 'ONLINE'
          : status === 'connecting'
            ? isAutoReconnecting
              ? 'RECONNECTING...'
              : 'CONNECTING...'
            : p2pStandby
              ? 'P2P READY'
              : 'OFFLINE';
      mpLed.className = `led-status ${
        status === 'connected'
          ? 'online'
          : status === 'connecting'
            ? 'connecting'
            : p2pStandby
              ? 'p2p-ready'
              : 'offline'
      }`;
      if (status === 'disconnected') {
        const droppedRoom = currentRoom && !net.isP2P ? lastActiveMpSession : (isAutoReconnecting ? lastActiveMpSession : null);
        currentRoom = null;
        mpRoomView.classList.add('hidden');
        mpBrowserView.classList.remove('hidden');
        mpBrowserActions.classList.remove('hidden');
        if (appView === 'playing_mp') {
          setAppView('mp_lobby');
        }
        if (droppedRoom && !net.isP2P && reconnectAttempts < 10) {
          isAutoReconnecting = true;
          showMpError(`CONNECTION LOST — AUTO-RECONNECTING TO [${droppedRoom.roomCode}]...`);
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = 0;
            triggerAutoReconnectAttempt();
          }, 2000);
        } else if (appView === 'mp_lobby' && isAutoReconnecting) {
          cancelAutoReconnect();
          showMpError('DISCONNECTED FROM SERVER');
        }
      }
    },
    onWelcome: (_id, lanUrls) => {
      if (lanUrls.length > 0) {
        const firstUrl = lanUrls[0];
        mpLanStrip.innerHTML = `
          <span>LAN SERVER: <code>${firstUrl}</code></span>
          <button id="btn-copy-lan" class="metal-mini-btn">COPY URL</button>
        `;
        mpLanStrip.classList.remove('hidden');
        document.getElementById('btn-copy-lan')?.addEventListener('click', () => {
          navigator.clipboard?.writeText(firstUrl).catch(() => {});
        });
      }
      net.listRooms();
      if (isAutoReconnecting && lastActiveMpSession) {
        const sess = lastActiveMpSession;
        cancelAutoReconnect();
        mpJoinCode.value = sess.roomCode;
        net.joinRoom(sess.roomCode, mpName.value.trim() || profile.callsign, sess.faction, sess.password);
        return;
      }
      if (pendingInviteCode) {
        const code = pendingInviteCode;
        pendingInviteCode = null;
        mpJoinCode.value = code;
        net.joinRoom(code, mpName.value.trim() || profile.callsign, mpHostState.faction);
      }
    },
    onRoomList: (rooms) => renderRoomList(rooms),
    onRoomState: (room) => {
      if (!net.isP2P) {
        const me = room.players.find((p) => p.clientId === net.clientId);
        lastActiveMpSession = {
          serverUrl: mpServerUrl.value.trim(),
          roomCode: room.code,
          password: mpJoinPass.value.trim(),
          faction: me?.faction ?? mpHostState.faction,
        };
      }
      renderRoomState(room);
      if (room.status === 'lobby' && appView === 'playing_mp') {
        setAppView('mp_lobby');
      }
    },
    onRoomLeft: () => {
      lastActiveMpSession = null;
      cancelAutoReconnect();
      currentRoom = null;
      chatHistory = [];
      rmChatLog.innerHTML = '';
      mpRoomView.classList.add('hidden');
      mpBrowserView.classList.remove('hidden');
      mpBrowserActions.classList.remove('hidden');
      if (appView === 'playing_mp') setAppView('mp_lobby');
      net.listRooms();
    },
    onMatchStarted: (mapIndex, mode, slot) => {
      lastMpMapIndex = mapIndex;
      lastMpMode = mode;
      bgTheme = (mapIndex % 4) as 0 | 1 | 2 | 3;
      tileTheme = (mapIndex % 4) as 0 | 1 | 2 | 3;
      activeLevel = loadLevelData(assets.data, mapIndex, mode);
      predictor.reset(activeLevel);
      mySlot = slot;
      spectateSlot = -1;
      prevSnap = null;
      currSnap = null;
      mpSnapBuffer = [];
      mpLastSnapRecvMs = 0;
      mpJitterMs = 8;
      mpPredictedWeapon = null;
      mpPredictedWeaponUntil = 0;
      mpLastEdgeMask = 0;
      mpLastEdgeSendMs = 0;
      mpLastLocalPredFireMs = 0;
      mpLocalFireCooldownUntil = 0;
      lastAnnouncedId = 0;
      showScoreboard = false;
      renderer.resetCamera();
      dismissDeploySplash();
      // Multiplayer drops everyone into the arena simultaneously with synchronized 3-2-1-FIGHT countdown!
      setAppView('playing_mp');
      void reportPresence({ matchStarted: true, force: true });
      audio.playArenaMusic(mapIndex);
    },
    onSnapshot: (snap, slot, ackSeq) => {
      const recvMs = performance.now();
      if (mpLastSnapRecvMs > 0) {
        const gap = recvMs - mpLastSnapRecvMs;
        const dev = Math.abs(gap - GAME_TICK_MS);
        mpJitterMs = mpJitterMs * 0.85 + Math.min(80, dev) * 0.15;
      }
      mpLastSnapRecvMs = recvMs;
      mpSnapBuffer.push({ snap, recvMs });
      if (mpSnapBuffer.length > 6) mpSnapBuffer.shift();
      prevSnap = currSnap;
      currSnap = snap;
      mySlot = slot;
      lastSnapTime = recvMs;
      predictor.reconcile(snap, slot, ackSeq);
      processSnapshotAudioAndEvents(snap);
    },
    onChat: (msg) => {
      appendChatMessage(msg);
      if (msg.faction === 'system' && msg.text.toLowerCase().includes('joined')) {
        audio?.playPlayerJoin();
      }
    },
    onVoteState: (vote) => renderVoteState(vote),
    onError: (msg) => showMpError(msg),
    onPing: () => {},
  });

  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  const urlP2P = params.get('p2p');
  if (urlRoom) {
    pendingInviteCode = urlRoom.trim().toUpperCase();
    mpJoinCode.value = pendingInviteCode;
  } else if (urlP2P) {
    mpP2PCode.value = urlP2P.trim().toUpperCase();
    setMpTab('p2p');
  }
}

function cycleArray<T>(arr: readonly T[], cur: T, dir: number): T {
  const idx = arr.indexOf(cur);
  return arr[(idx + dir + arr.length) % arr.length];
}

function handleStepper(step: string, dir: number): void {
  if (step.startsWith('sp-')) lastFocusedSpStep = step;
  switch (step) {
    case 'sp-mode': {
      const wasTeam = isTeamMode(spState.mode);
      spState.mode = ((spState.mode + dir + TOTAL_MODES) % TOTAL_MODES) as GameMode;
      if (!wasTeam && isTeamMode(spState.mode)) {
        spState.soldierCount = spState.players >> 1;
      }
      // Smart mode-appropriate default score targets so KOTH & Juggernaut last a full thrilling match!
      if (spState.mode === 7 || spState.mode === 8) {
        if (spState.limit > 0 && spState.limit < 50) spState.limit = 75;
      } else if (spState.mode === 9) {
        if (spState.limit > 0 && spState.limit < 25) spState.limit = 30;
      } else if (spState.mode === 10) {
        spState.limit = 3;
        spState.timeMin = 3;
      } else if (spState.mode === 4 || spState.mode === 5) {
        if (spState.limit === 0 || spState.limit > 15) spState.limit = 5;
      } else if (spState.mode === 3) {
        if (spState.limit === 0 || spState.limit > 10) spState.limit = 5;
      } else if (spState.limit > 50) {
        spState.limit = 15;
      }
      syncSpUi();
      break;
    }
    case 'sp-map': {
      const valid = getValidMapsForMode(spState.mode);
      spState.mapIndex = cycleArray(valid, spState.mapIndex, dir);
      syncSpUi();
      break;
    }
    case 'sp-players': {
      spState.players = Math.max(2, Math.min(MAX_PLAYERS, spState.players + dir * 2));
      spState.soldierCount = spState.players >> 1; // Always equal 50/50 by default when changing player count
      syncSpUi();
      break;
    }
    case 'sp-balance':
      spState.soldierCount = Math.max(1, Math.min(spState.players - 1, spState.soldierCount + dir));
      syncSpUi();
      break;
    case 'sp-limit': {
      if (spState.mode === 6) {
        spState.gunKillsPerTier = Math.max(2, Math.min(6, spState.gunKillsPerTier + dir));
        syncSpUi();
        break;
      }
      const isKoth = spState.mode === 7 || spState.mode === 8;
      const isLmsOrCtf = spState.mode === 3 || spState.mode === 4 || spState.mode === 5 || spState.mode === 10;
      const stepVal = isKoth ? 25 : isLmsOrCtf ? 1 : 5;
      const minVal = isLmsOrCtf ? 1 : 0; // 0 = TIME ONLY (pure match timer!)
      const maxVal = isKoth ? 250 : isLmsOrCtf ? 20 : 100;
      spState.limit = Math.max(minVal, Math.min(maxVal, spState.limit + dir * stepVal));
      syncSpUi();
      break;
    }
    case 'sp-time':
      spState.timeMin = Math.max(1, Math.min(30, spState.timeMin + dir));
      syncSpUi();
      break;
    case 'sp-mutator':
      spState.mutator = cycleArray(getValidMutatorsForMode(spState.mode), spState.mutator, dir);
      syncSpUi();
      break;
    case 'sp-phys':
      spState.enhancedPhysics = !spState.enhancedPhysics;
      syncSpUi();
      break;
    case 'sp-diff':
      spState.botDifficulty = cycleArray(BOT_DIFFS, spState.botDifficulty, dir);
      syncSpUi();
      break;
    case 'sp-respawn':
      spState.respawnDelaySec = cycleArray(RESPAWN_DELAYS, spState.respawnDelaySec as (typeof RESPAWN_DELAYS)[number], dir);
      syncSpUi();
      break;
    case 'sp-weapons':
      spState.weaponLoadout = cycleArray(WEAPON_LOADOUTS, spState.weaponLoadout, dir);
      syncSpUi();
      break;
    case 'sp-airdrops':
      spState.airdrops = cycleArray(AIRDROP_MODES, spState.airdrops, dir);
      syncSpUi();
      break;

    case 'mp-mode': {
      const wasTeam = isTeamMode(mpHostState.mode);
      mpHostState.mode = ((mpHostState.mode + dir + TOTAL_MODES) % TOTAL_MODES) as GameMode;
      if (!wasTeam && isTeamMode(mpHostState.mode)) {
        mpHostState.soldierCount = mpHostState.players >> 1;
      }
      syncMpHostUi();
      break;
    }
    case 'mp-map': {
      const valid = getValidMapsForMode(mpHostState.mode);
      mpHostState.mapIndex = cycleArray(valid, mpHostState.mapIndex, dir);
      syncMpHostUi();
      break;
    }
    case 'mp-players': {
      mpHostState.players = Math.max(2, Math.min(MAX_PLAYERS, mpHostState.players + dir * 2));
      mpHostState.soldierCount = mpHostState.players >> 1; // Always equal 50/50 by default
      syncMpHostUi();
      break;
    }
    case 'mp-balance':
      mpHostState.soldierCount = Math.max(1, Math.min(mpHostState.players - 1, mpHostState.soldierCount + dir));
      syncMpHostUi();
      break;
    case 'mp-faction':
      mpHostState.faction = cycleArray(['soldier', 'mutant', 'spectator'] as const, mpHostState.faction, dir);
      if (mpHostState.faction !== 'spectator') {
        profile.faction = mpHostState.faction;
        saveProfile();
      }
      syncMpHostUi();
      break;
    case 'mp-mutator':
      mpHostState.mutator = cycleArray(getValidMutatorsForMode(mpHostState.mode), mpHostState.mutator, dir);
      syncMpHostUi();
      break;
    case 'mp-weapons':
      mpHostState.weaponLoadout = cycleArray(WEAPON_LOADOUTS, mpHostState.weaponLoadout, dir);
      syncMpHostUi();
      break;
    case 'mp-airdrops':
      mpHostState.airdrops = cycleArray(AIRDROP_MODES, mpHostState.airdrops, dir);
      syncMpHostUi();
      break;
    case 'mp-phys':
      mpHostState.enhancedPhysics = !mpHostState.enhancedPhysics;
      syncMpHostUi();
      break;
    case 'mp-respawn':
      mpHostState.respawnDelaySec = cycleArray(RESPAWN_DELAYS, mpHostState.respawnDelaySec as (typeof RESPAWN_DELAYS)[number], dir);
      syncMpHostUi();
      break;
    case 'mp-bots':
      mpHostState.fillBots = !mpHostState.fillBots;
      syncMpHostUi();
      break;

    case 'rm-mode':
      if (currentRoom) {
        const wasTeam = isTeamMode(currentRoom.config.mode);
        const nextMode = ((currentRoom.config.mode + dir + TOTAL_MODES) % TOTAL_MODES) as GameMode;
        const valid = getValidMapsForMode(nextMode);
        const mapIndex = valid.includes(currentRoom.config.mapIndex) ? currentRoom.config.mapIndex : valid[0];
        const nextMut: Mutator =
          (nextMode === 6 || nextMode === 10) && currentRoom.config.mutator === 'instagib'
            ? 'classic'
            : (currentRoom.config.mutator ?? 'classic');
        if (!wasTeam && isTeamMode(nextMode)) {
          const half = currentRoom.config.playerCount >> 1;
          net.updateRoom({ mode: nextMode, mapIndex, mutator: nextMut, soldierCount: half, mutantCount: currentRoom.config.playerCount - half });
        } else {
          net.updateRoom({ mode: nextMode, mapIndex, mutator: nextMut });
        }
      }
      break;
    case 'rm-mutator':
      if (currentRoom) {
        const validMuts = getValidMutatorsForMode(currentRoom.config.mode);
        net.updateRoom({ mutator: cycleArray(validMuts, currentRoom.config.mutator ?? 'classic', dir) });
      }
      break;
    case 'rm-weapons':
      if (currentRoom) {
        net.updateRoom({
          weaponLoadout: cycleArray(WEAPON_LOADOUTS, currentRoom.config.weaponLoadout ?? 'all', dir),
        });
      }
      break;
    case 'rm-airdrops':
      if (currentRoom) {
        net.updateRoom({
          airdrops: cycleArray(AIRDROP_MODES, currentRoom.config.airdrops ?? 'normal', dir),
        });
      }
      break;
    case 'rm-phys':
      if (currentRoom) {
        net.updateRoom({ enhancedPhysics: !currentRoom.config.enhancedPhysics });
      }
      break;
    case 'rm-diff':
      if (currentRoom) {
        net.updateRoom({ botDifficulty: cycleArray(BOT_DIFFS, currentRoom.config.botDifficulty ?? 'normal', dir) });
      }
      break;
    case 'rm-respawn':
      if (currentRoom) {
        const curSec = (currentRoom.config.respawnDelaySec ?? 10) as (typeof RESPAWN_DELAYS)[number];
        const curMatch = RESPAWN_DELAYS.includes(curSec) ? curSec : 10;
        net.updateRoom({ respawnDelaySec: cycleArray(RESPAWN_DELAYS, curMatch, dir) });
      }
      break;
    case 'rm-map':
      if (currentRoom) {
        const valid = getValidMapsForMode(currentRoom.config.mode);
        net.updateRoom({ mapIndex: cycleArray(valid, currentRoom.config.mapIndex, dir) });
      }
      break;
    case 'rm-players':
      if (currentRoom) {
        const p = Math.max(2, Math.min(MAX_PLAYERS, currentRoom.config.playerCount + dir * 2));
        const sc = p >> 1; // Always equal 50/50 by default when changing slot count
        net.updateRoom({ playerCount: p, soldierCount: sc, mutantCount: p - sc });
      }
      break;
    case 'rm-balance':
      if (currentRoom) {
        const p = currentRoom.config.playerCount;
        const sc = Math.max(1, Math.min(p - 1, currentRoom.config.soldierCount + dir));
        net.updateRoom({ soldierCount: sc, mutantCount: p - sc });
      }
      break;
    case 'rm-limit':
      if (currentRoom) {
        const m = currentRoom.config.mode;
        if (m === 6) {
          const curK = Math.max(2, Math.min(6, currentRoom.config.gunKillsPerTier ?? 3));
          const nextK = Math.max(2, Math.min(6, curK + dir));
          net.updateRoom({ gunKillsPerTier: nextK });
          break;
        }
        const isKoth = m === 7 || m === 8;
        const isLmsOrCtf = m === 3 || m === 4 || m === 5 || m === 10;
        const cur =
          m === 2
            ? currentRoom.config.deathLimit
            : m === 3
              ? currentRoom.config.flagLimit
              : m === 4 || m === 5 || m === 10
                ? currentRoom.config.roundLimit
                : currentRoom.config.fragLimit;
        const stepVal = isKoth ? 25 : isLmsOrCtf ? 1 : 5;
        const minVal = isLmsOrCtf ? 1 : 0;
        const maxVal = isKoth ? 250 : isLmsOrCtf ? 20 : 100;
        const lim = Math.max(minVal, Math.min(maxVal, cur + dir * stepVal));
        net.updateRoom({ fragLimit: lim, deathLimit: lim, flagLimit: lim, roundLimit: lim });
      }
      break;
    case 'rm-bots':
      if (currentRoom) {
        net.updateRoom(undefined, !currentRoom.fillBots);
      }
      break;

    case 'opt-hd':
      profile.hdMode = !profile.hdMode;
      saveProfile();
      updateCanvasSize();
      syncOptionsUi();
      break;
    case 'opt-wide':
      profile.viewportMode = cycleArray(['auto', '16:9', 'classic'] as const, profile.viewportMode, dir);
      saveProfile();
      updateCanvasSize();
      renderer.resetCamera();
      syncOptionsUi();
      break;
    case 'opt-cam':
      profile.cameraMode = profile.cameraMode === 'classic' ? 'centered' : 'classic';
      saveProfile();
      renderer.resetCamera();
      syncOptionsUi();
      break;
    case 'opt-zoom':
      profile.cameraZoom = cycleArray(['wide', 'balanced', 'close'] as const, profile.cameraZoom ?? 'wide', dir);
      saveProfile();
      updateCanvasSize();
      renderer.resetCamera();
      syncOptionsUi();
      break;
    case 'opt-fps':
      profile.fpsCap = cycleArray(FPS_CAPS, profile.fpsCap, dir);
      profile.smoothInterp = profile.fpsCap > 13;
      saveProfile();
      syncOptionsUi();
      break;
    case 'opt-fx':
      profile.enhancedFx = !profile.enhancedFx;
      saveProfile();
      syncOptionsUi();
      break;
    case 'opt-blood':
      profile.bloodMode = cycleArray(['bloody', 'classic', 'off'] as const, profile.bloodMode, dir);
      saveProfile();
      syncOptionsUi();
      break;
    case 'opt-radar':
      profile.showRadar = !profile.showRadar;
      saveProfile();
      syncOptionsUi();
      break;
    case 'opt-touch':
      profile.touchPadMode = cycleArray(['auto', 'on', 'off'] as const, profile.touchPadMode, dir);
      saveProfile();
      syncOptionsUi();
      syncTouchUi();
      updateCanvasSize();
      break;
  }
}

function wireEvents(): void {
  mpName.value = profile.callsign;
  const syncCallsignFromInput = () => {
    const cleaned = mpName.value.trim().slice(0, 14);
    if (cleaned) {
      profile.callsign = cleaned;
      saveProfile();
    }
  };
  mpName.addEventListener('input', syncCallsignFromInput);
  mpName.addEventListener('change', () => {
    const cleaned = mpName.value.trim().slice(0, 14);
    profile.callsign = cleaned || generateRandomCallsign();
    mpName.value = profile.callsign;
    saveProfile();
  });

  syncSpUi();
  syncMpHostUi();
  syncOptionsUi();
  syncCareerUi();

  // Prevent accidental / unfair browser Ctrl+Wheel zoom during gameplay (especially Multiplayer!)
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey && (appView === 'playing_sp' || appView === 'playing_mp')) {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  // Global Studio UI Click SFX + Instant Audio Unlock on First User Interaction
  document.addEventListener('pointerdown', (e) => {
    audio?.unlock();
    const el = (e.target as HTMLElement | null)?.closest(
      '.tt-btn, .bulkhead-btn, .metal-mini-btn, .st-arrow, .fighter-slot, .vote-card'
    );
    if (el) {
      audio?.playUiClick();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.st-arrow').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.unlock();
      handleStepper(btn.dataset.step!, Number(btn.dataset.dir));
    });
  });

  // Touch controls scale slider (75% - 150% for phones & large tablets!)
  optTouchSize.addEventListener('input', () => {
    profile.touchScale = Math.max(75, Math.min(150, Number(optTouchSize.value) || 100));
    syncTouchUi();
    saveProfile();
    syncOptionsUi();
  });

  // Audio volume sliders
  optSfxVol.addEventListener('input', () => {
    profile.sfxVol = Number(optSfxVol.value);
    applyAudioVolumes();
    saveProfile();
    syncOptionsUi();
  });
  optMusVol.addEventListener('input', () => {
    profile.musVol = Number(optMusVol.value);
    applyAudioVolumes();
    saveProfile();
    syncOptionsUi();
  });
  optAnnVol.addEventListener('input', () => {
    profile.annVol = Number(optAnnVol.value);
    applyAudioVolumes();
    saveProfile();
    syncOptionsUi();
  });

  // Title Menu
  menuBtnSp.addEventListener('click', () => {
    audio.unlock();
    setAppView('sp_setup');
    syncSpUi();
  });
  menuBtnMp.addEventListener('click', () => {
    audio.unlock();
    setAppView('mp_lobby');
    syncMpHostUi();
    if (net.status === 'disconnected') {
      if (isStaticCdnHost() && !mpServerUrl.value.trim()) {
        mpLed.textContent = 'P2P READY';
        mpLed.className = 'led-status p2p-ready';
        setMpTab('p2p');
      } else {
        net.connect(mpServerUrl.value);
      }
    } else {
      net.listRooms();
    }
  });
  menuBtnOptions.addEventListener('click', () => {
    audio.unlock();
    openOptions(true);
  });

  // SP Setup
  spPickSoldier.addEventListener('click', () => {
    spState.faction = 'soldier';
    profile.faction = 'soldier';
    saveProfile();
    syncSpUi();
  });
  spPickMutant.addEventListener('click', () => {
    spState.faction = 'mutant';
    profile.faction = 'mutant';
    saveProfile();
    syncSpUi();
  });
  spBtnBack.addEventListener('click', () => setAppView('title'));
  spBtnFight.addEventListener('click', () => {
    audio.unlock();
    const cfg: MatchConfig = {
      ...DEFAULT_MATCH_CONFIG,
      mode: spState.mode,
      mapIndex: spState.mapIndex,
      playerCount: spState.players,
      soldierCount: spState.soldierCount,
      mutantCount: spState.players - spState.soldierCount,
      fragLimit: spState.limit,
      deathLimit: spState.limit,
      flagLimit: spState.limit,
      roundLimit: spState.limit,
      timeLimitMin: spState.timeMin,
      localIsSoldier: spState.faction === 'soldier',
      mutator: spState.mutator,
      enhancedPhysics: spState.enhancedPhysics,
      botDifficulty: spState.botDifficulty,
      respawnDelaySec: spState.respawnDelaySec,
      weaponLoadout: spState.weaponLoadout,
      airdrops: spState.airdrops,
      gunKillsPerTier: spState.gunKillsPerTier,
    };
    startSinglePlayer(cfg);
  });

  // MP Lobby
  mpBtnBack.addEventListener('click', () => setAppView('title'));
  btnMpConnect.addEventListener('click', () => {
    audio.unlock();
    net.connect(mpServerUrl.value);
  });
  btnRefreshRooms.addEventListener('click', () => net.listRooms());
  btnCreateRoom.addEventListener('click', () => {
    audio.unlock();
    if (net.status !== 'connected' || net.isP2P) {
      showMpError('CONNECT TO DEDICATED SERVER FIRST (OR USE HOST P2P)');
      return;
    }
    chatHistory = [];
    rmChatLog.innerHTML = '';
    const cfg: MatchConfig = {
      ...DEFAULT_MATCH_CONFIG,
      mode: mpHostState.mode,
      mapIndex: mpHostState.mapIndex,
      playerCount: mpHostState.players,
      soldierCount: mpHostState.soldierCount,
      mutantCount: mpHostState.players - mpHostState.soldierCount,
      mutator: mpHostState.mutator,
      weaponLoadout: mpHostState.weaponLoadout,
      airdrops: mpHostState.airdrops,
      enhancedPhysics: mpHostState.enhancedPhysics,
      respawnDelaySec: mpHostState.respawnDelaySec,
    };
    net.createRoom(
      mpName.value.trim() || profile.callsign,
      mpRoomName.value || 'LAN ARENA',
      mpHostState.faction,
      mpHostState.fillBots,
      cfg,
      mpRoomPass.value.trim()
    );
  });

  btnHostP2P.addEventListener('click', () => {
    audio.unlock();
    chatHistory = [];
    rmChatLog.innerHTML = '';
    const cfg: MatchConfig = {
      ...DEFAULT_MATCH_CONFIG,
      mode: mpHostState.mode,
      mapIndex: mpHostState.mapIndex,
      playerCount: Math.min(16, mpHostState.players),
      soldierCount: Math.min(15, mpHostState.soldierCount),
      mutantCount: Math.max(1, Math.min(16, mpHostState.players) - Math.min(15, mpHostState.soldierCount)),
      mutator: mpHostState.mutator,
      weaponLoadout: mpHostState.weaponLoadout,
      airdrops: mpHostState.airdrops,
      enhancedPhysics: mpHostState.enhancedPhysics,
      respawnDelaySec: mpHostState.respawnDelaySec,
    };
    void net.hostP2P(
      getMasterBaseUrl(),
      assets.data,
      mpName.value.trim() || profile.callsign,
      mpRoomName.value || 'P2P ARENA',
      mpHostState.faction,
      mpHostState.fillBots,
      cfg,
      mpRoomPass.value.trim()
    );
  });

  mpTabArenas.addEventListener('click', () => setMpTab('arenas'));
  mpTabGlobal.addEventListener('click', () => setMpTab('global'));
  mpTabP2P.addEventListener('click', () => setMpTab('p2p'));
  btnScanGlobal.addEventListener('click', () => void scanGlobalServers());

  btnJoinCode.addEventListener('click', () => {
    audio.unlock();
    if (!mpJoinCode.value.trim()) return;
    net.joinRoom(mpJoinCode.value, mpName.value.trim() || profile.callsign, mpHostState.faction, mpJoinPass.value.trim());
  });

  btnJoinP2P.addEventListener('click', () => {
    audio.unlock();
    const code = mpP2PCode.value.trim().toUpperCase();
    if (!code) {
      showMpError('ENTER A 4-CHARACTER P2P CODE FIRST.');
      return;
    }
    mpP2PStatus.textContent = `NEGOTIATING WEBRTC UDP CONNECTION TO [${code}]...`;
    void net
      .joinP2P(getMasterBaseUrl(), code, mpName.value.trim() || profile.callsign, mpHostState.faction, mpP2PPass.value.trim())
      .finally(() => {
        mpP2PStatus.textContent = 'READY FOR DIRECT PEER-TO-PEER CONNECTION';
      });
  });

  btnToggleLock.addEventListener('click', () => net.toggleLock());

  btnCopyInvite.addEventListener('click', () => {
    if (!currentRoom) return;
    const base = currentRoom.isP2P ? window.location.origin : (net.lanUrls[0] || window.location.origin);
    const param = currentRoom.isP2P ? 'p2p' : 'room';
    const inviteUrl = `${base}/?${param}=${currentRoom.code}`;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    btnCopyInvite.textContent = 'COPIED!';
    setTimeout(() => {
      btnCopyInvite.textContent = 'COPY INVITE LINK';
    }, 1800);
  });

  btnAutoBalance.addEventListener('click', () => net.autoBalance());

  const sendLobbyChat = () => {
    const txt = rmChatInput.value.trim();
    if (!txt) return;
    net.sendChat(txt, false);
    rmChatInput.value = '';
  };
  rmChatSend.addEventListener('click', sendLobbyChat);
  rmChatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendLobbyChat();
    }
  });

  ingameChatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const txt = ingameChatInput.value.trim();
      if (txt && appView === 'playing_mp') {
        net.sendChat(txt, chatTeamMode);
      }
      setChatOpen(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setChatOpen(false);
    }
  });

  btnRmSoldier.addEventListener('click', () => net.setFaction('soldier'));
  btnRmMutant.addEventListener('click', () => net.setFaction('mutant'));
  btnRmSpectator.addEventListener('click', () => net.setFaction('spectator'));
  btnMpReady.addEventListener('click', () => {
    audio.unlock();
    net.toggleReady();
  });
  btnLeaveRoom.addEventListener('click', () => net.leaveRoom());
  btnMpStart.addEventListener('click', () => {
    audio.unlock();
    net.startMatch();
  });

  // On-Screen Spectate Prev / Next Buttons
  specBtnPrev.addEventListener('click', (e) => {
    e.stopPropagation();
    haptic(10);
    cycleSpectate(-1);
  });
  specBtnNext.addEventListener('click', (e) => {
    e.stopPropagation();
    haptic(10);
    cycleSpectate(1);
  });
  specBtnSkip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (
      appView === 'playing_sp' &&
      spEngine &&
      currSnap &&
      (currSnap.mode === 4 || currSnap.mode === 5) &&
      isSpectatingNow()
    ) {
      if (spEngine.skipLmsRound()) {
        audio?.playUiClick();
        haptic(14);
        prevSnap = currSnap;
        currSnap = spEngine.getSnapshot();
        spectateSlot = -1;
        syncSpectateBar();
      }
    }
  });

  // Post-match buttons
  pmBtnExit.addEventListener('click', () => {
    if (appView === 'playing_sp') {
      setAppView('title');
    } else if (appView === 'playing_mp') {
      if (currentRoom && currentRoom.hostClientId === net.clientId) net.returnLobby();
      else net.leaveRoom();
      setAppView('mp_lobby');
    }
  });
  pmBtnRematch.addEventListener('click', () => {
    if (spEngine) startSinglePlayer({ ...spEngine.config });
  });
  pmBtnNext.addEventListener('click', () => {
    if (spEngine) {
      const valid = getValidMapsForMode(spEngine.config.mode);
      startSinglePlayer({
        ...spEngine.config,
        mapIndex: cycleArray(valid, spEngine.config.mapIndex, 1),
      });
    }
  });

  // Options
  optBtnFs.addEventListener('click', () => {
    void enterLandscapeFullscreen(true);
  });
  optBtnClose.addEventListener('click', () => openOptions(false));

  // Pause Menu
  btnHudPause.addEventListener('click', () => setPaused(!paused));
  pauseResume.addEventListener('click', () => setPaused(false));
  pauseLampOk.addEventListener('click', () => setPaused(false));
  pauseLampCancel.addEventListener('click', () => setPaused(false));
  pauseSound.addEventListener('click', () => {
    if (!audio) return;
    audio.setEnabled(!audio.enabled);
    pauseSound.textContent = audio.enabled ? 'SOUND ON' : 'SOUND OFF';
    if (audio.enabled) audio.playUiClick();
  });
  pauseScores.addEventListener('click', () => {
    // Keep Single Player paused while inspecting Stats (MP stays live as always!)
    setScoreboardVisible(true, true);
  });
  sbBtnBack.addEventListener('click', () => {
    setScoreboardVisible(false, false);
  });
  sbBtnClose.addEventListener('click', () => {
    audio?.playUiClick();
    haptic(8);
    setScoreboardVisible(false, false);
  });
  screenScoreboard.addEventListener('click', (e) => {
    if (e.target === screenScoreboard) {
      setScoreboardVisible(false, false);
    }
  });
  sbBtnResume.addEventListener('click', () => {
    setPaused(false);
  });
  pauseRestart.addEventListener('click', () => {
    setPaused(false);
    if (appView === 'playing_sp' && spEngine) {
      startSinglePlayer(spEngine.config);
    } else if (appView === 'playing_mp') {
      net.restartMatch();
    }
  });
  pauseOptions.addEventListener('click', () => openOptions(true));
  pauseExit.addEventListener('click', () => {
    setPaused(false);
    dismissDeploySplash();
    if (appView === 'playing_sp') {
      setAppView('title');
    } else if (appView === 'playing_mp') {
      if (currentRoom && currentRoom.hostClientId === net.clientId) {
        net.returnLobby();
      } else {
        net.leaveRoom();
      }
      setAppView('mp_lobby');
    }
  });

  // Deployment Loading Splash Skip on Click
  screenDeploy.addEventListener('click', () => dismissDeploySplash());

  // Tactical Intel Description Box (Dynamic live briefing for every mode & setting!)
  screenSp.querySelectorAll<HTMLElement>('.stepper-row').forEach((row) => {
    const arrow = row.querySelector<HTMLElement>('[data-step]');
    const stepKey = arrow?.dataset.step;
    const onFocus = () => {
      if (stepKey) updateSpIntel(stepKey);
      else if (row.dataset.intel) spIntelText.textContent = row.dataset.intel;
    };
    row.addEventListener('mouseenter', onFocus);
    row.addEventListener('focusin', onFocus);
    row.addEventListener('click', onFocus);
  });

  // Keyboard (capture phase so focused HUD buttons never swallow Esc!)
  document.addEventListener(
    'keydown',
    (e) => {
      const target = e.target as HTMLElement | null;
      const isEsc = e.key === 'Escape' || e.code === 'Escape';
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
        if (isEsc && chatOpen) {
          e.preventDefault();
          setChatOpen(false);
        }
        return;
      }

      audio?.unlock();

      if (deploySplashActive) {
        // Once 100% loaded, ANY key deploys! Before 100%, Space/Enter/Escape can still skip.
        if (deploySplashReady || e.code === 'Space' || e.code === 'Enter' || isEsc) {
          e.preventDefault();
          dismissDeploySplash();
        }
        return;
      }

      if (optionsOpen) {
        if (isEsc && !e.repeat) {
          e.preventDefault();
          openOptions(false);
        }
        return;
      }

      if (isEsc && !e.repeat) {
        if (appView === 'sp_setup') {
          e.preventDefault();
          setAppView('title');
          return;
        }
        if (appView === 'mp_lobby' && !currentRoom) {
          e.preventDefault();
          setAppView('title');
          return;
        }
      }

      if (appView === 'playing_sp' || appView === 'playing_mp') {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
          e.preventDefault();
        }
        if (isEsc && !e.repeat) {
          e.preventDefault();
          if (chatOpen) setChatOpen(false);
          else if (tauntPickerOpen) setTauntPickerOpen(false);
          else if (showScoreboard) setScoreboardVisible(false, false);
          else setPaused(!paused);
          return;
        }
        if (e.code === 'KeyP' && !e.repeat && !chatOpen && !postMatchShown) {
          e.preventDefault();
          setPaused(!paused);
          return;
        }
        if (paused || postMatchShown || chatOpen) return;

      // Universal Spectator Target Switching (Any mode when dead during respawn cooldown, LMS, or Spectator!)
      if (isSpectatingNow()) {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          cycleSpectate(-1);
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          cycleSpectate(1);
          return;
        }
        // Single Player ONLY: explicit Enter key to skip waiting in LMS / Team LMS after death-cam!
        if (
          e.code === 'Enter' &&
          appView === 'playing_sp' &&
          spEngine &&
          currSnap &&
          (currSnap.mode === 4 || currSnap.mode === 5)
        ) {
          e.preventDefault();
          if (spEngine.skipLmsRound()) {
            audio?.playUiClick();
            prevSnap = currSnap;
            currSnap = spEngine.getSnapshot();
            spectateSlot = -1;
            syncSpectateBar();
          }
          return;
        }
      }

      if (e.code === 'KeyT' && appView === 'playing_mp') {
        e.preventDefault();
        setChatOpen(true, false);
        return;
      }
      if (e.code === 'KeyY' && appView === 'playing_mp') {
        e.preventDefault();
        setChatOpen(true, true);
        return;
      }
      if (e.code === 'KeyF') {
        setTauntPickerOpen(false);
        sendPlayerTaunt();
        return;
      }
      if (e.code === 'KeyG' || e.code === 'KeyV') {
        e.preventDefault();
        setTauntPickerOpen(!tauntPickerOpen);
        return;
      }
      if (tauntPickerOpen && e.code >= 'Digit1' && e.code <= 'Digit8') {
        e.preventDefault();
        const pickIdx = Number(e.code.slice(5)) - 1;
        const list = getActiveQuickTaunts();
        if (list[pickIdx]) {
          audio?.playUiClick();
          sendPlayerTaunt(list[pickIdx]);
        }
        setTauntPickerOpen(false);
        return;
      }
      if (e.code === 'Tab') {
        setScoreboardVisible(true, false);
        return;
      }
      if (e.code === 'KeyQ') {
        if (!keysDown.has(e.code)) {
          switchWeaponPulse = true;
          switchWeaponDir = -1; // Q = Previous / Left weapon (CS style!)
        }
      }
      if (e.code === 'KeyE' || e.code === 'Digit0') {
        if (!keysDown.has(e.code)) {
          switchWeaponPulse = true;
          switchWeaponDir = 1; // E = Next / Right weapon (CS style!)
        }
      }
      if (e.code === 'KeyC') {
        if (!keysDown.has(e.code)) grenadePulse = true;
      }
      if ((e.code === 'KeyW' || e.code === 'ArrowUp') && !keysDown.has(e.code)) {
        jumpPulse = true;
      }
      if ((e.code === 'KeyS' || e.code === 'ArrowDown') && !keysDown.has(e.code)) {
        downPulse = true;
      }
      if ((e.code === 'Space' || e.code === 'KeyJ') && !keysDown.has(e.code)) {
        firePulse = true;
      }
      if (e.code >= 'Digit1' && e.code <= 'Digit6') {
        queuedWeaponSelect = Number(e.code.slice(5)) - 1;
      }
      keysDown.add(e.code);
    }
  }, true);

  let wasFullscreenPlaying = false;
  document.addEventListener('fullscreenchange', () => {
    const isFs = !!document.fullscreenElement;
    if (!isFs && wasFullscreenPlaying && (appView === 'playing_sp' || appView === 'playing_mp') && !paused && !optionsOpen && !postMatchShown) {
      setPaused(true);
    }
    wasFullscreenPlaying = isFs;
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Tab' && !scoreboardFromPause) setScoreboardVisible(false, false);
    keysDown.delete(e.code);
  });

  window.addEventListener('beforeunload', () => {
    audio?.suspend();
  });
  window.addEventListener('pagehide', () => {
    audio?.suspend();
  });

  window.addEventListener('blur', () => {
    keysDown.clear();
    clearTouchInputs();
    mouseFire = false;
    mouseJump = false;
    mouseGrenade = false;
    if (!scoreboardFromPause) setScoreboardVisible(false, false);
    tBtnScores.classList.remove('pressed');
  });

  window.addEventListener('resize', () => {
    syncTouchUi();
    updateCanvasSize();
  });
  window.addEventListener('orientationchange', () =>
    setTimeout(() => {
      syncTouchUi();
      updateCanvasSize();
    }, 80)
  );

  // Rotate-to-Landscape Hint Actions
  btnGoLandscape.addEventListener('click', () => {
    audio?.unlock();
    haptic(12);
    void enterLandscapeFullscreen(false);
  });
  btnDismissRotate.addEventListener('click', () => {
    rotateHintDismissed = true;
    rotateHint.classList.add('hidden');
  });

  // Suppress browser context menu (Desktop RMB & Android/Xiaomi Tablet long-press popup) everywhere outside text inputs!
  window.addEventListener(
    'contextmenu',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      e.preventDefault();
    },
    { capture: true }
  );
  // Mouse Controls (LMB = Fire or Next Spectate, RMB = Jump, Wheel = Weapon)
  canvas.addEventListener('mousedown', (e) => {
    if (performance.now() - lastTouchEventMs < 650) return;
    if ((appView !== 'playing_sp' && appView !== 'playing_mp') || paused || postMatchShown || chatOpen) return;
    audio?.unlock();
    if (isSpectatingNow()) {
      if (e.button === 0) cycleSpectate(1);
      else if (e.button === 2) cycleSpectate(-1);
      return;
    }
    if (e.button === 0) mouseFire = true;
    else if (e.button === 1) {
      e.preventDefault();
      mouseGrenade = true;
      grenadePulse = true;
    } else if (e.button === 2) mouseJump = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseFire = false;
    else if (e.button === 1) mouseGrenade = false;
    else if (e.button === 2) mouseJump = false;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if ((appView !== 'playing_sp' && appView !== 'playing_mp') || paused || postMatchShown || chatOpen) return;
      e.preventDefault();
      if (Math.abs(e.deltaY) > 4) {
        switchWeaponPulse = true;
        switchWeaponDir = e.deltaY > 0 ? 1 : -1;
      }
    },
    { passive: false }
  );

  // Pro Multi-Touch Unified 8-Way Sliding D-Pad (Left <-> Right <-> Up-Jump / Double-Jump <-> Taller Down!)
  // Slide thumb UP while running Left/Right to jump; dip slightly & push back UP without lifting finger for instant Double-Jump!
  let dpadPointerId: number | null = null;
  const applyLeftCluster = (clientX: number, clientY: number, isInitialTap: boolean): void => {
    const dpadRect = touchDpadZone.getBoundingClientRect();
    const upRect = tPadUp.getBoundingClientRect();
    const downRect = tPadDown.getBoundingClientRect();
    const centerX = dpadRect.left + dpadRect.width * 0.5;
    const isLeft = clientX < centerX;

    const prevLeft = touchDown.has('left');
    const prevRight = touchDown.has('right');
    const prevJump = touchDown.has('jump');
    const prevDown = touchDown.has('down');

    // Crisp 6px hysteresis band on Jump threshold so dip-and-push Double-Jump feels razor-sharp with zero edge jitter!
    const jumpEnterY = dpadRect.top + 5;
    const jumpExitY = dpadRect.top + 11;
    const isJumpZone = prevJump ? clientY <= jumpExitY : clientY <= jumpEnterY;

    const downEnterY = dpadRect.bottom - 5;
    const downExitY = dpadRect.bottom - 11;
    const isDownZone = !isJumpZone && (prevDown ? clientY >= downExitY : clientY >= downEnterY);

    // When spectating, tapping left/right cycles camera target
    if (isInitialTap && isSpectatingNow() && !isDownZone && !isJumpZone) {
      cycleSpectate(isLeft ? -1 : 1);
      haptic(10);
      return;
    }

    // Seamless UP-JUMP trigger (supports both vertical straight jump & diagonal Up-Left / Up-Right running jumps + mid-air double-jump!)
    if (isJumpZone) {
      touchDown.add('jump');
      if (!prevJump) {
        jumpPulse = true;
        haptic(9);
      }
      tPadUp.classList.add('pressed');
    } else {
      touchDown.delete('jump');
      tPadUp.classList.remove('pressed');
    }

    // Seamless TALL DOWN trigger (drop-through / look down)
    if (isDownZone) {
      touchDown.add('down');
      if (!prevDown) {
        downPulse = true;
        haptic(9);
      }
      tPadDown.classList.add('pressed');
    } else {
      touchDown.delete('down');
      tPadDown.classList.remove('pressed');
    }

    // Horizontal direction: dead-center on ▲ or ▼ goes straight up/down,
    // while diagonal Up-Left / Up-Right / Down-Left / Down-Right keeps full horizontal momentum!
    const deadCenterUp = isJumpZone && Math.abs(clientX - centerX) <= Math.max(20, upRect.width * 0.24);
    const deadCenterDown = isDownZone && Math.abs(clientX - centerX) <= Math.max(24, downRect.width * 0.34);
    if (deadCenterUp || deadCenterDown) {
      touchDown.delete('left');
      touchDown.delete('right');
      tPadLeft.classList.remove('pressed');
      tPadRight.classList.remove('pressed');
    } else if (isLeft) {
      touchDown.add('left');
      touchDown.delete('right');
      tPadLeft.classList.add('pressed');
      tPadRight.classList.remove('pressed');
      if (!prevLeft) haptic(7);
    } else {
      touchDown.add('right');
      touchDown.delete('left');
      tPadRight.classList.add('pressed');
      tPadLeft.classList.remove('pressed');
      if (!prevRight) haptic(7);
    }
  };

  // Prevent Android/Xiaomi Chrome tablet long-press gesture recognizer on touch pads & canvas
  touchControls.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
    },
    { passive: false }
  );
  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (appView === 'playing_sp' || appView === 'playing_mp') e.preventDefault();
    },
    { passive: false }
  );

  touchLeftCluster.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    audio?.unlock();
    dpadPointerId = e.pointerId;
    try {
      touchLeftCluster.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    applyLeftCluster(e.clientX, e.clientY, true);
  });
  touchLeftCluster.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dpadPointerId) return;
    e.preventDefault();
    lastTouchEventMs = performance.now();
    applyLeftCluster(e.clientX, e.clientY, false);
  });
  const releaseDpad = (e: PointerEvent) => {
    if (e.pointerId !== dpadPointerId) return;
    e.preventDefault();
    dpadPointerId = null;
    touchDown.delete('left');
    touchDown.delete('right');
    touchDown.delete('jump');
    touchDown.delete('down');
    tPadUp.classList.remove('pressed');
    tPadLeft.classList.remove('pressed');
    tPadRight.classList.remove('pressed');
    tPadDown.classList.remove('pressed');
  };
  touchLeftCluster.addEventListener('pointerup', releaseDpad);
  touchLeftCluster.addEventListener('pointercancel', releaseDpad);
  touchLeftCluster.addEventListener('lostpointercapture', releaseDpad);

  // Multi-Touch Right Combat Cluster (Fire, Weapon Swap, Frag Grenade) with Pointer Capture
  touchControls.querySelectorAll<HTMLButtonElement>('.t-btn').forEach((btn) => {
    const key = btn.dataset.key!;
    if (key === 'down' || key === 'jump') return; // Handled seamlessly by unified 8-way #touch-left-cluster thumb glide!
    const activeIds = new Set<number>();
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lastTouchEventMs = performance.now();
      audio?.unlock();
      activeIds.add(e.pointerId);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      btn.classList.add('pressed');
      if (key === 'switch') {
        switchWeaponPulse = true;
        haptic(12);
      } else {
        touchDown.add(key);
        if (key === 'jump') jumpPulse = true;
        else if (key === 'fire') firePulse = true;
        else if (key === 'grenade') grenadePulse = true;
        haptic(key === 'fire' ? 12 : 9);
      }
    });
    const up = (e: PointerEvent) => {
      if (!activeIds.has(e.pointerId)) return;
      e.preventDefault();
      activeIds.delete(e.pointerId);
      if (activeIds.size === 0) {
        touchDown.delete(key);
        btn.classList.remove('pressed');
      }
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
  });

  // Top Tactical Utility Bar Buttons (Mobile)
  tBtnPause.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    audio?.unlock();
    haptic(10);
    setPaused(!paused);
  });
  tBtnScores.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    haptic(8);
    setScoreboardVisible(!showScoreboard, false);
    tBtnScores.classList.toggle('pressed', showScoreboard);
  });
  tBtnTaunt.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    audio?.unlock();
    haptic(10);
    setTauntPickerOpen(!tauntPickerOpen);
  });
  tBtnChat.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    haptic(10);
    if (appView === 'playing_mp') setChatOpen(!chatOpen, false);
  });
  tBtnFs.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastTouchEventMs = performance.now();
    haptic(12);
    void enterLandscapeFullscreen(true);
  });
}

let lastTickMs = performance.now();
let lastRenderMs = 0;
function gameLoop(now: number): void {
  requestAnimationFrame(gameLoop);

  // Poll universal Gamepad / Controller (Xbox, PS, DirectInput, Android, RG35XX Plus)
  const inPlaying = appView === 'playing_sp' || appView === 'playing_mp';
  const inMenuOrOverlay =
    !inPlaying || paused || optionsOpen || postMatchShown || deploySplashActive || scoreboardFromPause;
  lastGpState = gamepad.poll(inPlaying, inMenuOrOverlay);

  if (inPlaying && !inMenuOrOverlay && lastGpState.connected) {
    if (lastGpState.pausePressed) {
      setPaused(true);
    } else {
      if (lastGpState.switchPressed) switchWeaponPulse = true;
      if (lastGpState.grenadePressed) grenadePulse = true;
      if (lastGpState.tauntPressed) {
        if (appView === 'playing_sp' && spEngine) spEngine.triggerTaunt(mySlot);
        else if (appView === 'playing_mp') net.sendTaunt();
      }
      if (isSpectatingNow() && lastGpState.spectateDir !== 0) {
        cycleSpectate(lastGpState.spectateDir);
      }
      if (lastGpState.scores && !gpScoresHeld) {
        gpScoresHeld = true;
        setScoreboardVisible(true, false);
      } else if (!lastGpState.scores && gpScoresHeld) {
        gpScoresHeld = false;
        if (!scoreboardFromPause) setScoreboardVisible(false, false);
      }
    }
  } else if (gpScoresHeld && !scoreboardFromPause) {
    gpScoresHeld = false;
    setScoreboardVisible(false, false);
  }

  // Instant 0ms MP Edge-Boost & Local Weapon/Fire Feedback (cuts up to 75ms dead wait before next tick!)
  if (
    appView === 'playing_mp' &&
    net.status === 'connected' &&
    currSnap &&
    !paused &&
    !chatOpen &&
    !postMatchShown &&
    !deploySplashActive &&
    (currSnap.preMatchCountdown ?? 0) <= 0
  ) {
    const eLeft = keysDown.has('ArrowLeft') || keysDown.has('KeyA') || touchDown.has('left') || lastGpState.left;
    const eRight = keysDown.has('ArrowRight') || keysDown.has('KeyD') || touchDown.has('right') || lastGpState.right;
    const eJump = keysDown.has('ArrowUp') || keysDown.has('KeyW') || touchDown.has('jump') || mouseJump || lastGpState.jump || jumpPulse;
    const eDown = keysDown.has('ArrowDown') || keysDown.has('KeyS') || touchDown.has('down') || lastGpState.down || downPulse;
    const eFire = keysDown.has('Space') || keysDown.has('KeyJ') || keysDown.has('Enter') || keysDown.has('ControlLeft') || keysDown.has('ControlRight') || touchDown.has('fire') || mouseFire || lastGpState.fire || firePulse;
    const eGren = keysDown.has('KeyC') || mouseGrenade || touchDown.has('grenade') || grenadePulse;
    const eSw = keysDown.has('KeyQ') || keysDown.has('KeyE') || keysDown.has('Digit0') || touchDown.has('switch') || switchWeaponPulse;
    const eSel = queuedWeaponSelect;
    const edgeMask =
      (eLeft ? 1 : 0) |
      (eRight ? 2 : 0) |
      (eJump ? 4 : 0) |
      (eDown ? 8 : 0) |
      (eFire ? 16 : 0) |
      (eGren ? 32 : 0) |
      (eSw ? 64 : 0) |
      (eSel !== undefined ? 128 : 0);

    const risingAction = (edgeMask & ~mpLastEdgeMask & (4 | 8 | 16 | 32 | 64 | 128)) !== 0;
    const dirChanged = (edgeMask & 3) !== (mpLastEdgeMask & 3);
    const meAlive = mySlot >= 0 ? currSnap.units[mySlot] : undefined;

    // 1. Instant 0ms local weapon-swap preview + click sound!
    if (meAlive && meAlive.alive === 1 && currSnap.mode !== 8 && !(currSnap.mode === 10 && meAlive.infected)) {
      const curW = mpPredictedWeapon ?? meAlive.weapon;
      const canUseW = (w: number) => w === 0 || (((meAlive.ownedWeapons & (1 << w)) !== 0) && (meAlive.allAmmo[w] ?? 0) > 0);
      let nextW: number | null = null;
      if (eSel !== undefined && eSel >= 0 && eSel < 6 && eSel !== curW && canUseW(eSel)) {
        nextW = eSel;
      } else if ((edgeMask & ~mpLastEdgeMask & 64) !== 0) {
        const dir = keysDown.has('KeyQ') || switchWeaponDir === -1 ? -1 : 1;
        for (let step = 1; step <= 6; step++) {
          const cand = (curW + dir * step + 6) % 6;
          if (cand !== curW && canUseW(cand)) {
            nextW = cand;
            break;
          }
        }
      }
      if (nextW !== null) {
        mpPredictedWeapon = nextW;
        mpPredictedWeaponUntil = now + 350;
        lastLocalWeapon = nextW;
        audio?.playWeaponSwitch();
      }
    }

    // 2. Instant 0ms local fire feedback on higher-ping internet (>25ms RTT) with dedup against server echo!
    if (
      (edgeMask & ~mpLastEdgeMask & 16) !== 0 &&
      net.pingMs > 25 &&
      now >= mpLocalFireCooldownUntil &&
      meAlive &&
      meAlive.alive === 1
    ) {
      const activeW = mpPredictedWeapon ?? meAlive.weapon;
      const activeAmmo = activeW === 0 ? 1 : (meAlive.allAmmo[activeW] ?? meAlive.ammo);
      if (activeAmmo > 0) {
        mpLastLocalPredFireMs = now;
        mpLocalFireCooldownUntil = now + (MP_WPN_COOLDOWN_MS[activeW] ?? 200);
        const isZombieMelee = currSnap.mode === 10 && activeW === 0 && !!meAlive.infected;
        if (isZombieMelee) {
          audio?.playZombieClawSwing(1.0, 0, mySlot, `${currSnap.round ?? 1}_${meAlive.deaths ?? 0}`);
        } else {
          audio?.playWeaponFire(activeW, 1.0, 0);
        }
      }
    }

    // 3. Dispatch immediate unsequenced edge-boost packet (seq=0) so server sees presses <16ms after touch/key!
    if ((risingAction || dirChanged) && now - mpLastEdgeSendMs >= 14 && now - lastTickMs < GAME_TICK_MS - 4) {
      mpLastEdgeSendMs = now;
      net.sendInput(
        {
          left: eLeft,
          right: eRight,
          jump: eJump,
          down: eDown,
          fire: eFire,
          grenade: eGren,
          switchWeapon: eSw,
          switchWeaponDir: keysDown.has('KeyQ') ? -1 : switchWeaponDir,
          selectWeapon: eSel,
        },
        0
      );
    }
    mpLastEdgeMask = edgeMask;
  }

  if (now - lastTickMs >= GAME_TICK_MS) {
    lastTickMs = now - ((now - lastTickMs) % GAME_TICK_MS);

    if (appView === 'playing_sp' && spEngine && !paused && !deploySplashActive) {
      spEngine.setInput(mySlot, getLocalInput());
      prevSnap = currSnap;
      currSnap = spEngine.step(GAME_TICK_MS);
      lastSnapTime = now;
      processSnapshotAudioAndEvents(currSnap);
    } else if (appView === 'playing_mp' && net.status === 'connected') {
      const inp = getLocalInput();
      const seq = predictor.recordAndPredict(inp, currSnap, mySlot);
      net.sendInput(inp, seq);
    }
  }

  // Hard FPS Render Limiter (strictly caps at 60 / 30 / 13 FPS — prevents 144Hz/240Hz display exploits & saves GPU/battery!)
  const minFrameMs =
    profile.fpsCap === 60
      ? 1000 / 60 - 0.8
      : profile.fpsCap === 30
        ? 1000 / 30 - 0.8
        : GAME_TICK_MS - 1;
  if (now - lastRenderMs < minFrameMs) {
    return;
  }
  lastRenderMs = now;

  const { w: logW, h: logH } = getLogicalSize();
  if ((appView === 'playing_sp' || appView === 'playing_mp') && currSnap && activeLevel) {
    // Self-healing canvas size guard: guarantees canvas buffer ALWAYS matches adaptive render scale (zero double-HUD or stale strip!)
    const renderScale = getRenderScale(logW, logH);
    const targetW = Math.round(logW * renderScale);
    const targetH = Math.round(logH * renderScale);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      syncHudPausePosition();
    }
    const freezeWorld = (paused && appView === 'playing_sp') || postMatchShown;
    let renderCurr = currSnap;
    let renderPrev = prevSnap;
    let alpha = freezeWorld ? 1 : Math.max(0, Math.min(1, (now - lastSnapTime) / GAME_TICK_MS));

    // Teeworlds-grade Adaptive Interpolation Buffer in Multiplayer (tight on LAN, smooth on Wi-Fi/internet!)
    if (appView === 'playing_mp' && !freezeWorld && profile.smoothInterp && mpSnapBuffer.length >= 2) {
      const baseDelay = net.pingMs > 0 && net.pingMs <= 25 ? GAME_TICK_MS * 0.95 : GAME_TICK_MS * 1.05;
      const interpDelay = Math.max(baseDelay, Math.min(125, baseDelay + mpJitterMs * 1.1));
      const targetTime = now - interpDelay;
      let pairIdx = -1;
      for (let i = 0; i < mpSnapBuffer.length - 1; i++) {
        if (mpSnapBuffer[i].recvMs <= targetTime && mpSnapBuffer[i + 1].recvMs >= targetTime) {
          pairIdx = i;
          break;
        }
      }
      if (pairIdx >= 0) {
        const a = mpSnapBuffer[pairIdx];
        const b = mpSnapBuffer[pairIdx + 1];
        const span = Math.max(1, b.recvMs - a.recvMs);
        renderPrev = a.snap;
        renderCurr = b.snap;
        alpha = Math.max(0, Math.min(1, (targetTime - a.recvMs) / span));
      } else if (targetTime < mpSnapBuffer[0].recvMs) {
        renderPrev = mpSnapBuffer[0].snap;
        renderCurr = mpSnapBuffer[1].snap;
        alpha = 0;
      } else {
        const a = mpSnapBuffer[mpSnapBuffer.length - 2];
        const b = mpSnapBuffer[mpSnapBuffer.length - 1];
        const span = Math.max(1, b.recvMs - a.recvMs);
        renderPrev = a.snap;
        renderCurr = b.snap;
        alpha = Math.max(0, Math.min(1, (targetTime - a.recvMs) / span));
      }
    }

    const lookDown =
      !paused &&
      !chatOpen &&
      !postMatchShown &&
      (keysDown.has('ArrowDown') || keysDown.has('KeyS') || touchDown.has('down') || lastGpState.down);
    const liveLeft =
      !paused && !chatOpen && !postMatchShown &&
      (keysDown.has('ArrowLeft') || keysDown.has('KeyA') || touchDown.has('left') || lastGpState.left);
    const liveRight =
      !paused && !chatOpen && !postMatchShown &&
      (keysDown.has('ArrowRight') || keysDown.has('KeyD') || touchDown.has('right') || lastGpState.right);
    const predictedLocalPos =
      appView === 'playing_mp' && !paused && !postMatchShown && (currSnap.preMatchCountdown ?? 0) <= 0
        ? predictor.getRenderPos(GAME_TICK_MS, profile.smoothInterp, { left: liveLeft, right: liveRight })
        : null;
    const rawLocalUnit = appView === 'playing_mp' ? (currSnap.units[mySlot] ?? null) : null;
    const latestLocalUnit =
      rawLocalUnit && mpPredictedWeapon !== null && now <= mpPredictedWeaponUntil && rawLocalUnit.alive === 1
        ? {
            ...rawLocalUnit,
            weapon: mpPredictedWeapon,
            ammo: mpPredictedWeapon === 0 ? 1 : (rawLocalUnit.allAmmo[mpPredictedWeapon] ?? rawLocalUnit.ammo),
          }
        : rawLocalUnit;
    const packScale = profile.hdMode ? 4 : 1;
    const scaleRatio = renderScale / packScale;
    ctx.setTransform(scaleRatio, 0, 0, scaleRatio, 0, 0);
    let spectateBottomFrac = 0;
    if (!spectateBar.classList.contains('hidden')) {
      const cRect = canvas.getBoundingClientRect();
      const sRect = spectateBar.getBoundingClientRect();
      if (cRect.height > 0 && sRect.bottom > cRect.top) {
        spectateBottomFrac = Math.min(0.65, (sRect.bottom - cRect.top) / cRect.height);
      }
    }
    renderer.renderGame(ctx, logW, logH, activeLevel, renderCurr, renderPrev, alpha, mySlot, {
      hdMode: profile.hdMode,
      detailLevel: 2,
      smoothInterp: profile.smoothInterp,
      showNametags: appView === 'playing_mp',
      showScoreboard,
      isMultiplayer: appView === 'playing_mp',
      pingMs: net.pingMs,
      bgTheme,
      tileTheme,
      lookDown,
      enhancedFx: profile.enhancedFx,
      bloodMode: profile.bloodMode,
      showRadar: profile.showRadar,
      cameraMode: profile.cameraMode,
      touchPadVisible: document.body.classList.contains('touch-pad-visible'),
      predictedLocalPos,
      latestLocalUnit,
      spectateSlot,
      spectateBottomFrac,
      frozen: paused && appView === 'playing_sp',
      chatMessages: appView === 'playing_mp' ? chatHistory : undefined,
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (appView === 'title') {
      tickTitleFx(now);
    }
  }
}

async function boot(): Promise<void> {
  try {
    // Preload offline bundled arcade fonts so Android/iOS/Linux Canvas 2D & UI render crisply on frame 1!
    if (document.fonts && typeof document.fonts.load === 'function') {
      void Promise.allSettled([
        document.fonts.load('900 20px "Impact"'),
        document.fonts.load('700 14px "TTImpact"'),
        document.fonts.load('700 14px "TTTech"'),
        document.fonts.load('700 14px "TTMono"'),
      ]);
    }
    assets = await loadClientAssets((pct) => {
      bootProgress.style.width = `${pct}%`;
    });
    renderer = new GameRenderer(assets);
    predictor = new LocalPredictor(assets.data);
    audio = new RetroMidiAudio();
    applyAudioVolumes();
    setupMultiplayer();
    wireEvents();

    // Wire universal Gamepad callbacks for 100% zero-mouse / handheld control!
    gamepad.onToast = (msg) => showGpToast(msg);
    gamepad.onDeployConfirm = () => dismissDeploySplash();
    gamepad.onMenuBack = () => {
      if (optionsOpen) {
        openOptions(false);
      } else if (scoreboardFromPause) {
        setScoreboardVisible(false, false);
      } else if (paused) {
        setPaused(false);
      } else if (postMatchShown) {
        pmBtnExit.click();
      } else if (appView === 'sp_setup') {
        setAppView('title');
      } else if (appView === 'mp_lobby') {
        if (currentRoom) net.leaveRoom();
        else setAppView('title');
      }
    };

    screenBoot.classList.add('hidden');
    if (pendingInviteCode) {
      setAppView('mp_lobby');
      net.connect(mpServerUrl.value);
    } else {
      setAppView('title');
    }
    startPresenceTracking();
    requestAnimationFrame(gameLoop);
  } catch (err) {
    screenBoot.innerHTML = `<div class="bunker-frame boot-box"><div class="bunker-body center-col"><div class="comic-title">LOAD ERROR</div><div class="comic-sub">${String(err)}</div></div></div>`;
  }
}

boot();
