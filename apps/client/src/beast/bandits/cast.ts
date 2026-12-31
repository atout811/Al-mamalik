/**
 * Painted soldiers and bandits on the canyon pass: our living shield gate (`sanad`), our three picked squads at the
 * camp line, and tinted front-facing bandits (raiders, axemen, riders, chief) coming down the road.
 */
import Phaser from 'phaser';
import { FOOT_Y } from '../../formation/characterArt.ts';
import type { Bandit, BanditKind, Raid, Squad } from './raid.ts';
import { isGateBroken, RAID } from './raid.ts';

export interface RoadLayout {
  readonly w: number;
  readonly roadTop: number;
  readonly roadBottom: number;
  readonly gateY: number;
  readonly campY: number;
  readonly roadHalf: number;
}

const BANDIT_STYLE: Record<BanditKind, { atlas: Squad; size: number; tint: number; shadowW: number }> = {
  raider: { atlas: 'sanad', size: 54, tint: 0x982c24, shadowW: 34 },
  axeman: { atlas: 'haddam', size: 68, tint: 0xc82e20, shadowW: 44 },
  rider: { atlas: 'barq', size: 80, tint: 0xa42848, shadowW: 54 },
  chief: { atlas: 'haddam', size: 96, tint: 0xb81e1e, shadowW: 64 },
};

const FRONT_FRAMES: Record<Squad, Record<string, number>> = {
  sanad: { idle: 4, walk: 6, attack: 4, skill: 5, hit: 2, death: 4 },
  sakhr: { idle: 4, walk: 6, attack: 4, skill: 4, hit: 2, death: 4 },
  haddam: { idle: 4, walk: 6, attack: 4, skill: 6, hit: 2, death: 4 },
  barq: { idle: 4, walk: 6, attack: 4, skill: 6, hit: 2, death: 5, rear: 3 },
  balsam: { idle: 4, walk: 6, attack: 4, skill: 5, hit: 2, death: 4 },
  shoela: { idle: 4, walk: 6, attack: 4, skill: 5, hit: 2, death: 4 },
  watar: { idle: 4, walk: 6, attack: 5, skill: 5, hit: 2, death: 4 },
};

interface GateMan {
  readonly side: -1 | 1;
  readonly slot: number;
  readonly im: Phaser.GameObjects.Image;
  readonly shade: Phaser.GameObjects.Image;
  x: number;
  y: number;
}

interface CampMan {
  readonly squad: Squad;
  readonly im: Phaser.GameObjects.Image;
  readonly shade: Phaser.GameObjects.Image;
  readonly homeX: number;
  readonly homeY: number;
  readonly nudge: number;
  actionUntil: number;
  actionClip: 'attack' | 'skill';
}

interface BanditView {
  readonly id: number;
  readonly kind: BanditKind;
  readonly im: Phaser.GameObjects.Image;
  readonly shade: Phaser.GameObjects.Image;
  readonly badge: Phaser.GameObjects.Graphics;
}

export class Cast {
  private readonly gate: GateMan[] = [];
  private readonly camp: CampMan[] = [];
  private readonly foes = new Map<number, BanditView>();
  private openBlend = 0;
  private gateShake = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly actors: Phaser.GameObjects.Container,
    private readonly ground: Phaser.GameObjects.Container,
    private readonly marks: Phaser.GameObjects.Container,
    private readonly layout: RoadLayout,
  ) {
    this.buildGate();
  }

  /** Converts normalized road coords `x in -1..1, y in 0..1` to screen coords. */
  toScreen(x: number, y: number): { x: number; y: number } {
    const { w, roadTop, roadBottom, roadHalf } = this.layout;
    // Slight perspective widening from top of canyon to camp.
    const spread = roadHalf * (0.72 + 0.42 * y);
    return {
      x: w / 2 + x * spread,
      y: roadTop + y * (roadBottom - roadTop),
    };
  }

  private buildGate(): void {
    for (const side of [-1, 1] as const) {
      for (let slot = 0; slot < 4; slot++) {
        const im = new Phaser.GameObjects.Image(this.scene, 0, 0, 'v6c:sanad', 'back_block_1')
          .setOrigin(0.5, FOOT_Y)
          .setDisplaySize(54, 54);
        const shade = new Phaser.GameObjects.Image(this.scene, 0, 0, 'turn-shadow').setDisplaySize(34, 13);
        this.ground.add(shade);
        this.actors.add(im);
        this.gate.push({ side, slot, im, shade, x: this.layout.w / 2, y: this.layout.gateY });
      }
    }
  }

  enlistCamp(picked: readonly Squad[]): void {
    for (const m of this.camp.splice(0)) {
      m.im.destroy();
      m.shade.destroy();
    }
    const { w, campY } = this.layout;
    picked.forEach((squad, idx) => {
      // Right-to-left order matching the three squad cards below.
      const cx = w / 2 + (1 - idx) * 116;
      for (let i = 0; i < 6; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const hx = cx + (col - 1) * 28 + (row % 2) * 8 - 4;
        const hy = campY + row * 22;
        const im = new Phaser.GameObjects.Image(this.scene, hx, hy, `v6c:${squad}`, 'back_idle_0')
          .setOrigin(0.5, FOOT_Y)
          .setDisplaySize(52, 52);
        const shade = new Phaser.GameObjects.Image(this.scene, hx, hy + 1, 'turn-shadow').setDisplaySize(
          32,
          12,
        );
        this.ground.add(shade);
        this.actors.add(im);
        this.camp.push({
          squad,
          im,
          shade,
          homeX: hx,
          homeY: hy,
          nudge: (i * 0.27 + idx * 0.19) % 1,
          actionUntil: 0,
          actionClip: 'attack',
        });
      }
    });
  }

  /** Play an attack/skill animation on the camp squad that just struck. */
  animateSquad(squad: Squad, now: number, clip: 'attack' | 'skill' = 'attack', duration = 560): void {
    for (const m of this.camp) {
      if (m.squad === squad) {
        m.actionClip = clip;
        m.actionUntil = now + duration;
      }
    }
  }

  joltGate(amount = 1): void {
    this.gateShake = Math.max(this.gateShake, amount);
  }

  clearFoes(): void {
    for (const v of this.foes.values()) {
      v.im.destroy();
      v.shade.destroy();
      v.badge.destroy();
    }
    this.foes.clear();
  }

  /** Sync gate shields, camp men, and all live bandits to the simulation state. */
  sync(r: Raid, dt: number): void {
    const broken = isGateBroken(r);
    const targetOpen = broken ? 1.35 : r.gateClosed ? 0 : 1;
    const rate = r.gateClosed ? 18 : 11;
    this.openBlend += (targetOpen - this.openBlend) * Math.min(1, (dt / 1000) * rate);
    this.gateShake = Math.max(0, this.gateShake - dt / 240);

    // 1. Living shield gate (two wings swinging across the pass).
    const { w, gateY } = this.layout;
    const hasSanad = r.picked.includes('sanad');
    for (const g of this.gate) {
      // Closed: tight unbroken line across x = w/2 +/- (15..104).
      const closedX = w / 2 + g.side * (16 + g.slot * 27);
      const closedY = gateY + (g.slot % 2) * 4;
      // Open: wings swing back along the left & right canyon walls, leaving a wide open road!
      const openX = w / 2 + g.side * (102 + g.slot * 14);
      const openY = gateY - 6 + g.slot * 17;
      const k = Math.min(1, this.openBlend);
      const scatter = Math.max(0, this.openBlend - 1) * 28;
      g.x = closedX + (openX - closedX) * k + g.side * scatter;
      g.y = closedY + (openY - closedY) * k + (broken ? (g.slot % 2 ? 12 : -8) : 0);
      const jitter = this.gateShake > 0 ? Math.sin(r.now / 20 + g.slot * 3) * 5 * this.gateShake : 0;
      g.im.setPosition(g.x + jitter, g.y);
      g.shade.setPosition(g.x + jitter, g.y + 1);
      const frame = broken
        ? 'back_kneel_0'
        : r.gateClosed
          ? r.now - r.gateSlamAt < 220
            ? 'back_block_1'
            : 'back_block_0'
          : `back_idle_${Math.floor(r.now / 180 + g.slot) % 4}`;
      g.im.setFrame(frame, false, false);
      const damaged = r.gateHp < r.gateMaxHp * 0.35;
      g.im.setTint(broken ? 0x907068 : damaged ? 0xffb4a2 : hasSanad ? 0xfff4d8 : 0xffffff);
      g.im.setAlpha(broken ? 0.68 : 1);
    }

    // 2. Camp garrison (reflects remaining army men visibly).
    const ratio = r.men / Math.max(1, r.maxMen);
    const aliveTotal = Math.ceil(this.camp.length * ratio);
    this.camp.forEach((m, idx) => {
      const up = idx < aliveTotal;
      m.im.setAlpha(up ? 1 : 0.32);
      m.shade.setAlpha(up ? 0.85 : 0.25);
      if (!up) {
        m.im.setFrame('back_death_3', false, false).setPosition(m.homeX, m.homeY + 6);
        return;
      }
      const acting = r.now < m.actionUntil;
      const clip = acting ? m.actionClip : 'idle';
      const frames = clip === 'idle' ? 4 : 4;
      const frameIdx = acting
        ? Math.min(frames - 1, Math.floor((1 - (m.actionUntil - r.now) / 560) * frames))
        : Math.floor((r.now / 170 + m.nudge * 4) % 4);
      const lunge = acting ? Math.sin((1 - (m.actionUntil - r.now) / 560) * Math.PI) * 14 : 0;
      m.im.setFrame(`back_${clip}_${frameIdx}`, false, false).setPosition(m.homeX, m.homeY - lunge);
      m.shade.setPosition(m.homeX, m.homeY + 1 - lunge * 0.4);
    });

    // 3. Bandits (front-facing sprites, tinted red/dark, with HP & status marks).
    const seen = new Set<number>();
    for (const b of r.bandits) {
      seen.add(b.id);
      let view = this.foes.get(b.id);
      if (!view) {
        const st = BANDIT_STYLE[b.kind];
        const im = new Phaser.GameObjects.Image(this.scene, 0, 0, `v6c:${st.atlas}`, 'front_idle_0')
          .setOrigin(0.5, FOOT_Y)
          .setDisplaySize(st.size, st.size)
          .setTint(st.tint);
        const shade = new Phaser.GameObjects.Image(this.scene, 0, 0, 'turn-shadow').setDisplaySize(
          st.shadowW,
          st.shadowW * 0.36,
        );
        const badge = new Phaser.GameObjects.Graphics(this.scene);
        this.ground.add(shade);
        this.actors.add(im);
        this.marks.add(badge);
        view = { id: b.id, kind: b.kind, im, shade, badge };
        this.foes.set(b.id, view);
      }
      this.drawBandit(r, b, view);
    }
    for (const [id, view] of this.foes) {
      if (!seen.has(id)) {
        view.im.destroy();
        view.shade.destroy();
        view.badge.destroy();
        this.foes.delete(id);
      }
    }

    // Y-sort every actor (gate + bandits + camp) for clean painted depth!
    (this.actors.list as Phaser.GameObjects.Image[]).sort((a, b) => a.y - b.y);
  }

  private drawBandit(r: Raid, b: Bandit, v: BanditView): void {
    const st = BANDIT_STYLE[b.kind];
    const p = this.toScreen(b.x, b.y);
    const scale = 0.86 + b.y * 0.28;
    const size = st.size * scale;

    // Choose front animation clip from bandit state.
    let clip = 'walk';
    let fps = 11;
    if (b.state === 'wait' || b.state === 'stalk') {
      clip = 'idle';
      fps = 6;
    } else if (b.state === 'windup' || b.state === 'chief_warn' || b.state === 'chief_break') {
      clip = 'skill';
      fps = 9;
    } else if (b.state === 'charge_warn') {
      clip = b.kind === 'rider' ? 'rear' : 'skill';
      fps = 7;
    } else if (b.state === 'stunned') {
      clip = 'hit';
      fps = 6;
    } else if (b.state === 'charging' || b.state === 'chief_charge') {
      clip = 'walk';
      fps = 18;
    }

    const maxF = FRONT_FRAMES[st.atlas][clip] ?? 4;
    const frameIdx =
      b.state === 'stunned'
        ? Math.floor(r.now / 140) % maxF
        : Math.floor(((r.now / 1000) * fps + b.seed * maxF) % maxF);
    v.im.setFrame(`front_${clip}_${frameIdx}`, false, false);

    // Hit flash stays warm crimson-orange (never white, so bandits never resemble our blue-teal soldiers).
    const hurtFlash = r.now - b.lastHitAt < 120;
    const exposed = r.now < b.exposedUntil;
    const winding = b.state === 'windup' || b.state === 'chief_break';
    if (hurtFlash) v.im.setTint(0xff8468);
    else if (exposed) v.im.setTint(0xe89448);
    else if (winding) v.im.setTint(0xff5232);
    else v.im.setTint(st.tint);

    const bounce = b.state === 'charging' ? Math.abs(Math.sin(r.now / 55)) * 6 : 0;
    const wobble = b.state === 'stunned' ? Math.sin(r.now / 45 + b.id) * 3 : 0;
    v.im.setDisplaySize(size, size).setPosition(p.x + wobble, p.y - bounce);
    v.shade.setPosition(p.x, p.y + 2).setDisplaySize(st.shadowW * scale, st.shadowW * 0.36 * scale);

    // Per-bandit indicators: crimson enemy foot ring, Chief crown/aura, HP bar, stunned stars.
    const g = v.badge.clear();
    const headY = p.y - size * 0.86;
    if (b.kind !== 'chief') {
      g.lineStyle(2, exposed ? 0xffd257 : 0xd83226, 0.72).strokeEllipse(
        p.x,
        p.y + 1,
        st.shadowW * scale,
        11 * scale,
      );
    }
    if (b.kind === 'chief') {
      // Dark crimson-gold boss aura on the ground.
      const auraColor = b.trapped ? 0xffd257 : 0xd82e28;
      g.lineStyle(3.5, auraColor, 0.85).strokeEllipse(p.x, p.y + 2, 66 * scale, 22 * scale);
      // Painted horned gold crown above Chief's head so he stands out instantly.
      const cy = headY - 8;
      g.fillStyle(0x2a1206, 0.95).fillTriangle(p.x - 14, cy + 8, p.x - 11, cy - 6, p.x - 4, cy + 3);
      g.fillTriangle(p.x - 6, cy + 8, p.x, cy - 10, p.x + 6, cy + 8);
      g.fillTriangle(p.x + 4, cy + 3, p.x + 11, cy - 6, p.x + 14, cy + 8);
      g.fillStyle(0xffd257, 1).fillTriangle(p.x - 11, cy + 6, p.x - 9, cy - 3, p.x - 4, cy + 4);
      g.fillTriangle(p.x - 4, cy + 6, p.x, cy - 7, p.x + 4, cy + 6);
      g.fillTriangle(p.x + 4, cy + 4, p.x + 9, cy - 3, p.x + 11, cy + 6);
      // Lure eye progress arc when stalking and gate is open!
      if (b.state === 'stalk' && b.lure > 20) {
        const k = Math.min(1, b.lure / RAID.chief.lureTime);
        g.lineStyle(5, 0x2a1206, 0.85).strokeCircle(p.x, cy - 16, 10);
        g.lineStyle(3, 0xffd257, 1).beginPath();
        g.arc(p.x, cy - 16, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k).strokePath();
      }
    } else if (b.hp < b.maxHp) {
      // Compact HP bar for wounded non-boss bandits.
      const bw = b.kind === 'raider' ? 28 : 36;
      const share = Math.max(0, b.hp / b.maxHp);
      g.fillStyle(0x2a1206, 0.9).fillRoundedRect(p.x - bw / 2 - 1, headY - 5, bw + 2, 7, 3);
      g.fillStyle(exposed ? 0xffd257 : 0xe04838, 1).fillRoundedRect(
        p.x - bw / 2,
        headY - 4,
        bw * share,
        5,
        2,
      );
    }

    if (b.state === 'stunned') {
      // Orbiting gold stars showing exposed/stunned state.
      for (let i = 0; i < 3; i++) {
        const a = r.now / 180 + (i * Math.PI * 2) / 3;
        g.fillStyle(0xffea80, 0.95).fillCircle(p.x + Math.cos(a) * 16, headY - 2 + Math.sin(a) * 5, 3);
      }
    }
  }
}
