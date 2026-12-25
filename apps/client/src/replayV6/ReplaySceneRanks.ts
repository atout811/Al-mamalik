/**
 * Tactical Ranks replay scene (Phaser 4, `sim_version: 13`): plays a server-recorded `CombatRanksLog`
 * purely from keyframes (zero simulation on the client). Every soldier is one sprite, sorted far to near over the
 * whole field; a second camera follows the main clash; arrows, oil, healing, fallen bodies and tactical callouts
 * are all read from the log. Ends with the breakdown card (`whyBattleRanks`).
 */
import Phaser from 'phaser';
import { buffIconKey, loadBuffIcons, type BuffIcon } from '../ui/buffIcons.ts';
import {
  BATTLE_KIT,
  BATTLE_SIM_RANKS,
  LOADOUT_V12,
  RANKS_FLAG_BURNING,
  RANKS_FLAG_CHARGING,
  RANKS_FLAG_ROOTED,
  RANKS_FLAG_ROUTING,
  RANKS_FLAG_WAITING,
  inTreesRanks,
  inWaterRanks,
  squadDepthRanks,
  squadWidthRanks,
  type CombatRanksEvent,
  type CombatRanksFrame,
  type CombatRanksLog,
  type RanksEventKind,
  type V6xType,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import { BUFF_ICON, PREP_ICON, TRAP_ICON } from '../ui/kitChoices.ts';
import { COLORS, kitText, kitToast, prepareKit, setKitText, WORLD, type ToastKind } from '../ui/kit/index.ts';
import { play, prepare } from '../ui/sound.ts';
import { drawTerrainZones, preloadRanksAssets, RANKS_ATLAS_NAME } from './ranksCanvas.ts';
import {
  nth,
  buildCasualtyTimeline,
  clampView,
  declutterLabels,
  epochAt,
  FULL_VIEW,
  hash01,
  isDecisive,
  isMeleeUnit,
  rankOfSlot,
  rowsFor,
  slotLocal,
  turningPoints,
  viewFor,
  type CameraView,
  type CasualtyTimeline,
  type LabelBox,
  type Point,
} from './ranksLayout.ts';
import {
  EVENT_PILL_H,
  EVENT_PILL_W,
  eventPillTexture,
  fieldTexture,
  FX_RES,
  makeFxTextures,
  type PillStyle,
} from './ranksSprites.ts';
import { battleCues, BattleSounds, type BattleCue } from './ranksSound.ts';
import { battleUiKey, LIVE_HEADER, LiveHud, preloadBattleUi, resultButton } from './liveHud.ts';
import { knockBack, preloadRanksFx, RanksFx } from './ranksFx.ts';
import {
  FEET,
  facingOf,
  preloadReplaySoldiers,
  SOLDIER_FRAMES,
  soldierFrame,
  soldierFrameId,
  soldierTexture,
  type SoldierClip,
} from './soldierArt.ts';
import { drawSquadPill, PILL_H, PILL_W, pillSpot } from './squadPill.ts';
import type { ResultCardV6 } from './resultV6.ts';
import { cheer, ENDING, EndFlag, endCard, flagSpot, flight } from './ending.ts';

/** Somebody on the field who is no squad (the scorpion trial): it draws itself and speaks for its side of the screen. */
export interface ReplayGuest {
  readonly intro: string;
  readonly cues: readonly BattleCue[];
  /** Runs before the ground is queued, so a guest may bring its own. */
  preload(scene: Phaser.Scene): void;
  create(scene: Phaser.Scene, ox: number, put: <T extends Phaser.GameObjects.GameObject>(o: T) => T): void;
  /** Returns how hard the field shakes. */
  draw(m: {
    readonly tick: number;
    readonly still: boolean;
    readonly over: boolean;
    readonly endT: number;
  }): number;
  /** The other side's bar and the words beside it. */
  bar(tick: number): { readonly share: number; readonly label: string };
  /** A word over the field at this moment. */
  word(tick: number): { readonly text: string; readonly color: string } | null;
}

/** A battle still being fought (the scorpion trial): the log grows while it is shown, and touches are orders. */
export interface ReplayLive {
  /** Pictures the controls need, and the two emblems of the health bars. */
  readonly pictures: readonly (readonly [key: string, url: string])[];
  readonly emblems: { readonly mine: string; readonly foe: string };
  /** Height of the band under the field. */
  readonly controls: number;
  /** Fights on up to `tick`; true once the battle is over. */
  advance(tick: number): boolean;
  /** The guest's sounds from after `from` up to `to`. */
  cues(from: number, to: number): readonly BattleCue[];
  create(at: {
    readonly scene: Phaser.Scene;
    readonly ox: number;
    readonly put: <T extends Phaser.GameObjects.GameObject>(o: T) => T;
    /** The band under the field, in screen units. */
    readonly band: { readonly y: number; readonly w: number; readonly h: number };
    /** A finger's place on the field, in field units; it may lie outside. */
    readonly place: (p: Phaser.Input.Pointer) => Point;
    /** Where a place on the field is on the screen, in screen units. */
    readonly onScreen: (p: Point) => Point;
  }): void;
  draw(m: { readonly tick: number; readonly over: boolean; readonly still: boolean }): void;
  touch(kind: 'down' | 'move' | 'up', at: Point): void;
  /** What stands over the field. */
  title(tick: number): string;
  card(): ResultCardV6;
}

export interface ReplaySceneRanksOpts {
  readonly guest?: ReplayGuest;
  readonly live?: ReplayLive;
  readonly log: CombatRanksLog;
  readonly card: ResultCardV6;
  readonly place: string;
  readonly names: { readonly attacker: string; readonly defender: string };
  readonly viewer?: 'attacker' | 'defender' | null;
  readonly onClose: () => void;
  readonly onShare?: () => void;
}

const HEADER = 56;
/** The kit's sheets that the result card of a live battle is made of. */
const LIVE_SHEETS = [
  ['ts:ui:banner', '/assets/ui/painted/Banner.png'],
  ['ts:ui:btnBlue', '/assets/ui/painted/BigBlueButton_Regular.png'],
  ['ts:ui:btnBluePressed', '/assets/ui/painted/BigBlueButton_Pressed.png'],
] as const;
const CONTROLS = 76;
const SPEEDS = [1, 2, 4] as const;
/** Preparing time taken from each frame before the field opens. */
const OPENING_FRAME_MS = 12;
const INTRO_MS = 900;
/** What a battle still being fought may need: its sounds cannot be read ahead. */
const LIVE_SOUNDS = [
  'arrows',
  'arrowsHit',
  'aimed',
  'potThrow',
  'potSmash',
  'clash',
  'heal',
  'horn',
  'charge',
  'brace',
  'shieldWall',
  'stakes',
  'storm',
  'sandPit',
  'burst',
] as const;
const GOLD = 0xf2c14e;
const SIDE_COLOR = { attacker: 0x2a9d8f, defender: 0xc0463a } as const;

/** World objects live far to the right, so the HUD camera and the battle camera never see each other's things. */
const OX = 20_000;
const MAX_CORPSES = 40;
const CORPSE_HOLD = 60;
const CORPSE_FADE = 30;
const PILL_TICKS = 14;
const WALL_TICKS = 25;
/** Side of a soldier's cell on the 400-wide field, and how far below their slot the feet stand. */
const SOLDIER_SIZE = { foot: 29, cavalry: 34 } as const;
const SOLDIER_DROP = 7;
const sizeOf = (unit: V6xType): number => (unit === 'cavalry' ? SOLDIER_SIZE.cavalry : SOLDIER_SIZE.foot);

const EVENT_STYLE: Partial<Record<RanksEventKind, PillStyle & { text: string; ring: number }>> = {
  charge: { text: 'صدمة فرسان', fg: '#2b1808', bg: '#ffcf5c', ring: 0xffe484 },
  brace: { text: 'صدّ الفرسان', fg: '#0e2830', bg: '#8ff3ff', ring: 0xa8f8ff },
  rear: { text: 'هجوم من الخلف', fg: '#fff5eb', bg: '#c92d1e', ring: 0xff6f59 },
  flank: { text: 'التفاف', fg: '#2b1708', bg: '#ffa94d', ring: 0xffc078 },
  rout: { text: 'انهيار', fg: '#fff4f2', bg: '#9e1919', ring: 0xff7066 },
  rally: { text: 'تماسك', fg: '#0c291f', bg: '#7df5c4', ring: 0x9effd6 },
  trap: { text: 'فخ!', fg: '#2b1808', bg: '#ffe078', ring: 0xffae42 },
  shieldwall: { text: 'جدار دروع', fg: '#f4fffd', bg: '#1f6f8a', ring: 0x9fdcef },
  breach: { text: 'الجدار اتكسر', fg: '#2b1808', bg: '#ff9a62', ring: 0xffc49a },
  aimed: { text: 'تصويب دقيق', fg: '#2b1808', bg: '#ffe78a', ring: 0xfff3b0 },
  noammo: { text: 'طلّعوا السكاكين', fg: '#fff7db', bg: '#5c4634', ring: 0xd8c298 },
  split: { text: 'اتقسموا!', fg: '#f4fffd', bg: '#0b5854', ring: 0x8ff3ff },
  go: { text: 'دلوقتي!', fg: '#2b1808', bg: '#f2c14e', ring: 0xffe484 },
  ambush: { text: 'كمين من الجنب!', fg: '#fff5eb', bg: '#7a3fa0', ring: 0xd9a8ff },
  surprise: { text: 'اتفاجئوا!', fg: '#fff5eb', bg: '#7a3fa0', ring: 0xd9a8ff },
  buff: { text: 'نداء النصر', fg: '#2b1808', bg: '#ffd84a', ring: 0xffe484 },
  buffoff: { text: 'النداء ضعف', fg: '#fff7db', bg: '#5c4634', ring: 0xd8c298 },
  kittrap: { text: 'خندق النار!', fg: '#fff5eb', bg: '#d2491a', ring: 0xff9138 },
  potburst: { text: 'الجرار ولّعت فيهم', fg: '#fff5eb', bg: '#d2491a', ring: 0xff9138 },
};

/** Events whose painted effect says it better than a word would. */
const SHOWN_NOT_SAID: ReadonlySet<RanksEventKind> = new Set([
  'charge',
  'potburst',
  'breach',
  'kittrap',
  'shieldwall',
]);

/** The picture and name shown large the first time a buff, trap or preparation acts. */
const kitMoment = (e: CombatRanksEvent): { icon: BuffIcon; name: string } | null => {
  if (e.prep) return { icon: PREP_ICON[e.prep], name: BATTLE_KIT.preps[e.prep].nameAr };
  if (e.kind === 'kittrap') {
    const id = e.kitTrap ?? 'fire_trench';
    return { icon: TRAP_ICON[id], name: BATTLE_KIT.traps[id].nameAr };
  }
  if (e.kind !== 'buff') return null;
  const id = e.buff ?? 'victory_call';
  return { icon: BUFF_ICON[id], name: BATTLE_KIT.buffs[id].nameAr };
};
/** Ticks the large picture stays; the first ones run in slow motion. */
const MOMENT_TICKS = 13;

interface SquadView {
  readonly unit: V6xType;
  readonly side: 'attacker' | 'defender';
  readonly level: number;
  readonly texture: string;
  readonly sprites: Phaser.GameObjects.Image[];
  /** Eased slot position of each figure in the squad's own frame. */
  readonly lx: Float32Array;
  readonly ly: Float32Array;
  /** World position of each figure as drawn this frame. */
  readonly wx: Float32Array;
  readonly wy: Float32Array;
  readonly label: Phaser.GameObjects.Image;
  labelSig: string;
  order: readonly number[];
  x: number;
  y: number;
  n: number;
  rows: number;
  angle: number;
  morale: number;
  flags: number;
  moving: boolean;
  /** Latest tick at or before now of: a melee blow struck or taken, a volley loosed, arrows received. */
  meleeAt: number;
  shotAt: number;
  arrowedAt: number;
  skillAt: number;
  aimedAt: number;
}

/** Reused images: take as many as the frame needs, the rest are hidden. */
class Pool {
  private readonly items: Phaser.GameObjects.Image[];
  private used = 0;
  constructor(make: () => Phaser.GameObjects.Image, size: number) {
    this.items = Array.from({ length: size }, make);
  }
  begin() {
    this.used = 0;
  }
  next(): Phaser.GameObjects.Image | undefined {
    return this.items[this.used++]?.setVisible(true);
  }
  end() {
    for (let i = this.used; i < this.items.length; i++) nth(this.items, i).setVisible(false);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

export class ReplaySceneRanks extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private bx = 0;
  private by = 0;
  private bw = 0;
  private bh = 0;

  private header = HEADER;
  private hud?: LiveHud | undefined;
  private atkBar!: Phaser.GameObjects.Rectangle;
  private defBar!: Phaser.GameObjects.Rectangle;
  private atkCountTxt!: Phaser.GameObjects.Text;
  private defCountTxt!: Phaser.GameObjects.Text;
  private pauseTxt?: Phaser.GameObjects.Text;
  private speedTxt?: Phaser.GameObjects.Text;
  private viewHint!: Phaser.GameObjects.Text;
  private banner?: Phaser.GameObjects.Text;
  private resultGroup?: Phaser.GameObjects.Container | undefined;
  private headSig = '';

  private battleCam!: Phaser.Cameras.Scene2D.Camera;
  private world!: Phaser.GameObjects.Layer;
  private rings!: Pool;
  private fx!: RanksFx;
  private shaken = false;
  private fxG!: Phaser.GameObjects.Graphics;
  private squads: SquadView[] = [];
  private corpses: Phaser.GameObjects.Image[] = [];
  private pills: Phaser.GameObjects.Image[] = [];
  private timeline!: CasualtyTimeline;
  /** Squads that appeared this frame: their men stand in place at once. */
  private readonly fresh = new Set<number>();

  private view: CameraView = FULL_VIEW;
  private goal: CameraView = FULL_VIEW;
  private goalAge = 0;
  private manual = false;
  private readonly touches = new Map<number, Point>();
  private dragged = 0;
  private pinched = false;

  private mode: 'intro' | 'play' | 'end' = 'intro';
  private simT = 0;
  private endT = 0;
  private durationMs = 0;
  private introLeft = INTRO_MS;
  private endLeft: number = ENDING.cardAt;
  private speedIdx = 0;
  /** Height of the band under the field. */
  private controls = CONTROLS;
  private liveDone = false;
  private liveFinger: number | null = null;
  private paused = false;
  private sounds!: BattleSounds;
  /** Real time played, for the gaps between sounds. */
  private playedMs = 0;
  private still = false;
  /** Ticks of the few moments shown in slow motion. */
  private slowAt: number[] = [];
  private snap = true;
  /** Battle kit: first use of each buff or trap, and the pictures that go with it. */
  private moments: { at: number; icon: BuffIcon; name: string }[] = [];
  private momentArt: { img: Phaser.GameObjects.Image; txt: Phaser.GameObjects.Text }[] = [];
  private mirrorAt = -999;
  private horns: Phaser.GameObjects.Image[] = [];
  private bannerPlate?: Phaser.GameObjects.Image | undefined;
  private bannerImg?: Phaser.GameObjects.Image;
  private endFlag: EndFlag | undefined;
  private landed = false;
  private endSpot = { x: 200, y: 270, midX: 200 };

  constructor(
    private readonly opts: ReplaySceneRanksOpts,
    private readonly dpr: number,
  ) {
    super('replay-ranks');
  }

  preload() {
    this.opts.guest?.preload(this);
    preloadRanksAssets(this, this.opts.log.terrain, false);
    preloadRanksFx(this);
    // The result card's ribbon; the kit cuts it in `create`.
    if (this.opts.live) {
      preloadBattleUi(this, [...LIVE_SHEETS, ...this.opts.live.pictures]);
    }
    if (!this.textures.exists('ts:ui:ribbons'))
      this.load.image('ts:ui:ribbons', `${location.origin}/assets/ui/painted/BigRibbons.png`);
    if (this.opts.log.kit) loadBuffIcons(this);
    preloadReplaySoldiers(
      this,
      this.opts.log.squads.map((s) => ({ name: RANKS_ATLAS_NAME[s.unit], mine: s.side === 'attacker' })),
    );
  }

  /** The soldiers' pictures, made over a few frames before the field opens; null: the field is open. */
  private opening: Generator<unknown, void, undefined> | null = null;

  create() {
    this.cameras.main.setBackgroundColor(0x1e150e);
    this.opening = this.openingPieces();
  }

  private *openingPieces() {
    for (const s of this.opts.log.squads)
      yield soldierTexture(this, RANKS_ATLAS_NAME[s.unit], s.side === 'attacker');
  }

  private open() {
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0);
    // The main camera only paints the background; the battle and the HUD each have their own above it.
    this.cameras.main.setScroll(-OX, 0);
    drawOnTimers(this);
    prepareKit(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.controls = this.opts.live?.controls ?? CONTROLS;
    this.header = this.opts.live ? LIVE_HEADER : HEADER;
    this.resultGroup = undefined;
    this.headSig = '';
    this.touches.clear();
    this.snap = true;
    this.view = this.goal = FULL_VIEW;

    const lastFrame = this.opts.log.frames.at(-1);
    this.durationMs = Math.max(BATTLE_SIM_RANKS.tickMs, (lastFrame?.tick ?? 1) * BATTLE_SIM_RANKS.tickMs);
    this.timeline = buildCasualtyTimeline(this.opts.log);
    this.sounds = new BattleSounds(
      [...battleCues(this.opts.log, this.timeline.outOfAmmoAt), ...(this.opts.guest?.cues ?? [])].sort(
        (a, b) => a.tick - b.tick,
      ),
    );
    prepare([...this.sounds.names(), ...(this.opts.live ? LIVE_SOUNDS : []), 'hitHeavy', 'win', 'lose']);
    this.slowAt = this.opts.log.sim_version === 15 && !this.opts.live ? turningPoints(this.opts.log) : [];
    this.endFlag = undefined;
    // The last blow is seen slowly.
    if (!this.opts.live) this.slowAt.push((lastFrame?.tick ?? 1) - 5);

    // Compute centered 400:540 battlefield rect
    const availW = Math.min(480, this.w - 12);
    const availH = Math.max(180, this.h - this.header - this.controls - 8);
    const scale = Math.min(availW / BATTLE_SIM_RANKS.width, availH / BATTLE_SIM_RANKS.height);
    this.bw = Math.round(BATTLE_SIM_RANKS.width * scale);
    this.bh = Math.round(BATTLE_SIM_RANKS.height * scale);
    this.bx = Math.round((this.w - this.bw) / 2);
    this.by = Math.round(this.header + 4 + (availH - this.bh) / 2);

    this.world = this.add.layer();
    this.battleCam = this.cameras.add(
      Math.round(this.bx * this.dpr),
      Math.round(this.by * this.dpr),
      Math.round(this.bw * this.dpr),
      Math.round(this.bh * this.dpr),
    );
    const ui = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    ui.setZoom(this.dpr).setOrigin(0, 0);
    this.cameras.main.ignore(this.world);
    ui.ignore(this.world);
    this.applyView();

    this.buildField();
    if (!this.opts.live) this.createChrome();
    this.createHud();
    if (this.opts.live) this.createLive(this.opts.live);
    else this.createControls();
    this.createGestures();
    this.createKit();
    this.renderFrame(0);
  }

  private createKit() {
    const { log } = this.opts;
    this.moments = [];
    this.horns = [];
    this.mirrorAt = -999;
    if (!log.kit) return;
    for (const e of log.events) {
      const m = kitMoment(e);
      if (!m || this.moments.some((o) => o.icon === m.icon)) continue;
      this.moments.push({ at: e.tick, ...m });
      if (m.icon === 'mirror') this.mirrorAt = e.tick;
    }
    this.slowAt = [...this.slowAt, ...this.moments.filter((m) => m.icon !== 'drum').map((m) => m.at + 3)];
    if (log.kit.attackerPrep === 'rally_banner') this.bannerImg = this.sprite(buffIconKey('banner'), 6.6);
    this.horns = Array.from({ length: 4 }, () => this.sprite(buffIconKey('horn'), 6.5));
    this.momentArt = this.moments.map((m) => ({
      img: this.add.image(0, 0, buffIconKey(m.icon)).setDepth(40).setVisible(false),
      txt: kitText(this, 0, 0, m.name, { size: 18, bold: true, color: '#ffe9b0', align: 'center' })
        .setOrigin(0.5)
        .setDepth(41)
        .setBackgroundColor('#241710')
        .setPadding(12, 5, 12, 5)
        .setVisible(false),
    }));
  }

  /** Battle kit: the shining army, the squads the horn called, and the large picture. */
  private drawKit(tick: number, fx: Phaser.GameObjects.Graphics) {
    const { log } = this.opts;
    if (!log.kit) return;
    const over = this.mode === 'end';
    const stood = log.events.find((e) => e.buff === 'steadfast');
    const rock = stood && this.squads[stood.target ?? -1];
    if (rock && rock.n > 0 && !over && tick >= stood.tick) {
      const left = stood.tick + BATTLE_KIT.buffs.steadfast.ticks - tick;
      if (left > 0) {
        const w = squadWidthRanks({ count: rock.n, rows: rock.rows, angle: rock.angle }) + 26;
        const h = squadDepthRanks({ count: rock.n, rows: rock.rows, angle: rock.angle }) + 30;
        // A ring of chain links that stays closed until the time is up.
        fx.fillStyle(0xb9c4cf, 0.2).fillEllipse(rock.x, rock.y - 2, w, h);
        const links = 22;
        for (let k = 0; k < links; k++) {
          const t = (k / links) * Math.PI * 2;
          const lx = rock.x + (Math.cos(t) * w) / 2;
          const ly = rock.y - 2 + (Math.sin(t) * h) / 2;
          fx.lineStyle(2.2, k % 2 ? 0xe8eef4 : 0x8794a3, Math.min(1, left / 8)).strokeEllipse(lx, ly, 8, 5.5);
        }
      }
    }
    const shine = tick - this.mirrorAt;
    if (shine >= 0 && shine < BATTLE_KIT.buffs.mirror_shield.ticks && !over) {
      const pulse = this.still ? 0.5 : 0.5 + Math.sin(tick * 1.4) * 0.25;
      for (const s of this.squads) {
        if (s.side !== 'defender' || s.n <= 0) continue;
        const w = squadWidthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 26;
        const h = squadDepthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 32;
        fx.fillStyle(0x7ff0f5, 0.16 + pulse * 0.16).fillEllipse(s.x, s.y - 4, w, h);
        fx.lineStyle(2.4, 0xd8ffff, 0.6 + pulse * 0.4).strokeEllipse(s.x, s.y - 4, w, h);
      }
    }
    const drums = BATTLE_KIT.preps.war_drums;
    if (log.kit.attackerPrep === 'war_drums' && tick < drums.ticks && !over) {
      const beat = this.still ? 0.5 : (tick % 6) / 6;
      for (const s of this.squads) {
        if (s.side !== 'attacker' || s.n <= 0) continue;
        const w = squadWidthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 10 + beat * 22;
        const h = squadDepthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 14 + beat * 22;
        fx.lineStyle(2, 0xffb347, (1 - beat) * Math.max(0, 0.7 - tick / 24)).strokeEllipse(
          s.x,
          s.y - 2,
          w,
          h,
        );
      }
    }
    const rallied = log.events.find((e) => e.prep === 'rally_banner');
    const back = rallied && this.squads[rallied.actor ?? -1];
    const planted = !!back && back.n > 0 && !over && tick >= rallied.tick && tick < rallied.tick + 50;
    this.bannerImg?.setVisible(planted);
    if (planted) {
      const w = squadWidthRanks({ count: back.n, rows: back.rows, angle: back.angle }) + 24;
      const h = squadDepthRanks({ count: back.n, rows: back.rows, angle: back.angle }) + 28;
      fx.lineStyle(3, 0x6ff0df, 0.95).strokeEllipse(back.x, back.y - 2, w, h);
      this.bannerImg?.setPosition(OX + back.x, back.y - h / 2 - 8).setDisplaySize(34, 34);
    }
    let horn = 0;
    const done = new Set<number>();
    for (let i = log.events.length - 1; i >= 0; i--) {
      const e = log.events[i] as CombatRanksEvent;
      if (e.kind !== 'buff' || e.buff !== 'victory_call' || e.target === undefined || e.tick > tick) continue;
      if (tick - e.tick > BATTLE_KIT.buffs.victory_call.ticks) break;
      const s = this.squads[e.target];
      const img = this.horns[horn];
      if (!s || s.n <= 0 || !img || over || done.has(e.target)) continue;
      done.add(e.target);
      horn += 1;
      const w = squadWidthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 24;
      const h = squadDepthRanks({ count: s.n, rows: s.rows, angle: s.angle }) + 28;
      // The ring only announces the call; the horn stays for as long as it lasts.
      const fresh = 0.95 - (tick - e.tick) / 12;
      if (fresh > 0) fx.lineStyle(2.4, 0xffd34e, fresh).strokeEllipse(s.x, s.y - 2, w, h);
      img
        .setPosition(OX + s.x + w / 2 - 4, s.y - h / 2 - 6)
        .setDisplaySize(26, 26)
        .setVisible(true);
    }
    for (let k = horn; k < this.horns.length; k++) nth(this.horns, k).setVisible(false);

    // Two can act at the same moment (first shot and first step on the trench): they stand side by side.
    const live = this.moments.filter((m) => !over && tick >= m.at && tick < m.at + MOMENT_TICKS);
    const gap = Math.min(150, this.w / Math.max(1, live.length));
    // Above the field when the screen leaves room there, so the picture never hides what it announces.
    const room = this.by - HEADER;
    const above = room >= 84;
    const size = above ? Math.min(96, room - 36) : live.length > 2 ? 64 : 84;
    const y = above ? HEADER + 2 + size / 2 : this.by + Math.min(120, this.bh * 0.2);
    this.moments.forEach((m, k) => {
      const { img, txt } = nth(this.momentArt, k);
      const slot = live.indexOf(m);
      img.setVisible(slot >= 0);
      txt.setVisible(slot >= 0);
      if (slot < 0) return;
      const p = (tick - m.at) / MOMENT_TICKS;
      const pop = this.still ? 1 : p < 0.15 ? 0.5 + (p / 0.15) * 0.65 : Math.max(1, 1.15 - (p - 0.15));
      const alpha = Math.min(1, (1 - p) * 4);
      const x = this.w / 2 + (slot - (live.length - 1) / 2) * gap;
      img
        .setPosition(x, y)
        .setDisplaySize(size * pop, size * pop)
        .setAlpha(alpha);
      txt.setPosition(x, y + size * 0.5 + (above ? 15 : 18)).setAlpha(alpha);
    });
  }

  say(text: string, kind: ToastKind = 'info') {
    if (!this.sys?.isActive() || this.opening) return;
    this.battleCam.ignore(kitToast(this, text, kind));
    markDirty(this.game);
  }

  /* ------------------------------------------------------------------ building */

  private put<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.world.add(obj);
    return obj;
  }

  private sprite(key: string, depth: number): Phaser.GameObjects.Image {
    return this.put(
      new Phaser.GameObjects.Image(this, OX, 0, key)
        .setDepth(depth)
        .setScale(1 / FX_RES)
        .setVisible(false),
    );
  }

  private buildField() {
    const log = this.opts.log;
    const { width, height } = BATTLE_SIM_RANKS;
    const bgKey = `ranks-arena-${log.terrain}`;
    this.put(
      this.textures.exists(bgKey)
        ? new Phaser.GameObjects.Image(this, OX + width / 2, height / 2, bgKey).setDisplaySize(width, height)
        : new Phaser.GameObjects.Graphics(this, { x: OX, y: 0 })
            .fillStyle(0x526b36, 1)
            .fillRect(0, 0, width, height),
    ).setDepth(0);

    const zones = fieldTexture(
      this,
      'ranks-zones',
      width,
      height,
      (c) => drawTerrainZones(c, log.terrain, false),
      true,
    );
    this.put(
      new Phaser.GameObjects.Image(this, OX + width / 2, height / 2, zones).setDisplaySize(width, height),
    ).setDepth(1);
    this.fxG = this.put(new Phaser.GameObjects.Graphics(this, { x: OX, y: 0 })).setDepth(4.5);

    makeFxTextures(this);
    this.rings = new Pool(() => this.sprite('ranks-fx-ring', 1.5), 48);
    this.fx = new RanksFx(this, log, OX, (img) => this.put(img));
    this.squads = log.squads.map((meta, i) => {
      const texture =
        soldierTexture(this, RANKS_ATLAS_NAME[meta.unit], meta.side === 'attacker') ?? '__MISSING';
      const cell = texture === '__MISSING' ? 32 : 64;
      const sprites = Array.from({ length: meta.startN }, (_, f) => {
        const scale = (sizeOf(meta.unit) / cell) * (0.95 + hash01(i, f, 3) * 0.1);
        return this.put(
          new Phaser.GameObjects.Image(this, OX, 0, texture, 0)
            .setOrigin(0.5, FEET)
            .setScale(scale)
            .setVisible(false),
        );
      });
      const labelKey = fieldTexture(this, `ranks-label-${i}`, PILL_W, PILL_H, () => undefined, true);
      return {
        unit: meta.unit,
        side: meta.side,
        level: meta.level,
        texture,
        sprites,
        lx: new Float32Array(meta.startN),
        ly: new Float32Array(meta.startN),
        wx: new Float32Array(meta.startN),
        wy: new Float32Array(meta.startN),
        label: this.sprite(labelKey, 6),
        labelSig: '',
        order: [],
        x: meta.x,
        y: meta.y,
        n: meta.startN,
        rows: meta.startRows,
        angle: meta.angle,
        morale: 100,
        flags: 0,
        moving: false,
        meleeAt: -99,
        shotAt: -99,
        arrowedAt: -99,
        skillAt: -99,
        aimedAt: -99,
      };
    });

    this.corpses = Array.from({ length: MAX_CORPSES }, () =>
      this.put(
        new Phaser.GameObjects.Image(this, OX, 0, this.squads[0]?.texture ?? '__MISSING')
          .setOrigin(0.5, FEET)
          .setDepth(1.8)
          .setVisible(false),
      ),
    );
    this.opts.guest?.create(this, OX, (o) => this.put(o));
    this.pills = Array.from({ length: 4 }, () => this.sprite('ranks-fx-ring', 7));
  }

  private buttonRow() {
    const gap = 8;
    const bw = Math.min(86, Math.floor((this.w - 28 - gap * 3) / 4));
    const start = (this.w - (bw * 4 + gap * 3)) / 2 + bw / 2;
    return { bw, xs: [0, 1, 2, 3].map((i) => start + (bw + gap) * i), y: this.h - this.controls / 2 };
  }

  private barRect() {
    return { w: Math.max(40, (this.w - 124) / 2), y: 33, h: 10, left: 54 };
  }

  /** Everything on the HUD that never changes, painted once (a live Graphics would be rebuilt every frame). */
  private createChrome() {
    const key = 'ranks-chrome';
    const res = this.dpr;
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, Math.ceil(this.w * res), Math.ceil(this.h * res));
    if (!tex) return;
    const c = tex.getContext();
    c.scale(res, res);
    c.fillStyle = 'rgba(43,33,24,0.96)';
    c.fillRect(0, 0, this.w, HEADER);
    c.fillRect(0, this.h - this.controls, this.w, this.controls);
    const bar = this.barRect();
    c.fillStyle = '#150e08';
    for (const x of [bar.left, this.w - bar.left - bar.w]) {
      c.beginPath();
      c.roundRect(x, bar.y, bar.w, bar.h, 4);
      c.fill();
    }
    c.strokeStyle = '#8f6b3a';
    c.lineWidth = 2;
    c.strokeRect(this.bx - 1, this.by - 1, this.bw + 2, this.bh + 2);
    const row = this.buttonRow();
    c.strokeStyle = '#3a2210';
    if (!this.opts.live)
      row.xs.forEach((x, i) => {
        c.fillStyle = i === 2 ? '#f2c14e' : '#e3d3a8';
        c.beginPath();
        c.roundRect(x - row.bw / 2, row.y - 24, row.bw, 48, 10);
        c.fill();
        c.stroke();
      });
    tex.refresh();
    this.add
      .image(0, 0, key)
      .setOrigin(0, 0)
      .setScale(1 / res)
      .setDepth(30);
    this.atkBar = this.add
      .rectangle(bar.left, bar.y, bar.w, bar.h, SIDE_COLOR.attacker)
      .setOrigin(0, 0)
      .setDepth(31);
    this.defBar = this.add
      .rectangle(this.w - bar.left, bar.y, bar.w, bar.h, SIDE_COLOR.defender)
      .setOrigin(1, 0)
      .setDepth(31);
  }

  private createHeadTexts(title: string) {
    const { log } = this.opts;
    const headTxt = kitText(this, this.w / 2, 14, title, {
      size: 12.5,
      color: COLORS.cream,
      align: 'center',
    })
      .setOrigin(0.5, 0.5)
      .setDepth(32);
    if (headTxt.width > this.w - 24) headTxt.setScale((this.w - 24) / headTxt.width);

    this.atkCountTxt = kitText(this, 26, 38, arDigits(log.summary.attacker.start), {
      size: 14,
      color: '#5be0d1',
      bold: true,
      align: 'center',
    })
      .setOrigin(0.5, 0.5)
      .setDepth(32);

    this.defCountTxt = kitText(this, this.w - 26, 38, arDigits(log.summary.defender.start), {
      size: 14,
      color: '#ff8a7c',
      bold: true,
      align: 'center',
    })
      .setOrigin(0.5, 0.5)
      .setDepth(32);
  }

  private createHud() {
    const log = this.opts.log;
    const extras: string[] = [];
    if (log.defenderFortLevel && log.defenderFortLevel > 0)
      extras.push(`حصن م${arDigits(log.defenderFortLevel)}`);
    if (log.loadout?.attackerRelic) extras.push(LOADOUT_V12.relics[log.loadout.attackerRelic].nameAr);
    if (log.loadout?.defenderRelic) extras.push(LOADOUT_V12.relics[log.loadout.defenderRelic].nameAr);
    const title = extras.length ? `${this.opts.place} · ${extras.join(' · ')}` : this.opts.place;

    if (!this.opts.live) this.createHeadTexts(title);

    const spec = BATTLE_SIM_RANKS.terrains[log.terrain];
    this.banner = kitText(
      this,
      this.w / 2,
      this.by + 18,
      this.opts.guest?.intro ?? `${spec.nameAr} • ${spec.shortRuleAr}`,
      {
        size: 12,
        bold: true,
        color: '#ffe9b0',
        align: 'center',
      },
    )
      .setOrigin(0.5)
      .setDepth(20)
      .setBackgroundColor('#241710')
      .setPadding(10, 4, 10, 4);
    if (this.banner.width > this.bw - 12) this.banner.setScale((this.bw - 12) / this.banner.width);
    this.bannerPlate = undefined;
    if (this.opts.live) {
      this.banner
        .setBackgroundColor('rgba(0,0,0,0)')
        .setFontSize(17)
        .setY(this.by + 40);
      this.bannerPlate = this.add
        .image(this.w / 2, this.by + 40, battleUiKey('clock'))
        .setDisplaySize(168, 60)
        .setDepth(19.9);
    }

    // Under the field when the phone leaves room there, else in its bottom corner.
    const below = this.h - this.controls - (this.by + this.bh) >= 24;
    this.viewHint = kitText(
      this,
      this.bx + 6,
      below ? this.by + this.bh + 23 : this.by + this.bh - 6,
      'دوس للمشهد الكامل',
      {
        size: 12,
        color: '#ffe9b0',
        align: 'center',
      },
    )
      .setOrigin(0, 1)
      .setDepth(20)
      .setBackgroundColor('rgba(36,23,16,0.82)')
      .setPadding(9, 3, 9, 3)
      .setVisible(false);
  }

  private addBtn(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    fill: number | null,
    onTap: () => void,
    parent?: Phaser.GameObjects.Container,
  ): Phaser.GameObjects.Text {
    const made: Phaser.GameObjects.GameObject[] = [];
    if (fill !== null) {
      const g = this.add.graphics().setDepth(34);
      g.fillStyle(fill, 1).lineStyle(2, WORLD.ink, 1);
      g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 10).strokeRoundedRect(x - w / 2, y - h / 2, w, h, 10);
      made.push(g);
    }
    const t = kitText(this, x, y, label, { size: 14, bold: true, color: COLORS.ink, align: 'center' })
      .setOrigin(0.5)
      .setDepth(35);
    const hit = this.add
      .zone(x, y, Math.max(48, w), Math.max(48, h))
      .setInteractive({ useHandCursor: true })
      .setDepth(36);
    hit.on('pointerup', onTap);
    if (parent) parent.add([...made, t, hit]);
    return t;
  }

  private createControls() {
    const { bw, xs, y } = this.buttonRow();

    this.pauseTxt = this.addBtn(nth(xs, 0), y, bw, 48, 'وقّف', null, () => {
      this.paused = !this.paused;
      if (this.pauseTxt) setKitText(this.pauseTxt, this.paused ? 'كمّل' : 'وقّف');
    });

    this.speedTxt = this.addBtn(
      nth(xs, 1),
      y,
      bw,
      48,
      `×${arDigits(SPEEDS[this.speedIdx] as 1 | 2 | 4)}`,
      null,
      () => {
        this.speedIdx = (this.speedIdx + 1) % SPEEDS.length;
        if (this.speedTxt) setKitText(this.speedTxt, `×${arDigits(SPEEDS[this.speedIdx] as 1 | 2 | 4)}`);
      },
    );

    this.addBtn(nth(xs, 2), y, bw, 48, 'النتيجة', null, () => {
      this.simT = this.durationMs;
      this.mode = 'end';
      this.endLeft = 0;
      this.snap = true;
      this.view = this.goal = FULL_VIEW;
      this.manual = false;
      this.renderFrame(0);
      this.showResultCard();
    });

    this.addBtn(nth(xs, 3), y, bw, 48, 'قفل', null, () => this.opts.onClose());
  }

  private createLive(live: ReplayLive) {
    this.liveDone = false;
    this.liveFinger = null;
    this.hud = new LiveHud(this, {
      w: this.w,
      h: this.h,
      controls: this.controls,
      field: { x: this.bx, y: this.by, w: this.bw, h: this.bh },
      emblems: live.emblems,
      onClose: () => this.opts.onClose(),
    });
    live.create({
      scene: this,
      ox: OX,
      put: (o) => this.put(o),
      band: { y: this.h - this.controls, w: this.w, h: this.controls },
      place: (p) => {
        const unit = BATTLE_SIM_RANKS.width / this.bw;
        return { x: (p.x / this.dpr - this.bx) * unit, y: (p.y / this.dpr - this.by) * unit };
      },
      onScreen: (p) => {
        const unit = BATTLE_SIM_RANKS.width / this.bw;
        return { x: this.bx + p.x / unit, y: this.by + p.y / unit };
      },
    });
  }

  /** Fights on to the moment about to be drawn, and takes in what happened since. */
  private advanceLive(live: ReplayLive, tick: number) {
    if (this.liveDone) return;
    const { log } = this.opts;
    const was = log.frames.at(-1)?.tick ?? 0;
    this.liveDone = live.advance(Math.ceil(tick));
    const now = log.frames.at(-1)?.tick ?? 0;
    this.durationMs = this.liveDone ? now * BATTLE_SIM_RANKS.tickMs : Infinity;
    if (now === was) return;
    this.timeline = buildCasualtyTimeline(log);
    const since = {
      ...log,
      frames: log.frames.slice(log.frames.findLastIndex((f) => f.tick <= was) + 1),
      events: log.events.filter((e) => e.tick > was),
    };
    this.sounds.add(
      [...battleCues(since, this.timeline.outOfAmmoAt), ...live.cues(was, now)].sort(
        (a, b) => a.tick - b.tick,
      ),
    );
  }

  /* ------------------------------------------------------------------ gestures and camera */

  private onField(p: Point): boolean {
    return p.x >= this.bx && p.x <= this.bx + this.bw && p.y >= this.by && p.y <= this.by + this.bh;
  }

  private createGestures() {
    this.input.addPointer(1);
    const at = (p: Phaser.Input.Pointer): Point => ({ x: p.x / this.dpr, y: p.y / this.dpr });
    /** One finger at a time gives orders in a battle still being fought. */
    const order = (kind: 'down' | 'move' | 'up', p: Phaser.Input.Pointer): boolean => {
      const { live } = this.opts;
      if (!live || this.liveDone || this.mode === 'end') return false;
      const pt = at(p);
      if (kind === 'down') {
        if (this.liveFinger !== null || !this.onField(pt)) return true;
        this.liveFinger = p.id;
      } else if (this.liveFinger !== p.id) return true;
      if (kind === 'up') this.liveFinger = null;
      const unit = BATTLE_SIM_RANKS.width / this.bw;
      live.touch(kind, { x: (pt.x - this.bx) * unit, y: (pt.y - this.by) * unit });
      return true;
    };
    const down = (p: Phaser.Input.Pointer) => {
      if (order('down', p)) return;
      const pt = at(p);
      if (this.resultGroup || !this.onField(pt)) return;
      if (!this.touches.size) {
        this.dragged = 0;
        this.pinched = false;
      }
      this.touches.set(p.id, pt);
    };
    const move = (p: Phaser.Input.Pointer) => {
      if (order('move', p)) return;
      const before = this.touches.get(p.id);
      if (!before || !p.isDown) return;
      const now = at(p);
      const unit = (this.bw / BATTLE_SIM_RANKS.width) * this.view.zoom;
      if (this.touches.size >= 2) {
        const other = [...this.touches].find(([id]) => id !== p.id)?.[1];
        if (other) {
          const d0 = Math.hypot(before.x - other.x, before.y - other.y);
          const d1 = Math.hypot(now.x - other.x, now.y - other.y);
          if (d0 > 10) {
            this.pinched = true;
            this.manual = true;
            this.view = clampView({ ...this.view, zoom: this.view.zoom * (d1 / d0) });
          }
        }
      } else {
        this.dragged += Math.hypot(now.x - before.x, now.y - before.y);
        if (this.dragged > 8 && this.view.zoom > 1) {
          this.manual = true;
          this.view = clampView({
            zoom: this.view.zoom,
            x: this.view.x - (now.x - before.x) / unit,
            y: this.view.y - (now.y - before.y) / unit,
          });
        }
      }
      this.touches.set(p.id, now);
      this.applyView();
    };
    const up = (p: Phaser.Input.Pointer) => {
      if (order('up', p)) return;
      if (!this.touches.delete(p.id) || this.touches.size) return;
      if (this.dragged > 8 || this.pinched || this.resultGroup) return;
      // A tap during the ending goes straight to the result.
      if (this.mode === 'end') {
        this.endLeft = Math.min(this.endLeft, 1);
        return;
      }
      // A tap: from any zoomed view back to the whole field, and from the whole field back to following.
      if (this.view.zoom > 1.02) {
        this.manual = true;
        this.view = FULL_VIEW;
        this.applyView();
      } else {
        this.manual = false;
        this.goalAge = Infinity;
      }
    };
    this.input.on('pointerdown', down);
    this.input.on('pointermove', move);
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', down);
      this.input.off('pointermove', move);
      this.input.off('pointerup', up);
      this.input.off('pointerupoutside', up);
    });
  }

  private applyView() {
    this.battleCam.setZoom(this.dpr * (this.bw / BATTLE_SIM_RANKS.width) * this.view.zoom);
    this.battleCam.centerOn(OX + this.view.x, this.view.y);
  }

  /** Ease toward the clash; a decisive event outside the current view pulls the camera quickly. */
  private followClash(dt: number, tick: number) {
    // A guest fills the field: the whole of it stays in view.
    if (this.manual || this.still || this.opts.guest) return;
    const decisive: Point[] = [];
    const events = this.opts.log.events;
    for (const e of events) {
      if (e.tick > tick) break;
      if (tick - e.tick <= PILL_TICKS && isDecisive(e) && e.x !== undefined && e.y !== undefined) {
        decisive.push({ x: e.x, y: e.y });
      }
    }
    const hw = BATTLE_SIM_RANKS.width / 2 / this.view.zoom - 40;
    const hh = BATTLE_SIM_RANKS.height / 2 / this.view.zoom - 24;
    const hidden = decisive.some((p) => Math.abs(p.x - this.view.x) > hw || Math.abs(p.y - this.view.y) > hh);
    this.goalAge += dt;
    if (this.mode === 'end' && !this.still)
      this.goal = clampView({ x: this.endSpot.midX, y: this.endSpot.y, zoom: 1.6 });
    else if (this.mode !== 'play') this.goal = FULL_VIEW;
    else if (this.goalAge > 350 || hidden) {
      this.goalAge = 0;
      // Contact points: the squads trading blows right now. Until there are some, show the whole field.
      const clash: Point[] = [];
      for (const s of this.squads) {
        if (s.n > 0 && tick - s.meleeAt <= 10) clash.push({ x: s.x, y: s.y });
      }
      this.goal = clash.length ? viewFor([...clash, ...decisive]) : FULL_VIEW;
    }
    const k = 1 - Math.exp(-dt / (hidden ? 140 : 650));
    this.view = {
      x: this.view.x + (this.goal.x - this.view.x) * k,
      y: this.view.y + (this.goal.y - this.view.y) * k,
      zoom: this.view.zoom + (this.goal.zoom - this.view.zoom) * k,
    };
    this.view = clampView(this.view);
    this.applyView();
  }

  /* ------------------------------------------------------------------ playback */

  override update(_time: number, delta: number) {
    if (this.opening) {
      const until = performance.now() + OPENING_FRAME_MS;
      do
        if (this.opening.next().done) {
          this.opening = null;
          this.open();
          return;
        }
      while (performance.now() < until);
      return;
    }
    const dt = Math.min(50, delta);
    if (this.mode === 'intro') {
      this.introLeft -= dt;
      if (this.introLeft <= 0) this.mode = 'play';
      this.renderFrame(dt);
      return;
    }
    if (this.mode === 'play') {
      if (this.paused) return;
      const at = this.simT / BATTLE_SIM_RANKS.tickMs;
      const slow = !this.still && this.slowAt.some((t) => at >= t - 3 && at <= t + 5);
      this.simT += dt * (SPEEDS[this.speedIdx] as 1 | 2 | 4) * (slow ? 0.4 : 1);
      this.playedMs += delta;
      if (this.opts.live) this.advanceLive(this.opts.live, this.simT / BATTLE_SIM_RANKS.tickMs);
      for (const name of this.sounds.due(this.simT / BATTLE_SIM_RANKS.tickMs, this.playedMs)) play(name);
      if (this.simT >= this.durationMs) {
        this.simT = this.durationMs;
        this.mode = 'end';
        this.endLeft = this.still ? ENDING.stillCardAt : ENDING.cardAt;
        this.startEnding();
        this.endT = 0;
        this.manual = false;
      }
      this.renderFrame(dt);
      return;
    }
    this.endT += dt;
    this.renderFrame(dt);
    if (this.endLeft > 0) {
      this.endLeft -= dt;
      if (this.endLeft <= 0) this.showResultCard();
    }
  }

  private renderFrame(dt: number) {
    const log = this.opts.log;
    const frames = log.frames;
    if (!frames.length) return;

    const tick = this.simT / BATTLE_SIM_RANKS.tickMs;
    let hi = frames.length - 1;
    let lo = 0;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((frames[mid] as CombatRanksFrame).tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    this.readPoses(lo, tick);
    this.readActivity(lo, tick);
    this.followClash(dt, tick);

    this.rings.begin();
    const fx = this.fxG.clear();
    const winner = this.mode === 'end' ? log.summary.winner : null;
    const clock = this.still ? 0 : this.simT + this.endT;
    const ease =
      this.snap || this.still ? 1 : 1 - Math.exp(-(dt * (SPEEDS[this.speedIdx] as 1 | 2 | 4)) / 260);
    for (let i = 0; i < this.squads.length; i++)
      this.drawSquad(i, tick, clock, this.fresh.has(i) ? 1 : ease, winner);
    this.fresh.clear();
    this.snap = false;
    this.drawIntent(tick);

    this.drawCorpses(tick);
    this.drawTreeCover(lo, tick, fx);
    const kick = this.fx.draw({
      squads: this.squads,
      frame: lo,
      tick,
      over: this.mode === 'end',
      still: this.still,
      showsTrap: this.opts.viewer === 'defender',
      fightsClose: (squad, at) => this.fightsClose(squad, at),
      wallTick: (squad, at) => this.wallTick(squad, at),
    });
    const thud = this.mode === 'end' ? (this.endFlag?.draw(this.endT, this.still) ?? 0) : 0;
    if (thud && !this.landed) play('hitHeavy');
    this.landed = thud > 0;
    const stomp =
      this.opts.guest?.draw({ tick, still: this.still, over: this.mode === 'end', endT: this.endT }) ?? 0;
    this.shake(kick + thud + (this.still ? 0 : stomp), thud ? this.endT / 40 : tick);
    if (this.opts.live) {
      this.opts.live.draw({ tick, over: this.mode === 'end' || this.liveDone, still: this.still });
      this.hud?.time(this.opts.live.title(tick));
      this.hud?.draw(this.game.loop.delta, this.still);
    }
    this.drawKit(tick, fx);
    this.drawLabels();
    this.drawEventPills(tick);
    this.rings.end();
    this.drawHud(tick);
  }

  /** Interpolated squad poses between the two keyframes around `tick`, and who stands in each slot. */
  private readPoses(lo: number, tick: number) {
    const frames = this.opts.log.frames;
    const f0 = frames[lo] as CombatRanksFrame;
    const f1 = frames[Math.min(frames.length - 1, lo + 1)] as CombatRanksFrame;
    const span = Math.max(1, f1.tick - f0.tick);
    const alpha = f1.tick === f0.tick ? 0 : Math.max(0, Math.min(1, (tick - f0.tick) / span));
    for (let i = 0; i < this.squads.length; i++) {
      const s = nth(this.squads, i);
      const b = f1.squads[i] ?? nth(f0.squads, i);
      // Nobody walks across the field from an empty place.
      const a = nth(f0.squads, i)[2] > 0 ? nth(f0.squads, i) : b;
      const wasEmpty = s.n === 0;
      // Before the first keyframe the squads stand as deployed.
      const epochs = nth(this.timeline.epochs, i);
      s.order = nth(epochs, epochAt(epochs, tick)).order;
      s.n = s.order.length;
      if (wasEmpty && s.n > 0) this.fresh.add(i);
      s.rows = rowsFor(Math.max(1, s.n), a[3]);
      s.x = a[0] + (b[0] - a[0]) * alpha;
      s.y = a[1] + (b[1] - a[1]) * alpha;
      s.angle = lerpAngle(a[4], b[4], alpha);
      s.morale = a[5] + (b[5] - a[5]) * alpha;
      s.flags = a[6];
      s.moving = Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3;
    }
  }

  /** When each squad last struck, shot or was shot, read back from the recorded volleys and events. */
  private readActivity(lo: number, tick: number) {
    const log = this.opts.log;
    for (const s of this.squads) s.meleeAt = s.shotAt = s.arrowedAt = s.skillAt = s.aimedAt = -99;
    for (let f = lo; f >= 0; f--) {
      const frame = log.frames[f] as CombatRanksFrame;
      if (tick - frame.tick > 10) break;
      if (frame.tick > tick || !frame.shots) continue;
      for (const [from, to] of frame.shots) {
        const a = this.squads[from];
        const b = this.squads[to];
        if (!a || !b) continue;
        if (a.side !== b.side && this.fightsClose(from, frame.tick)) {
          a.meleeAt = Math.max(a.meleeAt, frame.tick);
          if (isMeleeUnit(b.unit)) b.meleeAt = Math.max(b.meleeAt, frame.tick);
        } else {
          a.shotAt = Math.max(a.shotAt, frame.tick);
          if (a.unit === 'archer' && a.side !== b.side) b.arrowedAt = Math.max(b.arrowedAt, frame.tick);
        }
      }
    }
    for (const e of log.events) {
      if (e.tick > tick) break;
      const actor = e.actor === undefined ? undefined : this.squads[e.actor];
      if (!actor || tick - e.tick > 10) continue;
      if (e.kind === 'charge' || e.kind === 'brace') actor.skillAt = e.tick;
      else if (e.kind === 'aimed') actor.aimedAt = actor.skillAt = e.tick;
    }
  }

  private fightsClose(squad: number, tick: number): boolean {
    const s = nth(this.squads, squad);
    return isMeleeUnit(s.unit) || tick >= (this.timeline.outOfAmmoAt[squad] as number);
  }

  private drawSquad(
    i: number,
    tick: number,
    clock: number,
    ease: number,
    winner: 'attacker' | 'defender' | null,
  ) {
    const s = nth(this.squads, i);
    const rad = (s.angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const routing = (s.flags & RANKS_FLAG_ROUTING) !== 0;
    let { dir, flip } = facingOf(s.angle);
    const ending = winner !== null && !this.still;
    const beaten = ending && s.side !== winner;
    // The beaten run to their own edge; the winners turn to us.
    if (beaten) ({ dir, flip } = facingOf(s.side === 'attacker' ? 180 : 0));
    const burning = (s.flags & RANKS_FLAG_BURNING) !== 0;
    const terrain = this.opts.log.terrain;
    const close = this.fightsClose(i, tick);
    const fighting = tick - s.meleeAt <= 9;
    const shooting = !close && tick - s.shotAt <= 7;
    const skilled = tick - s.skillAt <= 8;
    const walled = this.wallTick(i, tick) !== null;

    // Ground marks under the squad.
    if (s.n > 0) {
      const width = squadWidthRanks({ count: s.n, rows: s.rows, angle: s.angle });
      const depth = squadDepthRanks({ count: s.n, rows: s.rows, angle: s.angle });
      if (inWaterRanks(s.x, s.y, terrain)) {
        const rip = this.still ? 0.45 : (this.simT / 850 + i * 0.27) % 1;
        this.ring(s.x, s.y + 4, width * 0.88 + rip * 20, depth * 0.76 + rip * 14, 0xb0f4ff, (1 - rip) * 0.72);
      }
      if (s.flags & RANKS_FLAG_WAITING && !this.still) {
        const breath = 0.35 + 0.25 * Math.sin(this.simT / 260);
        this.ring(s.x, s.y + 2, width + 16, depth + 14, 0xf2c14e, breath);
      }
      if (!ending && (routing || burning || s.flags & RANKS_FLAG_ROOTED)) {
        this.ring(
          s.x,
          s.y + 2,
          width + 14,
          depth + 12,
          routing ? 0xff9180 : burning ? 0xff9138 : 0xffd36b,
          0.9,
        );
      }
      if (!this.still && s.moving && s.unit === 'cavalry') {
        const dx = sin;
        const dy = -cos;
        if (s.flags & RANKS_FLAG_CHARGING) {
          this.fxG.lineStyle(1.6, 0xffe078, 0.72);
          for (const off of [-10, 0, 10]) {
            const x = s.x - dx * 17 + dy * off;
            const y = s.y - dy * 17 - dx * off;
            this.fxG.lineBetween(x, y, x - dx * 18, y - dy * 18);
          }
        }
      }
    }

    // `order` is by slot; hide whoever is no longer in it.
    for (const sp of s.sprites) sp.setVisible(false);
    for (let j = 0; j < s.order.length; j++) {
      const f = s.order[j] as number;
      const sp = s.sprites[f];
      if (!sp) continue;
      const slot = slotLocal(j, s.n, s.rows);
      const tx = slot.x + (hash01(i, f, 1) - 0.5) * 3.2;
      const ty = slot.y + (hash01(i, f, 2) - 0.5) * 2.8;
      s.lx[f] = nth(s.lx, f) + (tx - nth(s.lx, f)) * ease;
      s.ly[f] = nth(s.ly, f) + (ty - nth(s.ly, f)) * ease;
      const x = s.x + nth(s.lx, f) * cos - nth(s.ly, f) * sin;
      let y = s.y + nth(s.lx, f) * sin + nth(s.ly, f) * cos;
      s.wx[f] = x;
      s.wy[f] = y;
      const phase = hash01(i, f, 4);
      const rank = rankOfSlot(j, s.n, s.rows);

      let clip: SoldierClip = 'idle';
      let phaseOf = 0;
      let still = this.still;
      // A blow in close fighting repeats; each man swings at his own moment.
      const swing = (clock / 760 + phase) % 1;
      let look = dir;
      let turned = flip;
      let shown = 1;
      let pose: number | null = null;
      if (beaten) {
        const run = flight(this.endT, phase);
        y += (s.side === 'attacker' ? 1 : -1) * run.far;
        shown = run.alpha;
        clip = 'walk';
      } else if (ending) {
        const joy = cheer(this.endT, phase);
        y -= joy.up;
        if (joy.facing) {
          look = 's';
          turned = false;
          clip = 'attack';
          pose = joy.armed ? 2 : 0;
        }
      } else if (winner && !routing) {
        if (s.side === winner && !this.still) y -= Math.max(0, Math.sin(this.endT / 170 + phase * 6.3)) * 3;
      } else if (routing) {
        clip = 'walk';
      } else if (walled && rank === 0) {
        still = true;
      } else if (skilled && (rank < 2 || !isMeleeUnit(s.unit))) {
        clip = 'attack';
        phaseOf = (tick - s.skillAt) / 9;
      } else if (shooting) {
        clip = 'attack';
        phaseOf = (tick - s.shotAt - phase * 1.5) / 8;
      } else if (fighting && rank === 0) {
        clip = 'attack';
        phaseOf = swing;
      } else if (tick - s.arrowedAt <= 4 && phase < 0.16) {
        clip = 'hit';
        phaseOf = (tick - s.arrowedAt) / 5;
      } else if (s.moving && !fighting) {
        clip = 'walk';
      }
      const drawing = still
        ? 0
        : pose !== null
          ? pose
          : soldierFrame(clip, SOLDIER_FRAMES[clip], {
              timeMs: clock,
              phase: phaseOf,
              offset: phase,
              gallop: s.unit === 'cavalry' || routing || beaten,
            });
      const id = soldierFrameId(look, clip, drawing);
      if (String(sp.frame.name) !== String(id) && sp.texture.has(String(id))) sp.setFrame(id, false, false);
      sp.setVisible(true);
      const [kx, ky] = this.still ? [0, 0] : knockBack(this.opts.log.events, this.squads, i, rank, f, tick);
      sp.setPosition(OX + x + kx, y + SOLDIER_DROP + ky);
      sp.setFlipX(turned);
      sp.setDepth(2 + Math.round(y) / 1000);
      sp.setAlpha(ending ? shown : routing ? 0.78 : 1);
      if (burning) sp.setTint(0xffb27a);
      else sp.clearTint();
    }
  }

  /** An arrow on the ground for a squad that just moved off on its cue or divided: where it is heading. */
  private drawIntent(tick: number) {
    const log = this.opts.log;
    if (log.sim_version !== 15) return;
    for (const e of log.events) {
      if (e.tick > tick) break;
      const age = (tick - e.tick) / 26;
      if (age > 1 || (e.kind !== 'go' && e.kind !== 'split')) continue;
      for (const k of e.kind === 'split' ? [e.actor, e.target] : [e.actor]) {
        const s = k === undefined ? undefined : this.squads[k];
        if (!s || k === undefined || s.n <= 0) continue;
        const path = log.frames
          .filter((f) => f.tick >= tick && f.tick <= e.tick + 45 && f.tick % 8 === 0)
          .map((f) => f.squads[k])
          .filter((p) => p !== undefined && p[2] > 0);
        const end = path.at(-1);
        if (!end || Math.hypot(end[0] - s.x, end[1] - s.y) < 26) continue;
        this.fxG.lineStyle(4, s.side === 'attacker' ? 0x8ff3ff : 0xffa08f, 0.75 * (1 - age));
        this.fxG.beginPath();
        this.fxG.moveTo(s.x, s.y);
        for (const p of path) if (p) this.fxG.lineTo(p[0], p[1]);
        this.fxG.strokePath();
        const before = path.at(-2) ?? [s.x, s.y];
        const dir = Math.atan2(end[1] - before[1], end[0] - before[0]);
        for (const turn of [2.5, -2.5])
          this.fxG.lineBetween(
            end[0],
            end[1],
            end[0] + Math.cos(dir + turn) * 13,
            end[1] + Math.sin(dir + turn) * 13,
          );
      }
    }
  }

  private drawCorpses(tick: number) {
    const list = this.timeline.corpses;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nth(list, mid).tick <= tick) lo = mid + 1;
      else hi = mid;
    }
    for (const sp of this.corpses) sp.setVisible(false);
    for (let k = lo - 1; k >= 0 && k >= lo - MAX_CORPSES; k--) {
      const body = nth(list, k);
      const age = tick - body.tick;
      if (age > CORPSE_HOLD + CORPSE_FADE) break;
      const s = nth(this.squads, body.squad);
      const face = facingOf(body.angle);
      const id = soldierFrameId(
        face.dir,
        'fall',
        soldierFrame('fall', SOLDIER_FRAMES.fall, {
          timeMs: 0,
          phase: this.still ? 1 : age / 7,
          offset: 0,
          gallop: false,
        }),
      );
      const sp = nth(this.corpses, k % MAX_CORPSES);
      if (sp.texture.key !== s.texture || String(sp.frame.name) !== String(id)) sp.setTexture(s.texture, id);
      sp.setDisplaySize(sizeOf(s.unit), sizeOf(s.unit))
        .setPosition(OX + body.x, body.y + SOLDIER_DROP)
        .setFlipX(face.flip)
        .setTint(0xc4b6a8)
        .setAlpha(age <= CORPSE_HOLD ? 0.95 : 0.95 * (1 - (age - CORPSE_HOLD) / CORPSE_FADE))
        .setVisible(true);
    }
  }

  /** A green arc over a squad in the trees that arrows are falling on: the leaves stop some of them. */
  private drawTreeCover(lo: number, tick: number, fx: Phaser.GameObjects.Graphics) {
    const { log } = this.opts;
    if (log.terrain !== 'forest' || this.mode === 'end') return;
    for (let f = lo; f >= 0; f--) {
      const frame = log.frames[f] as CombatRanksFrame;
      const age = tick - frame.tick;
      if (age >= 4) break;
      if (age < 0) continue;
      for (const [from, to] of frame.shots ?? []) {
        const b = this.squads[to];
        if (this.squads[from]?.unit !== 'archer' || !b || b.n <= 0) continue;
        if (this.fightsClose(from, frame.tick) || !inTreesRanks(b.x, log.terrain)) continue;
        fx.lineStyle(2, 0x94f5ae, 1 - age / 4);
        fx.beginPath();
        fx.arc(b.x, b.y, 14 + age * 3, -Math.PI * 0.8, -Math.PI * 0.2);
        fx.strokePath();
      }
    }
  }

  /** A short shake on a heavy blow; the view goes back exactly to where it was. */
  private shake(kick: number, tick: number) {
    if (kick <= 0 && !this.shaken) return;
    this.applyView();
    this.shaken = kick > 0;
    if (!this.shaken) return;
    this.battleCam.centerOn(
      OX + this.view.x + Math.sin(tick * 9) * kick,
      this.view.y + Math.cos(tick * 11) * kick,
    );
  }

  /** The tick a squad's shield wall went up, while it still stands. */
  private wallTick(squad: number, tick: number): number | null {
    let since: number | null = null;
    for (const e of this.opts.log.events) {
      if (e.tick > tick) break;
      if (e.kind === 'shieldwall' && e.actor === squad && tick - e.tick <= WALL_TICKS) since = e.tick;
      else if (e.kind === 'breach' && (e.target === squad || e.actor === squad)) since = null;
    }
    return since;
  }

  private ring(x: number, y: number, w: number, h: number, tint: number, alpha: number) {
    this.rings
      .next()
      ?.setPosition(OX + x, y)
      .setDisplaySize(w, h)
      .setTint(tint)
      .setAlpha(alpha);
  }

  /** The last blow has fallen: choose where the winners' flag goes. */
  private startEnding() {
    this.endFlag = undefined;
    if (this.opts.guest) return;
    const { winner } = this.opts.log.summary;
    if (winner !== 'attacker' && winner !== 'defender') return;
    this.endSpot = flagSpot(this.squads, winner);
    this.endFlag = new EndFlag(this, (o) => this.world.add(o), OX, this.endSpot, SIDE_COLOR[winner]);
  }

  private drawLabels() {
    if (this.mode === 'end') {
      // The numbers have done their work; the field belongs to the soldiers.
      const alpha = Math.max(0, 1 - this.endT / 350);
      for (const s of this.squads) s.label.setAlpha(alpha);
      return;
    }
    for (const s of this.squads) s.label.setAlpha(1);
    const scale = 1 / this.view.zoom;
    const hw = (BATTLE_SIM_RANKS.width / 2) * scale;
    const hh = (BATTLE_SIM_RANKS.height / 2) * scale;
    const boxes: LabelBox[] = [];
    const shown: SquadView[] = [];
    for (const s of this.squads) {
      if (s.n <= 0) {
        s.label.setVisible(false);
        continue;
      }
      const spot = pillSpot({ ...s, count: s.n, mine: s.side === 'attacker' });
      if (Math.abs(s.x - this.view.x) < hw && Math.abs(s.y - this.view.y) < hh) {
        spot.x = Math.max(this.view.x - hw + 28 * scale, Math.min(this.view.x + hw - 28 * scale, spot.x));
        spot.y = Math.max(this.view.y - hh + 13 * scale, Math.min(this.view.y + hh - 13 * scale, spot.y));
      }
      boxes.push({ x: spot.x, y: spot.y, w: PILL_W * scale, h: PILL_H * scale });
      shown.push(s);
    }
    declutterLabels(boxes, 2, BATTLE_SIM_RANKS.height - 2);
    shown.forEach((s, i) => {
      const routing = (s.flags & RANKS_FLAG_ROUTING) !== 0;
      const morale = Math.round(s.morale / 5) * 5;
      const wet = inWaterRanks(s.x, s.y, this.opts.log.terrain);
      const sig = `${s.n}:${morale}:${routing ? 1 : 0}:${wet ? 1 : 0}`;
      if (sig !== s.labelSig) {
        s.labelSig = sig;
        fieldTexture(
          this,
          s.label.texture.key,
          PILL_W,
          PILL_H,
          (c) => {
            c.translate(PILL_W / 2, PILL_H / 2);
            drawSquadPill(c, {
              unit: s.unit,
              count: s.n,
              level: s.level,
              morale,
              routing,
              wet,
              mine: s.side === 'attacker',
            });
          },
          true,
        );
      }
      s.label
        .setPosition(OX + nth(boxes, i).x, nth(boxes, i).y)
        .setScale(scale / FX_RES)
        .setVisible(true);
    });
  }

  private drawEventPills(tick: number) {
    const events = this.opts.log.events;
    const seen = new Set<string>();
    const active: CombatRanksEvent[] = [];
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i] as CombatRanksEvent;
      if (ev.tick > tick) continue;
      // A battle led by hand explains itself on the field, not in words.
      if (tick - ev.tick >= PILL_TICKS || this.mode === 'end' || this.opts.live) break;
      // These cover a whole army: the large picture says it.
      if (!EVENT_STYLE[ev.kind] || ev.buff === 'mirror_shield' || ev.buff === 'sandstorm') continue;
      if (SHOWN_NOT_SAID.has(ev.kind) || ev.buff === 'victory_call') continue;
      // Said once about each squad.
      if (
        ev.kind === 'flank' &&
        events.some((o) => o.kind === 'flank' && o.target === ev.target && o.tick < ev.tick)
      )
        continue;
      // The burst already says why the sappers are left with knives.
      if (
        ev.kind === 'noammo' &&
        this.opts.log.events.some((o) => o.kind === 'potburst' && o.tick === ev.tick && o.target === ev.actor)
      )
        continue;
      const key = `${ev.kind}:${ev.target ?? ev.actor ?? 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      active.push(ev);
    }
    // Decisive moments first when there are more than the screen can carry.
    active.sort((a, b) => Number(isDecisive(b)) - Number(isDecisive(a)));
    active.length = Math.min(active.length, this.pills.length);

    const scale = 1 / this.view.zoom;
    const hw = BATTLE_SIM_RANKS.width / 2 / this.view.zoom;
    const hh = BATTLE_SIM_RANKS.height / 2 / this.view.zoom;
    const boxes = active.map((ev) => {
      const age = (tick - ev.tick) / PILL_TICKS;
      const ex = ev.x ?? this.squads[ev.actor ?? 0]?.x ?? 200;
      const ey = ev.y ?? this.squads[ev.actor ?? 0]?.y ?? 270;
      // Always inside what the camera shows.
      return {
        x: Math.max(this.view.x - hw + 48 * scale, Math.min(this.view.x + hw - 48 * scale, ex)),
        y: Math.max(
          this.view.y - hh + 16 * scale,
          Math.min(this.view.y + hh - 16 * scale, ey - 18 - (this.still ? 0 : age * 20)),
        ),
        w: 86 * scale,
        h: 21 * scale,
      };
    });
    declutterLabels(boxes);
    for (let i = 0; i < this.pills.length; i++) {
      const pill = nth(this.pills, i);
      const ev = active[i];
      if (!ev) {
        pill.setVisible(false);
        continue;
      }
      const style = EVENT_STYLE[ev.kind] as PillStyle & { text: string; ring: number };
      const age = (tick - ev.tick) / PILL_TICKS;
      const label =
        ev.kind === 'trap' && ev.trap
          ? LOADOUT_V12.traps[ev.trap].nameAr
          : ev.kind === 'kittrap' && ev.kitTrap
            ? `${BATTLE_KIT.traps[ev.kitTrap].nameAr}!`
            : ev.buff === 'steadfast'
              ? 'ثبتوا مكانهم'
              : style.text;
      const key = eventPillTexture(this, label, style);
      if (pill.texture.key !== key) pill.setTexture(key);
      pill
        .setPosition(OX + nth(boxes, i).x, nth(boxes, i).y)
        .setAlpha(Math.min(1, (1 - age) * 2.2))
        .setDisplaySize(EVENT_PILL_W * scale, EVENT_PILL_H * scale)
        .setVisible(true);
      if (!this.still && age < 0.55 && ev.x !== undefined && ev.y !== undefined) {
        const d = 20 + age * 88;
        this.ring(ev.x, ev.y, d, d, style.ring, 1 - age);
      }
    }
  }

  private drawHud(tick: number) {
    const log = this.opts.log;
    const introA = this.simT < 1600 ? 1 : Math.max(0, (2200 - this.simT) / 600);
    this.banner?.setAlpha(introA * 0.94);
    this.bannerPlate?.setAlpha(introA);
    this.drawGuestHud(tick);
    const zoomed = this.view.zoom > 1.02;
    const hint = this.mode === 'play' && !this.still && (zoomed || this.manual);
    this.viewHint.setVisible(hint);
    if (hint) {
      const text = zoomed ? 'دوس للمشهد الكامل' : 'دوس تاني للمتابعة';
      if (this.viewHint.getData('t') !== text) {
        this.viewHint.setData('t', text);
        setKitText(this.viewHint, text);
        this.viewHint.setOrigin(0, 1);
      }
    }

    // Live headcount (standing and still running) and strength bars.
    let atk = 0;
    let def = 0;
    for (const s of this.squads) {
      if (s.side === 'attacker') atk += s.n;
      else def += s.n;
    }
    const sig = `${atk}:${def}`;
    if (this.opts.guest) def = 0;
    if (sig === this.headSig && tick >= 0) return;
    this.headSig = sig;
    if (this.hud) {
      this.hud.set(true, atk / Math.max(1, log.summary.attacker.start), arDigits(atk));
      return;
    }
    setKitText(this.atkCountTxt, arDigits(atk));
    if (!this.opts.guest) setKitText(this.defCountTxt, arDigits(def));
    const bar = this.barRect().w;
    this.atkBar.setSize(bar * (atk / Math.max(1, log.summary.attacker.start)), 10).setVisible(atk > 0);
    if (this.opts.guest) return;
    this.defBar.setSize(bar * (def / Math.max(1, log.summary.defender.start)), 10).setVisible(def > 0);
    // A rectangle keeps its old origin offset after a resize.
    this.defBar.setDisplayOrigin(this.defBar.width, 0);
  }

  private guestSig = '';
  private guestWord?: Phaser.GameObjects.Text | undefined;

  private drawGuestHud(tick: number) {
    const { guest } = this.opts;
    if (!guest) return;
    const { share, label } = guest.bar(tick);
    if (this.hud) {
      this.hud.set(false, share, label);
      return;
    }
    this.defBar.setSize(this.barRect().w * share, 10).setVisible(share > 0);
    this.defBar.setDisplayOrigin(this.defBar.width, 0);
    const word = this.mode === 'play' && this.simT > 1600 ? guest.word(tick) : null;
    const sig = `${label}|${word?.text ?? ''}`;
    if (sig === this.guestSig) return;
    this.guestSig = sig;
    setKitText(this.defCountTxt, label);
    this.guestWord?.destroy();
    this.guestWord = undefined;
    if (!word) return;
    this.guestWord = kitText(this, this.w / 2, this.by + 20, word.text, {
      size: 17,
      bold: true,
      color: word.color,
      align: 'center',
    })
      .setOrigin(0.5)
      .setDepth(21)
      .setBackgroundColor('#241710')
      .setPadding(14, 5, 14, 5);
    this.battleCam.ignore(this.guestWord);
  }

  private openEndCard(root: Phaser.GameObjects.Container) {
    endCard(this, root, {
      w: this.w,
      h: this.h,
      card: this.opts.live?.card() ?? this.opts.card,
      log: this.opts.log,
      mine: this.opts.viewer ?? 'attacker',
      still: this.still,
      sheet: !!this.opts.live,
      buttons: this.resultButtons(),
      addButton: (x, y, w, b, into) => {
        if (this.opts.live) into.add(resultButton(this, x, y, w, b));
        else this.addBtn(x, y, w, 46, b.label, b.fill, b.onTap, into);
      },
    });
    markDirty(this.game);
  }

  private resultButtons(): { label: string; fill: number; onTap: () => void }[] {
    return [
      {
        label: this.opts.live ? 'اتفرج تاني' : 'تاني',
        fill: 0xe3d3a8,
        onTap: () => {
          this.resultGroup?.destroy();
          this.resultGroup = undefined;
          this.simT = 0;
          this.endT = 0;
          this.endFlag?.destroy();
          this.endFlag = undefined;
          this.sounds.restart();
          this.snap = true;
          this.manual = false;
          this.view = this.goal = FULL_VIEW;
          this.mode = 'play';
          this.paused = false;
          if (this.pauseTxt) setKitText(this.pauseTxt, 'وقّف');
        },
      },
      ...(this.opts.onShare ? [{ label: 'شارك', fill: GOLD, onTap: () => this.opts.onShare?.() }] : []),
      { label: 'تم', fill: 0xe3d3a8, onTap: () => this.opts.onClose() },
    ];
  }

  private showResultCard() {
    if (this.resultGroup) return;
    const card: ResultCardV6 = this.opts.live?.card() ?? this.opts.card;
    const root = this.add.container(0, 0).setDepth(60);
    this.resultGroup = root;
    this.viewHint.setVisible(false);
    this.openEndCard(root);
    play(card.tone === 'bad' ? 'lose' : 'win');
  }
}
