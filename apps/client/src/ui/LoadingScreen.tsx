/**
 * The painted loading screen: sea, drifting clouds, a small island with a blue castle and our Mamluk
 * swordsman pacing on guard, the game title and a message. Shown instead of spinners and blank screens.
 * It loads only a handful of pack files so it appears at once; the swordsman is drawn in code.
 */
import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { unitArt, unitScale } from '../gallery/unitArt.ts';
import { destroyGame, drawOnTimers, markDirty, renderOnDemand } from './gameLife.ts';
import { COLORS, kitText, setKitText, viewSize } from './kit/index.ts';
import { PIXEL_ART_CONFIG, T_WATER, TS_BASE, buildingTexture, loadTsAssets } from './tsAssets.ts';

export const SEA = '#4a9aa0';

class LoadingScene extends Phaser.Scene {
  private label: Phaser.GameObjects.Text | null = null;
  private text = 'بنحمّل…';
  private dots = 0;

  constructor(private readonly zoom: number) {
    super('loading');
  }

  preload(): void {
    loadTsAssets(this, { groups: ['buildings'], factions: ['blue'] });
    this.load.setPath(TS_BASE);
    this.load.image(T_WATER, encodeURI('Terrain/Tileset/Water Background color.png'));
    for (const n of [1, 2, 3, 4])
      this.load.image(`ts:cloud:${n}`, encodeURI(`Terrain/Decorations/Clouds/Clouds_0${n}.png`));
  }

  create(): void {
    drawOnTimers(this);
    const cam = this.cameras.main;
    cam.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0).setBackgroundColor(SEA);
    const { w, h } = viewSize(this);
    this.add
      .tileSprite(0, 0, w * 2, h * 2, T_WATER)
      .setOrigin(0, 0)
      .setTileScale(0.5, 0.5);

    const cx = w / 2;
    const cy = h * 0.52;
    // island: rim, grass, a few lighter patches
    const g = this.add.graphics();
    g.fillStyle(0x2e5b3a, 1).fillEllipse(cx, cy + 74, 292, 92);
    g.fillStyle(0x6fa850, 1).fillEllipse(cx, cy + 66, 280, 82);
    g.fillStyle(0x86bf62, 1)
      .fillEllipse(cx - 40, cy + 62, 120, 30)
      .fillEllipse(cx + 70, cy + 76, 80, 22);
    this.add
      .image(cx, cy + 66, buildingTexture('blue', 'castle'))
      .setOrigin(0.5, 1)
      .setScale(0.5);

    // Kingdom colour 0 is blue, to match the castle. The origin is the foot pivot of the unit frames.
    const walk = unitArt(this, 'swordsman', 0, 'walk');
    const guard = this.add
      .sprite(cx - 70, cy + 94, walk, 0)
      .setOrigin(0.5, 78 / 88)
      .setScale(unitScale('swordsman', 50));
    guard.play(walk);
    const pace = (to: number) => {
      guard.setFlipX(to < guard.x);
      this.tweens.add({
        targets: guard,
        x: to,
        // Slow and even, so the walk cycle does not slide on the grass.
        duration: 6000,
        ease: 'Linear',
        onComplete: () => pace(to > cx ? cx - 70 : cx + 70),
      });
    };
    pace(cx + 70);

    for (let i = 0; i < 4; i++) {
      const c = this.add
        .image(((i * 137) % w) - 40, 40 + i * (h / 5), `ts:cloud:${i + 1}`)
        .setScale(0.5)
        .setAlpha(0.85);
      this.tweens.add({
        targets: c,
        x: c.x + 60 + i * 12,
        duration: 9000 + i * 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    kitText(this, cx, h * 0.2, 'الممالك', {
      size: 54,
      font: 'display',
      bold: true,
      color: COLORS.gold,
      align: 'center',
      stroke: '#2a1d12',
    });
    this.label = kitText(this, cx, h * 0.8, this.text, {
      size: 20,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1d2733',
      width: w - 48,
    });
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
    });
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

export function LoadingScreen({ text = 'بنحمّل', leaving = false }: { text?: string; leaving?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoadingScene | null>(null);
  const message = useRef(text);
  message.current = text;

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
        ...PIXEL_ART_CONFIG,
        scale: { mode: Phaser.Scale.NONE, width: w * zoom, height: h * zoom },
      });
      renderOnDemand(game);
      game.canvas.style.width = `${w}px`;
      game.canvas.style.height = `${h}px`;
      s.setMessage(message.current);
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

  return (
    <div
      ref={host}
      className={`loading-screen${leaving ? ' leaving' : ''}`}
      style={{ background: SEA }}
      dir="ltr"
      role="status"
      aria-label={text}
    />
  );
}
