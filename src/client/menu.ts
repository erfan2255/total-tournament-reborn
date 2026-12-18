import { DEFAULT_MATCH_CONFIG, GameMode, MatchConfig } from '../shared/types';
import { ClientAssets } from './assetLoader';
import { BitmapFont } from './font';
import { GameRenderer } from './renderer';

export type ClassicScreen =
  | 'splash_lz'
  | 'splash_or'
  | 'sound_prompt'
  | 'main'
  | 'modes'
  | 'mode_settings'
  | 'maps'
  | 'faction'
  | 'options'
  | 'help'
  | 'about'
  | 'loading';

export interface ClassicMenuCallbacks {
  onStartSinglePlayer: (config: MatchConfig) => void;
  onSoundToggle: (enabled: boolean) => void;
  onPlayMenuMusic: () => void;
  onStopMusic: () => void;
}

export class ClassicMenu {
  private assets: ClientAssets;
  private font: BitmapFont;
  private renderer: GameRenderer;
  private cb: ClassicMenuCallbacks;

  screen: ClassicScreen = 'splash_lz';
  selected = 0;
  scroll = 0;
  splashTimer = 0;
  loadProgress = 0;

  config: MatchConfig = { ...DEFAULT_MATCH_CONFIG };
  soundEnabled = true;
  vibrateEnabled = true;
  detailLevel: 0 | 1 | 2 = 2;

  private helpLines: string[] = [];
  private aboutLines: string[] = [];
  private descWrapped: string[][] = [];
  private typeTick = 0;

  constructor(assets: ClientAssets, renderer: GameRenderer, cb: ClassicMenuCallbacks) {
    this.assets = assets;
    this.renderer = renderer;
    this.font = renderer.font;
    this.cb = cb;

    const wrapW = 240 - Math.floor(240 / 13) * 2 - 4;
    this.helpLines = this.font.wrapText(assets.data.helpText, wrapW);
    this.aboutLines = this.font.wrapText(assets.data.aboutText, wrapW);
    this.descWrapped = assets.data.descTexts.map((d) =>
      this.font.wrapText(d, wrapW - 8)
    );
  }

  resetToMain(): void {
    this.screen = 'main';
    this.selected = 0;
    this.scroll = 0;
    if (this.soundEnabled) this.cb.onPlayMenuMusic();
  }

  startIntro(): void {
    this.screen = 'splash_lz';
    this.splashTimer = 0;
  }

  tick(): void {
    this.typeTick++;
    if (this.screen === 'splash_lz') {
      this.splashTimer++;
      if (this.splashTimer > 28) {
        this.screen = 'splash_or';
        this.splashTimer = 0;
      }
    } else if (this.screen === 'splash_or') {
      this.splashTimer++;
      if (this.splashTimer > 28) {
        this.screen = 'sound_prompt';
        this.selected = 0;
      }
    } else if (this.screen === 'loading') {
      this.loadProgress += 12;
      if (this.loadProgress >= 100) {
        this.loadProgress = 100;
        this.cb.onStopMusic();
        this.cb.onStartSinglePlayer({ ...this.config });
      }
    }
  }

  private getItems(): string[] {
    const t = this.assets.data.menuTexts;
    switch (this.screen) {
      case 'sound_prompt':
        return (t[0] ?? ['Yes', 'No', 'Enable sound?']).slice(0, 2);
      case 'main':
        return (t[3] ?? ['New Game', 'Options', 'Help', 'About']).slice(0, 4);
      case 'options':
        return t[2] ?? ['Vibrate ', 'Sound ', 'Back'];
      case 'modes':
        return t[5] ?? ['Deathmatch', 'Team DM', 'Survival', 'CTF', 'Last Man', 'Back'];
      case 'mode_settings':
        return (t[6 + this.config.mode] ?? ['Limit', 'Time', 'Players', 'Balance', 'Mode']).slice(0, 4);
      case 'maps': {
        const maxMap = this.config.mode === 3 ? 5 : 11;
        const arr: string[] = [];
        for (let i = 0; i < maxMap; i++) {
          arr.push(`${i + 1}. ARENA`);
        }
        arr.push('BACK');
        return arr;
      }
      case 'faction':
        return (t[4] ?? ['Soldier', 'Mutant']).slice(0, 2);
      default:
        return [];
    }
  }

  handleKey(action: 'up' | 'down' | 'left' | 'right' | 'ok' | 'back'): void {
    if (this.screen === 'splash_lz' || this.screen === 'splash_or') {
      if (action === 'ok' || action === 'back') {
        this.screen = 'sound_prompt';
        this.selected = 0;
      }
      return;
    }
    if (this.screen === 'loading') return;

    if (this.screen === 'help' || this.screen === 'about') {
      const lines = this.screen === 'help' ? this.helpLines : this.aboutLines;
      if (action === 'up' && this.scroll > 0) this.scroll--;
      if (action === 'down' && this.scroll < Math.max(0, lines.length - 12)) this.scroll++;
      if (action === 'ok' || action === 'back') {
        this.screen = 'main';
        this.selected = 0;
        this.scroll = 0;
      }
      return;
    }

    const items = this.getItems();
    const count = items.length;

    if (action === 'up') {
      this.selected = (this.selected - 1 + count) % count;
      this.typeTick = 0;
      if (this.selected < this.scroll) this.scroll = this.selected;
      if (this.selected >= this.scroll + 5) this.scroll = Math.max(0, this.selected - 4);
      return;
    }
    if (action === 'down') {
      this.selected = (this.selected + 1) % count;
      this.typeTick = 0;
      if (this.selected >= this.scroll + 5) this.scroll = this.selected - 4;
      if (this.selected < this.scroll) this.scroll = this.selected;
      return;
    }

    if (this.screen === 'faction' && (action === 'left' || action === 'right')) {
      this.selected = this.selected === 0 ? 1 : 0;
      return;
    }

    if (this.screen === 'mode_settings' && (action === 'left' || action === 'right')) {
      const delta = action === 'right' ? 1 : -1;
      switch (this.selected) {
        case 0:
          if (this.config.mode === 0 || this.config.mode === 1) {
            this.config.fragLimit = Math.max(5, Math.min(100, this.config.fragLimit + delta * 5));
          } else if (this.config.mode === 2) {
            this.config.deathLimit = Math.max(5, Math.min(100, this.config.deathLimit + delta * 5));
          } else if (this.config.mode === 3) {
            this.config.flagLimit = Math.max(5, Math.min(100, this.config.flagLimit + delta * 5));
          } else {
            this.config.roundLimit = Math.max(5, Math.min(100, this.config.roundLimit + delta * 5));
          }
          break;
        case 1:
          this.config.timeLimitMin = Math.max(1, Math.min(100, this.config.timeLimitMin + delta * 5));
          break;
        case 2:
          this.config.playerCount = Math.max(2, Math.min(20, this.config.playerCount + delta * 2));
          this.config.soldierCount = this.config.playerCount >> 1;
          this.config.mutantCount = this.config.playerCount - this.config.soldierCount;
          break;
        case 3:
          if (delta < 0 && this.config.mutantCount > 1) {
            this.config.soldierCount++;
            this.config.mutantCount--;
          } else if (delta > 0 && this.config.soldierCount > 1) {
            this.config.mutantCount++;
            this.config.soldierCount--;
          }
          break;
      }
      return;
    }

    if (action === 'back') {
      switch (this.screen) {
        case 'options':
        case 'modes':
          this.screen = 'main';
          this.selected = 0;
          break;
        case 'mode_settings':
          this.screen = 'modes';
          this.selected = this.config.mode;
          break;
        case 'maps':
          this.screen = 'mode_settings';
          this.selected = 0;
          break;
        case 'faction':
          this.screen = 'maps';
          this.selected = this.config.mapIndex;
          break;
      }
      this.scroll = 0;
      return;
    }

    if (action === 'ok') {
      switch (this.screen) {
        case 'sound_prompt':
          this.soundEnabled = this.selected === 0;
          this.cb.onSoundToggle(this.soundEnabled);
          if (this.soundEnabled) this.cb.onPlayMenuMusic();
          this.screen = 'main';
          this.selected = 0;
          break;
        case 'main':
          if (this.selected === 0) {
            this.screen = 'modes';
            this.selected = 0;
            this.typeTick = 0;
          } else if (this.selected === 1) {
            this.screen = 'options';
            this.selected = 0;
          } else if (this.selected === 2) {
            this.screen = 'help';
            this.scroll = 0;
          } else if (this.selected === 3) {
            this.screen = 'about';
            this.scroll = 0;
          }
          break;
        case 'options':
          if (this.selected === 0) {
            this.vibrateEnabled = !this.vibrateEnabled;
          } else if (this.selected === 1) {
            this.soundEnabled = !this.soundEnabled;
            this.cb.onSoundToggle(this.soundEnabled);
            if (this.soundEnabled) this.cb.onPlayMenuMusic();
            else this.cb.onStopMusic();
          } else {
            this.screen = 'main';
            this.selected = 0;
          }
          break;
        case 'modes':
          if (this.selected < 5) {
            this.config.mode = this.selected as GameMode;
            this.config.soldierCount = this.config.playerCount >> 1;
            this.config.mutantCount = this.config.playerCount - this.config.soldierCount;
            this.screen = 'mode_settings';
            this.selected = 0;
            this.typeTick = 0;
          } else {
            this.screen = 'main';
            this.selected = 0;
          }
          break;
        case 'mode_settings':
          this.screen = 'maps';
          this.selected = 0;
          this.scroll = 0;
          break;
        case 'maps': {
          const maxMap = this.config.mode === 3 ? 5 : 11;
          if (this.selected === maxMap) {
            this.screen = 'mode_settings';
            this.selected = 0;
          } else {
            this.config.mapIndex = this.selected;
            this.screen = 'faction';
            this.selected = this.config.localIsSoldier ? 0 : 1;
          }
          break;
        }
        case 'faction':
          this.config.localIsSoldier = this.selected === 0;
          this.screen = 'loading';
          this.loadProgress = 0;
          break;
      }
      this.scroll = 0;
    }
  }

  private drawMetallicButton(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    cy: number,
    label: string,
    selected: boolean,
    fillColor?: string
  ): void {
    const pack = this.renderer.getPack();
    const S = pack.scale;
    const curs = pack.images['curs'];
    const capW = (curs.width / S) >> 1;
    const capH = curs.height / S;
    const halfH = capH >> 1;
    const cx = viewW >> 1;
    const leftEdge = cx - (cx >> 1) - capW - (cx >> 3);
    const rightEdge = cx + (cx >> 1) + (cx >> 3);
    const expand = selected ? capW >> 2 : 0;
    const textShift = selected ? 2 : 0;
    const lh = this.font.getLineHeight();

    ctx.fillStyle = fillColor ?? (selected ? '#cb0000' : '#2d4700');
    ctx.fillRect(
      (cx - ((rightEdge - leftEdge + capW) >> 1) + 5 - expand) * S,
      (cy - ((capH - 4) >> 1)) * S,
      (rightEdge - leftEdge + capW - 10 + (expand << 1)) * S,
      (capH - 4) * S
    );

    ctx.drawImage(curs, capW * S, 0, capW * S, capH * S, (rightEdge + expand) * S, (cy - halfH) * S, capW * S, capH * S);
    ctx.drawImage(curs, 0, 0, capW * S, capH * S, (leftEdge - expand) * S, (cy - halfH) * S, capW * S, capH * S);

    const x1 = leftEdge + capW - expand;
    const x2 = rightEdge + (expand << 1);
    ctx.fillStyle = '#000000';
    ctx.fillRect(x1 * S, (cy - halfH + 2) * S, (x2 - x1) * S, S);
    ctx.fillRect(x1 * S, (cy - halfH + 4) * S, (x2 - x1) * S, S);
    ctx.fillRect(x1 * S, (cy + halfH - 4) * S, (x2 - x1) * S, S);
    ctx.fillRect(x1 * S, (cy + halfH - 2) * S, (x2 - x1) * S, S);
    ctx.fillStyle = '#bbb800';
    ctx.fillRect(x1 * S, (cy - halfH + 3) * S, (x2 - x1) * S, S);
    ctx.fillRect(x1 * S, (cy + halfH - 3) * S, (x2 - x1) * S, S);

    this.font.draw(ctx, label, cx - (this.font.measure(label) >> 1), cy - (lh >> 1) + textShift - 1, 20);
  }

  private drawSoftkeys(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void {
    const hs = this.assets.data.hudSprites;
    this.renderer.drawHudSprite(ctx, 32, 0, viewH - hs[32].h);
    this.renderer.drawHudSprite(ctx, 33, viewW - hs[33].w, viewH - hs[33].h);
  }

  private drawHazardStripes(ctx: CanvasRenderingContext2D, viewW: number, centerY: number, halfH: number): void {
    const pack = this.renderer.getPack();
    const S = pack.scale;
    const ld = pack.images['ld'];
    const ldW = ld.width / S;
    const ldH = ld.height / S;
    const stripeH = ldH >> 2;
    const count = Math.ceil(viewW / ldW) + 1;
    for (let i = 0; i < count; i++) {
      ctx.drawImage(
        ld, 0, (ldH - stripeH) * S, ldW * S, stripeH * S,
        i * ldW * S, (centerY + halfH) * S, ldW * S, stripeH * S
      );
      ctx.drawImage(
        ld, 0, (ldH >> 1) * S, ldW * S, stripeH * S,
        i * ldW * S, (centerY - stripeH - halfH) * S, ldW * S, stripeH * S
      );
    }
  }

  // viewW, viewH are logical (240x320); canvas pixel size is (viewW*S, viewH*S)
  render(ctx: CanvasRenderingContext2D, viewW: number, viewH: number, hdMode: boolean): void {
    this.renderer.setHdMode(hdMode);
    const pack = this.renderer.getPack();
    const S = pack.scale;

    ctx.imageSmoothingEnabled = hdMode;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, viewW * S, viewH * S);

    const cx = viewW >> 1;
    const cy = viewH >> 1;
    const lh = this.font.getLineHeight();

    if (this.screen === 'splash_lz') {
      const img = pack.images['lz'];
      ctx.drawImage(img, ((viewW * S) - img.width) >> 1, ((viewH * S) - img.height) >> 1);
      return;
    }
    if (this.screen === 'splash_or') {
      const img = pack.images['or'];
      ctx.drawImage(img, ((viewW * S) - img.width) >> 1, ((viewH * S) - img.height) >> 1);
      return;
    }

    if (this.screen === 'loading') {
      const li = pack.images[this.config.localIsSoldier ? 'li1' : 'li2'];
      const ld = pack.images['ld'];
      const liW = li.width / S;
      const liH = li.height / S;
      const ldH = ld.height / S;
      ctx.drawImage(li, (cx - (liW >> 1)) * S, (((viewH - ldH) >> 1) - (liH >> 1)) * S, li.width, li.height);
      const barY = viewH - (ldH >> 1);
      const barW = Math.floor((viewW * this.loadProgress) / 100);
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, barY * S, barW * S, (ldH >> 2) * S);
      const txt = this.assets.data.uiStrings[5] ?? 'LOADING...';
      this.font.draw(ctx, txt, cx - (this.font.measure(txt) >> 1), viewH - ldH - lh, 20);
      const pct = `${this.loadProgress}%`;
      this.font.draw(ctx, pct, cx - (this.font.measure(pct) >> 1), barY, 20);
      return;
    }

    if (this.screen === 'help' || this.screen === 'about') {
      const lines = this.screen === 'help' ? this.helpLines : this.aboutLines;
      const barH = this.assets.data.hudSprites[33].h + 2;
      ctx.fillStyle = '#172300';
      ctx.fillRect(0, 0, viewW * S, barH * S);
      ctx.fillRect(0, (viewH - barH) * S, viewW * S, barH * S);
      ctx.strokeStyle = '#2d4700';
      ctx.lineWidth = S;
      ctx.strokeRect(0.5 * S, 0.5 * S, (viewW - 1) * S, barH * S);
      ctx.strokeRect(0.5 * S, (viewH - barH + 0.5) * S, (viewW - 1) * S, (barH - 1) * S);
      if (lines[0]) {
        this.font.draw(ctx, lines[0], cx - (this.font.measure(lines[0]) >> 1), (barH >> 1) - (lh >> 1), 20);
      }
      const visible = Math.floor((viewH - barH * 2) / lh);
      for (let i = 1; i < visible && i + this.scroll < lines.length; i++) {
        const line = lines[i + this.scroll];
        if (line.startsWith('|')) {
          const clean = line.slice(1);
          this.font.draw(ctx, clean, cx - (this.font.measure(clean) >> 1), barH + i * lh, 20);
        } else {
          this.font.draw(ctx, line, 12, barH + i * lh, 20);
        }
      }
      this.drawSoftkeys(ctx, viewW, viewH);
      return;
    }

    if (this.screen === 'faction') {
      const f1 = pack.images['f1'];
      const f2 = pack.images['f2'];
      const fw = f1.width / S;
      const fh = f1.height / S;
      const boxH = fh + (fh >> 2);
      const topCenter = viewH >> 2;
      ctx.fillStyle = '#162200';
      ctx.fillRect(0, (topCenter - (boxH >> 1)) * S, viewW * S, boxH * S);
      const yImg = topCenter - (fh >> 1);
      const x1 = (viewW >> 2) - (fw >> 1);
      const x2 = viewW - (viewW >> 2) - (fw >> 1);
      const selX = this.selected === 0 ? x1 : x2;

      ctx.fillStyle = '#445800';
      ctx.fillRect((selX - 9) * S, (yImg - 4) * S, (fw + 18) * S, (fh + 8) * S);
      ctx.fillStyle = '#557300';
      ctx.fillRect((selX - 3) * S, (yImg - 3) * S, (fw + 6) * S, (fh + 6) * S);

      ctx.lineWidth = S;
      ctx.strokeStyle = this.selected === 0 ? '#f1f800' : '#758700';
      ctx.strokeRect((x1 - 0.5) * S, (yImg - 0.5) * S, (fw + 1) * S, (fh + 1) * S);
      ctx.strokeStyle = this.selected === 1 ? '#f1f800' : '#95a500';
      ctx.strokeRect((x2 - 0.5) * S, (yImg - 0.5) * S, (fw + 1) * S, (fh + 1) * S);
      ctx.drawImage(f1, x1 * S, yImg * S, f1.width, f1.height);
      ctx.drawImage(f2, x2 * S, yImg * S, f2.width, f2.height);

      this.drawHazardStripes(ctx, viewW, topCenter, boxH >> 1);
      const items = this.getItems();
      this.drawMetallicButton(
        ctx,
        viewW,
        cy + (viewH >> 2) - 14,
        items[this.selected] ?? '',
        false,
        this.selected === 0 ? '#ff0000' : '#0000ff'
      );
      this.drawSoftkeys(ctx, viewW, viewH);
      return;
    }

    if (this.screen === 'mode_settings') {
      const items = this.getItems();
      const title = (this.assets.data.menuTexts[6 + this.config.mode] ?? [])[4] ?? 'MODE';
      const rowH = 22;
      const startY = lh + 28;
      const totalH = rowH * items.length;
      const hs = this.assets.data.hudSprites;

      this.drawHazardStripes(ctx, viewW, startY + (totalH >> 1), totalH >> 1);
      ctx.fillStyle = '#172200';
      ctx.fillRect(0, startY * S, viewW * S, (totalH + 1) * S);

      const vals = [
        this.config.mode === 0 || this.config.mode === 1
          ? `${this.config.fragLimit}`
          : this.config.mode === 2
            ? `${this.config.deathLimit}`
            : this.config.mode === 3
              ? `${this.config.flagLimit}`
              : `${this.config.roundLimit}`,
        `${this.config.timeLimitMin}`,
        `${this.config.playerCount}`,
        `${this.config.soldierCount}:${this.config.mutantCount}`,
      ];

      const padX = Math.floor(viewW / 13);
      for (let i = 0; i < items.length; i++) {
        const ry = startY + i * rowH + (rowH >> 1);
        const isSel = i === this.selected;
        ctx.fillStyle = isSel ? '#416600' : '#2d4700';
        ctx.fillRect(2 * S, (ry - 9) * S, (viewW - 4) * S, 18 * S);
        if (isSel) {
          ctx.strokeStyle = '#b9b600';
          ctx.lineWidth = S;
          ctx.strokeRect(1.5 * S, (ry - 9.5) * S, (viewW - 3) * S, 19 * S);
        }
        this.font.draw(ctx, items[i], padX, ry - (lh >> 1), 20);
        const vStr = vals[i];
        this.font.draw(ctx, vStr, viewW - padX - this.font.measure(vStr) - 10, ry - (lh >> 1), 20);
        if (isSel) {
          this.renderer.drawHudSprite(ctx, 38, viewW - padX - this.font.measure(vStr) - 24, ry - (hs[38].h >> 1));
          this.renderer.drawHudSprite(ctx, 36, viewW - padX - 6, ry - (hs[36].h >> 1));
        }
      }

      this.drawMetallicButton(ctx, viewW, 14, title, false, '#ff0000');

      const descIdx =
        this.selected === 0
          ? this.config.mode === 2
            ? 5
            : this.config.mode === 3
              ? 4
              : this.config.mode === 4
                ? 6
                : 0
          : this.selected;
      this.drawDescBox(ctx, viewW, startY + totalH + 14, viewH - (startY + totalH + 34), descIdx);
      this.drawSoftkeys(ctx, viewW, viewH);
      return;
    }

    const items = this.getItems();
    if (this.screen === 'sound_prompt') {
      const q = (this.assets.data.menuTexts[0] ?? [])[2] ?? 'Sound?';
      this.font.draw(ctx, q, cx - (this.font.measure(q) >> 1), (viewH >> 3) - (lh >> 1), 20);
    }

    const rowH = 30;
    const maxVis = Math.min(5, items.length);
    const totalH = maxVis * rowH;
    const startY = this.screen === 'modes' ? ((viewH * 3) >> 3) - (totalH >> 1) : cy - (totalH >> 1);
    const ui = this.assets.data.uiStrings;

    for (let i = 0; i < maxVis; i++) {
      const idx = i + this.scroll;
      if (idx >= items.length) break;
      let label = items[idx];
      if (this.screen === 'options') {
        if (idx === 0) label += this.vibrateEnabled ? (ui[1] ?? 'ON') : (ui[0] ?? 'OFF');
        if (idx === 1) label += this.soundEnabled ? (ui[1] ?? 'ON') : (ui[0] ?? 'OFF');
      }
      this.drawMetallicButton(ctx, viewW, startY + i * rowH + (rowH >> 1), label, idx === this.selected);
    }

    const arrow = pack.images['erou'];
    const aw = arrow.width / S;
    const ah = arrow.height / S;
    if (this.scroll > 0) {
      ctx.drawImage(arrow, 0, 0, arrow.width, arrow.height >> 1, (cx - (aw >> 1)) * S, (startY - (ah >> 1)) * S, arrow.width, arrow.height >> 1);
    }
    if (this.scroll + maxVis < items.length) {
      ctx.drawImage(arrow, 0, arrow.height >> 1, arrow.width, arrow.height >> 1, (cx - (aw >> 1)) * S, (startY + totalH) * S, arrow.width, arrow.height >> 1);
    }

    if (this.screen === 'modes' && this.selected < 5) {
      this.drawDescBox(ctx, viewW, startY + totalH + 14, viewH - (startY + totalH + 34), 7 + this.selected);
    }

    this.drawSoftkeys(ctx, viewW, viewH);
  }

  private drawDescBox(ctx: CanvasRenderingContext2D, viewW: number, y: number, h: number, descIdx: number): void {
    if (h < 22) return;
    const S = this.renderer.getPack().scale;
    const padX = Math.floor(viewW / 13);
    ctx.fillStyle = '#172200';
    ctx.fillRect(padX * S, y * S, (viewW - padX * 2) * S, h * S);
    ctx.strokeStyle = '#884a00';
    ctx.lineWidth = S;
    ctx.strokeRect((padX - 0.5) * S, (y - 0.5) * S, (viewW - padX * 2 + 1) * S, (h + 1) * S);

    const lines = this.descWrapped[descIdx];
    if (!lines) return;
    const lh = this.font.getLineHeight();
    const maxLines = Math.max(1, Math.floor((h - 6) / lh));
    const totalChars = this.typeTick;
    let remaining = totalChars;
    for (let i = 0; i < Math.min(maxLines, lines.length); i++) {
      const line = lines[i];
      if (remaining <= 0) break;
      const show = Math.min(line.length, remaining);
      this.font.draw(ctx, line, padX + 5, y + 4 + i * lh, 20, show);
      if (show < line.length) {
        const cw = this.font.measure(line, 0, show);
        this.font.draw(ctx, '_', padX + 5 + cw, y + 4 + i * lh, 20);
      }
      remaining -= line.length + 4;
    }
  }
}
