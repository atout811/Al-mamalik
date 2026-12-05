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
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { isCombatV3, rosterUnits } from '../rules.ts';
import { CATAPULT_W, catapultIconKey, ensureCatapultArt } from '../ui/catapultArt.ts';
import { CAVALRY_W, cavalryIconKey, ensureCavalryArt } from '../ui/cavalryArt.ts';
import { COLORS, Patch, WORLD, kitText, setKitText } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { UNIT_DEFS, buildingTexture, unitTexture, type Faction, type TsUnit } from '../ui/tsAssets.ts';
import { offText, ringOptions, shortTime } from './buildRing.ts';
import { ROW_BTN_H, costLine, everySecond, rowButton } from './buildUi.ts';
import { countdown, durationText, slotAction, slotEntry } from './economyView.ts';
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
  otherBarracks?: { regionId: string; name: string } | null;
  onGoOtherBarracks?: (regionId: string) => void;
};

const SPRITE: Record<SimUnit, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'lancer',
  archer: 'archer',
  healer: 'monk',
  catapult: 'pawn',
  cavalry: 'lancer',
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

/** The idle pose of a pack unit, cropped to its middle so the figure fills a `size` px box. */
function unitIcon(scene: Phaser.Scene, faction: Faction, u: SimUnit, x: number, y: number, size: number) {
  if (u === 'catapult') {
    ensureCatapultArt(scene, faction);
    return scene.add.image(x, y + size * 0.1, catapultIconKey(faction)).setScale(size / CATAPULT_W);
  }
  if (u === 'cavalry') {
    ensureCavalryArt(scene, faction);
    return scene.add.image(x, y + size * 0.08, cavalryIconKey(faction)).setScale(size / CAVALRY_W);
  }
  const sprite = SPRITE[u];
  const key = unitTexture(faction, sprite, 'idle' as never);
  if (!scene.textures.exists(key)) return null;
  const f: number = UNIT_DEFS[sprite].frame;
  const crop = f * 0.5;
  const img = scene.add.image(x, y, key, 0);
  img.setCrop(f * 0.25, f * 0.28, crop, crop);
  img.setScale(size / crop);
  return img;
}

function rowFrame(scene: Phaser.Scene, y: number, w: number, h: number, warm: boolean) {
  const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
  if (warm) {
    row.add(scene.add.rectangle(4, 4, w - 8, h - 8, 0xffd54a, 0.22).setOrigin(0, 0));
    const g = scene.add.graphics();
    g.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(3, 3, w - 6, h - 6, 8);
    row.add(g);
  }
  return row;
}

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
  const zone = scene.add.zone(0, 0, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', () => c.setAlpha(0.8));
  zone.on('pointerout', () => c.setAlpha(1));
  zone.on('pointerup', () => {
    c.setAlpha(1);
    if (!scrolled()) onTap();
  });
  c.add([bg, t, zone]);
  return c;
}

// ------------------------------------------------------------------------------------------- no barracks

function noBarracksBlocks(r: MapViewRegion, ui: TrainUi): Block[] {
  const queued = ui.economy.queue.find(
    (q) => q.regionId === r.id && q.target === 'slot' && q.building === 'barracks',
  );
  if (queued) {
    const confirm = ui.confirmBuildCancel === queued.id;
    return [
      {
        k: 'custom',
        h: 112,
        sig: `bqueue:${queued.id}:${queued.status}:${queued.completesAt}:${confirm}:${ui.busy}`,
        draw: ({ scene, parent, w, scrolled }) => {
          const card = rowFrame(scene, 0, w, 112, true);
          const tex = buildingTexture(ui.faction, 'barracks');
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
          everySecond(scene, label, () => {
            g.clear();
            if (confirm) setKitText(label, 'دوس تاني للتأكيد (نص التكلفة)');
            else if (queued.status === 'in_progress' && queued.completesAt && queued.startedAt) {
              const left = queued.completesAt - gameNow();
              const f = Math.min(
                1,
                Math.max(0, 1 - left / Math.max(1, queued.completesAt - queued.startedAt)),
              );
              setKitText(label, `باقي ${countdown(left)}`);
              const len = Math.max(20, right - 24);
              g.fillStyle(0x3a2210, 0.2).fillRoundedRect(right - len, 68, len, 8, 4);
              if (f > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(right - len * f, 68, len * f, 8, 4);
            } else {
              setKitText(label, `مستنية في الطابور (${arDigits(queued.queuePosition ?? 1)})`);
            }
          });
          if (ui.onCancelBuild) {
            card.add(
              pillBtn(
                scene,
                12,
                58,
                108,
                44,
                confirm ? 'أكيد، الغيها' : 'إلغاء البناء',
                0x8a2a20,
                scrolled,
                () => {
                  if (!ui.busy) ui.onCancelBuild?.(queued);
                },
              ),
            );
          }
          parent.add(card);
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

    return [
      {
        k: 'custom',
        h: 196,
        sig: `nobarracks:${r.id}:${emptyPos}:${act.ok ? short.map((s) => s.id).join() : act.reason}:${ui.busy}:${ui.faction}`,
        draw: ({ scene, parent, w, scrolled }) => {
          const card = rowFrame(scene, 0, w, 196, false);
          const tex = buildingTexture(ui.faction, 'barracks');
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

          if (act.ok) {
            const shortSet = new Set(short.map((s) => s.id));
            card.add(costLine(scene, w - 14, 108, act.cost, shortSet, w - 110));
            card.add(
              kitText(scene, 14, 108, shortTime(dur), {
                size: 13,
                bold: true,
                color: '#7a5208',
              }).setOrigin(0, 0.5),
            );
          } else {
            card.add(
              kitText(scene, w - 14, 108, blockedReason ?? 'مش متاح دلوقتي', {
                size: 13,
                bold: true,
                color: COLORS.bad,
              }).setOrigin(1, 0.5),
            );
          }

          card.add(
            rowButton(scene, {
              x: 12,
              y: 134,
              w: w - 24,
              label: act.ok ? `ابني ثكنة هنا (${shortTime(dur)})` : 'ابني ثكنة هنا',
              dim: ui.busy || !!blockedReason,
              scrolled,
              onTap: () => {
                if (ui.busy) return;
                if (blockedReason) ui.onExplain(blockedReason);
                else ui.onBuildBarracks?.(emptyPos);
              },
            }),
          );
          parent.add(card);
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
  const sig = `ustrip:${r.id}:${level}:${selected}:${ui.faction}:${units.length}:${qEntry?.status ?? ''}:${upOpt?.blocked ?? ''}:${upOpt?.short?.length ?? 0}:${ui.busy}`;
  return {
    k: 'custom',
    h,
    sig,
    draw: ({ scene, parent, w, scrolled }) => {
      // Top header bar (0..44)
      parent.add(
        kitText(scene, w, 22, `ثكنة م ${arDigits(level)} · الدفعة لحد ${arDigits(cap)}`, {
          size: 14,
          bold: true,
          color: COLORS.ink,
        }).setOrigin(1, 0.5),
      );
      if (qEntry) {
        parent.add(
          kitText(scene, 0, 22, 'بتترقّى…', { size: 13, bold: true, color: '#7a5208' }).setOrigin(0, 0.5),
        );
      } else if (upOpt) {
        const off = ui.busy || !!upOpt.blocked || !!upOpt.short?.length;
        const lbl = upOpt.durationMs ? `رقّي (${shortTime(upOpt.durationMs)})` : 'رقّي';
        parent.add(
          pillBtn(
            scene,
            0,
            0,
            106,
            44,
            lbl,
            off ? 0x6f685f : 0x2d748f,
            scrolled,
            () => {
              if (ui.busy) return;
              const reason = offText(upOpt);
              if (reason) ui.onExplain(reason);
              else if (barracksSlot >= 0) ui.onUpgradeBarracks?.(barracksSlot);
            },
            12,
          ),
        );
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

        const icon = unitIcon(scene, ui.faction, u, rect.w / 2, compact ? 15 : 24, compact ? 22 : 38);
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
            size: 10,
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
          if (scrolled() || ui.busy) return;
          if (!open) ui.onExplain(unitLockedText(u));
          else ui.onPick(u);
        });
        tile.add(hit);
        parent.add(tile);
      });
    },
  };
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
  const v3 = isCombatV3();
  const h = 222;

  return {
    k: 'custom',
    h,
    sig: `uorder:${r.id}:${level}:${u}:${count}:${can}:${blocker ?? ''}:${summary.durationMs}:${[...shortIds].join()}:${ui.busy}:${ui.faction}:${v3}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const card = rowFrame(scene, 0, w, h, false);

      // 1) Unit identity (y = 6..41)
      const icon = unitIcon(scene, ui.faction, u, w - 32, 24, 38);
      if (icon) card.add(icon);
      const tx = w - 60;
      card.add(kitText(scene, tx, 14, UNIT_NAME[u], { size: 16, bold: true }).setOrigin(1, 0.5));
      card.add(
        kitText(scene, 12, 14, `${arDigits(def.seconds)} ث للجندي`, {
          size: 12,
          bold: true,
          color: COLORS.inkSoft,
        }).setOrigin(0, 0.5),
      );
      const role = kitText(scene, tx, 32, UNIT_ROLE[u], { size: 12, color: COLORS.inkSoft }).setOrigin(
        1,
        0.5,
      );
      if (role.width > tx - 14) role.setScale((tx - 14) / role.width);
      card.add(role);

      // 2) Counter hints (y = 40..57)
      const { beats, beatenBy } = countersOf(u, v3);
      if (beats.length || beatenBy.length) {
        let cx = w - 14;
        const drawMark = (label: string, others: readonly SimUnit[], good: boolean) => {
          const t = kitText(scene, cx, 48, label, {
            size: 12,
            bold: true,
            color: good ? COLORS.good : COLORS.bad,
          }).setOrigin(1, 0.5);
          card.add(t);
          cx -= t.width + 5;
          for (const other of others) {
            const mi = unitIcon(scene, ui.faction, other, cx - 10, 48, 18);
            if (mi) card.add(mi);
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
        card.add(kitText(scene, w - 14, 48, hint, { size: 12, color: COLORS.inkSoft }).setOrigin(1, 0.5));
      }

      // 3) Stepper row (y = 60..104, 44 px tall)
      const stepY = 60;
      const mid = w / 2;
      const boxW = 86;
      const stepW = 54;
      const box = scene.add
        .rectangle(mid, stepY + 22, boxW, 42, 0xfbf3df, 1)
        .setRounded(8)
        .setStrokeStyle(2, 0x8a6a3b, 1);
      const val = kitText(scene, mid, stepY + 22, arDigits(count), {
        size: 20,
        bold: true,
        color: COLORS.ink,
        align: 'center',
      }).setOrigin(0.5);
      card.add([box, val]);
      card.add(
        pillBtn(
          scene,
          mid - boxW / 2 - 8 - stepW,
          stepY,
          stepW,
          44,
          '−',
          count <= 1 ? 0x6f685f : 0xb8453b,
          scrolled,
          () => {
            if (!ui.busy && count > 1) ui.onCount(count - 1);
          },
          20,
        ),
      );
      card.add(
        pillBtn(
          scene,
          mid + boxW / 2 + 8,
          stepY,
          stepW,
          44,
          '+',
          count >= cap ? 0x6f685f : 0x3d6fa5,
          scrolled,
          () => {
            if (!ui.busy && count < cap) ui.onCount(count + 1);
          },
          20,
        ),
      );

      // 4) Quick presets row (y = 109..153, 44 px tall)
      const qGap = 6;
      const innerW = w - 24;
      const weights = [...presets.map(() => 1), 1.65];
      const uw = (innerW - qGap * (weights.length - 1)) / weights.reduce((a, b) => a + b, 0);
      let qx = w - 12;
      weights.forEach((wt, idx) => {
        const bw = Math.floor(uw * wt);
        qx -= bw;
        const last = idx === weights.length - 1;
        const presetVal = presets[idx];
        const activePreset = last ? count === can && can > 0 : count === presetVal;
        card.add(
          pillBtn(
            scene,
            qx,
            109,
            bw,
            44,
            last ? (can > 0 ? `الأقصى ${arDigits(can)}` : 'الأقصى') : arDigits(presetVal ?? 0),
            activePreset ? 0x1f4e63 : 0x2d748f,
            scrolled,
            () => {
              if (ui.busy) return;
              if (last) {
                if (can > 0) ui.onCount(can);
                else ui.onExplain('مفيش موارد تكفي جندي واحد');
              } else if (presetVal) {
                ui.onCount(presetVal);
              }
            },
            12,
          ),
        );
        qx -= qGap;
      });

      // 5) Cost + total time (y = 155..171)
      card.add(costLine(scene, w - 12, 163, summary.cost, shortIds, w - 110));
      card.add(
        kitText(scene, 12, 163, durationText(summary.durationMs), {
          size: 13,
          bold: true,
          color: '#7a5208',
        }).setOrigin(0, 0.5),
      );

      // 6) Primary CTA (y = 175..219, 44 px tall)
      const disabled = ui.busy || !!blocker || summary.short.length > 0;
      const ctaFill = disabled ? 0x6f685f : 0x2d748f;
      card.add(
        pillBtn(
          scene,
          12,
          175,
          w - 24,
          44,
          `درّب ${arDigits(count)} ${UNIT_PLURAL[u]}`,
          ctaFill,
          scrolled,
          () => {
            if (ui.busy) return;
            if (blocker) ui.onExplain(blocker);
            else if (summary.short.length)
              ui.onExplain(
                `ناقصك ${summary.short.map((s) => `${arDigits(s.need)}`).join(' و')} من الموارد الحمرا`,
              );
            else ui.onTrain(u);
          },
          15,
        ),
      );

      parent.add(card);
    },
  };
}

/** The running and waiting batches of this region's barracks, with countdown and cancel. */
function trainQueueRows(r: MapViewRegion, ui: TrainUi): Block {
  const rows = ui.economy.training.filter((t) => t.regionId === r.id);
  if (!rows.length) {
    return { k: 'text', text: 'طابور الثكنة فاضي حالياً.', tone: 'muted', size: 13 };
  }
  return {
    k: 'custom',
    h: rows.length * (Q_ROW_H + GAP) - GAP,
    sig: `tq:${ui.busy}:${ui.confirmCancel}:${rows.map((t) => `${t.id}:${t.status}:${t.completesAt}:${t.queuePosition}`).join()}`,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      rows.forEach((t, i) => {
        const running = t.status === 'in_progress';
        const confirm = ui.confirmCancel === t.id;
        const row = rowFrame(scene, i * (Q_ROW_H + GAP), w, Q_ROW_H, false);
        const right = w - 12;
        const room = w - 12 - BTN_W - 20;
        const icon = unitIcon(scene, ui.faction, t.unit, w - 28, 28, 34);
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
        everySecond(scene, label, () => {
          g.clear();
          if (confirm) setKitText(label, 'هيرجعلك نص التكلفة بس');
          else if (running && t.completesAt && t.startedAt) {
            const left = t.completesAt - gameNow();
            const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, t.completesAt - t.startedAt)));
            setKitText(label, `باقي ${countdown(left)}`);
            const end = right - label.width - 8;
            const len = Math.max(0, Math.min(room, end - 14));
            g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 45, len, 7, 3.5);
            if (f > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - len * f, 45, len * f, 7, 3.5);
          } else {
            setKitText(label, `مستني (${arDigits(t.queuePosition ?? 1)}) · ${durationText(t.durationMs)}`);
          }
          if (label.width > room + 16) label.setScale((room + 16) / label.width);
        });
        row.add(
          rowButton(scene, {
            x: 10,
            y: (Q_ROW_H - ROW_BTN_H) / 2,
            w: BTN_W,
            color: 'red',
            label: confirm ? 'أيوه، الغيه' : 'إلغاء',
            dim: ui.busy,
            scrolled: ctx.scrolled,
            onTap: () => {
              if (!ui.busy) ui.onCancel(t);
            },
          }),
        );
        parent.add(row);
      });
    },
  };
}

/** Tab 2 ("التدريب"): Zero-scroll training panel, or direct "ابني ثكنة هنا" CTA if none stands. */
export function trainBlocks(r: MapViewRegion, ui: TrainUi): Block[] {
  const level = barracksLevel(r);
  if (level < 1) {
    return noBarracksBlocks(r, ui);
  }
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
        const icon = unitIcon(scene, ui.faction, u, cx, 26, 44);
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

/**
 * The reserve card: soldiers waiting in this region (a finished batch joins an army standing here, or founds
 * one; with no army to join and three armies already, it waits). Moving, splitting and merging happen on the
 * army banners on the map.
 */
export function garrisonBlocks(map: SeasonMapView, r: MapViewRegion, ui: TrainUi): Block[] {
  const total = countTotal(r.garrison ?? {});
  const standing = map.armies.filter((a) => a.mine && a.status === 'idle' && a.regionId === r.id);
  const children: Block[] = total
    ? [
        garrisonCells(r, ui),
        { k: 'text', text: `${arDigits(total)} جندي احتياطي منتظرين هنا`, tone: 'muted', size: 14 },
      ]
    : [{ k: 'text', text: 'مفيش جنود احتياطي هنا.', tone: 'muted' }];
  for (const a of standing) {
    const n = countTotal(a.units ?? {});
    children.push({
      k: 'text',
      text: `${a.name ?? 'جيش'} واقف هنا: ${arDigits(n)} جندي`,
      tone: 'ink',
      size: 14,
    });
  }
  const fort = r.slots?.find((s) => s.building === 'fort')?.level ?? 0;
  const guard = withHomeGuard(r.garrison ?? {}, fort).militia;
  if (guard > 0)
    children.push({
      k: 'text',
      text: `حرس: ${arDigits(guard)} حشد مجاني بيدافع لو الإقليم من غير جيش أو الجيش صغير`,
      tone: 'muted',
      size: 14,
    });
  return [{ k: 'card', title: total ? 'الاحتياط' : 'الجيوش هنا', children }];
}
