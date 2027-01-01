/**
 * What happens at the castle around a monster's visit: a sandstorm that stands over it for some hours, then the scorpion
 * coming up out of it, or the rukh coming down to hang over the castle. Only the picture; who sees which stage is decided
 * elsewhere.
 */
import type Phaser from 'phaser';
import type { BeastKind } from '@mamalik/shared';
import { beastArt } from '../beast/art.ts';
import { KINDS } from '../beast/kinds.ts';
import { kitText } from '../ui/kit/index.ts';
import { play, prepare } from '../ui/sound.ts';
import type { Pt } from './mapGeometry.ts';

export type OmenStage = 'storm' | BeastKind;

const STORM = 'omen:storm';
const beastKey = (kind: BeastKind) => `omen:${kind}`;
const STRIPS = 16;
/** Heights in world units; the castle alone on its island is about 200. */
const STORM_H = 270;
const BEAST_H = 190;
/** How far above the castle the rukh comes from, and where it stays. */
const FALLS = 330;
const HANGS = 26;
const RISE_MS = 2600;
const LOUD_MS = 6000;

export const omenArtReady = (scene: Phaser.Scene, stage: OmenStage) =>
  scene.textures.exists(STORM) && (stage === 'storm' || scene.textures.exists(beastKey(stage)));

export function loadOmenArt(scene: Phaser.Scene, stage: OmenStage): void {
  const { path } = scene.load;
  scene.load.setPath('');
  if (!scene.textures.exists(STORM)) scene.load.image(STORM, '/assets/beast/storm.webp');
  if (stage !== 'storm' && !scene.textures.exists(beastKey(stage)))
    scene.load.image(beastKey(stage), beastArt(KINDS[stage].pose));
  scene.load.setPath(path);
}

const smooth = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

export class CastleOmen {
  private readonly root: Phaser.GameObjects.Container;
  private readonly back: Phaser.GameObjects.Graphics;
  private readonly front: Phaser.GameObjects.Graphics;
  private readonly strips: Phaser.GameObjects.Image[];
  private readonly beast: Phaser.GameObjects.Image;
  private plate: Phaser.GameObjects.Container;
  private readonly scale: number;
  private stage: OmenStage = 'storm';
  private since: number | null = null;
  private roared = false;

  constructor(
    private readonly scene: Phaser.Scene,
    world: Phaser.GameObjects.Layer,
    [x, y]: Pt,
    private readonly still: boolean,
  ) {
    prepare(['storm', 'sandPit', 'hitHeavy']);
    this.back = scene.add.graphics();
    this.front = scene.add.graphics();
    const art = scene.textures.get(STORM).getSourceImage();
    this.scale = STORM_H / art.height;
    // The column in slices from top to bottom, so every height can sway on its own.
    this.strips = Array.from({ length: STRIPS }, (_, i) => {
      const from = Math.floor((art.height * i) / STRIPS);
      const to = Math.floor((art.height * (i + 1)) / STRIPS);
      // A pixel more than its share: no seam between two that lean apart.
      return scene.add
        .image(0, 24, STORM)
        .setOrigin(0.47, 1)
        .setScale(this.scale)
        .setCrop(0, from, art.width, to - from + 1);
    });
    this.beast = scene.add.image(0, 0, STORM).setOrigin(0.5, 1).setVisible(false);
    this.plate = scene.add.container(0, 72).setVisible(false);
    this.root = scene.add
      .container(x, y, [this.back, ...this.strips, this.beast, this.front, this.plate])
      .setDepth(3900);
    world.add(this.root);
  }

  /** Who it is, and the name under it. */
  private bring(kind: BeastKind) {
    const { scene, plate } = this;
    this.beast.setTexture(beastKey(kind)).setCrop();
    plate.removeAll(true);
    const name = kitText(scene, 0, 0, KINDS[kind].name, {
      size: 17,
      bold: true,
      color: '#ffe9b0',
      align: 'center',
    }).setOrigin(0.5);
    const w = name.width + 30;
    const board = scene.add.graphics();
    board.fillStyle(0x3a120c, 0.95).fillRoundedRect(-w / 2, -16, w, 32, 10);
    board.lineStyle(2.5, 0xe0503a, 1).strokeRoundedRect(-w / 2, -16, w, 32, 10);
    plate.add([board, name]);
  }

  /** Whether a point of the world is on the column or on her. */
  contains(x: number, y: number): boolean {
    const [dx, dy] = [Math.abs(x - this.root.x), y - this.root.y];
    return this.stage === 'storm' ? dx < 55 && dy > -230 && dy < 40 : dx < 92 && dy > -160 && dy < 90;
  }

  show(stage: OmenStage) {
    this.stage = stage;
    if (stage !== 'storm') this.bring(stage);
    this.since = null;
    this.roared = false;
    if (this.still) this.pose(0, LOUD_MS);
    else play(stage === 'scorpion' ? 'sandPit' : 'storm');
  }

  /** Moves it on; true while it should be drawn at full pace. */
  tick(time: number): boolean {
    this.since ??= time;
    const age = time - this.since;
    this.pose(time, age);
    if (this.stage !== 'storm' && !this.roared && age > RISE_MS * 0.45) {
      this.roared = true;
      play(this.stage === 'rukh' ? 'beastRoar' : 'hitHeavy');
      this.scene.cameras.main.shake(700, 0.006);
    }
    return age < LOUD_MS;
  }

  private pose(time: number, age: number) {
    const here = this.stage !== 'storm';
    // The storm grows out of nothing; when she comes it swells once and falls apart.
    const grown = here ? 1 + 0.22 * Math.sin(smooth(age / RISE_MS) * Math.PI) : smooth(age / 1800);
    const veil = here ? 1 - smooth((age - RISE_MS * 0.35) / (RISE_MS * 0.6)) : smooth(age / 900);
    this.strips.forEach((s, i) => {
      const high = 1 - i / (STRIPS - 1);
      const turn = time / 330 + i * 0.72;
      s.setVisible(veil > 0.01)
        .setAlpha(veil * 0.94)
        .setScale(this.scale * grown * (1 + Math.sin(turn * 0.7) * 0.035), this.scale * grown)
        .setX(Math.sin(turn) * (1.5 + high * 7) + Math.sin(time / 1400) * high * 12);
    });
    this.dust(time, grown, here ? 0.35 + veil * 0.65 : veil);

    const up = here ? smooth((age - RISE_MS * 0.3) / (RISE_MS * 0.6)) : 0;
    this.beast.setVisible(up > 0);
    if (up > 0 && this.stage === 'rukh') this.descend(time, up);
    else if (up > 0) this.emerge(time, up);
    this.plate.setVisible(up >= 1).setAlpha(smooth((age - RISE_MS) / 400));
  }

  /** The scorpion: up out of the sand. */
  private emerge(time: number, up: number) {
    const { height, width } = this.beast;
    const breath = Math.sin(time / 620) * 0.012;
    const size = BEAST_H / height;
    // Only what has come out of the sand is shown.
    this.beast
      .setScale(size, size * (1 + breath))
      .setCrop(0, 0, width, height * up)
      .setPosition(up < 1 ? Math.sin(time / 28) * 2 : 0, 58 + (1 - up) * BEAST_H);
    if (up < 1) {
      // Sand heaped up where she breaks through.
      const heap = Math.sin(Math.min(1, up * 1.15) * Math.PI) ** 0.5 || 0;
      for (let k = 0; k < 26; k++) {
        const side = (k / 25) * 2 - 1;
        const beat = Math.sin(time / 70 + k * 1.9);
        const r = (15 + (k % 4) * 5 + beat * 3) * heap;
        this.front
          .fillStyle(k % 2 ? 0xe6bc78 : 0xcf9c57, 0.95)
          .fillEllipse(side * 98, 62 + (k % 3) * 5 - (1 - side * side) * 7, r * 2.1, r * 1.2);
      }
    }
  }
  /** The rukh: out of the sky, then it hangs over the castle on its wings; its shadow is on the sand. */
  private descend(time: number, up: number) {
    const { beast, back } = this;
    const beat = Math.sin(time / 420);
    const size = BEAST_H / beast.height;
    const high = (1 - up) * FALLS + HANGS + up * beat * 5;
    beast
      .setScale(
        size * (1.35 - 0.35 * up) * (1 - beat * 0.018),
        size * (1.35 - 0.35 * up) * (1 + beat * 0.018),
      )
      .setAlpha(Math.min(1, up * 2.5))
      .setPosition(Math.sin(time / 1300) * 4, 58 - high);
    back.fillStyle(0x4a2410, 0.3 * up).fillEllipse(0, 50, 150 - high * 0.22, 40 - high * 0.06);
  }

  /** Sand going round the foot, behind the column and in front of it. */
  private dust(time: number, grown: number, alpha: number) {
    this.back.clear();
    this.front.clear();
    this.back.fillStyle(0x5b3a1c, 0.16 * alpha).fillEllipse(0, 26, 210 * grown, 74 * grown);
    for (let k = 0; k < 34; k++) {
      const lift = (k % 7) / 7;
      const a = time / (520 + (k % 5) * 130) + k * 2.4;
      const reach = (46 + (k % 6) * 13 + lift * 22) * grown;
      const g = Math.sin(a) > 0 ? this.front : this.back;
      const x = Math.cos(a) * reach;
      const y = 26 + Math.sin(a) * reach * 0.34 - lift * 92 * grown;
      const r = 1.4 + (k % 4) * 0.9;
      const color = k % 3 ? 0xe9bd74 : 0xb98343;
      g.fillStyle(color, (0.8 - lift * 0.35) * alpha).fillEllipse(x, y, r * 3.4, r * 1.3);
    }
  }

  destroy() {
    this.root.destroy();
  }
}
