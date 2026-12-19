// Native PortMaster / PMJS Audio Engine (FFmpeg + SDL2 Audio via NativeHost.media)
// Plays all 90 studio-mastered MP3 SFX, spatial stereo panning, Xavier Announcer & looping arena music!

import { CombatFxEvent, GameSnapshot, SoundEvent } from '../shared/types';
import { StudioSfxKey } from '../client/audio';

interface NativeMediaHost {
  loadAudio(relPath: string, opts?: Record<string, unknown>): { handle: number; duration: number };
  playAudio(handle: number, loop: boolean, offsetSec: number): boolean;
  stopAudio(handle: number): boolean;
  setAudioParameters(handle: number, volume: number, pitch: number, pan: number): boolean;
  audioIsPlaying?(handle: number): boolean;
  releaseAudio?(handle: number): void;
  setMasterVolume?(vol: number): void;
}

const ANNOUNCER_MAP: Record<string, StudioSfxKey> = {
  'FIRST BLOOD!': 'ann_first_blood',
  'DOUBLE KILL!': 'ann_double_kill',
  'TRIPLE KILL!': 'ann_triple_kill',
  'MEGA KILL!': 'ann_mega_kill',
  'KILLING SPREE!': 'ann_killing_spree',
  'RAMPAGE!': 'ann_rampage',
  'UNSTOPPABLE!': 'ann_unstoppable',
  'GODLIKE!': 'ann_godlike',
  'QUAD DAMAGE!': 'ann_quad_damage',
  'FLAG CAPTURED!': 'ann_flag_captured',
  'FLAG CARRIER KILLED!': 'ann_flag_killed',
  'FINAL TIER: RAILGUN!': 'ann_final_tier',
  'FINAL TIER: GOLDEN SAW!': 'ann_final_tier',
  'NEW HILL ZONE!': 'ann_new_hill',
  'NEW JUGGERNAUT!': 'ann_juggernaut',
  'ROUND OVER!': 'ann_round_over',
  'SOLDIERS WIN ROUND!': 'ann_round_over',
  'MUTANTS WIN ROUND!': 'ann_round_over',
  'SURVIVORS WIN ROUND!': 'ann_round_over',
  'INFECTION OUTBREAK!': 'ann_outbreak',
  'LAST SURVIVOR!': 'ann_last_survivor',
  'AIRDROP INCOMING!': 'ann_airdrop',
  'CRUSHED!': 'ann_airdrop_crushed',
};

export class HandheldAudio {
  private media: NativeMediaHost | null;
  private handles = new Map<string, number>();
  private failed = new Set<string>();
  private lastPlayMs = new Map<string, number>();

  private currentMusicKey: StudioSfxKey | null = null;
  private currentMusicHandle = 0;
  private currentAnnHandle = 0;
  private chainsawHandle = 0;
  private chainsawActive = false;
  private chainsawStopAtMs = 0;
  private zombieVoices = new Map<number, { lifeKey: string; idx: number }>();

  enabled = true;
  sfxVolume = 0.7;
  musicVolume = 0.5;
  announcerVolume = 0.8;

  constructor(media: NativeMediaHost | null) {
    this.media = media;
  }

  private getHandle(key: string): number {
    if (!this.media || this.failed.has(key)) return 0;
    const existing = this.handles.get(key);
    if (existing) return existing;
    try {
      const res = this.media.loadAudio(`assets/sfx/${key}.mp3`);
      if (res && res.handle) {
        this.handles.set(key, res.handle);
        return res.handle;
      }
    } catch {
      this.failed.add(key);
    }
    return 0;
  }

  private pickVariant(base: string, count: number): string {
    if (count <= 1) return base;
    return `${base}_${1 + Math.floor(Math.random() * count)}`;
  }

  private getZombieVoiceKey(ownerId: number, lifeKey: string): string {
    const prev = this.zombieVoices.get(ownerId);
    let idx: number;
    if (prev && prev.lifeKey === lifeKey) {
      idx = prev.idx;
    } else {
      idx = Math.floor(Math.random() * 5);
      if (prev && idx === prev.idx) {
        idx = (idx + 1 + Math.floor(Math.random() * 4)) % 5;
      }
      this.zombieVoices.set(ownerId, { lifeKey, idx });
    }
    return `zombie_claw_swing_${idx + 1}`;
  }

  private pumpChainsaw(volScale: number, pan: number): void {
    if (!this.enabled || !this.media) return;
    const finalVol = Math.max(0.05, Math.min(1, this.sfxVolume * volScale));
    const h = this.getHandle('wpn_chainsaw');
    if (!h) return;
    this.chainsawHandle = h;
    this.chainsawStopAtMs = performance.now() + 260;
    try {
      this.media.setAudioParameters(h, finalVol, 1.0, Math.max(-1, Math.min(1, pan)));
      if (!this.chainsawActive) {
        this.media.stopAudio(h);
        this.media.playAudio(h, true, 0); // Continuous seamless loop while Fire is held!
        this.chainsawActive = true;
      }
    } catch {
      // ignore transient driver errors
    }
  }

  stopChainsaw(): void {
    if (!this.chainsawActive) return;
    this.chainsawActive = false;
    this.chainsawStopAtMs = 0;
    if (this.media && this.chainsawHandle) {
      try {
        this.media.stopAudio(this.chainsawHandle);
      } catch {
        // ignore
      }
    }
  }

  tick(now: number): void {
    if (this.chainsawActive && now >= this.chainsawStopAtMs) {
      this.stopChainsaw();
    }
  }

  private playKey(
    key: string,
    bus: 'sfx' | 'announcer',
    volScale = 1,
    pan = 0,
    cooldownMs = 40,
    pitch = 1
  ): void {
    if (!this.enabled || !this.media) return;
    const busVol = bus === 'announcer' ? this.announcerVolume : this.sfxVolume;
    const finalVol = Math.max(0, Math.min(1, busVol * volScale));
    if (finalVol <= 0.01) return;

    const now = performance.now();
    const prev = this.lastPlayMs.get(key) ?? 0;
    if (cooldownMs > 0 && now - prev < cooldownMs) return;
    this.lastPlayMs.set(key, now);

    const h = this.getHandle(key);
    if (!h) return;
    try {
      if (bus === 'announcer' && this.currentAnnHandle && this.currentAnnHandle !== h) {
        this.media.stopAudio(this.currentAnnHandle);
      }
      this.media.stopAudio(h);
      this.media.setAudioParameters(h, finalVol, pitch, Math.max(-1, Math.min(1, pan)));
      this.media.playAudio(h, false, 0);
      if (bus === 'announcer') this.currentAnnHandle = h;
    } catch {
      // ignore transient audio driver errors
    }
  }

  syncVolumes(): void {
    if (!this.media || !this.currentMusicHandle) return;
    try {
      const v = this.enabled ? Math.max(0, Math.min(1, this.musicVolume * 0.72)) : 0;
      this.media.setAudioParameters(this.currentMusicHandle, v, 1, 0);
    } catch {
      // ignore
    }
  }

  playMenuMusic(): void {
    this.startMusic('music_menu');
  }

  playArenaMusic(mapIndex: number): void {
    this.startMusic(mapIndex % 2 === 0 ? 'music_arena_1' : 'music_arena_2');
  }

  stopMusic(): void {
    if (this.media && this.currentMusicHandle) {
      try {
        this.media.stopAudio(this.currentMusicHandle);
      } catch {
        // ignore
      }
    }
    this.currentMusicHandle = 0;
    this.currentMusicKey = null;
  }

  private startMusic(key: StudioSfxKey): void {
    if (!this.media) return;
    if (this.currentMusicKey === key && this.currentMusicHandle) {
      this.syncVolumes();
      return;
    }
    this.stopMusic();
    const h = this.getHandle(key);
    if (!h) return;
    try {
      const v = this.enabled ? Math.max(0, Math.min(1, this.musicVolume * 0.72)) : 0;
      this.media.setAudioParameters(h, v, 1, 0);
      this.media.playAudio(h, true, 0);
      this.currentMusicKey = key;
      this.currentMusicHandle = h;
    } catch {
      // ignore
    }
  }

  playUiClick(): void {
    this.playKey('ui_click', 'sfx', 0.65, 0, 50);
  }

  playWeaponSwitch(): void {
    this.playKey('wpn_switch', 'sfx', 0.55, 0, 70);
  }

  playAnnouncer(text: string): void {
    const key = ANNOUNCER_MAP[text.toUpperCase()];
    if (!key) return;
    const picked = key === 'ann_airdrop' && Math.random() < 0.5 ? 'ann_airdrop_2' : key;
    this.playKey(picked, 'announcer', 0.95, 0, 220);
  }

  playMatchEnd(victory: boolean): void {
    this.playKey(victory ? 'match_victory' : 'match_defeat', 'sfx', 0.85, 0, 500);
    this.playKey(victory ? 'ann_victory' : 'ann_defeat', 'announcer', 0.95, 0, 500);
  }

  playSounds(sounds: SoundEvent[], mySlot: number): void {
    for (const s of sounds) {
      if (s.soundId === 9) {
        this.playKey('flag_taken', 'sfx', 0.85, 0, 200);
      } else if (s.soundId === 4 && (s.targetSlot === undefined || s.targetSlot < 0 || s.targetSlot === mySlot)) {
        this.playKey('pickup_item', 'sfx', 0.65, 0, 120);
      }
    }
  }

  playFxEvents(events: CombatFxEvent[], mySlot: number, snap: GameSnapshot): void {
    const me = mySlot >= 0 ? snap.units[mySlot] : undefined;
    const listenerX = me ? me.x : 0;
    const spatial = (wx: number): { pan: number; atten: number } => {
      if (!me) return { pan: 0, atten: 0.65 };
      const dx = wx - listenerX;
      const dist = Math.abs(dx);
      if (dist > 340) return { pan: 0, atten: 0 };
      const pan = Math.max(-0.85, Math.min(0.85, dx / 220));
      const atten = Math.max(0.18, 1 - dist / 360);
      return { pan, atten };
    };

    for (const ev of events) {
      if (ev.kind === 'fire') {
        const isMe = ev.owner === mySlot;
        const sp = isMe ? { pan: 0, atten: 1 } : spatial(ev.x);
        if (sp.atten <= 0) continue;
        const unit = snap.units[ev.owner];
        if (ev.weapon === 0 && snap.mode === 10 && unit?.infected) {
          const zKey = this.getZombieVoiceKey(ev.owner, `${snap.round ?? 1}_${unit?.deaths ?? 0}`);
          this.playKey(zKey, 'sfx', 0.88 * sp.atten, sp.pan, 280, 0.96 + Math.random() * 0.08);
        } else if (ev.weapon === 0) {
          this.pumpChainsaw(0.72 * sp.atten, sp.pan);
        } else if (ev.weapon === 1) {
          this.playKey(this.pickVariant('wpn_mg', 2), 'sfx', 0.62 * sp.atten, sp.pan, 65, 0.96 + Math.random() * 0.08);
        } else if (ev.weapon === 2) {
          this.playKey(this.pickVariant('wpn_shotgun', 2), 'sfx', 0.82 * sp.atten, sp.pan, 90);
        } else if (ev.weapon === 3) {
          this.playKey(this.pickVariant('wpn_rocket', 2), 'sfx', 0.86 * sp.atten, sp.pan, 95);
        } else if (ev.weapon === 4) {
          this.playKey(this.pickVariant('wpn_plasma', 2), 'sfx', 0.72 * sp.atten, sp.pan, 70);
        } else if (ev.weapon === 5) {
          this.playKey(this.pickVariant('wpn_railgun', 2), 'sfx', 0.9 * sp.atten, sp.pan, 120);
        }
      } else if (ev.kind === 'hit') {
        if (ev.attacker === mySlot) {
          this.playKey(ev.killed ? 'kill_confirm' : 'hitmarker', 'sfx', ev.killed ? 0.85 : 0.65, 0, 55);
        }
        const sp = spatial(ev.x);
        if (sp.atten > 0) {
          const attacker = snap.units[ev.attacker];
          const victim = snap.units[ev.victim];
          if (ev.weapon === 0 && snap.mode === 10 && attacker?.infected) {
            this.playKey(
              this.pickVariant(ev.killed ? 'zombie_feed_chew' : 'zombie_bite_tear', ev.killed ? 2 : 3),
              'sfx',
              0.85 * sp.atten,
              sp.pan,
              110
            );
          } else if (ev.killed) {
            const deathBase = snap.mode === 10 && victim?.infected ? 'zombie_death' : 'death';
            this.playKey(this.pickVariant(deathBase, 2), 'sfx', 0.72 * sp.atten, sp.pan, 110);
          }
        }
      } else if (ev.kind === 'impact') {
        if (ev.weapon === 3) {
          const sp = spatial(ev.x);
          if (sp.atten > 0) this.playKey(this.pickVariant('explosion', 2), 'sfx', 0.9 * sp.atten, sp.pan, 90);
        }
      } else if (ev.kind === 'grenade_throw') {
        const sp = ev.owner === mySlot ? { pan: 0, atten: 1 } : spatial(ev.x);
        if (sp.atten > 0) this.playKey('grenade_throw', 'sfx', 0.78 * sp.atten, sp.pan, 90);
      } else if (ev.kind === 'grenade_bounce') {
        const sp = spatial(ev.x);
        if (sp.atten > 0) this.playKey('grenade_bounce', 'sfx', 0.55 * sp.atten, sp.pan, 80);
      } else if (ev.kind === 'grenade_explode') {
        const sp = spatial(ev.x);
        if (sp.atten > 0) this.playKey('grenade_explode', 'sfx', 0.95 * sp.atten, sp.pan, 90);
      } else if (ev.kind === 'jump') {
        if (ev.unitId === mySlot) {
          this.playKey(ev.doubleJump ? 'double_jump' : this.pickVariant('jump', 2), 'sfx', 0.62, 0, 80);
        }
      } else if (ev.kind === 'land') {
        if (ev.unitId === mySlot && (ev.fallPx ?? 0) >= 24) {
          this.playKey(this.pickVariant('land', 2), 'sfx', 0.55, 0, 120);
        }
      } else if (ev.kind === 'pickup') {
        if (ev.unitId === mySlot) {
          const k = ev.itemType === 2 ? 'pickup_quad' : ev.itemType >= 3 && ev.itemType <= 6 ? 'pickup_weapon' : 'pickup_item';
          this.playKey(k, 'sfx', 0.78, 0, 90);
        }
      } else if (ev.kind === 'outbreak') {
        this.playKey(this.pickVariant('zombie_turn_scream', 2), 'sfx', 0.82, 0, 200);
      } else if (ev.kind === 'cured') {
        if (ev.unitId === mySlot) this.playKey('bio_cure', 'sfx', 0.8, 0, 150);
      } else if (ev.kind === 'airdrop_plane') {
        this.playKey('airdrop_plane', 'sfx', 0.65, 0, 800);
      } else if (ev.kind === 'airdrop_deploy') {
        this.playKey('airdrop_deploy', 'sfx', 0.75, 0, 300);
      } else if (ev.kind === 'airdrop_land') {
        this.playKey('airdrop_land', 'sfx', 0.8, 0, 250);
      } else if (ev.kind === 'airdrop_open') {
        this.playKey('airdrop_open', 'sfx', 0.85, 0, 200);
      }
    }
  }

  dispose(): void {
    this.stopChainsaw();
    this.stopMusic();
    if (!this.media?.releaseAudio) return;
    for (const h of this.handles.values()) {
      try {
        this.media.releaseAudio(h);
      } catch {
        // ignore
      }
    }
    this.handles.clear();
  }
}
