/**
 * The beast at the end of the dome's path: the scorpion fight with a shell that closes over the limb he struck last. The
 * rules it adds are the shared package's (`battle/corridor/dome.ts`).
 */
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayBeast, type HerBlow } from '../corridor/WayBeast.ts';
import {
  outcome,
  targets,
  type Blow,
  type Grade,
  type Limb,
  type Squad,
  type Struck,
} from '../turns/duel.ts';
import type { Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { Bubble, makeShells, TEAL, type Foot } from './bubble.ts';
import { coverMen, settle, sheltered, shift, wake, type Shell } from './dome.ts';
import { DOME_LOOK } from './look.ts';
import { BEAST, SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const PALE = '#c9fff7';
const SURE: readonly Grade[] = ['perfect', 'perfect', 'perfect'];

/** How large the shell over each limb is, and the one over all of her: its foot under `home`. For another body, here. */
const ORB: Record<Limb, number> = { tail: 104, claws: 96, belly: 112 };
const ALL = { foot: 126, w: 316, h: 316 } as const;

export class DomeBeast extends WayBeast<Shell> {
  protected override readonly strict = true;
  protected override readonly late = 0xb9cbe6;
  /** Over one limb, over all of her, and over his men. */
  private orb!: Bubble;
  private whole!: Bubble;
  private mine!: Bubble;
  /** What is on the screen: the rules are ahead of it by a leap. */
  private seen: { at: Limb | null; shut: boolean } = { at: null, shut: false };
  private lively = false;
  /** So many of his were thrown down by a blow that rang. */
  private rang: number | null = null;

  constructor() {
    super(DOME_LOOK);
  }
  private get shell(): Shell {
    return this.bout.x;
  }
  override create(): void {
    makeShells(this);
    this.lively = false;
    super.create();
    const { fx, clock } = this;
    this.orb = new Bubble(this, fx, clock, TEAL, true);
    this.whole = new Bubble(this, fx, clock, TEAL);
    this.mine = new Bubble(this, fx, clock, TEAL);
  }
  protected override recalled(): void {
    this.show_();
    this.lively = true;
    prepare(['brace', 'clash', 'breach', 'stakes', 'burst']);
  }
  private show_(): void {
    this.seen = { at: this.shell.at, shut: this.shell.shut > 0 };
  }

  /* ------------------------------------------------------------ frames */

  /** Where the shell of a limb hangs: wherever the rig says that limb is. */
  private shellOf(limb: Limb): Foot {
    const at = this.rig.limbAt(limb);
    return { x: at.x, y: at.y, w: ORB[limb], h: ORB[limb] };
  }
  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (!this.mine) return;
    const { rig, seen } = this;
    const up = this.lively && rig.up > 0.8;
    this.orb.hold(up && seen.at && !rig.lost.has(seen.at) ? this.shellOf(seen.at) : null);
    this.whole.hold(up && seen.shut ? this.all() : null);
    const own = this.lively && !!this.duel.domed;
    this.mine.hold(own ? this.ours() : null);
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    for (const b of [this.orb, this.whole, this.mine]) b.step(dt);
  }
  /** Over the whole of his army. */
  private ours(): Foot {
    return { x: WIDTH / 2, y: this.front + 124, w: WIDTH - 6, h: 222 };
  }
  private all(): Foot {
    return { x: this.home.x, y: this.home.y + ALL.foot, w: ALL.w, h: ALL.h };
  }

  /** Every limb can be struck: what it will strike with is red, what hangs loose is gold, the rest are pale. */
  protected override drawMarks(): void {
    const g = this.marks.clear();
    const { raised, open } = this.tags;
    raised.setVisible(false);
    open.setVisible(false);
    if (!this.marking) return;
    const now = performance.now();
    const beat = 0.5 + 0.5 * Math.sin(now / 180);
    for (const limb of targets(this.duel)) {
      const at = this.onGlass(this.rig.limbAt(limb));
      const isOpen = limb === this.duel.open;
      const isUp = limb === this.duel.raised;
      const color = isOpen ? 0xffd257 : isUp ? 0xff5a3a : 0xf4ead8;
      const r = 34;
      const x = near(at.x, r + 6);
      if (isOpen || isUp) g.fillStyle(color, 0.12 + 0.12 * beat).fillCircle(x, at.y, r + beat * 3);
      if (limb === this.target)
        for (const [wide, tone] of [
          [9, 0x2a1206],
          [5, 0xffffff],
        ] as const) {
          g.lineStyle(wide, tone, wide > 5 ? 0.8 : 1);
          for (let k = 0; k < 4; k++) {
            const a = now / 1300 + (k * Math.PI) / 2;
            g.beginPath();
            g.arc(x, at.y, r, a - 0.5, a + 0.5).strokePath();
          }
        }
      else if (isOpen || isUp) g.lineStyle(3, color, 0.8).strokeCircle(x, at.y, r);
      else if (!sheltered(this.shell, limb)) {
        g.lineStyle(6, 0x2a1206, 0.6).strokeCircle(x, at.y, r - 6);
        g.lineStyle(3, color, 0.9).strokeCircle(x, at.y, r - 6);
      }
      if (!isOpen && !isUp) continue;
      const text = isOpen ? open : raised;
      const y = at.y - r - 17 < 82 ? at.y + r + 17 : at.y - r - 17;
      const half = isOpen ? 34 : 45;
      const mid = near(x, half + 6);
      g.fillStyle(0x2a1206, 0.9).fillRoundedRect(mid - half - 2, y - 15, half * 2 + 4, 30, 11);
      g.fillStyle(isOpen ? 0xffd257 : 0xb8301f, 1).fillRoundedRect(mid - half, y - 13, half * 2, 26, 9);
      text.setPosition(mid, y).setVisible(true);
    }
  }

  /* ------------------------------------------------------------- turns */

  protected override dawned(): void {
    const { duel, shell, bout } = this;
    const was = shell.shut;
    if (!outcome(duel)) wake(duel, shell, bout.rng);
    this.show_();
    if (shell.shut > was) this.hides();
  }
  protected override shown_(): void {
    this.rang = null;
  }

  protected override blow(squad: Squad, limb: Limb | null, grades: readonly Grade[]): Struck {
    const on = squad !== 'balsam' && sheltered(this.shell, limb);
    const before = this.duel.men[squad];
    const hit = super.blow(squad, limb, grades);
    this.rang = on ? before - this.duel.men[squad] - hit.swatted : null;
    this.ringer = squad;
    return hit;
  }
  private ringer: Squad = 'sanad';
  /** On a dome there is no number: it rings, and throws them back. */
  override async hurt(damage: number, grade: Grade, word?: string | null, at?: Point): Promise<void> {
    const { rang: back } = this;
    if (back === null) return super.hurt(damage, grade, word, at);
    this.landed = null;
    const p = at ?? this.mark();
    const { fx, men, clock, ringer } = this;
    if (this.seen.shut) this.whole.ring(p);
    else this.orb.ring(p);
    play('brace');
    play('clash');
    this.boom(14, 110, 0.22, TEAL);
    fx.word(near(p.x, 130), p.y - 54, SAYS.rang, PALE, 34, 1300);
    await clock.wait(260);
    if (back > 0) {
      men.fell(ringer, back, { x: p.x, y: this.front - 20 }, 1);
      men.shove({ x: p.x, y: this.front - 20 }, 130, 16);
      fx.word(near(p.x + 60, 40), this.front - 30, `-${arDigits(back)}`, BAD, 34, 1100);
    }
    await clock.wait(560);
  }

  /** The shell leaps to the limb he struck; had she meant to strike with that one, she lifts the one that is free. */
  protected override async after(o: HerBlow | null): Promise<void> {
    if (!o) return;
    const { duel, shell, bout, fx, clock, home } = this;
    const shut = this.seen.shut;
    const s = shift(duel, shell, o.limb, bout.rng);
    if (shut) {
      if (shell.shut > 0) return;
      this.seen = { at: null, shut: false };
      this.whole.burst();
      play('burst');
      play('breach');
      this.boom(20, 100, 0.35, TEAL);
      fx.word(WIDTH / 2, home.y + 130, SAYS.cracked, GOOD, 40, 1400);
      await clock.wait(700);
      return;
    }
    if (s.to !== s.from) {
      if (!s.to) this.orb.burst();
      if (s.to) {
        play('aimed');
        const leap = this.orb.leap(this.shellOf(s.to), 420);
        this.seen = { at: s.to, shut: false };
        await leap;
        play('stakes');
        play('brace');
        this.rig.jolt = 0.8;
        this.boom(9, 40);
      }
      this.seen = { at: s.to, shut: false };
    }
    if (!s.instead) return;
    fx.word(WIDTH / 2, home.y + 130, BEAST.instead[s.instead], BAD, 34, 1300);
    play('beastRoar');
    await this.stance(360);
    await clock.wait(350);
  }

  /** Her turn is over: whoever held her jammed the shell open; and once she rages she hides in it. */
  protected override async fallen(open: Limb | null): Promise<void> {
    const { duel, shell, bout, fx, clock, home } = this;
    const was = shell.shut;
    const { jammed } = settle(duel, shell, open, bout.rng);
    if (jammed) {
      this.whole.burst();
      play('burst');
      play('beastHurt');
      this.boom(20, 100, 0.35, TEAL);
      fx.word(WIDTH / 2, home.y + 164, BEAST.jammed, GOOD, 32, 1500);
    }
    this.show_();
    if (jammed) await clock.wait(600);
    if (shell.shut > was) {
      this.hides();
      await clock.wait(900);
    }
  }
  private hides(): void {
    const { fx, home } = this;
    this.orb.hold(null);
    void this.whole.rise(this.all());
    play('breach');
    play('beastRoar');
    this.boom(16, 60, 0.3, TEAL);
    fx.word(WIDTH / 2, home.y - 30, BEAST.hides, PALE, 38, 1500);
  }

  /* ------------------------------------------------------ his own dome */

  protected override async callIt(_limb: Limb | null): Promise<readonly Grade[]> {
    const { duel, fx, clock } = this;
    play('confirm');
    void this.look(WIDTH / 2, this.front, 1.08, 260);
    coverMen(duel);
    await this.mine.rise(this.ours());
    play('breach');
    play('brace');
    this.boom(12, 60, 0.25, TEAL);
    fx.word(WIDTH / 2, this.front - 66, SAYS.mine, PALE, 38, 1300);
    await clock.wait(700);
    await this.wide(260);
    return SURE;
  }

  /** Under his own dome her blow rings above their heads, however it was met. */
  protected override impact(blow: Blow, grade: Grade, at: Point, spread: number, early: boolean): void {
    if (!this.duel.domed) return super.impact(blow, grade, at, spread, early);
    this.met_.push(grade);
    this.suffer(blow, grade);
    this.mine.ring({ x: at.x, y: at.y - 40 });
    play('brace');
    play('clash');
    this.boom(10, 60, 0.2, TEAL);
    this.fx.word(near(at.x, 100), at.y - 86, SAYS.held, GOOD, 36, 900);
  }

  protected override async finish(): Promise<void> {
    this.seen = { at: null, shut: false };
    await super.finish();
  }
}
