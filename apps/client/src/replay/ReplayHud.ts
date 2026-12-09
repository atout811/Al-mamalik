import Phaser from 'phaser';
import { FORTS, type Phase, type Side } from '@mamalik/shared';
import {
  COLORS,
  kitIconButton,
  kitText,
  Patch,
  prepareKit,
  setKitText,
  type TextOpts,
} from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import { TOOL_D, TOOL_GAP, toolSeal } from '../ui/kit/toolSeal.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import { timelineMarks, type Mark, type ReplayState } from './state.ts';
import type { ReplayLog } from './presentation.ts';

const FOOTER = 132;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
export const PHASE_AR: Record<Phase, string> = {
  approach: 'الاقتراب',
  siege: 'الحصار',
  assault: 'الاقتحام',
  inside: 'القتال جوه',
  result: 'النتيجة',
};
const MARK_COLOR: Record<Mark['kind'], number> = {
  phase: 0xefc463,
  breach: 0xff8159,
  lost_attack: 0xc66354,
  lost_defend: 0x5fccdf,
  trap: 0xc08ef7,
  end: 0xf6ecd2,
};

interface Controls {
  title: string;
  publicPage: boolean;
  onClose: () => void;
  onToggle: () => void;
  onSpeed: () => void;
  onSkip: () => void;
  onHeat: () => void;
  onDetails: () => void;
  onSeek: (tick: number) => void;
  onZoom: (factor: number) => void;
  /** A battle still running: the badge, the clock in game minutes and the jump-to-now button. */
  live?: { totalMinutes: number; onNow: () => void } | undefined;
}

export class ReplayHud extends Phaser.Scene {
  private readonly marks: Mark[];
  private phase?: Phaser.GameObjects.Text;
  private attackerBar?: Phaser.GameObjects.Rectangle;
  private defenderBar?: Phaser.GameObjects.Rectangle;
  private barWidth = 100;
  private attacker?: Phaser.GameObjects.Text;
  private defender?: Phaser.GameObjects.Text;
  private timeLabel?: Phaser.GameObjects.Text;
  private markLabel?: Phaser.GameObjects.Text;
  private thumb?: Phaser.GameObjects.Arc;
  private fill?: Phaser.GameObjects.Rectangle;
  private playButton?: Phaser.GameObjects.Text;
  private speedButton?: Phaser.GameObjects.Text;
  private heatButton?: Phaser.GameObjects.Text;
  private lastState?: ReplayState | undefined;
  private lastHeat?: boolean | undefined;
  private scrubbing = false;
  private live: boolean;
  private nowMark: Phaser.GameObjects.Rectangle | undefined;
  private nowButton: Phaser.GameObjects.Text | undefined;
  private w = 0;
  private h = 0;
  private header = 102;
  private left = 28;
  private right = 28;

  constructor(
    private log: ReplayLog,
    private readonly scaleFactor: number,
    private readonly rate: number,
    private readonly start: Record<Side, number>,
    private readonly controls: Controls,
  ) {
    super('replay-hud');
    this.live = !!controls.live;
    this.marks = timelineMarks(log, {
      phase: (p) => `مرحلة ${PHASE_AR[p]}`,
      breach: (kind) => `${FORTS[kind].nameAr} وقع`,
      lost: 'فرقة اتبادت',
      trap: 'فخ أباد فرقة',
      end: 'النهاية',
    });
  }

  create() {
    this.cameras.main.setZoom(this.scaleFactor).setOrigin(0, 0);
    prepareKit(this);
    this.layout();
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.scrubbing && p.isDown) this.seek(p.x / this.scaleFactor);
    });
    this.input.on('pointerup', () => (this.scrubbing = false));
    this.input.on('pointerupoutside', () => (this.scrubbing = false));
    this.input.keyboard?.on('keydown-SPACE', (e: KeyboardEvent) => {
      if (e.repeat) return;
      e.preventDefault();
      this.controls.onToggle();
    });
    this.input.keyboard?.on('keydown-ESC', () => this.controls.onClose());
  }

  blocksPointer(x: number, y: number) {
    return y < this.header || y > this.h - FOOTER || (x > this.w - 68 && y < this.header + 155);
  }

  fieldInsets() {
    return { top: this.header, bottom: FOOTER };
  }

  /** The battle ended while watching: swap in the whole log and bring back the report button. */
  endLive(log: ReplayLog) {
    this.log = log;
    this.live = false;
    this.lastState = undefined;
    if (this.scene.isActive()) this.layout();
  }

  setFrame(
    state: ReplayState,
    tick: number,
    playing: boolean,
    fast: boolean,
    heat: boolean,
    frontier?: number,
  ) {
    const { endTick } = this.log;
    if (this.nowMark && frontier !== undefined)
      this.nowMark.setX(this.left + (this.right - this.left) * Math.min(1, frontier / Math.max(1, endTick)));
    this.nowButton?.setAlpha(frontier !== undefined && frontier - tick > 1 ? 1 : 0.45);
    const fill = Math.min(1, tick / Math.max(1, endTick));
    this.thumb?.setX(this.left + (this.right - this.left) * fill);
    this.fill?.setDisplaySize(Math.max(1, (this.right - this.left) * fill), 4);
    if (this.timeLabel) {
      const total = this.controls.live?.totalMinutes;
      const seconds = this.live && total ? total * 60 : endTick / this.rate;
      this.timeLabel.setText(`${clock(Math.floor(fill * seconds))} / ${clock(Math.floor(seconds))}`);
    }
    this.playButton?.setText(playing ? 'Ⅱ' : tick >= endTick ? '↺' : '▶');
    this.speedButton?.setColor(fast ? '#fbd979' : COLORS.cream);
    this.heatButton?.setColor(heat ? '#fbd979' : COLORS.cream);
    if (this.lastState === state && this.lastHeat === heat) return;
    this.lastState = state;
    this.lastHeat = heat;
    const marks = this.marks.filter((m) => m.t === state.tick);
    const mark = marks.find((m) => m.kind === 'breach') ?? marks[0];
    if (this.markLabel)
      setKitText(this.markLabel, mark?.label ?? (heat ? 'الأحمر سور · الأزرق برج · البنفسجي فخ' : ''));
    if (this.phase) {
      const phase = state.ended
        ? this.log.outcome === 'attacker_won'
          ? 'فاز المهاجم'
          : 'صمد المدافع'
        : PHASE_AR[state.phase];
      setKitText(this.phase, phase);
    }
    if (!this.attacker || !this.defender) return;
    let attackers = 0;
    let defenders = 0;
    for (const squad of state.squads) {
      if (squad.lost) continue;
      if (squad.side === 'attacker') attackers += squad.count;
      else defenders += squad.count;
    }
    this.attackerBar?.setDisplaySize(
      Math.max(1, (this.barWidth * attackers) / Math.max(1, this.start.attacker)),
      6,
    );
    this.defenderBar?.setDisplaySize(
      Math.max(1, (this.barWidth * defenders) / Math.max(1, this.start.defender)),
      6,
    );
    setKitText(this.attacker, `مهاجمين ${attackers}`);
    setKitText(this.defender, `مدافعين ${defenders}`);
  }

  private layout() {
    this.children.removeAll(true);
    this.lastState = undefined;
    this.w = this.scale.width / this.scaleFactor;
    this.h = this.scale.height / this.scaleFactor;
    const w = Math.min(this.w, 620);
    const inset = (this.w - w) / 2;
    const mid = this.w / 2;
    const bottom = this.h - FOOTER;
    const title = kitText(this, mid - (this.controls.publicPage ? 23 : 14), 0, this.controls.title, {
      size: 17,
      font: 'display',
      bold: true,
      align: 'center',
      color: COLORS.cream,
      width: w - (this.controls.publicPage ? 108 : 88),
    });
    const paperHeight = Math.max(63, title.height + 16);
    const centreY = 6 + paperHeight / 2;
    this.header = paperHeight + 39;
    title.setY(centreY - 1);
    this.add.existing(new Patch(this, 'paper2', inset + 8, 6, w - 16, paperHeight, 0.5)).setDepth(-1);
    const exitX = inset + w - (this.controls.publicPage ? 41 : 32);
    if (this.controls.publicPage) this.button(exitX, centreY, 'الممالك', this.controls.onClose, 58);
    else
      kitIconButton(this, exitX, centreY, iconKey(ICON.close), this.withTap(this.controls.onClose), {
        color: 'blue',
      }).setScale(0.7);
    if (this.live) this.liveBadge(inset + 54, 11);
    const outlined: TextOpts = {
      size: 13,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#22311b',
    };
    const scoreY = this.header - 18;
    this.attacker = kitText(this, inset + w * 0.21, scoreY, '', { ...outlined, color: '#ffd2be' });
    this.defender = kitText(this, inset + w * 0.79, scoreY, '', { ...outlined, color: '#c7efff' });
    this.phase = kitText(this, mid, scoreY, '', { ...outlined, color: '#ffde80' });
    // Strength bars: they drain as each side loses troops.
    this.barWidth = w * 0.34;
    const barY = this.header - 5;
    const bar = (x: number, color: number, right: boolean) => {
      this.add.rectangle(x, barY, this.barWidth, 8, 0x2a1d16, 0.85).setOrigin(right ? 1 : 0, 0.5);
      return this.add.rectangle(x, barY, this.barWidth, 6, color).setOrigin(right ? 1 : 0, 0.5);
    };
    this.attackerBar = bar(inset + 16, 0xe05a42, false);
    this.defenderBar = bar(inset + w - 16, 0x5faafa, true);

    const zoomX = inset + w - 10 - TOOL_D / 2;
    for (const [i, glyph] of (['plus', 'minus', 'fit'] as const).entries()) {
      const y = this.header + 10 + TOOL_D / 2 + i * (TOOL_D + TOOL_GAP);
      const factor = glyph === 'plus' ? 1.4 : glyph === 'minus' ? 1 / 1.4 : 0;
      toolSeal(
        this,
        zoomX,
        y,
        glyph,
        undefined,
        undefined,
        this.withTap(() => this.controls.onZoom(factor)),
      );
    }

    this.add.existing(new Patch(this, 'table', inset + 8, bottom, w - 16, FOOTER - 8, 0.5));
    const trackY = bottom + 29;
    this.left = inset + 27;
    this.right = inset + w - 27;
    this.add.rectangle(this.left, trackY, this.right - this.left, 5, 0x34261d).setOrigin(0, 0.5);
    this.fill = this.add.rectangle(this.left, trackY, 1, 4, 0xf6cb68).setOrigin(0, 0.5);
    for (const mark of this.marks) {
      const x = this.left + (this.right - this.left) * (mark.t / Math.max(1, this.log.endTick));
      this.add.rectangle(x, trackY + 8, 3, 6, MARK_COLOR[mark.kind]);
    }
    this.nowMark = this.live
      ? this.add.rectangle(this.right, trackY, 3, 14, 0xff6a4a).setOrigin(0.5)
      : undefined;
    this.thumb = this.add.circle(this.left, trackY, 6, 0xffebac).setStrokeStyle(2, 0x5c391c);
    this.add
      .zone(this.left - 10, trackY - 15, this.right - this.left + 20, 35)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', (p: Phaser.Input.Pointer) => {
        this.scrubbing = true;
        const x = p.x / this.scaleFactor;
        const at = this.tickAt(x);
        const mark = this.marks.reduce<Mark | undefined>(
          (nearest, m) => (Math.abs(m.t - at) < Math.abs((nearest?.t ?? Infinity) - at) ? m : nearest),
          undefined,
        );
        const nearMark =
          p.y / this.scaleFactor > trackY + 4 &&
          mark &&
          Math.abs(mark.t - at) * (this.right - this.left) < 7 * Math.max(1, this.log.endTick);
        if (nearMark) this.controls.onSeek(Math.min(this.log.endTick, mark.t + 0.5));
        else this.seek(x);
      });
    this.timeLabel = kitText(this, this.left, bottom + 56, '', { ...outlined, size: 11 });
    this.markLabel = kitText(this, this.right, bottom + 56, '', {
      ...outlined,
      align: 'start',
      size: 11,
    }).setOrigin(1, 0.5);
    const y = bottom + 96;
    this.playButton = this.button(inset + 36, y, 'Ⅱ', this.controls.onToggle);
    this.speedButton = this.button(inset + 86, y, '×2', this.controls.onSpeed);
    this.button(inset + 138, y, '⏭', this.controls.onSkip);
    this.heatButton = this.button(inset + 206, y, 'الضربات', this.controls.onHeat, 60);
    if (this.live)
      this.nowButton = this.button(inset + w - 65, y, 'الآن', () => this.controls.live?.onNow(), 88);
    else this.button(inset + w - 65, y, 'التقرير', this.controls.onDetails, 88);
  }

  /** A red pulsing "live" plate in the corner of the title. */
  private liveBadge(x: number, y: number) {
    this.add.existing(new Patch(this, 'btnRed', x - 33, y - 12, 66, 24, 0.5));
    const dot = this.add.circle(x + 21, y, 4, 0xfff1d8);
    kitText(this, x - 7, y - 1, 'مباشر', {
      size: 12,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#5a1d14',
    });
    this.tweens.add({ targets: dot, alpha: { from: 1, to: 0.25 }, duration: 700, yoyo: true, repeat: -1 });
  }

  /** Big words across the battle for the moments that matter. */
  banner(text: string, color: number, hold = 1) {
    if (!this.cameras?.main) return;
    const art = kitText(this, this.w / 2, this.h * 0.36, text, {
      size: 40,
      font: 'display',
      bold: true,
      align: 'center',
      color: `#${color.toString(16).padStart(6, '0')}`,
      stroke: '#20150f',
    }).setDepth(50);
    art.setScale(0.6).setAlpha(0);
    this.tweens.add({ targets: art, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: art,
      alpha: 0,
      y: art.y - 26,
      delay: 700 * hold,
      duration: 500,
      onComplete: () => art.destroy(),
    });
  }

  private withTap(action: () => void) {
    return () => {
      play('tap');
      action();
    };
  }

  private button(x: number, y: number, label: string, action: () => void, width = 44) {
    const up = this.add.existing(new Patch(this, 'btnBlue', x - width / 2, y - 22, width, 44, 0.5));
    const text = kitText(this, x, y - 2, label, {
      size: width === 44 ? 20 : 14,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1d2733',
    });
    let down = false;
    const reset = () => {
      down = false;
      up.setAlpha(1);
    };
    this.add
      .zone(x, y, width, 44)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        down = true;
        up.setAlpha(0.8);
      })
      .on('pointerout', reset)
      .on('pointerup', () => {
        if (!down) return;
        reset();
        this.withTap(action)();
      });
    return text;
  }

  private tickAt(x: number) {
    return Phaser.Math.Clamp((x - this.left) / (this.right - this.left), 0, 1) * this.log.endTick;
  }

  private seek(x: number) {
    this.controls.onSeek(this.tickAt(x));
  }
}
