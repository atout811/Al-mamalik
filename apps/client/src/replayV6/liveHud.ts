/**
 * The painted interface round a battle led by hand: the health bars, the clock, the close button, the frame of the
 * field and the wood behind the buttons. It only shows what it is told; art from tools/art/build_battle_ui.py.
 */
import type Phaser from 'phaser';
import { kitButton, kitText, setKitText, shade } from '../ui/kit/index.ts';

const ART = '/assets/ui/painted/battle';
const FILES = ['skill', 'clock', 'bar', 'close', 'frame', 'wood'] as const;
export const battleUiKey = (name: string) => `battle-ui:${name}`;

/** Height of the strip above the field. */
export const LIVE_HEADER = 84;
const BAR_H = 42;
/** Where the empty channel of the bar's art lies, as shares of its width and height (tools/art/build_battle_ui.py). */
const CHANNEL = { x: 0.206, y: 0.326, w: 0.716, h: 0.348 };
const EMBLEM = { x: 0.1015, y: 0.5 };
/** Corner of the frame's art in its own px, and on the screen. */
const CORNER = 64;
const EDGE = 26;

type Pic = readonly [key: string, url: string];

export function preloadBattleUi(scene: Phaser.Scene, more: readonly Pic[] = []) {
  const pics: Pic[] = [...FILES.map((f): Pic => [battleUiKey(f), `${ART}/${f}.webp`]), ...more];
  for (const [key, url] of pics)
    if (!scene.textures.exists(key)) scene.load.image(key, `${location.origin}${url}`);
}

/** A button of the result card, from the kit at half its size. */
export function resultButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  b: { readonly label: string; readonly onTap: () => void },
) {
  return kitButton(scene, { x, y, w: w * 1.6, h: 94, label: b.label, onTap: b.onTap }).setScale(1 / 1.6);
}

interface Bar {
  readonly x: number;
  readonly w: number;
  readonly mine: boolean;
  readonly color: number;
  readonly fill: Phaser.GameObjects.Graphics;
  readonly label: Phaser.GameObjects.Text;
  share: number;
  /** What was just lost, still pale behind the fill. */
  ghost: number;
  drawn: string;
}

export class LiveHud {
  private readonly bars: Bar[];
  private readonly clock: Phaser.GameObjects.Text;
  private readonly barY = LIVE_HEADER - BAR_H / 2 - 5;

  constructor(
    private readonly scene: Phaser.Scene,
    o: {
      readonly w: number;
      readonly h: number;
      readonly controls: number;
      readonly field: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
      readonly emblems: { readonly mine: string; readonly foe: string };
      readonly onClose: () => void;
    },
  ) {
    const { w, h, controls, field } = o;
    // Tall phones have room round the field: the same wood, in shadow. Strips, for the field lies under this camera.
    const low = h - controls;
    for (const [x, y, sw, sh] of [
      [0, LIVE_HEADER, w, field.y - LIVE_HEADER],
      [0, field.y + field.h, w, low - field.y - field.h],
      [0, field.y, field.x, field.h],
      [field.x + field.w, field.y, w - field.x - field.w, field.h],
    ] as const)
      if (sw > 0 && sh > 0) this.wood(x, y, sw, sh, 16).setTint(0x7d7068).setDepth(28);
    this.wood(0, 0, w, LIVE_HEADER);
    this.wood(0, h - controls, w, controls);
    this.frame(field);

    const bw = Math.min(w / 2 - 5, BAR_H * 5.1);
    this.bars = [true, false].map((mine) => {
      const x = mine ? 4 : w - 4 - bw;
      const mid = x + bw / 2;
      scene.add
        .image(mid, this.barY, battleUiKey('bar'))
        .setDisplaySize(bw, BAR_H)
        .setFlipX(!mine)
        .setDepth(31);
      const at = mine ? EMBLEM.x : 1 - EMBLEM.x;
      scene.add
        .image(x + bw * at, this.barY + BAR_H * (EMBLEM.y - 0.5), mine ? o.emblems.mine : o.emblems.foe)
        .setDisplaySize(29, 29)
        .setDepth(33);
      const channel = mine ? CHANNEL.x : 1 - CHANNEL.x - CHANNEL.w;
      return {
        x: x + bw * channel,
        w: bw * CHANNEL.w,
        mine,
        color: mine ? 0x23a99a : 0xd0402f,
        fill: scene.add.graphics().setDepth(32),
        label: kitText(scene, x + bw * (channel + CHANNEL.w / 2), this.barY, '', {
          size: 13,
          bold: true,
          color: '#fff6df',
          align: 'center',
          stroke: '#1a0f08',
        })
          .setOrigin(0.5)
          .setDepth(33),
        share: 1,
        ghost: 1,
        drawn: '',
      };
    });

    scene.add
      .image(w / 2, 21, battleUiKey('clock'))
      .setDisplaySize(106, 43)
      .setDepth(33);
    this.clock = kitText(scene, w / 2, 21, '', { size: 19, bold: true, color: '#ffe9b0', align: 'center' })
      .setOrigin(0.5)
      .setDepth(34);

    const close = scene.add
      .image(w - 22, 19, battleUiKey('close'))
      .setDisplaySize(32, 32)
      .setDepth(34);
    const rest = close.scale;
    scene.add
      .zone(w - 24, 22, 48, 44)
      .setInteractive({ useHandCursor: true })
      .setDepth(36)
      .on('pointerdown', () => close.setScale(rest * 0.9))
      .on('pointerout', () => close.setScale(rest))
      .on('pointerup', () => {
        close.setScale(rest);
        o.onClose();
      });
  }

  /** Dark carved wood cut to the strip, never stretched out of shape; `skip` leaves out the brass along its top. */
  private wood(x: number, y: number, w: number, h: number, skip = 0) {
    const img = this.scene.add.image(x, y, battleUiKey('wood')).setOrigin(0, 0).setDepth(30);
    const k = Math.max(w / img.width, h / (img.height - skip));
    return img
      .setScale(k)
      .setY(y - skip * k)
      .setCrop(0, skip, w / k, h / k);
  }

  /** The painted frame round the field: corners keep their size, sides stretch. */
  private frame(f: { x: number; y: number; w: number; h: number }) {
    const { scene } = this;
    const tex = scene.textures.get(battleUiKey('frame'));
    const src = tex.getSourceImage();
    const cut = [0, CORNER, src.width - CORNER, src.width] as const;
    const cutY = [0, CORNER, src.height - CORNER, src.height] as const;
    const over = 5;
    const xs = [f.x - over, f.x - over + EDGE, f.x + f.w + over - EDGE, f.x + f.w + over] as const;
    const ys = [f.y - over, f.y - over + EDGE, f.y + f.h + over - EDGE, f.y + f.h + over] as const;
    for (const r of [0, 1, 2] as const)
      for (const c of [0, 1, 2] as const) {
        if (r === 1 && c === 1) continue;
        const name = `${c}${r}`;
        if (!tex.has(name))
          tex.add(name, 0, cut[c], cutY[r], cut[(c + 1) as 1] - cut[c], cutY[(r + 1) as 1] - cutY[r]);
        scene.add
          .image(xs[c], ys[r], battleUiKey('frame'), name)
          .setOrigin(0, 0)
          .setDisplaySize(xs[(c + 1) as 1] - xs[c], ys[(r + 1) as 1] - ys[r])
          .setDepth(29);
      }
  }

  time(text: string) {
    if (this.clock.getData('t') === text) return;
    this.clock.setData('t', text);
    setKitText(this.clock, text);
  }

  set(mine: boolean, share: number, label: string) {
    const bar = this.bars[mine ? 0 : 1];
    if (!bar) return;
    bar.share = share;
    if (bar.label.getData('t') === label) return;
    bar.label.setData('t', label);
    setKitText(bar.label, label);
  }

  /** Once a frame: the pale part catches up with the fill. */
  draw(dt: number, still: boolean) {
    for (const b of this.bars) {
      b.ghost = still || b.ghost < b.share ? b.share : Math.max(b.share, b.ghost - (dt / 1000) * 0.22);
      const now = `${b.share.toFixed(3)}:${b.ghost.toFixed(3)}`;
      if (now === b.drawn) continue;
      b.drawn = now;
      const g = b.fill.clear();
      const h = BAR_H * CHANNEL.h;
      const y = this.barY + BAR_H * (CHANNEL.y - 0.5);
      // Both drain towards their owner's emblem.
      const part = (share: number, top: number, high: number, color: number, alpha = 1) => {
        const w = b.w * share;
        if (w >= 1) g.fillStyle(color, alpha).fillRect(b.mine ? b.x : b.x + b.w - w, top, w, high);
      };
      part(b.ghost, y, h, 0xffe2b0);
      part(b.share, y, h, b.color);
      part(b.share, y, h * 0.36, shade(b.color, 0.35));
      part(b.share, y + h * 0.8, h * 0.2, shade(b.color, -0.35));
      const w = b.w * b.share;
      if (w > 3 && b.share < 1)
        g.fillStyle(0xfff3cf, 0.9).fillRect(b.mine ? b.x + w - 2 : b.x + b.w - w, y, 2, h);
    }
  }
}
