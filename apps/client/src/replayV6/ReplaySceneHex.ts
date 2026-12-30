/**
 * Replay scene of the old Hex battles (Phaser, `sim_version` 11/12): plays a `CombatHexLog` on the 7x10 hex battlefield
 * using the V6 character atlases (`characterArt.ts`) and shared UI kit (`docs/visual-language.md`).
 */
import Phaser from 'phaser';
import {
  BATTLE_SIM_HEX,
  LOADOUT_V12,
  hexCellX,
  hexCellY,
  type CombatHexLog,
  type CombatHexLogUnit,
  type HexCell,
  type HexEvent,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  artKey,
  clipFrame,
  FOOT_Y,
  hasCharacterArt,
  loadCharacterArt,
  makeRedTeam,
  mirrored,
  type ClipName,
  type Team,
  type View,
} from '../formation/characterArt.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import { COLORS, kitText, kitToast, prepareKit, setKitText, WORLD, type ToastKind } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import type { ResultCardV6 } from './resultV6.ts';
import { drawArena, loadArenaArt } from './arenaArt.ts';
import { TERRAIN_GROUND } from './terrainInfo.ts';

export const SIDE_COLOR = { defender: 0xc0463a, attacker: 0x2a9d8f } as const;
export const HEADER = 52;
export const CONTROLS = 84;

type Of<K extends HexEvent['k']> = Extract<HexEvent, { k: K }>;
interface Span {
  t: number;
  end: number;
}
interface Act extends Span {
  clip: ClipName;
  contact?: number;
  dx: number;
  dy: number;
  lunge?: boolean;
}
interface UnitTrack {
  moves: (Of<'move'> | Of<'charge'> | Of<'push'>)[];
  acts: Act[];
  hits: Of<'hit'>[];
  heals: Of<'heal'>[];
  stuns: Span[];
  guard: Span[];
  shred: Span[];
  shield: Span[];
  burn: Span[];
  charge: { t: number; v: number }[];
  death: number;
}

export interface ReplaySceneHexOpts {
  readonly log: CombatHexLog;
  readonly card: ResultCardV6;
  readonly place: string;
  readonly names: { attacker: string; defender: string };
  readonly onClose: () => void;
  readonly onShare?: () => void;
}

const SPEEDS = [1, 2, 4] as const;
const INTRO_MS = 1100;
const END_BEAT_MS = 1400;
const GOLD = 0xf2c14e;

function smoothStep(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  return c * c * (3 - 2 * c);
}

function chargeProgress(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  return c < 0.7 ? (c / 0.7) ** 1.6 * 0.78 : 0.78 + ((c - 0.7) / 0.3) * 0.22;
}

function onSpan(list: readonly Span[], t: number): boolean {
  for (const s of list) if (t >= s.t && t < s.end) return true;
  return false;
}

export class ReplaySceneHex extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private sx = 48;
  private sy = 44;
  private ox = 0;
  private oy = 0;
  private unitSize = 72;

  private tracks: UnitTrack[] = [];
  private projectiles: { t: number; ms: number; s: number; target: number; kind: 'arrow' | 'flask' }[] = [];
  private durationMs = 0;

  private mode: 'intro' | 'play' | 'end' = 'intro';
  private simT = 0;
  private introLeft = INTRO_MS;
  private endLeft = END_BEAT_MS;
  private speedIdx = 0;
  private paused = false;
  private heard = 0;
  private freezeMs = 0;

  private groundG!: Phaser.GameObjects.Graphics;
  private underG!: Phaser.GameObjects.Graphics;
  private overG!: Phaser.GameObjects.Graphics;
  private hudG!: Phaser.GameObjects.Graphics;
  private sprites: (Phaser.GameObjects.Sprite | Phaser.GameObjects.Container)[] = [];
  private callouts: Phaser.GameObjects.Text[] = [];
  private atkCountTxt!: Phaser.GameObjects.Text;
  private defCountTxt!: Phaser.GameObjects.Text;
  private pauseTxt?: Phaser.GameObjects.Text;
  private speedTxt?: Phaser.GameObjects.Text;
  private resultGroup?: Phaser.GameObjects.Container | undefined;

  constructor(
    private readonly opts: ReplaySceneHexOpts,
    private readonly dpr: number,
  ) {
    super('replay-hex');
  }

  preload() {
    loadCharacterArt(this);
    loadArenaArt(this, this.opts.log.terrain);
  }

  create() {
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x2b2118);
    drawOnTimers(this);
    prepareKit(this);
    makeRedTeam(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;

    this.buildTracks();
    this.computeLayout();
    this.groundG = this.add.graphics().setDepth(0);
    this.underG = this.add.graphics().setDepth(2);
    this.overG = this.add.graphics().setDepth(20);
    this.hudG = this.add.graphics().setDepth(30);

    this.drawGround();
    this.createUnitSprites();
    this.createHud();
    this.createControls();
    this.renderFrame();
    markDirty(this.game);
  }

  say(text: string, kind: ToastKind = 'info') {
    if (!this.sys.isActive()) return;
    kitToast(this, text, kind, 2200, HEADER + 36);
    markDirty(this.game);
  }

  private computeLayout() {
    const availH = Math.max(220, this.h - HEADER - CONTROLS - 24);
    const availW = Math.max(240, this.w - 16);
    const cols = this.opts.log.cols;
    const rows = this.opts.log.rows;
    this.sx = Math.min(availW / (cols + 1.1), 62);
    this.sy = Math.min(this.sx * 1.08, availH / (rows - 0.2));
    this.ox = (this.w - this.sx * (cols + 0.5)) / 2;
    this.oy = HEADER + 14 + (availH - this.sy * (rows - 1)) / 2;
    this.unitSize = Math.min(this.sx * 1.42, this.sy * 1.56);
  }

  private px(x: number): number {
    return this.ox + (x + 0.5) * this.sx;
  }

  private py(y: number): number {
    return this.oy + (y / 0.866) * this.sy;
  }

  private buildTracks() {
    const l = this.opts.log;
    this.durationMs = l.summary.durationMs;
    this.tracks = l.units.map((u) => ({
      moves: [],
      acts: [],
      hits: [],
      heals: [],
      stuns: [],
      guard: [],
      shred: [],
      shield: [],
      burn: [],
      charge: [{ t: 0, v: u.energy }],
      death: Infinity,
    }));
    this.projectiles = [];

    for (const e of l.events) {
      if (e.k === 'move' || e.k === 'charge' || e.k === 'push') (this.tracks[e.s] as UnitTrack).moves.push(e);
      if (e.k === 'hit') {
        (this.tracks[e.target] as UnitTrack).hits.push(e);
        if (e.hit === 'burn')
          (this.tracks[e.target] as UnitTrack).burn.push({
            t: e.t,
            end: e.t + BATTLE_SIM_HEX.shoela.burnTickMs + 100,
          });
        if (e.es !== undefined) {
          (this.tracks[e.s] as UnitTrack).charge.push({ t: e.t, v: e.es });
          (this.tracks[e.target] as UnitTrack).charge.push({ t: e.t, v: e.et ?? 0 });
        }
      }
      if (e.k === 'heal') {
        (this.tracks[e.target] as UnitTrack).heals.push(e);
        if (e.es !== undefined) (this.tracks[e.s] as UnitTrack).charge.push({ t: e.t, v: e.es });
      }
      if (
        e.k === 'taunt' ||
        e.k === 'aim' ||
        e.k === 'rear' ||
        e.k === 'antidote' ||
        (e.k === 'windup' && (e.hit === 'brace' || e.hit === 'sweep'))
      ) {
        (this.tracks[e.s] as UnitTrack).charge.push({ t: e.t, v: 0 });
      }
      if (e.k === 'stopped') (this.tracks[e.by] as UnitTrack).charge.push({ t: e.t, v: 0 });
      if (e.k === 'sweep')
        for (const x of e.targets) (this.tracks[x] as UnitTrack).shred.push({ t: e.t, end: e.t + e.ms });
      if (e.k === 'antidote') {
        for (const x of e.targets)
          (this.tracks[x] as UnitTrack).shield.push({
            t: e.t + BATTLE_SIM_HEX.balsam.castMs,
            end: e.t + BATTLE_SIM_HEX.balsam.castMs + e.ms,
          });
      }
      if (e.k === 'taunt') (this.tracks[e.s] as UnitTrack).guard.push({ t: e.t, end: e.t + e.ms });
      if (e.k === 'stun') (this.tracks[e.s] as UnitTrack).stuns.push({ t: e.t, end: e.t + e.ms });
      if (e.k === 'death') (this.tracks[e.s] as UnitTrack).death = e.t;
      if (e.k === 'arrow' || e.k === 'flask')
        this.projectiles.push({ t: e.t, ms: e.ms, s: e.s, target: e.target, kind: e.k });
    }

    const cellOf = (id: number, t: number): HexCell => {
      let at: HexCell = l.units[id] as CombatHexLogUnit;
      for (const m of (this.tracks[id] as UnitTrack).moves) {
        if (m.t > t) break;
        at = m.to;
      }
      return at;
    };
    const dir = (s: number, to: HexCell, t: number) => {
      const a = cellOf(s, t);
      return { dx: hexCellX(to) - hexCellX(a), dy: hexCellY(to) - hexCellY(a) };
    };
    const pushAct = (s: number, a: Act) => {
      const prev = (this.tracks[s] as UnitTrack).acts.at(-1);
      if (prev && prev.end > a.t) prev.end = a.t;
      (this.tracks[s] as UnitTrack).acts.push(a);
    };
    for (const e of l.events) {
      if (e.k === 'move') {
        const prev = (this.tracks[e.s] as UnitTrack).acts.at(-1);
        if (prev && prev.end > e.t) prev.end = e.t;
      }
      if (e.k === 'windup') {
        const ut = (l.units[e.s] as CombatHexLogUnit).type;
        pushAct(e.s, {
          t: e.t,
          end: e.t + e.ms + 340,
          contact: e.t + e.ms,
          clip: e.hit === 'brace' || e.hit === 'sweep' ? 'skill' : 'attack',
          ...dir(e.s, cellOf(e.target, e.t), e.t),
          lunge: ut !== 'archer' && ut !== 'sapper' && ut !== 'hakim',
        });
      }
      if (e.k === 'charge') {
        pushAct(e.s, {
          t: e.t,
          end: e.t + e.ms,
          clip: 'skill',
          dx: hexCellX(e.to) - hexCellX(e.from),
          dy: hexCellY(e.to) - hexCellY(e.from),
        });
      }
      if (e.k === 'stopped')
        pushAct(e.by, {
          t: e.t - 100,
          end: e.t + 380,
          contact: e.t,
          clip: 'skill',
          ...dir(e.by, cellOf(e.s, e.t), e.t),
          lunge: true,
        });
      if (e.k === 'push')
        pushAct(e.by, {
          t: e.t - 60,
          end: e.t + e.ms,
          contact: e.t,
          clip: 'skill',
          ...dir(e.by, e.from, e.t - 1),
          lunge: true,
        });
      if (e.k === 'aim')
        pushAct(e.s, {
          t: e.t,
          end: e.t + e.ms + 220,
          contact: e.t + e.ms,
          clip: 'skill',
          ...dir(e.s, e.at, e.t),
        });
      if (e.k === 'taunt') pushAct(e.s, { t: e.t, end: e.t + 450, clip: 'skill', dx: 0, dy: 0 });
      if (e.k === 'antidote')
        pushAct(e.s, {
          t: e.t,
          end: e.t + BATTLE_SIM_HEX.balsam.castMs + 320,
          contact: e.t + BATTLE_SIM_HEX.balsam.castMs,
          clip: 'skill',
          ...dir(e.s, e.at, e.t),
        });
    }
  }

  private poseOf(id: number, t: number) {
    const u = this.opts.log.units[id] as CombatHexLogUnit;
    const k = this.tracks[id] as UnitTrack;
    let x = hexCellX(u);
    let y = hexCellY(u);
    let moving = false;
    let stepN = 0;
    let dx = 0;
    let dy = u.side === 'attacker' ? -1 : 1;
    let faceT = -1;
    const tt = Math.min(t, k.death);
    for (let i = 0; i < k.moves.length; i++) {
      const m = k.moves[i] as
        | {
            readonly t: number;
            readonly k: 'move';
            readonly s: number;
            readonly from: HexCell;
            readonly to: HexCell;
            readonly ms: number;
            readonly ride?: true;
          }
        | {
            readonly t: number;
            readonly k: 'charge';
            readonly s: number;
            readonly target: number;
            readonly from: HexCell;
            readonly to: HexCell;
            readonly ms: number;
          }
        | {
            readonly t: number;
            readonly k: 'push';
            readonly s: number;
            readonly by: number;
            readonly from: HexCell;
            readonly to: HexCell;
            readonly ms: number;
          };
      if (m.t > tt) break;
      const p = Math.min(1, (tt - m.t) / m.ms);
      const q = m.k === 'push' ? 1 - (1 - p) ** 3 : m.k === 'charge' ? chargeProgress(p) : smoothStep(p);
      stepN = i + q;
      const mx = hexCellX(m.to) - hexCellX(m.from);
      const my = hexCellY(m.to) - hexCellY(m.from);
      x = hexCellX(m.from) + mx * q;
      y = hexCellY(m.from) + my * q;
      const back = m.k === 'push' ? -1 : 1;
      moving = p < 1 && back > 0;
      dx = mx * back;
      dy = my * back;
      faceT = m.t;
    }
    let act: Act | null = null;
    for (const a of k.acts) {
      if (a.t > tt) break;
      if ((a.dx || a.dy) && a.t >= faceT) {
        dx = a.dx;
        dy = a.dy;
      }
      if (tt < a.end) act = a;
    }
    let hp = u.maxHp;
    let hpT = -1;
    let hitAgo = Infinity;
    for (const h of k.hits) {
      if (h.t > t) break;
      hp = h.hp;
      hpT = h.t;
      hitAgo = t - h.t;
    }
    for (const h of k.heals) {
      if (h.t > t) break;
      if (h.t >= hpT) {
        hp = h.hp;
        hpT = h.t;
      }
    }
    let energy = u.energy;
    for (const c of k.charge) {
      if (c.t > t) break;
      energy = c.v;
    }
    return { x, y, moving, stepN, dx, dy, act, hp, hitAgo, energy, stunned: onSpan(k.stuns, tt) };
  }

  private drawGround() {
    const g = this.groundG;
    g.clear();
    // The painted arena for this terrain. The replay needs no grid: only a faint footprint of each cell.
    const painted = drawArena(this, this.opts.log.terrain, 0, HEADER, this.w, this.h - HEADER - CONTROLS, -1);
    if (!painted) {
      g.fillStyle(TERRAIN_GROUND[this.opts.log.terrain], 1);
      g.fillRect(0, HEADER, this.w, this.h - HEADER - CONTROLS);
    }
    const cols = this.opts.log.cols;
    const rows = this.opts.log.rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = this.px(hexCellX({ c, r }));
        const cy = this.py(hexCellY({ c, r }));
        const pts: Phaser.Math.Vector2[] = [];
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i + Math.PI / 6;
          pts.push(
            new Phaser.Math.Vector2(cx + Math.cos(a) * this.sx * 0.56, cy + Math.sin(a) * this.sy * 0.64),
          );
        }
        if (painted) {
          g.lineStyle(1, 0x1d140b, 0.07);
          g.strokePoints(pts, true);
          continue;
        }
        const tint = r < 4 ? SIDE_COLOR.defender : r > 5 ? SIDE_COLOR.attacker : 0x283214;
        g.fillStyle(tint, r < 4 || r > 5 ? 0.14 : 0.08);
        g.fillPoints(pts, true);
        g.lineStyle(1, 0x1d140b, 0.18);
        g.strokePoints(pts, true);
      }
    }
  }

  private createUnitSprites() {
    this.sprites = this.opts.log.units.map((u) => {
      const team: Team = u.side === 'attacker' ? 'teal' : 'red';
      if (hasCharacterArt(this, u.type)) {
        const key = artKey(u.type, team);
        const frame = clipFrame(this, u.type, u.side === 'attacker' ? 'back' : 'front', 'idle', 0);
        const sp = this.add.sprite(0, 0, key, frame).setOrigin(0.5, FOOT_Y);
        const sc = (this.unitSize / 128) * (u.type === 'cavalry' ? 1.08 : 1);
        sp.setScale(sc);
        return sp;
      }
      return drawFighterToken(this, u.type, u.level, { r: 16, ring: SIDE_COLOR[u.side], team });
    });
  }

  private createHud() {
    this.hudG.clear();
    this.hudG.fillStyle(0x2b2118, 0.96).fillRect(0, 0, this.w, HEADER);
    this.hudG.fillStyle(0x2b2118, 0.96).fillRect(0, this.h - CONTROLS, this.w, CONTROLS);
    kitText(this, this.w / 2, 13, this.opts.place, { size: 13, color: COLORS.cream, align: 'center' })
      .setOrigin(0.5, 0.5)
      .setDepth(32);
    this.atkCountTxt = kitText(this, 14, 34, arDigits(this.opts.log.summary.attacker.start), {
      size: 16,
      color: '#5be0d1',
      bold: true,
    })
      .setOrigin(0, 0.5)
      .setDepth(32);
    this.defCountTxt = kitText(this, this.w - 14, 34, arDigits(this.opts.log.summary.defender.start), {
      size: 16,
      color: '#ff8a7c',
      bold: true,
    })
      .setOrigin(1, 0.5)
      .setDepth(32);
  }

  private addBtn(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    fill: number,
    onTap: () => void,
    parent?: Phaser.GameObjects.Container,
  ): Phaser.GameObjects.Text {
    const g = this.add.graphics().setDepth(34);
    g.fillStyle(fill, 1).lineStyle(2, WORLD.ink, 1);
    g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 10).strokeRoundedRect(x - w / 2, y - h / 2, w, h, 10);
    const t = kitText(this, x, y, label, { size: 14, bold: true, color: COLORS.ink, align: 'center' })
      .setOrigin(0.5)
      .setDepth(35);
    const hit = this.add
      .zone(x, y, Math.max(48, w), Math.max(48, h))
      .setInteractive({ useHandCursor: true })
      .setDepth(36);
    hit.on('pointerup', onTap);
    if (parent) parent.add([g, t, hit]);
    return t;
  }

  private createControls() {
    const y = this.h - CONTROLS / 2;
    const gap = 8;
    const bw = Math.min(86, Math.floor((this.w - 28 - gap * 3) / 4));
    const startX = (this.w - (bw * 4 + gap * 3)) / 2 + bw / 2;

    this.pauseTxt = this.addBtn(startX, y, bw, 48, 'وقّف', 0xe3d3a8, () => {
      this.paused = !this.paused;
      if (this.pauseTxt) setKitText(this.pauseTxt, this.paused ? 'كمّل' : 'وقّف');
    });

    this.speedTxt = this.addBtn(
      startX + (bw + gap),
      y,
      bw,
      48,
      `×${arDigits(SPEEDS[this.speedIdx] as 1 | 2 | 4)}`,
      0xe3d3a8,
      () => {
        this.speedIdx = (this.speedIdx + 1) % SPEEDS.length;
        if (this.speedTxt) setKitText(this.speedTxt, `×${arDigits(SPEEDS[this.speedIdx] as 1 | 2 | 4)}`);
      },
    );

    this.addBtn(startX + (bw + gap) * 2, y, bw, 48, 'النتيجة', GOLD, () => {
      this.simT = this.durationMs;
      this.mode = 'end';
      this.endLeft = 0;
      this.showResultCard();
    });

    this.addBtn(startX + (bw + gap) * 3, y, bw, 48, 'قفل', 0xe3d3a8, () => this.opts.onClose());
  }

  private spawnCallout(x: number, y: number, text: string, color: string) {
    const tx = kitText(this, Math.max(54, Math.min(this.w - 54, x)), y, text, {
      size: 16,
      color,
      bold: true,
      align: 'center',
      stroke: '#1d140b',
    })
      .setOrigin(0.5, 0.5)
      .setDepth(28);
    this.callouts.push(tx);
    this.tweens.add({
      targets: tx,
      y: y - 22,
      alpha: 0,
      duration: 850,
      ease: 'Cubic.Out',
      onComplete: () => {
        tx.destroy();
        this.callouts = this.callouts.filter((c) => c !== tx);
      },
    });
  }

  override update(_time: number, delta: number) {
    const dt = Math.min(50, delta);
    if (this.mode === 'intro') {
      this.introLeft -= dt;
      if (this.introLeft <= 0) this.mode = 'play';
      this.renderFrame();
      return;
    }
    if (this.mode === 'play' && !this.paused) {
      if (this.freezeMs > 0) {
        this.freezeMs -= dt;
      } else {
        this.simT += dt * (SPEEDS[this.speedIdx] as 1 | 2 | 4);
        this.processAudioAndCallouts();
        if (this.simT >= this.durationMs) {
          this.simT = this.durationMs;
          this.mode = 'end';
          this.endLeft = END_BEAT_MS;
        }
      }
      this.renderFrame();
      return;
    }
    if (this.mode === 'end') {
      this.renderFrame();
      if (this.endLeft > 0) {
        this.endLeft -= dt;
        if (this.endLeft <= 0) this.showResultCard();
      }
    }
  }

  private processAudioAndCallouts() {
    const evs = this.opts.log.events;
    for (; this.heard < evs.length && (evs[this.heard] as HexEvent).t <= this.simT; this.heard++) {
      const e = evs[this.heard] as HexEvent;
      if (e.k === 'relic') {
        const row = e.side === 'attacker' ? 7 : 2;
        this.spawnCallout(
          this.w / 2,
          this.py(hexCellY({ c: 3, r: row })),
          LOADOUT_V12.relics[e.id].nameAr,
          '#ffe08a',
        );
      } else if (e.k === 'trap') {
        const x = Math.max(68, Math.min(this.w - 68, this.px(hexCellX(e.at))));
        this.spawnCallout(x, this.py(hexCellY(e.at)), LOADOUT_V12.traps[e.id].nameAr, '#ffb86c');
      } else if (e.k === 'stopped') {
        play('hit');
        this.freezeMs = 80;
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'اتوقف!', '#ffffff');
      } else if (e.k === 'push') {
        play('hit');
        this.freezeMs = 55;
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'زقّة!', '#ffffff');
      } else if (e.k === 'sweep') {
        play('hit');
        this.freezeMs = 55;
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'كاسحة!', '#ffb86c');
      } else if (e.k === 'cauldron') {
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'نار!', '#ff8547');
      } else if (e.k === 'antidote') {
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'ترياق!', '#6ef0a6');
      } else if (e.k === 'charge') {
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.8, 'اندفاعة!', '#ffd84d');
      } else if (e.k === 'taunt') {
        const p = this.poseOf(e.s, e.t);
        this.spawnCallout(this.px(p.x), this.py(p.y) - this.unitSize * 0.75, 'تعالوا لي', '#ffe08a');
      }
    }
  }

  private renderFrame() {
    const t = this.simT;
    const l = this.opts.log;
    this.underG.clear();
    this.overG.clear();

    // Under-foot zones & rings
    for (const e of l.events) {
      const d = t - e.t;
      if (d < 0) break;
      if (e.k === 'cauldron' && d >= e.ms && d < e.ms + e.durMs) {
        const x = this.px(hexCellX(e.at));
        const y = this.py(hexCellY(e.at));
        const rem = Math.min(1, (e.ms + e.durMs - d) / 450);
        this.underG.fillStyle(0xff5a1f, 0.32 * rem);
        this.underG.fillEllipse(x, y, this.sx * 2.8, this.sy * 2.4);
        this.underG.lineStyle(2, 0xff8c38, 0.7 * rem);
        this.underG.strokeEllipse(x, y, this.sx * 2.8, this.sy * 2.4);
      } else if (e.k === 'aim' && d < e.ms + 550) {
        const x = this.px(hexCellX(e.at));
        const y = this.py(hexCellY(e.at));
        const col =
          (l.units[e.s] as CombatHexLogUnit).type === 'sapper'
            ? 0xff6a2b
            : SIDE_COLOR[(l.units[e.s] as CombatHexLogUnit).side];
        this.underG.fillStyle(col, 0.22);
        this.underG.fillEllipse(x, y, this.sx * 2.7, this.sy * 2.3);
        this.underG.lineStyle(2, col, 0.75);
        this.underG.strokeEllipse(x, y, this.sx * 2.7, this.sy * 2.3);
      } else if (e.k === 'sweep' && d < 360) {
        const p = this.poseOf(e.s, e.t);
        const q = d / 360;
        this.underG.lineStyle(5 * (1 - q * 0.5), 0xff9d42, 0.85 * (1 - q));
        this.underG.strokeEllipse(
          this.px(p.x),
          this.py(p.y),
          this.sx * (0.9 + q * 2.1),
          this.sy * (0.75 + q * 1.8),
        );
      } else if (
        e.k === 'antidote' &&
        d >= BATTLE_SIM_HEX.balsam.castMs &&
        d < BATTLE_SIM_HEX.balsam.castMs + 550
      ) {
        const q = (d - BATTLE_SIM_HEX.balsam.castMs) / 550;
        const x = this.px(hexCellX(e.at));
        const y = this.py(hexCellY(e.at));
        this.underG.lineStyle(4 * (1 - q * 0.4), 0x6ef0a6, 0.75 * (1 - q));
        this.underG.strokeEllipse(x, y, this.sx * (1 + q * 3.4), this.sy * (0.85 + q * 2.9));
      } else if (e.k === 'taunt' && d < 500) {
        const p = this.poseOf(e.s, t);
        const q = d / 500;
        this.underG.lineStyle(4, 0xffffff, 0.8 * (1 - q));
        this.underG.strokeEllipse(
          this.px(p.x),
          this.py(p.y),
          this.sx * (1 + q * 3),
          this.sy * (0.85 + q * 2.5),
        );
      }
    }

    // Units
    let atkAlive = 0;
    let defAlive = 0;
    let atkHp = 0;
    let defHp = 0;
    let atkMax = 0;
    let defMax = 0;

    for (const u of l.units) {
      const k = this.tracks[u.id] as UnitTrack;
      const p = this.poseOf(u.id, t);
      const dead = t >= k.death;
      const since = t - k.death;
      if (u.side === 'attacker') {
        atkMax += u.maxHp;
        if (!dead) {
          atkAlive++;
          atkHp += p.hp;
        }
      } else {
        defMax += u.maxHp;
        if (!dead) {
          defAlive++;
          defHp += p.hp;
        }
      }

      const obj = this.sprites[u.id] as Phaser.GameObjects.Sprite | Phaser.GameObjects.Container;
      if (dead && since > 1800) {
        obj.setVisible(false);
        continue;
      }
      obj.setVisible(true);
      const gx = this.px(p.x);
      const gy = this.py(p.y);
      let ux = gx;
      let uy = gy;
      if (p.act?.lunge && p.act.contact !== undefined) {
        const d = t - p.act.contact;
        const len = Math.hypot(p.act.dx, p.act.dy) || 1;
        const push = d < 0 ? -0.1 : d < 100 ? 0.28 : 0.28 * Math.max(0, 1 - (d - 100) / 220);
        ux += (p.act.dx / len) * this.sx * push;
        uy += (p.act.dy / len) * this.sy * push;
      }

      if (!dead) {
        // Hollow team ring + status rings
        this.underG.fillStyle(0x141008, 0.24);
        this.underG.fillEllipse(gx, gy + 1, this.sx * 0.54, this.sx * 0.2);
        this.underG.lineStyle(3, SIDE_COLOR[u.side], 0.92);
        this.underG.strokeEllipse(gx, gy, this.sx * 0.78, this.sx * 0.34);
        if (p.energy >= BATTLE_SIM_HEX.energy.max) {
          this.underG.lineStyle(2, GOLD, 0.75);
          this.underG.strokeEllipse(gx, gy, this.sx * 0.92, this.sx * 0.42);
        }
        if (onSpan(k.guard, t)) {
          this.underG.lineStyle(2.5, 0xffffff, 0.9);
          this.underG.strokeEllipse(gx, gy, this.sx * 1.04, this.sx * 0.46);
        }
        if (onSpan(k.shield, t)) {
          this.overG.lineStyle(2.5, 0x6ef0a6, 0.75);
          this.overG.strokeEllipse(gx, gy - this.unitSize * 0.28, this.sx * 0.82, this.sx * 0.68);
        }
        if (onSpan(k.shred, t)) {
          this.underG.lineStyle(2, 0xff9d42, 0.9);
          this.underG.strokeEllipse(gx, gy, this.sx * 0.96, this.sx * 0.44);
        }
        if (onSpan(k.burn, t)) {
          this.overG.fillStyle(0xff6a2b, 0.45);
          this.overG.fillEllipse(gx, gy - this.unitSize * 0.2, this.sx * 0.44, this.sx * 0.3);
        }
      }

      obj.setPosition(ux, uy);
      obj.setDepth(dead ? 3 : 5 + Math.round(p.y * 10));
      obj.setAlpha(dead ? Math.max(0, 1 - Math.max(0, since - 1000) / 800) : 1);

      if (obj instanceof Phaser.GameObjects.Sprite) {
        const view: View = p.dy < -0.01 ? 'back' : 'front';
        const flip = mirrored(view, p.dx < -0.01, u.type);
        obj.setFlipX(flip);
        let clip: ClipName = 'idle';
        if (dead) clip = 'death';
        else if (p.stunned || (p.hitAgo < 220 && !p.act && !p.moving)) clip = 'hit';
        else if (p.act) clip = p.act.clip;
        else if (p.moving) clip = 'walk';
        else if (this.mode === 'end' && u.side === l.summary.winner) clip = 'victory';
        const frameIdx = dead
          ? Math.floor(since / 95)
          : clip === 'walk'
            ? Math.floor(p.stepN * 6)
            : clip === 'attack' || clip === 'skill'
              ? Math.floor(
                  ((t - (p.act?.t ?? t)) / Math.max(120, (p.act?.end ?? t + 300) - (p.act?.t ?? t))) * 4,
                )
              : Math.floor((t + u.id * 113) / 220);
        const fName = clipFrame(this, u.type, view, clip, Math.max(0, frameIdx));
        if (fName) obj.setFrame(fName);
      }

      // HP bar above wounded fighters
      if (!dead && p.hp < u.maxHp) {
        const bw = this.sx * 0.62;
        const bx = gx - bw / 2;
        const by = gy - this.unitSize * 0.84;
        this.overG.fillStyle(0x1d140b, 0.9);
        this.overG.fillRect(bx - 1, by - 1, bw + 2, 7);
        this.overG.fillStyle(SIDE_COLOR[u.side], 1);
        this.overG.fillRect(bx, by, bw * Math.max(0, p.hp / u.maxHp), 3.5);
        this.overG.fillStyle(GOLD, 1);
        this.overG.fillRect(bx, by + 4, bw * Math.min(1, p.energy / BATTLE_SIM_HEX.energy.max), 1.5);
      }
    }

    // Projectiles
    for (const pr of this.projectiles) {
      if (t < pr.t || t > pr.t + pr.ms) continue;
      const s = this.poseOf(pr.s, pr.t);
      const e = this.poseOf(pr.target, t);
      const q = (t - pr.t) / pr.ms;
      const x0 = this.px(s.x);
      const y0 = this.py(s.y) - this.unitSize * 0.36;
      const x1 = this.px(e.x);
      const y1 = this.py(e.y) - this.unitSize * 0.3;
      const arc = Math.sin(q * Math.PI) * 34;
      const px = x0 + (x1 - x0) * q;
      const py = y0 + (y1 - y0) * q - arc;
      if (pr.kind === 'flask') {
        this.overG.fillStyle(0xff6a2b, 1).fillCircle(px, py, 5.5);
        this.overG.fillStyle(0xffe08a, 1).fillCircle(px, py - 1, 2.8);
      } else {
        this.overG.lineStyle(2.5, 0xf4f1e6, 1);
        const pq = Math.max(0, q - 0.14);
        const px0 = x0 + (x1 - x0) * pq;
        const py0 = y0 + (y1 - y0) * pq - Math.sin(pq * Math.PI) * 34;
        this.overG.lineBetween(px0, py0, px, py);
      }
    }

    // Hit & heal flashes
    for (const e of l.events) {
      const d = t - e.t;
      if (d < 0) break;
      if (d > 420) continue;
      if (e.k === 'hit' && d < 200) {
        const b = this.poseOf(e.target, e.t);
        const q = d / 200;
        const col =
          e.hit === 'burn' || e.hit === 'flask' ? 0xff6a2b : e.hit === 'sweep' ? 0xffb35c : 0xffe08a;
        this.overG.fillStyle(col, 0.85 * (1 - q));
        this.overG.fillCircle(this.px(b.x), this.py(b.y) - this.unitSize * 0.34, 6 + q * 10);
      } else if (e.k === 'heal' && d < 420) {
        const b = this.poseOf(e.target, e.t);
        const q = d / 420;
        this.overG.fillStyle(0x6ef0a6, 1 - q);
        this.overG.fillCircle(this.px(b.x), this.py(b.y) - this.unitSize * 0.35 - q * 20, 4.5);
      }
    }

    // Update top HP bars
    setKitText(this.atkCountTxt, arDigits(atkAlive));
    setKitText(this.defCountTxt, arDigits(defAlive));
    const barW = Math.max(40, (this.w - 108) / 2);
    const barY = 30;
    this.hudG.fillStyle(0x150e08, 1);
    this.hudG.fillRoundedRect(46, barY, barW, 10, 5);
    this.hudG.fillRoundedRect(this.w - 46 - barW, barY, barW, 10, 5);
    this.hudG.fillStyle(SIDE_COLOR.attacker, 1);
    this.hudG.fillRoundedRect(46, barY, barW * (atkMax ? atkHp / atkMax : 0), 10, 5);
    const defW = barW * (defMax ? defHp / defMax : 0);
    this.hudG.fillStyle(SIDE_COLOR.defender, 1);
    this.hudG.fillRoundedRect(this.w - 46 - defW, barY, defW, 10, 5);
  }

  private showResultCard() {
    if (this.resultGroup) return;
    const card: ResultCardV6 = this.opts.card;
    const root = this.add.container(0, 0).setDepth(60);
    this.resultGroup = root;
    const shade = this.add.rectangle(this.w / 2, this.h / 2, this.w, this.h, 0x0e0a06, 0.72).setInteractive();
    root.add(shade);

    const pw = Math.min(350, this.w - 28);
    const ph = Math.min(440, this.h - 60);
    const px = (this.w - pw) / 2;
    const py = (this.h - ph) / 2;
    const panel = this.add.graphics();
    panel.fillStyle(WORLD.paper, 1).lineStyle(3, WORLD.ink, 1);
    panel.fillRoundedRect(px, py, pw, ph, 14).strokeRoundedRect(px, py, pw, ph, 14);
    root.add(panel);

    const headlineColor = card.tone === 'good' ? COLORS.good : card.tone === 'bad' ? COLORS.bad : COLORS.ink;
    root.add(
      kitText(this, this.w / 2, py + 34, card.headline, {
        size: 22,
        bold: true,
        color: headlineColor,
        align: 'center',
      }).setOrigin(0.5, 0.5),
    );
    root.add(
      kitText(this, this.w / 2, py + 64, `${card.terrainName} · ${card.detail}`, {
        size: 13,
        color: COLORS.inkSoft,
        align: 'center',
      }).setOrigin(0.5, 0.5),
    );

    const lines: string[] = [
      `${card.mine.title}: باقي ${arDigits(card.mine.survivors)}`,
      `${card.theirs.title}: باقي ${arDigits(card.theirs.survivors)}`,
      ...card.effectLines,
      ...card.objectiveLines,
    ];
    let ly = py + 98;
    for (const ln of lines.slice(0, 8)) {
      root.add(
        kitText(this, this.w / 2, ly, ln, {
          size: 13,
          color: COLORS.ink,
          align: 'center',
          width: pw - 32,
        }).setOrigin(0.5, 0),
      );
      ly += 26;
    }

    const btnY = py + ph - 42;
    const btns: { label: string; fill: number; onTap: () => void }[] = [
      {
        label: 'تاني',
        fill: 0xe3d3a8,
        onTap: () => {
          this.resultGroup?.destroy();
          this.resultGroup = undefined;
          this.simT = 0;
          this.heard = 0;
          this.mode = 'play';
          this.paused = false;
          if (this.pauseTxt) setKitText(this.pauseTxt, 'وقّف');
        },
      },
      ...(this.opts.onShare ? [{ label: 'شارك', fill: GOLD, onTap: () => this.opts.onShare?.() }] : []),
      { label: 'تم', fill: 0xe3d3a8, onTap: () => this.opts.onClose() },
    ];
    const bw = Math.floor((pw - 32 - (btns.length - 1) * 8) / btns.length);
    btns.forEach((b, i) => {
      const bx = px + 16 + bw / 2 + i * (bw + 8);
      this.addBtn(bx, btnY, bw, 48, b.label, b.fill, b.onTap, root);
    });
    markDirty(this.game);
  }
}
