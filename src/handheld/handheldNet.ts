// Native Node.js v26 Multiplayer Client for RG35XX Plus / PortMaster
// Uses pure node:https / node:http (never touches undici/performance.markResourceTiming!)
// + built-in WebSocket + raw node:timers -> 100% crash-proof cross-play with PC & Mobile!

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { setInterval as nodeSetInterval, clearInterval as nodeClearInterval } from 'node:timers';
import {
  ChatMessage,
  ClientMessage,
  GameMode,
  GameSnapshot,
  LobbyFaction,
  MatchConfig,
  PlayerInput,
  RoomState,
  RoomSummary,
  ServerMessage,
} from '../shared/types';
import { decodeSnapshot } from '../shared/wire';

export const DEFAULT_MASTER_URL = 'https://tt-reborn-master.erfansh2255.workers.dev';

export interface GlobalServerEntry {
  id: string;
  name: string;
  url: string;
  region?: string;
  players?: number;
  maxPlayers?: number;
  rooms?: number;
  pingMs?: number;
}

export interface HandheldNetCallbacks {
  onStatus: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onRooms: (rooms: RoomSummary[]) => void;
  onRoomState: (room: RoomState) => void;
  onRoomLeft: () => void;
  onMatchStarted: (mapIndex: number, mode: GameMode, mySlot: number) => void;
  onSnapshot: (snapshot: GameSnapshot, mySlot: number, ackSeq?: number) => void;
  onChat: (msg: ChatMessage) => void;
  onError: (msg: string) => void;
  onPing: (ms: number) => void;
}

const CALLSIGN_WORDS = [
  'VIPER', 'BLITZ', 'NOVA', 'APEX', 'KOBRA', 'TITAN', 'STRIKER', 'REAPER',
  'PHANTOM', 'RAVEN', 'GHOST', 'FALCON', 'JACKAL', 'SPECTRE', 'HYDRA', 'VENOM',
  'ROGUE', 'BOLT', 'FURY', 'RAZOR', 'DELTA', 'OMEGA', 'SCORCH', 'TALON',
];

export function generateRandomCallsign(): string {
  const word = CALLSIGN_WORDS[Math.floor(Math.random() * CALLSIGN_WORDS.length)];
  const num = 10 + Math.floor(Math.random() * 90);
  return `${word}${num}`;
}

export function httpToWsUrl(rawUrl: string): string {
  let u = rawUrl.trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u) && !/^wss?:\/\//i.test(u)) {
    u = `ws://${u}`;
  }
  u = u.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  u = u.replace(/\/+$/, '');
  if (!u.endsWith('/ws')) u += '/ws';
  return u;
}

function nodeHttpJson(
  urlStr: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
  timeoutMs = 3000
): Promise<{ ok: boolean; status: number; json: unknown }> {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(urlStr);
      const lib = parsed.protocol === 'https:' ? https : http;
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string | number> = {
        'User-Agent': 'TotalTournamentReborn-Handheld/3.1',
      };
      if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }

      const req = lib.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
          path: parsed.pathname + parsed.search,
          method,
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const status = res.statusCode ?? 0;
            const raw = Buffer.concat(chunks).toString('utf8');
            let json: unknown = null;
            try {
              json = raw ? JSON.parse(raw) : null;
            } catch {
              json = null;
            }
            resolve({ ok: status >= 200 && status < 300, status, json });
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, status: 0, json: null });
      });
      req.on('error', () => {
        resolve({ ok: false, status: 0, json: null });
      });
      if (payload !== undefined) req.write(payload);
      req.end();
    } catch {
      resolve({ ok: false, status: 0, json: null });
    }
  });
}

export async function fetchGlobalServers(masterUrl = DEFAULT_MASTER_URL): Promise<GlobalServerEntry[]> {
  const res = await nodeHttpJson(`${masterUrl.replace(/\/+$/, '')}/api/servers`, 'GET', undefined, 3500);
  if (!res.ok || !res.json || typeof res.json !== 'object') return [];
  const servers = ((res.json as { servers?: GlobalServerEntry[] }).servers ?? []).slice();
  await Promise.all(
    servers.map(async (srv) => {
      const t0 = performance.now();
      const hr = await nodeHttpJson(`${srv.url.replace(/\/+$/, '')}/api/health`, 'GET', undefined, 2200);
      srv.pingMs = hr.ok ? Math.max(1, Math.round(performance.now() - t0)) : -1;
    })
  );
  return servers;
}

export interface HandheldPresencePayload {
  cid: string;
  state: 'menu' | 'sp' | 'mp' | 'p2p';
  mode: number;
  mapIndex: number;
  deltaSec: number;
  matchStarted?: boolean;
}

export function generateHandheldCid(): string {
  try {
    return `hh_${crypto.randomBytes(10).toString('hex')}`;
  } catch {
    return `hh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export async function reportHandheldPresence(
  payload: HandheldPresencePayload,
  masterUrl = DEFAULT_MASTER_URL
): Promise<number> {
  const res = await nodeHttpJson(
    `${masterUrl.replace(/\/+$/, '')}/api/presence`,
    'POST',
    payload,
    2500
  );
  if (!res.ok || !res.json || typeof res.json !== 'object') return -1;
  const n = (res.json as { online?: number }).online;
  return typeof n === 'number' ? n : -1;
}

export async function fetchGlobalOnlineCount(
  cid = generateHandheldCid(),
  masterUrl = DEFAULT_MASTER_URL
): Promise<number> {
  return reportHandheldPresence({ cid, state: 'menu', mode: -1, mapIndex: -1, deltaSec: 0 }, masterUrl);
}

export class HandheldNetClient {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof nodeSetInterval> | null = null;
  private cb: HandheldNetCallbacks;

  status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  serverUrl = '';
  clientId = '';
  pingMs = -1;

  constructor(cb: HandheldNetCallbacks) {
    this.cb = cb;
  }

  connect(rawUrl: string): void {
    this.disconnect();
    const wsUrl = httpToWsUrl(rawUrl);
    if (!wsUrl) {
      this.cb.onError('INVALID SERVER ADDRESS');
      return;
    }
    if (typeof globalThis.WebSocket !== 'function') {
      this.cb.onError('WEBSOCKET UNAVAILABLE IN RUNTIME');
      return;
    }

    this.serverUrl = wsUrl;
    this.setStatus('connecting');
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.setStatus('connected');
        this.send({ type: 'ping', t: performance.now(), lastRtt: 1 });
        this.send({ type: 'list_rooms' });
        this.pingTimer = nodeSetInterval(() => {
          this.send({ type: 'ping', t: performance.now(), lastRtt: this.pingMs >= 0 ? this.pingMs : 1 });
        }, 2500);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.handleMessage(msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.cleanupTimer();
        this.ws = null;
        this.pingMs = -1;
        this.setStatus('disconnected');
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.cb.onError(`CONNECTION FAILED: ${wsUrl}`);
      };
    } catch {
      this.setStatus('disconnected');
      this.cb.onError(`INVALID URL: ${wsUrl}`);
    }
  }

  disconnect(): void {
    this.cleanupTimer();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.onopen = null;
        old.onmessage = null;
        old.onclose = null;
        old.onerror = null;
        old.close();
      } catch {
        // ignore
      }
    }
    this.pingMs = -1;
    this.setStatus('disconnected');
  }

  private cleanupTimer(): void {
    if (this.pingTimer !== null) {
      nodeClearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private setStatus(s: 'disconnected' | 'connecting' | 'connected'): void {
    this.status = s;
    this.cb.onStatus(s);
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.clientId = msg.clientId;
        break;
      case 'room_list':
        this.cb.onRooms(msg.rooms);
        break;
      case 'room_state':
        this.cb.onRoomState(msg.room);
        break;
      case 'room_left':
        this.cb.onRoomLeft();
        break;
      case 'match_started':
        this.cb.onMatchStarted(msg.mapIndex, msg.mode, msg.mySlot);
        break;
      case 'snapshot':
        this.cb.onSnapshot(decodeSnapshot(msg.snapshot), msg.mySlot, msg.ackSeq);
        break;
      case 'chat':
        this.cb.onChat(msg.message);
        break;
      case 'error':
        this.cb.onError(msg.message);
        break;
      case 'pong':
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.cb.onPing(this.pingMs);
        break;
    }
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // ignore transient socket error
      }
    }
  }

  listRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  createRoom(
    playerName: string,
    roomName: string,
    faction: LobbyFaction,
    fillBots: boolean,
    config: MatchConfig,
    password = ''
  ): void {
    this.send({ type: 'create_room', playerName, roomName, faction, fillBots, config, password });
  }

  joinRoom(code: string, playerName: string, faction: LobbyFaction, password = ''): void {
    this.send({ type: 'join_room', code, playerName, faction, password });
  }

  leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  setFaction(faction: LobbyFaction): void {
    this.send({ type: 'set_faction', faction });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  sendInput(input: PlayerInput, seq: number): void {
    this.send({ type: 'input', input, seq });
  }
}
