/**
 * The capital's controls, drawn in screen space inside the town scene (M6 batch B): one dock strip
 * (ابني · الدفاع · الشعب), the tray of building cards, the ghost's confirm bar, the building card, the
 * road/wall tool bar, toasts and the first-time coach hand. Everything is a Phaser object; the scene has no
 * Phaser input, so hits are tested by hand (`begin` / `move` / `end` get screen px).
 */
import type Phaser from 'phaser';
import type { PlacementChip } from '@mamalik/shared';
import { RESOURCES } from '@mamalik/shared';
import { COLORS, kitText } from '../ui/kit/index.ts';
import type { TrayCard } from './cityBuilder.ts';

export interface GhostHud {
  readonly title: string;
  readonly ok: boolean;
  readonly percent: number | null;
  readonly chips: readonly PlacementChip[];
  readonly error: string | null;
  /** Cost and time, or what a move costs. */
  readonly line: string;
  readonly canAct: boolean;
}

export interface CardAction {
  readonly label: string;
  readonly sub?: string;
  readonly on: boolean;
  readonly primary?: boolean;
  readonly run: () => void;
}

export interface CardHud {
  readonly title: string;
  readonly blurb: string;
  readonly chips: readonly PlacementChip[];
  readonly note: string | null;
  readonly actions: readonly CardAction[];
}

export interface ToolHud {
  readonly title: string;
  readonly erase: boolean;
  readonly info: string;
  readonly line: string;
  readonly canAct: boolean;
}

export type CoachTarget = 'dock' | 'card0' | 'ghost' | 'confirm';

export interface HudState {
  readonly dock: boolean;
  readonly trayOpen: boolean;
  readonly cards: readonly TrayCard[];
  readonly ghost: GhostHud | null;
  readonly card: CardHud | null;
  readonly tool: ToolHud | null;
  readonly coach: { readonly line: string; readonly at: CoachTarget } | null;
  /** Where the ghost stands on screen (CSS px), for the coach hand. */
  readonly ghostAt: readonly [number, number] | null;
}

export interface HudActions {
  openTray(): void;
  closeTray(): void;
  pickCard(card: TrayCard): void;
  confirm(): void;
  cancel(): void;
  defence(): void;
  people(): void;
  closeCard(): void;
  toggleErase(): void;
  skipCoach(): void;
  /** Texture key and the size it should be drawn at, for a card's picture. */
  art(cardId: string): { key: string; scale: number } | null;
}

interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  run: (() => void) | null;
  scroll?: boolean;
}

const INK = 0x1d2733;
const PAPER = 0xf4ead2;
const PAPER_EDGE = 0x8a6d3b;
const DARK = 0x3a2f24;
const RED = 0xc23a2e;
const BLUE = 0x2e6fb0;
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;

export const DOCK_H = 56;
export const CARD_W = 158;
export const CARD_H = 150;

export class CityHud {
  readonly layer: Phaser.GameObjects.Container;
  private readonly toasts: Phaser.GameObjects.Container;
  private hits: Hit[] = [];
  private state: HudState | null = null;
  private traySlide = 0;
  private down: { x: number; y: number; hit: Hit | null; slide: number; moved: boolean } | null = null;
  private size = { w: 390, h: 700 };
  /** Where the confirm and cancel buttons stand (screen px), for tests and the coach. */
  private spots: Record<string, [number, number]> = {};

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth: number,
    private readonly act: () => HudActions,
  ) {
    this.layer = scene.add.container(0, 0).setDepth(depth);
    this.toasts = scene.add.container(0, 0).setDepth(depth + 5);
  }

  /** Puts both layers where screen (0,0) is, at 1 CSS px per unit. Call after every camera change. */
  place(x: number, y: number, scale: number) {
    this.layer.setPosition(x, y).setScale(scale);
    this.toasts.setPosition(x, y).setScale(scale);
  }

  setSize(w: number, h: number) {
    if (w === this.size.w && h === this.size.h) return;
    this.size = { w, h };
    if (this.state) this.render(this.state);
  }

  get active(): boolean {
    return this.hits.length > 0;
  }

  // ------------------------------------------------------------------ drawing helpers

  private plate(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: number,
    edge = INK,
    r = 12,
  ) {
    g.fillStyle(INK, 0.3).fillRoundedRect(x, y + 3, w, h, r);
    g.fillStyle(fill, 1).fillRoundedRect(x, y, w, h, r);
    g.lineStyle(2, edge, 1).strokeRoundedRect(x, y, w, h, r);
  }

  private text(x: number, y: number, s: string, o: Parameters<typeof kitText>[4] = {}) {
    const t = kitText(this.scene, x, y, s, { size: 14, ...o });
    this.layer.add(t);
    return t;
  }

  private button(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    o: { fill: number; text?: string; on?: boolean; sub?: string; run: () => void },
  ) {
    const g = this.scene.add.graphics();
    const on = o.on ?? true;
    this.plate(g, x, y, w, h, o.fill);
    if (!on) g.setAlpha(0.5);
    this.layer.add(g);
    const sub = o.sub;
    const t = this.text(x + w / 2, y + (sub ? h * 0.36 : h / 2), label, {
      size: 17,
      bold: true,
      color: o.text ?? COLORS.cream,
      stroke: '#1d2733',
      align: 'center',
      width: w - 12,
    });
    if (!on) t.setAlpha(0.6);
    if (sub) {
      const s = this.text(x + w / 2, y + h * 0.72, sub, {
        size: 13,
        color: COLORS.cream,
        align: 'center',
        width: w - 8,
      });
      if (!on) s.setAlpha(0.6);
    }
    this.hits.push({ x, y, w, h, run: o.run });
  }

  private round(cx: number, cy: number, kind: 'ok' | 'no', on: boolean, run: () => void) {
    const r = 42;
    const g = this.scene.add.graphics();
    g.fillStyle(INK, 0.35).fillCircle(cx, cy + 4, r);
    g.fillStyle(kind === 'ok' ? BLUE : DARK, 1).fillCircle(cx, cy, r);
    g.lineStyle(3, INK, 1).strokeCircle(cx, cy, r);
    g.lineStyle(2, 0xfff6dc, 0.6).strokeCircle(cx, cy, r - 5);
    if (kind === 'ok') {
      g.lineStyle(9, 0xfff6dc, 1);
      g.beginPath();
      g.moveTo(cx - 17, cy + 1)
        .lineTo(cx - 5, cy + 13)
        .lineTo(cx + 19, cy - 13);
      g.strokePath();
    } else {
      g.lineStyle(9, 0xfff6dc, 1);
      g.beginPath();
      g.moveTo(cx - 14, cy - 14).lineTo(cx + 14, cy + 14);
      g.moveTo(cx + 14, cy - 14).lineTo(cx - 14, cy + 14);
      g.strokePath();
    }
    if (!on) g.setAlpha(0.45);
    this.layer.add(g);
    this.hits.push({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, run: on ? run : null });
    this.spots[kind] = [cx, cy];
  }

  /** Chips in wrapped rows. Returns the height used. */
  private chipsRow(chips: readonly PlacementChip[], x: number, y: number, maxW: number): number {
    let cx = x;
    let cy = y;
    const rowH = 26;
    for (const c of chips) {
      const t = this.text(0, 0, c.textAr, { size: 13, bold: true, color: '#fff6dc', align: 'center' });
      const w = Math.min(maxW, Math.ceil(t.width) + 18);
      if (cx + w > x + maxW && cx > x) {
        cx = x;
        cy += rowH + 4;
      }
      const g = this.scene.add.graphics();
      const fill = c.tone === 'good' ? 0x3f7d33 : c.tone === 'bad' ? 0xa63b30 : 0x4a5f78;
      g.fillStyle(fill, 1).fillRoundedRect(cx, cy, w, rowH, 13);
      g.lineStyle(1.5, INK, 0.9).strokeRoundedRect(cx, cy, w, rowH, 13);
      this.layer.addAt(g, this.layer.length - 1);
      t.setPosition(cx + w / 2, cy + rowH / 2);
      cx += w + 6;
    }
    return cy - y + rowH;
  }

  // ------------------------------------------------------------------ the whole HUD

  render(state: HudState) {
    this.state = state;
    this.layer.removeAll(true);
    this.hits = [];
    this.spots = {};
    const { w, h } = this.size;

    // dock
    const dockY = h - 8 - DOCK_H;
    if (state.dock) {
      const gap = 8;
      const side = 12;
      const smallW = 104;
      const bigW = w - side * 2 - smallW * 2 - gap * 2;
      const a = this.act();
      this.button(w - side - bigW, dockY, bigW, DOCK_H, 'ابني', { fill: RED, run: a.openTray });
      this.button(side + smallW + gap, dockY, smallW, DOCK_H, 'الدفاع', { fill: DARK, run: a.defence });
      this.button(side, dockY, smallW, DOCK_H, 'الشعب', { fill: DARK, run: a.people });
      this.spots['dock'] = [w - side - bigW / 2, dockY];
    }

    if (state.tool) this.tool(state.tool, h);
    else if (state.ghost) this.ghost(state.ghost, h);
    else if (state.trayOpen) this.tray(state.cards, dockY);
    else if (state.card) this.card(state.card, dockY);

    if (state.coach) this.coach(state.coach, state.ghostAt);
  }

  // ------------------------------------------------------------------ tray

  private tray(cards: readonly TrayCard[], dockY: number) {
    const { w } = this.size;
    const a = this.act();
    const top = dockY - 8 - (CARD_H + 44);
    const g = this.scene.add.graphics();
    g.fillStyle(INK, 0.35).fillRect(0, top + 3, w, CARD_H + 44);
    g.fillStyle(PAPER, 0.97).fillRect(0, top, w, CARD_H + 44);
    g.lineStyle(3, PAPER_EDGE, 1).lineBetween(0, top, w, top);
    this.layer.add(g);
    this.text(w - 16, top + 18, 'اختار اللي عايز تبنيه', { size: 16, bold: true, align: 'start' }).setName(
      'tray-title',
    );
    const close = this.text(16, top + 18, '✕', {
      size: 22,
      bold: true,
      align: 'start',
      color: COLORS.inkSoft,
    });
    close.setOrigin(0, 0.5);
    this.hits.push({ x: 0, y: top, w: 64, h: 40, run: a.closeTray });
    // scrolling area: the whole strip under the header
    this.hits.push({ x: 0, y: top + 40, w, h: CARD_H + 4, run: null, scroll: true });
    const total = cards.length * (CARD_W + 10) + 10;
    const maxSlide = Math.max(0, total - w);
    this.traySlide = Math.max(0, Math.min(maxSlide, this.traySlide));
    // cards run right to left (Arabic): the first card sits at the right edge
    cards.forEach((card, i) => {
      const x = w - 10 - CARD_W - i * (CARD_W + 10) + this.traySlide;
      if (x > w || x + CARD_W < 0) return;
      this.cardTile(card, x, top + 44, i === 0);
    });
  }

  private cardTile(card: TrayCard, x: number, y: number, first: boolean) {
    const a = this.act();
    const usable = card.why === null;
    const g = this.scene.add.graphics();
    this.plate(g, x, y, CARD_W, CARD_H, 0xfff6dc, usable ? PAPER_EDGE : 0x9a8e82, 12);
    this.layer.add(g);
    const art = a.art(card.id);
    if (art) {
      const img = this.scene.add
        .image(x + CARD_W - 32, y + 30, art.key)
        .setScale(art.scale)
        .setName(`tray-art:${card.id}`);
      if (!usable) img.setAlpha(0.55);
      this.layer.add(img);
    } else {
      const sym = card.kind === 'road' ? '═' : card.kind === 'wall' ? '▦' : '■';
      this.text(x + CARD_W - 32, y + 30, sym, {
        size: 30,
        bold: true,
        color: COLORS.inkSoft,
        align: 'center',
      });
    }
    this.text(x + CARD_W - 62, y + 22, card.title, {
      size: 17,
      bold: true,
      align: 'start',
      width: CARD_W - 76,
    });
    this.text(x + CARD_W - 10, y + 70, card.blurb, {
      size: 13,
      color: COLORS.inkSoft,
      align: 'start',
      width: CARD_W - 20,
    });
    // cost chips
    let cx = x + CARD_W - 10;
    const cy = y + CARD_H - 40;
    for (const c of card.chips.slice(0, 3)) {
      const label = `${c.amount} ${resName(c.resource)}`;
      const t = this.text(0, 0, label, {
        size: 13,
        bold: true,
        color: c.short ? '#fff6dc' : COLORS.ink,
        align: 'center',
      });
      const cw = Math.ceil(t.width) + 14;
      cx -= cw;
      const bg = this.scene.add.graphics();
      bg.fillStyle(c.short ? 0xa63b30 : 0xe6d6ac, 1).fillRoundedRect(cx, cy - 11, cw, 22, 11);
      this.layer.addAt(bg, this.layer.length - 1);
      t.setPosition(cx + cw / 2, cy);
      cx -= 4;
    }
    if (card.why) {
      this.text(x + CARD_W - 10, y + CARD_H - 14, card.why, {
        size: 13,
        bold: true,
        color: COLORS.bad,
        align: 'start',
        width: CARD_W - 20,
      });
    } else {
      this.text(x + CARD_W - 10, y + CARD_H - 14, `⏱ ${card.time}`, {
        size: 13,
        color: COLORS.inkSoft,
        align: 'start',
        width: CARD_W - 20,
      });
    }
    if (first) this.spots['card0'] = [x + CARD_W / 2, y];
    this.hits.push({ x, y, w: CARD_W, h: CARD_H, run: () => a.pickCard(card) });
  }

  // ------------------------------------------------------------------ ghost bar

  private ghost(gh: GhostHud, h: number) {
    const { w } = this.size;
    const a = this.act();
    const btnY = h - 8 - 44 - 8;
    this.round(w / 2 + 62, btnY - 4, 'ok', gh.canAct, a.confirm);
    this.round(w / 2 - 62, btnY - 4, 'no', true, a.cancel);
    const panelW = w - 16;
    const innerW = panelW - 20;
    // measure the chips first so the panel fits them
    const probe = this.scene.add.container(0, 0);
    this.layer.add(probe);
    const before = this.layer.length;
    const used = gh.error ? 22 : this.chipsRow(gh.chips, 0, 0, innerW);
    for (let i = this.layer.length - 1; i >= before - 1; i--) {
      const o = this.layer.getAt(i);
      if (o) o.destroy();
    }
    const panelH = 12 + 28 + used + 8 + 22 + 10;
    const top = btnY - 4 - 42 - 10 - panelH;
    const g = this.scene.add.graphics();
    this.plate(g, 8, top, panelW, panelH, 0xfff6dc, PAPER_EDGE, 14);
    this.layer.add(g);
    this.hits.push({ x: 8, y: top, w: panelW, h: panelH, run: null });
    const pct = gh.percent !== null && gh.ok ? ` · هنا ${gh.percent}%` : '';
    this.text(w - 18, top + 24, gh.title + pct, { size: 18, bold: true, align: 'start', width: innerW });
    if (gh.error) {
      this.text(w - 18, top + 52, gh.error, {
        size: 14,
        bold: true,
        color: COLORS.bad,
        align: 'start',
        width: innerW,
      });
    } else {
      this.chipsRow(gh.chips, 18, top + 40, innerW);
    }
    this.text(w - 18, top + panelH - 20, gh.line, {
      size: 13,
      color: COLORS.inkSoft,
      align: 'start',
      width: innerW,
    });
  }

  // ------------------------------------------------------------------ building card

  private card(c: CardHud, dockY: number) {
    const { w } = this.size;
    const a = this.act();
    const innerW = w - 40;
    const probeStart = this.layer.length;
    const chipsH = c.chips.length ? this.chipsRow(c.chips, 0, 0, innerW) : 0;
    for (let i = this.layer.length - 1; i >= probeStart; i--) this.layer.getAt(i)?.destroy();
    const cols = c.actions.length > 3 ? 2 : c.actions.length;
    const rows = cols ? Math.ceil(c.actions.length / cols) : 0;
    const btnH = 52;
    const panelH = 16 + 26 + 36 + (chipsH ? chipsH + 8 : 0) + (c.note ? 22 : 0) + rows * (btnH + 10) + 8;
    const top = dockY - 10 - panelH;
    const g = this.scene.add.graphics();
    this.plate(g, 8, top, w - 16, panelH, 0xfff6dc, PAPER_EDGE, 14);
    this.layer.add(g);
    this.hits.push({ x: 8, y: top, w: w - 16, h: panelH, run: null });
    let y = top + 24;
    this.text(w - 20, y, c.title, { size: 19, bold: true, align: 'start', width: innerW - 48 });
    const x = this.text(26, y, '✕', { size: 22, bold: true, align: 'start', color: COLORS.inkSoft });
    x.setOrigin(0, 0.5);
    this.hits.push({ x: 8, y: top, w: 60, h: 48, run: a.closeCard });
    y += 30;
    this.text(w - 20, y + 4, c.blurb, { size: 14, color: COLORS.inkSoft, align: 'start', width: innerW });
    y += 24;
    if (chipsH) {
      this.chipsRow(c.chips, 20, y, innerW);
      y += chipsH + 8;
    }
    if (c.note) {
      this.text(w - 20, y + 8, c.note, {
        size: 13,
        bold: true,
        color: COLORS.bad,
        align: 'start',
        width: innerW,
      });
      y += 22;
    }
    if (rows) {
      const gap = 8;
      const bw = (w - 40 - gap * (cols - 1)) / cols;
      c.actions.forEach((act, i) => {
        const bx = w - 20 - bw - (i % cols) * (bw + gap);
        const by = y + 4 + Math.floor(i / cols) * (btnH + 10);
        this.button(bx, by, bw, btnH, act.label, {
          fill: act.primary ? RED : DARK,
          on: act.on,
          ...(act.sub ? { sub: act.sub } : {}),
          run: act.run,
        });
        this.spots[act.label] = [bx + bw / 2, by + btnH / 2];
      });
    }
  }

  // ------------------------------------------------------------------ road and wall tool

  private tool(t: ToolHud, h: number) {
    const { w } = this.size;
    const a = this.act();
    const btnY = h - 8 - 44 - 8;
    this.round(w / 2 + 62, btnY - 4, 'ok', t.canAct, a.confirm);
    this.round(w / 2 - 62, btnY - 4, 'no', true, a.cancel);
    const panelH = 112;
    const top = btnY - 4 - 42 - 10 - panelH;
    const g = this.scene.add.graphics();
    this.plate(g, 8, top, w - 16, panelH, 0xfff6dc, PAPER_EDGE, 14);
    this.layer.add(g);
    this.hits.push({ x: 8, y: top, w: w - 16, h: panelH, run: null });
    this.text(w - 20, top + 24, t.title, { size: 18, bold: true, align: 'start', width: w - 150 });
    this.text(w - 20, top + 54, t.info, { size: 14, color: COLORS.inkSoft, align: 'start', width: w - 40 });
    this.text(w - 20, top + 86, t.line, {
      size: 13,
      bold: true,
      color: COLORS.inkSoft,
      align: 'start',
      width: w - 40,
    });
    // draw / erase switch
    const sw = 56;
    this.button(22, top + 8, sw, 34, t.erase ? 'امسح' : 'ارسم', {
      fill: t.erase ? RED : DARK,
      run: a.toggleErase,
    });
  }

  // ------------------------------------------------------------------ coach

  private coach(c: { line: string; at: CoachTarget }, ghostAt: readonly [number, number] | null) {
    const { w } = this.size;
    const a = this.act();
    const spot: [number, number] | undefined =
      c.at === 'ghost'
        ? ghostAt
          ? [ghostAt[0], ghostAt[1]]
          : undefined
        : c.at === 'confirm'
          ? this.spots['ok']
          : this.spots[c.at];
    if (!spot) return;
    const [tx, ty] = spot;
    const beside = c.at === 'ghost' || c.at === 'confirm';
    const fromRight = c.at === 'confirm' || tx < w / 2;
    const handX = beside ? tx + (fromRight ? 1 : -1) * (c.at === 'ghost' ? 140 : 118) : tx - 49;
    const handY = beside ? ty : ty - (c.at === 'card0' ? 101 : 62);
    const gesture = this.scene.add.graphics();
    gesture.fillStyle(0xfff6dc, 1).lineStyle(3, INK, 1);
    gesture.fillRoundedRect(-9, -60, 18, 46, 9).strokeRoundedRect(-9, -60, 18, 46, 9);
    gesture.fillRoundedRect(-24, -34, 48, 34, 12).strokeRoundedRect(-24, -34, 48, 34, 12);
    gesture.fillRoundedRect(-8, -58, 16, 30, 8);
    const hand = this.scene.add
      .container(handX, handY, [gesture, this.scene.add.zone(0, -30, 52, 64)])
      .setName('coach-hand')
      .setRotation(beside ? (fromRight ? -Math.PI / 2 : Math.PI / 2) : (Math.PI * 3) / 4);
    this.layer.add(hand);
    this.scene.tweens.add({
      targets: hand,
      ...(beside ? { x: handX + (fromRight ? -4 : 4) } : { y: handY + 6 }),
      duration: 480,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const pillW = Math.min(w - 24, c.at === 'confirm' ? 152 : 250);
    const pillAnchor = c.at === 'confirm' && ghostAt ? w - ghostAt[0] : tx;
    const px = Math.max(12 + pillW / 2, Math.min(w - 12 - pillW / 2, pillAnchor));
    const py = beside ? (c.at === 'ghost' && Math.abs(handY - 108) < 52 ? 170 : 108) : handY - 34;
    const g = this.scene.add.graphics();
    this.plate(g, px - pillW / 2, py - 20, pillW, 40, 0xfff6dc, PAPER_EDGE, 20);
    this.layer.add(g);
    this.text(px + pillW / 2 - 14, py, c.line, { size: 17, bold: true, align: 'start', width: pillW - 90 });
    const skip = this.text(px - pillW / 2 + 12, py, 'تخطّي', {
      size: 14,
      bold: true,
      color: COLORS.inkSoft,
      align: 'start',
    });
    skip.setOrigin(0, 0.5);
    this.hits.push({ x: px - pillW / 2 - 4, y: py - 24, w: 78, h: 48, run: a.skipCoach });
  }

  // ------------------------------------------------------------------ toast

  toast(text: string, tone: 'good' | 'bad' | 'info' = 'good') {
    const { w } = this.size;
    const t = kitText(this.scene, 0, 0, text, {
      size: 16,
      bold: true,
      color: '#fff6dc',
      align: 'center',
      width: w - 56,
    });
    const tw = Math.min(w - 20, Math.ceil(t.width) + 32);
    const box = this.scene.add.container(w / 2, 56);
    const g = this.scene.add.graphics();
    g.fillStyle(INK, 0.35).fillRoundedRect(-tw / 2, 3, tw, 40, 20);
    g.fillStyle(tone === 'bad' ? RED : tone === 'info' ? 0x4a5f78 : 0x3f7d33, 1).fillRoundedRect(
      -tw / 2,
      0,
      tw,
      40,
      20,
    );
    g.lineStyle(2, INK, 1).strokeRoundedRect(-tw / 2, 0, tw, 40, 20);
    t.setPosition(0, 20);
    box.add([g, t]);
    this.toasts.add(box);
    box.setAlpha(0);
    this.scene.tweens.add({ targets: box, alpha: 1, y: 70, duration: 160, ease: 'Cubic.easeOut' });
    this.scene.time.delayedCall(2600, () => {
      this.scene.tweens.add({
        targets: box,
        alpha: 0,
        duration: 260,
        onComplete: () => box.destroy(),
      });
    });
  }

  // ------------------------------------------------------------------ input

  /** True when the finger landed on something of the HUD (it is then ours until it lifts). */
  begin(x: number, y: number): boolean {
    const hit = [...this.hits]
      .reverse()
      .find((k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h);
    if (!hit) return false;
    this.down = { x, y, hit, slide: this.traySlide, moved: false };
    return true;
  }

  move(x: number, _y: number) {
    const d = this.down;
    if (!d) return;
    if (Math.abs(x - d.x) > 8) d.moved = true;
    if (d.moved && (d.hit?.scroll || this.state?.trayOpen) && this.state) {
      this.traySlide = d.slide + (x - d.x);
      this.render(this.state);
    }
  }

  end(x: number, y: number, cancelled: boolean) {
    const d = this.down;
    this.down = null;
    if (!d || cancelled || d.moved) return;
    const hit = d.hit;
    if (!hit?.run) return;
    // The finger must still be on the same button.
    if (x < hit.x || x > hit.x + hit.w || y < hit.y || y > hit.y + hit.h) return;
    hit.run();
  }

  /** Screen position of a named control, for the coach and for tests. */
  spot(name: string): [number, number] | undefined {
    return this.spots[name];
  }

  resetTray() {
    this.traySlide = 0;
  }

  destroy() {
    this.layer.destroy(true);
    this.toasts.destroy(true);
  }
}
