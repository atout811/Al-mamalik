/**
 * The Arabian Dawn loading screen: turquoise Arabian sea with golden dawn glow, drifting warm clouds,
 * painterly oasis island with sandstone cliffs and breathing foam ring, the Arabian capital with warm
 * pulsing gate lanterns, swaying date palms, Sanad pacing smoothly on guard, gilded Arabian title ribbon,
 * and a brass-trimmed dark-cedar loading card. Loads only a handful of cached assets so it appears fast.
 */
import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import capitalUrl from '../season/capital-b.png?url';
import palmLeftUrl from '../season/painted-palm1.png?url';
import palmRightUrl from '../season/painted-palm2.png?url';
import { ENVIRONMENT_FPS, ENVIRONMENT_FRAME_SIZE, ENVIRONMENT_FRAMES } from '../season/seasonEnvironment.ts';
import { destroyGame, drawOnTimers, markDirty, renderOnDemand } from './gameLife.ts';
import {
  COLORS,
  UI_GAME_CONFIG,
  WORLD,
  kitBanner,
  kitPanel,
  kitText,
  prepareKit,
  setKitText,
  viewSize,
} from './kit/index.ts';
import { ARABIAN_UI, TS_BASE } from './tsAssets.ts';

export const SEA = '#1c7c9c';

const KEY_CAPITAL = 'loading:capital';
const KEY_BIOME = 'loading:biome-plains';
const KEY_PALM_L = 'loading:palm-left';
const KEY_PALM_R = 'loading:palm-right';
const KEY_RIG = 'loading:rig';
const KEY_BACKDROP = 'loading:backdrop';
const KEY_ISLAND = 'loading:island';

const RIG_FOOT_Y = 0.90625;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

class LoadingScene extends Phaser.Scene {
  private label: Phaser.GameObjects.Text | null = null;
  private text = 'بنحمّل';
  private progress: number | null = null;
  private drawBar: (() => void) | null = null;
  private dots = 0;

  constructor(private readonly zoom: number) {
    super('loading');
  }

  preload(): void {
    // Minimal Arabian Dawn asset slice (~180 KB total, reused/cached by the main game).
    this.load.setPath('');
    this.load.image(KEY_CAPITAL, capitalUrl);
    this.load.image(KEY_BIOME, '/assets/map/biomes/biome-plains.png');
    this.load.spritesheet(KEY_PALM_L, palmLeftUrl, {
      frameWidth: ENVIRONMENT_FRAME_SIZE,
      frameHeight: ENVIRONMENT_FRAME_SIZE,
    });
    this.load.spritesheet(KEY_PALM_R, palmRightUrl, {
      frameWidth: ENVIRONMENT_FRAME_SIZE,
      frameHeight: ENVIRONMENT_FRAME_SIZE,
    });
    this.load.atlas(KEY_RIG, '/assets/v6/characters/rig.webp', '/assets/v6/characters/rig.json');

    // Arabian 9-slice UI chrome (title ribbon + dark-cedar status panel) & clouds.
    this.load.setPath(TS_BASE);
    this.load.image('ts:ui:ribbons', encodeURI(`${ARABIAN_UI}/BigRibbons.png`));
    this.load.image('ts:ui:paper2', encodeURI(`${ARABIAN_UI}/SpecialPaper.png`));
    for (const n of [1, 2, 3]) {
      this.load.image(`ts:cloud:${n}`, encodeURI(`../painted/Terrain/Decorations/Clouds/Clouds_0${n}.png`));
    }
  }

  create(): void {
    drawOnTimers(this);
    prepareKit(this);

    const reduced = prefersReducedMotion();
    const cam = this.cameras.main;
    cam.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0).setBackgroundColor(SEA);
    const { w, h } = viewSize(this);
    const cx = w / 2;
    const cy = h * 0.52;

    // 1. Arabian Dawn sea & sky gradient backdrop with golden sun halo behind the oasis.
    this.paintBackdrop(w, h, cx, cy);

    // 2. Subtle warm clouds drifting across the upper sky.
    for (let i = 0; i < 3; i++) {
      const key = `ts:cloud:${i + 1}`;
      if (!this.textures.exists(key)) continue;
      const startX = ((i * 149 + 24) % Math.max(160, w)) - 20;
      const cloudY = Math.max(36, h * (0.09 + i * 0.12));
      const c = this.add
        .image(startX, cloudY, key)
        .setScale(0.42 + i * 0.04)
        .setAlpha(0.34)
        .setTint(0xfff1d2);
      if (!reduced) {
        this.tweens.add({
          targets: c,
          x: startX + 46 + i * 14,
          duration: 11000 + i * 2200,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }

    // 3. Oasis island: breathing sea-foam ring + sandstone cliff + painterly biome turf.
    const islandW = Math.min(312, Math.max(230, w - 40));
    const islandH = Math.round(islandW * 0.35);
    const islandY = cy + 54;

    const foam = this.add.graphics();
    foam.lineStyle(3, WORLD.foam, 0.55).strokeEllipse(cx, islandY + 10, islandW + 24, islandH + 22);
    foam.lineStyle(1.5, WORLD.foam, 0.25).strokeEllipse(cx, islandY + 12, islandW + 42, islandH + 36);
    if (!reduced) {
      this.tweens.add({
        targets: foam,
        alpha: { from: 0.55, to: 1 },
        duration: 2400,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    this.paintIsland(cx, islandY, islandW, islandH);

    // 4. Living Arabian Date Palms flanking the capital.
    this.registerPalmAnims();
    const palmSpecs = [
      { key: KEY_PALM_L, x: cx - islandW * 0.34, y: islandY - 6, scale: 0.72 },
      { key: KEY_PALM_R, x: cx + islandW * 0.34, y: islandY - 2, scale: 0.66 },
    ];
    for (const p of palmSpecs) {
      if (!this.textures.exists(p.key)) continue;
      this.add.ellipse(p.x + 2, p.y + 3, 30, 10, 0x2b1a0c, 0.24);
      const palm = this.add.sprite(p.x, p.y, p.key, 0).setOrigin(0.5, 0.86).setScale(p.scale);
      if (!reduced && this.anims.exists(p.key)) palm.play(p.key);
    }

    // 5. Arabian Dawn Capital centerpiece + warm pulsing gate lanterns.
    const capitalScale = Math.min(0.84, Math.max(0.68, (islandW / 312) * 0.84));
    const capitalY = islandY + 6;
    this.add.ellipse(cx + 3, capitalY - 6, 130 * capitalScale, 42 * capitalScale, 0x2b1a0c, 0.28);
    if (this.textures.exists(KEY_CAPITAL)) {
      this.add.image(cx, capitalY, KEY_CAPITAL).setOrigin(0.5, 0.89).setScale(capitalScale);
    }
    const lanternHalo = this.add
      .circle(cx, capitalY - 28 * capitalScale, 26 * capitalScale, 0xffcc55, 0.26)
      .setBlendMode(Phaser.BlendModes.ADD);
    const leftTorch = this.add
      .circle(cx - 21 * capitalScale, capitalY - 30 * capitalScale, 8 * capitalScale, 0xffd978, 0.45)
      .setBlendMode(Phaser.BlendModes.ADD);
    const rightTorch = this.add
      .circle(cx + 21 * capitalScale, capitalY - 28 * capitalScale, 8 * capitalScale, 0xffd978, 0.45)
      .setBlendMode(Phaser.BlendModes.ADD);
    if (!reduced) {
      this.tweens.add({
        targets: [lanternHalo, leftTorch, rightTorch],
        alpha: { from: 0.22, to: 0.5 },
        scale: { from: 0.94, to: 1.1 },
        duration: 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    // 6. Sanad (V6 chibi shieldbearer) pacing smoothly on guard in front of the capital gate.
    this.addGuardSanad(cx, islandY + 24, Math.min(62, islandW * 0.22), reduced);

    // 7. Gentle floating golden dawn motes around the oasis.
    if (!reduced) {
      for (let i = 0; i < 6; i++) {
        const mx = cx + (i - 2.5) * 42;
        const my = cy + 10 + (i % 3) * 18;
        const mote = this.add
          .circle(mx, my, 1.8 + (i % 2) * 0.7, 0xffe49e, 0.42)
          .setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({
          targets: mote,
          y: my - 26 - (i % 3) * 8,
          alpha: { from: 0.12, to: 0.55 },
          duration: 3200 + i * 480,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }

    // 8. Title: gilded Arabian red ribbon matching Login & Rooms + cream subtitle.
    const titleY = Math.max(72, h * 0.165);
    const ribbonW = Math.min(300, Math.max(220, w - 44));
    if (this.textures.exists('ts:ui:ribbons')) {
      kitBanner(this, cx, titleY, ribbonW, 'الممالك', 'red', 34);
    } else {
      kitText(this, cx, titleY, 'الممالك', {
        size: 48,
        font: 'display',
        bold: true,
        color: COLORS.gold,
        align: 'center',
        stroke: '#2b1a0c',
      });
    }
    kitText(this, cx, titleY + 66, 'ابني مملكتك… واعقد أحلافك', {
      size: 15,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1b1410',
      width: w - 40,
    });

    // 9. Bottom loading status card: dark-cedar brass 9-slice panel + RTL message + gold shimmer bar.
    const cardW = Math.min(296, Math.max(230, w - 40));
    const cardH = 88;
    const cardX = cx - cardW / 2;
    const cardY = Math.min(h - cardH - 22, Math.max(islandY + islandH / 2 + 34, h * 0.78));
    if (this.textures.exists('ts:ui:paper2')) {
      kitPanel(this, cardX, cardY, cardW, cardH, 'paper2');
    } else {
      const box = this.add.graphics();
      box.fillStyle(0x2b1a0c, 0.92).fillRoundedRect(cardX, cardY, cardW, cardH, 12);
      box.lineStyle(2, 0xd9a93f, 0.9).strokeRoundedRect(cardX, cardY, cardW, cardH, 12);
    }

    this.label = kitText(this, cx, cardY + 32, this.text, {
      size: 16,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1b1410',
      width: cardW - 36,
    });

    // Slim recessed brass progress track with gliding gold shimmer.
    const barW = cardW - 56;
    const barH = 8;
    const barX = cx - barW / 2;
    const barY = cardY + 58;
    const track = this.add.graphics();
    track.fillStyle(0x160d07, 0.95).fillRoundedRect(barX, barY, barW, barH, 4);
    track.lineStyle(1, 0xb8862b, 0.85).strokeRoundedRect(barX, barY, barW, barH, 4);

    const fillW = Math.round(barW * 0.36);
    const shimmer = this.add.graphics();
    shimmer.fillStyle(0xf2c14e, 1).fillRoundedRect(0, 0, fillW, barH - 2, 3);
    shimmer.fillStyle(0xfff0b8, 0.7).fillRoundedRect(3, 1, fillW - 6, 2, 1);
    shimmer.setPosition(barX + 1, barY + 1);
    const done = this.add.graphics();
    this.drawBar = () => {
      const p = this.progress;
      shimmer.setVisible(p === null);
      done.clear();
      if (p === null) return;
      // Fills from the right, the way Arabic reads.
      const len = Math.max(barH - 2, Math.round((barW - 2) * p));
      done.fillStyle(0xf2c14e, 1).fillRoundedRect(barX + barW - 1 - len, barY + 1, len, barH - 2, 3);
    };
    this.drawBar();
    if (!reduced) {
      this.tweens.add({
        targets: shimmer,
        x: barX + barW - fillW - 1,
        duration: 1450,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    } else {
      shimmer.setX(cx - fillW / 2);
    }

    this.time.addEvent({
      delay: 450,
      loop: true,
      callback: () => {
        this.dots = (this.dots + 1) % 4;
        if (this.label) setKitText(this.label, this.text + '.'.repeat(this.dots));
      },
    });

    this.events.once('shutdown', () => {
      this.tweens.killAll();
      this.time.removeAllEvents();
      this.label = null;
      this.drawBar = null;
    });
  }

  private paintBackdrop(w: number, h: number, cx: number, cy: number): void {
    if (this.textures.exists(KEY_BACKDROP)) this.textures.remove(KEY_BACKDROP);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(w));
    canvas.height = Math.max(1, Math.ceil(h));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Deep twilight-teal horizon fading into Arabian turquoise sea.
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0f3d52');
    grad.addColorStop(0.28, '#176682');
    grad.addColorStop(0.58, SEA);
    grad.addColorStop(1, '#12536b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Warm Arabian dawn sun-glow radiating behind the oasis island.
    const halo = ctx.createRadialGradient(cx, cy - 12, 12, cx, cy - 12, Math.max(w, h) * 0.48);
    halo.addColorStop(0, 'rgba(255, 224, 140, 0.36)');
    halo.addColorStop(0.38, 'rgba(242, 193, 78, 0.14)');
    halo.addColorStop(1, 'rgba(242, 193, 78, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Gentle sunlit sea ripples.
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.12)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      const rx = ((i * 79 + 31) % Math.max(120, Math.floor(w - 40))) + 20;
      const ry = h * (0.44 + ((i * 37) % 48) / 100);
      const len = 16 + (i % 4) * 9;
      ctx.beginPath();
      ctx.moveTo(rx - len / 2, ry);
      ctx.lineTo(rx + len / 2, ry);
      ctx.stroke();
    }

    this.textures.addCanvas(KEY_BACKDROP, canvas);
    this.add.image(0, 0, KEY_BACKDROP).setOrigin(0, 0);
  }

  private paintIsland(cx: number, cy: number, islandW: number, islandH: number): void {
    if (this.textures.exists(KEY_ISLAND)) this.textures.remove(KEY_ISLAND);
    const pad = 28;
    const cw = Math.ceil(islandW + pad * 2);
    const ch = Math.ceil(islandH + pad * 2 + 24);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ox = cw / 2;
    const oy = ch / 2 - 4;
    const rx = islandW / 2;
    const ry = islandH / 2;

    // 1. Soft ocean shadow under the island.
    ctx.save();
    ctx.fillStyle = 'rgba(10, 44, 58, 0.36)';
    ctx.beginPath();
    ctx.ellipse(ox, oy + 16, rx + 6, ry + 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Sandstone coastal cliff drop (matches Arabian Dawn mapGround cliffs).
    ctx.save();
    const cliffGrad = ctx.createLinearGradient(ox - rx, oy, ox + rx, oy + ry + 14);
    cliffGrad.addColorStop(0, '#a3683e');
    cliffGrad.addColorStop(0.55, '#7d4a2d');
    cliffGrad.addColorStop(1, '#59321d');
    ctx.fillStyle = cliffGrad;
    ctx.beginPath();
    ctx.ellipse(ox, oy + 11, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Warm golden sand rim.
    ctx.save();
    ctx.fillStyle = '#dfc48c';
    ctx.beginPath();
    ctx.ellipse(ox, oy + 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4. Painterly Arabian oasis grass turf (biome-plains pattern clipped inside the sand rim).
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ox, oy, rx - 5, ry - 4, 0, 0, Math.PI * 2);
    ctx.clip();
    if (this.textures.exists(KEY_BIOME)) {
      const src = this.textures.get(KEY_BIOME).getSourceImage() as CanvasImageSource;
      const pat = ctx.createPattern(src, 'repeat');
      if (pat) {
        pat.setTransform(new DOMMatrix().scale(0.62));
        ctx.fillStyle = pat;
      } else {
        ctx.fillStyle = '#7ba84f';
      }
    } else {
      ctx.fillStyle = '#7ba84f';
    }
    ctx.fillRect(0, 0, cw, ch);

    // Sunlit warm wash across the upper-left of the oasis.
    const sun = ctx.createRadialGradient(ox - rx * 0.25, oy - ry * 0.3, 6, ox, oy, rx);
    sun.addColorStop(0, 'rgba(255, 241, 196, 0.28)');
    sun.addColorStop(0.65, 'rgba(255, 241, 196, 0)');
    sun.addColorStop(1, 'rgba(58, 34, 16, 0.16)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, cw, ch);

    // Subtle sandy courtyard path leading out of the capital gate.
    ctx.fillStyle = 'rgba(223, 196, 140, 0.55)';
    ctx.beginPath();
    ctx.ellipse(ox, oy + ry * 0.42, rx * 0.52, ry * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.textures.addCanvas(KEY_ISLAND, canvas);
    this.add.image(cx, cy + 4, KEY_ISLAND).setOrigin(0.5, 0.5);
  }

  private registerPalmAnims(): void {
    for (const key of [KEY_PALM_L, KEY_PALM_R]) {
      if (this.textures.exists(key) && !this.anims.exists(key)) {
        this.anims.create({
          key,
          frames: this.anims.generateFrameNumbers(key, { start: 0, end: ENVIRONMENT_FRAMES - 1 }),
          frameRate: ENVIRONMENT_FPS,
          repeat: -1,
        });
      }
    }
  }

  private addGuardSanad(cx: number, y: number, halfSpan: number, reduced: boolean): void {
    if (!this.textures.exists(KEY_RIG)) return;
    const tex = this.textures.get(KEY_RIG);
    if (!tex.has('sanad_front_body')) return;

    const scale = 0.44;
    const shadow = this.add.ellipse(cx - (reduced ? 34 : halfSpan), y + 1, 24, 8, 0x2b1a0c, 0.3);
    const legL = this.add.image(0, 0, KEY_RIG, 'sanad_front_legL').setOrigin(0.5, RIG_FOOT_Y);
    const legR = this.add.image(0, 0, KEY_RIG, 'sanad_front_legR').setOrigin(0.5, RIG_FOOT_Y);
    const body = this.add.image(0, 0, KEY_RIG, 'sanad_front_body').setOrigin(0.5, RIG_FOOT_Y);
    const guard = this.add.container(cx - (reduced ? 34 : halfSpan), y, [legL, legR, body]).setScale(scale);

    if (reduced) return;

    let phase = 0;
    const pace = (to: number) => {
      const goingRight = to > guard.x;
      guard.setScale(goingRight ? scale : -scale, scale);
      this.tweens.add({
        targets: guard,
        x: to,
        duration: 5200,
        ease: 'Linear',
        onUpdate: () => {
          shadow.x = guard.x;
          phase += 0.14;
          const stride = Math.sin(phase);
          legL.setPosition(stride * 3.5, Math.min(0, -Math.cos(phase) * 2.2));
          legR.setPosition(-stride * 3.5, Math.min(0, Math.cos(phase) * 2.2));
          body.y = -Math.abs(stride) * 1.8;
        },
        onComplete: () => pace(goingRight ? cx - halfSpan : cx + halfSpan),
      });
    };
    pace(cx + halfSpan);
  }

  /** 0..1 fills the bar; null keeps the gliding shimmer. */
  setProgress(progress: number | null): void {
    this.progress = progress;
    this.drawBar?.();
    markDirty(this.game);
  }

  setMessage(text: string): void {
    this.text = text.replace(/[….]+$/, '');
    if (this.label) {
      setKitText(this.label, this.text + '.'.repeat(this.dots));
      markDirty(this.game);
    }
  }
}

export function loadingZoom(): number {
  return Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));
}

export function LoadingScreen({
  text = 'بنحمّل',
  leaving = false,
  progress = null,
  onTap,
}: {
  text?: string;
  leaving?: boolean;
  progress?: number | null;
  onTap?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoadingScene | null>(null);
  const message = useRef(text);
  message.current = text;
  const filled = useRef(progress);
  filled.current = progress;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const zoom = loadingZoom();
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const s = new LoadingScene(zoom);
      scene.current = s;
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        backgroundColor: SEA,
        audio: { noAudio: true },
        ...UI_GAME_CONFIG,
        scale: { mode: Phaser.Scale.NONE, width: w * zoom, height: h * zoom },
      });
      renderOnDemand(game);
      game.canvas.style.width = `${w}px`;
      game.canvas.style.height = `${h}px`;
      s.setMessage(message.current);
      s.setProgress(filled.current);
    };
    void document.fonts.load('bold 18px Cairo', 'العاصمة').then(start, start);
    const t = window.setTimeout(start, 250);
    return () => {
      stopped = true;
      window.clearTimeout(t);
      scene.current = null;
      destroyGame(game);
    };
  }, []);

  useEffect(() => {
    scene.current?.setMessage(text);
  }, [text]);

  useEffect(() => {
    scene.current?.setProgress(progress);
  }, [progress]);

  return (
    <div
      ref={host}
      className={`loading-screen${leaving ? ' leaving' : ''}`}
      style={{ background: SEA }}
      dir="ltr"
      role="status"
      aria-label={text}
      onClick={onTap}
    />
  );
}
