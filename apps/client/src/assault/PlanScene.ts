/* eslint-disable @typescript-eslint/no-non-null-assertion -- cells are looked up by their own number. */
/** The owner prepares his land: paints his pieces of wall, sets the gate and the traps, drags the tower and his men, and tries it. */
import Phaser from 'phaser';
import type { PowerId, V6xTerrain } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawArena } from '../replayV6/arenaArt.ts';
import { RANKS_ATLAS_NAME } from '../replayV6/ranksCanvas.ts';
import { facingOf, FEET, soldierFrameId, soldierTexture } from '../replayV6/soldierArt.ts';
import { COLORS, kitPanel, kitText, setKitText } from '../ui/kit/index.ts';
import { play, setBattleMusic } from '../ui/sound.ts';
import { FX, FX_KEY } from './fx.ts';
import {
  ARMY,
  built,
  CAMP_IDS,
  CAMPS,
  canStand,
  cellAt,
  CELLS,
  centre,
  FIELD,
  GARRISON,
  GRID,
  GUARDS,
  hasPlace,
  HABITS,
  lead,
  menLeft,
  menIn,
  PIECES,
  POWER,
  thingAt,
  TUNE,
  type Answer,
  type Army,
  type Battle,
  type Kind,
  type Order,
  type Plan,
  type Setup,
  type Thing,
} from './engine.ts';
import type { Fight } from './fight.ts';
import { banner, doorTexture, Land } from './land.ts';
import { loadAssault, readyAssault } from './load.ts';
import { plate } from './plate.ts';
import { POWER_ABOUT, POWER_NAME, POWER_SHORT, powerIcon } from '../powers/words.ts';
import { NAMES, ORDERS } from './words.ts';

/** What the editor works on: the kingdom's one plan, and the region it was opened from. */
export interface Defence {
  readonly region: {
    readonly name: string;
    readonly terrain: V6xTerrain;
    /** The level of its fort, 0 without one. */
    readonly fort: number;
    readonly garrison: Army;
  };
  kingdom: Plan;
  /** The region's own plan; null while it follows the kingdom's. */
  own: Plan | null;
  /** What the kingdom has won; a defence takes one of them. */
  readonly powers?: readonly PowerId[];
  readonly save: (scope: 'kingdom' | 'region', plan: Plan | null) => void;
  readonly close: () => void;
}
type Scope = 'kingdom' | 'region';

const W = 390;
const TOP = 106;
const FOOT = 132;
type Tool = 'wall' | 'fort' | 'gate' | 'trap' | 'power';
const BUILDS: readonly [Tool, string][] = [
  ['wall', 'سور'],
  ['fort', 'حصن'],
  ['gate', 'بوابة'],
  ['trap', 'فخ'],
];
type Point = { x: number; y: number };
type Try = { readonly b: Battle; readonly orders: readonly Order[] };
const newSeed = (): number => Math.floor(Math.random() * 1e9);

export class PlanScene extends Phaser.Scene {
  h = 0;
  /** Read by the browser check. */
  tested: { held: number; of: number } | null = null;
  private tool: Tool = 'wall';
  private world!: Phaser.GameObjects.Container;
  private men!: Phaser.GameObjects.Container;
  private land!: Land;
  private grid!: Phaser.GameObjects.Graphics;
  private flag!: Phaser.GameObjects.Graphics;
  private panel!: Phaser.GameObjects.Graphics;
  private figures: Phaser.GameObjects.Image[] = [];
  private hint!: Phaser.GameObjects.Text;
  private left!: Record<Tool, Phaser.GameObjects.Text>;
  private about!: Phaser.GameObjects.Text;
  private held: { thing: NonNullable<Thing>; from: number; at: Point; moved: boolean } | null = null;
  /** While a finger paints: does it put walls, or take them away? */
  private paint: 'put' | 'take' | null = null;
  private last = -1;
  private busy = false;
  private shape = 0;
  private defence!: Defence;
  private scope: Scope = 'kingdom';
  /** Shown in the place of the guards' orders while the power's tool is in his hand. */
  private choices: { readonly id: PowerId | null; readonly x: number; readonly w: number }[] = [];
  private choiceBox!: Phaser.GameObjects.Container;
  private orderBox!: Phaser.GameObjects.Container;
  private badges: Phaser.GameObjects.Text[] = [];
  private scopes!: Record<Scope, Phaser.GameObjects.Text>;
  private follow!: Phaser.GameObjects.Container;

  init(data: Partial<Defence>): void {
    if (!data.kingdom) return;
    this.defence = data as Defence;
    this.scope = this.defence.own ? 'region' : 'kingdom';
  }
  preload(): void {
    loadAssault(this, this.defence.region.terrain);
  }
  private get plan(): Plan {
    const { own, kingdom } = this.defence;
    return this.scope === 'region' ? (own ?? kingdom) : kingdom;
  }
  /** The power's tool is there only for a kingdom that has one. */
  private get tools(): readonly [Tool, string][] {
    return this.defence.powers?.length ? [...BUILDS, ['power', 'قدرة']] : BUILDS;
  }
  private get toolWide(): number {
    return 384 / this.tools.length;
  }
  private toolX(i: number): number {
    return W - 3 - this.toolWide * (i + 0.5);
  }
  /** Who stands there now; an empty region shows the men the plan was made for. */
  private get garrison(): Army {
    const { garrison } = this.defence.region;
    return menIn(garrison) ? garrison : GARRISON;
  }
  private setup(): Setup {
    const { terrain, fort } = this.defence.region;
    return {
      plan: built(this.plan, fort),
      terrain,
      attack: { army: ARMY },
      defence: { army: this.garrison },
    };
  }
  private back = {
    label: 'عدّل دفاعك',
    go: () => {
      const { manager } = this.scene;
      manager.stop('assault');
      manager.start('plan');
    },
  };

  constructor() {
    super('plan');
  }

  private px = (x: number, y: number): Point => ({
    x: (x / FIELD.wide) * W,
    y: this.h - FOOT - (y / FIELD.long) * (this.h - FOOT - TOP),
  });
  private at(p: Point): number {
    const y = ((this.h - FOOT - p.y) / (this.h - FOOT - TOP)) * FIELD.long;
    if (y < GRID.from + GRID.front * GRID.tall || y > 146) return -1;
    return cellAt({ x: (p.x / W) * FIELD.wide, y });
  }
  /** The top of the panel: the attacker's own ground is not the owner's to touch. */
  private get foot(): number {
    return this.px(0, GRID.from + GRID.front * GRID.tall).y + 6;
  }

  create(): void {
    readyAssault(this);
    const zoom = this.scale.width / W;
    this.h = this.scale.height / zoom;
    this.cameras.main.setOrigin(0, 0).setZoom(zoom).setBackgroundColor('#1c120b');
    setBattleMusic(false);
    this.held = this.paint = this.tested = null;
    this.busy = false;
    this.figures = [];
    this.badges = [];
    this.last = -1;
    this.world = this.add.container(0, 0);
    const arena = drawArena(this, this.defence.region.terrain, -20, -20, W + 40, this.h + 40);
    if (arena) this.world.add(arena);
    this.grid = this.add.graphics();
    this.men = this.add.container(0, 0);
    this.flag = this.add.graphics();
    this.world.add([this.grid, this.men, this.flag]);
    this.land = new Land(this, this.men, this.px);
    this.bar();
    this.scopeRow();
    this.tray();
    const at = (p: Phaser.Input.Pointer): Point => ({ x: p.x / zoom, y: p.y / zoom });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.press(at(p)));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && this.move(at(p)));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.release(at(p)));
    this.input.on('pointerupoutside', () => {
      this.held = this.paint = null;
      this.show();
    });
    this.show();
  }

  private bar(): void {
    this.add.graphics().fillStyle(0x1b0e06, 0.72).fillRect(0, 0, W, 50);
    kitText(this, W / 2, 25, 'دفاعك', {
      size: 26,
      font: 'display',
      color: '#ffe27a',
      align: 'center',
      stroke: '#2a1206',
    });
    plate(this, {
      x: 48,
      y: 26,
      w: 80,
      h: 34,
      label: 'رجوع',
      color: 'grey',
      onTap: () => {
        if (this.busy) return;
        this.defence.close();
      },
    });
    plate(this, {
      x: W - 60,
      y: 26,
      w: 104,
      h: 34,
      label: 'شكل تاني',
      color: 'grey',
      onTap: () => {
        if (this.busy) return;
        this.shape = (this.shape + 1) % (CAMP_IDS.length + 1);
        const id = CAMP_IDS[this.shape];
        const { power } = this.plan;
        this.change(
          id
            ? this.withPower(CAMPS[id], power?.id ?? null, power?.at ?? null)
            : { ...this.plan, walls: [], fort: [], gate: null, traps: [] },
        );
        this.say(id ? 'شكل تبدأ منه، غيّر فيه براحتك' : 'أرض فاضية');
      },
    });
  }

  /** One plan for all his land, or another for this region. */
  private scopeRow(): void {
    this.add.graphics().fillStyle(0x1b0e06, 0.5).fillRect(0, 50, W, 44);
    this.scopeChips = this.add.graphics();
    const text = (x: number, words: string, width: number) =>
      kitText(this, x, 72, words, {
        size: 14,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#1b0e06',
        width,
      });
    this.scopes = {
      kingdom: text(W - 66, 'كل أراضيك', 112),
      region: text(W - 194, `${this.defence.region.name} بس`, 124),
    };
    for (const [scope, x] of [
      ['kingdom', W - 66],
      ['region', W - 194],
    ] as const)
      this.add
        .zone(x, 72, 126, 46)
        .setInteractive()
        .on('pointerdown', () => {
          if (this.busy || this.scope === scope) return;
          play('page');
          this.scope = scope;
          this.say(
            scope === 'kingdom'
              ? 'الدفاع ده في كل أرض مالهاش دفاع لوحدها'
              : this.defence.own
                ? 'الأرض دي ليها دفاع لوحدها'
                : 'غيّر أي حاجة، والأرض دي يبقى ليها دفاع لوحدها',
          );
          this.show();
        });
    this.follow = plate(this, {
      x: 62,
      y: 72,
      w: 110,
      h: 34,
      label: 'زي الباقي',
      color: 'grey',
      size: 14,
      onTap: () => {
        if (this.busy || !this.defence.own) return;
        this.defence.own = null;
        this.defence.save('region', null);
        this.scope = 'kingdom';
        this.say('الأرض دي رجعت لدفاع كل أراضيك');
        this.show();
      },
    });
  }
  private scopeChips!: Phaser.GameObjects.Graphics;

  private tray(): void {
    const y = this.foot;
    const tall = this.h - y;
    const gap = Math.max(0, (tall - 232) / 4);
    this.add
      .graphics()
      .fillStyle(0x1b0e06, 0.94)
      .fillRect(0, y, W, tall)
      .fillStyle(0xc9922e, 1)
      .fillRect(0, y - 1, W, 2.5);
    this.panel = this.add.graphics();
    this.hint = kitText(this, W / 2, y + 17, ' ', {
      size: 15,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      width: W - 14,
    });
    const top = y + 34 + gap;
    this.left = {} as Record<Tool, Phaser.GameObjects.Text>;
    const five = this.tools.length > 4;
    // Five of them are narrow: the picture goes above the name.
    const [left, right, up, down] = five ? [0, 0, -9, 17] : [20, 24, 0, 0];
    this.tools.forEach(([tool, name], i) => {
      const x = this.toolX(i);
      this.left[tool] = kitText(this, x - left, top + 28 + down, name, {
        size: 14,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#1b0e06',
      });
      if (tool === 'trap') {
        const im = this.add.image(x + right, top + 28 + up, FX_KEY, String(FX.stakes));
        im.setScale(36 / im.width);
      } else if (tool === 'power') {
        this.add.image(x + right, top + 28 + up, powerIcon(this.defence.powers![0]!)).setDisplaySize(32, 32);
      } else if (tool === 'gate')
        this.add.image(x + right + 1, top + 28 + up, doorTexture(this, 64, 42)).setDisplaySize(34, 28);
      else {
        const box = this.add.container(x + right, top + 36 + up);
        this.sample(box);
      }
      this.add
        .zone(x, top + 28, this.toolWide - 4, 58)
        .setInteractive()
        .on('pointerdown', () => {
          if (this.busy) return;
          play('page');
          this.tool = tool;
          this.say(
            {
              wall: 'دوس أو اسحب على الأرض تبني، ودوس على السور تشيله',
              fort: 'سور زيادة: كل مستوى في الحصن بيبني قطعة بالترتيب',
              gate: 'حراسك يعدّوا منها، ولو اتاخدت العدو ينزل من جوه',
              trap: 'المهاجم مش هيشوفه غير لما يقع فيه',
              power: 'قدرة واحدة في كل معركة، بتشتغل لوحدها',
            }[tool],
          );
          this.show();
        });
    });
    this.toolsAt = top;
    const order = top + 68 + gap;
    this.ordersAt = order;
    this.orderBox = this.add.container(0, 0);
    (['run', 'half', 'stay'] as const).forEach((answer, i) => {
      const x = W - 66 - i * 129;
      this.orderBox.add(
        kitText(this, x, order + 17, ORDERS[answer].name, {
          size: 15,
          bold: true,
          align: 'center',
          color: COLORS.cream,
          stroke: '#1b0e06',
        }),
      );
      this.add
        .zone(x, order + 17, 124, 44)
        .setInteractive()
        .on('pointerdown', () => {
          if (this.busy || this.tool === 'power') return;
          play('page');
          this.order(answer);
        });
    });
    this.choiceRow(order + 17);
    this.about = kitText(this, W / 2, order + 47, ' ', {
      size: 14,
      bold: true,
      align: 'center',
      color: '#ffe27a',
      width: W - 14,
    });
    const last = this.h - 36 - gap;
    plate(this, {
      x: W - 100,
      y: last,
      w: 178,
      h: 50,
      label: 'اختبر دفاعك',
      color: 'blue',
      size: 20,
      onTap: () => this.test(),
    });
    plate(this, {
      x: 100,
      y: last,
      w: 178,
      h: 50,
      label: 'اقتحمه بنفسك',
      color: 'red',
      size: 20,
      onTap: () => {
        if (this.busy) return;
        this.battle('try', newSeed(), []);
      },
    });
    this.say('ابني بصباعك، واسحب البرج والحراس لمكانهم');
  }
  /** Which of his powers stands here; or none. */
  private choiceRow(y: number): void {
    this.choiceBox = this.add.container(0, 0);
    const ids: (PowerId | null)[] = [...(this.defence.powers ?? []), null];
    const w = 384 / ids.length;
    this.choices = ids.map((id, i) => ({ id, x: W - 3 - w * (i + 0.5), w: w - 5 }));
    if (ids.length < 2) return;
    for (const { id, x } of this.choices) {
      const icon = id && ids.length < 5;
      this.choiceBox.add(
        kitText(this, x - (icon ? 14 : 0), y, id ? POWER_SHORT[id] : 'من غير', {
          size: 15,
          bold: true,
          align: 'center',
          color: COLORS.cream,
          stroke: '#1b0e06',
        }),
      );
      if (id && icon) this.choiceBox.add(this.add.image(x + 26, y, powerIcon(id)).setDisplaySize(28, 28));
      this.add
        .zone(x, y, w - 5, 44)
        .setInteractive()
        .on('pointerdown', () => {
          if (this.busy || this.tool !== 'power') return;
          play('page');
          this.change(this.withPower(this.plan, id, this.plan.power?.at ?? null));
          if (id)
            this.say(hasPlace(id) ? 'اسحبها للمكان اللي عايزه' : `${POWER_NAME[id]} بتحمي الراية لوحدها`);
        });
    }
  }
  /** With this power in it: where it was, or the nearest free place before the flag. */
  private withPower(plan: Plan, id: PowerId | null, at: number | null): Plan {
    if (!id) return { ...plan, power: null };
    if (!hasPlace(id)) return { ...plan, power: { id, at: null } };
    const bare = { ...plan, power: null };
    const free = (c: number) => canStand(c) && !thingAt(bare, c);
    if (at !== null && free(at)) return { ...plan, power: { id, at } };
    const spot = { x: FIELD.flag.x, y: FIELD.flag.y - 32 };
    const far = (c: number) => Math.hypot(centre(c).x - spot.x, centre(c).y - spot.y);
    const [best] = Array.from({ length: CELLS }, (_, c) => c)
      .filter(free)
      .sort((a, b) => far(a) - far(b));
    return best === undefined ? bare : { ...plan, power: { id, at: best } };
  }
  private toolsAt = 0;
  private ordersAt = 0;

  /** The wall's own picture on its tool. */
  private sample(box: Phaser.GameObjects.Container): void {
    const key = this.land.sample();
    const im = this.make.image({}, false).setTexture(key);
    im.setDisplaySize(36, (36 * im.height) / im.width);
    box.add(im);
  }

  private order(answer: Answer): void {
    this.change({ ...this.plan, answer });
  }
  private change(plan: Plan): void {
    const { defence, scope } = this;
    if (scope === 'region') defence.own = plan;
    else defence.kingdom = plan;
    defence.save(scope, plan);
    this.show();
  }
  private say(words: string): void {
    setKitText(this.hint, words);
  }

  /* ---------------------------------------------------------------- the finger */

  private press(p: Point): void {
    if (this.busy || p.y > this.foot || p.y < 94) return;
    const c = this.at(p);
    if (c < 0) return;
    const thing = thingAt(this.plan, c);
    if (thing && thing.what !== 'wall' && thing.what !== 'fort') {
      this.held = { thing, from: c, at: p, moved: false };
      if (thing.what === 'guard') this.say(`${NAMES[thing.kind]}: اسحبه للمكان اللي عايزه`);
      if (thing.what === 'power') this.say(arDigits(POWER_ABOUT.defence[this.plan.power!.id]));
      this.show();
      return;
    }
    if (!canStand(c)) return this.say('جنب الراية لازم يفضل فاضي');
    if (this.tool === 'wall' || this.tool === 'fort') {
      this.paint = thing ? 'take' : 'put';
      this.brush(c);
      return;
    }
    const { plan } = this;
    if (this.tool === 'power') {
      const id = plan.power?.id;
      if (!id || !hasPlace(id)) return;
      if (thing) return this.say('المكان ده مشغول');
      this.change({ ...plan, power: { id, at: c } });
      play('confirm');
      return;
    }
    const walls = plan.walls.filter((q) => q !== c);
    const fort = plan.fort.filter((q) => q !== c);
    if (this.tool === 'gate') this.change({ ...plan, walls, fort, gate: c });
    else if (plan.traps.length < PIECES.traps)
      this.change({ ...plan, walls, fort, traps: [...plan.traps, c] });
    else return this.say(arDigits(`معاك ${PIECES.traps} فخاخ بس. اسحب واحد منهم`));
    play('confirm');
  }

  private brush(c: number): void {
    if (c === this.last) return;
    this.last = c;
    const { plan } = this;
    const thing = thingAt(plan, c);
    if (this.paint === 'take') {
      if (thing?.what !== 'wall' && thing?.what !== 'fort') return;
      this.change({
        ...plan,
        walls: plan.walls.filter((q) => q !== c),
        fort: plan.fort.filter((q) => q !== c),
      });
      play('page');
      return;
    }
    if (thing || !canStand(c)) return;
    if (this.tool === 'fort') {
      if (plan.fort.length >= PIECES.fort) return this.say('قطع الحصن خلصت. شيل واحدة وحطها هنا');
      this.change({ ...plan, fort: [...plan.fort, c] });
      play('stakes');
      return;
    }
    if (plan.walls.length >= PIECES.walls)
      return this.say(arDigits(`السور خلص: ${PIECES.walls} قطع بس. شيل واحدة وحطها هنا`));
    this.change({ ...plan, walls: [...plan.walls, c] });
    play('stakes');
  }

  private move(p: Point): void {
    if (this.held) {
      this.held.at = p;
      if (this.at(p) !== this.held.from) this.held.moved = true;
      this.show();
    } else if (this.paint && p.y < this.foot) {
      const c = this.at(p);
      if (c >= 0) this.brush(c);
    }
  }

  private release(p: Point): void {
    const { held } = this;
    this.held = this.paint = null;
    this.last = -1;
    if (!held) return;
    const { plan } = this;
    const { thing, from } = held;
    const c = p.y > this.foot ? -1 : this.at(p);
    if (!held.moved || c < 0) {
      // A touch on the gate or a trap with its own tool, or dragged off the land: taken away.
      const off = c < 0 || (thing.what === this.tool && !held.moved);
      if (off && thing.what === 'gate') this.change({ ...plan, gate: null });
      else if (off && thing.what === 'trap')
        this.change({ ...plan, traps: plan.traps.filter((q) => q !== from) });
      else if (c < 0 && thing.what === 'power') this.change({ ...plan, power: null });
      else this.show();
      return;
    }
    const there = thingAt(plan, c);
    if (!canStand(c)) {
      this.say('جنب الراية لازم يفضل فاضي');
      return this.show();
    }
    const swap = thing.what === 'guard' && there?.what === 'guard' ? there.kind : null;
    if (there && !swap) {
      this.say('المكان ده مشغول');
      return this.show();
    }
    play('confirm');
    if (thing.what === 'gate') this.change({ ...plan, gate: c });
    else if (thing.what === 'tower') this.change({ ...plan, tower: c });
    else if (thing.what === 'power') this.change({ ...plan, power: { id: plan.power!.id, at: c } });
    else if (thing.what === 'trap')
      this.change({ ...plan, traps: plan.traps.map((q) => (q === from ? c : q)) });
    else if (thing.what === 'guard')
      this.change({
        ...plan,
        guards: { ...plan.guards, [thing.kind]: c, ...(swap ? { [swap]: from } : {}) },
      });
  }

  /* ---------------------------------------------------------------- what is seen */

  private show(): void {
    const { plan } = this;
    this.land.set({ walls: [...plan.walls, ...plan.fort], gate: plan.gate, tower: plan.tower });
    for (const f of this.figures) f.destroy();
    this.figures = [];
    for (const t of this.badges) t.destroy();
    this.badges = plan.fort.map((c, i) => {
      const p = this.px(centre(c).x, centre(c).y);
      return kitText(this, p.x, p.y - 14, arDigits(String(i + 1)), {
        size: 17,
        bold: true,
        align: 'center',
        // Not built in this region yet: its fort is lower than that.
        color: i < this.defence.region.fort ? '#ffe27a' : '#cbb9a0',
        stroke: '#1b0e06',
      });
    });
    for (const c of plan.traps) {
      const p = this.px(centre(c).x, centre(c).y);
      const im = this.make.image({}, false).setTexture(FX_KEY, String(FX.stakes)).setPosition(p.x, p.y);
      im.setScale(46 / im.width);
      this.men.add(im);
      this.figures.push(im);
    }
    if (plan.power) {
      const { id, at } = plan.power;
      const held = this.held?.thing.what === 'power' && this.held.moved ? this.held.at : null;
      const f = this.px(FIELD.flag.x, FIELD.flag.y);
      const p = held ?? (at === null ? { x: f.x + 44, y: f.y - 34 } : this.px(centre(at).x, centre(at).y));
      const im = this.make.image({}, false).setTexture(powerIcon(id)).setPosition(p.x, p.y);
      im.setDisplaySize(40, 40);
      this.men.add(im);
      this.figures.push(im);
    }
    for (const kind of GUARDS) {
      const p = this.px(centre(plan.guards[kind]).x, centre(plan.guards[kind]).y);
      const held = this.held?.thing.what === 'guard' && this.held.thing.kind === kind;
      // A post with nobody in it now stays marked: his plan holds for any men.
      this.post(kind, p, held || !this.garrison[kind] ? 0.35 : 1);
      if (held) this.post(kind, { x: this.held!.at.x, y: this.held!.at.y - 34 }, 1);
    }
    this.men.sort('y');
    this.lines();
    const spent = {
      wall: PIECES.walls - plan.walls.length,
      fort: PIECES.fort - plan.fort.length,
      gate: plan.gate === null ? 1 : 0,
      trap: PIECES.traps - plan.traps.length,
      power: plan.power ? 0 : 1,
    };
    const top = this.scopeChips.clear();
    this.chip(top, W - 66, 72, 120, 34, this.scope === 'kingdom');
    this.chip(top, W - 194, 72, 126, 34, this.scope === 'region');
    this.follow.setVisible(this.scope === 'region' && !!this.defence.own);
    const g = this.panel.clear();
    this.tools.forEach(([tool, name], i) => {
      setKitText(this.left[tool], arDigits(`${name} ${spent[tool]}`));
      this.chip(g, this.toolX(i), this.toolsAt + 28, this.toolWide - 6, 56, this.tool === tool);
    });
    const gift = this.tool === 'power';
    this.orderBox.setVisible(!gift);
    this.choiceBox.setVisible(gift);
    if (gift) {
      for (const c of this.choices)
        this.chip(g, c.x, this.ordersAt + 17, c.w, 36, (plan.power?.id ?? null) === c.id);
      setKitText(this.about, plan.power ? arDigits(POWER_ABOUT.defence[plan.power.id]) : 'دفاعك من غير قدرة');
      return;
    }
    (['run', 'half', 'stay'] as const).forEach((answer, i) =>
      this.chip(g, W - 66 - i * 129, this.ordersAt + 17, 122, 34, plan.answer === answer),
    );
    setKitText(this.about, ORDERS[plan.answer].about);
  }

  private chip(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    on: boolean,
  ): void {
    g.fillStyle(on ? 0x17877e : 0x4a3019, 1).fillRoundedRect(x - w / 2, y - h / 2, w, h, 9);
    g.lineStyle(on ? 3 : 1.5, on ? 0xffe27a : 0xc9922e, 1).strokeRoundedRect(x - w / 2, y - h / 2, w, h, 9);
  }

  /** Three figures stand for a squad here, looking at the attacker. */
  private post(kind: Kind, p: Point, alpha: number): void {
    const key = soldierTexture(this, RANKS_ATLAS_NAME[kind], false);
    if (!key) return;
    const { dir, flip } = facingOf(180);
    for (const [dx, dy] of [
      [-14, -3],
      [14, -3],
      [0, 6],
    ] as const) {
      const size = kind === 'cavalry' ? 50 : 40;
      const im = this.make
        .image({}, false)
        .setTexture(key, soldierFrameId(dir, 'idle', 0))
        .setOrigin(0.5, FEET)
        .setFlipX(flip)
        .setPosition(p.x + dx, p.y + dy + 6)
        .setDisplaySize(size, size)
        .setAlpha(alpha);
      this.men.add(im);
      this.figures.push(im);
    }
  }

  private lines(): void {
    const { plan } = this;
    const g = this.grid.clear();
    const w = W / GRID.cols;
    const h = this.px(0, 0).y - this.px(0, GRID.tall).y;
    const over = this.held ? this.at(this.held.at) : -1;
    for (let c = 0; c < CELLS; c++) {
      if (!canStand(c)) continue;
      const p = this.px(centre(c).x, centre(c).y);
      const on = c === over && this.held?.moved;
      const good =
        !thingAt(plan, c) || (this.held?.thing.what === 'guard' && thingAt(plan, c)?.what === 'guard');
      g.fillStyle(on ? (good ? 0x35d0bd : 0xef5a43) : 0xfff2cc, on ? 0.55 : 0.1);
      g.fillRoundedRect(p.x - w / 2 + 2, p.y - h / 2 + 2, w - 4, h - 4, 6);
      g.lineStyle(1.2, 0xfff2cc, 0.35).strokeRoundedRect(p.x - w / 2 + 2, p.y - h / 2 + 2, w - 4, h - 4, 6);
    }
    const lifted = this.held?.thing.what === 'tower' && over >= 0 ? over : plan.tower;
    const t = this.px(centre(lifted).x, centre(lifted).y);
    const reach = { w: (TUNE.tower.range / FIELD.wide) * W, h: (h / GRID.tall) * TUNE.tower.range };
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      g.lineStyle(2.5, 0xef5a43, 0.75).lineBetween(
        t.x + Math.cos(a) * reach.w,
        t.y + Math.sin(a) * reach.h,
        t.x + Math.cos(a + 0.09) * reach.w,
        t.y + Math.sin(a + 0.09) * reach.h,
      );
    }
    const { power } = plan;
    if (power && power.id !== 'reaper') {
      const on = this.held?.thing.what === 'power' && over >= 0 ? over : power.at;
      const c = on === null ? FIELD.flag : centre(on);
      const wide = power.id === 'dome' ? POWER.dome.defence.wide : POWER[power.id].wide;
      const p = this.px(c.x, c.y);
      const size = { w: (wide * 2 * W) / FIELD.wide, h: ((wide * 2) / GRID.tall) * h };
      const tint = { storm: 0x9fc4ff, dome: 0x7dfff0, net: 0xffc27a }[power.id];
      g.fillStyle(tint, 0.16).fillEllipse(p.x, p.y, size.w, size.h);
      g.lineStyle(3, tint, 0.9).strokeEllipse(p.x, p.y, size.w, size.h);
    }
    const f = this.px(FIELD.flag.x, FIELD.flag.y);
    g.fillStyle(0xef5a43, 0.2).fillEllipse(f.x, f.y, 92, 62);
    g.lineStyle(3, 0xef5a43, 0.8).strokeEllipse(f.x, f.y, 92, 62);
  }

  override update(): void {
    const f = this.px(FIELD.flag.x, FIELD.flag.y);
    banner(this.flag.clear(), f.x - 6, f.y + 4, 24, 0xef5a43, this.time.now);
  }

  /* ---------------------------------------------------------------- trying it */

  /** Every habit of the computer attacks once, one battle a frame, out of sight. */
  private test(): void {
    if (this.busy) return;
    this.busy = true;
    const cover = this.add.rectangle(0, 0, W, this.h, 0x160804, 0.6).setOrigin(0).setInteractive();
    const words = kitText(this, W / 2, this.h / 2 - 40, ' ', {
      size: 24,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#1b0e06',
    });
    const names = Object.keys(HABITS);
    const seed = newSeed();
    const done: Try[] = [];
    const next = () => {
      const name = names[done.length];
      if (!name) {
        words.destroy();
        cover.destroy();
        this.report(done, seed);
        return;
      }
      setKitText(words, arDigits(`هجوم ${done.length + 1} من ${names.length}`));
      this.time.delayedCall(20, () => {
        done.push(lead(this.setup(), seed, HABITS[name]!));
        next();
      });
    };
    next();
  }

  private battle(mode: 'watch' | 'try', seed: number, orders: readonly Order[]): void {
    const fight: Fight = {
      mode,
      setup: this.setup(),
      seed,
      orders,
      owner: mode === 'watch',
      known: true,
      title: 'الكمبيوتر بيهاجم أرضك',
      back: this.back,
    };
    this.scene.start('assault', fight);
  }

  private report(done: readonly Try[], seed: number): void {
    const lost = done.filter((d) => d.b.won);
    const held = done.length - lost.length;
    this.tested = { held, of: done.length };
    play(held >= done.length / 2 ? 'win' : 'lose');
    const all = [
      this.add.rectangle(0, 0, W, this.h, 0x160804, 0.6).setOrigin(0).setInteractive(),
    ] as Phaser.GameObjects.GameObject[];
    const tall = 376;
    const y = (this.h - tall) / 2;
    const before = new Set(this.children.list);
    kitPanel(this, 14, y, W - 28, tall, 'paper');
    const line = (dy: number, text: string, size: number, color: string, display = false) =>
      kitText(this, W / 2, y + dy, arDigits(text), {
        size,
        color,
        align: 'center',
        width: W - 80,
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    const ink = COLORS.ink;
    const home = Math.round(done.reduce((n, d) => n + menLeft(d.b), 0) / done.length);
    line(50, `صد ${held} من ${done.length}`, 38, held >= done.length / 2 ? '#2f7a35' : '#a5352b', true);
    line(88, 'هجمات الكمبيوتر. اللاعب الشاطر أصعب', 15, COLORS.inkSoft);
    line(124, `المهاجم بيرجع بـ ${home} من ${menIn(ARMY)} جندي`, 16, ink);
    line(150, `البرج اتاخد في ${done.filter((d) => d.b.tower.mine).length} من ${done.length}`, 16, ink);
    line(176, `البوابة وقعت في ${done.filter((d) => d.b.gate.open).length} من ${done.length}`, 16, ink);
    line(
      202,
      `الفخاخ اشتغلت في ${done.filter((d) => d.b.traps.some((t) => t.sprung)).length} من ${done.length}`,
      16,
      ink,
    );
    const worst = [...lost].sort((p, q) => menLeft(q.b) - menLeft(p.b))[0] ?? done[0]!;
    plate(this, {
      x: W / 2,
      y: y + tall - 128,
      w: 270,
      h: 52,
      label: lost.length ? 'اتفرج على اللي كسرك' : 'اتفرج على هجوم',
      color: 'blue',
      size: 20,
      onTap: () => {
        this.battle('watch', seed, worst.orders);
      },
    });
    plate(this, {
      x: W / 2,
      y: y + tall - 62,
      w: 200,
      h: 48,
      label: 'عدّل دفاعك',
      color: 'red',
      size: 20,
      onTap: () => {
        for (const o of all) o.destroy();
        this.busy = false;
      },
    });
    all.push(...this.children.list.filter((o) => !before.has(o)));
  }
}
