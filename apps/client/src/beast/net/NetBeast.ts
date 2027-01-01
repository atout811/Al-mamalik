/**
 * The beast at the end of the net's path: one net is spun over a limb, another is thrown at his squads. The rules it adds
 * are the shared package's (`battle/corridor/net.ts`). Everything is placed by the rig's own points: another body only
 * has to tell where its limbs are.
 */
import { den } from '@mamalik/shared';
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { loadPowers, powerIcon } from '../../powers/words.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayBeast } from '../corridor/WayBeast.ts';
import { outcome, SQUADS, type Grade, type Limb, type Squad } from '../turns/duel.ts';
import { beats, type Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { NAMES } from '../turns/words.ts';
import { heap } from './heap.ts';
import { NET_LOOK } from './look.ts';
import { bind, sticks, stuck, type Webs } from './net.ts';
import { makeRopes, Nets, ROPE } from './ropes.ts';
import { BEAST, SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const PALE = '#fff0cf';

export class NetBeast extends WayBeast<Webs> {
  protected override readonly late = 0x8a6c62;
  private nets!: Nets;
  /** Where each caught squad sits. */
  private seats = new Map<Squad, Point>();
  private wrapped: Limb | null = null;
  /** The net that hangs over whoever she aims at, and its shade. */
  private aimed: readonly Phaser.GameObjects.Image[] = [];
  /** His turn has begun: what she is up to can be seen. */
  private open = false;
  private sitting: Partial<Record<Squad, number>> = {};
  private told: Limb | null = null;

  constructor() {
    super(NET_LOOK);
  }
  override preload(): void {
    super.preload();
    loadPowers(this);
  }
  override create(): void {
    makeRopes(this);
    this.seats = new Map();
    this.wrapped = this.told = null;
    this.open = false;
    this.sitting = {};
    super.create();
    this.nets = new Nets(this, this.fx, this.clock);
    const shade = new Phaser.GameObjects.Image(this, 0, 0, ROPE.spread).setTint(0x1c0c04).setVisible(false);
    const net = new Phaser.GameObjects.Image(this, 0, 0, ROPE.spread).setVisible(false);
    this.fx.low.add(shade);
    this.fx.box.add(net);
    this.aimed = [shade, net];
  }
  private get x_(): Webs {
    return this.bout.x;
  }
  protected override recalled(): void {
    prepare(['stakes', 'sandPit', 'burst', 'draw', 'breach']);
    for (const key of this.nets.keys()) this.nets.free(key, false);
    this.seats.clear();
    this.wrapped = this.told = null;
    this.open = true;
    this.sitting = { ...this.x_.held };
  }

  /* ------------------------------------------------------------ frames */

  private seatOf(s: Squad): Point {
    const known = this.seats.get(s);
    if (known) return known;
    const at = { x: WIDTH * (this.seats.size % 2 ? 0.72 : 0.28), y: this.front - 54 };
    this.seats.set(s, at);
    return at;
  }
  override update(time: number, delta: number): void {
    const on = !!this.bout && this.hud.alpha > 0.5;
    if (on) this.pin();
    super.update(time, delta);
    if (!this.nets) return;
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    if (on) this.follow();
    this.hover(on);
    this.nets.step(dt);
  }
  private pin(): void {
    for (const s of SQUADS) {
      if (!stuck(this.x_, s) || !this.seats.has(s)) continue;
      const at = this.seatOf(s);
      const mine = this.men.of(s);
      mine.forEach((m, i) => {
        if (m.flying) return;
        const p = heap(i, mine.length, at, 1);
        m.goal = null;
        m.x += (p.x - m.x) * 0.3;
        m.y += (p.y - m.y) * 0.3;
        if (m.clip !== 'kneel') this.men.play([m], 'kneel', 0);
      });
    }
  }
  /** The net on her is where the rules have it. */
  private follow(): void {
    const { nets, rig, duel } = this;
    const web = this.open && rig.up > 0.6 ? this.x_.web : null;
    if (web !== this.wrapped) {
      if (this.wrapped) nets.free('web');
      this.wrapped = web;
      const size = web === 'belly' ? 128 : 104;
      if (web)
        nets.over(
          'web',
          () => (web === 'belly' ? rig.chestAt() : rig.limbAt(web)),
          size,
          size * 0.94,
          false,
          true,
        );
    }
    for (const s of SQUADS) if (stuck(this.x_, s) && !nets.has(s)) this.wrap(s, true);
    if (nets.has('hers') && !duel.stopped) nets.free('hers');
  }
  private wrap(s: Squad, soon = false): void {
    const at = this.seatOf(s);
    const [w, h] = heap.size(this.men.of(s).length);
    this.nets.over(s, () => ({ x: at.x, y: at.y - 20 }), w, h, soon);
  }
  private middle(s: Squad): Point {
    const mine = this.men.of(s);
    const n = Math.max(1, mine.length);
    return { x: mine.reduce((k, m) => k + m.x, 0) / n, y: mine.reduce((k, m) => k + m.y, 0) / n };
  }
  /** It turns over their heads until it comes down. */
  private hover(on: boolean): void {
    const [shade, net] = this.aimed;
    const { aim } = on ? this.x_ : { aim: null };
    const seen = !!aim && this.marking && this.men.of(aim).length > 0;
    shade?.setVisible(seen);
    net?.setVisible(seen);
    if (!seen || !shade || !net) return;
    const { x, y } = this.middle(aim);
    const t = performance.now();
    const beat = Math.sin(t / 240);
    const [w] = heap.size(this.men.of(aim).length);
    shade
      .setPosition(x, y + 2)
      .setDisplaySize(w * (1.14 + 0.05 * beat), w * 0.5)
      .setAlpha(0.5 + 0.12 * beat);
    net
      .setPosition(x, y - 74 - beat * 5)
      .setDisplaySize(112, 69)
      .setRotation(Math.sin(t / 380) * 0.22);
  }

  /* ------------------------------------------------------------- turns */

  protected override why(s: Squad): string | null {
    const n = this.x_.held[s];
    return n ? `${SAYS.off} ${arDigits(n)}` : null;
  }
  protected override shown_(): void {
    const { fx, men, nets } = this;
    this.open = true;
    const { held, aim, web } = this.x_;
    const out = SQUADS.filter((s) => this.sitting[s] && !held[s]);
    for (const s of out) {
      nets.free(s);
      this.seats.delete(s);
      men.play(men.of(s), 'idle');
    }
    if (out.length) {
      fx.word(WIDTH / 2, this.front - 10, SAYS.free, '#8ffbea', 28, 1200);
      men.form(190);
    }
    this.sitting = { ...held };
    if (web && web !== this.told) fx.word(WIDTH / 2, this.home.y + 130, BEAST.spins, BAD, 26, 1500);
    this.told = web;
    if (!aim) return;
    play('draw');
    fx.word(WIDTH / 2, this.front + 34, BEAST.aims(NAMES[aim]), BAD, 28, 1700);
  }

  /** They stick to the net over her limb, or cut themselves out when nobody else is left. */
  protected override async waylaid(squad: Squad): Promise<boolean> {
    const { clock, men, fx, target } = this;
    const mine = men.of(squad);
    if (stuck(this.x_, squad)) {
      play('slash');
      men.play(mine, 'attack');
      await clock.wait(450);
      const at = this.seatOf(squad);
      this.blank(squad);
      this.nets.free(squad);
      this.seats.delete(squad);
      fx.word(near(at.x, 100), at.y - 70, SAYS.cut, GOOD, 36, 1200);
      await clock.wait(600);
      return true;
    }
    if (!sticks(this.x_, squad, target)) return false;
    await this.lower();
    const foot = this.foot();
    const at = { x: near(foot.x, 74), y: Math.min(foot.y + 40, this.front - 52) };
    mine.forEach(
      (m, i) => (m.goal = { ...heap(i, mine.length, at, 1), speed: squad === 'barq' ? 460 : 380 }),
    );
    men.play(mine, 'walk');
    play('charge');
    void this.look(at.x, at.y - 40, 1.24, 560);
    const far = Math.max(1, ...mine.map((m) => Math.hypot(m.x - at.x, m.y - at.y)));
    await clock.wait(Math.min(780, (far / 380) * 1000 * 0.9));
    const [w] = heap.size(mine.length);
    await this.nets.spring(at, w, 70);
    this.seats.set(squad, at);
    const before = this.duel.men[squad];
    this.blank(squad);
    this.wrap(squad);
    this.lost(squad, before - this.duel.men[squad], at);
    await clock.wait(900);
    return true;
  }
  private blank(squad: Squad): void {
    this.land(
      squad,
      squad === 'balsam' ? [] : Array.from({ length: den.beatsOf(squad) }, (): Grade => 'miss'),
    );
  }
  private lost(squad: Squad, n: number, at: Point): void {
    const { fx, men } = this;
    play('breach');
    this.boom(20, 110, 0.3, 0xffd9a0);
    fx.dust(at.x, at.y, 10, 110, 54);
    men.fell(squad, n, at, 0.8);
    fx.word(near(at.x, 100), at.y - 92, SAYS.mine, BAD, 46, 1400);
    fx.word(near(at.x + 70, 40), at.y - 30, `-${arDigits(n)}`, BAD, 34, 1200);
  }

  /** Her turn is over: her own net closes on a limb that was held, and the other one comes down. */
  protected override async fallen(open: Limb | null): Promise<void> {
    const { duel, fx, clock, rig, men } = this;
    const { aim, web } = this.x_;
    const { stopped } = duel;
    const was = { health: duel.health, men: aim ? duel.men[aim] : 0 };
    await super.fallen(open);
    men.lead = duel.lead;
    if (open && open === web) {
      const at = open === 'belly' ? rig.chestAt() : rig.limbAt(open);
      play('stakes');
      play('beastHurt');
      this.strip(open, null);
      rig.jolt = 1;
      this.boom(20, 120, 0.3, 0xffe7a8);
      fx.sparks(at.x, at.y, 22);
      fx.word(at.x, at.y - 36, arDigits(was.health - duel.health), PALE, 52, 1100);
      fx.word(WIDTH / 2, this.home.y + 140, BEAST.own, GOOD, 34, 1500);
      await clock.wait(900);
    }
    if (!aim || stopped || outcome(duel) || !men.of(aim).length) return;
    const to = this.middle(aim);
    await this.nets.fly(this.mark(), to, heap.size(men.of(aim).length)[0]);
    if (!stuck(this.x_, aim)) {
      play('sandPit');
      fx.dust(to.x, to.y, 8, 90, 50);
      fx.word(WIDTH / 2, this.front - 66, SAYS.sand, GOOD, 34, 1300);
      men.shove(to, 90, 22);
      await clock.wait(650);
      men.form(200);
      return;
    }
    this.seats.set(aim, { x: near(to.x, 74), y: Math.min(to.y, this.h - 196) });
    this.sitting[aim] = this.x_.held[aim] ?? 0;
    this.wrap(aim);
    this.lost(aim, was.men - duel.men[aim], to);
    await clock.wait(900);
    men.form(150);
  }

  /* ----------------------------------------------------------- his net */

  /** Thrown over her, and pegged down with three blows. */
  protected override async callIt(limb: Limb | null): Promise<readonly Grade[]> {
    const { duel, rig, fx, pad, clock, nets, home } = this;
    pad.show(powerIcon('net'), 'دوس لما الدايرة تقفل');
    void this.look(home.x, home.y + 60, 1.12, 400);
    await nets.fly({ x: WIDTH / 2, y: this.front - 30 }, rig.chestAt(), 250);
    nets.over('hers', () => rig.chestAt(), 270, 190);
    // So that it is not taken off again before it is pegged.
    const { stopped } = duel;
    duel.stopped = true;
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (i, grade) => {
        const at = { x: home.x + (i - 1) * 104, y: rig.chestAt().y + 62 };
        play(grade === 'miss' ? 'hit' : 'stakes');
        this.boom(grade === 'miss' ? 4 : 14, grade === 'perfect' ? 80 : 20);
        fx.dust(at.x, at.y, grade === 'miss' ? 2 : 5, 50, 40);
        if (grade === 'miss') return;
        fx.sparks(at.x, at.y - 8, 12);
        rig.jolt = 0.8;
      },
    );
    duel.stopped = stopped;
    pad.hide();
    const n = bind(duel, limb, grades);
    const at = this.mark();
    if (n) fx.word(at.x, at.y - 40, arDigits(n), PALE, 50, 1200);
    if (duel.stopped) play('beastHurt');
    else nets.free('hers');
    fx.word(
      WIDTH / 2,
      home.y + 130,
      duel.stopped ? BEAST.bound : SAYS.slipped,
      duel.stopped ? GOOD : BAD,
      40,
      1300,
    );
    await clock.wait(700);
    await this.wide(260);
    return grades;
  }

  protected override async finish(): Promise<void> {
    this.open = false;
    for (const key of this.nets.keys()) this.nets.free(key);
    await super.finish();
  }
}
