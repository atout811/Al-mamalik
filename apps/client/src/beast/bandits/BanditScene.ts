/**
 * Trial: hand-played bandit ambush in a desert canyon pass. `raid.ts` holds the pure rules and numbers; this scene
 * renders the pass, the living shield gate, the kill box, closing warning rings, one-time hand lessons, and all
 * seven squad strikes.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { loadGameArt } from '../../ui/gameArt.ts';
import { COLORS, kitButton, kitPanel, kitText, prepareKit, setKitText } from '../../ui/kit/index.ts';
import { play, prepare, setBattleMusic } from '../../ui/sound.ts';
import { beastArt } from '../beastLayer.ts';
import { Clock, linear } from '../turns/clock.ts';
import { Effects, FX, FX_KEY, makeTextures } from '../turns/fx.ts';
import { Lesson, type Gesture } from '../turns/pad.ts';
import { Cast, type RoadLayout } from './cast.ts';
import { chooseBanditPicks } from './pick.ts';
import {
  boxBandits,
  canUseSquad,
  chiefOf,
  drainEvents,
  holdGate,
  isGateBroken,
  newRaid,
  outcome,
  PICKS,
  RAID,
  seeded,
  squadCdLeft,
  SQUADS,
  stepRaid,
  fireSquad,
  type Raid,
  type RaidEvent,
  type Rng,
  type Squad,
} from './raid.ts';
import { ACTS, iconKey, NAMES, SKILL_ART } from './words.ts';

const WIDTH = 390;
const GOOD = '#ffe27a';
const FAIR = '#ffffff';
const BAD = '#ff8c6a';
const DARK = 0x2a1206;
const GOLD = 0xffd257;

type Lore = 'open' | 'strike' | 'axeman' | 'rider' | 'chief';

interface SquadCardUI {
  readonly squad: Squad;
  readonly box: Phaser.GameObjects.Container;
  readonly rim: Phaser.GameObjects.Graphics;
  readonly cdMask: Phaser.GameObjects.Graphics;
  readonly cdText: Phaser.GameObjects.Text;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export class BanditScene extends Phaser.Scene {
  private h = 800;
  private layout!: RoadLayout;
  private dockTop = 660;
  private gripY = 610;

  readonly clock = new Clock();
  raid: Raid = newRaid();
  rng: Rng = seeded(1);
  private running = false;
  private finished = false;
  private tries = 0;
  picks: readonly Squad[] = [];

  private world!: Phaser.GameObjects.Container;
  private canyon!: Phaser.GameObjects.Graphics;
  private floorFx!: Phaser.GameObjects.Graphics;
  private groundBox!: Phaser.GameObjects.Container;
  private actorBox!: Phaser.GameObjects.Container;
  private markBox!: Phaser.GameObjects.Container;
  private fxBox!: Phaser.GameObjects.Container;
  private warn!: Phaser.GameObjects.Graphics;
  private flash!: Phaser.GameObjects.Rectangle;

  private hud!: Phaser.GameObjects.Container;
  private topBar!: Phaser.GameObjects.Graphics;
  private topTitle!: Phaser.GameObjects.Text;
  private menText!: Phaser.GameObjects.Text;
  private gateText!: Phaser.GameObjects.Text;
  private gateBar!: Phaser.GameObjects.Graphics;
  private gripBox!: Phaser.GameObjects.Container;
  private gripRing!: Phaser.GameObjects.Graphics;
  private gripMedal!: Phaser.GameObjects.Image;
  private gripIcon!: Phaser.GameObjects.Image;
  private gripLabel!: Phaser.GameObjects.Text;
  private dock!: Phaser.GameObjects.Container;
  private cards: SquadCardUI[] = [];

  cast!: Cast;
  fx!: Effects;
  lesson!: Lesson;
  readonly learned = new Set<Lore>();
  /** Active touch pointers holding the gate shut. */
  private readonly gatePointers = new Set<number>();
  private awaited: { on: 'press' | 'lift'; from: number; done: () => void } | null = null;

  private camShake = 0;
  private fireEmit = 0;
  private spearImages: Phaser.GameObjects.Image[] = [];
  private chiefTrail = 1;
  private gateShown = 1;

  constructor() {
    super('bandits');
  }

  preload(): void {
    this.load.image('turn-stage', beastArt('stage'));
    this.load.image('turn-medal', beastArt('turns/medal'));
    this.load.image('turn-hand', beastArt('turns/hand'));
    this.load.image(FX_KEY, '/assets/v6/battle-fx.webp');
    for (const s of SQUADS) {
      this.load
        .atlas(`v6c:${s}`, `/assets/v6/characters/${s}.webp`, `/assets/v6/characters/${s}.json`)
        .image(iconKey(s), `/assets/ui/painted/battle/skills/${SKILL_ART[s]}.webp`);
    }
    loadGameArt(this, { groups: ['ui'] });
  }

  create(): void {
    prepareKit(this);
    makeTextures(this);
    const zoom = this.scale.width / WIDTH;
    this.h = this.scale.height / zoom;
    this.cameras.main.setOrigin(0, 0).setZoom(zoom).setBackgroundColor('#c07a3a');

    // Vertical layout adapts cleanly from 360x640 (h~693) to 390x844 (h~844) and 430x932 (h~845).
    const cardH = 132;
    this.dockTop = this.h - cardH - 10;
    this.gripY = this.dockTop - 37;
    const roadTop = 74;
    const roadBottom = this.gripY - 34;
    const gateY = roadTop + (roadBottom - roadTop) * RAID.road.gate;
    const campY = roadTop + (roadBottom - roadTop) * RAID.road.camp - 10;
    this.layout = {
      w: WIDTH,
      roadTop,
      roadBottom,
      gateY,
      campY,
      roadHalf: 132,
    };

    this.world = this.add.container(0, 0);
    this.buildBackdrop();
    this.canyon = this.add.graphics();
    this.floorFx = this.add.graphics();
    this.groundBox = this.add.container(0, 0);
    this.actorBox = this.add.container(0, 0);
    this.markBox = this.add.container(0, 0);
    this.fxBox = this.add.container(0, 0);
    this.world.add([this.canyon, this.floorFx, this.groundBox, this.actorBox, this.markBox, this.fxBox]);

    this.fx = new Effects(this, this.clock, this.fxBox, this.groundBox);
    this.cast = new Cast(this, this.actorBox, this.groundBox, this.markBox, this.layout);
    this.drawCanyon();

    // Soft vignette frame matching the scorpion trial.
    this.add.image(WIDTH / 2, this.h / 2, 'turn-edge').setDisplaySize(WIDTH * 1.5, this.h * 1.25);
    this.warn = this.add.graphics();
    this.flash = this.add.rectangle(0, 0, WIDTH, this.h, 0xffffff).setOrigin(0).setAlpha(0);

    this.buildHud();
    this.lesson = new Lesson(this, WIDTH, this.h);
    this.wireInput(zoom);
    this.showTitle();
  }

  private buildBackdrop(): void {
    const w = 440;
    const h = w * 1.5;
    const top = -26 + Math.max(0, this.h - 640) * 0.1;
    const x = WIDTH / 2;
    const sky = this.add
      .image(x, top + 2, 'turn-stage')
      .setOrigin(0.5, 1)
      .setDisplaySize(w, h)
      .setFlipY(true);
    const under = this.add
      .image(x, top + h - 2, 'turn-stage')
      .setOrigin(0.5, 0)
      .setDisplaySize(w, h)
      .setFlipY(true);
    const main = this.add.image(x, top, 'turn-stage').setOrigin(0.5, 0).setDisplaySize(w, h);
    this.world.add([sky, under, main]);
  }

  /** Canyon cliffs narrowing into the gate bottleneck, opening into the kill box courtyard. */
  private drawCanyon(): void {
    const g = this.canyon.clear();
    const { w, roadTop, gateY, campY } = this.layout;

    // Faint dashed gate threshold line across the pass.
    g.lineStyle(4, 0x3e1e0c, 0.35).lineBetween(82, gateY + 6, w - 82, gateY + 6);

    // Left and right canyon rock buttresses framing the narrow pass at gateY.
    const rock = (side: -1 | 1) => {
      const edge = side < 0 ? 0 : w;
      const inX = (d: number) => (side < 0 ? d : w - d);
      // Outer dark shadow cliff.
      g.fillStyle(0x4a2310, 0.92).fillPoints(
        [
          new Phaser.Math.Vector2(edge, roadTop - 40),
          new Phaser.Math.Vector2(inX(54), roadTop - 40),
          new Phaser.Math.Vector2(inX(68), gateY - 38),
          new Phaser.Math.Vector2(inX(84), gateY + 4),
          new Phaser.Math.Vector2(inX(64), gateY + 48),
          new Phaser.Math.Vector2(inX(34), campY + 30),
          new Phaser.Math.Vector2(edge, campY + 60),
        ],
        true,
      );
      // Warm sunlit rock face.
      g.fillStyle(0x8c4d24, 1).fillPoints(
        [
          new Phaser.Math.Vector2(edge, roadTop - 40),
          new Phaser.Math.Vector2(inX(46), roadTop - 40),
          new Phaser.Math.Vector2(inX(58), gateY - 36),
          new Phaser.Math.Vector2(inX(74), gateY + 2),
          new Phaser.Math.Vector2(inX(54), gateY + 42),
          new Phaser.Math.Vector2(inX(26), campY + 20),
          new Phaser.Math.Vector2(edge, campY + 46),
        ],
        true,
      );
      // Weathered stone gate bastion anchoring the shield wall on each cliff side.
      const bx = side < 0 ? 10 : w - 68;
      g.fillStyle(0x5c2e14, 0.95).fillRoundedRect(bx, gateY - 22, 58, 44, 6);
      g.fillStyle(0xa86734, 0.95).fillRoundedRect(bx + 4, gateY - 18, 50, 34, 4);
      g.lineStyle(2.5, 0x2a1206, 0.8).strokeRoundedRect(bx, gateY - 22, 58, 44, 6);
      g.lineStyle(2, 0xd49654, 0.65).lineBetween(bx + 8, gateY - 12, bx + 50, gateY - 12);
    };
    rock(-1);
    rock(1);
  }

  private buildHud(): void {
    this.hud = this.add.container(0, 0);
    this.topBar = this.add.graphics();
    this.topTitle = kitText(this, WIDTH / 2, 18, 'الغارة', {
      size: 20,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2a1206',
    });
    this.menText = kitText(this, WIDTH - 26, 62, arDigits(39), {
      size: 16,
      bold: true,
      color: COLORS.cream,
      align: 'start',
      stroke: '#2a1206',
    }).setOrigin(1, 0.5);
    this.gateText = kitText(this, 26, 62, arDigits(100), {
      size: 16,
      bold: true,
      color: COLORS.cream,
      align: 'end',
      stroke: '#2a1206',
    }).setOrigin(0, 0.5);

    this.gateBar = this.add.graphics();

    // Compact thumb grip medal centered between camp line and the three squad cards.
    this.gripRing = this.add.graphics();
    this.gripMedal = this.add.image(0, 0, 'turn-medal').setDisplaySize(64, 64);
    this.gripIcon = this.add.image(0, 0, iconKey('sanad')).setDisplaySize(38, 38);
    this.gripLabel = kitText(this, 0, 0, 'مقفولة', {
      size: 15,
      font: 'display',
      color: GOOD,
      align: 'center',
      stroke: '#2a1206',
    }).setPosition(84, 0);
    this.gripBox = this.add.container(WIDTH / 2, this.gripY, [
      this.gripRing,
      this.gripMedal,
      this.gripIcon,
      this.gripLabel,
    ]);

    this.dock = this.add.container(0, 0);
    this.hud.add([
      this.topBar,
      this.topTitle,
      this.menText,
      this.gateText,
      this.gateBar,
      this.gripBox,
      this.dock,
    ]);
    this.hud.setAlpha(0);
  }

  private buildSquadDock(): void {
    this.dock.removeAll(true);
    this.cards = [];
    const cardW = 118;
    const cardH = 132;
    this.raid.picked.forEach((squad, idx) => {
      // Right-to-left card layout matching TurnScene.
      const x = WIDTH / 2 + (1 - idx) * 125;
      const y = this.dockTop;
      const rim = this.add.graphics();
      const cdMask = this.add.graphics();
      const cdText = kitText(this, 0, 58, ' ', {
        size: 32,
        font: 'display',
        color: COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      }).setVisible(false);
      const box = this.add.container(x, y, [
        kitPanel(this, -cardW / 2, 0, cardW, cardH, 'paper'),
        this.add.image(0, 69, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906).setDisplaySize(70, 70),
        this.add.image(22 - cardW / 2, 22, iconKey(squad)).setDisplaySize(34, 34),
        kitText(this, 0, 84, NAMES[squad], { size: 18, font: 'display', color: COLORS.ink, align: 'center' }),
        kitText(this, 0, 104, ACTS[squad], { size: 12, bold: true, color: COLORS.inkSoft, align: 'center' }),
        cdMask,
        cdText,
        rim,
      ]);
      this.dock.add(box);
      this.cards.push({ squad, box, rim, cdMask, cdText, x, y, w: cardW, h: cardH });
    });
  }

  private wireInput(zoom: number): void {
    const toPoint = (p: Phaser.Input.Pointer) => ({ x: p.x / zoom, y: p.y / zoom });

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const pt = toPoint(p);
      if (this.awaited) {
        if (this.answerLesson('press')) {
          if (pt.y < this.dockTop && this.running) {
            this.gatePointers.add(p.id);
            holdGate(this.raid, true);
          } else if (this.running) {
            this.tryTapCard(pt);
          }
        }
        return;
      }
      if (!this.running || this.finished) return;
      if (pt.y >= this.dockTop - 4) {
        this.tryTapCard(pt);
        return;
      }
      this.gatePointers.add(p.id);
      holdGate(this.raid, true);
    });

    const release = (p: Phaser.Input.Pointer) => {
      const wasGate = this.gatePointers.delete(p.id);
      if (this.awaited) {
        if (this.answerLesson('lift')) {
          if (this.running && this.gatePointers.size === 0) holdGate(this.raid, false);
        }
        return;
      }
      if (wasGate && this.running && !this.finished && this.gatePointers.size === 0) {
        holdGate(this.raid, false);
      }
    };
    this.input.on('pointerup', release).on('pointerupoutside', release).on('pointercancel', release);
  }

  private tryTapCard(pt: { x: number; y: number }): void {
    const hit = this.cards.find(
      (c) =>
        pt.x >= c.x - c.w / 2 - 4 && pt.x <= c.x + c.w / 2 + 4 && pt.y >= c.y - 4 && pt.y <= c.y + c.h + 4,
    );
    if (!hit) return;
    if (!canUseSquad(this.raid, hit.squad)) {
      play('tap');
      this.tweens.add({ targets: hit.box, scale: { from: 0.95, to: 1 }, duration: 120 });
      return;
    }
    this.tweens.add({ targets: hit.box, scale: { from: 0.9, to: 1 }, duration: 180 });
    fireSquad(this.raid, hit.squad);
    this.handleEvents(drainEvents(this.raid));
  }

  /* ------------------------------------------------------------ lessons */

  private teach(
    lore: Lore,
    spot: { x: number; y: number; r: number },
    big: string,
    small: string,
    how: Gesture,
  ): Promise<void> {
    this.learned.add(lore);
    this.clock.paused = true;
    this.camShake = 0;
    this.lesson.show(spot, big, small, how);
    // If asking to lift while no finger is currently held, accept a press too so it never deadlocks.
    const want: 'press' | 'lift' = how === 'lift' && this.gatePointers.size > 0 ? 'lift' : 'press';
    return new Promise((done) => {
      this.awaited = { on: want, from: performance.now() + 200, done };
    });
  }

  private answerLesson(on: 'press' | 'lift'): boolean {
    const a = this.awaited;
    if (!a) return true;
    if (on !== a.on) {
      // Allow a press to clear a lift lesson if the player has no finger down.
      if (!(a.on === 'lift' && on === 'press' && this.gatePointers.size === 0)) return false;
    }
    if (on === 'press' && performance.now() < a.from) return false;
    this.awaited = null;
    this.clock.paused = false;
    this.lesson.hide();
    a.done();
    return true;
  }

  private checkLessons(): void {
    if (this.awaited || this.clock.paused || !this.running) return;
    const r = this.raid;
    const { gateY } = this.layout;

    // 1. First raiders reach the closed gate: teach lifting to open the kill box.
    if (!this.learned.has('open') && r.bandits.some((b) => b.state === 'wait')) {
      void this.teach(
        'open',
        { x: WIDTH / 2, y: gateY, r: 66 },
        'افتح البوابة!',
        'سيب صباعك يدخلوا المصيدة',
        'lift',
      ).then(() => {
        this.gatePointers.clear();
        holdGate(this.raid, false);
      });
      return;
    }

    // 2. First bandits enter the kill box: teach tapping a squad card!
    if (!this.learned.has('strike') && boxBandits(r).length >= 2) {
      void this.teach(
        'strike',
        { x: WIDTH / 2, y: this.dockTop + 64, r: 72 },
        'اضرب اللي جوه!',
        'اختار فرقة تضرب المصيدة',
        'tap',
      );
      return;
    }

    // 3. First Axeman winding up against the closed gate: teach lifting in time!
    const axe = r.bandits.find((b) => b.kind === 'axeman' && b.state === 'windup' && b.until - r.now <= 440);
    if (!this.learned.has('axeman') && axe) {
      void this.teach(
        'axeman',
        { x: WIDTH / 2, y: gateY, r: 68 },
        'سيب دلوقتي!',
        'الفأس هيكسر الدروع',
        'lift',
      ).then(() => {
        this.gatePointers.clear();
        holdGate(this.raid, false);
      });
      return;
    }

    // 4. First Rider charging down the road: teach shutting the gate!
    const rider = r.bandits.find(
      (b) => b.kind === 'rider' && b.state === 'charging' && b.y >= 0.08 && b.y < RAID.road.gate - 0.05,
    );
    if (!this.learned.has('rider') && rider) {
      void this.teach(
        'rider',
        { x: WIDTH / 2, y: gateY, r: 68 },
        'اقفل البوابة!',
        'خيّال داخل بسرعة',
        'hold',
      ).then(() => {
        holdGate(this.raid, true);
      });
      return;
    }

    // 5. Bandit Chief arrives outside the gate: spotlight him without spoiling the plan.
    const chief = chiefOf(r);
    if (!this.learned.has('chief') && chief && chief.y >= 0.14) {
      const p = this.cast.toScreen(chief.x, chief.y);
      void this.teach(
        'chief',
        { x: p.x, y: p.y - 26, r: 62 },
        'الزعيم وصل!',
        'واقف بره بيراقب البوابة',
        'tap',
      );
    }
  }

  /* ------------------------------------------------------------- pages */

  private showTitle(): void {
    this.cast.enlistCamp(['sanad', 'shoela', 'watar']);
    this.cast.sync(this.raid, 0);
    this.showCard(
      'كمين الممر',
      [
        { icon: iconKey('sanad'), text: 'صباعك هو البوابة: دوس تقفلها، سيب تتفتح.' },
        { icon: iconKey('shoela'), text: 'دخّل العصابة المصيدة واضربها بفرقك.' },
      ],
      'يلا',
    );
  }

  private showCard(
    title: string,
    lines: readonly (string | { icon: string; text: string })[],
    button: string,
  ): void {
    const w = 332;
    const texts = lines.map((l) =>
      kitText(this, WIDTH / 2 - (typeof l === 'string' ? 0 : 30), 0, typeof l === 'string' ? l : l.text, {
        size: 17,
        bold: true,
        color: COLORS.ink,
        align: 'center',
        width: w - (typeof l === 'string' ? 56 : 136),
      }),
    );
    const tall = (i: number) =>
      Math.max((texts[i] as { height: number }).height, typeof lines[i] === 'string' ? 0 : 56);
    const h = texts.reduce((n, _, i) => n + tall(i) + 12, 0) + 188;
    const top = Math.max(54, (this.h - h) / 2);
    const box = this.add.container(0, 0);
    box.add([
      kitPanel(this, (WIDTH - w) / 2, top, w, h, 'banner'),
      kitText(this, WIDTH / 2, top + 46, title, {
        size: 32,
        font: 'display',
        color: COLORS.ink,
        align: 'center',
      }),
    ]);
    let y = top + 78;
    texts.forEach((t, i) => {
      const line = lines[i];
      const mid = y + tall(i) / 2;
      box.add(t.setY(mid));
      if (line && typeof line !== 'string') {
        box.add(this.add.image(WIDTH / 2 + w / 2 - 64, mid, line.icon).setDisplaySize(54, 54));
      }
      y += tall(i) + 12;
    });
    let used = false;
    box.add(
      kitButton(this, {
        x: WIDTH / 2,
        y: top + h - 62,
        w: 190,
        label: button,
        color: 'red',
        onTap: () => {
          if (used) return;
          used = true;
          this.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
          void this.prepare();
        },
      }),
    );
    box.setAlpha(0);
    this.tweens.add({ targets: box, alpha: 1, duration: 240 });
  }

  private async prepare(): Promise<void> {
    this.running = false;
    this.finished = false;
    this.hud.setAlpha(0);
    this.cast.clearFoes();
    this.clearSpears();
    const initial = this.picks.length === PICKS ? this.picks : (['sanad', 'shoela', 'watar'] as const);
    this.cast.enlistCamp(initial);
    this.picks = await chooseBanditPicks(this, this.h, this.picks, (chosen) => {
      if (chosen.length) this.cast.enlistCamp(chosen);
    });
    this.startRaid();
  }

  private startRaid(): void {
    this.tries += 1;
    this.rng = seeded(Date.now() + this.tries * 97);
    this.raid = newRaid(this.picks, this.rng);
    this.gatePointers.clear();
    this.chiefTrail = 1;
    this.gateShown = 1;
    this.cast.clearFoes();
    this.cast.enlistCamp(this.raid.picked);
    this.buildSquadDock();
    this.clearSpears();
    this.running = true;
    this.finished = false;
    this.clock.scale = 1;
    this.clock.paused = false;

    setBattleMusic(true);
    prepare([
      'brace',
      'hitHeavy',
      'breach',
      'shieldWall',
      'aimed',
      'slash',
      'arrows',
      'arrowsHit',
      'charge',
      'stakes',
      'burst',
      'hit',
      'clash',
      'heal',
      'potThrow',
      'potSmash',
      'fireTrap',
      'horn',
      'win',
      'lose',
      'tap',
    ]);
    play('horn');
    this.tweens.add({ targets: this.hud, alpha: 1, duration: 240 });
    this.fx.word(WIDTH / 2, this.layout.gateY + 46, 'العصابة جاية!', GOOD, 34, 1100);
  }

  /* ------------------------------------------------------------- loop */

  override update(_time: number, delta: number): void {
    const dt = this.clock.step(delta);
    this.fx.step(dt);
    this.lesson.step(delta);
    this.flash.setAlpha(Math.max(0, this.flash.alpha - delta / 360));
    this.camShake = Math.max(0, this.camShake - delta / 26);
    const sx = (Math.random() - 0.5) * this.camShake;
    const sy = (Math.random() - 0.5) * this.camShake;
    this.world.setPosition(sx, sy);

    if (this.running && !this.finished && dt > 0) {
      stepRaid(this.raid, dt, this.rng);
      this.handleEvents(drainEvents(this.raid));
      this.checkLessons();
      if (outcome(this.raid)) {
        void this.endRaid();
      }
    }

    this.cast.sync(this.raid, dt);
    this.drawFloorEffects(dt);
    this.drawWarnings();
    if (this.hud.alpha > 0.01) {
      this.drawHud(delta);
      this.drawCards();
    }
  }

  private boom(shake: number, freeze: number, flash = 0, color = 0xffffff): void {
    this.camShake = Math.max(this.camShake, shake);
    this.clock.freeze(freeze);
    if (flash) this.flash.setFillStyle(color).setAlpha(flash);
    if (shake > 14 && typeof navigator.vibrate === 'function') navigator.vibrate(25);
  }

  private handleEvents(events: readonly RaidEvent[]): void {
    const { gateY } = this.layout;
    for (const e of events) {
      if (e.kind === 'gate_slam') {
        play(e.fumble ? 'hit' : 'shieldWall');
        this.cast.joltGate(e.fumble ? 1 : 0.45);
        if (e.fumble) {
          this.fx.word(WIDTH / 2, gateY - 26, 'الدروع اتلخبطت!', BAD, 24, 700);
        } else {
          this.fx.ring(WIDTH / 2, gateY + 2, 220, 0xffe27a, 280, 0.3);
        }
      } else if (e.kind === 'gate_open') {
        play('tap');
      } else if (e.kind === 'gate_hit') {
        play(e.broken ? 'breach' : 'hitHeavy');
        this.cast.joltGate(1.2);
        this.boom(e.broken ? 22 : 13, e.broken ? 110 : 50, e.broken ? 0.4 : 0.16, 0xff3a1a);
        this.fx.put(e.broken ? FX.broken : FX.rocks, WIDTH / 2, gateY, {
          size: e.broken ? 140 : 96,
          life: 440,
        });
        this.fx.dust(WIDTH / 2, gateY + 10, e.broken ? 10 : 5, 80, 46);
        if (e.broken) {
          this.fx.word(WIDTH / 2, gateY - 24, 'البوابة اتكسرت!', BAD, 36, 1100);
          this.fx.word(WIDTH / 2, gateY + 24, `-${arDigits(RAID.gate.shatterMenLoss)} جنود`, BAD, 24, 950);
        }
      } else if (e.kind === 'gate_reform') {
        play('shieldWall');
        this.fx.ring(WIDTH / 2, gateY, 260, 0x8ffbea, 420, 0.32);
        this.fx.word(WIDTH / 2, gateY - 20, 'البوابة رجعت!', GOOD, 26, 850);
      } else if (e.kind === 'axe_whiff') {
        const p = this.cast.toScreen(e.x, e.y);
        play('clash');
        this.boom(7, 45);
        this.fx.dust(p.x, p.y, 6, 48, 34);
        this.fx.sparks(p.x, p.y - 16, 14, 0xffe08a);
        this.fx.word(p.x, p.y - 54, 'فاتته! مكشوف', GOOD, 26, 900);
      } else if (e.kind === 'rider_slam') {
        const p = this.cast.toScreen(e.x, e.y);
        play('brace');
        play('hitHeavy');
        this.cast.joltGate(1);
        this.boom(16, 95, 0.32, 0xffe27a);
        this.fx.put(FX.star, WIDTH / 2, gateY, { size: 170, life: 300 });
        this.fx.sparks(p.x, p.y - 20, 24, 0xffe27a);
        this.fx.word(WIDTH / 2, gateY + 64, 'صدّة!', GOOD, 36, 750);
        this.fx.word(p.x, p.y + 12, arDigits(e.damage), GOOD, 24, 650);
      } else if (e.kind === 'rider_impale') {
        const p = this.cast.toScreen(e.x, e.y);
        play('stakes');
        play('hitHeavy');
        this.boom(16, 95, 0.28, 0xffe27a);
        this.fx.put(FX.splinters, p.x, p.y, { size: 120, life: 420 });
        this.fx.sparks(p.x, p.y - 20, 20, 0xffe27a);
        this.fx.word(p.x, gateY + 72, 'في الرماح!', GOOD, 32, 800);
        this.fx.word(p.x, p.y + 12, arDigits(e.damage), GOOD, 26, 700);
      } else if (e.kind === 'rider_block') {
        play('brace');
        this.cast.joltGate(0.9);
        this.boom(10, 40);
        this.fx.dust(WIDTH / 2, gateY, 6, 60, 38);
      } else if (e.kind === 'chief_arrive') {
        play('horn');
        play('breach');
        this.boom(14, 70, 0.25, 0xff5a2a);
        if (this.learned.has('chief')) {
          this.fx.word(WIDTH / 2, gateY + 64, 'زعيم العصابة!', BAD, 34, 1000);
        }
      } else if (e.kind === 'chief_lured') {
        play('horn');
        this.fx.word(WIDTH / 2, gateY - 46, 'الزعيم داخل!', GOOD, 30, 850);
      } else if (e.kind === 'chief_trapped') {
        play('brace');
        play('shieldWall');
        this.boom(18, 110, 0.35, 0xffe27a);
        this.fx.ring(WIDTH / 2, gateY + 46, 300, 0xffd257, 460, 0.38);
        this.fx.word(WIDTH / 2, gateY + 34, 'اتحبس!', GOOD, 46, 1100);
      } else if (e.kind === 'chief_escaped') {
        play('breach');
        this.fx.word(WIDTH / 2, gateY - 26, 'الزعيم هرب!', BAD, 32, 950);
      } else if (e.kind === 'camp_hit') {
        const p = this.cast.toScreen(e.x, RAID.road.camp);
        play('hitHeavy');
        play('breach');
        this.boom(15, 65, 0.3, 0xff2e1a);
        this.fx.put(FX.slash, p.x, p.y - 16, { size: 110, life: 260 });
        this.fx.word(p.x, p.y - 44, `-${arDigits(e.lost)}`, BAD, 34, 950);
      } else if (e.kind === 'bandit_die') {
        const p = this.cast.toScreen(e.x, e.y);
        this.fx.dust(p.x, p.y, e.bandit === 'chief' ? 14 : 4, e.bandit === 'chief' ? 110 : 34, 34);
        if (e.bandit === 'chief') {
          this.fx.put(FX.burst, p.x, p.y - 24, { size: 220, life: 520 });
          this.fx.sparks(p.x, p.y - 20, 36, 0xffe27a);
        }
      } else if (e.kind === 'burn_tick') {
        if (e.hits > 0) {
          this.fx.word(
            WIDTH / 2 + (Math.random() - 0.5) * 80,
            (gateY + this.layout.campY) / 2,
            arDigits(e.damage),
            '#ffb04a',
            22,
            560,
          );
        }
      } else if (e.kind === 'squad_use') {
        this.playSquadFx(e);
      }
    }
  }

  private playSquadFx(e: Extract<RaidEvent, { kind: 'squad_use' }>): void {
    const { gateY, campY } = this.layout;
    const midY = (gateY + campY) / 2;
    this.cast.animateSquad(e.squad, this.raid.now, e.squad === 'watar' ? 'attack' : 'skill', 560);

    if (e.empty) {
      play('tap');
      this.fx.word(WIDTH / 2, midY, 'المصيدة فاضية!', BAD, 24, 720);
      return;
    }

    if (e.squad === 'shoela') {
      play('potThrow');
      play('potSmash');
      play('fireTrap');
      this.boom(10, 45);
      for (let i = 0; i < 4; i++) {
        const tx = WIDTH / 2 + (i - 1.5) * 58;
        const ty = midY + (i % 2 ? -22 : 20);
        this.fx.put(FX.burst, tx, ty, { size: 120, life: 380 });
        this.fx.put(FX.pool, tx, ty + 14, { size: 110, life: 2800, grow: 1.05 }, this.groundBox);
      }
    } else if (e.squad === 'watar') {
      play('arrows');
      play('arrowsHit');
      this.boom(7, 30);
      const targets = boxBandits(this.raid);
      const spots = targets.length
        ? targets.map((b) => this.cast.toScreen(b.x, b.y))
        : [{ x: WIDTH / 2, y: midY }];
      for (let i = 0; i < 10; i++) {
        const to = spots[i % spots.length] as { x: number; y: number };
        this.launchArrow(
          { x: WIDTH / 2 + (i - 4.5) * 26, y: campY - 12 },
          { x: to.x + (Math.random() - 0.5) * 34, y: to.y - 16 + (Math.random() - 0.5) * 24 },
          i * 22,
        );
      }
    } else if (e.squad === 'sakhr') {
      play('stakes');
      play('clash');
      this.boom(11, 55);
      this.spawnSpears();
      this.fx.put(FX.splinters, WIDTH / 2, gateY + 46, { size: 140, life: 420 });
    } else if (e.squad === 'haddam') {
      play('charge');
      play('hitHeavy');
      this.boom(18, 95, 0.25, 0xffe27a);
      this.fx.put(FX.slash, WIDTH / 2 - 42, midY - 12, { size: 140, life: 260, turn: -0.6 });
      this.fx.put(FX.slash, WIDTH / 2 + 42, midY + 8, { size: 140, life: 260, turn: 0.6 });
      this.fx.put(FX.rocks, WIDTH / 2, midY, { size: 180, life: 420 });
      this.fx.sparks(WIDTH / 2, midY, 22, 0xffe27a);
    } else if (e.squad === 'barq') {
      play('charge');
      play('clash');
      this.boom(14, 70);
      this.sweepCavalry(midY);
    } else if (e.squad === 'sanad') {
      play('shieldWall');
      play('brace');
      if (e.heal > 0) play('heal');
      this.boom(11, 50);
      this.fx.ring(WIDTH / 2, gateY + 18, 320, 0x8ffbea, 460, 0.36);
      if (e.repair > 0) this.fx.word(WIDTH / 2, gateY - 30, `البوابة +${arDigits(e.repair)}`, GOOD, 24, 820);
    } else if (e.squad === 'balsam') {
      play('heal');
      play('aimed');
      for (let i = 0; i < 6; i++) {
        this.fx.put(FX.heal, WIDTH / 2 + (i - 2.5) * 44, campY - 10, {
          size: 56,
          grow: 1.4,
          life: 680,
          vy: -36,
          add: true,
        });
      }
      const msg = e.heal > 0 ? `+${arDigits(e.heal)} جنود وسرعة!` : 'فرقك جاهزة أسرع!';
      this.fx.word(WIDTH / 2, campY - 46, msg, '#9dffb0', 26, 900);
    }

    if (e.damage > 0) {
      const big = e.damage >= 160;
      this.fx.word(WIDTH / 2, midY - 26, arDigits(e.damage), big ? GOOD : FAIR, big ? 44 : 32, 850);
    }
  }

  private launchArrow(from: { x: number; y: number }, to: { x: number; y: number }, delayMs: number): void {
    void this.clock.wait(delayMs).then(() => {
      const im = new Phaser.GameObjects.Image(this, from.x, from.y, FX_KEY, String(FX.arrow)).setDisplaySize(
        30,
        30,
      );
      this.fxBox.add(im);
      let prev = from;
      void this.clock
        .tween(
          240,
          (t) => {
            const p = {
              x: from.x + (to.x - from.x) * t,
              y: from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * 48,
            };
            im.setPosition(p.x, p.y).setRotation(Math.atan2(p.y - prev.y, p.x - prev.x));
            prev = p;
          },
          linear,
        )
        .then(() => {
          this.fx.put(FX.star, to.x, to.y, { size: 32, life: 200 });
          im.destroy();
        });
    });
  }

  private sweepCavalry(midY: number): void {
    for (let i = 0; i < 3; i++) {
      const y = midY + (i - 1) * 32;
      const rider = new Phaser.GameObjects.Image(this, -30, y, 'v6c:barq', 'front_walk_0')
        .setDisplaySize(68, 68)
        .setTint(0xfff0cc);
      this.fxBox.add(rider);
      void this.clock
        .tween(
          380,
          (t) => {
            const x = -30 + (WIDTH + 60) * t;
            rider.setPosition(x, y - Math.abs(Math.sin(t * Math.PI * 5)) * 7);
            rider.setFrame(`front_walk_${Math.floor(t * 12) % 6}`, false, false);
            if (Math.random() < 0.45) {
              this.fx.put(FX.cloud, x - 20, y + 18, { size: 38, grow: 1.7, life: 320, alpha: 0.7 });
            }
          },
          linear,
        )
        .then(() => rider.destroy());
    }
  }

  private spawnSpears(): void {
    this.clearSpears();
    const y = this.layout.gateY + 56;
    for (let i = 0; i < 7; i++) {
      const x = 92 + i * 34;
      const sp = new Phaser.GameObjects.Image(this, x, y, 'turn-spear')
        .setDisplaySize(66, 66)
        .setRotation(-Math.PI / 2 + (i - 3) * 0.06);
      this.fxBox.add(sp);
      this.spearImages.push(sp);
    }
  }

  private clearSpears(): void {
    for (const sp of this.spearImages.splice(0)) sp.destroy();
  }

  /* ------------------------------------------------------------- draws */

  private drawFloorEffects(dt: number): void {
    const g = this.floorFx.clear();
    const r = this.raid;
    const { gateY, campY } = this.layout;
    const broken = isGateBroken(r);

    // Gate threshold visual state: gold lock when closed, open entry chevrons when open!
    if (broken) {
      const pulse = 0.5 + 0.5 * Math.sin(r.now / 110);
      g.lineStyle(5, 0xff4a2a, 0.45 + 0.4 * pulse).lineBetween(82, gateY + 4, WIDTH - 82, gateY + 4);
    } else if (r.gateClosed) {
      const fresh = Math.max(0, 1 - (r.now - r.gateSlamAt) / 400);
      g.lineStyle(6, GOLD, 0.55 + 0.45 * fresh).lineBetween(86, gateY + 4, WIDTH - 86, gateY + 4);
    } else {
      // Subtle animated arrows inviting bandits into the kill box when open.
      const shift = (r.now / 18) % 24;
      g.lineStyle(3.5, 0xffe27a, 0.55);
      for (const offset of [0, 22]) {
        const y = gateY - 8 + ((offset + shift) % 44);
        g.beginPath()
          .moveTo(WIDTH / 2 - 22, y - 6)
          .lineTo(WIDTH / 2, y + 6)
          .lineTo(WIDTH / 2 + 22, y - 6)
          .strokePath();
      }
    }

    // Burning kill box floor (Shoela).
    if (r.now < r.fireUntil) {
      const fade = Math.min(1, (r.fireUntil - r.now) / 500);
      g.fillStyle(0xff6b1a, 0.22 * fade).fillRoundedRect(54, gateY + 18, WIDTH - 108, campY - gateY - 36, 20);
      g.lineStyle(3, 0xffb347, 0.65 * fade).strokeRoundedRect(
        54,
        gateY + 18,
        WIDTH - 108,
        campY - gateY - 36,
        20,
      );
      this.fireEmit += dt;
      if (this.fireEmit > 95) {
        this.fireEmit = 0;
        const fxX = 76 + Math.random() * (WIDTH - 152);
        const fxY = gateY + 34 + Math.random() * (campY - gateY - 64);
        this.fx.put(Math.random() < 0.5 ? FX.flame : FX.blaze, fxX, fxY, {
          size: 30 + Math.random() * 24,
          grow: 1.2,
          life: 360,
          vy: -32,
        });
      }
    }

    // Clear Sakhr spears once expired.
    if (this.spearImages.length > 0 && r.now >= r.spearsUntil) {
      this.clearSpears();
    } else if (this.spearImages.length > 0) {
      const left = Math.min(1, (r.spearsUntil - r.now) / 350);
      for (const sp of this.spearImages) sp.setAlpha(left);
    }
  }

  /** Big 0.70-0.74s closing warning rings directly at the gate (nothing flashes over the ring). */
  private drawWarnings(): void {
    const g = this.warn.clear();
    if (!this.running || this.finished) return;
    const r = this.raid;
    const { gateY } = this.layout;

    for (const b of r.bandits) {
      // 1. Axeman / Chief Break-Out Windup -> ring closes on the gate (red -> gold, lift to dodge!).
      if (b.state === 'windup' || b.state === 'chief_break') {
        const span = Math.max(1, b.until - b.tellFrom);
        const k = Phaser.Math.Clamp((r.now - b.tellFrom) / span, 0, 1);
        const p = this.cast.toScreen(b.x, RAID.road.gate);
        const x = Phaser.Math.Clamp(p.x, 76, WIDTH - 76);
        const rim = 38;
        const outer = rim + (1 - k) * 78;
        const hot = b.until - r.now <= 320;
        g.fillStyle(hot ? 0xff4a2a : 0xa32a20, 0.14 + 0.22 * k).fillCircle(x, gateY, rim);
        g.lineStyle(8, DARK, 0.8).strokeCircle(x, gateY, rim);
        g.lineStyle(4.5, hot ? GOLD : 0xff7a52, 1).strokeCircle(x, gateY, rim);
        g.lineStyle(10, DARK, 0.55 + 0.25 * k).strokeCircle(x, gateY, outer);
        g.lineStyle(6.5, hot ? GOLD : 0xffffff, 0.9).strokeCircle(x, gateY, outer);
      }

      // 2. Rider Charge -> lane arrow down the road + closing ring at the gate!
      if (
        b.kind === 'rider' &&
        (b.state === 'charge_warn' || (b.state === 'charging' && b.y < RAID.road.gate))
      ) {
        const p = this.cast.toScreen(b.x, b.y);
        const gx = Phaser.Math.Clamp(this.cast.toScreen(b.x, RAID.road.gate).x, 76, WIDTH - 76);
        // Dust lane streak.
        g.lineStyle(16, 0xff5a2a, 0.22).lineBetween(p.x, p.y, gx, gateY);
        g.lineStyle(4, GOLD, 0.72).lineBetween(p.x, p.y, gx, gateY);

        const distLeft = Math.max(0, RAID.road.gate - b.y);
        const eta =
          b.state === 'charge_warn'
            ? Math.max(0, b.until - r.now) + (distLeft / RAID.rider.speedCharge) * 1000
            : (distLeft / RAID.rider.speedCharge) * 1000;
        const tellWindow = 760;
        if (eta <= tellWindow) {
          const k = Phaser.Math.Clamp(1 - eta / tellWindow, 0, 1);
          const rim = 40;
          const outer = rim + (1 - k) * 76;
          const hot = eta <= RAID.rider.slamWindow * 0.65;
          g.fillStyle(hot ? GOLD : 0xff5a2a, 0.16 + 0.24 * k).fillCircle(gx, gateY, rim);
          g.lineStyle(8, DARK, 0.8).strokeCircle(gx, gateY, rim);
          g.lineStyle(4.5, hot ? GOLD : 0xf2c14e, 1).strokeCircle(gx, gateY, rim);
          g.lineStyle(10, DARK, 0.55 + 0.25 * k).strokeCircle(gx, gateY, outer);
          g.lineStyle(6.5, hot ? GOLD : 0xffffff, 0.9).strokeCircle(gx, gateY, outer);
        }
      }

      // 3. Chief Lured Charge -> bold gold-red ring at the gate!
      if (b.kind === 'chief' && b.state === 'chief_warn') {
        const span = Math.max(1, b.until - b.tellFrom);
        const k = Phaser.Math.Clamp((r.now - b.tellFrom) / span, 0, 1);
        const rim = 42;
        const outer = rim + (1 - k) * 76;
        g.lineStyle(8, DARK, 0.8).strokeCircle(WIDTH / 2, gateY, rim);
        g.lineStyle(4.5, GOLD, 1).strokeCircle(WIDTH / 2, gateY, rim);
        g.lineStyle(10, DARK, 0.55).strokeCircle(WIDTH / 2, gateY, outer);
        g.lineStyle(6.5, GOLD, 0.92).strokeCircle(WIDTH / 2, gateY, outer);
      }
    }
  }

  private drawHud(delta: number): void {
    const r = this.raid;
    const chief = chiefOf(r);
    const bar = this.topBar.clear();
    const [bx, by, bw, bh] = [34, 34, WIDTH - 68, 13] as const;

    bar.fillStyle(0x1b0f08, 0.86).fillRoundedRect(bx - 3, by - 3, bw + 6, bh + 6, 8);
    bar.lineStyle(1.5, 0xf2c14e, 1).strokeRoundedRect(bx - 3, by - 3, bw + 6, bh + 6, 8);

    if (chief || r.chiefSpawned) {
      setKitText(this.topTitle, chief?.trapped ? 'زعيم العصابة · محبوس!' : 'زعيم العصابة');
      const real = chief ? chief.hp / chief.maxHp : 0;
      this.chiefTrail = Math.max(real, this.chiefTrail - delta / 1400);
      const drawShare = (share: number, color: number) => {
        const len = Math.max(0, bw * share);
        if (len > 6) bar.fillStyle(color, 1).fillRoundedRect(bx + bw - len, by, len, bh, 5);
      };
      drawShare(this.chiefTrail, 0xffe9c0);
      drawShare(real, chief?.trapped ? 0xff9a2a : 0xd8362e);
    } else {
      setKitText(this.topTitle, 'الغارة');
      const progress = Math.min(1, r.now / RAID.chief.arriveAt);
      const len = Math.max(8, bw * progress);
      bar.fillStyle(0xe89c30, 1).fillRoundedRect(bx + bw - len, by, len, bh, 5);
    }

    setKitText(this.menText, `الجنود ${arDigits(r.men)}`);
    const gatePct = Math.round((r.gateHp / r.gateMaxHp) * 100);
    setKitText(this.gateText, isGateBroken(r) ? 'البوابة اتكسرت!' : `الدروع ${arDigits(gatePct)}`);

    // Compact gate integrity bar tucked right below the gate threshold.
    const gBar = this.gateBar.clear();
    const gw = 112;
    const gx = WIDTH / 2 - gw / 2;
    const gy = this.layout.gateY + 13;
    const broken = isGateBroken(r);
    const realGate = broken
      ? 1 - Math.max(0, (r.gateBrokenUntil - r.now) / RAID.gate.brokenDuration)
      : r.gateHp / r.gateMaxHp;
    this.gateShown += (realGate - this.gateShown) * Math.min(1, delta / 140);
    gBar.fillStyle(0x1b0f08, 0.8).fillRoundedRect(gx - 2, gy - 2, gw + 4, 9, 4);
    const gColor = broken ? 0xff5a2a : realGate < 0.35 ? 0xf27a30 : 0x3ec49a;
    if (this.gateShown > 0.02) {
      gBar.fillStyle(gColor, 1).fillRoundedRect(gx, gy, gw * Math.min(1, this.gateShown), 5, 3);
    }

    // Gate Grip Medal visual feedback.
    const ring = this.gripRing.clear();
    const closed = r.gateClosed;
    const scale = closed ? 0.94 : 1.02;
    this.gripMedal
      .setDisplaySize(64 * scale, 64 * scale)
      .setTint(broken ? 0x996660 : closed ? 0xfff0c8 : 0xd8cec2);
    this.gripIcon
      .setDisplaySize(38 * scale, 38 * scale)
      .setTint(broken ? 0x996660 : closed ? 0xffffff : 0xc0b4a8);
    ring.fillStyle(DARK, 0.32).fillCircle(0, 3, 38);
    if (closed && !broken) {
      ring.lineStyle(5, GOLD, 0.95).strokeCircle(0, 0, 36);
    } else if (broken) {
      ring.lineStyle(4, 0xff4a2a, 0.9).strokeCircle(0, 0, 36);
    } else {
      ring.lineStyle(3, 0xf2e6d0, 0.5).strokeCircle(0, 0, 36);
    }
    const label = broken ? 'اتكسرت!' : closed ? 'مقفولة' : 'مفتوحة';
    setKitText(this.gripLabel, label);
    this.gripLabel.setColor(broken ? BAD : closed ? GOOD : FAIR);
  }

  private drawCards(): void {
    const r = this.raid;
    const insideCount = boxBandits(r).length;
    const riderComing = r.bandits.some(
      (b) => b.kind === 'rider' && (b.state === 'charging' || b.state === 'charge_warn'),
    );
    const pulse = 0.5 + 0.5 * Math.sin(r.now / 180);

    for (const c of this.cards) {
      const left = squadCdLeft(r, c.squad);
      const totalCd = RAID.squads[c.squad].cd;
      const ready = left <= 0;
      const mask = c.cdMask.clear();
      const rim = c.rim.clear();

      if (!ready) {
        const share = Math.min(1, left / totalCd);
        const mh = c.h * share;
        mask.fillStyle(0x160a04, 0.68).fillRoundedRect(-c.w / 2 + 2, c.h - mh + 2, c.w - 4, mh - 4, 8);
        c.cdText.setVisible(true);
        setKitText(c.cdText, arDigits(Math.ceil(left / 1000)));
        c.box.setAlpha(0.76);
      } else {
        c.cdText.setVisible(false);
        c.box.setAlpha(1);
        const useful =
          insideCount > 0 ||
          (c.squad === 'sakhr' && riderComing) ||
          (c.squad === 'sanad' && r.gateHp < r.gateMaxHp * 0.7) ||
          (c.squad === 'balsam' && r.men < r.maxMen * 0.85);
        if (useful) {
          rim.lineStyle(6, DARK, 0.85).strokeRoundedRect(-c.w / 2 + 1, 1, c.w - 2, c.h - 2, 9);
          rim.lineStyle(3.5, GOLD, 0.7 + 0.3 * pulse).strokeRoundedRect(-c.w / 2 + 1, 1, c.w - 2, c.h - 2, 9);
        }
      }
    }
  }

  /* --------------------------------------------------------------- end */

  private async endRaid(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    this.running = false;
    this.gatePointers.clear();
    const won = outcome(this.raid) === 'won';

    if (won) {
      this.clock.scale = 0.4;
      play('burst');
      this.boom(24, 160, 0.6, 0xffe27a);
      await this.clock.wait(360);
      this.clock.scale = 1;
      play('win');
      this.fx.word(WIDTH / 2, this.layout.gateY + 40, 'كسرت العصابة!', GOOD, 42, 1100);
    } else {
      play('lose');
      this.boom(20, 120, 0.4, 0xff2a1a);
      this.fx.word(WIDTH / 2, this.layout.gateY + 40, 'الجيش اتكسر', BAD, 40, 1100);
    }
    await this.clock.wait(900);
    setBattleMusic(false);
    this.hud.setAlpha(0);

    const secs = Math.round(this.raid.now / 1000);
    const { killed, axeDodges, chiefTraps } = this.raid.stats;
    const summary = won
      ? `خلصت في ${arDigits(secs)} ثانية · فاضل ${arDigits(this.raid.men)} جندي`
      : `وقّعت ${arDigits(killed)} من العصابة في ${arDigits(secs)} ثانية`;
    const details = `تفادي فؤوس: ${arDigits(axeDodges)} · حبس الزعيم: ${arDigits(chiefTraps)}`;
    this.showCard(won ? 'كسرت العصابة!' : 'الجيش اتكسر', [summary, details], 'تاني');
  }
}
