/* eslint-disable @typescript-eslint/no-non-null-assertion -- squads are looked up by their own number. */
/** The men of every squad: six figures that keep their rank, close in on the men they fight, and fall one by one. */
import Phaser from 'phaser';
import {
  facingOf,
  FEET,
  SOLDIER_FRAMES,
  soldierFrame,
  soldierFrameId,
  soldierTexture,
  type SoldierClip,
} from '../replayV6/soldierArt.ts';
import { RANKS_ATLAS_NAME } from '../replayV6/ranksCanvas.ts';
import { alive, FULL, POWER, type Battle, type Kind, type Squad } from './engine.ts';

const CELL: Record<Kind, number> = {
  shieldbearer: 42,
  swordsman: 42,
  halberdier: 42,
  cavalry: 52,
  archer: 40,
  hakim: 40,
  sapper: 40,
};

interface Man {
  readonly image: Phaser.GameObjects.Image;
  readonly n: number;
  x: number;
  y: number;
  angle: number;
  /** When it fell; null while it stands. */
  fell: number | null;
  readonly offset: number;
}
/** The dead who got up are only so many of the squad they were. */
const share = (s: Squad): number => (s.ghost ? POWER.reaper[s.mine ? 'attack' : 'defence'] : 1);
/** Six figures stand for a full squad, fewer or more for others. */
const figures = (s: Squad): number => Phaser.Math.Clamp(Math.round(((s.men * share(s)) / FULL) * 6), 1, 8);
const standingOf = (s: Squad): number =>
  s.hp <= 0 ? 0 : Math.max(1, Math.ceil((s.hp / (s.max * share(s))) * figures(s) - 0.02));
export type ToPixels = (x: number, y: number) => { x: number; y: number };

export class Army {
  private readonly men = new Map<number, Man[]>();
  /** Where every squad is drawn now. */
  readonly at = new Map<number, { x: number; y: number }>();
  private was = new Map<number, { x: number; y: number }>();
  readonly bars: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
    private readonly battle: Battle,
    private readonly px: ToPixels,
  ) {
    this.bars = scene.add.graphics();
    this.enlist();
  }

  /** Figures for the squads that came since the last time. */
  enlist(): void {
    const { scene, battle, px, box } = this;
    for (const s of battle.squads) {
      if (this.men.has(s.id)) continue;
      const key = soldierTexture(scene, RANKS_ATLAS_NAME[s.kind], s.mine);
      const at = px(s.x, s.y);
      this.at.set(s.id, at);
      this.was.set(s.id, { x: s.x, y: s.y });
      const men: Man[] = [];
      for (let n = 0; n < figures(s); n++) {
        const image = scene.make.image({}, false);
        if (key) image.setTexture(key);
        image.setOrigin(0.5, FEET);
        if (s.ghost) image.setTint(0x8fe3b0);
        box.add(image);
        const slot = this.slot(s, n, at);
        men.push({
          image,
          n,
          ...slot,
          angle: s.mine ? 0 : 180,
          fell: null,
          offset: ((n * 7 + s.id * 3) % 10) / 10,
        });
      }
      this.men.set(s.id, men);
    }
  }

  destroy(): void {
    for (const men of this.men.values()) for (const m of men) m.image.destroy();
    this.bars.destroy();
  }

  /** Remember where all stand before a step, so the frames between two steps are smooth. */
  remember(): void {
    for (const s of this.battle.squads) this.was.set(s.id, { x: s.x, y: s.y });
  }

  private slot(s: Squad, n: number, at: { x: number; y: number }): { x: number; y: number } {
    const wide = s.kind === 'cavalry' ? 22 : 18;
    const row = Math.floor(n / 3);
    const col = (n % 3) - 1;
    const back = s.mine ? 1 : -1;
    return { x: at.x + col * wide + (row % 2 ? 7 : -4), y: at.y + (row * 14 - 4) * back + ((n * 5) % 3) };
  }

  draw(part: number, now: number, dt: number): void {
    const b = this.battle;
    for (const s of b.squads) {
      const was = this.was.get(s.id)!;
      this.at.set(s.id, this.px(was.x + (s.x - was.x) * part, was.y + (s.y - was.y) * part));
    }
    this.bars.clear();
    for (const s of b.squads) {
      const men = this.men.get(s.id)!;
      const at = this.at.get(s.id)!;
      const left = standingOf(s);
      const foe = s.target === null ? null : b.squads[s.target]!;
      const foeAt = foe ? this.at.get(foe.id)! : null;
      const close = s.state === 'fight' && foeAt !== null;
      let standing = men.filter((m) => m.fell === null);
      while (standing.length > left) {
        // The front rank falls first.
        standing[(standing.length * 3 + s.id) % Math.min(3, standing.length)]!.fell = now;
        standing = men.filter((m) => m.fell === null);
      }
      for (const m of men) {
        const cell = CELL[s.kind];
        if (m.fell !== null) {
          const gone = now - m.fell;
          m.image
            .setAlpha(Phaser.Math.Clamp(1 - (gone - 2600) / 1200, 0, 0.85))
            .setTint(0xb8a898)
            .setFrame(
              soldierFrameId(
                facingOf(m.angle).dir,
                'fall',
                Math.min(SOLDIER_FRAMES.fall - 1, Math.floor(gone / 70)),
              ),
            );
          continue;
        }
        const goal = this.slot(s, m.n, at);
        if (close && foeAt) {
          // Ranks mix a little where they meet.
          goal.x += (foeAt.x - at.x) * 0.16;
          goal.y += (foeAt.y - at.y) * (m.n < 3 ? 0.17 : 0.1);
        }
        const dx = goal.x - m.x;
        const dy = goal.y - m.y;
        const d = Math.hypot(dx, dy);
        const fast = s.kind === 'cavalry' && s.state === 'walk';
        const reach = Math.min(d, (Math.max(30, d * (fast ? 14 : 5)) * dt) / 1000);
        if (d > 0.01) {
          m.x += (dx / d) * reach;
          m.y += (dy / d) * reach;
        }
        const pace = dt > 0 ? (reach / dt) * 1000 : 0;
        const walking = d > 2.5 && pace > 7 && (s.state === 'walk' || fast || d > 9);
        let want = s.mine ? 0 : 180;
        if (walking) want = Phaser.Math.RadToDeg(Math.atan2(dx, -dy));
        else if (foeAt && foe && s.state !== 'heal')
          want = Phaser.Math.RadToDeg(Math.atan2(foeAt.x - m.x, -(foeAt.y - m.y)));
        m.angle += Phaser.Math.Angle.WrapDegrees(want - m.angle) * Math.min(1, dt / 90);
        const swing = (now / 900 + m.offset) % 1;
        const works = s.state === 'fight' || s.state === 'shoot' || s.state === 'heal';
        const dazed = s.dazed > b.t;
        const clip: SoldierClip = walking
          ? 'walk'
          : dazed
            ? 'hit'
            : works && swing < 0.62
              ? 'attack'
              : 'idle';
        const frame = soldierFrame(clip, SOLDIER_FRAMES[clip], {
          timeMs: now,
          phase: clip === 'hit' ? 0.5 + 0.3 * Math.sin(now / 90 + m.n) : swing / 0.62,
          offset: m.offset,
          gallop: fast,
        });
        const { dir, flip } = facingOf(m.angle);
        m.image
          .setFrame(soldierFrameId(dir, clip, frame))
          .setFlipX(flip)
          .setPosition(m.x, m.y)
          .setDisplaySize(cell, cell)
          .setAlpha(s.ghost ? 0.8 : 1);
      }
      if (alive(s)) this.bar(s, at, now);
    }
    this.box.sort('y');
  }

  private bar(s: Squad, at: { x: number; y: number }, now: number): void {
    const g = this.bars;
    const w = 34;
    const y = at.y + (s.mine ? 22 : -48);
    g.fillStyle(0x1b0e06, 0.8).fillRoundedRect(at.x - w / 2 - 2, y - 2, w + 4, 8, 4);
    const k = Math.max(0, s.hp / s.max);
    g.fillStyle(s.ghost && s.mine ? 0x8fe3b0 : s.mine ? 0x35d0bd : 0xef5a43, 1).fillRoundedRect(
      at.x - w / 2,
      y,
      Math.max(3, w * k),
      4,
      2,
    );
    if (s.dazed > this.battle.t)
      for (let k2 = 0; k2 < 3; k2++) {
        const a = now / 260 + (k2 * Math.PI * 2) / 3;
        g.fillStyle(0xffe27a, 1).fillCircle(at.x + Math.cos(a) * 17, at.y - 44 + Math.sin(a) * 5, 3);
      }
  }
}
