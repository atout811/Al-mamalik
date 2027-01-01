/**
 * The rukh on a page of her own: a hundred men against the second monster. Turns, orders and the army's hand are the
 * scorpion's (`TurnScene.ts`); this file is the film of a beast that flies: three pecks, the wind of her wings, and the
 * grab that carries men off until her talons are struck or she is home with them. Nothing is saved on a server.
 */
import type Phaser from 'phaser';
import { scorpion } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { beastArt } from '../art.ts';
import { fair, FIRST } from '../corridor/army.ts';
import type { Muster } from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import { inCubic, inOut, linear, outBack, outCubic } from '../turns/clock.ts';
import {
  coatsOf,
  DUEL,
  LIMBS,
  outcome,
  SQUADS,
  total,
  type Attack,
  type AttackKind,
  type Blow,
  type Duel,
  type Grade,
  type Limb,
  type Squad,
  type Struck,
} from '../turns/duel.ts';
import { FX } from '../turns/fx.ts';
import type { Man } from '../turns/men.ts';
import { icon, type Point } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { coatArt, mixClaw, type ClawPose } from '../turns/rig.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { season, TurnScene, type Guard } from '../turns/TurnScene.ts';
import { ACTS, COAT_NAMES, NAMES } from '../turns/words.ts';
import { BEATEN, FOLDED, mixWing, PERCH, RAISED, RukhRig, SPENT, SPREAD, type WingPose } from './rig.ts';
import { carryOff, HER, high, newSky, reach, RUKH, strike, type Sky } from './rules.ts';
import { DOES, PLACES, RUKH_NAME, SAID, SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const KEY = 'rukh-army';
/** Out of the picture, above it. */
const AWAY = 620;
const STAND: Readonly<ClawPose> = { dx: 0, dy: 0, turn: 0, size: 1 };
const TUCKED: Readonly<ClawPose> = { dx: 3, dy: -2, turn: -10, size: 0.95 };
/** Up and open before the grab; shut around those she holds; fallen open when she is caught. */
const READY: Readonly<ClawPose> = { dx: -7, dy: -12, turn: 20, size: 1.24 };
const FULL: Readonly<ClawPose> = { dx: 2, dy: 2, turn: 0, size: 1.1 };
const LIMP: Readonly<ClawPose> = { dx: -12, dy: 2, turn: 30, size: 1 };
const DIVING: Readonly<ClawPose> = { dx: -5, dy: 8, turn: 12, size: 1.35 };

interface Pose {
  x: number;
  y: number;
  size: number;
  roll: number;
  air: number;
  fly: number;
  chest: number;
  wings: Readonly<WingPose>;
  talons: Readonly<ClawPose>;
  /** Where her beak is, from her middle. */
  beak: Point;
}

export class RukhScene extends TurnScene {
  declare rig: RukhRig;
  protected override readonly her = HER;
  protected override readonly said = SAID;
  protected override readonly covers = false;
  protected override readonly crowded = true;
  protected override readonly called = RUKH_NAME;
  readonly says = SAYS;
  private army: Muster = FIRST;
  /** Who hangs from her talons. */
  private caught: Man[] = [];
  private freed: ReturnType<typeof strike>['freed'] = null;
  private holding!: Phaser.GameObjects.Text;
  private told = { taken: 0, back: 0 };
  private readonly size_ = () => (this.h < 720 ? 1.24 : 1.42);

  constructor() {
    super('rukh');
  }
  private get sky(): Sky {
    return this.duel as Sky;
  }

  protected override loadHer(): void {
    for (const p of ['body', 'head', 'head_shut', 'wing', 'talon', 'feather'])
      this.load.image(`rukh-${p}`, beastArt(`rukh/${p}`));
  }
  protected override makeRig(): RukhRig {
    return new RukhRig(this);
  }
  override create(): void {
    this.caught = [];
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (fair(kept)) this.army = kept;
    } catch {
      // The usual army, then.
    }
    super.create();
    this.world.add(this.rig.head);
    this.home.y += 14;
    this.herOver(false);
    this.place();
  }
  protected override makeHud(): void {
    super.makeHud();
    this.holding = kitText(this, 0, 0, 'شايل رجالتك', {
      size: 18,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
    }).setVisible(false);
  }
  protected override drawMarks(): void {
    this.holding.setVisible(false);
    super.drawMarks();
  }
  protected override otherSign(limb: Limb) {
    return limb === 'claws' && this.sky.carried ? { text: this.holding, half: 52 } : null;
  }
  protected override get nearness(): number {
    return Math.max(0, 1 - this.rig.air / 230);
  }
  override update(time: number, delta: number): void {
    this.hang();
    super.update(time, delta);
  }
  /** Three men to a talon are enough to see; the others are held behind them. */
  private hang(): void {
    this.caught.forEach((m, i) => {
      const at = this.rig.grip(i % 2 ? 1 : -1);
      const k = Math.floor(i / 2);
      m.im.setVisible(k < 3);
      m.x = at.x + (k - 1) * 15 * this.rig.size * 0.7;
      m.y = at.y + 40 + (k % 2) * 8;
    });
  }

  /* ------------------------------------------------------------- pages */

  protected override title(): void {
    this.rig.up = 0;
    this.men.enlist(this.army);
    this.men.form(150);
    this.card(
      RUKH_NAME,
      [
        { icon: icon('watar'), text: 'بيطير. وهو فوق، السيوف بتوصله بنص قوتها، واللي بيرمي بيوصله كامل.' },
        { icon: icon('sakhr'), text: 'بيخطف من الفرقة اللي قدام. ارمي على مخالبه يقعوا ويرجعولك.' },
        { icon: icon('sanad'), text: 'لو سيبتهم دورين، بيطير بيهم لعشه ويضيّع من النهار دورين.' },
      ],
      'يلا',
    );
  }
  protected override worn() {
    const coats = this.coats();
    return LIMBS.map((l) => ({ art: coatArt(coats[l]), name: PLACES[l], note: COAT_NAMES[coats[l]] }));
  }
  /** Never what the scorpion wears on the same day. */
  private coats() {
    return coatsOf(season() + 2);
  }
  protected override async prepare(): Promise<void> {
    this.army = await chooseArmy(
      this,
      this.h,
      this.worn(),
      this.army,
      RUKH_NAME,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      DOES,
      {},
      true,
    );
    try {
      localStorage.setItem(KEY, JSON.stringify(this.army));
    } catch {
      // He chooses again next time.
    }
    await this.fight();
  }
  protected override levy() {
    return this.army;
  }
  protected override meet(): Duel {
    const { squad: per, grow, most } = scorpion.HUNT;
    const men = Object.fromEntries(this.army.map((t) => [t.squad, t.men]));
    return newSky({ men, per, grow, most }, this.coats(), this.rng);
  }
  protected override fresh(): void {
    this.caught = [];
    this.freed = null;
    this.told = { taken: 0, back: 0 };
    Object.assign(this.rig, { up: 0, strike: 0, tip: { ...PERCH }, cry: false, mad: false });
    this.put({
      ...this.home,
      size: this.size_(),
      roll: 0,
      air: 0,
      fly: 0,
      chest: 0,
      wings: FOLDED,
      talons: STAND,
      beak: PERCH,
    });
  }

  /* -------------------------------------------------------------- pose */

  private get beak(): Point {
    const { tip, strike: s } = this.rig;
    return { x: tip.x * s, y: PERCH.y + (tip.y - PERCH.y) * s };
  }
  private set beak(p: Point) {
    this.rig.strike = 1;
    this.rig.tip = { ...p };
  }
  private now(): Pose {
    const { x, y, size, roll, air, fly, chest, wings, left } = this.rig;
    return { x, y, size, roll, air, fly, chest, wings, talons: left, beak: this.beak };
  }
  private put(p: Pose): void {
    const { rig } = this;
    const { wings, talons, beak, ...rest } = p;
    Object.assign(rig, rest, { wings: { ...wings }, left: { ...talons }, right: { ...talons } });
    this.beak = beak;
    // Her head is only thrown out while it is away from her shoulders: then it stays where it is as she moves.
    if (Math.hypot(beak.x - PERCH.x, beak.y - PERCH.y) < 1) rig.strike = 0;
  }
  /** From as she is now to this. */
  private pose(to: Partial<Pose>, ms: number, ease = inOut): Promise<void> {
    const from = this.now();
    const end = { ...from, ...to };
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    return this.clock.tween(
      Math.max(20, ms),
      (t) => {
        const now = this.now();
        const out = { ...now };
        // Only what was asked for: two of these may run at once.
        for (const k of ['x', 'y', 'size', 'roll', 'air', 'fly', 'chest'] as const)
          if (to[k] !== undefined) out[k] = mix(from[k], end[k], t);
        if (to.wings) out.wings = mixWing(from.wings, end.wings, t);
        if (to.talons) out.talons = mixClaw(from.talons, end.talons, t);
        if (to.beak) out.beak = { x: mix(from.beak.x, end.beak.x, t), y: mix(from.beak.y, end.beak.y, t) };
        this.put(out);
      },
      ease,
    );
  }
  private feathers(at: Point, n: number, force = 1): void {
    for (let i = 0; i < n; i++)
      this.fx.put('rukh-feather', at.x + (Math.random() - 0.5) * 60, at.y + (Math.random() - 0.5) * 40, {
        size: 26 + Math.random() * 16,
        grow: 1,
        life: 1100 + Math.random() * 700,
        vx: (Math.random() - 0.5) * 300 * force,
        vy: (-60 - Math.random() * 190) * force,
        fall: 210,
        spin: (Math.random() - 0.5) * 7,
      });
  }

  protected override herOver(over: boolean): void {
    const { rig, world, menBox } = this;
    const all = [rig.tail, rig.body, rig.arms, rig.head];
    // Before the page is whole her head is not on the field yet.
    if (!world.exists(rig.head)) return;
    if (over) for (const c of all.reverse()) world.moveAbove(c, menBox);
    else for (const c of all) world.moveBelow(c, menBox);
  }
  private headOver(over: boolean): void {
    const { rig, world, menBox } = this;
    if (over) world.moveAbove(rig.head, menBox);
    else world.moveBelow(rig.head, menBox);
  }
  protected override tailOver(): void {}
  protected override clawsOver(): void {}

  /** Where she is between two blows: what she will strike with is up, what lies open hangs. */
  protected override async stance(ms = 0): Promise<void> {
    const { rig, home, duel, sky } = this;
    const { open, raised, stopped } = duel;
    const up = stopped || (raised && rig.lost.has(raised)) ? null : raised;
    this.callStepped();
    const aloft = high(sky) && !stopped;
    if (open !== 'tail') this.pinnedTail = false;
    rig.cry = up === 'tail';
    const wings =
      open === 'belly'
        ? SPENT
        : aloft
          ? SPREAD
          : up === 'claws'
            ? { turn: -18, spread: 0.9 }
            : open === 'claws'
              ? { turn: -66, spread: 0.84 }
              : FOLDED;
    const talons = sky.carried
      ? FULL
      : open === 'claws'
        ? LIMP
        : up === 'claws'
          ? READY
          : aloft
            ? TUCKED
            : STAND;
    await this.pose(
      {
        x: home.x,
        y: home.y,
        size: this.size_(),
        roll: open === 'belly' ? -5 : open === 'claws' ? 7 : 0,
        air: aloft ? 36 : up === 'claws' && !rig.lost.has('belly') ? 16 : 0,
        fly: aloft ? 1 : up === 'claws' && !rig.lost.has('belly') ? 0.55 : 0,
        chest: 0,
        wings,
        talons,
        beak: open === 'tail' ? { x: 6, y: 46 } : up === 'tail' ? { x: 0, y: PERCH.y - 15 } : { ...PERCH },
      },
      ms || 300,
    );
    if (up === 'tail' && open !== 'tail') {
      // Drawn up, but free to sway with her: see `put`.
      rig.strike = 0.7;
      rig.tip = { x: 0, y: PERCH.y - 15 / 0.7 };
    }
    this.men.form(150);
  }

  override foot(): Point {
    const { rig, target } = this;
    const out = target === 'belly' ? (this.duel.open === 'belly' ? 74 : 44) : target === 'claws' ? 30 : 0;
    return { x: rig.x + rig.side * out * rig.size, y: rig.y + 66 * rig.size };
  }
  /** Close by they jump for her, and she sinks between two beats of her wings. */
  override async lower(): Promise<void> {
    const { rig, target } = this;
    const down = target === 'tail' && rig.strike < 0.8 ? { beak: { x: 4, y: 38 } } : {};
    await this.pose({ ...(rig.air > 20 ? { air: 20 } : {}), ...down }, 300);
  }
  override stick(im: Phaser.GameObjects.Image): void {
    im.destroy();
  }

  /* ------------------------------------------------------------- films */

  /** Her shadow goes round on the sand, then she is down. */
  protected override async enter(): Promise<void> {
    const { rig, home, clock, fx } = this;
    void this.look(WIDTH / 2, home.y + 110, 1.12, 700);
    rig.up = 1;
    this.put({ ...this.now(), air: AWAY, wings: RAISED, talons: DIVING, fly: 0 });
    play('storm');
    await this.circling(1500);
    play('beastRoar');
    const [shade] = this.shades;
    await clock.tween(
      460,
      (t) => {
        rig.air = AWAY * (1 - t);
        if (shade) Object.assign(shade, { x: home.x, y: home.y + 90, r: 50 + 50 * t, dark: 0.45 });
      },
      inCubic,
    );
    this.shades = [];
    play('breach');
    this.boom(22, 60);
    fx.dust(home.x, home.y + 100, 16, 140, 84);
    this.feathers({ x: home.x, y: home.y }, 9);
    void this.pose({ talons: STAND }, 200);
    await this.roar();
    await this.wide(500);
  }
  /** Round over the army, seen only by her shadow; at `feint` it stops as if she came. */
  private async circling(ms: number, feint?: number): Promise<void> {
    const { clock } = this;
    const from = clock.now;
    const way = Math.random() < 0.5 ? -1 : 1;
    const shade = { x: WIDTH / 2, y: this.front, r: 44, dark: 0 };
    this.shades = [shade];
    let lure = 0;
    if (feint !== undefined)
      void clock.until(feint).then(async () => {
        play('draw');
        await clock.tween(190, (t) => (lure = t), outCubic);
        if (!this.learned.has('feint')) {
          this.learned.add('feint');
          this.fx.word(WIDTH / 2, this.home.y + 110, 'خدعة! استنى الدايرة', BAD, 34, 900);
        }
        await clock.wait(90);
        await clock.tween(200, (t) => (lure = 1 - t));
      });
    await clock.tween(
      ms,
      () => {
        const a = ((clock.now - from) / 270) * way;
        shade.x = WIDTH / 2 + Math.sin(a) * 122 * (1 - lure * 0.5);
        shade.y = this.front + 18 - Math.cos(a) * 46;
        shade.r = 44 + 34 * lure;
        shade.dark = Math.min(0.3, (clock.now - from) / 1200) + 0.22 * lure;
      },
      linear,
    );
  }

  protected override async roar(): Promise<void> {
    const { rig, clock } = this;
    const { wings, fly } = rig;
    const was = { ...wings };
    play('beastRoar');
    play('breach');
    rig.cry = true;
    rig.fly = 0;
    await this.pose({ wings: { ...RAISED, turn: 34 } }, 220, outBack);
    rig.jolt = 1;
    void clock.tween(500, () => (this.cam.shake = 9), linear);
    for (let i = 0; i < 3; i++) {
      const at = rig.tipAt();
      this.fx.put('turn-ring', at.x, at.y, { size: 220, grow: 3, life: 460, tint: 0xffd9a0, alpha: 0.35 });
      await clock.wait(140);
    }
    await clock.wait(180);
    rig.cry = this.duel.raised === 'tail';
    await this.pose({ wings: was, fly }, 260);
  }

  protected override async myTurn(): Promise<void> {
    const { carried } = this.sky;
    if (carried && DUEL.sunset - this.duel.turn > 3)
      this.fx.word(
        WIDTH / 2,
        this.front + 30,
        carried.turns > 1 ? 'قدامك دورين ترجّعهم' : 'آخر دور قبل ما يطير بيهم!',
        carried.turns > 1 ? '#ffb04a' : BAD,
        28,
        1700,
      );
    await super.myTurn();
  }
  protected override actOf(squad: Squad): string {
    return squad !== 'balsam' && reach(this.sky, squad) < 1 ? 'بيوصله نص' : ACTS[squad];
  }

  protected override blow(squad: Squad, limb: Limb | null, grades: readonly Grade[]): Struck {
    const hit = strike(this.sky, squad, limb, grades);
    this.freed = hit.freed;
    return hit;
  }
  override land(squad: Squad, grades: readonly Grade[]): Struck {
    const hit = super.land(squad, grades);
    const { freed, landed } = this;
    this.freed = null;
    if (freed)
      this.landed = (at) => {
        landed?.(at);
        this.release(freed.up);
      };
    return hit;
  }
  /** They fall out of her talons: whoever lands on his feet stands in his rank again. */
  private release(up: number): void {
    const { men, clock, fx } = this;
    const down = this.caught;
    this.caught = [];
    this.told.back += down.length;
    men.drop(down, up);
    play('shieldWall');
    fx.word(WIDTH / 2, this.front + 4, `رجعوا! ${arDigits(down.length)}`, GOOD, 38, 1300);
    void clock.wait(950).then(() => men.form(190));
  }

  /** Two turns are over and nobody struck her talons: she is home with them, and back when the sun is lower. */
  protected override async between(): Promise<void> {
    const { clock, rig, fx, men } = this;
    const { carried } = this.sky;
    if (!carried || !carryOff(this.sky)) return;
    this.told.taken += carried.men;
    void this.look(WIDTH / 2, this.home.y + 60, 1.1, 300);
    play('beastRoar');
    rig.cry = true;
    await this.pose({ wings: RAISED, fly: 1, roll: 8 }, 260);
    fx.word(
      WIDTH / 2,
      this.home.y + 120,
      `طار بـ${arDigits(carried.men)} من ${NAMES[carried.squad]} لعشه!`,
      BAD,
      32,
      1700,
    );
    await this.pose({ x: WIDTH + 90, y: this.home.y - 40, air: 330, size: 0.5, roll: 20 }, 900, inCubic);
    men.lose(this.caught);
    this.caught = [];
    await clock.wait(450);
    const left = Math.max(0, DUEL.sunset - this.duel.turn);
    fx.word(
      WIDTH / 2,
      this.home.y + 60,
      left ? 'راح من النهار دورين' : 'الشمس غابت وهو في عشه',
      '#ffb04a',
      30,
      1500,
    );
    await clock.wait(900);
    if (outcome(this.duel)) return;
    Object.assign(rig, { x: -90, roll: -16 });
    rig.cry = false;
    await this.pose({ x: this.home.x, y: this.home.y, air: 44, size: this.size_(), roll: 0 }, 620, outCubic);
    await this.stance();
    await this.wide(260);
  }

  protected override async tearOff(limb: Limb): Promise<void> {
    const { rig, clock, fx } = this;
    const at = this.mark();
    clock.scale = 0.35;
    play('burst');
    this.boom(26, 160, 0.7);
    rig.lost.add(limb);
    this.feathers(at, limb === 'belly' ? 26 : 12, 1.3);
    fx.put(FX.rocks, at.x, at.y, { size: 150, life: 500 });
    if (limb !== 'belly') fx.put(FX.broken, at.x, at.y, { size: 80, life: 700, vy: -90, spin: 4 });
    fx.word(near(at.x, 130), at.y + 72, SAID.broken[limb], GOOD, 34, 1200);
    if (limb === 'belly') void this.crash();
    await clock.wait(330);
    clock.scale = 1;
  }
  /** Out of the air. */
  private async crash(): Promise<void> {
    const { rig, fx } = this;
    const { air } = rig;
    await this.pose({ air: 0, fly: 0 }, 120 + air * 3, inCubic);
    if (air < 12) return;
    play('hitHeavy');
    this.boom(20, 60);
    fx.dust(rig.x, rig.y + 100, 14, 140, 80);
  }
  protected override async toppled(): Promise<void> {
    const { rig, clock, fx, home } = this;
    void this.look(home.x, home.y + 50, 1.18, 260);
    rig.cry = true;
    await this.pose({ wings: { turn: 38, spread: 0.9 }, roll: -9, talons: READY, fly: 0 }, 220);
    const fell = this.crash();
    await this.pose({ wings: SPENT, roll: 11, talons: LIMP }, 300, inCubic);
    await fell;
    play('breach');
    this.boom(20, 70);
    fx.dust(home.x + rig.side * 40, home.y + 100, 12, 130, 76);
    this.feathers({ x: home.x, y: home.y }, 8);
    rig.cry = false;
    fx.word(home.x, home.y - 60, 'وقّفته!', GOOD, 48, 900);
    await clock.wait(600);
  }

  /* ---------------------------------------------------------- her turn */

  protected override async attacks(attack: Attack, start: number, guard: Guard): Promise<void> {
    if (attack.kind === 'sting') await this.pecks(attack.blows, start, guard);
    else if (attack.kind === 'claw') await this.grab(attack.blows[0] as Blow, start, guard);
    else await this.wind(attack.blows[0] as Blow, start, guard);
  }
  protected override askOf(kind: AttackKind) {
    return kind === 'dive'
      ? { big: 'دوس وفضّل دايس!', how: 'hold' as const }
      : { big: 'دوس دلوقتي!', how: 'tap' as const };
  }
  /** Whoever she takes hangs from her talons; the rules have counted them out already. */
  protected override suffer(blow: Blow, grade: Grade): Record<Squad, number> {
    const before = this.sky.carried;
    const lost = super.suffer(blow, grade);
    const { carried } = this.sky;
    if (!carried || carried === before) return lost;
    const at = { x: this.laneX(blow.lane), y: this.front };
    this.caught = this.men.seize(carried.squad, carried.men, at);
    play('beastRoar');
    this.fx.word(WIDTH / 2, this.front - 164, `خطف ${arDigits(carried.men)}!`, BAD, 42, 1300);
    return { ...lost, [carried.squad]: 0 };
  }

  /** Three quick ones along the line; after each her head is up again. */
  private async pecks(blows: readonly Blow[], start: number, guard: Guard): Promise<void> {
    const { rig, clock } = this;
    void this.look(WIDTH / 2, this.h / 2 + 10, 1.06, 500);
    this.headOver(true);
    play('sandPit');
    rig.cry = false;
    const size = this.size_() * 1.1;
    void this.pose(
      {
        y: this.front - 104,
        size,
        air: 0,
        fly: 0,
        roll: 0,
        wings: { turn: -34, spread: 0.86 },
        talons: STAND,
      },
      560,
    );
    const grades: Grade[] = [];
    for (const [i, blow] of blows.entries()) {
      const when = start + blow.at;
      const sign = when - blow.tell;
      const at = { x: this.laneX(blow.lane), y: this.front - 6 };
      const side = WIDTH / 2 + blow.lane * 62;
      const room = Math.max(60, Math.min(i ? 230 : 420, sign - clock.now));
      if (!i) await clock.until(Math.min(sign - room, start + 560));
      await this.pose({ x: side, beak: { x: blow.lane * 8, y: PERCH.y - 12 } }, room);
      await clock.until(sign);
      this.warnOf(blow, start, at);
      rig.cry = true;
      const tip = rig.tipAt();
      this.fx.put(FX.spark, tip.x, tip.y, { size: 110, life: 380, spin: 3, add: true });
      play(i ? 'draw' : 'aimed');
      this.shades = [{ x: at.x, y: at.y + 8, r: 34, dark: 0.35 }];
      const down = 130;
      await this.pose({ beak: { x: -blow.lane * 6, y: PERCH.y - 30 } }, when - down - clock.now, outCubic);
      rig.cry = false;
      play('slash');
      const landed = guard(blow, at, 74);
      await this.pose({ beak: rig.toLocal({ x: at.x, y: at.y + 4 }) }, when - clock.now, inCubic);
      const grade = await landed;
      grades.push(grade);
      this.shades = [];
      if (i === blows.length - 1 && this.holds('sting', grades)) await this.stuck(at);
      else void this.pose({ beak: { x: 0, y: PERCH.y - 8 } }, grade === 'perfect' ? 110 : 170, outCubic);
    }
    await clock.wait(260);
    this.headOver(false);
  }
  /** Her beak is in the sand between their shields; she pulls and cannot get it out. */
  private async stuck(at: Point): Promise<void> {
    const { rig, clock, men } = this;
    void this.look((at.x + WIDTH / 2) / 2, at.y - 60, 1.26, 240);
    men.play(
      men.of(men.front).filter((m) => Math.abs(m.x - at.x) < 90),
      'kneel',
    );
    const { y } = rig;
    play('brace');
    await clock.tween(
      760,
      (t) => {
        rig.y = y - Math.abs(Math.sin(t * Math.PI * 3)) * 12;
        rig.wings = mixWing(rig.wings, { turn: 20 * Math.sin(t * 22), spread: 0.9 }, 0.25);
        this.beak = rig.toLocal({ x: at.x, y: at.y + 4 });
      },
      linear,
    );
  }

  /** Up out of sight, round by her shadow, then down on them with her talons open. */
  private async grab(blow: Blow, start: number, guard: Guard): Promise<void> {
    const { rig, clock, home, fx } = this;
    const sign = start + blow.at - blow.tell;
    const at = { x: this.laneX(blow.lane * 0.9), y: this.front - 2 };
    const flies = !rig.lost.has('belly');
    const size = this.size_();
    void this.look(WIDTH / 2, this.h / 2 + 6, 1.04, 500);
    rig.cry = false;
    if (flies) {
      play('storm');
      fx.dust(home.x, home.y + 96, 10, 140, 70);
      this.feathers({ x: home.x, y: home.y }, 5);
      await this.pose({ wings: RAISED, talons: TUCKED, fly: 1 }, 160);
      await this.pose({ air: AWAY, size: size * 0.9 }, 400, inCubic);
      await this.circling(
        Math.max(100, sign - clock.now),
        blow.feint === undefined ? undefined : start + blow.feint,
      );
    } else {
      // Without wings she only leaps.
      await this.pose({ y: home.y - 8, size: size * 0.95, talons: READY }, 400);
      if (blow.feint !== undefined) {
        await clock.until(start + blow.feint);
        play('draw');
        await this.pose({ air: 34 }, 150, outCubic);
        await this.pose({ air: 0 }, 180, inCubic);
      }
      await clock.until(sign);
    }
    this.warnOf(blow, start, at);
    play('beastRoar');
    this.herOver(true);
    const shade = this.shades[0] ?? { x: home.x, y: home.y + 90, r: 44, dark: 0.3 };
    this.shades = [shade];
    const from = { ...shade };
    void clock.tween(blow.tell, (t) => {
      const k = Math.min(1, t * 2.4);
      shade.x = from.x + (at.x - from.x) * k;
      shade.y = from.y + (at.y + 10 - from.y) * k;
      shade.r = from.r + 44 * t;
      shade.dark = 0.3 + 0.3 * t;
    });
    rig.cry = true;
    const low = { y: this.front - 92, air: 20 };
    const landed = guard(blow, at, 110);
    const ms = Math.max(20, start + blow.at - clock.now);
    if (flies) {
      Object.assign(rig, { x: at.x + (WIDTH / 2 - at.x) * 0.5, y: low.y, size: size * 0.8, fly: 0 });
      void this.pose({ x: at.x, size: size * 1.06, wings: { turn: 40, spread: 0.94 }, talons: DIVING }, ms);
      await this.pose({ air: low.air }, ms, inCubic);
    } else {
      void this.pose({ x: at.x, y: low.y, size: size * 1.06, talons: DIVING }, ms);
      await clock.tween(ms, (t) => (rig.air = 110 * Math.sin(Math.min(1, t) * Math.PI * 0.94)), linear);
    }
    const grade = await landed;
    this.shades = [];
    rig.cry = false;
    if (this.caught.length) {
      // Two heavy beats, and she is up with them.
      play('storm');
      void this.pose({ talons: FULL, wings: SPREAD, fly: 1 }, 140);
      fx.dust(at.x, at.y + 20, 8, 120, 60);
      await this.pose({ air: 90 }, 320, outCubic);
      await this.pose({ x: home.x, y: home.y, air: 60, size }, 460);
      this.herOver(false);
      return;
    }
    if (this.holds('claw', [grade])) {
      // The spears shut around her legs: she beats her wings and does not get away.
      void this.look((at.x + WIDTH / 2) / 2, at.y - 60, 1.24, 220);
      void this.pose({ wings: SPREAD, talons: LIMP, fly: 1 }, 160);
      play('brace');
      await clock.tween(700, () => ((rig.jolt = 0.5), (this.cam.shake = 3)), linear);
      this.feathers({ x: rig.x, y: rig.y - 30 }, 8);
      await this.pose({ x: home.x, y: home.y, air: 0, size, fly: 0, roll: 9 }, 360, inCubic);
      this.herOver(false);
      play('hitHeavy');
      this.boom(16, 50);
      fx.dust(home.x, home.y + 96, 10, 120, 70);
      return;
    }
    if (flies) {
      await this.pose({ wings: SPREAD, fly: 1, air: AWAY }, 420, inCubic);
      this.herOver(false);
      Object.assign(rig, { x: home.x, y: home.y, size });
      await clock.wait(160);
      await this.pose({ air: 20 }, 420, outCubic);
    } else {
      await this.pose({ x: home.x, y: home.y, air: 0, size }, 420);
      this.herOver(false);
    }
  }

  /** She draws both wings back and throws them at the army; the wind blows on for a while. */
  private async wind(blow: Blow, start: number, guard: Guard): Promise<void> {
    const { rig, clock, home, fx } = this;
    const when = start + blow.at;
    const sign = when - blow.tell;
    const at = { x: WIDTH / 2, y: this.front + 14 };
    void this.look(WIDTH / 2, this.h / 2, 1.03, 500);
    play('storm');
    await this.pose({ y: home.y + 10, air: 48, wings: SPREAD, talons: TUCKED, fly: 1 }, 420);
    await clock.until(sign);
    this.warnOf(blow, start, at);
    this.pad.tell('دوس وفضّل دايس', 'hold');
    play('draw');
    rig.cry = true;
    fx.put(FX.spark, rig.x, rig.y - rig.air - 30, { size: 150, life: 420, spin: 3, add: true });
    const landed = guard(blow, at, 190);
    void clock.until(when).then(() => this.blowing());
    await this.pose(
      { wings: { turn: 46, spread: 1.04 }, fly: 0, air: 62, chest: 0.8 },
      blow.tell - 150,
      outCubic,
    );
    await this.pose({ wings: BEATEN, air: 40, size: rig.size * 1.08 }, when - clock.now, inCubic);
    const grade = await landed;
    rig.cry = false;
    await clock.wait(200);
    if (this.holds('dive', [grade])) {
      // The riders have gone through the wind and under her: she loses the air.
      play('charge');
      await this.pose({ wings: { turn: 30, spread: 0.9 }, roll: 10, chest: 0 }, 180);
      void this.pose({ wings: SPENT, roll: -5, size: this.size_() }, 320, inCubic);
      await this.crash();
      this.feathers({ x: home.x, y: home.y }, 10);
      await clock.wait(200);
      return;
    }
    await this.pose({ wings: SPREAD, fly: 1, chest: 0, size: this.size_() }, 300);
  }
  /** Sand and air over the whole army. */
  private async blowing(): Promise<void> {
    const { clock, fx, men } = this;
    play('storm');
    play('breach');
    let next = 0;
    await clock.tween(
      RUKH.lasts + 220,
      () => {
        this.cam.shake = Math.max(this.cam.shake, 6);
        if (clock.now < next) return;
        next = clock.now + 42;
        for (let i = 0; i < 2; i++) {
          const x = Math.random() * WIDTH;
          fx.put(FX.wind, x, this.front - 130, {
            size: 90,
            grow: 1.7,
            life: 480,
            vx: (x - WIDTH / 2) * 1.2,
            vy: 430,
            alpha: 0.6,
            turn: Math.PI / 2,
          });
          fx.put(FX.cloud, Math.random() * WIDTH, this.front - 40, {
            size: 50,
            grow: 2.2,
            life: 520,
            vy: 260,
            alpha: 0.7,
          });
        }
        men.shove({ x: WIDTH / 2, y: this.front - 90 }, 320, 2.4);
      },
      linear,
    );
  }
  /** The wind is held for as long as it blows: a finger that lifts too early holds only half of it. */
  protected override async withstood(blow: Blow, grade: Grade): Promise<Grade> {
    if (blow.kind !== 'dive' || grade === 'miss') return grade;
    const { clock, pad } = this;
    const until = clock.now + RUKH.lasts;
    pad.tell('اثبت!');
    let held = true;
    await clock.when(() => {
      held &&= this.input.activePointer.isDown;
      return !held || clock.now >= until;
    });
    return held ? grade : 'ok';
  }

  /* --------------------------------------------------------------- end */

  protected override async leaves(): Promise<void> {
    const { rig, clock } = this;
    void this.look(WIDTH / 2, this.home.y + 60, 1.1, 800);
    await clock.wait(600);
    if (rig.x < 0 || rig.x > WIDTH) return;
    await this.roar();
    if (rig.lost.has('belly')) {
      // It walks off into the dark.
      await this.pose({ y: this.home.y - 60, size: 0.5 }, 1300);
      await clock.tween(400, (t) => (rig.up = 1 - t));
      return;
    }
    play('storm');
    await this.pose({ wings: RAISED, fly: 1, talons: this.caught.length ? FULL : TUCKED }, 200);
    await this.pose({ x: WIDTH * 0.62, air: 300, size: 0.3, roll: 8 }, 1300, inCubic);
    rig.up = 0;
    this.told.taken += this.caught.length;
    this.men.lose(this.caught);
    this.caught = [];
  }

  protected override async dies(): Promise<void> {
    const { rig, clock, fx, home } = this;
    clock.scale = 0.4;
    void this.look(rig.x, rig.y + 20, 1.3, 300);
    this.boom(28, 200, 0.8);
    play('burst');
    play('beastDie');
    rig.cry = true;
    this.feathers({ x: rig.x, y: rig.y - rig.air }, 22, 1.4);
    await this.pose(
      { wings: { turn: 48, spread: 1 }, air: rig.air + 26, roll: -12, fly: 0, beak: { ...PERCH } },
      300,
      outCubic,
    );
    await this.pose({ wings: SPENT, air: 0, roll: 16, talons: LIMP, y: home.y + 18 }, 380, inCubic);
    clock.scale = 1;
    rig.jolt = 1;
    this.cam.shake = 18;
    play('hitHeavy');
    fx.dust(rig.x, rig.y + 90, 18, 160, 90);
    this.feathers({ x: rig.x, y: rig.y }, 16);
    await this.pose({ beak: { x: 14, y: 50 }, roll: 22 }, 420);
    rig.cry = false;
    await clock.wait(500);
    // The wind takes what is left.
    play('sandPit');
    let puff = 0;
    await clock.tween(
      1500,
      (t) => {
        rig.up = 1 - t;
        this.dusk = Math.min(this.dusk, 1 - t);
        if (clock.now < puff) return;
        puff = clock.now + 90;
        fx.dust(rig.x + (Math.random() - 0.5) * 170, rig.y + 80, 3, 70, 60);
        this.feathers({ x: rig.x, y: rig.y + 30 }, 1, 0.8);
      },
      linear,
    );
  }

  protected override report(won: boolean, night: boolean): void {
    const { duel, told } = this;
    const { caught, blows, early, late, turns } = this.stats;
    const end = won
      ? `رجع معاك ${arDigits(total(duel))} جندي من ${arDigits(scorpion.HUNT.army)}`
      : night
        ? `شلت ${arDigits(Math.floor((1 - duel.health / RUKH.health) * 100))} في المية من دمه`
        : `كان فاضل له ${arDigits(Math.ceil((duel.health / RUKH.health) * 100))} في المية`;
    const snatched = told.back + told.taken + this.caught.length;
    const hung = snatched ? `خطف ${arDigits(snatched)}، رجّعت منهم ${arDigits(told.back)}` : 'ما خطفش حد';
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: 'تجربة الرخ',
        picked: SQUADS.filter((s) => this.army.some((t) => t.squad === s)),
        won,
        night,
        end: `${end.replace('معاك', 'معايا')}\n${hung}`,
        caught,
        blows,
        early,
        late,
        tries: this.tries,
        turns,
      });
      await this.prepare();
    };
    this.card(
      won ? 'وقّعته!' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(night ? ['رجع عشه، بس ضربك فيه محسوب للشلة.'] : []),
        `صدّات مظبوطة: ${arDigits(caught)} من ${arDigits(blows)}`,
        hung,
        `الأدوار: ${arDigits(turns)}`,
        end,
      ],
      'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
