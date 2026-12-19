// Total Tournament Reborn — Studio 3-Bus WebAudio Engine
// Supports mastered ElevenLabs MP3 sample bank, stereo spatial panning,
// polyphony/cooldown limiting, automatic announcer music ducking, and Master Compressor.

export const STUDIO_SFX_KEYS = [
  'wpn_chainsaw',
  'wpn_mg_1', 'wpn_mg_2',
  'wpn_shotgun_1', 'wpn_shotgun_2',
  'wpn_rocket_1', 'wpn_rocket_2',
  'wpn_plasma_1', 'wpn_plasma_2',
  'wpn_railgun_1', 'wpn_railgun_2',
  'explosion_1', 'explosion_2',
  'grenade_throw', 'grenade_bounce', 'grenade_explode',
  'zombie_infect', 'bio_cure',
  'zombie_claw_swing_1', 'zombie_claw_swing_2', 'zombie_claw_swing_3', 'zombie_claw_swing_4', 'zombie_claw_swing_5',
  'zombie_bite_tear_1', 'zombie_bite_tear_2', 'zombie_bite_tear_3',
  'zombie_feed_chew_1', 'zombie_feed_chew_2',
  'zombie_turn_scream_1', 'zombie_turn_scream_2',
  'zombie_growl_chase_1', 'zombie_growl_chase_2',
  'zombie_death_1', 'zombie_death_2',
  'hitmarker', 'kill_confirm',
  'jump_1', 'jump_2', 'double_jump',
  'land_1', 'land_2',
  'pickup_item', 'pickup_weapon', 'pickup_quad',
  'death_1', 'death_2',
  'flag_taken', 'flag_captured',
  'ui_click', 'player_join',
  'wpn_switch', 'wpn_empty',
  'countdown_beep', 'countdown_go',
  'match_victory', 'match_defeat',
  'ann_victory', 'ann_defeat',
  'ann_count_3', 'ann_count_2', 'ann_count_1', 'ann_fight',
  'ann_first_blood', 'ann_double_kill', 'ann_triple_kill', 'ann_mega_kill',
  'ann_killing_spree', 'ann_rampage', 'ann_unstoppable', 'ann_godlike',
  'ann_quad_damage', 'ann_flag_captured', 'ann_flag_killed',
  'ann_final_tier', 'ann_new_hill', 'ann_juggernaut', 'ann_round_over',
  'ann_outbreak', 'ann_last_survivor',
  'ann_airdrop', 'ann_airdrop_2', 'ann_airdrop_crushed',
  'airdrop_plane', 'airdrop_deploy', 'airdrop_chute_rip',
  'airdrop_land', 'airdrop_open', 'airdrop_flare', 'airdrop_destroy',
  'music_menu', 'music_arena_1', 'music_arena_2',
] as const;

export type StudioSfxKey = (typeof STUDIO_SFX_KEYS)[number];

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

export class RetroMidiAudio {
  private ctx: AudioContext | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDuck: GainNode | null = null;
  private announcerBus: GainNode | null = null;

  private rawBuffers = new Map<string, ArrayBuffer>();
  private decoded = new Map<string, AudioBuffer>();
  private decoding = new Set<string>();

  private currentMusicKey: StudioSfxKey | null = null;
  private currentMusicSource: AudioBufferSourceNode | null = null;
  private activeMusicSources = new Set<AudioBufferSourceNode>();
  private musicLoopTimer: number | null = null;
  private musicSessionId = 0;
  private pendingMusicKey: StudioSfxKey | null = null;
  private currentAnnouncerSource: AudioBufferSourceNode | null = null;
  private lastPlayMs = new Map<string, number>();

  enabled = true;
  musicVolume = 0.5;
  sfxVolume = 0.7;
  announcerVolume = 0.8;

  constructor(_legacyMidiBuffers?: Record<string, ArrayBuffer>, studioRawBuffers?: Record<string, ArrayBuffer>) {
    if (studioRawBuffers) {
      for (const [k, buf] of Object.entries(studioRawBuffers)) {
        this.rawBuffers.set(k, buf);
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      // Master Broadcast Compressor: prevents distortion even during 32-player rocket mayhem!
      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -10;
      this.masterComp.knee.value = 12;
      this.masterComp.ratio.value = 5.5;
      this.masterComp.attack.value = 0.003;
      this.masterComp.release.value = 0.16;
      this.masterComp.connect(this.ctx.destination);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.masterComp);

      this.musicDuck = this.ctx.createGain();
      this.musicDuck.gain.value = 1.0;
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.musicDuck);
      this.musicDuck.connect(this.masterComp);

      this.announcerBus = this.ctx.createGain();
      this.announcerBus.connect(this.masterComp);

      this.syncBusVolumes();
      this.preloadDecodeAll();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        if (this.pendingMusicKey && !this.currentMusicSource) {
          this.startMusicKey(this.pendingMusicKey);
        }
      }).catch(() => {});
    }
    return this.ctx;
  }

  private syncBusVolumes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(this.enabled ? this.sfxVolume * 0.92 : 0, now, 0.02);
    }
    if (this.musicBus) {
      this.musicBus.gain.setTargetAtTime(this.enabled ? this.musicVolume * 0.85 : 0, now, 0.05);
    }
    if (this.announcerBus) {
      this.announcerBus.gain.setTargetAtTime(this.enabled ? this.announcerVolume * 1.0 : 0, now, 0.02);
    }
  }

  private async decodeKey(key: string): Promise<AudioBuffer | null> {
    if (this.decoded.has(key)) return this.decoded.get(key)!;
    const ctx = this.ctx;
    if (!ctx || this.decoding.has(key)) return null;
    this.decoding.add(key);

    try {
      let arr = this.rawBuffers.get(key);
      if (!arr) {
        const res = await fetch(`/assets/sfx/${key}.mp3`);
        if (!res.ok) return null;
        arr = await res.arrayBuffer();
      }
      // Copy buffer because decodeAudioData detaches the ArrayBuffer
      const copy = arr.slice(0);
      const buf = await ctx.decodeAudioData(copy);
      this.decoded.set(key, buf);
      this.rawBuffers.delete(key); // Free raw encoded bytes once decoded!
      if (this.pendingMusicKey === key && !this.currentMusicSource && this.enabled && this.musicVolume > 0.01) {
        this.startMusicKey(key as StudioSfxKey);
      }
      return buf;
    } catch {
      return null;
    } finally {
      this.decoding.delete(key);
    }
  }

  private preloadDecodeAll(): void {
    // Decode critical combat & UI sounds immediately in parallel, music tracks right alongside
    for (const key of STUDIO_SFX_KEYS) {
      void this.decodeKey(key);
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && this.pendingMusicKey && !this.currentMusicSource) {
      this.startMusicKey(this.pendingMusicKey);
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.syncBusVolumes();
    if (!on) {
      this.stopMusicSourceOnly();
    } else if (this.pendingMusicKey && !this.currentMusicSource) {
      this.startMusicKey(this.pendingMusicKey);
    }
  }

  updateVolumes(sfx: number, music: number, announcer: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.musicVolume = Math.max(0, Math.min(1, music));
    this.announcerVolume = Math.max(0, Math.min(1, announcer));
    this.enabled = this.sfxVolume > 0 || this.musicVolume > 0 || this.announcerVolume > 0;
    this.syncBusVolumes();
    if (this.musicVolume <= 0.01) {
      this.stopMusicSourceOnly();
    } else if (this.pendingMusicKey && !this.currentMusicSource) {
      this.startMusicKey(this.pendingMusicKey);
    }
  }

  private canTrigger(tag: string, cooldownMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayMs.get(tag) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastPlayMs.set(tag, now);
    return true;
  }

  private playBuffer(
    key: StudioSfxKey,
    bus: 'sfx' | 'announcer',
    gain = 1.0,
    pan = 0,
    pitchJitter = 0
  ): AudioBufferSourceNode | null {
    if (!this.enabled || gain <= 0.03) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;

    const buf = this.decoded.get(key);
    if (!buf) {
      void this.decodeKey(key);
      return null;
    }

    const targetBus = bus === 'announcer' ? this.announcerBus : this.sfxBus;
    if (!targetBus) return null;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (pitchJitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    }

    const g = ctx.createGain();
    g.gain.value = Math.max(0.01, Math.min(1.35, gain));

    if (Math.abs(pan) > 0.04 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      src.connect(g).connect(panner).connect(targetBus);
    } else {
      src.connect(g).connect(targetBus);
    }

    src.start(ctx.currentTime + 0.002);
    return src;
  }

  private pickTwo(a: StudioSfxKey, b: StudioSfxKey): StudioSfxKey {
    return Math.random() < 0.5 ? a : b;
  }

  // ---- Music Engine (Gapless Dual-Deck Crossfade Loops + Announcer Ducking) ----

  private stopMusicSourceOnly(): void {
    this.musicSessionId++;
    if (this.musicLoopTimer !== null) {
      window.clearTimeout(this.musicLoopTimer);
      this.musicLoopTimer = null;
    }
    for (const src of this.activeMusicSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeMusicSources.clear();
    this.currentMusicSource = null;
    this.currentMusicKey = null;
  }

  private startMusicKey(key: StudioSfxKey): void {
    this.pendingMusicKey = key;
    if (!this.enabled || this.musicVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.musicBus) return;
    if (this.currentMusicKey === key && this.currentMusicSource) return;

    const buf = this.decoded.get(key);
    if (!buf) {
      void this.decodeKey(key);
      return;
    }

    this.stopMusicSourceOnly();
    const session = this.musicSessionId;
    this.currentMusicKey = key;

    // Trim MP3 encoder padding & trailing dip, then crossfade seamlessly between decks
    const trimStart = Math.min(0.08, buf.duration * 0.05);
    const trimEnd = Math.max(trimStart + 2.0, buf.duration - 0.18);
    const playableDur = trimEnd - trimStart;
    const xfade = Math.min(2.2, playableDur * 0.25);
    const stepDur = Math.max(1.0, playableDur - xfade);

    const scheduleDeck = (startTime: number, isFirst: boolean) => {
      if (session !== this.musicSessionId || !this.ctx || !this.musicBus) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const gain = this.ctx.createGain();
      const fadeIn = isFirst ? 0.35 : xfade;
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(1.0, startTime + fadeIn);

      // Smooth fade-out right as the next deck fades in (zero gap, zero click!)
      const fadeOutStart = startTime + stepDur;
      gain.gain.setValueAtTime(1.0, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0.0001, fadeOutStart + xfade);

      src.connect(gain).connect(this.musicBus);
      src.start(startTime, trimStart, playableDur + 0.05);
      src.stop(fadeOutStart + xfade + 0.04);

      this.activeMusicSources.add(src);
      this.currentMusicSource = src;
      src.onended = () => {
        this.activeMusicSources.delete(src);
        try {
          src.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      };

      // Schedule the next deck well ahead of the crossfade point so browser timer jitter never causes a gap
      const nextStartTime = fadeOutStart;
      const wakeMs = Math.max(200, (nextStartTime - this.ctx.currentTime - 0.6) * 1000);
      this.musicLoopTimer = window.setTimeout(() => {
        if (session !== this.musicSessionId || !this.ctx) return;
        const safeStart = Math.max(this.ctx.currentTime + 0.05, nextStartTime);
        scheduleDeck(safeStart, false);
      }, wakeMs);
    };

    scheduleDeck(ctx.currentTime + 0.02, true);
  }

  playMenuMusic(): void {
    this.startMusicKey('music_menu');
  }

  playArenaMusic(mapIndex: number): void {
    const key: StudioSfxKey = mapIndex % 2 === 0 ? 'music_arena_1' : 'music_arena_2';
    this.startMusicKey(key);
  }

  stopMusic(): void {
    this.pendingMusicKey = null;
    this.stopMusicSourceOnly();
  }

  suspend(): void {
    this.stopMusic();
    if (this.ctx) {
      try {
        void this.ctx.suspend();
      } catch {
        // ignore
      }
    }
  }

  private duckMusic(durationSec = 1.55): void {
    if (!this.ctx || !this.musicDuck) return;
    const now = this.ctx.currentTime;
    this.musicDuck.gain.cancelScheduledValues(now);
    this.musicDuck.gain.setValueAtTime(this.musicDuck.gain.value, now);
    // Smooth -6dB duck so Xavier's voice commands the arena!
    this.musicDuck.gain.linearRampToValueAtTime(0.45, now + 0.08);
    this.musicDuck.gain.setValueAtTime(0.45, now + Math.max(0.3, durationSec - 0.35));
    this.musicDuck.gain.linearRampToValueAtTime(1.0, now + durationSec + 0.25);
  }

  private chainsawLoopSrc: AudioBufferSourceNode | null = null;
  private chainsawLoopGain: GainNode | null = null;
  private chainsawLoopPan: StereoPannerNode | null = null;
  private chainsawStopTimer: number | null = null;

  /** Smoothly stops the continuous looping Chainsaw motor sound */
  stopChainsawLoop(): void {
    if (this.chainsawStopTimer !== null) {
      window.clearTimeout(this.chainsawStopTimer);
      this.chainsawStopTimer = null;
    }
    const src = this.chainsawLoopSrc;
    const gain = this.chainsawLoopGain;
    this.chainsawLoopSrc = null;
    this.chainsawLoopGain = null;
    this.chainsawLoopPan = null;
    if (src && gain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.065);
        src.stop(now + 0.075);
      } catch {
        try { src.stop(); } catch { /* ignore */ }
      }
    }
  }

  private pumpChainsawLoop(gainScale: number, pan: number): void {
    const ctx = this.ensureContext();
    const buf = this.decoded.get('wpn_chainsaw');
    if (!ctx || !this.sfxBus || !buf) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const targetVol = Math.max(0.05, Math.min(1.2, gainScale * 0.85));
    const clampedPan = Math.max(-0.85, Math.min(0.85, pan));
    const now = ctx.currentTime;

    if (!this.chainsawLoopSrc || !this.chainsawLoopGain) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = Math.min(0.08, buf.duration * 0.12);
      src.loopEnd = Math.max(src.loopStart + 0.16, buf.duration - 0.08);
      src.playbackRate.value = 0.98 + Math.random() * 0.04;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(targetVol, now + 0.035);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(clampedPan, now);
        src.connect(panner);
        panner.connect(gain);
        this.chainsawLoopPan = panner;
      } else {
        src.connect(gain);
        this.chainsawLoopPan = null;
      }
      gain.connect(this.sfxBus);
      src.start(now, 0);
      this.chainsawLoopSrc = src;
      this.chainsawLoopGain = gain;
    } else {
      // Already roaring — smoothly track spatial gain & pan without restarting!
      this.chainsawLoopGain.gain.setTargetAtTime(targetVol, now, 0.03);
      if (this.chainsawLoopPan) {
        this.chainsawLoopPan.pan.setTargetAtTime(clampedPan, now, 0.03);
      }
    }

    if (this.chainsawStopTimer !== null) window.clearTimeout(this.chainsawStopTimer);
    this.chainsawStopTimer = window.setTimeout(() => {
      this.stopChainsawLoop();
    }, 240);
  }

  // ---- Combat & World SFX ----

  playWeaponFire(weapon: number, gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    switch (weapon) {
      case 0: // Chainsaw — seamless continuous roaring loop while held!
        this.pumpChainsawLoop(gainScale, pan);
        break;
      case 1: // Machinegun
        if (!this.canTrigger('wpn_1', 55)) return;
        this.playBuffer(this.pickTwo('wpn_mg_1', 'wpn_mg_2'), 'sfx', gainScale * 0.9, pan, 0.05);
        break;
      case 2: // Shotgun
        if (!this.canTrigger('wpn_2', 90)) return;
        this.playBuffer(this.pickTwo('wpn_shotgun_1', 'wpn_shotgun_2'), 'sfx', gainScale * 1.0, pan, 0.04);
        break;
      case 3: // Rocket Launcher
        if (!this.canTrigger('wpn_3', 100)) return;
        this.playBuffer(this.pickTwo('wpn_rocket_1', 'wpn_rocket_2'), 'sfx', gainScale * 0.98, pan, 0.04);
        break;
      case 4: // Plasma Gun
        if (!this.canTrigger('wpn_4', 60)) return;
        this.playBuffer(this.pickTwo('wpn_plasma_1', 'wpn_plasma_2'), 'sfx', gainScale * 0.88, pan, 0.05);
        break;
      case 5: // Railgun
        if (!this.canTrigger('wpn_5', 110)) return;
        this.playBuffer(this.pickTwo('wpn_railgun_1', 'wpn_railgun_2'), 'sfx', gainScale * 1.0, pan, 0.03);
        break;
    }
  }

  playExplosion(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('explosion', 70)) return;
    this.playBuffer(this.pickTwo('explosion_1', 'explosion_2'), 'sfx', gainScale * 1.05, pan, 0.05);
  }

  playHitmarker(killed: boolean): void {
    if (!this.enabled) return;
    if (killed) {
      if (!this.canTrigger('kill_confirm', 65)) return;
      this.playBuffer('kill_confirm', 'sfx', 1.0, 0, 0.03);
    } else {
      if (!this.canTrigger('hitmarker', 40)) return;
      this.playBuffer('hitmarker', 'sfx', 0.92, 0, 0.04);
    }
  }

  playJump(doubleJump = false): void {
    if (!this.enabled) return;
    if (!this.canTrigger('jump', 80)) return;
    if (doubleJump) {
      this.playBuffer('double_jump', 'sfx', 0.92, 0, 0.04);
    } else {
      this.playBuffer(this.pickTwo('jump_1', 'jump_2'), 'sfx', 0.85, 0, 0.05);
    }
  }

  playLand(fallPx = 0, gainScale = 1.0, pan = 0): void {
    if (!this.enabled) return;
    const isHeavy = fallPx >= 74;
    if (!this.canTrigger(isHeavy ? 'land_heavy' : 'land', isHeavy ? 85 : 100)) return;
    const clampedGain = Math.max(0.05, Math.min(1.2, gainScale));
    if (isHeavy) {
      const intensity = Math.min(1, (fallPx - 70) / 90);
      this.playBuffer(this.pickTwo('land_1', 'land_2'), 'sfx', (0.95 + intensity * 0.22) * clampedGain, pan, 0.04);
      // Warm tactile sub-bass boot thud layered underneath for weighty high-drop feedback!
      if (this.ctx && this.sfxBus && this.sfxVolume > 0.01) {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(92 + intensity * 14, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.13);
        const peak = (0.16 + intensity * 0.12) * clampedGain;
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        if (Math.abs(pan) > 0.04 && typeof this.ctx.createStereoPanner === 'function') {
          const p = this.ctx.createStereoPanner();
          p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
          osc.connect(g).connect(p).connect(this.sfxBus);
        } else {
          osc.connect(g).connect(this.sfxBus);
        }
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } else {
      this.playBuffer(this.pickTwo('land_1', 'land_2'), 'sfx', 0.85 * clampedGain, pan, 0.05);
    }
  }

  playPickup(kind: 'item' | 'weapon' | 'quad' = 'item'): void {
    if (!this.enabled) return;
    if (!this.canTrigger(`pickup_${kind}`, 80)) return;
    if (kind === 'quad') {
      this.playBuffer('pickup_quad', 'sfx', 1.05, 0, 0);
    } else if (kind === 'weapon') {
      this.playBuffer('pickup_weapon', 'sfx', 0.95, 0, 0.03);
    } else {
      this.playBuffer('pickup_item', 'sfx', 0.9, 0, 0.04);
    }
  }

  playDeath(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('death', 90)) return;
    this.playBuffer(this.pickTwo('death_1', 'death_2'), 'sfx', gainScale * 0.92, pan, 0.06);
  }

  playFlagTaken(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('flag_taken', 300)) return;
    this.playBuffer('flag_taken', 'sfx', 1.0, 0, 0);
  }

  playFlagCaptured(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('flag_captured', 400)) return;
    this.playBuffer('flag_captured', 'sfx', 1.05, 0, 0);
  }

  playUiClick(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('ui_click', 45)) return;
    this.playBuffer('ui_click', 'sfx', 0.78, 0, 0.03);
  }

  playPlayerJoin(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('player_join', 250)) return;
    this.playBuffer('player_join', 'sfx', 0.82, 0, 0);
  }

  /** Studio mastered metallic pin-pull click + tactical hand throw whoosh */
  playGrenadeThrow(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('grenade_throw', 90)) return;
    this.playBuffer('grenade_throw', 'sfx', gainScale * 0.96, pan, 0.04);
  }

  /** Studio mastered hollow iron clink when a Frag Grenade bounces off walls or platforms */
  playGrenadeBounce(gainScale = 0.85, pan = 0): void {
    if (!this.enabled || gainScale <= 0.06) return;
    if (!this.canTrigger('grenade_bounce', 55)) return;
    this.playBuffer('grenade_bounce', 'sfx', gainScale * 0.88, pan, 0.08);
  }

  /** Studio mastered concussive frag detonation + metallic shrapnel scatter */
  playGrenadeExplode(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.06) return;
    if (!this.canTrigger('grenade_explode', 65)) return;
    this.playBuffer('grenade_explode', 'sfx', gainScale * 1.08, pan, 0.04);
  }

  private zombieVoices = new Map<number, { lifeKey: string; idx: number }>();

  /** Per-zombie consistent feral voice per life (re-rolls randomly on death/respawn or next round!) */
  playZombieClawSwing(gainScale = 1.0, pan = 0, ownerId = -1, lifeKey = ''): void {
    if (!this.enabled || gainScale <= 0.08) return;
    const gateKey = ownerId >= 0 ? `zombie_swing_${ownerId}` : 'zombie_swing';
    if (!this.canTrigger(gateKey, 300)) return;
    const keys: StudioSfxKey[] = [
      'zombie_claw_swing_1',
      'zombie_claw_swing_2',
      'zombie_claw_swing_3',
      'zombie_claw_swing_4',
      'zombie_claw_swing_5',
    ];
    let idx: number;
    if (ownerId >= 0) {
      const prev = this.zombieVoices.get(ownerId);
      if (prev && prev.lifeKey === lifeKey) {
        idx = prev.idx;
      } else {
        idx = Math.floor(Math.random() * keys.length);
        if (prev && idx === prev.idx) {
          idx = (idx + 1 + Math.floor(Math.random() * (keys.length - 1))) % keys.length;
        }
        this.zombieVoices.set(ownerId, { lifeKey, idx });
      }
    } else {
      idx = Math.floor(Math.random() * keys.length);
    }
    const pick = keys[idx];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 0.98, pan, 0.04);
      return;
    }
    if (this.decoded.has('zombie_infect')) {
      this.playBuffer('zombie_infect', 'sfx', gainScale * 0.9, pan, 0.06);
      return;
    }
    this.playBioOutbreak(gainScale * 0.75, pan);
  }

  /** Backward-compatible alias for zombie claw attack */
  playZombieAttack(gainScale = 1.0, pan = 0): void {
    this.playZombieClawSwing(gainScale, pan);
  }

  /** Visceral wet zombie bite & savage flesh tearing crunch when clawing/biting a Soldier! */
  playZombieBiteTear(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('zombie_bite', 155)) return;
    const keys: StudioSfxKey[] = ['zombie_bite_tear_1', 'zombie_bite_tear_2', 'zombie_bite_tear_3'];
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 1.15, pan, 0.07);
    }
  }

  /** Ravenous zombie devouring / feasting crunch when killing or eating a Soldier! */
  playZombieFeedChew(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('zombie_feed', 420)) return;
    const keys: StudioSfxKey[] = ['zombie_feed_chew_1', 'zombie_feed_chew_2'];
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 1.12, pan, 0.05);
    }
  }

  /** Terrifying human soldier scream morphing into mutant roar on infection conversion! */
  playZombieTurnScream(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('zombie_turn', 340)) return;
    const keys: StudioSfxKey[] = ['zombie_turn_scream_1', 'zombie_turn_scream_2'];
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 1.08, pan, 0.05);
      return;
    }
    this.playBioOutbreak(gainScale, pan);
  }

  /** Menacing low guttural mutant growl when stalking nearby survivors or spawning as Alpha Mutant! */
  playZombieGrowlChase(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('zombie_growl', 1800)) return;
    const keys: StudioSfxKey[] = ['zombie_growl_chase_1', 'zombie_growl_chase_2'];
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 0.92, pan, 0.07);
    }
  }

  /** Wet guttural dying mutant groan when an Infected Zombie is slain */
  playZombieDeath(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('zombie_death', 160)) return;
    const keys: StudioSfxKey[] = ['zombie_death_1', 'zombie_death_2'];
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (this.decoded.has(pick)) {
      this.playBuffer(pick, 'sfx', gainScale * 0.98, pan, 0.08);
      return;
    }
    this.playDeath(gainScale, pan);
  }

  /** Biohazard Infection Outbreak / Mutant Growl (auto-uses studio MP3 when added, punchy synth fallback!) */
  playBioOutbreak(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.08) return;
    if (!this.canTrigger('bio_outbreak', 240)) return;
    if (this.decoded.has('zombie_infect')) {
      this.playBuffer('zombie_infect' as StudioSfxKey, 'sfx', gainScale * 1.05, pan, 0.05);
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const dest =
      typeof ctx.createStereoPanner === 'function'
        ? (() => {
            const p = ctx.createStereoPanner();
            p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
            p.connect(this.sfxBus!);
            return p;
          })()
        : this.sfxBus;

    // Deep guttural bio-mutation growl + eerie alarm sweep
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.55);
    lfo.frequency.setValueAtTime(28, now);
    lfoGain.gain.setValueAtTime(22, now);
    lfo.connect(lfoGain).connect(osc.frequency);
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(720, now);
    filt.frequency.exponentialRampToValueAtTime(240, now + 0.55);
    g.gain.setValueAtTime(0.32 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(filt).connect(g).connect(dest);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.6);
    lfo.stop(now + 0.6);
  }

  /** Bio-Antidote Cure Chime when picking up a Medkit while poisoned */
  playBioCure(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('bio_cure', 180)) return;
    if (this.decoded.has('bio_cure')) {
      this.playBuffer('bio_cure' as StudioSfxKey, 'sfx', 0.96, 0, 0.02);
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    for (const [delay, freq] of [
      [0, 587],
      [0.06, 880],
      [0.12, 1175],
    ] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      g.gain.setValueAtTime(0.18, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.16);
      osc.connect(g).connect(this.sfxBus);
      osc.start(now + delay);
      osc.stop(now + delay + 0.18);
    }
  }

  /** Studio mastered Airdrop turboprop cargo plane flyby with cinematic stereo left<->right sweep! */
  playAirdropPlane(dir: -1 | 1, flarePan = 0): void {
    if (!this.enabled) return;
    if (!this.canTrigger('airdrop_plane', 1800)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;

    const buf = this.decoded.get('airdrop_plane');
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0.96;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        const now = ctx.currentTime;
        const startPan = dir === 1 ? -0.85 : 0.85;
        const endPan = -startPan;
        panner.pan.setValueAtTime(startPan, now);
        panner.pan.linearRampToValueAtTime(endPan, now + Math.max(2.5, buf.duration));
        src.connect(g).connect(panner).connect(this.sfxBus);
      } else {
        src.connect(g).connect(this.sfxBus);
      }
      src.start(ctx.currentTime + 0.01);
    } else {
      void this.decodeKey('airdrop_plane');
    }

    // Subtle ground smoke flare pop shortly after plane enters sky
    window.setTimeout(() => {
      if (!this.enabled) return;
      this.playBuffer('airdrop_flare', 'sfx', 0.72, flarePan, 0.04);
    }, 280);
  }

  playAirdropDeploy(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('airdrop_deploy', 350)) return;
    this.playBuffer('airdrop_deploy', 'sfx', Math.max(0.32, gainScale * 0.96), pan, 0.03);
  }

  playAirdropChuteRip(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('airdrop_chute_rip', 180)) return;
    this.playBuffer('airdrop_chute_rip', 'sfx', Math.max(0.35, gainScale * 1.02), pan, 0.05);
  }

  playAirdropLand(heavy: boolean, gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('airdrop_land', 200)) return;
    const g = Math.max(0.3, gainScale * (heavy ? 1.15 : 0.94));
    this.playBuffer('airdrop_land', 'sfx', g, pan, 0.04);
    if (heavy && this.ctx && this.sfxBus && this.sfxVolume > 0.01) {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(105, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.22);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28 * Math.min(1, g), now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain).connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  }

  playAirdropOpen(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('airdrop_open', 200)) return;
    this.playBuffer('airdrop_open', 'sfx', Math.max(0.35, gainScale * 1.04), pan, 0.03);
  }

  playAirdropDestroy(gainScale = 1.0, pan = 0): void {
    if (!this.enabled || gainScale <= 0.05) return;
    if (!this.canTrigger('airdrop_destroy', 180)) return;
    this.playBuffer('airdrop_destroy', 'sfx', Math.max(0.3, gainScale * 1.02), pan, 0.05);
  }

  playWeaponSwitch(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('wpn_switch', 90)) return;
    this.playBuffer('wpn_switch', 'sfx', 0.88, 0, 0.03);
  }

  playWeaponEmpty(): void {
    if (!this.enabled) return;
    if (!this.canTrigger('wpn_empty', 260)) return;
    this.playBuffer('wpn_empty', 'sfx', 0.92, 0, 0.03);
  }

  playCountdownStep(step: 3 | 2 | 1 | 0): void {
    if (!this.enabled) return;
    if (!this.canTrigger(`cd_${step}`, 400)) return;
    this.duckMusic(step === 0 ? 1.2 : 0.9);
    if (step === 0) {
      this.playBuffer('countdown_go', 'sfx', 0.92, 0, 0);
      if (this.announcerVolume > 0.01) {
        this.playBuffer('ann_fight', 'announcer', 1.0, 0, 0);
      }
    } else {
      this.playBuffer('countdown_beep', 'sfx', 0.85, 0, 0);
      if (this.announcerVolume > 0.01) {
        const key: StudioSfxKey = step === 3 ? 'ann_count_3' : step === 2 ? 'ann_count_2' : 'ann_count_1';
        this.playBuffer(key, 'announcer', 0.98, 0, 0);
      }
    }
  }

  playMatchEnd(won: boolean): void {
    if (!this.enabled) return;
    // Stop looping arena music cleanly so the Victory / Defeat metal stinger + Xavier shine!
    this.stopMusic();
    const stinger: StudioSfxKey = won ? 'match_victory' : 'match_defeat';
    const voice: StudioSfxKey = won ? 'ann_victory' : 'ann_defeat';
    this.playBuffer(stinger, 'sfx', 0.9, 0, 0);
    if (this.announcerVolume > 0.01) {
      window.setTimeout(() => {
        if (!this.enabled) return;
        this.playBuffer(voice, 'announcer', 1.02, 0, 0);
      }, 220);
    }
  }

  // Legacy engine soundId bridge (maps original J2ME sound IDs -> new studio MP3s!)
  playSfx(soundId: number): void {
    if (!this.enabled) return;
    switch (soundId) {
      case 0: // Explosion
        this.playExplosion(0.9);
        break;
      case 1: // Rocket fire
        this.playWeaponFire(3, 0.9);
        break;
      case 4: // Death
        this.playDeath(0.95);
        break;
      case 5: // Railgun
        this.playWeaponFire(5, 0.9);
        break;
      case 6: // Item pickup (Medkit / Armor / Ammo)
        this.playPickup('item');
        break;
      case 7: // Weapon pickup (bolt rack)
        this.playPickup('weapon');
        break;
      case 8: // Chainsaw
        this.playWeaponFire(0, 0.85);
        break;
    }
  }

  // Real Xavier Arena Announcer + Automatic Music Ducking!
  playAnnouncer(text: string): void {
    if (!this.enabled || this.announcerVolume <= 0.01) return;
    const upper = text.trim().toUpperCase();

    // Flag taken/captured & player join stingers
    if (upper.includes('FLAG TAKEN')) {
      this.playFlagTaken();
      return;
    }
    if (upper.includes('JOINED')) {
      this.playPlayerJoin();
      return;
    }
    if (upper === 'FLAG CAPTURED!') {
      this.playFlagCaptured();
    }
    if (upper === 'QUAD DAMAGE!') {
      this.playPickup('quad');
    }

    let key = ANNOUNCER_MAP[upper];
    if (!key) return;
    // Alternate between both mastered Xavier Airdrop voice callouts for crisp variety!
    if (upper === 'AIRDROP INCOMING!' && Math.random() < 0.5 && this.decoded.has('ann_airdrop_2')) {
      key = 'ann_airdrop_2';
    }

    // Cancel overlapping announcer voice so callouts stay punchy & clear
    if (this.currentAnnouncerSource) {
      try {
        this.currentAnnouncerSource.stop();
      } catch {
        // already stopped
      }
      this.currentAnnouncerSource = null;
    }

    const buf = this.decoded.get(key);
    const dur = buf ? buf.duration : 1.5;
    this.duckMusic(dur);
    this.currentAnnouncerSource = this.playBuffer(key, 'announcer', 1.05, 0, 0);
  }
}
