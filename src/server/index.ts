import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { GameDataAssets, parseGameDataAssets } from '../shared/assets';
import { GameEngine, SlotAssignment } from '../shared/engine';
import { encodeSnapshot } from '../shared/wire';
import {
  ChatMessage,
  ClientMessage,
  DEFAULT_MATCH_CONFIG,
  GAME_TICK_MS,
  GameMode,
  GlobalServerEntry,
  LobbyFaction,
  LobbyPlayer,
  MAX_PLAYERS,
  MapVoteOption,
  MatchConfig,
  Mutator,
  PlayerInput,
  RoomState,
  RoomSummary,
  ServerMessage,
  TOTAL_MODES,
  VoteState,
  AIRDROP_MODES,
  AirdropMode,
  WEAPON_LOADOUTS,
  WeaponLoadout,
  getValidMapsForMode,
  isTeamMode,
} from '../shared/types';

const PORT = Number(process.env.PORT) || 3000;
const SERVER_NAME = (process.env.SERVER_NAME || 'TOTAL TOURNAMENT ARENA').trim().slice(0, 32);
const SERVER_REGION = (process.env.SERVER_REGION || 'LOCAL').trim().toUpperCase().slice(0, 6);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_MASTER_URL = 'https://tt-reborn-master.erfansh2255.workers.dev';
const rawMasterEnv = process.env.MASTER_URL === undefined ? DEFAULT_MASTER_URL : process.env.MASTER_URL.trim();
const MASTER_URL =
  rawMasterEnv && rawMasterEnv.toLowerCase() !== 'off' && rawMasterEnv.toLowerCase() !== 'none'
    ? rawMasterEnv.replace(/\/+$/, '')
    : '';
const KICK_COOLDOWN_MS = 60_000; // 60-second IP kick cooldown!
const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const DATA_NAMES = [
  'ca', 'cc', 'ccs', 'cf', 'cu2',
  'll', 'mua', 'obj0', 'wlg', 'wpn',
  'text', 'text1', 'text2', 'text3', 'text4',
];

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.mid': 'audio/midi',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
};

function loadServerAssets(): GameDataAssets {
  const files: Record<string, Uint8Array> = {};
  for (const name of DATA_NAMES) {
    const p = path.join(PUBLIC_DIR, 'assets', 'data', `${name}.bin`);
    files[name] = new Uint8Array(fs.readFileSync(p));
  }
  return parseGameDataAssets(files);
}

function getLanUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    if (!ifaces) continue;
    for (const info of ifaces) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

function generateRoomCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

interface ConnectedClient {
  id: string;
  ip: string;
  ws: WebSocket;
  roomCode: string | null;
  lastInputSeq: number;
  processedSeq: number;
  inputQueue: { seq: number; input: PlayerInput }[];
  pingMs: number;
  lastActivityMs: number;
  lastChatMs: number;
  lastTauntMs: number;
  lastRoomCreateMs: number;
  msgWindowStart: number;
  msgWindowCount: number;
}

interface DisconnectedStatRecord {
  frags: number;
  assists: number;
  deaths: number;
  bestStreak: number;
  streak: number;
  faction: LobbyFaction;
  expiresAt: number;
}

const CLIENT_TIMEOUT_MS = Math.max(1500, Number(process.env.CLIENT_TIMEOUT_MS || 12000));
const RECONNECT_GRACE_MS = 60_000;

function cleanText(raw: string | undefined, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

function normalizeFaction(raw: unknown): LobbyFaction {
  if (raw === 'mutant') return 'mutant';
  if (raw === 'spectator') return 'spectator';
  return 'soldier';
}

function sanitizeMatchConfig(base: MatchConfig, patch?: Partial<MatchConfig>): MatchConfig {
  const merged = { ...base, ...(patch ?? {}) };
  const mode = (Number.isInteger(merged.mode) && merged.mode >= 0 && merged.mode < TOTAL_MODES ? merged.mode : 0) as GameMode;
  const validMaps = getValidMapsForMode(mode);
  const mapIndex = validMaps.includes(merged.mapIndex) ? merged.mapIndex : validMaps[0];
  const playerCount = Math.max(2, Math.min(MAX_PLAYERS, Math.round(Number(merged.playerCount) || 6)));
  const soldierCount = Math.max(1, Math.min(playerCount - 1, Math.round(Number(merged.soldierCount) || (playerCount >> 1))));
  const validMutators: Mutator[] = ['classic', 'instagib', 'low_grav', 'vampire'];
  let mutator: Mutator = validMutators.includes(merged.mutator as Mutator) ? (merged.mutator as Mutator) : 'classic';
  if ((mode === 6 || mode === 10) && mutator === 'instagib') mutator = 'classic';
  const validDiffs = ['easy', 'normal', 'nightmare'] as const;
  const botDifficulty = validDiffs.includes(merged.botDifficulty as (typeof validDiffs)[number])
    ? merged.botDifficulty
    : 'normal';
  const clampLimit = (v: unknown, def: number, min = 0, max = 250) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    ...DEFAULT_MATCH_CONFIG,
    mode,
    mapIndex,
    playerCount,
    soldierCount,
    mutantCount: playerCount - soldierCount,
    fragLimit: clampLimit(merged.fragLimit, mode === 7 || mode === 8 ? 75 : mode === 9 ? 30 : 15, 0, 250),
    deathLimit: clampLimit(merged.deathLimit, 15, 0, 100),
    flagLimit: clampLimit(merged.flagLimit, 5, 1, 20),
    roundLimit: clampLimit(merged.roundLimit, 5, 1, 20),
    timeLimitMin: Math.max(1, Math.min(30, Math.round(Number(merged.timeLimitMin) || 5))),
    localIsSoldier: true,
    allWeaponsCheat: false, // Anti-cheat: strictly disabled in multiplayer!
    mutator,
    botDifficulty,
    enhancedPhysics: !!merged.enhancedPhysics,
    respawnDelaySec: Math.max(2, Math.min(15, Math.round(Number(merged.respawnDelaySec) || 10))),
    weaponLoadout: WEAPON_LOADOUTS.includes(merged.weaponLoadout as WeaponLoadout)
      ? (merged.weaponLoadout as WeaponLoadout)
      : 'all',
    airdrops: AIRDROP_MODES.includes(merged.airdrops as AirdropMode)
      ? (merged.airdrops as AirdropMode)
      : 'normal',
    gunKillsPerTier: clampLimit(merged.gunKillsPerTier, 3, 2, 6),
  };
}

interface RoomVote {
  active: boolean;
  secondsLeft: number;
  options: MapVoteOption[];
  ballots: Map<string, number>; // clientId -> optionId
  timer: NodeJS.Timeout | null;
}

interface Room {
  code: string;
  name: string;
  hostClientId: string;
  status: 'lobby' | 'playing';
  fillBots: boolean;
  password: string;
  locked: boolean;
  kickCooldowns: Map<string, number>; // IP -> expiresAt ms
  bannedIps: Set<string>;
  disconnectedStats: Map<string, DisconnectedStatRecord>; // lowercase name -> 60s reconnect score snapshot
  config: MatchConfig;
  players: Map<string, LobbyPlayer>;
  engine: GameEngine | null;
  interval: NodeJS.Timeout | null;
  vote: RoomVote;
}

// Local built-in Global Server Registry & WebRTC P2P Signaling Relay (mirrors Cloudflare Master Worker API!)
const directoryServers = new Map<string, GlobalServerEntry>();
const hbRateLimit = new Map<string, number>();

interface P2PJoinRequest {
  peerId: string;
  offerSdp: string;
  answerSdp?: string;
  createdAt: number;
}
interface P2PRoomRecord {
  code: string;
  hostToken: string;
  hostName: string;
  createdAt: number;
  lastPoll: number;
  requests: Map<string, P2PJoinRequest>;
}
const p2pRooms = new Map<string, P2PRoomRecord>();

function toWsUrl(httpUrl: string): string {
  return httpUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/+$/, '') + '/ws';
}

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function readJsonBody(req: http.IncomingMessage, maxBytes = 32768): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

const assets = loadServerAssets();
const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, Room>();
let nextClientSeq = 1;
let nextChatId = 1;

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastChat(
  room: Room,
  sender: string,
  faction: ChatMessage['faction'],
  text: string,
  teamOnly = false
): void {
  const message: ChatMessage = {
    id: nextChatId++,
    sender,
    faction,
    teamOnly,
    text: text.trim().slice(0, 140),
    timestamp: Date.now(),
  };
  if (!message.text) return;
  for (const [pid, player] of room.players.entries()) {
    if (teamOnly && faction !== 'system' && player.faction !== faction) continue;
    const c = clients.get(pid);
    if (c) send(c.ws, { type: 'chat', message });
  }
}

function getRoomSummaries(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const room of rooms.values()) {
    const host = room.players.get(room.hostClientId);
    list.push({
      code: room.code,
      name: room.name,
      mode: room.config.mode,
      mutator: room.config.mutator ?? 'classic',
      mapIndex: room.config.mapIndex,
      humanCount: room.players.size,
      maxPlayers: room.config.playerCount,
      fillBots: room.fillBots,
      status: room.status,
      hostName: host?.name ?? 'Host',
      hasPassword: room.password.length > 0,
      locked: room.locked,
    });
  }
  return list;
}

function serializeRoom(room: Room): RoomState {
  return {
    code: room.code,
    name: room.name,
    hostClientId: room.hostClientId,
    status: room.status,
    fillBots: room.fillBots,
    hasPassword: room.password.length > 0,
    locked: room.locked,
    config: { ...room.config },
    players: Array.from(room.players.values()),
  };
}

function broadcastRoomState(room: Room): void {
  const msg: ServerMessage = { type: 'room_state', room: serializeRoom(room) };
  for (const pid of room.players.keys()) {
    const c = clients.get(pid);
    if (c) send(c.ws, msg);
  }
}

function broadcastRoomListToIdle(): void {
  const msg: ServerMessage = { type: 'room_list', rooms: getRoomSummaries() };
  for (const c of clients.values()) {
    if (!c.roomCode) {
      send(c.ws, msg);
    }
  }
}

function clearRoomVote(room: Room): void {
  if (room.vote.timer) {
    clearInterval(room.vote.timer);
    room.vote.timer = null;
  }
  room.vote.active = false;
  room.vote.secondsLeft = 0;
  room.vote.options = [];
  room.vote.ballots.clear();
}

function broadcastVoteState(room: Room): void {
  // Recount votes
  for (const opt of room.vote.options) opt.votes = 0;
  for (const optId of room.vote.ballots.values()) {
    const opt = room.vote.options.find((o) => o.id === optId);
    if (opt) opt.votes++;
  }
  for (const pid of room.players.keys()) {
    const c = clients.get(pid);
    if (!c) continue;
    const vote: VoteState = {
      active: room.vote.active,
      secondsLeft: room.vote.secondsLeft,
      options: room.vote.options.map((o) => ({ ...o })),
      myVote: room.vote.ballots.get(pid) ?? null,
    };
    send(c.ws, { type: 'vote_state', vote });
  }
}

function startPostMatchVote(room: Room): void {
  if (room.vote.active) return;
  clearRoomVote(room);

  const mutators: Mutator[] = ['classic', 'instagib', 'low_grav', 'vampire'];
  const options: MapVoteOption[] = [];
  const used = new Set<string>();

  // Option 0: Next map in same mode
  const sameModeMaps = getValidMapsForMode(room.config.mode);
  const curIdx = sameModeMaps.indexOf(room.config.mapIndex);
  const nextMap = sameModeMaps[(curIdx + 1 + sameModeMaps.length) % sameModeMaps.length];
  options.push({
    id: 0,
    mode: room.config.mode,
    mapIndex: nextMap,
    mutator: room.config.mutator ?? 'classic',
    votes: 0,
  });
  used.add(`${room.config.mode}:${nextMap}`);

  // Options 1 & 2: Fun randomized Mode (all 10 modes!) + Arena + occasional Mutator!
  while (options.length < 3) {
    const mode = Math.floor(Math.random() * TOTAL_MODES) as GameMode;
    const pool = getValidMapsForMode(mode);
    const mapIndex = pool[Math.floor(Math.random() * pool.length)];
    const key = `${mode}:${mapIndex}`;
    if (used.has(key)) continue;
    used.add(key);
    const mutator =
      options.length === 2
        ? mutators[1 + Math.floor(Math.random() * (mutators.length - 1))]
        : 'classic';
    options.push({
      id: options.length,
      mode,
      mapIndex,
      mutator,
      votes: 0,
    });
  }

  room.vote.active = true;
  room.vote.secondsLeft = 15;
  room.vote.options = options;
  room.vote.ballots.clear();
  broadcastVoteState(room);

  room.vote.timer = setInterval(() => {
    room.vote.secondsLeft--;
    if (room.vote.secondsLeft <= 0) {
      finishPostMatchVote(room);
    } else {
      broadcastVoteState(room);
    }
  }, 1000);
}

function finishPostMatchVote(room: Room): void {
  if (!room.vote.active) return;
  // Pick highest voted option
  let winner = room.vote.options[0];
  for (const opt of room.vote.options) {
    if (opt.votes > winner.votes) winner = opt;
  }
  clearRoomVote(room);
  if (winner) {
    room.config.mode = winner.mode;
    room.config.mapIndex = winner.mapIndex;
    room.config.mutator = winner.mutator;
  }
  if (room.players.size > 0) {
    startRoomMatch(room);
  }
}

function stopRoomEngine(room: Room): void {
  clearRoomVote(room);
  if (room.interval) {
    clearTimeout(room.interval);
    room.interval = null;
  }
  room.engine = null;
}

function startRoomMatch(room: Room): void {
  stopRoomEngine(room);

  const humanList = Array.from(room.players.values());
  const activeHumans = humanList.filter((p) => p.faction !== 'spectator');
  const spectators = humanList.filter((p) => p.faction === 'spectator');
  for (const sp of spectators) sp.slotIndex = -1;

  const totalSlots = room.fillBots
    ? Math.max(activeHumans.length, Math.max(2, Math.min(MAX_PLAYERS, room.config.playerCount)))
    : Math.max(2, activeHumans.length);

  const cfg: MatchConfig = sanitizeMatchConfig(room.config, { playerCount: totalSlots });

  const soldiers = activeHumans.filter((p) => p.faction === 'soldier');
  const mutants = activeHumans.filter((p) => p.faction === 'mutant');

  const soldierTarget = room.fillBots
    ? Math.max(soldiers.length, Math.min(totalSlots - mutants.length, cfg.soldierCount))
    : Math.max(soldiers.length, totalSlots - mutants.length);
  cfg.soldierCount = Math.max(1, Math.min(totalSlots - 1, soldierTarget));
  cfg.mutantCount = totalSlots - cfg.soldierCount;

  const slots: SlotAssignment[] = [];
  let sIdx = 0;
  let mIdx = 0;

  for (let i = 0; i < totalSlots; i++) {
    const isSoldierSlot = i < cfg.soldierCount;
    if (isSoldierSlot && sIdx < soldiers.length) {
      const p = soldiers[sIdx++];
      p.slotIndex = i;
      slots.push({ slot: i, name: p.name, isHuman: true, isSoldier: true });
    } else if (!isSoldierSlot && mIdx < mutants.length) {
      const p = mutants[mIdx++];
      p.slotIndex = i;
      slots.push({ slot: i, name: p.name, isHuman: true, isSoldier: false });
    } else if (sIdx < soldiers.length) {
      const p = soldiers[sIdx++];
      p.slotIndex = i;
      slots.push({ slot: i, name: p.name, isHuman: true, isSoldier: true });
    } else if (mIdx < mutants.length) {
      const p = mutants[mIdx++];
      p.slotIndex = i;
      slots.push({ slot: i, name: p.name, isHuman: true, isSoldier: false });
    } else {
      slots.push({
        slot: i,
        name: `Bot ${i + 1}`,
        isHuman: false,
        isSoldier: isSoldierSlot,
      });
    }
  }

  room.status = 'playing';
  room.disconnectedStats.clear();
  room.engine = new GameEngine(assets, { ...cfg, preMatchCountdownSec: 3 }, slots);

  for (const p of humanList) {
    const c = clients.get(p.clientId);
    if (c) {
      send(c.ws, {
        type: 'match_started',
        mapIndex: cfg.mapIndex,
        mode: cfg.mode,
        mySlot: p.slotIndex,
      });
    }
  }
  broadcastRoomState(room);
  broadcastRoomListToIdle();

  const attachMeta = (snap: ReturnType<GameEngine['getSnapshot']>) => {
    const pings: Record<number, number> = {};
    for (const p of room.players.values()) {
      const c = clients.get(p.clientId);
      if (c && p.slotIndex >= 0) pings[p.slotIndex] = c.pingMs;
    }
    snap.pings = pings;
    snap.humanCount = room.players.size;
    snap.maxSlots = room.config.playerCount;
    return snap;
  };

  const firstSnap = attachMeta(room.engine.getSnapshot());
  for (const p of room.players.values()) {
    const c = clients.get(p.clientId);
    if (c) {
      c.inputQueue = [];
      c.processedSeq = c.lastInputSeq;
      send(c.ws, { type: 'snapshot', snapshot: firstSnap, mySlot: p.slotIndex, ackSeq: c.processedSeq });
    }
  }

  // Drift-free high-precision 75.000ms tick loop (avoids Windows 78ms setInterval drift that builds permanent LAN input lag!)
  let nextTickAt = performance.now() + GAME_TICK_MS;
  const runServerTick = () => {
    if (!room.engine) return;
    // Drain any Wi-Fi burst backlog down to the freshest input while preserving momentary edge actions!
    for (const p of room.players.values()) {
      if (p.slotIndex < 0) continue;
      const c = clients.get(p.clientId);
      if (c && c.inputQueue.length > 0) {
        let next = c.inputQueue.shift()!;
        while (c.inputQueue.length > 0) {
          const newer = c.inputQueue.shift()!;
          if (next.input.jump) newer.input.jump = true;
          if (next.input.fire) newer.input.fire = true;
          if (next.input.down) newer.input.down = true;
          if (next.input.grenade) newer.input.grenade = true;
          if (next.input.switchWeapon) {
            newer.input.switchWeapon = true;
            newer.input.switchWeaponDir = next.input.switchWeaponDir;
          }
          if (next.input.selectWeapon !== undefined && newer.input.selectWeapon === undefined) {
            newer.input.selectWeapon = next.input.selectWeapon;
          }
          next = newer;
        }
        room.engine.setInput(p.slotIndex, next.input);
        c.processedSeq = next.seq;
      }
    }
    const snap = attachMeta(room.engine.step(GAME_TICK_MS));
    // Compact lossless v2 wire encoding (~65% smaller packets) serialized ONCE per tick!
    const snapJson = JSON.stringify(encodeSnapshot(snap));
    for (const p of room.players.values()) {
      const c = clients.get(p.clientId);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(`{"type":"snapshot","snapshot":${snapJson},"mySlot":${p.slotIndex},"ackSeq":${c.processedSeq}}`);
      }
    }
    if (snap.matchOver && !room.vote.active) {
      startPostMatchVote(room);
    }
    if (!room.engine) return;
    const now = performance.now();
    nextTickAt += GAME_TICK_MS;
    if (nextTickAt < now - GAME_TICK_MS) nextTickAt = now + GAME_TICK_MS;
    room.interval = setTimeout(runServerTick, Math.max(1, Math.round(nextTickAt - now)));
  };
  room.interval = setTimeout(runServerTick, GAME_TICK_MS);
}

function leaveRoom(client: ConnectedClient): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;

  const leaving = room.players.get(client.id);
  room.players.delete(client.id);
  room.vote.ballots.delete(client.id);

  if (leaving && room.engine && leaving.slotIndex >= 0) {
    // Save fighter's exact combat stats for 60s so Wi-Fi -> 4G reconnectors keep their score!
    const unit = room.engine.units[leaving.slotIndex];
    if (unit && room.status === 'playing') {
      room.disconnectedStats.set(leaving.name.toLowerCase(), {
        frags: unit.frags,
        assists: unit.assists,
        deaths: unit.deaths,
        bestStreak: unit.bestStreak,
        streak: unit.streak,
        faction: leaving.faction,
        expiresAt: Date.now() + RECONNECT_GRACE_MS,
      });
    }
    room.engine.setHumanSlot(leaving.slotIndex, false, `Bot ${leaving.slotIndex + 1}`);
  }

  if (room.players.size === 0) {
    stopRoomEngine(room);
    rooms.delete(room.code);
  } else {
    if (leaving) {
      broadcastChat(
        room,
        'SYSTEM',
        'system',
        `${leaving.name} left the arena (${room.players.size}/${room.config.playerCount}).`
      );
      if (room.engine && room.status === 'playing') {
        room.engine.announceSystem(
          `${leaving.name.toUpperCase()} LEFT`,
          'red',
          `${room.players.size}/${room.config.playerCount} PLAYERS`
        );
      }
    }
    if (room.hostClientId === client.id) {
      const nextHost = room.players.values().next().value;
      if (nextHost) {
        room.hostClientId = nextHost.clientId;
        nextHost.isHost = true;
        nextHost.ready = true;
      }
    }
    broadcastRoomState(room);
    if (room.vote.active) broadcastVoteState(room);
  }
  broadcastRoomListToIdle();
}

function handleMessage(client: ConnectedClient, msg: ClientMessage): void {
  switch (msg.type) {
    case 'ping':
      if (typeof msg.lastRtt === 'number' && msg.lastRtt >= 0) {
        client.pingMs = Math.min(999, Math.round(msg.lastRtt));
      }
      send(client.ws, { type: 'pong', t: msg.t });
      break;

    case 'list_rooms':
      send(client.ws, { type: 'room_list', rooms: getRoomSummaries() });
      break;

    case 'create_room': {
      const now = Date.now();
      if (now - client.lastRoomCreateMs < 2000) {
        send(client.ws, { type: 'error', message: 'Please wait a moment before hosting another arena.' });
        return;
      }
      client.lastRoomCreateMs = now;
      leaveRoom(client);
      const code = generateRoomCode(new Set(rooms.keys()));
      const safeName = cleanText(msg.playerName, 14, 'PLAYER');
      const safeRoomName = cleanText(msg.roomName, 24, `${safeName}'S ARENA`);
      const cfg = sanitizeMatchConfig({ ...DEFAULT_MATCH_CONFIG, respawnDelaySec: 10 }, msg.config);
      const hostPlayer: LobbyPlayer = {
        clientId: client.id,
        name: safeName,
        faction: normalizeFaction(msg.faction),
        ready: true,
        isHost: true,
        slotIndex: 0,
      };
      const safePassword = cleanText(msg.password, 20, '');
      const room: Room = {
        code,
        name: safeRoomName,
        hostClientId: client.id,
        status: 'lobby',
        fillBots: msg.fillBots ?? true,
        password: safePassword,
        locked: false,
        kickCooldowns: new Map(),
        bannedIps: new Set(),
        disconnectedStats: new Map(),
        config: cfg,
        players: new Map([[client.id, hostPlayer]]),
        engine: null,
        interval: null,
        vote: { active: false, secondsLeft: 0, options: [], ballots: new Map(), timer: null },
      };
      rooms.set(code, room);
      client.roomCode = code;
      broadcastRoomState(room);
      const pwTag = safePassword ? ' [PRIVATE 🔒]' : '';
      broadcastChat(room, 'SYSTEM', 'system', `Arena [${code}]${pwTag} created by ${safeName}.`);
      broadcastRoomListToIdle();
      break;
    }

    case 'join_room': {
      const code = msg.code.trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(client.ws, { type: 'error', message: `Room "${code}" not found.` });
        return;
      }
      // Moderation & Security Checks (Ban -> 60s Kick Cooldown -> Lock -> Password -> Capacity)
      if (room.bannedIps.has(client.ip)) {
        send(client.ws, { type: 'error', message: 'You are banned from this arena.' });
        return;
      }
      const kickUntil = room.kickCooldowns.get(client.ip) ?? 0;
      if (kickUntil > Date.now()) {
        const waitSec = Math.ceil((kickUntil - Date.now()) / 1000);
        send(client.ws, { type: 'error', message: `Kicked by host — wait ${waitSec}s before rejoining.` });
        return;
      }
      if (room.locked) {
        send(client.ws, { type: 'error', message: 'This arena is locked by the host.' });
        return;
      }
      if (room.password.length > 0 && cleanText(msg.password, 20, '') !== room.password) {
        send(client.ws, { type: 'error', message: 'WRONG PASSWORD — Enter the room password to join.' });
        return;
      }
      if (room.players.size >= room.config.playerCount) {
        send(client.ws, { type: 'error', message: 'Room is full.' });
        return;
      }
      leaveRoom(client);
      const baseName = cleanText(msg.playerName, 14, 'PLAYER');
      let safeName = baseName;
      const existingNames = new Set(Array.from(room.players.values(), (p) => p.name.toUpperCase()));
      if (existingNames.has(safeName.toUpperCase())) {
        for (let suffix = 2; suffix <= 99; suffix++) {
          const tag = ` ${suffix}`;
          const candidate = `${baseName.slice(0, Math.max(1, 14 - tag.length))}${tag}`;
          if (!existingNames.has(candidate.toUpperCase())) {
            safeName = candidate;
            break;
          }
        }
      }
      let faction = normalizeFaction(msg.faction);

      let assignedSlot = -1;
      let joinedMidRound = false;
      let reconnectedSaved = false;
      const savedStats = room.disconnectedStats.get(safeName.toLowerCase());
      const validSavedStats = savedStats && savedStats.expiresAt > Date.now() ? savedStats : null;
      if (validSavedStats && faction !== 'spectator') {
        // Restore their exact team faction when reconnecting mid-match
        faction = validSavedStats.faction;
      }

      if (room.status === 'playing' && room.engine) {
        if (faction !== 'spectator') {
          const m = room.engine.config.mode;
          const isRoundBased = m === 4 || m === 5 || m === 10;
          const waitNextRound = isRoundBased && room.engine.tick > 15;
          // In round-based modes, prefer an already-eliminated bot first so active bots aren't disrupted mid-round!
          const botUnit =
            (isRoundBased
              ? room.engine.units.find(
                  (u) => !u.isHuman && u.alive === 0 && (faction === 'soldier' ? u.skinOffset > 0 : u.skinOffset === 0)
                ) ?? room.engine.units.find((u) => !u.isHuman && u.alive === 0)
              : undefined) ??
            room.engine.units.find(
              (u) => !u.isHuman && (faction === 'soldier' ? u.skinOffset > 0 : u.skinOffset === 0)
            ) ??
            room.engine.units.find((u) => !u.isHuman);
          if (botUnit) {
            assignedSlot = botUnit.id;
            joinedMidRound = waitNextRound;
            room.engine.setHumanSlot(assignedSlot, true, safeName, waitNextRound);
            if (validSavedStats) {
              room.engine.restoreUnitStats(assignedSlot, validSavedStats);
              room.disconnectedStats.delete(safeName.toLowerCase());
              reconnectedSaved = true;
            }
          } else {
            // No open bot slots: let them hot-join cleanly as a live Spectator!
            faction = 'spectator';
          }
        }
      }

      const player: LobbyPlayer = {
        clientId: client.id,
        name: safeName,
        faction,
        ready: false,
        isHost: false,
        slotIndex: assignedSlot,
      };
      room.players.set(client.id, player);
      client.roomCode = code;
      broadcastRoomState(room);
      const joinTag = faction === 'spectator' ? ' (SPECTATOR)' : joinedMidRound ? ' (NEXT ROUND)' : '';
      broadcastChat(
        room,
        'SYSTEM',
        'system',
        reconnectedSaved
          ? `${safeName} reconnected to the arena (${room.players.size}/${room.config.playerCount}) — score restored!`
          : `${safeName}${joinTag} joined the arena (${room.players.size}/${room.config.playerCount})!`
      );
      broadcastRoomListToIdle();

      if (room.status === 'playing' && room.engine) {
        room.engine.announceSystem(
          reconnectedSaved ? `${safeName.toUpperCase()} RECONNECTED!` : `${safeName.toUpperCase()} JOINED!`,
          reconnectedSaved ? 'gold' : 'green',
          `${room.players.size}/${room.config.playerCount} PLAYERS${joinTag}`
        );
        send(client.ws, {
          type: 'match_started',
          mapIndex: room.engine.config.mapIndex,
          mode: room.engine.config.mode,
          mySlot: assignedSlot,
        });
        const snap = room.engine.getSnapshot();
        snap.humanCount = room.players.size;
        snap.maxSlots = room.config.playerCount;
        send(client.ws, {
          type: 'snapshot',
          snapshot: snap,
          mySlot: assignedSlot,
        });
        if (room.vote.active) broadcastVoteState(room);
      }
      break;
    }

    case 'leave_room':
      leaveRoom(client);
      send(client.ws, { type: 'room_left' });
      break;

    case 'set_faction': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.status !== 'lobby') return;
      const p = room.players.get(client.id);
      if (p) {
        p.faction = normalizeFaction(msg.faction);
        broadcastRoomState(room);
      }
      break;
    }

    case 'toggle_ready': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.status !== 'lobby') return;
      const p = room.players.get(client.id);
      if (p) {
        p.ready = !p.ready;
        broadcastRoomState(room);
      }
      break;
    }

    case 'update_room': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      if (msg.fillBots !== undefined) room.fillBots = !!msg.fillBots;
      if (msg.config) {
        room.config = sanitizeMatchConfig(room.config, msg.config);
      }
      // Reset non-host ready flags whenever host alters match settings
      for (const p of room.players.values()) {
        if (!p.isHost) p.ready = false;
      }
      broadcastRoomState(room);
      broadcastRoomListToIdle();
      break;
    }

    case 'start_match':
    case 'restart_match': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      startRoomMatch(room);
      break;
    }

    case 'return_lobby': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      stopRoomEngine(room);
      room.status = 'lobby';
      for (const p of room.players.values()) p.slotIndex = -1;
      broadcastRoomState(room);
      broadcastRoomListToIdle();
      break;
    }

    case 'chat': {
      const now = Date.now();
      if (now - client.lastChatMs < 700) return; // Anti-spam cooldown
      client.lastChatMs = now;
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;
      const p = room.players.get(client.id);
      if (!p) return;
      const safeChat = cleanText(msg.text, 120);
      if (!safeChat) return;
      const isTeam = isTeamMode(room.config.mode);
      broadcastChat(room, p.name, p.faction, safeChat, !!msg.teamOnly && isTeam);
      break;
    }

    case 'kick_player': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      if (msg.targetClientId === client.id) return;
      const targetClient = clients.get(msg.targetClientId);
      const targetPlayer = room.players.get(msg.targetClientId);
      if (targetClient && targetClient.roomCode === room.code) {
        room.kickCooldowns.set(targetClient.ip, Date.now() + KICK_COOLDOWN_MS);
        leaveRoom(targetClient);
        send(targetClient.ws, { type: 'room_left' });
        send(targetClient.ws, {
          type: 'error',
          message: 'You were kicked by the host (60s rejoin cooldown).',
        });
        if (targetPlayer) {
          broadcastChat(room, 'SYSTEM', 'system', `${targetPlayer.name} was kicked (60s cooldown).`);
        }
      }
      break;
    }

    case 'ban_player': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      if (msg.targetClientId === client.id) return;
      const targetClient = clients.get(msg.targetClientId);
      const targetPlayer = room.players.get(msg.targetClientId);
      if (targetClient && targetClient.roomCode === room.code) {
        room.bannedIps.add(targetClient.ip);
        leaveRoom(targetClient);
        send(targetClient.ws, { type: 'room_left' });
        send(targetClient.ws, {
          type: 'error',
          message: 'You were banned from this arena by the host.',
        });
        if (targetPlayer) {
          broadcastChat(room, 'SYSTEM', 'system', `${targetPlayer.name} was banned from the arena.`);
        }
      }
      break;
    }

    case 'toggle_lock': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      room.locked = !room.locked;
      broadcastRoomState(room);
      broadcastRoomListToIdle();
      broadcastChat(
        room,
        'SYSTEM',
        'system',
        room.locked ? 'Host LOCKED the arena (no new joins).' : 'Host UNLOCKED the arena.'
      );
      break;
    }

    case 'transfer_host': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id) return;
      if (msg.targetClientId === client.id) return;
      const oldHost = room.players.get(client.id);
      const newHost = room.players.get(msg.targetClientId);
      if (oldHost && newHost) {
        oldHost.isHost = false;
        newHost.isHost = true;
        newHost.ready = true;
        room.hostClientId = newHost.clientId;
        broadcastRoomState(room);
        broadcastRoomListToIdle();
        broadcastChat(room, 'SYSTEM', 'system', `Host privileges transferred to ${newHost.name}!`);
      }
      break;
    }

    case 'auto_balance': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostClientId !== client.id || room.status !== 'lobby') return;
      let idx = 0;
      for (const p of room.players.values()) {
        if (p.faction === 'spectator') continue;
        p.faction = idx % 2 === 0 ? 'soldier' : 'mutant';
        idx++;
      }
      broadcastChat(room, 'SYSTEM', 'system', 'Host auto-balanced the teams!');
      broadcastRoomState(room);
      break;
    }

    case 'taunt': {
      const now = Date.now();
      if (now - client.lastTauntMs < 1500) return; // Anti-spam cooldown
      client.lastTauntMs = now;
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || !room.engine) return;
      const p = room.players.get(client.id);
      if (!p || p.slotIndex < 0) return;
      room.engine.triggerTaunt(p.slotIndex, msg.text ? cleanText(msg.text, 26) : undefined);
      break;
    }

    case 'vote_map': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || !room.vote.active) return;
      if (!room.vote.options.some((o) => o.id === msg.optionId)) return;
      room.vote.ballots.set(client.id, msg.optionId);
      broadcastVoteState(room);
      // Fast-forward if every human player has voted!
      if (room.vote.ballots.size >= room.players.size && room.vote.secondsLeft > 3) {
        room.vote.secondsLeft = 3;
        broadcastVoteState(room);
      }
      break;
    }

    case 'input': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || !room.engine) return;
      const p = room.players.get(client.id);
      if (!p || p.slotIndex < 0) return;
      const isEdgeBoost = msg.seq === 0;
      const seq = isEdgeBoost ? client.processedSeq : (typeof msg.seq === 'number' ? msg.seq : client.lastInputSeq + 1);
      if (!isEdgeBoost && seq <= client.lastInputSeq && msg.seq !== undefined) break;
      if (!isEdgeBoost) client.lastInputSeq = seq;
      const rawSel = msg.input?.selectWeapon;
      const selectWeapon =
        typeof rawSel === 'number' && Number.isInteger(rawSel) && rawSel >= 0 && rawSel < 6
          ? rawSel
          : undefined;
      const inp: PlayerInput = {
        left: !!msg.input?.left,
        right: !!msg.input?.right,
        jump: !!msg.input?.jump,
        down: !!msg.input?.down,
        fire: !!msg.input?.fire,
        grenade: !!msg.input?.grenade,
        switchWeapon: !!msg.input?.switchWeapon,
        switchWeaponDir: msg.input?.switchWeaponDir === -1 ? -1 : 1,
        selectWeapon,
      };
      if (isEdgeBoost) {
        // Immediate edge-boost packet: merges fresh action/direction into pending queue without shifting ackSeq!
        const tail = client.inputQueue[client.inputQueue.length - 1];
        if (tail) {
          tail.input.left = inp.left;
          tail.input.right = inp.right;
          if (inp.jump) tail.input.jump = true;
          if (inp.fire) tail.input.fire = true;
          if (inp.down) tail.input.down = true;
          if (inp.grenade) tail.input.grenade = true;
          if (inp.switchWeapon) {
            tail.input.switchWeapon = true;
            tail.input.switchWeaponDir = inp.switchWeaponDir;
          }
          if (inp.selectWeapon !== undefined) tail.input.selectWeapon = inp.selectWeapon;
        } else {
          client.inputQueue.push({ seq: client.processedSeq, input: inp });
        }
        break;
      }
      // Ultra-lean input buffer (max 2) — prevents Wi-Fi burst/clock-drift from building permanent input lag!
      if (client.inputQueue.length >= 2) {
        const dropped = client.inputQueue.shift()!;
        const head = client.inputQueue[0];
        if (head) {
          // Preserve momentary edge actions when trimming excess jitter backlog
          if (dropped.input.jump) head.input.jump = true;
          if (dropped.input.fire) head.input.fire = true;
          if (dropped.input.down) head.input.down = true;
          if (dropped.input.grenade) head.input.grenade = true;
          if (dropped.input.switchWeapon) {
            head.input.switchWeapon = true;
            head.input.switchWeaponDir = dropped.input.switchWeaponDir;
          }
          if (dropped.input.selectWeapon !== undefined && head.input.selectWeapon === undefined) {
            head.input.selectWeapon = dropped.input.selectWeapon;
          }
        }
      }
      client.inputQueue.push({ seq, input: inp });
      break;
    }
  }
}

const server = http.createServer(async (req, res) => {
  const fullUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const urlPath = fullUrl.pathname;

  if (urlPath.startsWith('/api/')) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Ultra-fast Health & Ping endpoint for Global Server Browser
    if (urlPath === '/api/health') {
      let humanTotal = 0;
      for (const r of rooms.values()) humanTotal += r.players.size;
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          name: SERVER_NAME,
          region: SERVER_REGION,
          players: humanTotal,
          maxPlayers: Math.max(32, rooms.size * 32),
          rooms: rooms.size,
          version: '3.2',
        })
      );
      return;
    }

    if (urlPath === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          name: SERVER_NAME,
          region: SERVER_REGION,
          rooms: getRoomSummaries().length,
          lanUrls: getLanUrls(PORT),
        })
      );
      return;
    }

    // Global Server Directory (Built-in Master API — mirrors Cloudflare Worker!)
    if (urlPath === '/api/servers' && req.method === 'GET') {
      const now = Date.now();
      for (const [k, s] of directoryServers.entries()) {
        if ((s.lastSeen ?? 0) < now - 65_000) directoryServers.delete(k);
      }
      let localHumans = 0;
      for (const r of rooms.values()) localHumans += r.players.size;
      const selfBase = PUBLIC_URL || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host || `localhost:${PORT}`}`;
      const list: GlobalServerEntry[] = [];
      const selfEntry: GlobalServerEntry = {
        id: 'self',
        name: SERVER_NAME,
        url: selfBase,
        wsUrl: toWsUrl(selfBase),
        region: SERVER_REGION,
        players: localHumans,
        maxPlayers: Math.max(32, rooms.size * 32),
        rooms: rooms.size,
        version: '3.2',
        lastSeen: now,
      };
      if (!directoryServers.has(selfBase)) list.push(selfEntry);
      for (const s of directoryServers.values()) list.push(s);
      list.sort((a, b) => b.players - a.players || b.rooms - a.rooms);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ servers: list }));
      return;
    }

    if (urlPath === '/api/heartbeat' && req.method === 'POST') {
      const ip = getClientIp(req);
      const now = Date.now();
      if ((hbRateLimit.get(ip) ?? 0) > now - 10_000) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Rate limited' }));
        return;
      }
      hbRateLimit.set(ip, now);
      const body = await readJsonBody(req, 4096);
      const rawUrl = typeof body?.url === 'string' ? body.url.trim().replace(/\/+$/, '') : '';
      if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/.*)?$/.test(rawUrl)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid server URL' }));
        return;
      }
      const entry: GlobalServerEntry = {
        id: rawUrl,
        name: cleanText(String(body?.name ?? 'COMMUNITY ARENA'), 32, 'COMMUNITY ARENA'),
        url: rawUrl,
        wsUrl: toWsUrl(rawUrl),
        region: cleanText(String(body?.region ?? 'EU'), 6, 'EU').toUpperCase(),
        players: Math.max(0, Math.min(999, Number(body?.players) || 0)),
        maxPlayers: Math.max(2, Math.min(999, Number(body?.maxPlayers) || 32)),
        rooms: Math.max(0, Math.min(99, Number(body?.rooms) || 0)),
        version: cleanText(String(body?.version ?? '3.2'), 8, '3.2'),
        lastSeen: now,
      };
      directoryServers.set(rawUrl, entry);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Built-in WebRTC P2P Signaling Relay (mirrors Cloudflare Master Worker /api/p2p/*!)
    if (urlPath.startsWith('/api/p2p/')) {
      const now = Date.now();
      for (const [k, r] of p2pRooms.entries()) {
        if (now - r.lastPoll > 120_000) p2pRooms.delete(k);
      }

      if (urlPath === '/api/p2p/create' && req.method === 'POST') {
        const body = await readJsonBody(req, 4096);
        const code = generateRoomCode(new Set(p2pRooms.keys()));
        const hostToken = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        const hostName = cleanText(String(body?.hostName ?? 'HOST'), 14, 'HOST');
        p2pRooms.set(code, {
          code,
          hostToken,
          hostName,
          createdAt: now,
          lastPoll: now,
          requests: new Map(),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code, hostToken }));
        return;
      }

      if (urlPath === '/api/p2p/join' && req.method === 'POST') {
        const body = await readJsonBody(req, 32768);
        const code = String(body?.code ?? '').trim().toUpperCase();
        const offerSdp = typeof body?.offerSdp === 'string' ? body.offerSdp : '';
        const rec = p2pRooms.get(code);
        if (!rec || !offerSdp) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `P2P room "${code}" not found.` }));
          return;
        }
        const peerId = `p_${Math.random().toString(36).slice(2, 10)}`;
        rec.requests.set(peerId, { peerId, offerSdp, createdAt: now });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ peerId }));
        return;
      }

      if (urlPath === '/api/p2p/poll' && req.method === 'GET') {
        const code = (fullUrl.searchParams.get('code') || '').trim().toUpperCase();
        const token = fullUrl.searchParams.get('token') || '';
        const peerId = fullUrl.searchParams.get('peerId') || '';
        const rec = p2pRooms.get(code);
        if (!rec) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'P2P room closed.' }));
          return;
        }
        if (token && token === rec.hostToken) {
          rec.lastPoll = now;
          const pending: Array<{ peerId: string; offerSdp: string }> = [];
          for (const reqItem of rec.requests.values()) {
            if (!reqItem.answerSdp) {
              pending.push({ peerId: reqItem.peerId, offerSdp: reqItem.offerSdp });
            }
          }
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ pending }));
          return;
        }
        if (peerId) {
          const item = rec.requests.get(peerId);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ answerSdp: item?.answerSdp ?? null }));
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing params' }));
        return;
      }

      if (urlPath === '/api/p2p/answer' && req.method === 'POST') {
        const body = await readJsonBody(req, 32768);
        const code = String(body?.code ?? '').trim().toUpperCase();
        const token = String(body?.token ?? '');
        const peerId = String(body?.peerId ?? '');
        const answerSdp = typeof body?.answerSdp === 'string' ? body.answerSdp : '';
        const rec = p2pRooms.get(code);
        if (!rec || rec.hostToken !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        const item = rec.requests.get(peerId);
        if (item && answerSdp) {
          item.answerSdp = answerSdp;
          rec.lastPoll = now;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (urlPath === '/api/p2p/close' && req.method === 'POST') {
        const body = await readJsonBody(req, 4096);
        const code = String(body?.code ?? '').trim().toUpperCase();
        const token = String(body?.token ?? '');
        const rec = p2pRooms.get(code);
        if (rec && rec.hostToken === token) {
          p2pRooms.delete(code);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
    }
  }

  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const safeRel = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');

  const candidates = [
    path.join(DIST_DIR, safeRel),
    path.join(PUBLIC_DIR, safeRel),
  ];

  for (const fp of candidates) {
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
      return;
    }
  }

  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(indexHtml).pipe(res);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found. Run "npm run build" or use Vite dev server.');
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192, perMessageDeflate: false });

wss.on('connection', (ws, req) => {
  // Disable TCP Nagle buffering so game inputs & snapshots transmit with <1ms wire delay!
  try {
    req.socket?.setNoDelay?.(true);
  } catch {
    // ignore
  }
  const client: ConnectedClient = {
    id: `c_${nextClientSeq++}`,
    ip: getClientIp(req),
    ws,
    roomCode: null,
    lastInputSeq: 0,
    processedSeq: 0,
    inputQueue: [],
    pingMs: 1,
    lastActivityMs: Date.now(),
    lastChatMs: 0,
    lastTauntMs: 0,
    lastRoomCreateMs: 0,
    msgWindowStart: Date.now(),
    msgWindowCount: 0,
  };
  clients.set(client.id, client);

  send(ws, {
    type: 'welcome',
    clientId: client.id,
    lanUrls: getLanUrls(PORT),
  });
  send(ws, { type: 'room_list', rooms: getRoomSummaries() });

  ws.on('pong', () => {
    client.lastActivityMs = Date.now();
  });

  ws.on('message', (raw) => {
    // Per-second anti-flood guard (60 msgs/sec max per client)
    const now = Date.now();
    client.lastActivityMs = now;
    if (now - client.msgWindowStart >= 1000) {
      client.msgWindowStart = now;
      client.msgWindowCount = 0;
    }
    client.msgWindowCount++;
    if (client.msgWindowCount > 60) return;

    try {
      const parsed = JSON.parse(raw.toString()) as ClientMessage;
      if (!parsed || typeof parsed.type !== 'string') return;
      handleMessage(client, parsed);
    } catch {
      // ignore malformed
    }
  });

  ws.on('close', () => {
    leaveRoom(client);
    clients.delete(client.id);
  });
});

// Dead-socket Heartbeat Reaper: detects sudden Wi-Fi drops / sleeping phones even when OS sends no TCP FIN!
setInterval(() => {
  const now = Date.now();
  for (const client of clients.values()) {
    if (now - client.lastActivityMs > CLIENT_TIMEOUT_MS) {
      try {
        client.ws.terminate();
      } catch {
        // ignore
      }
      leaveRoom(client);
      clients.delete(client.id);
    } else if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.ping();
      } catch {
        // ignore
      }
    }
  }
}, Math.min(4000, Math.max(500, Math.floor(CLIENT_TIMEOUT_MS / 3))));

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n=================================================');
  console.log('  TOTAL TOURNAMENT - Web & Multiplayer Server');
  console.log('=================================================');
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const u of getLanUrls(PORT)) {
    console.log(`  LAN:     ${u}`);
  }
  console.log('=================================================\n');

  // Optional Master Server Heartbeat (only when both PUBLIC_URL & MASTER_URL are configured!)
  if (PUBLIC_URL && MASTER_URL) {
    const sendHeartbeat = async () => {
      let players = 0;
      for (const r of rooms.values()) players += r.players.size;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        await fetch(`${MASTER_URL}/api/heartbeat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            url: PUBLIC_URL,
            name: SERVER_NAME,
            region: SERVER_REGION,
            players,
            maxPlayers: Math.max(32, rooms.size * 32),
            rooms: rooms.size,
            version: '3.2',
          }),
        });
        clearTimeout(timer);
      } catch {
        // Silent fail: master outage NEVER impacts gameplay!
      }
    };
    void sendHeartbeat();
    setInterval(() => void sendHeartbeat(), 30_000);
    console.log(`  Master:  Reporting to ${MASTER_URL} as [${SERVER_REGION}] ${SERVER_NAME}`);
  }
});
