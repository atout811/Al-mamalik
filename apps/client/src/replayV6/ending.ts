/**
 * The end of a battle. The beaten run off, the winners raise their weapons round their flag, and the
 * result card opens with the losses counting up. Everything is read from the finished battle; nothing here decides it.
 */
import Phaser from 'phaser';
import type { CombatRanksLog } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { markDirty } from '../ui/gameLife.ts';
import { COLORS, kitBanner, kitText, Patch, setKitText, shade, WORLD } from '../ui/kit/index.ts';
import { RANKS_ATLAS_NAME } from './ranksCanvas.ts';
import { soldierFrameId, soldierTexture } from './soldierArt.ts';
import type { LossRow, ResultCardV6 } from './resultV6.ts';

/** Milliseconds after the last blow. */
export const ENDING = { flagAt: 850, flagFall: 240, cheerAt: 500, cardAt: 3200, stillCardAt: 600 } as const;
const HOP_MS = 620;
const FX = 'ranks-fx-painted';

type Side = 'attacker' | 'defender';
export interface Stander {
  readonly side: Side;
  readonly n: number;
  readonly x: number;
  readonly y: number;
}

/** Where the flag goes: beside the winners who still stand, on the side with more room. */
export function flagSpot(squads: readonly Stander[], winner: Side): { x: number; y: number; midX: number } {
  const own = squads.filter((s) => s.side === winner && s.n > 0 && s.y > 20 && s.y < 500);
  if (!own.length) return { x: 200, y: 270, midX: 200 };
  const total = own.reduce((n, s) => n + s.n, 0);
  const cx = own.reduce((v, s) => v + s.x * s.n, 0) / total;
  const y = own.reduce((v, s) => v + s.y * s.n, 0) / total;
  const right = Math.max(...own.map((s) => s.x)) + 44;
  const left = Math.min(...own.map((s) => s.x)) - 44;
  const x = cx < 200 ? right : left;
  return { x: Phaser.Math.Clamp(x, 40, 360), midX: (x + cx) / 2, y: Phaser.Math.Clamp(y, 110, 440) };
}

/** A beaten soldier's run: how far he has got, and how much of him still shows. */
export function flight(endT: number, seed: number): { far: number; alpha: number } {
  const t = Math.max(0, endT - 120 - seed * 260) / 1000;
  return { far: 74 * t + 16 * t * t, alpha: Phaser.Math.Clamp(1.75 - t * 0.72, 0, 1) };
}

/** A winner's cheer: how high he is, and whether his weapon is up. */
export function cheer(endT: number, seed: number): { up: number; armed: boolean; facing: boolean } {
  const t = endT - ENDING.cheerAt - seed * 420;
  if (t < 0) return { up: 0, armed: false, facing: false };
  const p = (t / HOP_MS) % 1;
  // A crouch between hops: in the air for 60% of the time.
  const air = p < 0.6 ? Math.sin((p / 0.6) * Math.PI) : 0;
  return { up: air * 6, armed: p < 0.72, facing: true };
}

/** The winners' flag: falls in from above, lands in dust, then waves. */
export class EndFlag {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly dust: Phaser.GameObjects.Image[] = [];
  constructor(
    scene: Phaser.Scene,
    add: (o: Phaser.GameObjects.GameObject) => void,
    private readonly ox: number,
    private readonly at: { x: number; y: number },
    private readonly color: number,
  ) {
    this.g = scene.add
      .graphics()
      .setPosition(ox + at.x, at.y)
      .setDepth(2 + Math.round(at.y) / 1000 + 0.0006);
    add(this.g);
    if (scene.textures.exists(FX))
      for (let i = 0; i < 2; i++) {
        const d = scene.add
          .image(0, 0, FX, 'dust')
          .setOrigin(0.5, 0.8)
          .setFlipX(i === 1)
          .setVisible(false);
        d.setDepth(2 + Math.round(at.y + 4) / 1000 + 0.0007);
        add(d);
        this.dust.push(d);
      }
  }

  destroy() {
    this.g.destroy();
    for (const d of this.dust) d.destroy();
  }

  /** Returns how strongly the ground shakes. */
  draw(endT: number, still: boolean): number {
    const g = this.g.clear();
    const t = still ? 9999 : endT - ENDING.flagAt;
    if (t < 0) return 0;
    const fall = Math.min(1, t / ENDING.flagFall);
    const drop = (1 - fall * fall) * -190;
    const since = t - ENDING.flagFall;
    // The pole shivers once after it bites the ground.
    const lean = since > 0 && since < 500 ? Math.sin(since / 38) * 0.07 * (1 - since / 500) : 0;
    g.setRotation(lean);
    g.fillStyle(0x1e150e, 0.3 * fall).fillEllipse(3, 1, 26 * fall, 8 * fall);
    const top = drop - 66;
    g.fillStyle(WORLD.ink, 1).fillRoundedRect(-3, top, 6, 68, 3);
    g.fillStyle(0xb98044, 1).fillRect(-1.4, top + 2, 2.8, 64);
    g.fillStyle(WORLD.ink, 1).fillCircle(0, top, 4.6);
    g.fillStyle(0xf2c14e, 1).fillCircle(0, top, 3.2);
    const clock = still ? 0 : endT / 150;
    // The cloth streams up while it falls, then settles into a wave.
    const stream = since < 0 ? -16 : -16 * Math.exp(-since / 130);
    const cut = 9;
    const wave = (k: number) => Math.sin(clock - k * 3.4) * 3.4 * k + stream * k * k;
    const upper: Phaser.Math.Vector2[] = [];
    const lower: Phaser.Math.Vector2[] = [];
    for (let i = 0; i <= cut; i++) {
      const k = i / cut;
      upper.push(new Phaser.Math.Vector2(2 + 46 * k, top + 5 + wave(k)));
      lower.push(new Phaser.Math.Vector2(2 + 46 * k, top + 33 + wave(k)));
    }
    const tail = new Phaser.Math.Vector2(38, top + 19 + wave(0.8));
    const cloth = [...upper, tail, ...lower.reverse()];
    g.fillStyle(this.color, 1).fillPoints(cloth, true);
    for (let i = 0; i < cut; i++) {
      const k = i / cut;
      const slope = wave(k + 1 / cut) - wave(k);
      const tone = Phaser.Math.Clamp(Math.abs(slope) * 0.16, 0, 0.28);
      if (i === cut - 1) continue;
      const x = 2 + 46 * k;
      g.fillStyle(slope > 0 ? 0xffffff : WORLD.ink, tone).fillRect(x, top + 6 + wave(k), 46 / cut, 26);
    }
    g.lineStyle(2.4, WORLD.ink, 1).strokePoints(cloth, true, true);
    g.fillStyle(0xf2c14e, 1).fillCircle(18, top + 19 + wave(0.35), 5);
    g.fillStyle(shade(this.color, -0.3), 1).fillCircle(18, top + 19 + wave(0.35), 2.2);
    this.dust.forEach((d, i) => {
      const age = since / 520;
      d.setVisible(since > 0 && age < 1);
      if (since <= 0 || age >= 1) return;
      const out = 1 - (1 - age) * (1 - age);
      d.setPosition(this.ox + this.at.x + (i ? 1 : -1) * (8 + out * 20), this.at.y + 5)
        .setDisplaySize(26 + out * 26, 26 + out * 20)
        .setAlpha(0.9 * (1 - age));
    });
    return since > 0 && since < 230 ? 2.6 * (1 - since / 230) : 0;
  }
}

export interface EndCardButton {
  readonly label: string;
  readonly fill: number;
  readonly onTap: () => void;
}

/** The result card. It opens, the losses count up, the reasons follow; the buttons work from the start. */
export function endCard(
  scene: Phaser.Scene,
  root: Phaser.GameObjects.Container,
  o: {
    readonly w: number;
    readonly h: number;
    readonly card: ResultCardV6;
    readonly log: CombatRanksLog;
    readonly mine: Side;
    readonly still: boolean;
    /** Drawn as the game's own brass sheet instead of plain paper. */
    readonly sheet?: boolean;
    readonly buttons: readonly EndCardButton[];
    readonly addButton: (
      x: number,
      y: number,
      w: number,
      b: EndCardButton,
      into: Phaser.GameObjects.Container,
    ) => void;
  },
): void {
  const { card, log, still } = o;
  const pw = Math.min(360, o.w - 24);
  const effects = [...card.effectLines, ...card.objectiveLines].slice(0, 4);
  const reasons = card.whyLines.slice(0, 4);
  const lines = 1 + effects.length + (reasons.length ? 1 + reasons.length : 0);
  const ph = Math.min(258 + lines * 21 + 86, o.h - 44);
  const finish: (() => void)[] = [];
  let finished = false;
  const tween = (c: Phaser.Types.Tweens.TweenBuilderConfig) => {
    if (still || finished) return;
    const t = scene.tweens.add(c);
    finish.push(() => {
      if (t.isDestroyed()) return;
      t.remove();
      const target = c.targets as Record<string, unknown>;
      const last = c as unknown as Record<string, unknown>;
      if (c.yoyo) target.scale = 1;
      else
        for (const key of ['alpha', 'y', 'scaleX', 'scaleY'])
          if (last[key] !== undefined) target[key] = last[key];
      c.onComplete?.call(t, t, c.targets as never);
    });
  };
  const dim = scene.add.rectangle(o.w / 2, o.h / 2, o.w, o.h, 0x0e0a06, 0.66).setInteractive();
  root.add(dim);
  // A tap outside the buttons finishes the show at once.
  dim.on('pointerup', () => {
    if (finished) return;
    finished = true;
    for (const end of finish) end();
    markDirty(scene.game);
  });
  if (!still) dim.setAlpha(0);
  tween({ targets: dim, alpha: 1, duration: 200 });

  const box = scene.add.container(o.w / 2, o.h / 2 + 10);
  root.add(box);
  const top = -ph / 2;
  const paper = scene.add.graphics();
  if (o.sheet) box.add(new Patch(scene, 'banner', -pw / 2 - 6, top - 6, pw + 12, ph + 12, 0.5));
  else {
    paper.fillStyle(WORLD.ink, 0.35).fillRoundedRect(-pw / 2 + 3, top + 6, pw, ph, 16);
    paper.fillStyle(WORLD.paper, 1).lineStyle(3, WORLD.ink, 1);
    paper.fillRoundedRect(-pw / 2, top, pw, ph, 16).strokeRoundedRect(-pw / 2, top, pw, ph, 16);
    paper.lineStyle(1.5, 0xc9982f, 0.8).strokeRoundedRect(-pw / 2 + 6, top + 6, pw - 12, ph - 12, 11);
  }
  box.add(paper);
  if (!still) paper.setScale(1, 0.06);
  tween({ targets: paper, scaleY: 1, duration: 300, ease: 'Back.easeOut', easeParams: [1.1] });

  const ribbon = kitBanner(
    scene,
    0,
    top + 6,
    Math.min(pw - 20, 320),
    card.headline,
    card.tone === 'bad' ? 'red' : 'blue',
    28,
  );
  box.add(ribbon);
  if (!still) ribbon.setScale(0.3, 0.7).setAlpha(0);
  tween({ targets: ribbon, scaleX: 1, scaleY: 1, alpha: 1, delay: 160, duration: 300, ease: 'Back.easeOut' });

  /** Things that rise into place, one after the other. */
  const rise = <T extends Phaser.GameObjects.Text | Phaser.GameObjects.Container>(
    obj: T,
    delay: number,
  ): T => {
    box.add(obj);
    if (still) return obj;
    const y = obj.y;
    obj.setAlpha(0).setY(y + 8);
    tween({ targets: obj, alpha: 1, y, delay, duration: 200, ease: 'Cubic.easeOut' });
    return obj;
  };
  const centred = (text: string, x: number, y: number, size: number, color: string, bold = false) =>
    kitText(scene, x, y, text, { size, color, bold, align: 'center', width: pw - 28 }).setOrigin(0.5);
  rise(centred(`${card.terrainName} · ${card.detail}`, 0, top + 58, 12.5, COLORS.inkSoft), 330);

  const COUNT_AT = 480;
  const COUNT_MS = 900;
  const tally = (x: number, title: string, side: Side, colour: number) => {
    const { start, lost } = (side !== o.mine && card.foe) || log.summary[side];
    const w = pw / 2 - 34;
    rise(centred(title, x, top + 82, 13, COLORS.inkSoft, true), 380);
    const num = rise(centred(arDigits(still ? lost : 0), x, top + 108, 30, COLORS.ink, true), 380);
    rise(centred(`من ${arDigits(start)}`, x, top + 131, 12, COLORS.inkSoft), 380);
    const bar = scene.add.graphics();
    box.add(bar);
    const paint = (k: number) => {
      bar
        .clear()
        .fillStyle(WORLD.ink, 1)
        .fillRoundedRect(x - w / 2 - 2, top + 144, w + 4, 13, 6);
      const left = 1 - (lost / Math.max(1, start)) * k;
      bar.fillStyle(0x7a2018, 1).fillRoundedRect(x - w / 2, top + 146, w, 9, 4);
      // It empties towards the middle of the card, away from its owner's edge.
      if (left > 0.02) {
        const at = x > 0 ? x + w / 2 - w * left : x - w / 2;
        bar.fillStyle(colour, 1).fillRoundedRect(at, top + 146, w * left, 9, Math.min(4, (w * left) / 2));
      }
    };
    paint(still ? 1 : 0);
    if (still) return;
    bar.setAlpha(0);
    tween({ targets: bar, alpha: 1, delay: 380, duration: 160 });
    let shown = 0;
    tween({
      targets: { k: 0 },
      k: 1,
      delay: COUNT_AT,
      duration: COUNT_MS,
      ease: 'Cubic.easeOut',
      onUpdate: (_t: Phaser.Tweens.Tween, target: { k: number }) => {
        const v = Math.round(lost * target.k);
        if (v !== shown) setKitText(num, arDigits((shown = v)));
        paint(target.k);
      },
      onComplete: () => {
        setKitText(num, arDigits(lost));
        paint(1);
        tween({ targets: num, scale: 1.18, duration: 90, yoyo: true });
      },
    });
  };
  const theirs: Side = o.mine === 'attacker' ? 'defender' : 'attacker';
  const colours = { attacker: 0x2a9d8f, defender: 0xc0463a } as const;
  tally(pw / 4 - 4, card.mine.title, o.mine, colours[o.mine]);
  tally(-pw / 4 + 4, card.theirs.title, theirs, colours[theirs]);

  // Who fell on my side: one small soldier per kind, with how many.
  const rows: readonly LossRow[] = card.mine.rows.slice(0, 7);
  if (rows.length) rise(centred('اللي وقعوا من جيشك', 0, top + 172, 12, COLORS.inkSoft), COUNT_AT);
  const step = Math.min(50, (pw - 28) / Math.max(1, rows.length));
  rows.forEach((r, i) => {
    const key = soldierTexture(scene, RANKS_ATLAS_NAME[r.unit], o.mine === 'attacker');
    const c = scene.add.container(((rows.length - 1) / 2 - i) * step, top + 204);
    if (key) c.add(scene.add.image(0, 0, key, soldierFrameId('s', 'idle', 0)).setDisplaySize(44, 44));
    c.add(centred(arDigits(r.lost), 0, 29, 13, COLORS.bad, true));
    rise(c, COUNT_AT + (i * COUNT_MS) / Math.max(1, rows.length));
  });

  let y = top + 258;
  let at = COUNT_AT + COUNT_MS - 120;
  const bottom = top + ph - 74;
  const line = (text: string, size: number, color: string, bold = false) => {
    if (y > bottom) return;
    const t = centred(text, 0, y, size, color, bold);
    rise(t, at);
    at += 70;
    y += 21;
  };
  const back = card.mine.routedSurvivors;
  line(
    `باقي معاك ${arDigits(card.mine.survivors)}` + (back ? `، منهم ${arDigits(back)} هربوا ورجعوا` : ''),
    13,
    COLORS.ink,
    true,
  );
  for (const t of effects) line(t, 12.5, COLORS.ink);
  if (reasons.length) {
    y += 6;
    line(card.whyTitle ?? (card.tone === 'bad' ? 'ليه خسرت؟' : 'ليه المعركة اتحسمت؟'), 13, '#7a4b12', true);
    for (const t of reasons) line(`• ${t}`, 12, COLORS.ink);
  }

  const foot = scene.add.container(0, 0);
  const bw = Math.floor((pw - 32 - (o.buttons.length - 1) * 8) / o.buttons.length);
  o.buttons.forEach((b, i) => o.addButton(-pw / 2 + 16 + bw / 2 + i * (bw + 8), top + ph - 40, bw, b, foot));
  rise(foot, 330);
}
