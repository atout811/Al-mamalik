/** The crown and council map are one painting. Live download state stays in Phaser. */
import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { destroyGame, drawOnTimers, markDirty, renderOnDemand } from './gameLife.ts';
import { COLORS, UI_GAME_CONFIG, kitPanel, kitText, prepareKit, setKitText, viewSize } from './kit/index.ts';
import { ARABIAN_UI, TS_BASE } from './tsAssets.ts';

const BACKGROUND = '#1c120b';
const SPLASH = 'crown-splash';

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
    this.load.image(SPLASH, '/crown-splash.webp');
    this.load.setPath(TS_BASE);
    this.load.image('ts:ui:paper2', encodeURI(`${ARABIAN_UI}/SpecialPaper.png`));
  }

  create(): void {
    drawOnTimers(this);
    prepareKit(this);
    const reduced = prefersReducedMotion();
    this.cameras.main.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0).setBackgroundColor(BACKGROUND);
    const { w, h } = viewSize(this);
    const cx = w / 2;
    if (this.textures.exists(SPLASH)) {
      const painting = this.add.image(cx, 0, SPLASH).setOrigin(0.5, 0);
      // Keep the title and the two castles visible. Crop the table edge first on short phones.
      const aspect = painting.width / painting.height;
      const width = Math.min(w, h * 0.57);
      const height = Math.min(h * 1.075, Math.max(width / aspect, h));
      painting.setDisplaySize(Math.max(width, h * aspect), height);
    }

    const cardW = Math.min(296, Math.max(230, w - 40));
    const cardH = 88;
    const cardX = cx - cardW / 2;
    const cardY = h - cardH - Math.max(26, Math.round(h * 0.045));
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
        backgroundColor: BACKGROUND,
        audio: { noAudio: true },
        ...UI_GAME_CONFIG,
        // Reuse the browser's image preload instead of fetching the painting again via XHR.
        loader: { imageLoadType: 'HTMLImageElement' },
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
      style={{ background: BACKGROUND }}
      dir="ltr"
      role="status"
      aria-label={text}
      onClick={onTap}
    />
  );
}
