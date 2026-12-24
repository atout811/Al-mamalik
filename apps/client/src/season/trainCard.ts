/**
 * Unified Region Sheet — Tab 2 ("التدريب") & Tab 3 garrison summary (`garrisonBlocks`).
 * Zero-scroll training layout: barracks header + horizontal unit portrait strip (first unlocked unit
 * auto-selected) + selected unit card (counters, stepper, quick presets, cost, primary CTA) + compact queue.
 * When no barracks stands in the region, offers a 1-tap "ابني ثكنة هنا" CTA card.
 */
import type Phaser from 'phaser';
import {
  SLOT_BUILDING_DEFS,
  TRAIN_QUEUE_WAITING,
  TRAIN_UNITS,
  maxBatch,
  unitUnlocked,
  withHomeGuard,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SeasonMapView,
  type SimUnit,
  type TrainingEntryView,
  V6_UNITS,
  V6_UNIT_NAMES,
  FORMATION_V6,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { isCombatV6, rosterUnits } from '../rules.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { levelOf } from '../formation/levelsV6.ts';
import { unitArt } from '../gallery/unitArt.ts';

import { COLORS, Patch, WORLD, kitText, recycleKitTexts, setKitText } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { trainBlocksV6, type TrainV6Ui } from './trainCardV6.ts';
import { slotBuildingKey } from './seasonBuildings.ts';
import type { Faction } from '../ui/tsAssets.ts';
import { offText, ringOptions, shortTime } from './buildRing.ts';
import { ROW_BTN_H, costLine, everySecond, patchCostLine, patchRowButton, rowButton } from './buildUi.ts';
import { countdown, durationText, shortOf, shortText, slotAction, slotEntry } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import {
  UNIT_NAME,
  UNIT_PLURAL,
  UNIT_ROLE,
  affordableCount,
  barracksLevel,
  countTotal,
  countersOf,
  trainBlocker,
  trainSummary,
  unitLockedText,
} from './trainView.ts';

export type TrainUi = {
  economy: KingdomEconomyView;
  durationMultiplier?: number;
  buildDurationMultiplier?: number;
  faction: Faction;
  color?: number;
  now: number;
  busy: boolean;
  /** Unit card selected for a batch, or null (auto-defaults to first unlocked). */
  unit: SimUnit | null;
  count: number;
  /** A running batch waiting for a second tap to cancel (only half comes back). */
  confirmCancel: string | null;
  confirmBuildCancel?: string | null;
  onPick: (u: SimUnit) => void;
  onCount: (n: number) => void;
  onTrain: (unit?: SimUnit) => void;
  onCancel: (t: TrainingEntryView) => void;
  /** Explain an action that is off (a toast). */
  onExplain: (text: string) => void;
  /** Open the region's formation editor (step 8). */
  onFormation?: () => void;
  /** Direct 1-tap barracks build when none stands in this region. */
  onBuildBarracks?: (slotPosition: number) => void;
  /** Upgrade the standing barracks from inside the Training tab. */
  onUpgradeBarracks?: (slotPosition: number) => void;
  onCancelBuild?: (entry: BuildQueueEntryView) => void;
  /** Combat V6 season: the seven-type training tab replaces the older one. */
  v6?: TrainV6Ui;
  otherBarracks?: { regionId: string; name: string } | null;
  onGoOtherBarracks?: (regionId: string) => void;
};

const GAP = 8;
const Q_ROW_H = 66;
const BTN_W = 104;

export type StripTileRect = { x: number; y: number; w: number; h: number };

/** Pure RTL geometry for the horizontal unit portrait strip (`>= 44×44 px` at `360 / 390 / 430` px). */
export function trainStripGeometry(w: number, count: number): StripTileRect[] {
  const n = Math.max(1, count);
  const gap = n >= 6 ? 4 : 6;
  const tw = Math.floor((w - gap * (n - 1)) / n);
  if (n >= 6 && tw < 44) {
    const cols = 4;
    const g2 = 6;
    const rowGap = 4;
    const cw = Math.floor((w - g2 * (cols - 1)) / cols);
    const ch = 44;
    return Array.from({ length: n }, (_, i) => {
      const row = i < cols ? 0 : 1;
      const col = i < cols ? i : i - cols;
      return {
        x: w - cw - col * (cw + g2),
        y: row * (ch + rowGap),
        w: cw,
        h: ch,
      };
    });
  }
  const th = 72;
  return Array.from({ length: n }, (_, i) => ({
    x: w - tw - i * (tw + gap),
    y: 0,
    w: tw,
    h: th,
  }));
}

function unitIcon(
  scene: Phaser.Scene,
  color: number | undefined,
  u: SimUnit,
  x: number,
  y: number,
  size: number,
) {
  const key = unitArt(scene, u, color ?? 0, 'idle', true);
  const height = u === 'cavalry' || u === 'swordsman' || u === 'spearman' ? 54 : 42;
  return scene.add
    .image(x, y, key, 0)
    .setOrigin(0.5, (78 - height / 2) / 88)
    .setScale(size / (u === 'cavalry' || u === 'catapult' ? 64 : 56));
}
function rowFrame(scene: Phaser.Scene, y: number, w: number, h: number, warm: boolean) {
  const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
  if (warm) {
    row.add(scene.add.rectangle(8, 9, w - 16, h - 18, 0xffd54a, 0.3).setOrigin(0, 0));
    const g = scene.add.graphics();
    g.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(9, 10, w - 18, h - 20, 3);
    row.add(g);
  }
  return row;
}

type PillBtnHandle = {
  bg: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
  w: number;
  fill: number;
  onTap: () => void;
};
const pillBtnHandles = new WeakMap<Phaser.GameObjects.Container, PillBtnHandle>();

function pillBtn(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  fill: number,
  scrolled: () => boolean,
  onTap: () => void,
  textSize = 14,
): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const bg = scene.add
    .rectangle(w / 2, h / 2, w, h, fill, 1)
    .setRounded(9)
    .setStrokeStyle(2, WORLD.ink, 1);
  const t = kitText(scene, w / 2, h / 2, label, {
    size: textSize,
    bold: true,
    color: COLORS.cream,
    align: 'center',
  }).setOrigin(0.5);
  if (t.width > w - 10) t.setScale((w - 10) / t.width);
  const handle: PillBtnHandle = { bg, text: t, w, fill, onTap };
  pillBtnHandles.set(c, handle);
  const zone = scene.add.zone(0, 0, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', () => c.setAlpha(0.8));
  zone.on('pointerout', () => c.setAlpha(1));
  zone.on('pointerup', () => {
    c.setAlpha(1);
    if (!scrolled()) handle.onTap();
  });
  c.add([bg, t, zone]);
  return c;
}

function patchPillBtn(
  c: Phaser.GameObjects.Container,
  label: string,
  fill: number,
  onTap?: () => void,
): void {
  const h = pillBtnHandles.get(c);
  if (!h) return;
  if (onTap) h.onTap = onTap;
  if (h.fill !== fill) {
    h.fill = fill;
    h.bg.setFillStyle(fill, 1);
  }
  if (h.text.text !== label) {
    setKitText(h.text, label);
    const maxW = h.w - 10;
    h.text.setScale(h.text.width > maxW ? maxW / h.text.width : 1);
  }
}

// ------------------------------------------------------------------------------------------- no barracks

type BQueueData = {
  queued: BuildQueueEntryView;
  confirm: boolean;
  ui: TrainUi;
};
type BQueueHandle = {
  label: Phaser.GameObjects.Text;
  tick: () => void;
  cancelBtn: Phaser.GameObjects.Container | null;
};
const bqueueHandles = new WeakMap<Phaser.GameObjects.Container, BQueueHandle>();

type NoBarracksData = {
  emptyPos: number;
  act: ReturnType<typeof slotAction>;
  dur: number;
  short: readonly { id: keyof KingdomEconomyView['stock']; need: number }[];
  blockedReason: string | null;
  ui: TrainUi;
};
type NoBarracksHandle = {
  card: Phaser.GameObjects.Container;
  costContainer: Phaser.GameObjects.Container | null;
  durText: Phaser.GameObjects.Text | null;
  blockedText: Phaser.GameObjects.Text | null;
  ctaBtn: Phaser.GameObjects.Container;
  w: number;
};
const noBarracksHandles = new WeakMap<Phaser.GameObjects.Container, NoBarracksHandle>();

function noBarracksBlocks(r: MapViewRegion, ui: TrainUi): Block[] {
  const queued = ui.economy.queue.find(
    (q) => q.regionId === r.id && q.target === 'slot' && q.building === 'barracks',
  );
  if (queued) {
    const confirm = ui.confirmBuildCancel === queued.id;
    const data: BQueueData = { queued, confirm, ui };
    return [
      {
        k: 'custom',
        h: 112,
        sig: `bqueue:${queued.id}:${ui.onCancelBuild ? 1 : 0}`,
        data,
        draw: ({ scene, parent, w, scrolled, latest }) => {
          const card = rowFrame(scene, 0, w, 112, true);
          const tex = slotBuildingKey(scene, 'barracks', ui.color, ui.faction);
          if (scene.textures.exists(tex)) {
            const img = scene.add.image(w - 36, 46, tex);
            img.setScale(52 / Math.max(img.width, img.height));
            card.add(img);
          }
          const right = w - 72;
          card.add(
            kitText(scene, right, 22, `الثكنة بتتبني (م ${arDigits(queued.targetLevel)})`, {
              size: 16,
              bold: true,
            }).setOrigin(1, 0.5),
          );
          const g = scene.add.graphics();
          const label = kitText(scene, right, 52, '', {
            size: 13,
            bold: true,
            color: confirm ? COLORS.bad : '#7a5208',
          }).setOrigin(1, 0.5);
          card.add([g, label]);
          let lastLabel = '';
          let lastColor = '';
          let lastFillW = -2;
          const tick = () => {
            const d = (latest().data as BQueueData | undefined) ?? data;
            const q = d.queued;
            const nextColor = d.confirm ? COLORS.bad : '#7a5208';
            if (nextColor !== lastColor) {
              lastColor = nextColor;
              label.setColor(nextColor);
            }
            let nextLabel = '';
            let nextFillW = -1;
            const len = Math.max(20, right - 24);
            if (d.confirm) {
              nextLabel = 'دوس تاني للتأكيد (نص التكلفة)';
            } else if (q.status === 'in_progress' && q.completesAt && q.startedAt) {
              const left = q.completesAt - gameNow();
              const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, q.completesAt - q.startedAt)));
              nextLabel = `باقي ${countdown(left)}`;
              nextFillW = f > 0 ? Math.round(len * f) : 0;
            } else {
              nextLabel = `مستنية في الطابور (${arDigits(q.queuePosition ?? 1)})`;
            }
            if (nextLabel !== lastLabel) {
              lastLabel = nextLabel;
              setKitText(label, nextLabel);
            }
            if (nextFillW !== lastFillW) {
              lastFillW = nextFillW;
              g.clear();
              if (nextFillW >= 0) {
                g.fillStyle(0x3a2210, 0.2).fillRoundedRect(right - len, 68, len, 8, 4);
                if (nextFillW > 0)
                  g.fillStyle(0x2e6a3a, 1).fillRoundedRect(right - nextFillW, 68, nextFillW, 8, 4);
              }
            }
          };
          let cancelBtn: Phaser.GameObjects.Container | null = null;
          if (ui.onCancelBuild) {
            cancelBtn = pillBtn(
              scene,
              12,
              58,
              108,
              44,
              confirm ? 'أكيد، الغيها' : 'إلغاء البناء',
              0x8a2a20,
              scrolled,
              () => {
                const d = (latest().data as BQueueData | undefined) ?? data;
                if (!d.ui.busy) d.ui.onCancelBuild?.(d.queued);
              },
            );
            card.add(cancelBtn);
          }
          parent.add(card);
          bqueueHandles.set(parent, { label, tick, cancelBtn });
          everySecond(scene, parent, tick);
        },
        patch: ({ parent, latest }) => {
          const h = bqueueHandles.get(parent);
          if (!h) return false;
          const d = (latest().data as BQueueData | undefined) ?? data;
          h.tick();
          if (h.cancelBtn) patchPillBtn(h.cancelBtn, d.confirm ? 'أكيد، الغيها' : 'إلغاء البناء', 0x8a2a20);
          return true;
        },
      },
    ];
  }

  const emptyPos = (r.slots ?? []).findIndex((s, pos) => !s.building && !slotEntry(ui.economy, r.id, pos));
  if (emptyPos >= 0) {
    const act = slotAction(r, emptyPos, ui.economy, ui.now, 'barracks');
    const mult = ui.buildDurationMultiplier ?? 1;
    const dur = act.ok ? act.durationMs * mult : 0;
    const short = act.ok ? act.short : [];
    const blockedReason = !act.ok
      ? act.reason === 'queue_full'
        ? 'طابور البناء مليان: استنى لما حاجة تخلص'
        : 'مش متاح دلوقتي'
      : short.length
        ? `ناقصك ${short.map((s) => `${arDigits(s.need)}`).join(' و')} لبناء الثكنة`
        : null;
    const data: NoBarracksData = { emptyPos, act, dur, short, blockedReason, ui };

    return [
      {
        k: 'custom',
        h: 196,
        sig: `nobarracks:${r.id}:${emptyPos}:${ui.faction}:${act.ok ? 1 : 0}`,
        data,
        draw: ({ scene, parent, w, scrolled, latest }) => {
          const card = rowFrame(scene, 0, w, 196, false);
          const tex = slotBuildingKey(scene, 'barracks', ui.color, ui.faction);
          if (scene.textures.exists(tex)) {
            const img = scene.add.image(w - 42, 46, tex);
            img.setScale(58 / Math.max(img.width, img.height));
            card.add(img);
          }
          const right = w - 80;
          const room = right - 14;
          card.add(
            kitText(scene, right, 26, `ابني ${SLOT_BUILDING_DEFS.barracks.nameAr} هنا`, {
              size: 17,
              bold: true,
            }).setOrigin(1, 0.5),
          );
          const desc = kitText(
            scene,
            right,
            58,
            'الثكنة بتفتح تدريب الحشد والسيافة والرماحة والرماة في الإقليم ده.',
            { size: 13, color: COLORS.inkSoft, width: room },
          ).setOrigin(1, 0.5);
          card.add(desc);

          let costContainer: Phaser.GameObjects.Container | null = null;
          let durText: Phaser.GameObjects.Text | null = null;
          let blockedText: Phaser.GameObjects.Text | null = null;
          if (act.ok) {
            const shortSet = new Set(short.map((s) => s.id));
            costContainer = costLine(scene, w - 14, 108, act.cost, shortSet, w - 110);
            // align 'end' hangs RTL text from its left edge and survives setKitText (a bare setOrigin does not).
            durText = kitText(scene, 14, 108, shortTime(dur), {
              size: 13,
              bold: true,
              color: '#7a5208',
              align: 'end',
            });
            card.add([costContainer, durText]);
          } else {
            blockedText = kitText(scene, w - 14, 108, blockedReason ?? 'مش متاح دلوقتي', {
              size: 13,
              bold: true,
              color: COLORS.bad,
            }).setOrigin(1, 0.5);
            card.add(blockedText);
          }

          const ctaBtn = rowButton(scene, {
            x: 12,
            y: 134,
            w: w - 24,
            label: act.ok ? `ابني ثكنة هنا (${shortTime(dur)})` : 'ابني ثكنة هنا',
            dim: ui.busy || !!blockedReason,
            scrolled,
            onTap: () => {
              const d = (latest().data as NoBarracksData | undefined) ?? data;
              if (d.ui.busy) return;
              const short = d.act.ok ? shortOf(d.ui.economy, d.act.cost, gameNow()) : [];
              if (!d.act.ok && d.blockedReason) d.ui.onExplain(d.blockedReason);
              else if (short.length) d.ui.onExplain(shortText(short));
              else if (d.act.ok) d.ui.onBuildBarracks?.(d.emptyPos);
            },
          });
          card.add(ctaBtn);
          parent.add(card);
          noBarracksHandles.set(parent, { card, costContainer, durText, blockedText, ctaBtn, w });
        },
        patch: ({ scene, parent, latest }) => {
          const h = noBarracksHandles.get(parent);
          if (!h) return false;
          const d = (latest().data as NoBarracksData | undefined) ?? data;
          if (d.act.ok) {
            const shortSet = new Set(d.short.map((s) => s.id));
            if (h.costContainer && !patchCostLine(h.costContainer, d.act.cost, shortSet, h.w - 110)) {
              recycleKitTexts(scene, [h.costContainer]);
              h.costContainer.destroy();
              h.costContainer = costLine(scene, h.w - 14, 108, d.act.cost, shortSet, h.w - 110);
              h.card.add(h.costContainer);
            }
            if (h.durText) setKitText(h.durText, shortTime(d.dur));
          } else if (h.blockedText) {
            setKitText(h.blockedText, d.blockedReason ?? 'مش متاح دلوقتي');
          }
          patchRowButton(h.ctaBtn, {
            label: d.act.ok ? `ابني ثكنة هنا (${shortTime(d.dur)})` : 'ابني ثكنة هنا',
            dim: d.ui.busy || !!d.blockedReason,
          });
          return true;
        },
      },
    ];
  }

  const out: Block[] = [
    {
      k: 'card',
      children: [
        {
          k: 'text',
          text: 'مفيش ثكنة ولا خانة فاضية في الإقليم ده. تقدر تدرّب من إقليم تاني فيه ثكنة وتنقل الجيش لهنا.',
          tone: 'muted',
          size: 14,
        },
      ],
    },
  ];
  if (ui.otherBarracks && ui.onGoOtherBarracks) {
    const ob = ui.otherBarracks;
    out.push({
      k: 'button',
      label: `روح لثكنة ${ob.name}`,
      color: 'blue',
      onTap: () => ui.onGoOtherBarracks?.(ob.regionId),
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- zero-scroll trainer

type UStripData = {
  ui: TrainUi;
  selected: SimUnit;
  level: number;
  barracksSlot: number;
  upOpt: ReturnType<typeof ringOptions>[number] | null;
};
type UStripHandle = {
  upBtn: Phaser.GameObjects.Container | null;
  tiles: { u: SimUnit; bg: Phaser.GameObjects.Rectangle }[];
};
const stripHandles = new WeakMap<Phaser.GameObjects.Container, UStripHandle>();

function headerAndUnitStrip(r: MapViewRegion, ui: TrainUi, level: number, selected: SimUnit): Block {
  const units = rosterUnits();
  const cap = maxBatch(level);
  const barracksSlot = (r.slots ?? []).findIndex((s) => s.building === 'barracks');
  const qEntry = barracksSlot >= 0 ? slotEntry(ui.economy, r.id, barracksSlot) : null;
  const upOpt =
    barracksSlot >= 0 && !qEntry
      ? (ringOptions(
          r,
          { target: 'slot', position: barracksSlot },
          ui.economy,
          ui.now,
          ui.buildDurationMultiplier ?? 1,
        ).find((o) => o.kind === 'upgrade') ?? null)
      : null;

  const h = units.length >= 7 ? 138 : 120;
  const headerMode = qEntry ? 'q' : upOpt ? 'u' : 'm';
  const sig = `ustrip:${r.id}:${level}:${ui.faction}:${units.length}:${headerMode}`;
  const data: UStripData = { ui, selected, level, barracksSlot, upOpt };
  return {
    k: 'custom',
    h,
    sig,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      // Top header bar (0..44)
      parent.add(
        kitText(scene, w, 22, `ثكنة م ${arDigits(level)} · الدفعة لحد ${arDigits(cap)}`, {
          size: 14,
          bold: true,
          color: COLORS.ink,
        }).setOrigin(1, 0.5),
      );
      let upBtn: Phaser.GameObjects.Container | null = null;
      if (qEntry) {
        parent.add(
          kitText(scene, 0, 22, 'بتترقّى…', { size: 13, bold: true, color: '#7a5208' }).setOrigin(0, 0.5),
        );
      } else if (upOpt) {
        const off = ui.busy || !!upOpt.blocked || !!upOpt.short?.length;
        const lbl = upOpt.durationMs ? `رقّي (${shortTime(upOpt.durationMs)})` : 'رقّي';
        upBtn = pillBtn(
          scene,
          0,
          0,
          106,
          44,
          lbl,
          off ? 0x6f685f : 0x2d748f,
          scrolled,
          () => {
            const d = (latest().data as UStripData | undefined) ?? data;
            if (d.ui.busy || !d.upOpt) return;
            const reason = offText(d.upOpt, d.ui.economy, gameNow());
            if (reason) d.ui.onExplain(reason);
            else if (d.barracksSlot >= 0) d.ui.onUpgradeBarracks?.(d.barracksSlot);
          },
          12,
        );
        parent.add(upBtn);
      } else {
        parent.add(
          kitText(scene, 0, 22, 'أعلى مستوى ✓', { size: 12, bold: true, color: COLORS.good }).setOrigin(
            0,
            0.5,
          ),
        );
      }

      // Horizontal RTL unit portrait strip (reflows to 2 rows when single-row < 44 px)
      const rects = trainStripGeometry(w, units.length);
      const stripY = 45;
      const tiles: { u: SimUnit; bg: Phaser.GameObjects.Rectangle }[] = [];
      units.forEach((u, i) => {
        const rect = rects[i];
        if (!rect) return;
        const compact = rect.h < 60;
        const open = unitUnlocked(u, level);
        const active = u === selected;
        const tile = scene.add.container(rect.x, stripY + rect.y);
        const bg = scene.add
          .rectangle(rect.w / 2, rect.h / 2, rect.w, rect.h, active ? 0xfff3cc : WORLD.paper, 1)
          .setRounded(10)
          .setStrokeStyle(active ? 3 : 1.8, active ? 0xc99a2e : 0x8a6a3b, 1);
        tile.add(bg);
        if (!open) tile.setAlpha(0.6);

        const icon = unitIcon(scene, ui.color, u, rect.w / 2, compact ? 15 : 24, compact ? 22 : 38);
        if (icon) tile.add(icon);
        const nm = kitText(scene, rect.w / 2, compact ? 35 : 56, UNIT_NAME[u], {
          size: compact ? 10 : 11,
          bold: true,
          color: COLORS.ink,
          align: 'center',
        }).setOrigin(0.5);
        if (nm.width > rect.w - 6) nm.setScale((rect.w - 6) / nm.width);
        tile.add(nm);

        if (!open) {
          const pillW = Math.min(rect.w - 10, 38);
          const lockY = compact ? 9 : 11;
          const lockBg = scene.add
            .rectangle(rect.w / 2, lockY, pillW, compact ? 14 : 16, 0xf0e2c0, 0.95)
            .setRounded(6)
            .setStrokeStyle(1, 0x8a2a20, 0.9);
          const lock = kitText(scene, rect.w / 2, lockY, `🔒 م${arDigits(TRAIN_UNITS[u].unlockLevel)}`, {
            size: 12,
            bold: true,
            color: COLORS.bad,
            align: 'center',
          }).setOrigin(0.5);
          tile.add([lockBg, lock]);
        }

        const hit = scene.add
          .zone(0, 0, rect.w, rect.h)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerup', () => {
          if (scrolled()) return;
          const d = (latest().data as UStripData | undefined) ?? data;
          if (d.ui.busy) return;
          if (!unitUnlocked(u, d.level)) d.ui.onExplain(unitLockedText(u));
          else d.ui.onPick(u);
        });
        tile.add(hit);
        parent.add(tile);
        tiles.push({ u, bg });
      });
      stripHandles.set(parent, { upBtn, tiles });
    },
    patch: ({ parent, latest }) => {
      const h = stripHandles.get(parent);
      if (!h) return false;
      const d = (latest().data as UStripData | undefined) ?? data;
      if (h.upBtn && d.upOpt) {
        const off = d.ui.busy || !!d.upOpt.blocked || !!d.upOpt.short?.length;
        const lbl = d.upOpt.durationMs ? `رقّي (${shortTime(d.upOpt.durationMs)})` : 'رقّي';
        patchPillBtn(h.upBtn, lbl, off ? 0x6f685f : 0x2d748f);
      }
      for (const tile of h.tiles) {
        const active = tile.u === d.selected;
        tile.bg
          .setFillStyle(active ? 0xfff3cc : WORLD.paper, 1)
          .setStrokeStyle(active ? 3 : 1.8, active ? 0xc99a2e : 0x8a6a3b, 1);
      }
      return true;
    },
  };
}

type OrderData = {
  u: SimUnit;
  count: number;
  can: number;
  blocker: string | null;
  summary: ReturnType<typeof trainSummary>;
  shortIds: Set<keyof KingdomEconomyView['stock']>;
  presets: number[];
  cap: number;
  ui: TrainUi;
  v3: boolean;
};
type OrderHandle = {
  lastUnit: SimUnit;
  card: Phaser.GameObjects.Container;
  w: number;
  iconHolder: Phaser.GameObjects.Container;
  nameText: Phaser.GameObjects.Text;
  secText: Phaser.GameObjects.Text;
  roleText: Phaser.GameObjects.Text;
  countersHolder: Phaser.GameObjects.Container;
  valText: Phaser.GameObjects.Text;
  minusBtn: Phaser.GameObjects.Container;
  plusBtn: Phaser.GameObjects.Container;
  presetBtns: { btn: Phaser.GameObjects.Container; last: boolean; presetVal: number | undefined }[];
  costContainer: Phaser.GameObjects.Container;
  durText: Phaser.GameObjects.Text;
  ctaBtn: Phaser.GameObjects.Container;
};
const orderHandles = new WeakMap<Phaser.GameObjects.Container, OrderHandle>();

function drawCounterMarks(
  scene: Phaser.Scene,
  holder: Phaser.GameObjects.Container,
  color: number | undefined,
  u: SimUnit,
  w: number,
  v3: boolean,
): void {
  const { beats, beatenBy } = countersOf(u, v3);
  if (beats.length || beatenBy.length) {
    let cx = w - 14;
    const drawMark = (label: string, others: readonly SimUnit[], good: boolean) => {
      const t = kitText(scene, cx, 48, label, {
        size: 12,
        bold: true,
        color: good ? COLORS.good : COLORS.bad,
      }).setOrigin(1, 0.5);
      holder.add(t);
      cx -= t.width + 5;
      for (const other of others) {
        const mi = unitIcon(scene, color, other, cx - 10, 48, 18);
        if (mi) holder.add(mi);
        cx -= 22;
      }
      cx -= 8;
    };
    if (beats.length) drawMark('بيغلب', beats, true);
    if (beatenBy.length) drawMark('بيخسر قدام', beatenBy, false);
  } else {
    const hint =
      u === 'catapult'
        ? 'بتكسر الأسوار ورماة الأبراج من بعيد'
        : u === 'healer'
          ? 'بيعالج الفرق اللي جنبه في المعركة'
          : 'وحدة عامة رخيصة بدون مضاد';
    holder.add(kitText(scene, w - 14, 48, hint, { size: 12, color: COLORS.inkSoft }).setOrigin(1, 0.5));
  }
}

function selectedUnitOrderCard(r: MapViewRegion, ui: TrainUi, level: number, u: SimUnit): Block {
  const def = TRAIN_UNITS[u];
  const cap = maxBatch(level);
  const count = Math.max(1, Math.min(cap, ui.count));
  const can = affordableCount(ui.economy, level, u, ui.now);
  const blocker = trainBlocker(ui.economy, r, u, count);
  const summary = trainSummary(ui.economy, level, u, count, ui.now, ui.durationMultiplier);
  const shortIds = new Set(summary.short.map((s) => s.id));
  const presets = [5, 10, 20].filter((n) => n <= cap);
  const v3 = false;
  const h = 222;
  const data: OrderData = { u, count, can, blocker, summary, shortIds, presets, cap, ui, v3 };

  return {
    k: 'custom',
    h,
    sig: `uorder:${r.id}:${level}:${ui.faction}:${v3}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      const card = rowFrame(scene, 0, w, h, false);

      // 1) Unit identity (y = 6..41)
      const iconHolder = scene.add.container(0, 0);
      const icon = unitIcon(scene, ui.color, u, w - 32, 24, 38);
      if (icon) iconHolder.add(icon);
      card.add(iconHolder);
      const tx = w - 60;
      const nameText = kitText(scene, tx, 14, UNIT_NAME[u], { size: 16, bold: true }).setOrigin(1, 0.5);
      const secText = kitText(scene, 12, 14, `${arDigits(def.seconds)} ث للجندي`, {
        size: 12,
        bold: true,
        color: COLORS.inkSoft,
        align: 'end',
      });
      const roleText = kitText(scene, tx, 32, UNIT_ROLE[u], { size: 12, color: COLORS.inkSoft }).setOrigin(
        1,
        0.5,
      );
      if (roleText.width > tx - 14) roleText.setScale((tx - 14) / roleText.width);
      card.add([nameText, secText, roleText]);

      // 2) Counter hints (y = 40..57)
      const countersHolder = scene.add.container(0, 0);
      drawCounterMarks(scene, countersHolder, ui.color, u, w, v3);
      card.add(countersHolder);

      // 3) Stepper row (y = 60..104, 44 px tall)
      const stepY = 60;
      const mid = w / 2;
      const boxW = 86;
      const stepW = 54;
      const box = scene.add
        .rectangle(mid, stepY + 22, boxW, 42, 0xfbf3df, 1)
        .setRounded(8)
        .setStrokeStyle(2, 0x8a6a3b, 1);
      const valText = kitText(scene, mid, stepY + 22, arDigits(count), {
        size: 20,
        bold: true,
        color: COLORS.ink,
        align: 'center',
      }).setOrigin(0.5);
      card.add([box, valText]);
      const minusBtn = pillBtn(
        scene,
        mid - boxW / 2 - 8 - stepW,
        stepY,
        stepW,
        44,
        '−',
        count <= 1 ? 0x6f685f : 0xb8453b,
        scrolled,
        () => {
          const d = (latest().data as OrderData | undefined) ?? data;
          if (!d.ui.busy && d.count > 1) d.ui.onCount(d.count - 1);
        },
        20,
      );
      const plusBtn = pillBtn(
        scene,
        mid + boxW / 2 + 8,
        stepY,
        stepW,
        44,
        '+',
        count >= cap ? 0x6f685f : 0x3d6fa5,
        scrolled,
        () => {
          const d = (latest().data as OrderData | undefined) ?? data;
          if (!d.ui.busy && d.count < d.cap) d.ui.onCount(d.count + 1);
        },
        20,
      );
      card.add([minusBtn, plusBtn]);

      // 4) Quick presets row (y = 109..153, 44 px tall)
      const qGap = 6;
      const innerW = w - 24;
      const weights = [...presets.map(() => 1), 1.65];
      const uw = (innerW - qGap * (weights.length - 1)) / weights.reduce((a, b) => a + b, 0);
      let qx = w - 12;
      const presetBtns: {
        btn: Phaser.GameObjects.Container;
        last: boolean;
        presetVal: number | undefined;
      }[] = [];
      weights.forEach((wt, idx) => {
        const bw = Math.floor(uw * wt);
        qx -= bw;
        const last = idx === weights.length - 1;
        const presetVal = presets[idx];
        const activePreset = last ? count === can && can > 0 : count === presetVal;
        const btn = pillBtn(
          scene,
          qx,
          109,
          bw,
          44,
          last ? (can > 0 ? `الأقصى ${arDigits(can)}` : 'الأقصى') : arDigits(presetVal ?? 0),
          activePreset ? 0x1f4e63 : 0x2d748f,
          scrolled,
          () => {
            const d = (latest().data as OrderData | undefined) ?? data;
            if (d.ui.busy) return;
            if (last) {
              if (d.can > 0) d.ui.onCount(d.can);
              else d.ui.onExplain('مفيش موارد تكفي جندي واحد');
            } else if (presetVal) {
              d.ui.onCount(presetVal);
            }
          },
          12,
        );
        card.add(btn);
        presetBtns.push({ btn, last, presetVal });
        qx -= qGap;
      });

      // 5) Cost + total time (y = 155..171)
      const costContainer = costLine(scene, w - 12, 163, summary.cost, shortIds, w - 110);
      const durText = kitText(scene, 12, 163, durationText(summary.durationMs), {
        size: 13,
        bold: true,
        color: '#7a5208',
        align: 'end',
      });
      card.add([costContainer, durText]);

      // 6) Primary CTA (y = 175..219, 44 px tall)
      const disabled = ui.busy || !!blocker || summary.short.length > 0;
      const ctaFill = disabled ? 0x6f685f : 0x2d748f;
      const ctaBtn = pillBtn(
        scene,
        12,
        175,
        w - 24,
        44,
        `درّب ${arDigits(count)} ${UNIT_PLURAL[u]}`,
        ctaFill,
        scrolled,
        () => {
          const d = (latest().data as OrderData | undefined) ?? data;
          if (d.ui.busy) return;
          if (d.blocker) d.ui.onExplain(d.blocker);
          else if (d.summary.short.length)
            d.ui.onExplain(
              `ناقصك ${d.summary.short.map((s) => `${arDigits(s.need)}`).join(' و')} من الموارد الحمرا`,
            );
          else d.ui.onTrain(d.u);
        },
        15,
      );
      card.add(ctaBtn);

      parent.add(card);
      orderHandles.set(parent, {
        lastUnit: u,
        card,
        w,
        iconHolder,
        nameText,
        secText,
        roleText,
        countersHolder,
        valText,
        minusBtn,
        plusBtn,
        presetBtns,
        costContainer,
        durText,
        ctaBtn,
      });
    },
    patch: ({ scene, parent, latest }) => {
      const h = orderHandles.get(parent);
      if (!h) return false;
      const d = (latest().data as OrderData | undefined) ?? data;
      if (d.u !== h.lastUnit) {
        h.lastUnit = d.u;
        h.iconHolder.removeAll(true);
        const icon = unitIcon(scene, d.ui.color, d.u, h.w - 32, 24, 38);
        if (icon) h.iconHolder.add(icon);
        setKitText(h.nameText, UNIT_NAME[d.u]);
        setKitText(h.secText, `${arDigits(TRAIN_UNITS[d.u].seconds)} ث للجندي`);
        setKitText(h.roleText, UNIT_ROLE[d.u]);
        const tx = h.w - 60;
        h.roleText.setScale(h.roleText.width > tx - 14 ? (tx - 14) / h.roleText.width : 1);
        recycleKitTexts(scene, [h.countersHolder]);
        h.countersHolder.removeAll(true);
        drawCounterMarks(scene, h.countersHolder, d.ui.color, d.u, h.w, d.v3);
      }

      const countStr = arDigits(d.count);
      if (h.valText.text !== countStr) setKitText(h.valText, countStr);
      patchPillBtn(h.minusBtn, '−', d.count <= 1 ? 0x6f685f : 0xb8453b);
      patchPillBtn(h.plusBtn, '+', d.count >= d.cap ? 0x6f685f : 0x3d6fa5);

      for (const p of h.presetBtns) {
        const activePreset = p.last ? d.count === d.can && d.can > 0 : d.count === p.presetVal;
        const lbl = p.last
          ? d.can > 0
            ? `الأقصى ${arDigits(d.can)}`
            : 'الأقصى'
          : arDigits(p.presetVal ?? 0);
        patchPillBtn(p.btn, lbl, activePreset ? 0x1f4e63 : 0x2d748f);
      }

      if (!patchCostLine(h.costContainer, d.summary.cost, d.shortIds, h.w - 110)) {
        recycleKitTexts(scene, [h.costContainer]);
        h.costContainer.destroy();
        h.costContainer = costLine(scene, h.w - 12, 163, d.summary.cost, d.shortIds, h.w - 110);
        h.card.add(h.costContainer);
      }
      const durStr = durationText(d.summary.durationMs);
      if (h.durText.text !== durStr) setKitText(h.durText, durStr);

      const disabled = d.ui.busy || !!d.blocker || d.summary.short.length > 0;
      patchPillBtn(h.ctaBtn, `درّب ${arDigits(d.count)} ${UNIT_PLURAL[d.u]}`, disabled ? 0x6f685f : 0x2d748f);
      return true;
    },
  };
}

type TrainQueueData = { rows: TrainingEntryView[]; ui: TrainUi };
type TrainQueueHandle = {
  tick: () => void;
  rowBtns: { btn: Phaser.GameObjects.Container; label: Phaser.GameObjects.Text; id: string }[];
};
const tqHandles = new WeakMap<Phaser.GameObjects.Container, TrainQueueHandle>();

/** The running and waiting batches of this region's barracks, with countdown and cancel. */
function trainQueueRows(r: MapViewRegion, ui: TrainUi): Block {
  const rows = ui.economy.training.filter((t) => t.regionId === r.id);
  if (!rows.length) {
    return { k: 'text', text: 'طابور الثكنة فاضي حالياً.', tone: 'muted', size: 13 };
  }
  const data: TrainQueueData = { rows, ui };
  return {
    k: 'custom',
    h: rows.length * (Q_ROW_H + GAP) - GAP,
    sig: `tq:${rows.map((t) => t.id).join(',')}`,
    data,
    draw: (ctx) => {
      const { scene, parent, w, latest } = ctx;
      const right = w - 12;
      const room = w - 12 - BTN_W - 20;
      const items: {
        id: string;
        g: Phaser.GameObjects.Graphics;
        label: Phaser.GameObjects.Text;
        btn: Phaser.GameObjects.Container;
        lastLabel: string;
        lastColor: string;
        lastFillW: number;
      }[] = [];
      rows.forEach((t, i) => {
        const confirm = ui.confirmCancel === t.id;
        const row = rowFrame(scene, i * (Q_ROW_H + GAP), w, Q_ROW_H, false);
        const icon = unitIcon(scene, ui.color, t.unit, w - 28, 28, 34);
        if (icon) row.add(icon);
        const textRight = right - 38;
        const t1 = kitText(scene, textRight, 21, `${arDigits(t.count)} ${UNIT_PLURAL[t.unit]}`, {
          size: 15,
          bold: true,
        }).setOrigin(1, 0.5);
        if (t1.width > room - 38) t1.setScale((room - 38) / t1.width);
        row.add(t1);
        const g = scene.add.graphics();
        row.add(g);
        const label = kitText(scene, right, 49, '', {
          size: 13,
          bold: true,
          color: confirm ? COLORS.bad : '#7a5208',
        }).setOrigin(1, 0.5);
        row.add(label);
        const btn = rowButton(scene, {
          x: 10,
          y: (Q_ROW_H - ROW_BTN_H) / 2,
          w: BTN_W,
          color: 'red',
          label: confirm ? 'أيوه، الغيه' : 'إلغاء',
          dim: ui.busy,
          scrolled: ctx.scrolled,
          onTap: () => {
            const d = (latest().data as TrainQueueData | undefined) ?? data;
            const cur = d.rows[i] ?? t;
            if (!d.ui.busy) d.ui.onCancel(cur);
          },
        });
        row.add(btn);
        parent.add(row);
        items.push({ id: t.id, g, label, btn, lastLabel: '', lastColor: '', lastFillW: -2 });
      });

      const tick = () => {
        const d = (latest().data as TrainQueueData | undefined) ?? data;
        items.forEach((it, i) => {
          const t = d.rows[i];
          if (!t) return;
          const running = t.status === 'in_progress';
          const confirm = d.ui.confirmCancel === t.id;
          const nextColor = confirm ? COLORS.bad : '#7a5208';
          if (nextColor !== it.lastColor) {
            it.lastColor = nextColor;
            it.label.setColor(nextColor);
          }
          let nextLabel = '';
          let nextFillW = -1;
          let len = 0;
          let end = 0;
          if (confirm) {
            nextLabel = 'هيرجعلك نص التكلفة بس';
          } else if (running && t.completesAt && t.startedAt) {
            const left = t.completesAt - gameNow();
            const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, t.completesAt - t.startedAt)));
            nextLabel = `باقي ${countdown(left)}`;
            if (nextLabel !== it.lastLabel) {
              it.lastLabel = nextLabel;
              setKitText(it.label, nextLabel);
              it.label.setScale(it.label.width > room + 16 ? (room + 16) / it.label.width : 1);
              it.lastFillW = -2;
            }
            end = right - it.label.width - 8;
            len = Math.max(0, Math.min(room, end - 14));
            nextFillW = f > 0 ? Math.round(len * f) : 0;
          } else {
            nextLabel = `مستني (${arDigits(t.queuePosition ?? 1)}) · ${durationText(t.durationMs)}`;
          }
          if (nextLabel !== it.lastLabel) {
            it.lastLabel = nextLabel;
            setKitText(it.label, nextLabel);
            it.label.setScale(it.label.width > room + 16 ? (room + 16) / it.label.width : 1);
          }
          if (nextFillW !== it.lastFillW) {
            it.lastFillW = nextFillW;
            it.g.clear();
            if (nextFillW >= 0) {
              it.g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 45, len, 7, 3.5);
              if (nextFillW > 0)
                it.g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - nextFillW, 45, nextFillW, 7, 3.5);
            }
          }
        });
      };
      tqHandles.set(parent, {
        tick,
        rowBtns: items.map((it) => ({ id: it.id, btn: it.btn, label: it.label })),
      });
      everySecond(scene, parent, tick);
    },
    patch: ({ parent, latest }) => {
      const h = tqHandles.get(parent);
      if (!h) return false;
      const d = (latest().data as TrainQueueData | undefined) ?? data;
      h.tick();
      h.rowBtns.forEach((rb, i) => {
        const t = d.rows[i];
        if (!t) return;
        const confirm = d.ui.confirmCancel === t.id;
        patchRowButton(rb.btn, {
          label: confirm ? 'أيوه، الغيه' : 'إلغاء',
          dim: d.ui.busy,
        });
      });
      return true;
    },
  };
}

/** Tab 2 ("التدريب"): Zero-scroll training panel, or direct "ابني ثكنة هنا" CTA if none stands. */
export function trainBlocks(r: MapViewRegion, ui: TrainUi): Block[] {
  const level = barracksLevel(r);
  if (level < 1) {
    return noBarracksBlocks(r, ui);
  }
  if (ui.v6) return trainBlocksV6(r, ui, ui.v6);
  const unlocked = rosterUnits().filter((cand) => unitUnlocked(cand, level));
  const selected =
    ui.unit && unitUnlocked(ui.unit, level) ? ui.unit : (unlocked[0] ?? rosterUnits()[0] ?? 'levy');
  const queueRows = ui.economy.training.filter((t) => t.regionId === r.id);

  return [
    headerAndUnitStrip(r, ui, level, selected),
    selectedUnitOrderCard(r, ui, level, selected),
    {
      k: 'heading',
      text: `طابور الثكنة (${arDigits(queueRows.length)}/${arDigits(TRAIN_QUEUE_WAITING + 1)})`,
    },
    trainQueueRows(r, ui),
  ];
}

// ------------------------------------------------------------------------------------------- garrison

function garrisonCells(r: MapViewRegion, ui: TrainUi): Block {
  const have = rosterUnits().filter((u) => (r.garrison?.[u] ?? 0) > 0);
  return {
    k: 'custom',
    h: 78,
    sig: `gcells:${r.id}:${ui.faction}:${have.map((u) => `${u}${r.garrison?.[u]}`).join()}`,
    draw: ({ scene, parent, w }) => {
      const cw = Math.min(70, w / Math.max(1, have.length));
      have.forEach((u, i) => {
        const cx = w - cw / 2 - i * cw;
        const icon = unitIcon(scene, ui.color, u, cx, 26, 44);
        if (icon) parent.add(icon);
        parent.add(
          kitText(scene, cx, 56, arDigits(r.garrison?.[u] ?? 0), { size: 17, bold: true, align: 'center' }),
        );
        parent.add(
          kitText(scene, cx, 73, UNIT_PLURAL[u], { size: 12, color: COLORS.inkSoft, align: 'center' }),
        );
      });
    },
  };
}

/** Combat V6: the barracks' fighters by type, as tokens with the kingdom level (the old roster has no V6 ids). */
function garrisonCellsV6(r: MapViewRegion): Block {
  const g = (r.garrison ?? {}) as Record<string, number | undefined>;
  const have = V6_UNITS.filter((u) => (g[u] ?? 0) > 0);
  return {
    k: 'custom',
    h: 78,
    sig: `gcells6:${r.id}:${have.map((u) => `${u}${g[u]}l${levelOf(u)}`).join()}`,
    draw: ({ scene, parent, w }) => {
      const cw = Math.min(70, w / Math.max(1, have.length));
      have.forEach((u, i) => {
        const cx = w - cw / 2 - i * cw;
        const tok = drawFighterToken(scene, u, levelOf(u), { r: 20 });
        tok.setPosition(cx, 26);
        parent.add(tok);
        parent.add(kitText(scene, cx, 56, arDigits(g[u] ?? 0), { size: 17, bold: true, align: 'center' }));
        parent.add(
          kitText(scene, cx, 73, V6_UNIT_NAMES[u].pluralAr, {
            size: 12,
            color: COLORS.inkSoft,
            align: 'center',
          }),
        );
      });
    },
  };
}

/**
 * Region forces card: all stationed soldiers in this region belong directly to its forces and can move to
 * any connected owned region or march to attack (no reserve split).
 */
export function garrisonBlocks(_map: SeasonMapView, r: MapViewRegion, ui: TrainUi): Block[] {
  if (isCombatV6()) {
    const g = (r.garrison ?? {}) as Record<string, number | undefined>;
    const n = V6_UNITS.reduce((sum, u) => sum + (g[u] ?? 0), 0);
    return [
      {
        k: 'card',
        title: 'قوات الإقليم',
        children: n
          ? [
              garrisonCellsV6(r),
              {
                k: 'text',
                text: `${arDigits(n)} من ${arDigits(FORMATION_V6.garrisonMax)} جندي`,
                tone: 'ink',
                size: 14,
              },
              ...(n > FORMATION_V6.maxFighters
                ? [
                    {
                      k: 'text' as const,
                      text: `${arDigits(FORMATION_V6.maxFighters)} بيقاتلوا والباقي احتياط`,
                      tone: 'muted' as const,
                      size: 14,
                    },
                  ]
                : []),
            ]
          : [{ k: 'text', text: 'مفيش جنود في الإقليم ده لسه.', tone: 'muted' }],
      },
    ];
  }
  const total = countTotal(r.garrison ?? {});
  const children: Block[] = total
    ? [
        garrisonCells(r, ui),
        { k: 'text', text: `${arDigits(total)} جندي جاهزين في الإقليم`, tone: 'ink', size: 14 },
      ]
    : [{ k: 'text', text: 'مفيش جنود في الإقليم ده لسه.', tone: 'muted' }];
  const fort = r.slots?.find((s) => s.building === 'fort')?.level ?? 0;
  const guard = withHomeGuard(r.garrison ?? {}, fort).militia;
  if (guard > 0)
    children.push({
      k: 'text',
      text: `حرس: ${arDigits(guard)} حشد مجاني بيدافع لو الإقليم فاضي أو القوات صغيرة`,
      tone: 'muted',
      size: 14,
    });
  return [{ k: 'card', title: 'قوات الإقليم', children }];
}
