/**
 * The beast at the end of the storm's path: the scorpion fight under a sky that takes sides. The rules it adds are the
 * shared package's (`battle/corridor/storm.ts`).
 */
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayBeast, type HerBlow } from '../corridor/WayBeast.ts';
import { DUEL, outcome, type Grade, type Limb, type Struck } from '../turns/duel.ts';
import { beats } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { STORM_LOOK } from './look.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import { boltOnHer, boltOnLine, grounds, unleash, type Tempest } from './storm.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const PALE = '#cfe4ff';

export class StormBeast extends WayBeast<Tempest> {
  protected override readonly late = 0x5a68b4;
  private sky!: Sky;
  private lighted = false;
  /** The bolt on her has fallen. */
  private due = false;
  /** How the blow of this turn meets the bolt on her. */
  private how: Grade = 'miss';
  private hum = 0;

  constructor() {
    super(STORM_LOOK);
  }
  private get storm(): Tempest {
    return this.bout.x;
  }
  override create(): void {
    makeBolt(this);
    this.lighted = this.due = false;
    super.create();
    this.sky = new Sky(this, this.fx, this.clock, 84, this.h);
  }
  protected override recalled(): void {
    this.due = this.lighted = !!this.bout.attack;
    prepare(['storm', 'burst', 'breach']);
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (!this.sky) return;
    const { rig } = this;
    const storm = this.bout?.x ?? { lit: [], charged: false };
    const pools: Pool[] = [];
    if (this.lighted) {
      if (storm.lit.includes('her') && !this.due) pools.push(this.pool('her'));
      if (storm.lit.includes('row')) pools.push(this.pool('row'));
    }
    this.sky.aim(pools);
    if (this.lighted && storm.lit.includes('row'))
      for (const { im } of this.men.of(this.men.front)) im.setTint(inLight(this.clock.now));
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    this.sky.step(dt);
    this.hum += dt;
    // The bolt she drank runs over her until she has struck.
    if (!storm.charged || this.hum < 70 || rig.up < 0.6) return;
    this.hum = 0;
    const at = this.duel.raised ? rig.limbAt(this.duel.raised) : rig.chestAt();
    this.fx.put('turn-glow', at.x, at.y, { size: 110, life: 160, tint: 0x7fb4ff, add: true, alpha: 0.7 });
    this.fx.sparks(at.x + (Math.random() - 0.5) * 60, at.y + (Math.random() - 0.5) * 40, 2, 0x9fd0ff);
  }
  private pool(at: 'her' | 'row'): Pool {
    if (at === 'row') return { x: WIDTH / 2, y: this.front + 12, r: 104 };
    return { x: this.home.x, y: this.home.y + 104, r: 112 };
  }

  /* ------------------------------------------------------------- turns */

  protected override shown_(): void {
    this.how = 'miss';
    this.due = false;
    this.lighted = true;
  }
  protected override async after(o: HerBlow | null, hit: Struck | null, raised: Limb | null): Promise<void> {
    if (o && hit) this.how = grounds(o.squad, o.limb, raised, hit, o.grades);
    if (this.storm.lit.includes('her')) await this.onHer();
    this.due = true;
  }

  private async thunder(at: { x: number; y: number }): Promise<void> {
    play('aimed');
    // Not past the edge of the painting.
    const lean = Math.max(-40, Math.min(40, (at.x - WIDTH / 2) / 2));
    void this.look(WIDTH / 2 + lean, at.y + 40, 1.14, 240);
    await this.clock.wait(380);
    this.sky.strike(at);
    this.boom(26, 120, 0.75, 0xcfe4ff);
  }

  /** Back into her, or she drinks it. */
  private async onHer(): Promise<void> {
    const { duel, storm, rig, fx, clock } = this;
    const { raised } = duel;
    const at = raised ? rig.limbAt(raised) : rig.chestAt();
    await this.thunder(at);
    const n = boltOnHer(duel, storm, this.how);
    this.due = true;
    if (n > 0) {
      if (raised) this.strip(raised, null);
      rig.jolt = 1;
      play('beastHurt');
      fx.word(at.x, at.y - 34, arDigits(n), PALE, 52, 1100);
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.back, GOOD, 28, 1300);
    } else {
      play('beastRoar');
      this.shown.now = duel.health / DUEL.health;
      this.shown.trail = this.shown.now;
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.drank, BAD, 32, 1400);
      if (n < 0) fx.word(near(at.x, 60), at.y - 34, `+${arDigits(-n)}`, BAD, 40, 1200);
    }
    await clock.wait(800);
    await this.wide(260);
  }

  /** On the row, once her blow is over: whoever is held there takes it. */
  protected override async fallen(open: Limb | null): Promise<void> {
    this.due = true;
    const { duel, storm, fx, men, clock } = this;
    if (!storm.lit.includes('row') || outcome(duel)) return;
    const { x, y } = this.pool('row');
    await this.thunder({ x, y });
    const b = boltOnLine(duel, open !== null);
    storm.lit = [];
    if (open) {
      this.rig.jolt = 1;
      play('beastHurt');
      fx.word(x, y - 70, arDigits(b.damage), PALE, 54, 1100);
      fx.word(WIDTH / 2, this.home.y + 150, SAYS.grabbed, GOOD, 28, 1300);
    } else {
      men.fell(b.squad, b.mine, { x, y }, 1.2);
      men.shove({ x, y }, 150, 26);
      fx.word(WIDTH / 2, this.front - 74, SAYS.mine, BAD, 32, 1300);
      fx.word(WIDTH / 2 + 90, this.front - 20, `-${arDigits(b.mine)}`, BAD, 38, 1200);
    }
    await clock.wait(750);
    men.form(150);
  }

  protected override ended(): void {
    this.storm.charged = false;
  }

  /* --------------------------------------------------- the own storm */

  /** Three bolts, each called down by hand. */
  protected override async callIt(limb: Limb | null): Promise<readonly Grade[]> {
    const { duel, rig, fx, pad, clock } = this;
    pad.show(BOLT, 'دوس لما الدايرة تقفل');
    void this.look(this.home.x, this.home.y + 60, 1.14, 300);
    play('storm');
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (_, grade) => {
        const at = this.mark();
        const wide = grade === 'miss' ? 130 : 0;
        const to = { x: near(at.x + (Math.random() < 0.5 ? -wide : wide), 20), y: at.y + wide * 0.8 };
        this.sky.strike(to, true);
        this.boom(grade === 'miss' ? 8 : 18, grade === 'perfect' ? 80 : 20, 0.45, 0xcfe4ff);
        if (!wide) rig.jolt = 1;
      },
    );
    pad.hide();
    const n = unleash(duel, limb, grades);
    if (limb) this.strip(limb, null);
    const at = this.mark();
    fx.word(at.x, at.y - 40, arDigits(n), PALE, 56, 1200);
    if (duel.stopped) {
      play('beastHurt');
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.dazed, GOOD, 40, 1200);
    }
    await clock.wait(700);
    await this.wide(260);
    return grades;
  }

  protected override async finish(): Promise<void> {
    this.lighted = false;
    this.storm.charged = false;
    await super.finish();
  }
}
