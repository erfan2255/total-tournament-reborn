import { GameDataAssets, LevelData } from '../shared/assets';
import { GameSnapshot, PlayerInput, UnitSnapshot } from '../shared/types';

export interface PredictedLocalState {
  x: number;
  y: number;
  dir: number;
  vx: number;
  vy: number;
  inAir: number;
}

interface PendingInput {
  seq: number;
  input: PlayerInput;
}

interface PredState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inAir: number;
  dir: number;
  airJumpsLeft: number;
  jumpWasHeld: boolean;
  downWasHeld: boolean;
  dropThroughTileY: number;
  jumpDelay: number; // Mirrors engine.ts animReq[1] === 1 crouch-to-launch timing (2 -> 1 -> launch!)
  maxSpeed: number;
  speedMod: number;
  infected: boolean;
  isAlphaMutant: boolean;
}

const GRAVITY = 2;
const FRICTION = 2;
const JUMP_SPEED = 16;

export class LocalPredictor {
  private assets: GameDataAssets;
  private level: LevelData | null = null;
  private pending: PendingInput[] = [];
  private nextSeq = 1;

  private prevPos: { x: number; y: number } | null = null;
  private state: PredState | null = null;
  private errX = 0;
  private errY = 0;
  private lastTickTime = performance.now();
  private lastRenderTime = performance.now();
  private lastTickMs = 75;

  constructor(assets: GameDataAssets) {
    this.assets = assets;
  }

  reset(level: LevelData | null): void {
    this.level = level;
    this.pending = [];
    this.prevPos = null;
    this.state = null;
    this.errX = 0;
    this.errY = 0;
    this.lastTickTime = performance.now();
    this.lastRenderTime = performance.now();
  }

  private getTileAt(tx: number, ty: number) {
    if (!this.level || tx < 0 || tx >= this.level.width || ty < 0 || ty >= this.level.height) {
      return this.assets.tiles[0];
    }
    const id = this.level.tiles[tx][ty];
    return this.assets.tiles[id] ?? this.assets.tiles[0];
  }

  /**
   * 100% bit-exact mirror of GameEngine movement, jump crouch-launch timing,
   * double-jump, safe drop-through, slopes, walls, and Infection Mutant speeds!
   */
  private stepPhysics(
    st: PredState,
    inp: PlayerInput,
    width: number,
    mode: number,
    enhancedPhysics: boolean
  ): void {
    if (!this.level) return;
    const speedMod = st.speedMod;

    // 1. Input actions (matches engine.ts order BEFORE vertical/horizontal physics)
    const wantJump = !!inp.jump;
    if (wantJump) {
      if (st.inAir === 0 && st.jumpDelay === 0) {
        // Mirrors engine.ts actionJump(): sets animReq[1]=1, animFrame=-1 -> launches at end of NEXT tick!
        st.jumpDelay = 2;
        st.airJumpsLeft = 1;
      } else if (
        (enhancedPhysics || (mode === 10 && st.infected)) &&
        st.inAir === 1 &&
        st.airJumpsLeft > 0 &&
        !st.jumpWasHeld
      ) {
        st.airJumpsLeft--;
        st.dropThroughTileY = -1; // Mirror engine.ts: cancel drop-through on mid-air jump so landing matches 100%!
        const zombieLeap = mode === 10 && st.infected ? (st.isAlphaMutant ? -17 : -16) : -14;
        st.vy = speedMod === -1 ? -11 : zombieLeap;
        st.jumpDelay = 0;
      }
    }
    st.jumpWasHeld = wantJump;

    const wantDown = !!inp.down;
    if (!wantDown) {
      st.downWasHeld = false;
    } else if (enhancedPhysics && st.inAir === 0 && !st.downWasHeld) {
      const tx = st.x >> 4;
      const ty = st.y >> 4;
      if (ty < this.level.height - 2) {
        const curTile = this.getTileAt(tx, ty);
        const nextTile = this.getTileAt(tx, ty + 1);
        const isSlopeSeam =
          nextTile.floorOffset < 0 ||
          nextTile.floorOffset === 1 ||
          (curTile.slope !== 0 && nextTile.floorOffset !== 0);
        const scanStart = isSlopeSeam ? ty + 2 : ty + 1;
        const lvW = this.level.width;
        const lvH = this.level.height;
        const checkCol = (col: number): boolean => {
          if (col < 0 || col >= lvW) return false;
          for (let y = scanStart; y <= lvH - 2; y++) {
            if (this.getTileAt(col, y).floorOffset !== 0) return true;
          }
          return false;
        };
        let hasFloor = checkCol(tx);
        if (!hasFloor && st.vx !== 0) {
          hasFloor = checkCol(tx + (st.vx > 0 ? 1 : -1));
        }
        if (hasFloor) {
          st.dropThroughTileY = isSlopeSeam ? ty + 1 : ty;
          st.inAir = 1;
          st.vy = 0;
          st.y += 2;
          st.downWasHeld = true;
        }
      }
    }

    if (inp.left) {
      st.dir = 0;
      if (speedMod === 0) st.vx -= FRICTION << 1;
      else if (speedMod === -1) st.vx -= FRICTION;
      else if (speedMod === 1) st.vx -= FRICTION << 2;
      if (st.vx < -st.maxSpeed) st.vx = -st.maxSpeed;
    }
    if (inp.right) {
      st.dir = 1;
      if (speedMod === 0) st.vx += FRICTION << 1;
      else if (speedMod === -1) st.vx += FRICTION;
      else if (speedMod === 1) st.vx += FRICTION << 2;
      if (st.vx > st.maxSpeed) st.vx = st.maxSpeed;
    }

    const clampTile = () => {
      let cS = st.x >> 4;
      let cT = st.y >> 4;
      if (cS > this.level!.width - 2) {
        cS = this.level!.width - 2;
        st.x = (cS << 4) + 16;
      }
      if (cS < 1) {
        cS = 1;
        st.x = cS << 4;
      }
      if (cT > this.level!.height - 2) cT = this.level!.height - 1;
      if (cT < 0) cT = 0;
      return { cS, cT, aw: cS << 4, ax: cT << 4 };
    };

    const applySlope = (cS: number, cT: number, aw: number, ax: number): boolean => {
      const tile = this.getTileAt(cS, cT);
      if (st.inAir === 0 && tile.slope !== 0) {
        if (tile.slope === 2) {
          st.y = ax + ((st.x - aw) >> 1) + tile.floorOffset;
          return true;
        }
        if (tile.slope === -2) {
          st.y = ax + ((-st.x + aw + 16) >> 1) + tile.floorOffset;
          return true;
        }
        return true;
      }
      return false;
    };

    // 2. Vertical physics (exact mirror of engine.ts)
    if (st.inAir === 1) {
      if (st.vy < JUMP_SPEED) {
        if (speedMod === 0) st.vy += GRAVITY;
        else if (speedMod === -1) st.vy += GRAVITY >> 1;
        else if (speedMod === 1) st.vy += GRAVITY << 1;
      } else {
        st.vy = JUMP_SPEED;
      }
      st.y += st.vy;
      const t = clampTile();
      if (st.vy > 0) {
        const floorOff = this.getTileAt(t.cS, t.cT).floorOffset;
        if (floorOff !== 0 && t.cT > st.dropThroughTileY) {
          st.y = (t.cT << 4) + floorOff;
          st.inAir = 0;
          st.vy = 0;
          st.airJumpsLeft = 1;
          st.dropThroughTileY = -1;
          applySlope(t.cS, t.cT, t.aw, t.ax);
        }
      }
    } else {
      const t = clampTile();
      const tile = this.getTileAt(t.cS, t.cT);
      if (tile.floorOffset === 0) {
        st.inAir = 1;
        st.vy = 0;
      } else if (tile.slope === 0) {
        st.y = (t.cT << 4) + tile.floorOffset;
      }
    }

    // 3. Horizontal physics & side wall checks (exact mirror of engine.ts)
    st.x += st.vx;
    if (st.vx !== 0) {
      const t = clampTile();
      if (st.vx > 0) {
        if (!applySlope(t.cS, t.cT, t.aw, t.ax) && st.x - t.aw + (width >> 1) >= 16) {
          const ns = t.cS + 1;
          const nt = t.cT !== 0 ? t.cT - 1 : 0;
          if (nt > 0 && this.getTileAt(ns, nt).floorOffset === 2) {
            st.x = t.aw + 16 - (width >> 1);
          }
        }
        st.vx -= FRICTION;
        if (st.vx < 0) st.vx = 0;
      } else {
        if (!applySlope(t.cS, t.cT, t.aw, t.ax) && st.x - t.aw - (width >> 1) <= 0) {
          const ns = t.cS - 1;
          const nt = t.cT - 1;
          if (nt > 0 && this.getTileAt(ns, nt).floorOffset === 2) {
            st.x = t.aw + (width >> 1);
          }
        }
        st.vx += FRICTION;
        if (st.vx > 0) st.vx = 0;
      }
    }
    clampTile();

    // 4. End-of-tick jump launch state machine (exact mirror of engine.ts lines 3367-3385!)
    if (st.jumpDelay === 2) {
      // End of crouch tick: animFrame increments -1 -> 0; lift fires at end of NEXT tick!
      st.jumpDelay = 1;
    } else if (st.jumpDelay === 1) {
      st.jumpDelay = 0;
      st.inAir = 1;
      const baseJump =
        mode === 10 && st.infected
          ? st.isAlphaMutant
            ? JUMP_SPEED + 3
            : JUMP_SPEED + 2
          : JUMP_SPEED;
      if (speedMod === 0) st.vy = -baseJump;
      else if (speedMod === -1) st.vy = -baseJump + (baseJump >> 2);
      else if (speedMod === 1) st.vy = -(baseJump << 1);
    }
  }

  private sampleRawRenderPos(now: number): { x: number; y: number } | null {
    if (!this.state) return null;
    if (!this.prevPos) return { x: this.state.x + this.errX, y: this.state.y + this.errY };
    const alpha = Math.max(0, Math.min(1, (now - this.lastTickTime) / Math.max(1, this.lastTickMs)));
    return {
      x: this.prevPos.x + (this.state.x - this.prevPos.x) * alpha + this.errX,
      y: this.prevPos.y + (this.state.y - this.prevPos.y) * alpha + this.errY,
    };
  }

  recordAndPredict(
    input: PlayerInput,
    snap: GameSnapshot | null,
    mySlot: number
  ): number {
    const seq = this.nextSeq++;
    this.pending.push({ seq, input: { ...input } });
    if (this.pending.length > 32) this.pending.shift();

    const u = snap?.units[mySlot];
    if (u && u.alive === 1 && this.state && (snap?.preMatchCountdown ?? 0) <= 0) {
      this.prevPos = { x: this.state.x, y: this.state.y };
      this.stepPhysics(
        this.state,
        input,
        u.width,
        snap.mode,
        snap.enhancedPhysics
      );
      this.lastTickTime = performance.now();
    } else if (!u || u.alive === 0 || (snap?.preMatchCountdown ?? 0) > 0) {
      // Do not accumulate stale pending inputs while dead or during pre-match countdown
      this.pending = [];
    }
    return seq;
  }

  reconcile(snap: GameSnapshot, mySlot: number, ackSeq?: number): void {
    const u: UnitSnapshot | undefined = snap.units[mySlot];
    if (!u || u.alive === 0) {
      this.state = null;
      this.prevPos = null;
      this.pending = [];
      this.errX = 0;
      this.errY = 0;
      return;
    }

    const now = performance.now();
    // Capture the EXACT currently-visible pixel on screen BEFORE overwriting state (prevents mid-interpolation pop!)
    const prevRendered = this.sampleRawRenderPos(now);

    if (ackSeq !== undefined) {
      this.pending = this.pending.filter((p) => p.seq > ackSeq);
    }

    const recon: PredState = {
      x: u.x,
      y: u.y,
      vx: u.vx,
      vy: u.vy,
      inAir: u.inAir,
      dir: u.dir,
      airJumpsLeft: u.airJumpsLeft ?? (u.inAir === 0 ? 1 : 0),
      jumpWasHeld: u.jumpWasHeld ?? false,
      downWasHeld: u.downWasHeld ?? false,
      dropThroughTileY: u.dropThroughTileY ?? -1,
      jumpDelay: u.jumpDelay ?? 0,
      maxSpeed: u.maxSpeed ?? 6,
      speedMod: u.speedMod ?? (snap.mutator === 'low_grav' ? -1 : 0),
      infected: !!u.infected,
      isAlphaMutant: !!u.isAlphaMutant,
    };

    // Replay ONLY unacknowledged inputs; keep second-to-last pos so smooth interpolation stays unbroken!
    let prevReconX = recon.x;
    let prevReconY = recon.y;
    for (let i = 0; i < this.pending.length; i++) {
      if (i === this.pending.length - 1) {
        prevReconX = recon.x;
        prevReconY = recon.y;
      }
      this.stepPhysics(recon, this.pending[i].input, u.width, snap.mode, snap.enhancedPhysics);
    }

    if (!this.state) {
      this.state = recon;
      this.prevPos = { x: recon.x, y: recon.y };
      this.errX = 0;
      this.errY = 0;
      return;
    }

    const hadPending = this.pending.length > 0;
    this.state = recon;
    if (hadPending) {
      this.prevPos = { x: prevReconX, y: prevReconY };
    }

    if (prevRendered) {
      const alpha = Math.max(0, Math.min(1, (now - this.lastTickTime) / Math.max(1, this.lastTickMs)));
      const basePos = this.prevPos
        ? {
            x: this.prevPos.x + (this.state.x - this.prevPos.x) * alpha,
            y: this.prevPos.y + (this.state.y - this.prevPos.y) * alpha,
          }
        : { x: this.state.x, y: this.state.y };
      const dx = prevRendered.x - basePos.x;
      const dy = prevRendered.y - basePos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 64) {
        // Respawn / teleport — snap cleanly
        this.errX = 0;
        this.errY = 0;
        this.prevPos = { x: recon.x, y: recon.y };
      } else if (dist <= 1.25) {
        // Tiny sub-pixel rounding noise — keep rock-steady
        this.errX = 0;
        this.errY = 0;
      } else {
        // Smoothly absorb genuine drift (e.g. knockback / rocket recoil) with zero visual snap!
        this.errX = dx;
        this.errY = dy;
      }
    }
  }

  getRenderPos(
    tickMs: number,
    smoothInterp: boolean,
    liveDirHint?: { left?: boolean; right?: boolean }
  ): PredictedLocalState | null {
    if (!this.state) return null;
    this.lastTickMs = tickMs;
    const now = performance.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (now - this.lastRenderTime) / 1000));
    this.lastRenderTime = now;

    // Instant 0ms local facing response when player presses Left/Right (prevents backwards moonwalking!)
    let dir = this.state.dir;
    if (liveDirHint?.left && !liveDirHint?.right) dir = 0;
    else if (liveDirHint?.right && !liveDirHint?.left) dir = 1;

    // Frame-rate independent smooth exponential error absorption (~95ms half-life -> snappy & buttery on 60Hz/120Hz!)
    const decay = Math.pow(0.78, dtSec * 60);
    this.errX *= decay;
    this.errY *= decay;
    if (Math.abs(this.errX) < 0.2) this.errX = 0;
    if (Math.abs(this.errY) < 0.2) this.errY = 0;

    if (!smoothInterp || !this.prevPos) {
      return {
        x: this.state.x + this.errX,
        y: this.state.y + this.errY,
        dir,
        vx: this.state.vx,
        vy: this.state.vy,
        inAir: this.state.inAir,
      };
    }
    const alpha = Math.max(0, Math.min(1, (now - this.lastTickTime) / tickMs));
    return {
      x: this.prevPos.x + (this.state.x - this.prevPos.x) * alpha + this.errX,
      y: this.prevPos.y + (this.state.y - this.prevPos.y) * alpha + this.errY,
      dir,
      vx: this.state.vx,
      vy: this.state.vy,
      inAir: this.state.inAir,
    };
  }
}
