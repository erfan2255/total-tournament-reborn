import { GameDataAssets } from '../shared/assets';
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
  VoteState,
} from '../shared/types';
import { decodeSnapshot } from '../shared/wire';
import { P2PHostSession, P2PPeerClient } from './p2p';

export interface NetCallbacks {
  onStatusChange: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onWelcome: (clientId: string, lanUrls: string[]) => void;
  onRoomList: (rooms: RoomSummary[]) => void;
  onRoomState: (room: RoomState) => void;
  onRoomLeft: () => void;
  onMatchStarted: (mapIndex: number, mode: GameMode, mySlot: number) => void;
  onSnapshot: (snapshot: GameSnapshot, mySlot: number, ackSeq?: number) => void;
  onChat: (message: ChatMessage) => void;
  onVoteState: (vote: VoteState) => void;
  onError: (message: string) => void;
  onPing: (ms: number) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private p2pHost: P2PHostSession | null = null;
  private p2pPeer: P2PPeerClient | null = null;
  private cb: NetCallbacks;
  private pingTimer: number | null = null;
  clientId = '';
  lanUrls: string[] = [];
  pingMs = -1;
  status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  isP2P = false;

  constructor(cb: NetCallbacks) {
    this.cb = cb;
  }

  getDefaultWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private dispatchServerMsg(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.clientId = msg.clientId;
        this.lanUrls = msg.lanUrls;
        this.cb.onWelcome(msg.clientId, msg.lanUrls);
        break;
      case 'room_list':
        this.cb.onRoomList(msg.rooms);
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
      case 'vote_state':
        this.cb.onVoteState(msg.vote);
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

  connect(customUrl?: string): void {
    this.disconnect();
    this.isP2P = false;
    const url = customUrl?.trim() || this.getDefaultWsUrl();
    this.setStatus('connecting');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.setStatus('connected');
        this.pingTimer = window.setInterval(() => {
          this.send({ type: 'ping', t: performance.now(), lastRtt: this.pingMs >= 0 ? this.pingMs : 1 });
        }, 2000);
        this.send({ type: 'ping', t: performance.now(), lastRtt: 1 });
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.dispatchServerMsg(msg);
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        this.cleanupTimers();
        this.ws = null;
        this.setStatus('disconnected');
      };

      ws.onerror = () => {
        this.cb.onError(`Could not connect to ${url}`);
      };
    } catch {
      this.setStatus('disconnected');
      this.cb.onError(`Invalid WebSocket URL: ${url}`);
    }
  }

  async hostP2P(
    signalBase: string,
    assets: GameDataAssets,
    playerName: string,
    roomName: string,
    faction: LobbyFaction,
    fillBots: boolean,
    config: MatchConfig,
    password = ''
  ): Promise<void> {
    this.disconnect();
    this.isP2P = true;
    this.setStatus('connecting');
    try {
      const host = new P2PHostSession(
        signalBase,
        assets,
        playerName,
        roomName,
        faction,
        fillBots,
        config,
        password,
        (msg) => this.dispatchServerMsg(msg)
      );
      this.p2pHost = host;
      await host.start();
      this.pingMs = 1;
      this.setStatus('connected');
    } catch (err) {
      this.disconnect();
      this.cb.onError(err instanceof Error ? err.message : 'Failed to host P2P room.');
    }
  }

  async joinP2P(
    signalBase: string,
    code: string,
    playerName: string,
    faction: LobbyFaction,
    password = ''
  ): Promise<void> {
    this.disconnect();
    this.isP2P = true;
    this.setStatus('connecting');
    try {
      const peer = new P2PPeerClient(
        signalBase,
        (msg) => this.dispatchServerMsg(msg),
        () => {
          this.disconnect();
          this.cb.onRoomLeft();
          this.cb.onError('Disconnected from P2P host.');
        }
      );
      this.p2pPeer = peer;
      await peer.connect(code, playerName, faction, password);
      this.setStatus('connected');
    } catch (err) {
      this.disconnect();
      this.cb.onError(err instanceof Error ? err.message : 'Failed to join P2P room.');
    }
  }

  disconnect(): void {
    this.cleanupTimers();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.p2pHost) {
      this.p2pHost.close();
      this.p2pHost = null;
    }
    if (this.p2pPeer) {
      this.p2pPeer.close();
      this.p2pPeer = null;
    }
    this.isP2P = false;
    this.setStatus('disconnected');
  }

  private cleanupTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private setStatus(s: 'disconnected' | 'connecting' | 'connected'): void {
    this.status = s;
    this.cb.onStatusChange(s);
  }

  send(msg: ClientMessage): void {
    if (this.p2pHost) {
      this.p2pHost.handleLocalCommand(msg);
      return;
    }
    if (this.p2pPeer) {
      this.p2pPeer.send(msg);
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  listRooms(): void {
    if (!this.isP2P) this.send({ type: 'list_rooms' });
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
    if (this.p2pHost || this.p2pPeer) {
      this.send({ type: 'leave_room' });
      this.disconnect();
      this.cb.onRoomLeft();
      return;
    }
    this.send({ type: 'leave_room' });
  }

  setFaction(faction: LobbyFaction): void {
    this.send({ type: 'set_faction', faction });
  }

  toggleReady(): void {
    this.send({ type: 'toggle_ready' });
  }

  updateRoom(config?: Partial<MatchConfig>, fillBots?: boolean): void {
    this.send({ type: 'update_room', config, fillBots });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  restartMatch(): void {
    this.send({ type: 'restart_match' });
  }

  returnLobby(): void {
    this.send({ type: 'return_lobby' });
  }

  sendChat(text: string, teamOnly = false): void {
    this.send({ type: 'chat', text, teamOnly });
  }

  kickPlayer(targetClientId: string): void {
    this.send({ type: 'kick_player', targetClientId });
  }

  banPlayer(targetClientId: string): void {
    this.send({ type: 'ban_player', targetClientId });
  }

  toggleLock(): void {
    this.send({ type: 'toggle_lock' });
  }

  transferHost(targetClientId: string): void {
    this.send({ type: 'transfer_host', targetClientId });
  }

  autoBalance(): void {
    this.send({ type: 'auto_balance' });
  }

  sendTaunt(text?: string): void {
    this.send({ type: 'taunt', text });
  }

  voteMap(optionId: number): void {
    this.send({ type: 'vote_map', optionId });
  }

  sendInput(input: PlayerInput, seq?: number): void {
    this.send({ type: 'input', input, seq });
  }
}
