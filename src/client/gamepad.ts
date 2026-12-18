// Total Tournament Reborn — Universal Controller / Gamepad Engine
// Supports Xbox 360/One/Series (XInput), DualShock/DualSense, DirectInput USB pads,
// Android Bluetooth gamepads, and Linux retro handhelds (e.g. RG35XX Plus / R35XX Plus)
// for BOTH in-game combat AND 100% zero-mouse / zero-touch menu navigation!

export interface GamepadCombatState {
  connected: boolean;
  left: boolean;
  right: boolean;
  down: boolean;
  jump: boolean;
  fire: boolean;
  scores: boolean;
  switchPressed: boolean;
  grenadePressed: boolean;
  pausePressed: boolean;
  tauntPressed: boolean;
  spectateDir: number; // -1, 0, or 1
  anyConfirmPressed: boolean;
}

export class GamepadController {
  private prevBtns: boolean[] = [];
  private navRepeatTime = 0;
  private lastNavDir = '';
  private focusedEl: HTMLElement | null = null;
  private connectedCount = 0;
  private hasUsedGamepad = false;

  onToast?: (msg: string) => void;
  onMenuBack?: () => void;
  onDeployConfirm?: () => void;

  constructor() {
    window.addEventListener('gamepadconnected', (e) => {
      this.connectedCount++;
      this.markGamepadActive();
      const name = (e as GamepadEvent).gamepad?.id?.slice(0, 28) || 'CONTROLLER';
      this.onToast?.(`GAMEPAD CONNECTED: ${name.toUpperCase()}`);
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.connectedCount = Math.max(0, this.connectedCount - 1);
      if (this.connectedCount === 0) {
        document.body.classList.remove('gamepad-active');
        this.clearFocus();
        this.onToast?.('GAMEPAD DISCONNECTED');
      }
    });
    // Clear gamepad highlight as soon as user moves a mouse
    window.addEventListener(
      'mousemove',
      () => {
        if (this.focusedEl) this.clearFocus();
      },
      { passive: true }
    );
  }

  isActive(): boolean {
    return this.hasUsedGamepad && this.getActivePad() !== null;
  }

  private markGamepadActive(): void {
    this.hasUsedGamepad = true;
    document.body.classList.add('gamepad-active');
  }

  private getActivePad(): Gamepad | null {
    if (typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) return p;
    }
    return null;
  }

  private isPressed(pad: Gamepad, idx: number): boolean {
    const b = pad.buttons[idx];
    return !!b && (b.pressed || b.value > 0.45);
  }

  private readDirections(pad: Gamepad): { left: boolean; right: boolean; up: boolean; down: boolean } {
    const axX = pad.axes[0] ?? 0;
    const axY = pad.axes[1] ?? 0;
    // Some DirectInput / Linux handheld drivers map D-pad onto axes 4/5 or 6/7
    const dAxX = pad.axes.length >= 7 ? (pad.axes[6] ?? 0) : 0;
    const dAxY = pad.axes.length >= 8 ? (pad.axes[7] ?? 0) : 0;

    const left = this.isPressed(pad, 14) || axX < -0.38 || dAxX < -0.5;
    const right = this.isPressed(pad, 15) || axX > 0.38 || dAxX > 0.5;
    const up = this.isPressed(pad, 12) || axY < -0.48 || dAxY < -0.5;
    const down = this.isPressed(pad, 13) || axY > 0.48 || dAxY > 0.5;
    return { left, right, up, down };
  }

  /** Polled every animation frame: handles BOTH combat input & full menu navigation! */
  poll(inLiveMatch: boolean, inMenuOrOverlay: boolean): GamepadCombatState {
    const empty: GamepadCombatState = {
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

    const pad = this.getActivePad();
    if (!pad) return empty;

    const dirs = this.readDirections(pad);
    const btnA = this.isPressed(pad, 0); // South (Xbox A / PS Cross)
    const btnB = this.isPressed(pad, 1); // East (Xbox B / PS Circle)
    const btnX = this.isPressed(pad, 2); // West (Xbox X / PS Square)
    const btnY = this.isPressed(pad, 3); // North (Xbox Y / PS Triangle)
    const btnL1 = this.isPressed(pad, 4);
    const btnR1 = this.isPressed(pad, 5);
    const btnL2 = this.isPressed(pad, 6);
    const btnR2 = this.isPressed(pad, 7);
    const btnSelect = this.isPressed(pad, 8);
    const btnStart = this.isPressed(pad, 9);
    const btnL3 = this.isPressed(pad, 10);
    const btnR3 = this.isPressed(pad, 11);

    const curBtns = [
      btnA, btnB, btnX, btnY, btnL1, btnR1, btnL2, btnR2, btnSelect, btnStart, btnL3, btnR3,
      dirs.up, dirs.down, dirs.left, dirs.right,
    ];
    const justPressed = (i: number) => curBtns[i] && !this.prevBtns[i];

    if (curBtns.some(Boolean)) {
      this.markGamepadActive();
    }

    const anyConfirm = justPressed(0) || justPressed(2) || justPressed(9);

    if (inMenuOrOverlay) {
      this.handleMenuNavigation(dirs, justPressed, performance.now());
      this.prevBtns = curBtns;
      return {
        ...empty,
        connected: true,
        anyConfirmPressed: anyConfirm,
        pausePressed: justPressed(9),
      };
    }

    // In live match: clear any lingering menu highlight
    if (this.focusedEl) this.clearFocus();

    const state: GamepadCombatState = {
      connected: true,
      left: dirs.left,
      right: dirs.right,
      down: dirs.down,
      // Jump: A (South), D-Pad Up / Stick Up, or L1
      jump: btnA || dirs.up || btnL1,
      // Fire: X (West), B (East), or R2 (Right Trigger)
      fire: btnX || btnB || btnR2,
      // Scoreboard: Hold Select / Back / View
      scores: btnSelect,
      // Switch Weapon: R1 or Y (North)
      switchPressed: justPressed(5) || justPressed(3),
      // Charge & Throw Frag Grenade: Hold L2 (Left Trigger) to charge, release to throw!
      grenadePressed: btnL2,
      // Pause: Start / Menu
      pausePressed: justPressed(9),
      // Taunt: L3 or R3
      tauntPressed: justPressed(10) || justPressed(11),
      // Spectate Prev/Next: L1/R1 or D-pad Left/Right
      spectateDir:
        justPressed(4) || justPressed(14) ? -1 : justPressed(5) || justPressed(15) ? 1 : 0,
      anyConfirmPressed: anyConfirm,
    };

    this.prevBtns = curBtns;
    return state;
  }

  private getActiveMenuRoot(): HTMLElement | null {
    // Priority order matches z-index stacking of game overlays
    const ids = [
      'screen-deploy',
      'screen-options',
      'screen-scoreboard',
      'screen-pause',
      'screen-postmatch',
      'screen-sp',
      'screen-mp',
      'screen-title',
    ];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) return el;
    }
    return null;
  }

  private getFocusableItems(root: HTMLElement): HTMLElement[] {
    const raw = root.querySelectorAll<HTMLElement>(
      '.tt-btn, .bulkhead-btn, .fighter-slot, .stepper-row, .vote-card, .metal-mini-btn, .mp-tab'
    );
    const out: HTMLElement[] = [];
    raw.forEach((el) => {
      if (el.offsetParent === null) return; // hidden or inside hidden parent
      if (el.classList.contains('hidden')) return;
      if (el.closest('.hidden')) return;
      // Skip mini buttons that sit inside an already-focusable stepper-row
      if (el.classList.contains('metal-mini-btn') && el.closest('.stepper-row')) return;
      out.push(el);
    });
    return out;
  }

  private setFocus(el: HTMLElement | null): void {
    if (this.focusedEl === el) return;
    if (this.focusedEl) this.focusedEl.classList.remove('gp-focus');
    this.focusedEl = el;
    if (el) {
      el.classList.add('gp-focus');
      el.dispatchEvent(new Event('mouseenter'));
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  private clearFocus(): void {
    if (this.focusedEl) {
      this.focusedEl.classList.remove('gp-focus');
      this.focusedEl = null;
    }
  }

  private handleMenuNavigation(
    dirs: { left: boolean; right: boolean; up: boolean; down: boolean },
    justPressed: (i: number) => boolean,
    now: number
  ): void {
    const root = this.getActiveMenuRoot();
    if (!root) return;

    // Special case: Deployment Loading Screen -> any face button or Start deploys!
    if (root.id === 'screen-deploy') {
      if (justPressed(0) || justPressed(1) || justPressed(2) || justPressed(9)) {
        this.onDeployConfirm?.();
      }
      return;
    }

    const items = this.getFocusableItems(root);
    if (items.length === 0) return;

    if (!this.focusedEl || !items.includes(this.focusedEl)) {
      this.setFocus(items[0]);
    }

    // D-pad repeat handling for smooth scrolling through lists
    const dirKey = dirs.up ? 'U' : dirs.down ? 'D' : dirs.left ? 'L' : dirs.right ? 'R' : '';
    let triggerDir = '';
    if (dirKey) {
      if (dirKey !== this.lastNavDir) {
        triggerDir = dirKey;
        this.lastNavDir = dirKey;
        this.navRepeatTime = now + 310;
      } else if (now >= this.navRepeatTime) {
        triggerDir = dirKey;
        this.navRepeatTime = now + 120;
      }
    } else {
      this.lastNavDir = '';
    }

    const idx = this.focusedEl ? items.indexOf(this.focusedEl) : 0;

    if (triggerDir === 'D') {
      this.setFocus(items[(idx + 1) % items.length]);
    } else if (triggerDir === 'U') {
      this.setFocus(items[(idx - 1 + items.length) % items.length]);
    } else if (triggerDir === 'L' || triggerDir === 'R') {
      const dirNum = triggerDir === 'R' ? 1 : -1;
      const cur = this.focusedEl!;
      if (cur.classList.contains('stepper-row')) {
        // Step arrow or range slider inside stepper row!
        const slider = cur.querySelector<HTMLInputElement>('input[type="range"]');
        if (slider) {
          const sMin = Number(slider.min || 0);
          const sMax = Number(slider.max || 100);
          const sStep = Number(slider.step || 5);
          const nextVal = Math.max(sMin, Math.min(sMax, Number(slider.value) + dirNum * sStep));
          slider.value = String(nextVal);
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          const arrow = cur.querySelector<HTMLButtonElement>(`.st-arrow[data-dir="${dirNum}"]`);
          arrow?.click();
        }
      } else {
        // Move focus horizontally between side-by-side buttons (e.g. Soldier/Mutant or Back/Fight)
        this.setFocus(items[(idx + dirNum + items.length) % items.length]);
      }
    }

    // L1 / R1 quick faction toggle on Single Player setup
    if (root.id === 'screen-sp') {
      if (justPressed(4)) document.getElementById('sp-pick-soldier')?.click();
      if (justPressed(5)) document.getElementById('sp-pick-mutant')?.click();
    }

    // A (Confirm) or Start: activate focused button
    if (justPressed(0) || (justPressed(9) && root.id !== 'screen-pause')) {
      const cur = this.focusedEl!;
      if (cur.classList.contains('stepper-row')) {
        const innerBtn = cur.querySelector<HTMLButtonElement>('.metal-mini-btn');
        if (innerBtn) {
          innerBtn.click();
        } else {
          cur.querySelector<HTMLButtonElement>('.st-arrow[data-dir="1"]')?.click();
        }
      } else {
        cur.click();
      }
      return;
    }

    // B (Back) or Start on Pause: go back / resume cleanly!
    if (justPressed(1) || (justPressed(9) && root.id === 'screen-pause')) {
      this.onMenuBack?.();
    }
  }
}
