/**
 * Combat V6 replay scene (Phaser): plays a `sim_version` 10 log on the diagonal field (red top-left, teal bottom-right).
 * The sim already decided everything; this only draws `logPlayback.ts` samples: fighters walking between 400 ms frames,
 * HP bars, projectiles, skill rings and banners, fire/rain zones, hit flashes, death remains for 2.5 s, a terrain
 * banner at the start and a winner beat plus the result card at the end. Fighters are the character atlases
 * (`formation/characterArt.ts`) moved by `figureMotionV6.ts`: one drawing cut into body and legs while standing and
 * walking, drawn poses for swings, casts and falls. The step 7 placeholder disc is the fallback when the art is missing. Touch targets are at least 48 px.
 *
 * Feel (docs/characters/art-style.md): a short slow beat on deaths and heavy skills, projectiles that travel from
 * the shooter to the target between `t` and `hitT`, a lunge on melee swings, remains left where a fighter fell.
 */
import Phaser from 'phaser';
import { V6_UNIT_NAMES, type CombatV6Log, type V6Unit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawFighterToken, UNIT_FILL } from '../formation/FormationSceneV6.ts';
import {
  artKey,
  clipFrame,
  clipTiming,
  FOOT_Y,
  frameAt,
  hasCharacterArt,
  hasRig,
  loadCharacterArt,
  makeRedTeam,
  mirrored,
  rigBoots,
  rigFrame,
  rigTexture,
  type View,
} from '../formation/characterArt.ts';
import { figureSize } from '../formation/fighterToken.ts';
import { drawOnTimers } from '../ui/gameLife.ts';
import { COLORS, kitText, kitToast, prepareKit, setKitText, WORLD, type ToastKind } from '../ui/kit/index.ts';
import {
  advance,
  buildTrack,
  logDuration,
  momentsAt,
  REMAINS_MS,
  sampleAt,
  SKILL_BANNER_MS,
  type SPEEDS,
  required,
  walkBob,
  type Track,
} from './logPlayback.ts';
import {
  breathAt,
  buildHits,
  buildMotion,
  buildPoses,
  bootOffset,
  hitAt,
  horseImpacts,
  horseBeat,
  motionAt,
  poseAt,
  type FigureState,
  type HitState,
  type PoseState,
} from './figureMotionV6.ts';
import type { ResultCardV6 } from './resultV6.ts';
import { TERRAIN_GROUND } from './terrainInfo.ts';

/** Defender deploys top-left (red), attacker bottom-right (teal): the owner's diagonal. */
export const SIDE_COLOR = { defender: 0xc0463a, attacker: 0x2a9d8f } as const;
export const HEADER = 52;
export const CONTROLS = 84;
const PAD = 14;
const INTRO_MS = 1900;
const END_BEAT_MS = 1500;
/** Playback slows for this long (never freezes) on a death or a heavy blow: Haddam's sweep, Barq's charge. */
export const HIT_STOP_MS = 80;
const HIT_STOP_SPEED = 0.3;
const HEAVY_SKILLS: ReadonlySet<string> = new Set(['sweep', 'charge']);
const BTN = 52;
const GOLD = 0xf2c14e;

export interface ReplaySceneV6Opts {
  readonly log: CombatV6Log;
  readonly card: ResultCardV6;
  readonly place: string;
  readonly names: { attacker: string; defender: string };
  readonly onClose: () => void;
  readonly onShare?: () => void;
}

type Mode = 'intro' | 'play' | 'end';

interface UnitView {
  token: Phaser.GameObjects.Container;
  r: number;
  /** The character figure when the art is loaded (else the token is the placeholder disc). */
  fig?: Phaser.GameObjects.Image;
  /** The same fighter as body + legs, for standing and walking (not for Barq). */
  rig?: Rig;
  unit: V6Unit;
  view: View;
}

interface Rig {
  root: Phaser.GameObjects.Container;
  legs: readonly [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  body: Phaser.GameObjects.Image;
  boots: readonly [number, number];
  mirrored: boolean;
}

/** Frame units (the art's 128 px square): where the body hangs on the hips, and the line under the feet. */
const FRAME = 128;
const HIP_Y = 98;
const SOLE_Y = FOOT_Y * FRAME;

/** Defender (red, top-left) faces the camera; the attacker (teal, bottom-right) is seen from behind. */
const replaySize = (r: number, unit: V6Unit) => figureSize(r) * (unit === 'cavalry' ? 1.06 : 0.95);
const SIDE_TEAM = { defender: 'red', attacker: 'teal' } as const;
const SIDE_VIEW = { defender: 'front', attacker: 'back' } as const;

export class ReplaySceneV6 extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private s = 3;
  private fx0 = 0;
  private fy0 = 0;
  private track!: Track;
  private end = 0;
  private motion!: ReturnType<typeof buildMotion>;
  private impacts!: ReturnType<typeof horseImpacts>;
  private poses!: ReturnType<typeof buildPoses>;
  private hits!: ReturnType<typeof buildHits>;
  private t = 0;
  private speed: (typeof SPEEDS)[number] = 1;
  private playing = true;
  private mode: Mode = 'intro';
  private modeAt = 0;
  private holdUntil = 0;
  private lastT = 0;
  private views: UnitView[] = [];
  private remains!: Phaser.GameObjects.Graphics;
  private fxg!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private progress!: Phaser.GameObjects.Graphics;
  private controls: Phaser.GameObjects.GameObject[] = [];
  private introLayer: Phaser.GameObjects.Container | undefined;
  private panel: Phaser.GameObjects.Container | undefined;
  private endBanner: Phaser.GameObjects.Container | undefined;
  private playIcon!: Phaser.GameObjects.Graphics;
  private speedLabel!: Phaser.GameObjects.Text;
  private skillShownAt = -1;
  private dim: Phaser.GameObjects.Rectangle | undefined;

  constructor(
    private readonly opts: ReplaySceneV6Opts,
    private readonly dpr: number,
  ) {
    super('replay-v6');
  }

  /** Test/DEV hook. */
  get state() {
    return { t: this.t, end: this.end, mode: this.mode, playing: this.playing, speed: this.speed };
  }

  preload() {
    loadCharacterArt(this);
  }

  create() {
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x2b2118);
    makeRedTeam(this);
    drawOnTimers(this);
    prepareKit(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    const { log } = this.opts;
    this.track = buildTrack(log);
    this.end = logDuration(log);
    this.motion = buildMotion(log, this.track);
    this.impacts = horseImpacts(log);
    this.hits = buildHits(log, this.motion);
    this.poses = buildPoses(log, (u, clip) => {
      const unit = required(log.units[u]);
      const type = unit.type as V6Unit;
      return hasCharacterArt(this, type) ? clipTiming(this, type, SIDE_VIEW[unit.side], clip) : { frames: 3, contact: 1 };
    });
    const availH = this.h - HEADER - CONTROLS - PAD;
    const a = log.arena;
    this.s = Math.max(1.5, Math.min((this.w - PAD * 2) / a.width, availH / a.height));
    this.fx0 = Math.round((this.w - a.width * this.s) / 2);
    this.fy0 = Math.round(HEADER + (availH - a.height * this.s) / 2);
    this.drawGround();
    this.remains = this.add.graphics().setDepth(5);
    log.units.forEach((u) => {
      const r = Math.max(9, Math.min(16, u.radius * this.s * 0.95));
      const unit = u.type as V6Unit;
      const view = SIDE_VIEW[u.side];
      if (hasCharacterArt(this, unit)) {
        // Ground ring in the side's colour under the feet, the figure standing on it.
        const ring = this.add.graphics();
        ring.fillStyle(0x1b1410, 0.3).fillEllipse(0, 0, r * 2, r * 0.7);
        ring.lineStyle(2.5, SIDE_COLOR[u.side], 1).strokeEllipse(0, 0, r * 2.1, r * 0.8);
        const size = replaySize(r, unit);
        const fig = this.add
          .image(0, 0, artKey(unit, SIDE_TEAM[u.side]), frameAt(this, unit, view, 'idle', 0))
          .setOrigin(0.5, FOOT_Y)
          .setDisplaySize(size, size);
        const token = this.add.container(0, 0, [ring, fig]);
        const v: UnitView = { token, r, fig, unit, view };
        if (hasRig(this, unit)) {
          v.rig = this.makeRig(unit, view, SIDE_TEAM[u.side], size);
          token.add(v.rig.root);
        }
        this.views.push(v);
      } else {
        const token = drawFighterToken(this, unit, u.level, { r, ring: SIDE_COLOR[u.side], badge: false });
        this.views.push({ token, r, unit, view });
      }
    });
    this.hud = this.add.graphics().setDepth(2000);
    this.fxg = this.add.graphics().setDepth(1500);
    this.banner = kitText(this, this.w / 2, this.fy0 + 20, '', {
      size: 22,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#2b2118',
    })
      .setDepth(3000)
      .setVisible(false);
    this.drawHeader();
    this.drawControls();
    this.showIntro();
    this.render(0);
    // DEV hook for headless checks (`window.__replayV6`).
    if (import.meta.env.DEV) (window as unknown as { __replayV6?: unknown }).__replayV6 = this;
  }

  /** Body and legs in frame units inside one scaled container, feet on (0, 0). */
  private makeRig(unit: V6Unit, view: View, team: 'red' | 'teal', size: number): Rig {
    const boots = rigBoots(this, unit, view);
    const part = (name: 'body' | 'legL' | 'legR', px: number, py: number) =>
      this.add.image(0, 0, rigTexture(team), rigFrame(unit, view, name)).setOrigin(px / FRAME, py / FRAME);
    const legs = [part('legL', boots[0], SOLE_Y), part('legR', boots[1], SOLE_Y)] as const;
    const body = part('body', FRAME / 2, HIP_Y);
    const root = this.add.container(0, 0, [legs[0], legs[1], body]).setScale(size / FRAME);
    return { root, legs, body, boots, mirrored: false };
  }

  /** Standing and walking: planted feet that step with the ground covered, a body that breathes, dips and leans. */
  private moveRig(rig: Rig, unit: number, m: FigureState, walk: number, flip: number, breath: number, hit: HitState | null) {
    const k = rig.root.scaleY;
    rig.legs.forEach((leg, i) => {
      const f = bootOffset(required(this.motion[unit]), m, i);
      // Keep the same screen-side foot planted through a turn, even as the art is mirrored.
      const index = rig.mirrored ? 1 - i : i;
      const rest = required(rig.boots[index]) - FRAME / 2;
      const stance = ((i === 0 ? -13 : 13) * k) / rig.root.scaleX;
      const base = rest + (stance - rest) * walk;
      // Undo the parent's mirror and turn scale. Both axes must cancel the full arena displacement.
      const x = (f.x * this.s * walk) / rig.root.scaleX;
      const y = ((f.y * this.s) / k - f.lift * 6) * walk;
      leg.setPosition(base + x, y);
      // Extend the shin under the tunic without moving the boot pivot.
      leg.setScale(1, 1 + Math.max(0, y) / 40);
      leg.setRotation(Math.atan2(x, 30 + y) * 0.5 + f.lift * 0.18 * m.dirX * flip * walk);
    });
    // The body is highest as one foot passes the other and lowest when both are down.
    const dip = Math.cos(m.phase * Math.PI * 4);
    const still = 1 - walk;
    rig.body.setPosition(0, HIP_Y - SOLE_Y + dip * 1.6 * walk);
    rig.body.setScale(1 + breath * 0.004 * still, 1 + breath * 0.013 * still);
    const recoil = hit ? hit.push * (hit.heavy ? 0.13 : 0.07) * Math.sign(hit.dirX || 1) * flip : 0;
    rig.body.setRotation((0.05 * m.dirX * flip + Math.sin(m.phase * Math.PI * 2) * 0.025) * walk + recoil);
  }

  // ------------------------------------------------------------------ geometry

  private px(x: number) {
    return this.fx0 + x * this.s;
  }
  private py(y: number) {
    return this.fy0 + y * this.s;
  }

  private drawGround() {
    const { log } = this.opts;
    const a = log.arena;
    const g = this.add.graphics().setDepth(0);
    const x0 = this.fx0;
    const y0 = this.fy0;
    const fw = a.width * this.s;
    const fh = a.height * this.s;
    const base = TERRAIN_GROUND[log.terrain];
    g.fillStyle(0x1b1410, 0.35).fillRoundedRect(x0 - 3, y0 - 3, fw + 6, fh + 6, 14);
    g.fillStyle(base, 1).fillRoundedRect(x0, y0, fw, fh, 12);
    // Deploy corners: a soft triangle in each side's colour. The diagonal centre stays clear (terrain.md).
    const zone = a.zoneDepth / a.diagonal;
    const cx = fw * zone;
    const cy = fh * zone;
    g.fillStyle(SIDE_COLOR.defender, 0.2).fillTriangle(x0, y0, x0 + cx, y0, x0, y0 + cy);
    g.fillStyle(SIDE_COLOR.attacker, 0.2).fillTriangle(x0 + fw, y0 + fh, x0 + fw - cx, y0 + fh, x0 + fw, y0 + fh - cy);
    g.lineStyle(2, 0xffffff, 0.08).lineBetween(x0, y0, x0 + fw, y0 + fh);
    // Edge and corner dressing only (never inside the play area).
    const mark = (x: number, y: number, k: number) => {
      switch (log.terrain) {
        case 'forest':
          g.fillStyle(0x2f6a30, 0.9).fillCircle(x, y, 6 * k).fillStyle(0x1f4a22, 0.9).fillCircle(x + 2 * k, y + 2 * k, 3 * k);
          break;
        case 'mountain':
          g.fillStyle(0x6f695d, 0.95).fillTriangle(x - 7 * k, y + 5 * k, x + 7 * k, y + 5 * k, x, y - 8 * k);
          break;
        case 'river':
          g.fillStyle(0x6fb3c9, 0.8).fillEllipse(x, y, 16 * k, 6 * k);
          break;
        default:
          g.fillStyle(0x6f9a38, 0.9).fillCircle(x, y, 3 * k);
      }
    };
    for (let i = 1; i < 8; i += 1) {
      const k = 1 + (i % 3) * 0.2;
      mark(x0 + 8, y0 + (fh * i) / 8 + (i % 2) * 10, k);
      mark(x0 + fw - 8, y0 + (fh * i) / 8 - (i % 2) * 10, k);
    }
    if (log.terrain === 'river') g.fillStyle(0x6fb3c9, 0.18).fillRect(x0, y0 + fh / 2 - 10, fw, 20);
  }

  // ------------------------------------------------------------------ chrome

  private pill(x: number, y: number, w: number, label: string, primary: boolean, onTap: () => void, onDark = false) {
    const g = this.add.graphics();
    const draw = (a: number) => {
      g.clear();
      g.setAlpha(a);
      g.fillStyle(primary ? (onDark ? GOLD : WORLD.ink) : 0xe3d3a8, 1).fillRoundedRect(x, y, w, BTN, BTN / 2);
      g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(x, y, w, BTN, BTN / 2);
    };
    draw(1);
    const t = kitText(this, x + w / 2, y + BTN / 2, label, {
      size: 15,
      bold: true,
      color: primary ? COLORS.cream : COLORS.ink,
      align: 'center',
    }).setOrigin(0.5);
    if (t.width > w - 14) t.setScale((w - 14) / t.width);
    const zone = this.add.zone(x, y, w, BTN).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => draw(0.7));
    zone.on('pointerout', () => draw(1));
    zone.on('pointerup', () => {
      draw(1);
      onTap();
    });
    return [g, t, zone] as const;
  }

  private drawHeader() {
    const place = this.opts.place;
    const t = kitText(this, this.w / 2, HEADER / 2, place, {
      size: 17,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#2b2118',
    }).setOrigin(0.5);
    if (t.width > this.w - 130) t.setScale((this.w - 130) / t.width);
    t.setDepth(3500);
    // Close: top-left, a round 48 px button with an X.
    const g = this.add.graphics().setDepth(3500);
    g.fillStyle(0xe3d3a8, 1).fillCircle(PAD + 24, HEADER / 2, 24).lineStyle(2, WORLD.ink, 1).strokeCircle(PAD + 24, HEADER / 2, 24);
    g.lineStyle(3, WORLD.ink, 1).lineBetween(PAD + 16, HEADER / 2 - 8, PAD + 32, HEADER / 2 + 8).lineBetween(PAD + 32, HEADER / 2 - 8, PAD + 16, HEADER / 2 + 8);
    const z = this.add.zone(PAD, HEADER / 2 - 24, 48, 48).setOrigin(0, 0).setInteractive({ useHandCursor: true }).setDepth(3600);
    z.on('pointerup', () => this.opts.onClose());
  }

  private drawControls() {
    const y = this.h - CONTROLS + 22;
    this.progress = this.add.graphics().setDepth(3500);
    const gap = 10;
    const bw = 64;
    const skipW = this.w - PAD * 2 - bw * 2 - gap * 2;
    let x = this.w - PAD - bw;
    const [pg, pt, pz] = this.pill(x, y, bw, '', true, () => this.togglePlay(), true);
    pt.setVisible(false);
    this.playIcon = this.add.graphics().setDepth(3500);
    x -= bw + gap;
    const [sg, st, sz] = this.pill(x, y, bw, `×${arDigits(1)}`, false, () => this.cycleSpeed());
    this.speedLabel = st;
    x -= skipW + gap;
    const [kg, kt, kz] = this.pill(x, y, skipW, 'تخطّى للنتيجة', false, () => this.skip());
    this.controls = [pg, pt, pz, sg, st, sz, kg, kt, kz, this.playIcon, this.progress];
    this.controls.forEach((c) => (c as Phaser.GameObjects.GameObject & { setDepth: (d: number) => void }).setDepth(3500));
    // The play glyph is drawn over the primary pill.
    this.iconRect = new Phaser.Geom.Rectangle(this.w - PAD - bw, y, bw, BTN);
    this.paintPlayIcon();
  }

  private iconRect = new Phaser.Geom.Rectangle(0, 0, 0, 0);

  private paintPlayIcon() {
    const g = this.playIcon;
    g.clear();
    const r = this.iconRect;
    const cx = r.centerX;
    const cy = r.centerY;
    g.fillStyle(WORLD.ink, 1);
    if (this.playing && this.mode !== 'end') g.fillRect(cx - 8, cy - 10, 5, 20).fillRect(cx + 3, cy - 10, 5, 20);
    else g.fillTriangle(cx - 7, cy - 11, cx - 7, cy + 11, cx + 10, cy);
  }

  private setControlsVisible(v: boolean) {
    this.controls.forEach((c) => (c as Phaser.GameObjects.GameObject & { setVisible: (v: boolean) => void }).setVisible(v));
    if (v) this.paintPlayIcon();
  }

  private togglePlay() {
    if (this.mode === 'intro') return this.beginPlay();
    this.playing = !this.playing;
    this.paintPlayIcon();
  }

  private cycleSpeed() {
    this.speed = this.speed === 1 ? 2 : 1;
    setKitText(this.speedLabel, `×${arDigits(this.speed)}`);
  }

  /** DEV/test hook: jump to `ms` and draw that moment (a hidden pane throttles rAF, so checks seek instead of waiting). */
  seek(ms: number) {
    this.introLayer?.destroy();
    this.introLayer = undefined;
    if (this.mode === 'intro') this.mode = 'play';
    this.t = Math.max(0, Math.min(this.end, ms));
    this.render(this.t);
    this.paintPlayIcon();
  }

  /** Skip to the result: jump to the end state. The card opens after a short beat. */
  skip() {
    if (this.mode === 'end') return;
    this.t = this.end;
    this.introLayer?.destroy();
    this.introLayer = undefined;
    this.enterEnd();
  }

  private toast(text: string, kind: ToastKind = 'info') {
    kitToast(this, text, kind);
  }
  /** Used by the host after a share. */
  say(text: string, kind: ToastKind = 'info') {
    this.toast(text, kind);
  }

  // ------------------------------------------------------------------ intro / end

  private showIntro() {
    const { card, names } = this.opts;
    const c = this.add.container(0, 0).setDepth(4000);
    const dim = this.add.rectangle(0, 0, this.w, this.h, 0x1b1410, 0.62).setOrigin(0, 0).setInteractive();
    dim.on('pointerup', () => this.beginPlay());
    c.add(dim);
    const cy = this.fy0 + (this.opts.log.arena.height * this.s) / 2;
    c.add(
      kitText(this, this.w / 2, cy - 54, `ساحة ${card.terrainName}`, {
        size: 30,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#2b2118',
      }).setOrigin(0.5),
    );
    card.arrows.forEach((a, i) => {
      const ax = this.w / 2 + (i === 0 ? 46 : -46);
      const tok = drawFighterToken(this, a.unit, 1, { r: 14, badge: false });
      tok.setPosition(ax, cy - 6);
      const ar = this.add.graphics();
      ar.fillStyle(a.up ? 0x4d8f3c : 0xb8453b, 1).lineStyle(1, WORLD.ink, 1);
      if (a.up) ar.fillTriangle(ax - 7, cy - 24, ax + 7, cy - 24, ax, cy - 36);
      else ar.fillTriangle(ax - 7, cy + 14, ax + 7, cy + 14, ax, cy + 26);
      c.add([tok, ar]);
      c.add(
        kitText(this, ax, cy + (a.up ? 38 : 44), V6_UNIT_NAMES[a.unit].nameAr, {
          size: 12,
          bold: true,
          align: 'center',
          color: COLORS.cream,
          stroke: '#2b2118',
        }).setOrigin(0.5),
      );
    });
    c.add(
      kitText(this, this.w / 2, cy + 86, `${names.attacker}  ضد  ${names.defender}`, {
        size: 17,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#2b2118',
      }).setOrigin(0.5),
    );
    c.add(
      kitText(this, this.w / 2, cy + 116, 'اضغط عشان تبدأ', { size: 13, align: 'center', color: COLORS.cream, stroke: '#2b2118' }).setOrigin(0.5),
    );
    this.introLayer = c;
    this.mode = 'intro';
    this.modeAt = 0;
  }

  private beginPlay() {
    if (this.mode !== 'intro') return;
    const l = this.introLayer;
    this.introLayer = undefined;
    if (l) this.tweens.add({ targets: l, alpha: 0, duration: 260, onComplete: () => l.destroy() });
    this.mode = 'play';
    this.playing = true;
    this.paintPlayIcon();
  }

  private enterEnd() {
    this.mode = 'end';
    this.modeAt = 0;
    this.playing = false;
    this.setControlsVisible(false);
    this.banner.setVisible(false);
    this.render(this.end);
    this.dropEndBanner();
  }

  private dropEndBanner() {
    const { card, log } = this.opts;
    const winner = log.summary.winner;
    const nm = this.opts.names[winner];
    const c = this.add.container(this.w / 2, this.fy0 + 70).setDepth(3800);
    const bg = this.add.graphics();
    bg.fillStyle(0x2b2118, 0.82).fillRoundedRect(-150, -34, 300, 68, 16).lineStyle(3, SIDE_COLOR[winner], 1).strokeRoundedRect(-150, -34, 300, 68, 16);
    c.add(bg);
    c.add(kitText(this, 0, -11, `فاز ${nm}`, { size: 22, bold: true, align: 'center', color: COLORS.gold }).setOrigin(0.5));
    const left = log.summary[winner].remaining;
    c.add(kitText(this, 0, 15, `فاضل ${arDigits(left)} مقاتل · ${card.terrainName}`, { size: 14, align: 'center', color: COLORS.cream }).setOrigin(0.5));
    c.setAlpha(0).setScale(0.85);
    this.tweens.add({ targets: c, alpha: 1, scale: 1, duration: 320, ease: 'Back.Out' });
    this.endBanner = c;
  }

  private again() {
    this.panel?.destroy();
    this.panel = undefined;
    this.dim?.destroy();
    this.dim = undefined;
    this.endBanner?.destroy();
    this.endBanner = undefined;
    this.t = 0;
    this.lastT = 0;
    this.mode = 'play';
    this.playing = true;
    this.setControlsVisible(true);
    this.render(0);
  }

  private showPanel() {
    if (this.panel) return;
    const { card } = this.opts;
    this.dim = this.add.rectangle(0, HEADER, this.w, this.h - HEADER, 0x1b1410, 0.6).setOrigin(0, 0).setDepth(4100);
    const pw = this.w - 16;
    const room = pw - 28;
    const c = this.add.container(8, 0).setDepth(4200);
    let y = 18;
    const add = (o: Phaser.GameObjects.GameObject) => {
      c.add(o);
      return o;
    };
    const fit = (t: Phaser.GameObjects.Text, max: number) => {
      if (t.width > max) t.setScale(max / t.width);
      return t;
    };
    const tone = card.tone === 'good' ? COLORS.good : card.tone === 'bad' ? COLORS.bad : COLORS.ink;
    add(fit(kitText(this, pw - 14, y + 10, card.headline, { size: 22, bold: true, color: tone }).setOrigin(1, 0.5), room - 120));
    // Terrain chip (left).
    const cg = this.add.graphics();
    cg.fillStyle(WORLD.paper, 1).lineStyle(2, WORLD.ink, 1).fillRoundedRect(14, y - 6, 106, 32, 10).strokeRoundedRect(14, y - 6, 106, 32, 10);
    cg.fillStyle(TERRAIN_GROUND[card.terrain], 1).fillRoundedRect(94, y - 2, 22, 24, 6);
    add(cg);
    add(kitText(this, 90, y + 10, card.terrainName, { size: 13, bold: true }).setOrigin(1, 0.5));
    card.arrows.forEach((a, i) => {
      const ax = 28 + i * 24;
      add(drawFighterToken(this, a.unit, 1, { r: 8, badge: false }).setPosition(ax, y + 11));
      const ar = this.add.graphics();
      ar.fillStyle(a.up ? 0x4d8f3c : 0xb8453b, 1);
      if (a.up) ar.fillTriangle(ax - 4, y + 1, ax + 4, y + 1, ax, y - 5);
      else ar.fillTriangle(ax - 4, y + 21, ax + 4, y + 21, ax, y + 27);
      add(ar);
    });
    y += 42;
    add(fit(kitText(this, pw - 14, y, card.detail, { size: 13, color: COLORS.ink }).setOrigin(1, 0.5), room));
    y += 24;
    // Two loss columns: mine on the right (RTL), theirs on the left.
    const colW = (pw - 36) / 2;
    const column = (x: number, col: ResultCardV6['mine']) => {
      let cy = y;
      add(fit(kitText(this, x, cy, col.title, { size: 14, bold: true }).setOrigin(1, 0.5), colW));
      cy += 22;
      if (!col.rows.length) {
        add(kitText(this, x, cy, 'ولا خسارة', { size: 13, color: COLORS.good }).setOrigin(1, 0.5));
        cy += 20;
      }
      col.rows.forEach((r) => {
        add(drawFighterToken(this, r.unit, 1, { r: 8, badge: false }).setPosition(x - 8, cy));
        add(fit(kitText(this, x - 22, cy, `${arDigits(r.lost)} × ${r.nameAr}`, { size: 13 }).setOrigin(1, 0.5), colW - 24));
        cy += 20;
      });
      add(kitText(this, x, cy + 2, `فاضل ${arDigits(col.survivors)}`, { size: 13, bold: true, color: COLORS.inkSoft }).setOrigin(1, 0.5));
      return cy + 22;
    };
    const yMine = column(pw - 14, card.mine);
    const yTheirs = column(pw - 14 - colW - 8, card.theirs);
    y = Math.max(yMine, yTheirs) + 6;
    const rule = this.add.graphics();
    rule.lineStyle(1, WORLD.ink, 0.25).lineBetween(14, y - 8, pw - 14, y - 8);
    add(rule);
    card.effectLines.forEach((line) => {
      add(fit(kitText(this, pw - 14, y, `• ${line}`, { size: 13 }).setOrigin(1, 0.5), room));
      y += 21;
    });
    card.objectiveLines.forEach((line) => {
      add(fit(kitText(this, pw - 14, y, `★ ${line}`, { size: 13, bold: true, color: '#8a5a00' }).setOrigin(1, 0.5), room));
      y += 21;
    });
    y += 8;
    const labels: { label: string; primary: boolean; tap: () => void }[] = [
      { label: 'تمام', primary: true, tap: () => this.opts.onClose() },
      { label: 'اتفرج تاني', primary: false, tap: () => this.again() },
      ...(this.opts.onShare ? [{ label: 'شارك', primary: false, tap: () => this.opts.onShare?.() }] : []),
    ];
    const gap = 8;
    const bw = (room - gap * (labels.length - 1)) / labels.length;
    labels.forEach((b, i) => {
      const x = pw - 14 - bw - i * (bw + gap);
      const parts = this.pill(x, y, bw, b.label, b.primary, b.tap);
      parts.forEach((p) => c.add(p));
    });
    y += BTN + 14;
    const bg = this.add.graphics();
    bg.fillStyle(WORLD.paper, 1).fillRoundedRect(0, 0, pw, y, 16).lineStyle(3, WORLD.ink, 1).strokeRoundedRect(0, 0, pw, y, 16);
    c.addAt(bg, 0);
    // Taller than the screen allows: shrink the whole card (never clip it).
    const maxH = this.h - 70;
    const k = y > maxH ? maxH / y : 1;
    c.setScale(k);
    c.setPosition(8 + (pw * (1 - k)) / 2, this.h - y * k - 8);
    c.setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, duration: 260 });
    this.panel = c;
  }

  // ------------------------------------------------------------------ frame

  override update(_time: number, delta: number) {
    this.modeAt += delta;
    if (this.mode === 'intro') {
      if (this.modeAt >= INTRO_MS) this.beginPlay();
      return;
    }
    if (this.mode === 'end') {
      this.render(this.end);
      if (this.modeAt >= END_BEAT_MS) this.showPanel();
      return;
    }
    if (!this.playing) {
      this.render(this.t);
      return;
    }
    this.holdUntil -= delta;
    const prev = this.t;
    this.t = advance(this.t, delta * (this.holdUntil > 0 ? HIT_STOP_SPEED : 1), this.speed, this.end);
    if (this.crossed(prev, this.t)) this.holdUntil = HIT_STOP_MS;
    this.render(this.t);
    if (this.t >= this.end) this.enterEnd();
  }

  /** A death or a heavy skill happened in (from, to]: slow down for a moment. */
  private crossed(from: number, to: number): boolean {
    for (const e of this.opts.log.events) {
      if (e.t > to) break;
      if (e.t > from && (e.kind === 'death' || (e.kind === 'skill' && HEAVY_SKILLS.has(e.skill)))) return true;
    }
    return false;
  }

  /** One fighter's drawing for this moment: the body + legs, or a drawn pose, shifted by its blow or the hit it takes. */
  private drawFigure(
    v: UnitView,
    i: number,
    mo: FigureState,
    pose: PoseState | null,
    hit: HitState | null,
    clock: number,
    fellMs: number | undefined,
    winner: boolean,
  ) {
    const fig = required(v.fig);
    const ended = this.mode === 'end';
    // Nobody is left mid-step when the battle stops.
    const walk = ended ? mo.walk * Math.max(0, 1 - this.modeAt / 250) : mo.walk;
    const breath = breathAt(clock, i);
    const view = mo.back ? 'back' : 'front';
    const mirror = mirrored(view, mo.turn < 0, v.unit);
    if (v.view !== view || (v.rig && v.rig.mirrored !== mirror)) {
      v.view = view;
      const rig = v.rig;
      if (rig) {
        rig.mirrored = mirror;
        rig.boots = rigBoots(this, v.unit, view);
        rig.body.setFrame(rigFrame(v.unit, view, 'body')).setOrigin(0.5, HIP_Y / FRAME);
        rig.legs.forEach((leg, j) => {
          const index = mirror ? 1 - j : j;
          leg.setFrame(rigFrame(v.unit, view, index === 0 ? 'legL' : 'legR')).setOrigin(required(rig.boots[index]) / FRAME, FOOT_Y);
        });
      }
    }
    const flip = mirror ? -1 : 1;
    const size = replaySize(v.r, v.unit);
    const k = size / FRAME;
    // Turning: the figure narrows and opens again on the other side.
    const wide = 0.82 + 0.18 * Math.abs(mo.turn);
    let frame: string | null = null;
    let tall = 1;
    const horse = v.unit === 'cavalry' && fellMs === undefined && !ended;
    const beat = horse ? horseBeat(required(this.impacts[i]), clock) : null;
    if (fellMs !== undefined) frame = frameAt(this, v.unit, v.view, 'death', fellMs);
    else if (ended && winner) {
      // One raised-arms pose, held: not a loop.
      frame = clipFrame(this, v.unit, v.view, 'victory', this.modeAt < 220 ? 0 : 1);
      tall = 1 + breath * 0.01;
    } else if (beat?.stopped) {
      frame = clipFrame(this, v.unit, view, 'hit', beat.age < 160 ? 1 : 0);
    } else if (beat?.dash) {
      // The extended gallop drawing leads into contact. Hooves land, then the horse gathers.
      const age = beat.age;
      const step = age < -220 ? 0 : age < -150 ? 1 : age < -80 ? 2 : age < 0 ? 3 : age < 100 ? 4 : 5;
      frame = clipFrame(this, v.unit, view, 'skill', step);
    } else if (pose) frame = clipFrame(this, v.unit, v.view, pose.clip, pose.frame);
    else if (hit?.heavy && walk < 0.4) frame = clipFrame(this, v.unit, v.view, 'hit', hit.push > 0.5 ? 0 : 1);
    else if (!v.rig) {
      const p = mo.phase - Math.floor(mo.phase);
      frame = walk > 0.35 ? clipFrame(this, v.unit, v.view, 'walk', Math.floor(p * 6)) : `${v.view}_idle_0`;
      tall = 1 + breath * 0.009 * (1 - walk);
    }
    // Blow and recoil, in screen pixels.
    let dx = 0;
    let dy = 0;
    let angle = 0;
    if (horse) {
      const facing = mo.turn < 0 ? -1 : 1;
      if (beat?.stopped) {
        // Pivot back on the hind hooves, then set the forelegs down.
        angle = -facing * beat.settle * 0.31;
        dy -= beat.settle * size * 0.081;
        dx -= facing * beat.settle * 2;
      } else if (beat?.dash) {
        tall -= beat.settle * 0.07;
        angle = facing * beat.settle * 0.07;
      } else if (!pose) {
        const flight = Math.max(0, -Math.cos(mo.phase * Math.PI * 2)) * walk;
        dy -= size * flight * 0.047;
        angle = facing * Math.sin(mo.phase * Math.PI * 2) * walk * 0.045;
      }
    }
    if (pose && fellMs === undefined && !beat?.dash) {
      const reach = v.unit === 'swordsman' || beat ? 6 : v.unit === 'archer' || v.unit === 'hakim' ? 1 : 4;
      dx += pose.dirX * pose.push * reach;
      dy += pose.dirY * pose.push * reach;
      tall -= Math.max(0, -pose.push) * 0.09;
      angle += pose.dirX * pose.push * 0.058;
    }
    if (hit && fellMs === undefined) {
      const far = hit.heavy ? 5 : 2.5;
      angle += hit.dirX * hit.push * (hit.heavy ? 0.12 : 0.045);
      tall -= hit.push * (hit.heavy ? 0.055 : 0.025);
      dx += hit.dirX * hit.push * far;
      dy += hit.dirY * hit.push * far;
    }
    const flash = !!hit?.flash && fellMs === undefined;
    const tint = (o: Phaser.GameObjects.Image) =>
      flash ? o.setTint(0x8c8478).setTintMode(Phaser.TintModes.ADD) : o.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
    const useRig = frame === null && !!v.rig;
    fig.setVisible(!useRig);
    v.rig?.root.setVisible(useRig);
    if (useRig) {
      const rig = required(v.rig);
      rig.root.setPosition(0, 0).setScale(k * wide * flip, k);
      this.moveRig(rig, i, mo, walk, flip, breath, hit);
      rig.body.x += dx / rig.root.scaleX;
      rig.body.y += dy / k;
      tint(rig.body);
      rig.legs.forEach(tint);
    } else {
      fig.setFrame(frame ?? `${v.view}_idle_0`).setPosition(dx, dy);
      fig.setScale(k * wide * flip, k * tall).setRotation(angle);
      tint(fig);
    }
  }

  /** Sample hoof prints from past path positions, so pausing or seeking never leaves stale particles. */
  private hoofDust(i: number, t: number) {
    const path = required(this.motion[i]);
    const beat = horseBeat(required(this.impacts[i]), t);
    const interval = beat ? 55 : 105;
    const first = Math.floor(t / interval);
    for (let j = first; j >= 0 && t - j * interval < 320; j--) {
      const age = (t - j * interval) / 320;
      const m = motionAt(path, j * interval);
      if (m.walk < 0.65) continue;
      const x = this.px(m.x) - m.dirX * 12 + (j % 2 ? 3 : -3);
      const y = this.py(m.y) + 10 - m.dirY * 9 - age * 5;
      const r = (beat ? 4 : 2.5) + 4 * age;
      this.remains.fillStyle(0xe4bf84, (beat ? 0.62 : 0.36) * (1 - age)).fillEllipse(x, y, r * 2, r);
    }
    if (beat && beat.age >= 0) {
      const at = motionAt(path, beat.t);
      const k = beat.age / 320;
      this.remains.lineStyle(2.5 * (1 - k), 0xffdda0, 0.85 * (1 - k))
        .strokeEllipse(this.px(at.x), this.py(at.y) + 10, 21 + 46 * k, 8 + 19 * k);
    }
  }

  private render(t: number) {
    const log = this.opts.log;
    const samples = sampleAt(log, this.track, t);
    const m = momentsAt(log, t);
    const fx = this.fxg;
    fx.clear();
    this.hud.clear();
    this.remains.clear();
    // Zones first (under everything).
    m.zones.forEach((z) => {
      const col = z.zone === 'fire' ? 0xe0682a : 0x5aa6d6;
      fx.fillStyle(col, 0.22 * (1 - z.k * 0.5)).fillCircle(this.px(z.x), this.py(z.y), z.r * this.s);
      fx.lineStyle(2, col, 0.5).strokeCircle(this.px(z.x), this.py(z.y), z.r * this.s);
    });
    // Remains where fighters fell: a flat disc and a cross, fading over 2.5 s.
    m.remains.forEach((r) => {
      if (this.views[r.unit]?.fig) return;
      const a = 1 - r.age / REMAINS_MS;
      const x = this.px(r.x);
      const y = this.py(r.y);
      const side = log.units[r.unit]?.side ?? 'attacker';
      this.remains.fillStyle(0x1b1410, 0.35 * a).fillEllipse(x, y + 3, 24, 10);
      this.remains.lineStyle(3, SIDE_COLOR[side], 0.85 * a).lineBetween(x - 6, y - 4, x + 6, y + 4).lineBetween(x + 6, y - 4, x - 6, y + 4);
    });
    // The battle clock has stopped by the result: the last one hit still finishes its fall, the standing keep breathing.
    const fallen = new Map(m.remains.map((r) => [r.unit, r.age + (this.mode === 'end' ? this.modeAt : 0)]));
    const clock = t + (this.mode === 'end' ? this.modeAt : 0);
    samples.forEach((sm, i) => {
      const v = required(this.views[i]);
      const u = required(log.units[i]);
      const mo = motionAt(required(this.motion[i]), t);
      const pose = poseAt(required(this.poses[i]), t);
      const hit = hitAt(required(this.hits[i]), t);
      const fell = fallen.get(i);
      if (v.unit === 'cavalry' && sm.alive && fell === undefined) this.hoofDust(i, clock);
      if (v.fig) this.drawFigure(v, i, mo, pose, hit, clock, fell, sm.alive && u.side === log.summary.winner);
      const ring = v.token.list[0] as Phaser.GameObjects.Graphics | undefined;
      if (v.fig && fell !== undefined) {
        // The fall plays where the fighter stood (its path ends on the death event), then it fades with the remains.
        const y = this.py(mo.y) + v.r * 0.6;
        v.token.setVisible(true).setPosition(this.px(mo.x), y).setDepth(90 + y / 10);
        v.token.setAlpha(Math.max(0, 1 - Math.max(0, fell - 1200) / (REMAINS_MS - 1200)));
        ring?.setVisible(false);
        return;
      }
      v.token.setAlpha(1).setVisible(sm.alive);
      ring?.setVisible(true);
      if (!sm.alive) return;
      const x = this.px(mo.x);
      const y = this.py(mo.y) - (v.fig ? 0 : walkBob(sm.travel, sm.moving) * this.s * 0.6);
      // The art stands with its feet a little below the sample point, so its body sits on the point.
      v.token.setPosition(x, v.fig ? y + v.r * 0.6 : y).setDepth(100 + y / 10);
      // HP bar above, mana bar below it.
      const bw = Math.max(20, v.r * 1.7);
      const bx = x - bw / 2;
      const by = v.fig ? y + v.r * 0.6 - replaySize(v.r, v.unit) * 0.81 - 5 : y - v.r - 9;
      const share = Math.max(0, Math.min(1, sm.hp / u.maxHp));
      this.hud.fillStyle(0x1b1410, 0.8).fillRect(bx - 1, by - 1, bw + 2, 6);
      this.hud.fillStyle(share > 0.35 ? 0x6bbf4a : 0xd9503f, 1).fillRect(bx, by, bw * share, 4);
      if (u.manaMax > 0) this.hud.fillStyle(0x4f8fd6, 0.9).fillRect(bx, by + 5, bw * (sm.mana / 100), 2);
      const dots: number[] = [];
      if (sm.flags & 4) dots.push(0xf2c14e);
      if (sm.flags & 8) dots.push(0xe0682a);
      if (sm.flags & 16) dots.push(0x5aa6d6);
      if (sm.flags & 32) dots.push(0x9a6bbf);
      if (sm.flags & 256) dots.push(0xd9503f);
      dots.forEach((c, k) => this.hud.fillStyle(c, 1).fillCircle(bx + bw + 5 + k * 6, by + 2, 2.5));
      if (sm.flags & 64 || sm.flags & 128) this.hud.lineStyle(2, 0xfff3d6, 0.8).strokeCircle(x, y, v.r + 5);
    });
    // Hit flashes, projectiles, skill rings.
    m.hits.forEach((h) => {
      const sm = samples[h.target];
      // A figure flashes itself (`drawFigure`); the disc gets a white one over it.
      if (!sm || this.views[h.target]?.fig) return;
      fx.fillStyle(0xffffff, 0.7 * (1 - h.age)).fillCircle(this.px(sm.x), this.py(sm.y), (this.views[h.target]?.r ?? 10) * (1 + h.age * 0.4));
    });
    m.projectiles.forEach((p) => {
      // Use the same staged path for both ends so a shot meets the displaced silhouette.
      const from = motionAt(required(this.motion[p.side]), p.firedAt);
      const to = motionAt(required(this.motion[p.target]), p.hitT);
      const x = this.px(from.x + (to.x - from.x) * p.k);
      const y = this.py(from.y + (to.y - from.y) * p.k);
      const ang = Math.atan2(to.y - from.y, to.x - from.x);
      fx.lineStyle(3, 0xfff3d6, 1).lineBetween(x - Math.cos(ang) * 9, y - Math.sin(ang) * 9, x, y);
      fx.fillStyle(0xf2c14e, 1).fillCircle(x, y, 2.5);
    });
    let latest: (typeof m.skills)[number] | null = null;
    m.skills.forEach((k) => {
      const col = SIDE_COLOR[log.units[k.caster]?.side ?? 'attacker'];
      fx.lineStyle(3, col, 0.9 * (1 - k.k)).strokeCircle(this.px(k.x), this.py(k.y), Math.max(8, k.radius * this.s * (0.4 + 0.6 * k.k)));
      latest = k;
    });
    const skill = latest as (typeof m.skills)[number] | null;
    if (this.mode !== 'end' && skill && skill.k < SKILL_BANNER_MS / 1000) {
      setKitText(this.banner, skill.name);
      this.banner.setVisible(true).setAlpha(1);
      this.skillShownAt = t;
    } else if (this.skillShownAt >= 0 && t - this.skillShownAt > 120) {
      this.banner.setVisible(false);
    }
    // Winner ring on the survivors during the end beat.
    if (this.mode === 'end') {
      const win = log.summary.winner;
      samples.forEach((sm, i) => {
        if (sm.alive && required(log.units[i]).side === win) {
          const pos = motionAt(required(this.motion[i]), t);
          this.hud.lineStyle(3, 0xf2c14e, 0.5 + 0.5 * Math.sin(this.modeAt / 160))
            .strokeCircle(this.px(pos.x), this.py(pos.y), (this.views[i]?.r ?? 10) + 4);
        }
      });
    }
    // Progress line above the controls.
    const py = this.h - CONTROLS + 10;
    this.progress.clear();
    this.progress.fillStyle(0x6b5a43, 1).fillRoundedRect(PAD, py, this.w - PAD * 2, 6, 3);
    this.progress.fillStyle(0xf2c14e, 1).fillRoundedRect(PAD, py, (this.w - PAD * 2) * (this.end ? t / this.end : 0), 6, 3);
    this.lastT = t;
  }
}

/** The colour a fighter type is drawn with (tests and the legend read it). */
export const unitFill = (u: V6Unit): number => UNIT_FILL[u];
