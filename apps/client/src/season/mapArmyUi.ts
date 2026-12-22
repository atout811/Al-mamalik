import type { SimUnit } from '@mamalik/shared';
/**
 * Free armies on the map (docs/visual-language.md: Army banner, Ring menu), drawn and hit-tested in Phaser:
 * - the banner of every own standing army: a pole with a pennant in the owner colour, three soldiers, and a
 *   count chip with a small state icon (idle, moving, fighting, returning) on the unzoomed label layer;
 * - the ring menu around a tapped banner (move, attack, split, merge, formation) with the name/count chip
 *   under it (tap the chip to rename);
 * - a short name chip that follows an army on the road (the "جيوشي" button and a tapped road marker);
 * - the soldiers that walk from the barracks to the banner when a training batch is done.
 * Which buttons exist per state is decided in `armyView.ts`; the rules and every outcome are the server's.
 */
import Phaser from 'phaser';
import type { MapArmyView, SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawEmblemSymbol, emblemColors, emblemForColor, emblemIconKey } from '../ui/emblemArt.ts';
import { markDirty } from '../ui/gameLife.ts';
import { COLORS, kitText, playerColor, setKitText, WORLD } from '../ui/kit/index.ts';

import { unitArt, unitScale, markerRole } from '../gallery/unitArt.ts';
import { playFrom } from './mapLife.ts';
import type { Pt } from './mapGeometry.ts';
import {
  armyChipText,
  armyRingOptions,
  bannerOffset,
  headCount,
  RESERVE_SPOT,
  stateIcon,
  standingArmies,
  type ArmyRingId,
  type ArmyRingOption,
  type StateIcon,
} from './armyView.ts';
import { RING_BTN } from './mapBuild.ts';

type Layer = Phaser.GameObjects.Layer;

const GOLD = 0xffd54a;
/** Banners stand above buildings and sites, with the road markers (mapArmies.ts). */
const BANNER_DEPTH = 2900;
const FIGURE_SCALE = 0.22;
const CHIP_H = 24;
const HIT = 28;
const RING_R = 104;

export type ArmyUiHost = {
  scene: Phaser.Scene;
  world: Layer;
  hud: Layer;
  dpr: number;
  reduced: () => boolean;
  view: () => SeasonMapView;
  screen: (p: Pt) => Pt;
  size: () => { w: number; h: number };
  far: () => boolean;
  /** Centre of a region in world units. */
  regionPos: (regionId: string) => Pt | null;
  /** Where an army on the road stands now (world units), or null. */
  roadPos: (a: MapArmyView) => Pt | null;
  /** Ease the camera so the point sits in the lower middle of the screen, ring room above it. */
  focusAt: (p: Pt) => void;
  /** Ease the camera over a point without the ring offset. */
  flyTo: (p: Pt) => void;
};

export type ArmyUiHandlers = {
  onAction: (id: ArmyRingId | 'rename', armyId: string) => void;
  onExplain: (text: string) => void;
};

type Banner = {
  army: MapArmyView;
  at: Pt;
  c: Phaser.GameObjects.Container;
  figures: Phaser.GameObjects.Sprite[];
  chip: Phaser.GameObjects.Container;
  chipBg: Phaser.GameObjects.Graphics;
  chipText: Phaser.GameObjects.Text;
  icon: Phaser.GameObjects.Graphics;
  emblem: Phaser.GameObjects.Image | null;
  chipW: number;
  sig: string;
};

type Cell = {
  opt: ArmyRingOption;
  c: Phaser.GameObjects.Container;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Paint a 14 px state icon centred on (0,0): idle shield, moving arrow, fighting swords, returning turn. */
export function paintStateIcon(g: Phaser.GameObjects.Graphics, kind: StateIcon, colour: number = WORLD.ink) {
  g.clear();
  g.lineStyle(2, colour, 1).fillStyle(colour, 1);
  if (kind === 'idle') {
    g.beginPath()
      .moveTo(-5, -6)
      .lineTo(5, -6)
      .lineTo(5, 0)
      .lineTo(0, 6)
      .lineTo(-5, 0)
      .closePath()
      .strokePath();
  } else if (kind === 'moving') {
    g.beginPath().moveTo(-6, 0).lineTo(4, 0).strokePath();
    g.fillTriangle(2, -5, 2, 5, 7, 0);
  } else if (kind === 'fighting') {
    g.beginPath().moveTo(-5, -5).lineTo(5, 5).moveTo(5, -5).lineTo(-5, 5).strokePath();
  } else {
    g.beginPath().moveTo(5, -4).lineTo(-3, -4).lineTo(-3, 4).lineTo(2, 4).strokePath();
    g.fillTriangle(-1, 0, -6, 0, -3.5, 4.5);
  }
}

/** Ring glyphs (cream, drawn): the buttons carry a picture, the label under them says it in words. */
function paintRingGlyph(g: Phaser.GameObjects.Graphics, id: ArmyRingId) {
  g.clear();
  g.lineStyle(3, 0xf4ead2, 1).fillStyle(0xf4ead2, 1);
  if (id === 'move') {
    g.beginPath().moveTo(-9, 0).lineTo(5, 0).strokePath();
    g.fillTriangle(3, -7, 3, 7, 11, 0);
  } else if (id === 'attack') {
    g.beginPath().moveTo(-8, -8).lineTo(8, 8).moveTo(8, -8).lineTo(-8, 8).strokePath();
    g.beginPath().moveTo(-9, 3).lineTo(-3, -3).moveTo(9, 3).lineTo(3, -3).strokePath();
  } else if (id === 'split') {
    g.beginPath().moveTo(0, 9).lineTo(0, 1).lineTo(-7, -7).moveTo(0, 1).lineTo(7, -7).strokePath();
    g.fillTriangle(-10, -4, -4, -10, -10, -10).fillTriangle(10, -4, 4, -10, 10, -10);
  } else if (id === 'merge') {
    g.beginPath().moveTo(0, -9).lineTo(0, -1).lineTo(-7, 7).moveTo(0, -1).lineTo(7, 7).strokePath();
    g.fillTriangle(-10, 4, -4, 10, -10, 10).fillTriangle(10, 4, 4, 10, 10, 10);
  } else {
    for (const x of [-7, 0, 7]) for (const y of [-6, 0, 6]) g.fillCircle(x, y, 2.2);
  }
}

export class MapArmyUi {
  private banners: Banner[] = [];
  private ring: Phaser.GameObjects.Container | null = null;
  private ringMark: Phaser.GameObjects.Graphics | null = null;
  private nameChip: Phaser.GameObjects.Container | null = null;
  private nameChipW = 0;
  private cells: Cell[] = [];
  private openId: string | null = null;
  private busy = false;
  private flashChip: Phaser.GameObjects.Container | null = null;
  private flashFor: { id: string; until: number } | null = null;
  private paused = false;

  constructor(
    private readonly h: ArmyUiHost,
    private readonly on: ArmyUiHandlers,
  ) {}

  get ringOpen(): boolean {
    return this.ring !== null;
  }

  setBusy(busy: boolean) {
    this.busy = busy;
    for (const c of this.cells) c.c.setAlpha(this.alpha(c.opt));
    markDirty(this.h.scene.game);
  }

  private alpha(o: ArmyRingOption) {
    return this.busy || o.blocked ? 0.72 : 1;
  }

  private text(x: number, y: number, str: string, size: number, color: string) {
    return kitText(this.h.scene, x, y, str, { size, bold: true, color, align: 'center' })
      .setOrigin(0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
  }

  // ----------------------------------------------------------------- banners

  /** Rebuild every banner from the map (after a reload); a ring that is open follows its army. */
  set() {
    for (const b of this.banners) {
      this.h.scene.tweens.killTweensOf(b.c);
      b.c.destroy();
      b.chip.destroy();
    }
    this.banners = [];
    const view = this.h.view();
    const perRegion = new Map<string, number>();
    for (const a of standingArmies(view)) {
      const regionId = a.regionId as string;
      const centre = this.h.regionPos(regionId);
      if (!centre) continue;
      const i = perRegion.get(regionId) ?? 0;
      perRegion.set(regionId, i + 1);
      const [dx, dy] = bannerOffset(i);
      this.banners.push(this.make(a, [centre[0] + dx, centre[1] + dy]));
    }
    if (this.openId) {
      if (!this.banners.some((b) => b.army.id === this.openId)) this.closeRing();
      else this.buildRing(false);
    }
    this.update();
  }

  /** World position of the banner of an army (the training walk and the camera use it). */
  bannerAt(armyId: string): Pt | null {
    return this.banners.find((b) => b.army.id === armyId)?.at ?? null;
  }

  /** Where soldiers from a barracks go: the oldest standing army's banner, else the region's reserve spot. */
  gatherSpot(regionId: string): Pt | null {
    const b = this.banners.find((x) => x.army.regionId === regionId);
    if (b) return b.at;
    const c = this.h.regionPos(regionId);
    return c ? [c[0] + RESERVE_SPOT[0], c[1] + RESERVE_SPOT[1]] : null;
  }

  private make(a: MapArmyView, at: Pt): Banner {
    const { scene, world, hud } = this.h;
    const colour = playerColor(a.color);
    const role = markerRole(a);
    const key = unitArt(scene, role, a.color, 'idle', this.h.reduced());
    const c = scene.add.container(at[0], at[1]).setDepth(BANNER_DEPTH + at[1] / 10_000);
    const shadow = scene.add.graphics();
    shadow.fillStyle(WORLD.ink, 0.28).fillEllipse(0, 4, 48, 11);
    c.add(shadow);
    const figures: Phaser.GameObjects.Sprite[] = [];
    if (scene.textures.exists(key)) {
      [-11, -2, 7].forEach((fx, n) => {
        const s = scene.add
          .sprite(fx, n === 1 ? 6 : 3, key, 0)
          .setOrigin(0.5, 78 / 88)
          .setScale(unitScale(role, 76 * FIGURE_SCALE));
        if (!this.h.reduced() && scene.anims.exists(key)) playFrom(s, key, fx + 11);
        figures.push(s);
      });
      figures.sort((p, q) => p.y - q.y);
      c.add(figures);
    } else {
      const g = scene.add.graphics();
      for (const fx of [-11, -2, 7]) {
        g.fillStyle(colour, 1).fillRoundedRect(fx - 3.5, -7, 7, 10, 2);
        g.fillStyle(0xf0d2a8, 1).fillCircle(fx, -10, 3.2);
        g.lineStyle(1.2, WORLD.ink, 1)
          .strokeRoundedRect(fx - 3.5, -7, 7, 10, 2)
          .strokeCircle(fx, -10, 3.2);
      }
      c.add(g);
    }
    // Pole and pennant: the owner's colour is the second cue beside the soldiers' colour.
    const pole = scene.add.graphics();
    pole.lineStyle(4, WORLD.ink, 1).beginPath().moveTo(15, 5).lineTo(15, -33).strokePath();
    pole.lineStyle(2, 0x8a5a3a, 1).beginPath().moveTo(15, 5).lineTo(15, -33).strokePath();
    c.add(pole);
    const pennant = scene.add.graphics();
    pennant
      .fillStyle(colour, 1)
      .beginPath()
      .moveTo(15, -33)
      .lineTo(33, -27)
      .lineTo(15, -20)
      .closePath()
      .fillPath();
    pennant
      .lineStyle(1.5, WORLD.ink, 1)
      .beginPath()
      .moveTo(15, -33)
      .lineTo(33, -27)
      .lineTo(15, -20)
      .closePath()
      .strokePath();
    const sym = emblemForColor(a.color);
    if (sym) drawEmblemSymbol(pennant, 21.5, -26.5, sym, 3.1, ...emblemColors(a.color ?? 0));
    c.add(pennant);
    world.add(c);
    if (!this.h.reduced())
      scene.tweens.add({
        targets: pennant,
        scaleX: 0.86,
        x: 2,
        duration: 650 + (at[0] % 5) * 40,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });

    const chipBg = scene.add.graphics();
    const icon = scene.add.graphics();
    const emblem =
      typeof scene.make?.graphics === 'function'
        ? scene.add.image(0, 0, emblemIconKey(scene, a.color)).setDisplaySize(14, 14)
        : null;
    const t = this.text(0, 0, '', 13, COLORS.ink);
    const chip = scene.add.container(0, 0, emblem ? [chipBg, emblem, icon, t] : [chipBg, icon, t]);
    hud.add(chip);
    const b: Banner = { army: a, at, c, figures, chip, chipBg, chipText: t, icon, emblem, chipW: 0, sig: '' };
    this.paintChip(b);
    return b;
  }

  private paintChip(b: Banner) {
    const a = b.army;
    const sig = `${headCount(a)}:${a.status}:${a.color}`;
    if (sig === b.sig) return;
    b.sig = sig;
    setKitText(b.chipText, arDigits(headCount(a)));
    const emblemW = b.emblem ? 16 : 0;
    const w = Math.max(54, Math.ceil(b.chipText.width) + 40 + emblemW);
    b.chipW = w;
    const g = b.chipBg.clear();
    g.fillStyle(WORLD.paper, 1).fillRoundedRect(-w / 2, -CHIP_H / 2, w, CHIP_H, CHIP_H / 2);
    g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(-w / 2, -CHIP_H / 2, w, CHIP_H, CHIP_H / 2);
    if (b.emblem) {
      b.emblem.setTexture(emblemIconKey(this.h.scene, a.color)).setDisplaySize(14, 14);
      b.emblem.setPosition(-w / 2 + 13, 0);
      b.chipText.setX(2);
    } else {
      b.chipText.setX(-6);
    }
    paintStateIcon(b.icon, stateIcon(a.status));
    b.icon.setPosition(w / 2 - 14, 0);
  }

  /** Place the label-layer chips under their banners; called every frame (a handful of own armies). */
  update() {
    const far = this.h.far();
    for (const b of this.banners) {
      b.c.setVisible(!far);
      const [sx, sy] = this.h.screen(b.at);
      b.chip.setVisible(!far).setPosition(sx, sy + 17);
    }
    this.layoutRing();
    this.layoutFlash();
  }

  setAmbientPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    for (const b of this.banners)
      for (const f of b.figures) {
        if (paused || this.h.reduced()) {
          if (f.anims?.isPlaying) f.anims.pause();
        } else if (f.anims?.isPaused) {
          f.anims.resume();
        } else if (!f.anims?.isPlaying && this.h.scene.anims.exists(f.texture.key)) {
          playFrom(f, f.texture.key, f.x + 11);
        }
      }
  }

  motionChanged() {
    for (const b of this.banners)
      for (const f of b.figures) {
        if (this.h.reduced()) f.stop().setFrame(0);
        else if (!this.paused && this.h.scene.anims.exists(f.texture.key)) f.play(f.texture.key);
      }
  }

  // ----------------------------------------------------------------- ring

  private options(armyId: string): { army: MapArmyView; opts: ArmyRingOption[] } | null {
    const view = this.h.view();
    const army = view.armies.find((a) => a.id === armyId && a.mine);
    return army ? { army, opts: armyRingOptions(view, army) } : null;
  }

  /** Open the ring around a standing army of mine. */
  open(armyId: string) {
    const b = this.banners.find((x) => x.army.id === armyId);
    if (!b || !this.options(armyId)?.opts.length) return;
    this.closeRing();
    this.openId = armyId;
    this.h.focusAt(b.at);
    this.buildRing(true);
    markDirty(this.h.scene.game);
  }

  closeRing() {
    this.openId = null;
    this.ring?.destroy();
    this.ringMark?.destroy();
    this.nameChip?.destroy();
    this.ring = this.ringMark = this.nameChip = null;
    this.cells = [];
    markDirty(this.h.scene.game);
  }

  private buildRing(animate: boolean) {
    const id = this.openId;
    if (!id) return;
    const o = this.options(id);
    this.ring?.destroy();
    this.ringMark?.destroy();
    this.nameChip?.destroy();
    this.ring = this.ringMark = this.nameChip = null;
    if (!o || !o.opts.length) {
      this.closeRing();
      return;
    }
    const s = this.h.scene;
    const mark = s.add.graphics();
    mark.lineStyle(5, WORLD.ink, 0.6).strokeCircle(0, 0, 20);
    mark.lineStyle(3, GOLD, 1).strokeCircle(0, 0, 20);
    const ring = s.add.container(0, 0);
    this.h.hud.add([mark, ring]);
    this.ringMark = mark;
    this.ring = ring;
    this.cells = [];
    const n = o.opts.length;
    // A wide fan: five buttons need about 70 px between neighbours so the labels do not touch.
    const from = n >= 4 ? -Math.PI * 0.94 : -Math.PI * (5 / 6);
    const span = n >= 4 ? Math.PI * 0.88 : Math.PI * (2 / 3);
    o.opts.forEach((opt, i) => {
      const a = n === 1 ? -Math.PI / 2 : from + (i * span) / (n - 1);
      const cell = this.cell(opt, Math.cos(a) * RING_R, Math.sin(a) * RING_R);
      ring.add(cell.c);
      this.cells.push(cell);
      if (animate && !this.h.reduced()) {
        cell.c.setScale(0.4).setAlpha(0);
        s.tweens.add({
          targets: cell.c,
          scale: 1,
          alpha: this.alpha(opt),
          duration: 160,
          delay: i * 40,
          ease: 'Back.easeOut',
        });
      }
    });
    this.makeNameChip(o.army);
    this.layoutRing();
  }

  private cell(opt: ArmyRingOption, x: number, y: number): Cell {
    const s = this.h.scene;
    const k = RING_BTN / 128;
    const up = s.add.image(0, 0, 'ts:ui:roundBlue').setScale(k);
    const down = s.add.image(0, 0, 'ts:ui:roundBluePressed').setScale(k).setVisible(false);
    const glyph = s.add.graphics();
    paintRingGlyph(glyph, opt.id);
    const lab = this.text(0, 0, opt.label, 12, COLORS.ink);
    const w = Math.ceil(Math.max(RING_BTN, lab.width + 14));
    const top = RING_BTN / 2 + 3;
    const hh = 22;
    const bg = s.add.rectangle(0, top + hh / 2, w, hh, WORLD.paper, 1).setRounded(9);
    bg.setStrokeStyle(2, WORLD.ink, 1);
    lab.setPosition(0, top + hh / 2);
    const c = s.add.container(x, y, [up, down, bg, lab, glyph]);
    c.setAlpha(this.alpha(opt));
    return { opt, c, x, y, w, h: top + hh + RING_BTN / 2 };
  }

  private makeNameChip(a: MapArmyView) {
    const s = this.h.scene;
    const t = this.text(0, 0, armyChipText(a), 14, COLORS.ink);
    const pencil = s.add.graphics();
    pencil.lineStyle(2, WORLD.ink, 1).beginPath().moveTo(-5, 5).lineTo(5, -5).strokePath();
    pencil.fillStyle(WORLD.ink, 1).fillTriangle(-6, 6, -6, 2, -2, 6);
    const w = Math.ceil(t.width) + 52;
    const h = 32;
    const bg = s.add
      .rectangle(0, 0, w, h, WORLD.paper, 1)
      .setRounded(h / 2)
      .setStrokeStyle(2, WORLD.ink, 1);
    t.setX(-8);
    pencil.setPosition(w / 2 - 17, 0);
    const c = s.add.container(0, 0, [bg, t, pencil]);
    this.h.hud.add(c);
    this.nameChip = c;
    this.nameChipW = w;
  }

  private layoutRing() {
    const id = this.openId;
    if (!id || !this.ring || !this.ringMark) return;
    const b = this.banners.find((x) => x.army.id === id);
    if (!b) return;
    const { w } = this.h.size();
    const [ax, ay] = this.h.screen([b.at[0] + 8, b.at[1] - 12]);
    // Keep the fan clear of the map tool seals (a 60 px column at the right edge): the widest button reaches 128 px.
    const cx = Phaser.Math.Clamp(ax, 135, Math.max(135, w - 196));
    this.ringMark.setPosition(ax, ay);
    this.ring.setPosition(cx, ay);
    this.nameChip?.setPosition(
      Phaser.Math.Clamp(ax, this.nameChipW / 2 + 6, Math.max(100, w - this.nameChipW / 2 - 6)),
      ay + 56,
    );
  }

  private ringHit(sx: number, sy: number): Cell | null {
    const o = this.ring;
    if (!o) return null;
    for (const c of this.cells) {
      const bx = o.x + c.x;
      const by = o.y + c.y;
      const inBtn = Math.hypot(sx - bx, sy - by) <= RING_BTN / 2 + 4;
      const inChip =
        Math.abs(sx - bx) <= c.w / 2 && sy >= by + RING_BTN / 2 && sy <= by + c.h - RING_BTN / 2 + 2;
      if (inBtn || inChip) return c;
    }
    return null;
  }

  private nameHit(sx: number, sy: number): boolean {
    const c = this.nameChip;
    return !!c && Math.abs(sx - c.x) <= this.nameChipW / 2 + 4 && Math.abs(sy - c.y) <= 24;
  }

  private press(c: Cell) {
    const [up, down] = c.c.list as Phaser.GameObjects.Image[];
    if (!up || !down) return;
    up.setVisible(false);
    down.setVisible(true);
    markDirty(this.h.scene.game);
    this.h.scene.time.delayedCall(140, () => {
      if (!up.scene) return;
      up.setVisible(true);
      down.setVisible(false);
      markDirty(this.h.scene.game);
    });
  }

  private shake(c: Phaser.GameObjects.Container) {
    if (this.h.reduced()) return;
    const x0 = c.x;
    markDirty(this.h.scene.game);
    this.h.scene.tweens.add({
      targets: c,
      x: { from: x0 - 5, to: x0 + 5 },
      duration: 55,
      yoyo: true,
      repeat: 2,
      onComplete: () => c.setX(x0),
    });
  }

  // ----------------------------------------------------------------- taps

  /** The own standing army whose banner is under a screen point (a 56 px circle or its count chip). */
  pickBanner(sx: number, sy: number): string | null {
    if (this.h.far()) return null;
    let best: Banner | null = null;
    let bestD = Infinity;
    for (const b of this.banners) {
      const [x, y] = this.h.screen(b.at);
      let d = Math.hypot(sx - (x + 8), sy - (y - 14));
      if (d > HIT) d = Infinity;
      if (Math.abs(sx - x) <= b.chipW / 2 + 4 && Math.abs(sy - (y + 17)) <= 20) d = Math.min(d, 0);
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best?.army.id ?? null;
  }

  /**
   * A tap while the ring is open: a button, the name chip (rename), or outside (closes it). Returns true when
   * the tap was used, which is always while the ring is open.
   */
  tapRing(sx: number, sy: number): boolean {
    const id = this.openId;
    if (!this.ring || !id) return false;
    const hit = this.ringHit(sx, sy);
    if (hit) {
      this.press(hit);
      if (hit.opt.blocked) {
        this.shake(hit.c);
        this.on.onExplain(hit.opt.blocked);
        return true;
      }
      if (this.busy) return true;
      this.closeRing();
      this.on.onAction(hit.opt.id, id);
      return true;
    }
    if (this.nameHit(sx, sy)) {
      this.closeRing();
      this.on.onAction('rename', id);
      return true;
    }
    this.closeRing();
    return true;
  }

  // ----------------------------------------------------------------- name chip on the road and the cycle button

  /**
   * Show an army's name and count for a few seconds: over its banner or following its marker on the road.
   * The camera flies there first (no ring offset: this is only a look).
   */
  flash(a: MapArmyView) {
    this.flashChip?.destroy();
    const s = this.h.scene;
    const t = this.text(0, 0, armyChipText(a), 14, COLORS.ink);
    const w = Math.ceil(t.width) + 34;
    const bg = s.add.rectangle(0, 0, w, 30, WORLD.paper, 1).setRounded(15).setStrokeStyle(2, WORLD.ink, 1);
    const icon = s.add.graphics();
    paintStateIcon(icon, stateIcon(a.status));
    icon.setPosition(w / 2 - 14, 0);
    t.setX(-6);
    const c = s.add.container(0, 0, [bg, t, icon]);
    this.h.hud.add(c);
    this.flashChip = c;
    this.flashFor = { id: a.id, until: performance.now() + 3500 };
    const at = this.armyAt(a);
    if (at) this.h.flyTo(at);
    this.layoutFlash();
    markDirty(s.game);
  }

  private armyAt(a: MapArmyView): Pt | null {
    return (
      this.banners.find((b) => b.army.id === a.id)?.at ?? (a.status === 'idle' ? null : this.h.roadPos(a))
    );
  }

  private layoutFlash() {
    const f = this.flashFor;
    const c = this.flashChip;
    if (!f || !c) return;
    if (performance.now() > f.until) {
      this.clearFlash();
      return;
    }
    const a = this.h.view().armies.find((x) => x.id === f.id);
    const at = a && this.armyAt(a);
    if (!a || !at) {
      this.clearFlash();
      return;
    }
    const [sx, sy] = this.h.screen(at);
    c.setPosition(sx, sy - 52);
  }

  private clearFlash() {
    this.flashChip?.destroy();
    this.flashChip = null;
    this.flashFor = null;
    markDirty(this.h.scene.game);
  }

  // ----------------------------------------------------------------- training: soldiers walk to the banner

  /**
   * A finished batch: three soldiers walk from the barracks to the banner (or the reserve spot), then vanish
   * into it. Skipped under reduced motion.
   */
  walk(from: Pt, to: Pt, color: number, role: SimUnit) {
    if (this.h.reduced() || this.h.far()) return;
    const s = this.h.scene;

    const key = unitArt(s, role, color, 'run');
    if (!s.textures.exists(key)) return;
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const duration = Phaser.Math.Clamp(dist * 14, 450, 1400);
    [-7, 0, 7].forEach((off, i) => {
      const sprite = s.add
        .sprite(from[0] + off, from[1] + 6 + Math.abs(off) * 0.3, key, 0)
        .setOrigin(0.5, 78 / 88)
        .setScale(unitScale(role, 76 * FIGURE_SCALE))
        .setDepth(BANNER_DEPTH + 1)
        .setFlipX(to[0] < from[0]);
      if (s.anims.exists(key)) sprite.play(key);
      this.h.world.add(sprite);
      s.tweens.add({
        targets: sprite,
        x: to[0] + (i - 1) * 6,
        y: to[1] + 4,
        duration,
        delay: i * 140,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          s.tweens.add({
            targets: sprite,
            alpha: 0,
            duration: 200,
            onComplete: () => sprite.destroy(),
          });
        },
      });
    });
    markDirty(s.game);
  }
}
