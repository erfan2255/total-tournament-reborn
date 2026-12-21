import { GameDataAssets } from '../shared/assets';
import { GameEngine, SlotAssignment } from '../shared/engine';
import { encodeSnapshot } from '../shared/wire';
import {
  ChatMessage,
  ClientMessage,
  DEFAULT_MATCH_CONFIG,
  GAME_TICK_MS,
  GameMode,
  LobbyFaction,
  LobbyPlayer,
  MAX_PLAYERS,
  MatchConfig,
  PlayerInput,
  RoomState,
  ServerMessage,
  getValidMapsForMode,
} from '../shared/types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

async function waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 2200): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function cleanP2PText(raw: string | undefined, max: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, max);
  return s || fallback;
}

interface RemotePeer {
  clientId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  pingMs: number;
  lastInputSeq: number;
  processedSeq: number;
  inputQueue: { seq: number; input: PlayerInput }[];
}

/**
 * Browser-Hosted Peer-to-Peer Arena Engine (WebRTC DataChannel — The Forest style!).
 * Runs the authoritative GameEngine right inside the Host's browser with zero dedicated VPS needed!
 */
export class P2PHostSession {
  readonly hostClientId = 'p2p_host';
  code = '';
  private hostToken = '';
  private signalBase: string;
  private assets: GameDataAssets;
  private onLocalMessage: (msg: ServerMessage) => void;

  private roomName: string;
  private password: string;
  private locked = false;
  private fillBots: boolean;
  private config: MatchConfig;
  private status: 'lobby' | 'playing' = 'lobby';
  private players = new Map<string, LobbyPlayer>();
  private peers = new Map<string, RemotePeer>();
  private kickCooldowns = new Map<string, number>();
  private bannedNames = new Set<string>();

  private engine: GameEngine | null = null;
  private tickTimer: number | null = null;
  private pollTimer: number | null = null;
  private handledRequests = new Set<string>();
  private chatSeq = 1;
  private closed = false;

  constructor(
    signalBase: string,
    assets: GameDataAssets,
    hostName: string,
    roomName: string,
    faction: LobbyFaction,
    fillBots: boolean,
    config: MatchConfig,
    password: string,
    onLocalMessage: (msg: ServerMessage) => void
  ) {
    this.signalBase = signalBase.replace(/\/+$/, '');
    this.assets = assets;
    this.roomName = cleanP2PText(roomName, 24, `${hostName}'S P2P ARENA`);
    this.password = cleanP2PText(password, 20, '');
    this.fillBots = fillBots;
    this.config = { ...DEFAULT_MATCH_CONFIG, ...config, playerCount: Math.min(16, Math.max(2, config.playerCount)) };
    this.onLocalMessage = onLocalMessage;

    const hostPlayer: LobbyPlayer = {
      clientId: this.hostClientId,
      name: cleanP2PText(hostName, 14, 'HOST'),
      faction,
      ready: true,
      isHost: true,
      slotIndex: 0,
    };
    this.players.set(this.hostClientId, hostPlayer);
  }

  async start(): Promise<string> {
    const res = await fetch(`${this.signalBase}/api/p2p/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostName: this.players.get(this.hostClientId)?.name ?? 'HOST' }),
    });
    if (!res.ok) {
      throw new Error('Could not reach P2P signaling relay.');
    }
    const data = (await res.json()) as { code: string; hostToken: string };
    this.code = data.code;
    this.hostToken = data.hostToken;

    this.onLocalMessage({ type: 'welcome', clientId: this.hostClientId, lanUrls: [] });
    this.broadcastRoomState();
    const pwTag = this.password ? ' [PRIVATE 🔒]' : '';
    this.broadcastChat(
      'SYSTEM',
      'system',
      `Direct P2P Arena [${this.code}]${pwTag} ready! Share code with friends (WebRTC UDP).`
    );

    this.pollTimer = window.setInterval(() => void this.pollIncomingPeers(), 1200);
    return this.code;
  }

  private async pollIncomingPeers(): Promise<void> {
    if (this.closed || !this.code) return;
    try {
      const res = await fetch(
        `${this.signalBase}/api/p2p/poll?code=${encodeURIComponent(this.code)}&token=${encodeURIComponent(this.hostToken)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { pending?: Array<{ peerId: string; offerSdp: string }> };
      for (const req of data.pending ?? []) {
        if (this.handledRequests.has(req.peerId)) continue;
        this.handledRequests.add(req.peerId);
        void this.acceptPeer(req.peerId, req.offerSdp);
      }
    } catch {
      // transient network blip
    }
  }

  private async acceptPeer(peerId: string, offerSdp: string): Promise<void> {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const remote: RemotePeer = {
      clientId: peerId,
      pc,
      dc: null,
      pingMs: 12,
      lastInputSeq: 0,
      processedSeq: 0,
      inputQueue: [],
    };
    this.peers.set(peerId, remote);

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      remote.dc = dc;
      dc.onopen = () => {
        this.sendTo(peerId, { type: 'welcome', clientId: peerId, lanUrls: [] });
      };
      dc.onmessage = (msgEv) => {
        try {
          const parsed = JSON.parse(String(msgEv.data)) as ClientMessage;
          this.handleMessage(peerId, parsed);
        } catch {
          // ignore
        }
      };
      dc.onclose = () => this.removePeer(peerId);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        this.removePeer(peerId);
      }
    };

    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceComplete(pc);
      const answerSdp = pc.localDescription?.sdp;
      if (!answerSdp) return;
      await fetch(`${this.signalBase}/api/p2p/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: this.code, token: this.hostToken, peerId, answerSdp }),
      });
    } catch {
      this.removePeer(peerId);
    }
  }

  private removePeer(clientId: string): void {
    const peer = this.peers.get(clientId);
    if (peer) {
      try {
        peer.dc?.close();
        peer.pc.close();
      } catch {
        // ignore
      }
      this.peers.delete(clientId);
    }
    const leaving = this.players.get(clientId);
    if (leaving) {
      this.players.delete(clientId);
      if (this.engine && leaving.slotIndex >= 0) {
        this.engine.setHumanSlot(leaving.slotIndex, false);
      }
      this.broadcastChat('SYSTEM', 'system', `${leaving.name} disconnected from P2P arena.`);
      this.broadcastRoomState();
    }
  }

  private sendTo(clientId: string, msg: ServerMessage): void {
    if (clientId === this.hostClientId) {
      this.onLocalMessage(msg);
      return;
    }
    const peer = this.peers.get(clientId);
    if (peer?.dc && peer.dc.readyState === 'open') {
      peer.dc.send(JSON.stringify(msg));
    }
  }

  private serializeRoom(): RoomState {
    return {
      code: this.code,
      name: this.roomName,
      hostClientId: this.hostClientId,
      status: this.status,
      fillBots: this.fillBots,
      hasPassword: this.password.length > 0,
      locked: this.locked,
      isP2P: true,
      config: { ...this.config },
      players: Array.from(this.players.values()),
    };
  }

  private broadcastRoomState(): void {
    const msg: ServerMessage = { type: 'room_state', room: this.serializeRoom() };
    this.sendTo(this.hostClientId, msg);
    for (const pid of this.peers.keys()) this.sendTo(pid, msg);
  }

  private broadcastChat(
    sender: string,
    faction: ChatMessage['faction'],
    text: string,
    teamOnly = false
  ): void {
    const message: ChatMessage = {
      id: this.chatSeq++,
      sender,
      faction,
      teamOnly,
      text: text.trim().slice(0, 140),
      timestamp: Date.now(),
    };
    if (!message.text) return;
    for (const [pid, pl] of this.players.entries()) {
      if (teamOnly && faction !== 'system' && pl.faction !== faction) continue;
      this.sendTo(pid, { type: 'chat', message });
    }
  }

  handleLocalCommand(msg: ClientMessage): void {
    this.handleMessage(this.hostClientId, msg);
  }

  private handleMessage(clientId: string, msg: ClientMessage): void {
    const isHost = clientId === this.hostClientId;
    switch (msg.type) {
      case 'ping': {
        const peer = this.peers.get(clientId);
        if (peer && typeof msg.lastRtt === 'number') peer.pingMs = Math.min(999, Math.round(msg.lastRtt));
        this.sendTo(clientId, { type: 'pong', t: msg.t });
        break;
      }

      case 'join_room': {
        if (isHost) return;
        const baseName = cleanP2PText(msg.playerName, 14, 'PLAYER');
        const nameKey = baseName.toUpperCase();
        if (this.bannedNames.has(nameKey)) {
          this.sendTo(clientId, { type: 'error', message: 'You are banned from this P2P arena.' });
          return;
        }
        const kickUntil = this.kickCooldowns.get(nameKey) ?? 0;
        if (kickUntil > Date.now()) {
          const waitSec = Math.ceil((kickUntil - Date.now()) / 1000);
          this.sendTo(clientId, { type: 'error', message: `Kicked by host — wait ${waitSec}s.` });
          return;
        }
        let safeName = baseName;
        const existingNames = new Set(Array.from(this.players.values(), (p) => p.name.toUpperCase()));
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
        if (this.locked) {
          this.sendTo(clientId, { type: 'error', message: 'This P2P arena is locked by the host.' });
          return;
        }
        if (this.password && cleanP2PText(msg.password, 20, '') !== this.password) {
          this.sendTo(clientId, { type: 'error', message: 'WRONG PASSWORD — Enter the P2P room password.' });
          return;
        }
        if (this.players.size >= this.config.playerCount) {
          this.sendTo(clientId, { type: 'error', message: 'P2P arena is full.' });
          return;
        }

        let faction: LobbyFaction = msg.faction;
        let assignedSlot = -1;
        if (this.status === 'playing' && this.engine) {
          if (faction !== 'spectator') {
            const m = this.engine.config.mode;
            const isRoundBased = m === 4 || m === 5 || m === 10;
            const waitNextRound = isRoundBased && this.engine.tick > 15;
            const bot =
              (isRoundBased ? this.engine.units.find((u) => !u.isHuman && u.alive === 0) : undefined) ??
              this.engine.units.find((u) => !u.isHuman);
            if (bot) {
              assignedSlot = bot.id;
              this.engine.setHumanSlot(assignedSlot, true, safeName, waitNextRound);
            } else {
              faction = 'spectator';
            }
          }
        }

        this.players.set(clientId, {
          clientId,
          name: safeName,
          faction,
          ready: false,
          isHost: false,
          slotIndex: assignedSlot,
        });
        this.broadcastRoomState();
        this.broadcastChat('SYSTEM', 'system', `${safeName} joined via Direct P2P!`);

        if (this.status === 'playing' && this.engine) {
          this.sendTo(clientId, {
            type: 'match_started',
            mapIndex: this.engine.config.mapIndex,
            mode: this.engine.config.mode,
            mySlot: assignedSlot,
          });
        }
        break;
      }

      case 'leave_room':
        if (isHost) {
          this.close();
          this.onLocalMessage({ type: 'room_left' });
        } else {
          this.removePeer(clientId);
        }
        break;

      case 'set_faction': {
        if (this.status !== 'lobby') return;
        const p = this.players.get(clientId);
        if (p) {
          p.faction = msg.faction;
          this.broadcastRoomState();
        }
        break;
      }

      case 'toggle_ready': {
        if (this.status !== 'lobby') return;
        const p = this.players.get(clientId);
        if (p) {
          p.ready = !p.ready;
          this.broadcastRoomState();
        }
        break;
      }

      case 'update_room': {
        if (!isHost) return;
        if (msg.fillBots !== undefined) this.fillBots = !!msg.fillBots;
        if (msg.config) {
          this.config = { ...this.config, ...msg.config };
          const valid = getValidMapsForMode(this.config.mode);
          if (!valid.includes(this.config.mapIndex)) this.config.mapIndex = valid[0];
        }
        for (const p of this.players.values()) if (!p.isHost) p.ready = false;
        this.broadcastRoomState();
        break;
      }

      case 'toggle_lock': {
        if (!isHost) return;
        this.locked = !this.locked;
        this.broadcastRoomState();
        this.broadcastChat('SYSTEM', 'system', this.locked ? 'Host LOCKED P2P arena.' : 'Host UNLOCKED P2P arena.');
        break;
      }

      case 'kick_player': {
        if (!isHost || msg.targetClientId === this.hostClientId) return;
        const tp = this.players.get(msg.targetClientId);
        if (tp) {
          this.kickCooldowns.set(tp.name.toUpperCase(), Date.now() + 60_000);
          this.sendTo(msg.targetClientId, { type: 'room_left' });
          this.sendTo(msg.targetClientId, { type: 'error', message: 'Kicked by P2P host (60s cooldown).' });
          this.removePeer(msg.targetClientId);
        }
        break;
      }

      case 'ban_player': {
        if (!isHost || msg.targetClientId === this.hostClientId) return;
        const tp = this.players.get(msg.targetClientId);
        if (tp) {
          this.bannedNames.add(tp.name.toUpperCase());
          this.sendTo(msg.targetClientId, { type: 'room_left' });
          this.sendTo(msg.targetClientId, { type: 'error', message: 'Banned from this P2P arena.' });
          this.removePeer(msg.targetClientId);
        }
        break;
      }

      case 'auto_balance': {
        if (!isHost || this.status !== 'lobby') return;
        let idx = 0;
        for (const p of this.players.values()) {
          if (p.faction === 'spectator') continue;
          p.faction = idx % 2 === 0 ? 'soldier' : 'mutant';
          idx++;
        }
        this.broadcastRoomState();
        break;
      }

      case 'chat': {
        const p = this.players.get(clientId);
        if (!p) return;
        this.broadcastChat(p.name, p.faction, cleanP2PText(msg.text, 120), !!msg.teamOnly);
        break;
      }

      case 'taunt': {
        const p = this.players.get(clientId);
        if (p && p.slotIndex >= 0 && this.engine) {
          this.engine.triggerTaunt(p.slotIndex, msg.text ? cleanP2PText(msg.text, 26) : undefined);
        }
        break;
      }

      case 'start_match':
      case 'restart_match':
        if (isHost) this.startMatch();
        break;

      case 'return_lobby':
        if (isHost) {
          this.stopEngine();
          this.status = 'lobby';
          for (const p of this.players.values()) p.slotIndex = -1;
          this.broadcastRoomState();
        }
        break;

      case 'input': {
        if (!this.engine) return;
        const p = this.players.get(clientId);
        if (!p || p.slotIndex < 0) return;
        const peer = this.peers.get(clientId);
        const inp: PlayerInput = {
          left: !!msg.input?.left,
          right: !!msg.input?.right,
          jump: !!msg.input?.jump,
          down: !!msg.input?.down,
          fire: !!msg.input?.fire,
          grenade: !!msg.input?.grenade,
          switchWeapon: !!msg.input?.switchWeapon,
          switchWeaponDir: msg.input?.switchWeaponDir === -1 ? -1 : 1,
          selectWeapon: msg.input?.selectWeapon,
        };
        if (peer) {
          const isEdgeBoost = msg.seq === 0;
          const seq = isEdgeBoost ? peer.processedSeq : (typeof msg.seq === 'number' ? msg.seq : peer.lastInputSeq + 1);
          if (!isEdgeBoost && seq <= peer.lastInputSeq && msg.seq !== undefined) break;
          if (!isEdgeBoost) peer.lastInputSeq = seq;
          if (isEdgeBoost) {
            const tail = peer.inputQueue[peer.inputQueue.length - 1];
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
              peer.inputQueue.push({ seq: peer.processedSeq, input: inp });
            }
            break;
          }
          if (peer.inputQueue.length >= 2) {
            const dropped = peer.inputQueue.shift()!;
            const head = peer.inputQueue[0];
            if (head) {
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
          peer.inputQueue.push({ seq, input: inp });
        } else {
          this.engine.setInput(p.slotIndex, inp);
        }
        break;
      }
    }
  }

  private stopEngine(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.engine = null;
  }

  private startMatch(): void {
    this.stopEngine();
    const humanList = Array.from(this.players.values());
    const activeHumans = humanList.filter((p) => p.faction !== 'spectator');
    for (const sp of humanList.filter((p) => p.faction === 'spectator')) sp.slotIndex = -1;

    const totalSlots = this.fillBots
      ? Math.max(activeHumans.length, Math.max(2, Math.min(MAX_PLAYERS, this.config.playerCount)))
      : Math.max(2, activeHumans.length);

    const cfg: MatchConfig = {
      ...this.config,
      playerCount: totalSlots,
      preMatchCountdownSec: 3,
      allWeaponsCheat: false,
    };
    const soldiers = activeHumans.filter((p) => p.faction === 'soldier');
    const mutants = activeHumans.filter((p) => p.faction === 'mutant');
    cfg.soldierCount = Math.max(1, Math.min(totalSlots - 1, cfg.soldierCount));
    cfg.mutantCount = totalSlots - cfg.soldierCount;

    const slots: SlotAssignment[] = [];
    let sIdx = 0;
    let mIdx = 0;
    for (let i = 0; i < totalSlots; i++) {
      const isSol = i < cfg.soldierCount;
      if (isSol && sIdx < soldiers.length) {
        const p = soldiers[sIdx++];
        p.slotIndex = i;
        slots.push({ slot: i, name: p.name, isHuman: true, isSoldier: true });
      } else if (!isSol && mIdx < mutants.length) {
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
      }
    }

    this.engine = new GameEngine(this.assets, cfg);
    this.engine.initMatch(slots);
    this.status = 'playing';
    this.broadcastRoomState();

    for (const p of this.players.values()) {
      this.sendTo(p.clientId, {
        type: 'match_started',
        mapIndex: cfg.mapIndex,
        mode: cfg.mode,
        mySlot: p.slotIndex,
      });
    }

    for (const peer of this.peers.values()) {
      peer.inputQueue = [];
      peer.processedSeq = peer.lastInputSeq;
    }

    this.tickTimer = window.setInterval(() => {
      if (!this.engine) return;
      for (const p of this.players.values()) {
        if (p.slotIndex < 0 || p.clientId === this.hostClientId) continue;
        const peer = this.peers.get(p.clientId);
        if (peer && peer.inputQueue.length > 0) {
          let next = peer.inputQueue.shift()!;
          while (peer.inputQueue.length > 0) {
            const newer = peer.inputQueue.shift()!;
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
          this.engine.setInput(p.slotIndex, next.input);
          peer.processedSeq = next.seq;
        }
      }
      const snap = this.engine.step(GAME_TICK_MS);
      const pings: Record<number, number> = {};
      for (const p of this.players.values()) {
        if (p.slotIndex >= 0) {
          pings[p.slotIndex] = p.clientId === this.hostClientId ? 1 : (this.peers.get(p.clientId)?.pingMs ?? 15);
        }
      }
      snap.pings = pings;
      snap.humanCount = this.players.size;
      snap.maxSlots = this.config.playerCount;

      let compactJson: string | null = null;
      for (const p of this.players.values()) {
        if (p.clientId === this.hostClientId) {
          this.onLocalMessage({ type: 'snapshot', snapshot: snap, mySlot: p.slotIndex });
        } else {
          const peer = this.peers.get(p.clientId);
          if (peer?.dc && peer.dc.readyState === 'open') {
            if (!compactJson) compactJson = JSON.stringify(encodeSnapshot(snap));
            peer.dc.send(`{"type":"snapshot","snapshot":${compactJson},"mySlot":${p.slotIndex},"ackSeq":${peer.processedSeq}}`);
          }
        }
      }
    }, GAME_TICK_MS);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopEngine();
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const peer of this.peers.values()) {
      try {
        peer.dc?.close();
        peer.pc.close();
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    if (this.code && this.hostToken) {
      fetch(`${this.signalBase}/api/p2p/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: this.code, token: this.hostToken }),
      }).catch(() => {});
    }
  }
}

/**
 * Browser Peer Client connecting directly to a P2PHostSession over WebRTC UDP DataChannel.
 */
export class P2PPeerClient {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private pingTimer: number | null = null;
  private closed = false;
  pingMs = -1;

  constructor(
    private signalBase: string,
    private onServerMessage: (msg: ServerMessage) => void,
    private onClose: () => void
  ) {
    this.signalBase = signalBase.replace(/\/+$/, '');
  }

  async connect(
    code: string,
    playerName: string,
    faction: LobbyFaction,
    password?: string
  ): Promise<void> {
    const cleanCode = code.trim().toUpperCase();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    const dc = pc.createDataChannel('tt-game', { ordered: true });
    this.dc = dc;

    const openPromise = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('P2P connection timed out (strict NAT/firewall may block direct UDP).'));
      }, 12000);
      dc.onopen = () => {
        clearTimeout(timeout);
        resolve();
      };
      dc.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('WebRTC DataChannel error.'));
      };
    });

    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        if (msg.type === 'pong') {
          this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        }
        this.onServerMessage(msg);
      } catch {
        // ignore
      }
    };
    dc.onclose = () => {
      if (!this.closed) this.onClose();
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceComplete(pc);
    const offerSdp = pc.localDescription?.sdp;
    if (!offerSdp) throw new Error('Failed to gather WebRTC ICE offer.');

    const joinRes = await fetch(`${this.signalBase}/api/p2p/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: cleanCode, offerSdp }),
    });
    if (!joinRes.ok) {
      const err = (await joinRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `P2P room "${cleanCode}" not found.`);
    }
    const { peerId } = (await joinRes.json()) as { peerId: string };

    // Poll for Host's SDP Answer (up to 10s)
    let answerSdp: string | null = null;
    for (let tries = 0; tries < 20 && !this.closed; tries++) {
      await new Promise((r) => setTimeout(r, 500));
      const pollRes = await fetch(
        `${this.signalBase}/api/p2p/poll?code=${encodeURIComponent(cleanCode)}&peerId=${encodeURIComponent(peerId)}`
      );
      if (!pollRes.ok) throw new Error('P2P room closed by host.');
      const data = (await pollRes.json()) as { answerSdp?: string | null };
      if (data.answerSdp) {
        answerSdp = data.answerSdp;
        break;
      }
    }
    if (!answerSdp) throw new Error('P2P host did not answer in time.');

    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    await openPromise;

    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', t: performance.now(), lastRtt: this.pingMs >= 0 ? this.pingMs : 12 });
    }, 2000);
    this.send({ type: 'ping', t: performance.now(), lastRtt: 12 });
    this.send({ type: 'join_room', code: cleanCode, playerName, faction, password });
  }

  send(msg: ClientMessage): void {
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(JSON.stringify(msg));
    }
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    try {
      this.dc?.close();
      this.pc?.close();
    } catch {
      // ignore
    }
    this.dc = null;
    this.pc = null;
  }
}
