/**
 * Tactical Ranks replay scene (Phaser 4, `sim_version: 13`): plays a server-recorded `CombatRanksLog`
 * purely from keyframes (zero simulation on the client) at 60 FPS with smooth pose interpolation,
 * painted Arabian Dawn terrain, spatial water/forest/mountain cues, tactical callout pills, 1×/2×/4×
 * speed controls, and the end-of-battle breakdown card (`whyBattleRanks`).
 */
import Phaser from 'phaser';
import {
  BATTLE_SIM_RANKS,
  LOADOUT_V12,
  RANKS_FLAG_BURNING,
  RANKS_FLAG_CHARGING,
  RANKS_FLAG_ROOTED,
  RANKS_FLAG_ROUTING,
  inTreesRanks,
  inWaterRanks,
  squadDepthRanks,
  squadWidthRanks,
  type CombatRanksEvent,
  type CombatRanksFrame,
  type CombatRanksFrameSquad,
  type CombatRanksLog,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import { COLORS, kitText, kitToast, prepareKit, setKitText, WORLD, type ToastKind } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import {
  addFallenSoldier,
  drawDustPuff,
  drawRanksSquad,
  drawTerrainZones,
  preloadRanksAssets,
} from './ranksCanvas.ts';
import { createFieldCanvas, fallenSoldiers, SoldierLayer } from './soldierArt.ts';
import type { ResultCardV6 } from './resultV6.ts';

export interface ReplaySceneRanksOpts {
  readonly log: CombatRanksLog;
  readonly card: ResultCardV6;
  readonly place: string;
  readonly names: { readonly attacker: string; readonly defender: string };
  readonly onClose: () => void;
  readonly onShare?: () => void;
}

const HEADER = 56;
const CONTROLS = 76;
const SPEEDS = [1, 2, 4] as const;
const INTRO_MS = 900;
const END_BEAT_MS = 1300;
const GOLD = 0xf2c14e;
const SIDE_COLOR = { attacker: 0x2a9d8f, defender: 0xc0463a } as const;

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function isMelee(unit: string): boolean {
  return unit === 'shieldbearer' || unit === 'halberdier' || unit === 'cavalry' || unit === 'swordsman';
}

export class ReplaySceneRanks extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private bx = 0;
  private by = 0;
  private bw = 0;
  private bh = 0;

  private soldiers!: SoldierLayer;
  private canvasTex?: Phaser.Textures.CanvasTexture;
  private ctx?: CanvasRenderingContext2D;
  private hudG!: Phaser.GameObjects.Graphics;
  private barsG!: Phaser.GameObjects.Graphics;
  private atkCountTxt!: Phaser.GameObjects.Text;
  private defCountTxt!: Phaser.GameObjects.Text;
  private pauseTxt?: Phaser.GameObjects.Text;
  private speedTxt?: Phaser.GameObjects.Text;
  private resultGroup?: Phaser.GameObjects.Container | undefined;

  private mode: 'intro' | 'play' | 'end' = 'intro';
  private simT = 0;
  private durationMs = 0;
  private introLeft = INTRO_MS;
  private endLeft = END_BEAT_MS;
  private speedIdx = 0;
  private paused = false;
  private heardEventIdx = 0;
  private still = false;

  constructor(
    private readonly opts: ReplaySceneRanksOpts,
    private readonly dpr: number,
  ) {
    super('replay-ranks');
  }

  preload() {
    preloadRanksAssets(this, this.opts.log.terrain);
  }

  create() {
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x1e150e);
    drawOnTimers(this);
    prepareKit(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;

    const lastFrame = this.opts.log.frames.at(-1);
    this.durationMs = Math.max(BATTLE_SIM_RANKS.tickMs, (lastFrame?.tick ?? 1) * BATTLE_SIM_RANKS.tickMs);

    // Compute centered 400:540 battlefield rect
    const availW = Math.min(480, this.w - 12);
    const availH = Math.max(180, this.h - HEADER - CONTROLS - 8);
    const scale = Math.min(availW / BATTLE_SIM_RANKS.width, availH / BATTLE_SIM_RANKS.height);
    this.bw = Math.round(BATTLE_SIM_RANKS.width * scale);
    this.bh = Math.round(BATTLE_SIM_RANKS.height * scale);
    this.bx = Math.round((this.w - this.bw) / 2);
    this.by = Math.round(HEADER + 4 + (availH - this.bh) / 2);

    const bgKey = `ranks-arena-${this.opts.log.terrain}`;
    if (this.textures.exists(bgKey)) {
      this.add
        .image(this.bx + this.bw / 2, this.by + this.bh / 2, bgKey)
        .setDisplaySize(this.bw, this.bh)
        .setDepth(1);
    } else {
      this.add
        .rectangle(this.bx + this.bw / 2, this.by + this.bh / 2, this.bw, this.bh, 0x526b36)
        .setDepth(1);
    }

    const texKey = 'replay-ranks-canvas';
    this.soldiers = new SoldierLayer(
      this,
      { x: this.bx, y: this.by, scale: this.bw / BATTLE_SIM_RANKS.width },
      this.dpr,
      1.5,
    );
    const tex = createFieldCanvas(this, texKey);
    if (tex) {
      this.canvasTex = tex;
      this.ctx = tex.getContext();
      this.add
        .image(this.bx + this.bw / 2, this.by + this.bh / 2, texKey)
        .setDisplaySize(this.bw, this.bh)
        .setDepth(2);
    }

    this.add.graphics().setDepth(3).lineStyle(2, 0x8f6b3a, 1).strokeRect(this.bx, this.by, this.bw, this.bh);

    this.hudG = this.add.graphics().setDepth(30);
    this.barsG = this.add.graphics().setDepth(31);
    this.createHud();
    this.createControls();
    this.renderFrame();
  }

  say(text: string, kind: ToastKind = 'info') {
    if (!this.sys?.isActive()) return;
    kitToast(this, text, kind);
    markDirty(this.game);
  }

  private createHud() {
    this.hudG.clear();
    this.hudG.fillStyle(0x2b2118, 0.96).fillRect(0, 0, this.w, HEADER);
    this.hudG.fillStyle(0x2b2118, 0.96).fillRect(0, this.h - CONTROLS, this.w, CONTROLS);

    const log = this.opts.log;
    const extras: string[] = [];
    if (log.defenderFortLevel && log.defenderFortLevel > 0)
      extras.push(`حصن م${arDigits(log.defenderFortLevel)}`);
    if (log.loadout?.attackerRelic) extras.push(LOADOUT_V12.relics[log.loadout.attackerRelic].nameAr);
    if (log.loadout?.defenderRelic) extras.push(LOADOUT_V12.relics[log.loadout.defenderRelic].nameAr);
    const title = extras.length ? `${this.opts.place} · ${extras.join(' · ')}` : this.opts.place;

    const headTxt = kitText(this, this.w / 2, 14, title, { size: 12.5, color: COLORS.cream, align: 'center' })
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
      this.renderFrame();
      this.showResultCard();
    });

    this.addBtn(startX + (bw + gap) * 3, y, bw, 48, 'قفل', 0xe3d3a8, () => this.opts.onClose());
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
      this.simT += dt * (SPEEDS[this.speedIdx] as 1 | 2 | 4);
      this.processAudio();
      if (this.simT >= this.durationMs) {
        this.simT = this.durationMs;
        this.mode = 'end';
        this.endLeft = END_BEAT_MS;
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

  private processAudio() {
    const tick = this.simT / BATTLE_SIM_RANKS.tickMs;
    const evs = this.opts.log.events;
    while (this.heardEventIdx < evs.length && (evs[this.heardEventIdx] as CombatRanksEvent).tick <= tick) {
      const ev = evs[this.heardEventIdx] as CombatRanksEvent;
      this.heardEventIdx++;
      if (ev.kind === 'charge' || ev.kind === 'brace' || ev.kind === 'trap') play('hitHeavy');
      else if (ev.kind === 'rout') play('hit');
    }
  }

  private renderFrame() {
    const c = this.ctx;
    if (!c || !this.canvasTex) return;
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
    const f0 = frames[lo] as CombatRanksFrame;
    const f1 = frames[Math.min(frames.length - 1, lo + 1)] as CombatRanksFrame;
    const span = Math.max(1, f1.tick - f0.tick);
    const alpha = f1.tick === f0.tick ? 0 : Math.max(0, Math.min(1, (tick - f0.tick) / span));

    // Find recent shot frame within 5 ticks for projectiles & impact bursts
    let shotFrameIdx = lo;
    while (
      shotFrameIdx > 0 &&
      tick - (frames[shotFrameIdx] as CombatRanksFrame).tick < 5 &&
      !(frames[shotFrameIdx] as CombatRanksFrame).shots?.length
    ) {
      shotFrameIdx--;
    }
    const shotFrame =
      frames[shotFrameIdx]?.shots?.length && tick - (frames[shotFrameIdx] as CombatRanksFrame).tick < 5
        ? frames[shotFrameIdx]
        : undefined;
    const shotAge = shotFrame ? Math.max(0, Math.min(1, (tick - shotFrame.tick) / 5)) : 1;

    c.clearRect(0, 0, BATTLE_SIM_RANKS.width, BATTLE_SIM_RANKS.height);
    const ground = this.soldiers.ground;
    this.soldiers.clear();
    drawTerrainZones(ground, log.terrain, false);

    // Compute interpolated poses
    const poses = log.squads.map((meta, i) => {
      const a = f0.squads[i] as CombatRanksFrameSquad;
      const b = f1.squads[i] ?? a;
      const n = a[2];
      const rows = a[3];
      const x = a[0] + (b[0] - a[0]) * alpha;
      const y = a[1] + (b[1] - a[1]) * alpha;
      const angle = lerpAngle(a[4], b[4], alpha);
      const morale = a[5] + (b[5] - a[5]) * alpha;
      const flags = a[6];
      const moving = Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3;
      return {
        meta,
        x,
        y,
        n,
        rows,
        angle,
        morale,
        routing: (flags & RANKS_FLAG_ROUTING) !== 0,
        charging: (flags & RANKS_FLAG_CHARGING) !== 0,
        rooted: (flags & RANKS_FLAG_ROOTED) !== 0,
        burning: (flags & RANKS_FLAG_BURNING) !== 0,
        moving,
      };
    });

    const shotTarget = new Map<number, number>();
    const hitBy = new Map<number, number>();
    if (shotFrame?.shots) {
      for (const [from, to] of shotFrame.shots) {
        shotTarget.set(from, to);
        if (log.squads[from]?.side !== log.squads[to]?.side) hitBy.set(to, from);
      }
    }

    if (!this.still) {
      for (const f of fallenSoldiers(frames, lo, tick, BATTLE_SIM_RANKS.tickMs)) {
        const meta = log.squads[f.squad];
        if (meta) addFallenSoldier(this.soldiers, meta.unit, meta.side === 'attacker', f);
      }
    }

    let atkAlive = 0;
    let defAlive = 0;

    for (let i = 0; i < poses.length; i++) {
      const p = poses[i] as (typeof poses)[number];
      if (p.n <= 0) continue;
      if (p.meta.side === 'attacker') atkAlive += p.n;
      else defAlive += p.n;

      const wet = inWaterRanks(p.x, p.y, log.terrain);
      if (wet) {
        const rip = this.still ? 0.45 : (this.simT / 850 + i * 0.27) % 1;
        ground.save();
        ground.strokeStyle = `rgba(176,244,255,${(1 - rip) * 0.72})`;
        ground.lineWidth = 1.6;
        ground.beginPath();
        ground.ellipse(
          p.x,
          p.y + 4,
          squadWidthRanks({ count: p.n, rows: p.rows, angle: p.angle }) * 0.44 + rip * 10,
          squadDepthRanks({ count: p.n, rows: p.rows, angle: p.angle }) * 0.38 + rip * 7,
          0,
          0,
          Math.PI * 2,
        );
        ground.stroke();
        ground.restore();
      }

      if (!this.still && p.moving && p.meta.unit === 'cavalry') {
        const rad = (p.angle * Math.PI) / 180;
        const dx = Math.sin(rad);
        const dy = -Math.cos(rad);
        for (let k = 0; k < 4; k++) {
          const dp = (this.simT / 420 + k / 4) % 1;
          drawDustPuff(
            ground,
            p.x - dx * (12 + dp * 18) + dy * (k % 2 ? 5 : -5),
            p.y - dy * (12 + dp * 18) - dx * (k % 2 ? 5 : -5),
            dp,
          );
        }
        if (p.charging) {
          ground.save();
          ground.strokeStyle = 'rgba(255,224,120,0.72)';
          ground.lineWidth = 1.6;
          for (const off of [-9, 0, 9]) {
            const sx = p.x - dx * 15 + dy * off;
            const sy = p.y - dy * 15 - dx * off;
            ground.beginPath();
            ground.moveTo(sx, sy);
            ground.lineTo(sx - dx * 16, sy - dy * 16);
            ground.stroke();
          }
          ground.restore();
        }
      }

      const isHit = hitBy.has(i) && shotAge < 0.45;
      const isAct = shotTarget.has(i) && shotAge < 0.85;
      const clip = isHit ? 'hit' : isAct ? 'attack' : p.moving ? 'walk' : 'idle';

      drawRanksSquad({
        soldiers: this.soldiers,
        c,
        unit: p.meta.unit,
        count: p.n,
        rows: p.rows,
        x: p.x,
        y: p.y,
        angle: p.angle,
        level: p.meta.level,
        morale: p.morale,
        routing: p.routing,
        rooted: p.rooted,
        burning: p.burning,
        mine: p.meta.side === 'attacker',
        focus: false,
        planning: false,
        showOrders: false,
        clip,
        timeMs: this.simT,
        phase: isHit ? shotAge / 0.45 : shotAge,
        still: this.still,
        terrain: log.terrain,
      });
    }

    // Projectiles & combat impact bursts
    if (shotFrame?.shots) {
      for (const [from, to] of shotFrame.shots) {
        const a = poses[from];
        const b = poses[to];
        if (!a || !b || a.n <= 0 || b.n <= 0) continue;
        const unit = a.meta.unit;
        if (!isMelee(unit)) {
          const t = this.still ? 0.8 : Math.min(1, shotAge * 1.3);
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * 16;
          const glow = unit === 'hakim' ? '#8affc2' : unit === 'sapper' ? '#ff8523' : '#fff3b8';
          c.strokeStyle = glow;
          c.lineWidth = unit === 'sapper' ? 2.4 : 1.5;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + (a.x - b.x) * 0.12, y + (a.y - b.y) * 0.12);
          c.stroke();

          if (
            unit === 'archer' &&
            log.terrain === 'forest' &&
            inTreesRanks(b.x, log.terrain) &&
            shotAge < 0.7
          ) {
            c.save();
            c.strokeStyle = `rgba(148,245,174,${(1 - shotAge / 0.7) * 0.85})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(b.x, b.y, 12 + shotAge * 14, -Math.PI * 0.8, -Math.PI * 0.2);
            c.stroke();
            c.restore();
          } else if (unit === 'sapper' && shotAge < 0.75) {
            c.save();
            c.strokeStyle = `rgba(255,126,36,${(1 - shotAge / 0.75) * 0.85})`;
            c.fillStyle = `rgba(255,165,50,${(1 - shotAge / 0.75) * 0.25})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(b.x, b.y, 8 + shotAge * 24, 0, Math.PI * 2);
            c.fill();
            c.stroke();
            c.restore();
          } else if (unit === 'hakim' && shotAge < 0.8) {
            c.save();
            c.strokeStyle = `rgba(125,255,194,${(1 - shotAge / 0.8) * 0.85})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(b.x, b.y, 10 + shotAge * 18, 0, Math.PI * 2);
            c.stroke();
            c.restore();
          }
        } else if (shotAge < 0.45) {
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          c.strokeStyle = '#ffe08a';
          c.lineWidth = 1.6;
          c.beginPath();
          c.moveTo(mx - 6, my - 4);
          c.lineTo(mx + 6, my + 4);
          c.moveTo(mx + 5, my - 5);
          c.lineTo(mx - 5, my + 5);
          c.stroke();
        }
      }
    }

    // Floating tactical event pills (charge, brace, flank, rear, rout, rally, trap)
    this.drawEventPills(c, log.events, tick);

    // Opening terrain rule banner (first 2.2s)
    if (this.simT < 2200) {
      const spec = BATTLE_SIM_RANKS.terrains[log.terrain];
      const a = this.simT > 1600 ? Math.max(0, (2200 - this.simT) / 600) : 1;
      c.save();
      c.direction = 'rtl';
      c.globalAlpha = a * 0.94;
      c.font = 'bold 12px Cairo, sans-serif';
      const txt = `${spec.nameAr} • ${spec.shortRuleAr}`;
      const w = Math.min(384, c.measureText(txt).width + 20);
      c.fillStyle = '#241710';
      c.strokeStyle = '#c99a56';
      c.lineWidth = 1.4;
      c.beginPath();
      c.roundRect(200 - w / 2, 10, w, 24, 8);
      c.fill();
      c.stroke();
      c.fillStyle = '#ffe9b0';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(txt, 200, 22.5);
      c.restore();
    }

    this.soldiers.flush();
    this.canvasTex.refresh();

    // Update top live headcount & strength bars
    setKitText(this.atkCountTxt, arDigits(atkAlive));
    setKitText(this.defCountTxt, arDigits(defAlive));
    const barW = Math.max(40, (this.w - 124) / 2);
    const barY = 33;
    const atkStart = Math.max(1, log.summary.attacker.start);
    const defStart = Math.max(1, log.summary.defender.start);
    // Redrawn every frame, so it must start empty: without this the battle slowed down more with every second.
    this.barsG.clear();
    this.barsG.fillStyle(0x150e08, 1);
    this.barsG.fillRoundedRect(54, barY, barW, 10, 5);
    this.barsG.fillRoundedRect(this.w - 54 - barW, barY, barW, 10, 5);
    this.barsG.fillStyle(SIDE_COLOR.attacker, 1);
    this.barsG.fillRoundedRect(54, barY, barW * (atkAlive / atkStart), 10, 5);
    const defW = barW * (defAlive / defStart);
    this.barsG.fillStyle(SIDE_COLOR.defender, 1);
    this.barsG.fillRoundedRect(this.w - 54 - defW, barY, defW, 10, 5);
  }

  private drawEventPills(c: CanvasRenderingContext2D, events: readonly CombatRanksEvent[], tick: number) {
    const meta: Record<string, { text: string; fg: string; bg: string; ring: string }> = {
      charge: { text: 'صدمة فرسان', fg: '#2b1808', bg: '#ffcf5c', ring: '#ffe484' },
      brace: { text: 'صدّ الفرسان', fg: '#0e2830', bg: '#8ff3ff', ring: '#a8f8ff' },
      rear: { text: 'هجوم من الخلف', fg: '#fff5eb', bg: '#c92d1e', ring: '#ff6f59' },
      flank: { text: 'التفاف', fg: '#2b1708', bg: '#ffa94d', ring: '#ffc078' },
      rout: { text: 'انهيار', fg: '#fff4f2', bg: '#9e1919', ring: '#ff7066' },
      rally: { text: 'تماسك', fg: '#0c291f', bg: '#7df5c4', ring: '#9effd6' },
      trap: { text: 'فخ!', fg: '#2b1808', bg: '#ffe078', ring: '#ffae42' },
    };
    const seen = new Set<string>();
    const active: { ev: CombatRanksEvent; age: number }[] = [];
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i] as CombatRanksEvent;
      if (ev.tick > tick) continue;
      if (tick - ev.tick > 14) break;
      if (ev.kind === 'relic') continue;
      const key = `${ev.kind}:${ev.target ?? ev.actor ?? 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      active.push({ ev, age: (tick - ev.tick) / 14 });
      if (active.length >= 4) break;
    }

    for (const { ev, age } of active) {
      const m = meta[ev.kind];
      if (!m || age < 0 || age >= 1) continue;
      const label = ev.kind === 'trap' && ev.trap ? LOADOUT_V12.traps[ev.trap].nameAr : m.text;
      const alpha = Math.min(1, (1 - age) * 2.2);
      const ex = ev.x ?? 200;
      const ey = ev.y ?? 270;
      const x = Math.max(52, Math.min(348, ex));
      const y = Math.max(24, Math.min(516, ey - (this.still ? 0 : age * 22)));
      c.save();
      c.direction = 'rtl';
      c.globalAlpha = alpha;
      if (!this.still && age < 0.55) {
        c.strokeStyle = m.ring;
        c.lineWidth = ev.kind === 'charge' || ev.kind === 'brace' || ev.kind === 'trap' ? 2.6 : 1.8;
        c.beginPath();
        c.arc(ex, ey, 10 + age * 44, 0, Math.PI * 2);
        c.stroke();
      }
      c.font = 'bold 12px Cairo, sans-serif';
      const w = Math.max(54, c.measureText(label).width + 14);
      c.fillStyle = m.bg;
      c.strokeStyle = '#25160c';
      c.lineWidth = 1.4;
      c.beginPath();
      c.roundRect(x - w / 2, y - 10, w, 20, 7);
      c.fill();
      c.stroke();
      c.fillStyle = m.fg;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, x, y + 0.5);
      c.restore();
    }
  }

  private showResultCard() {
    if (this.resultGroup) return;
    const card: ResultCardV6 = this.opts.card;
    const root = this.add.container(0, 0).setDepth(60);
    this.resultGroup = root;
    root.add(this.add.rectangle(this.w / 2, this.h / 2, this.w, this.h, 0x0e0a06, 0.74).setInteractive());

    const pw = Math.min(360, this.w - 24);
    const ph = Math.min(520, this.h - 44);
    const px = (this.w - pw) / 2;
    const py = (this.h - ph) / 2;
    const panel = this.add.graphics();
    panel.fillStyle(WORLD.paper, 1).lineStyle(3, WORLD.ink, 1);
    panel.fillRoundedRect(px, py, pw, ph, 14).strokeRoundedRect(px, py, pw, ph, 14);
    root.add(panel);

    const headlineColor = card.tone === 'good' ? COLORS.good : card.tone === 'bad' ? COLORS.bad : COLORS.ink;
    root.add(
      kitText(this, this.w / 2, py + 28, card.headline, {
        size: 21,
        bold: true,
        color: headlineColor,
        align: 'center',
      }).setOrigin(0.5),
    );
    root.add(
      kitText(this, this.w / 2, py + 54, `${card.terrainName} · ${card.detail}`, {
        size: 12.5,
        color: COLORS.inkSoft,
        align: 'center',
      }).setOrigin(0.5),
    );

    const mineLine =
      `${card.mine.title}: باقي ${arDigits(card.mine.survivors)}` +
      (card.mine.routedSurvivors ? ` (منهم ${arDigits(card.mine.routedSurvivors)} هربوا ورجعوا)` : '');
    const theirsLine =
      `${card.theirs.title}: باقي ${arDigits(card.theirs.survivors)}` +
      (card.theirs.routedSurvivors ? ` (منهم ${arDigits(card.theirs.routedSurvivors)} هربوا ورجعوا)` : '');

    let ly = py + 78;
    const maxY = py + ph - 78;
    const addLine = (txt: string, tone: string = COLORS.ink, bold = false, size = 12.5) => {
      if (ly > maxY) return;
      const obj = kitText(this, this.w / 2, ly, txt, {
        size,
        bold,
        color: tone,
        align: 'center',
        width: pw - 28,
      }).setOrigin(0.5, 0);
      root.add(obj);
      ly += Math.max(21, Math.ceil(obj.height) + 6);
    };

    addLine(mineLine, COLORS.ink, true);
    addLine(theirsLine, COLORS.inkSoft, false);

    if (card.whyLines.length) {
      ly += 4;
      addLine(card.tone === 'bad' ? 'ليه خسرت؟' : 'ليه المعركة اتحسمت؟', '#7a4b12', true, 13);
      for (const wLine of card.whyLines.slice(0, 4)) {
        addLine(`• ${wLine}`, COLORS.ink, false, 12);
      }
    }

    if (card.effectLines.length || card.objectiveLines.length) {
      ly += 4;
      for (const ln of [...card.effectLines, ...card.objectiveLines].slice(0, 4)) {
        addLine(ln, COLORS.inkSoft, false, 12);
      }
    }

    const btnY = py + ph - 38;
    const btns: { label: string; fill: number; onTap: () => void }[] = [
      {
        label: 'تاني',
        fill: 0xe3d3a8,
        onTap: () => {
          this.resultGroup?.destroy();
          this.resultGroup = undefined;
          this.simT = 0;
          this.heardEventIdx = 0;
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
      this.addBtn(bx, btnY, bw, 46, b.label, b.fill, b.onTap, root);
    });
    markDirty(this.game);
  }
}
