/**
 * The army part of your own region's card (step 7): the train panel (five unit cards, a quantity stepper, the
 * barracks queue with countdowns and cancel), the garrison by unit type, and the "move troops" flow to a
 * neighbouring own region. Rows are drawn with the kit (Card row on paper, Big Blue/Red Button at half scale);
 * every tap answers at once (pressed frame, then a toast or a changed row).
 */
import type Phaser from 'phaser';
import {
  TRAIN_QUEUE_WAITING,
  TRAIN_UNITS,
  maxBatch,
  withHomeGuard,
  trainCost,
  unitUnlocked,
  type KingdomEconomyView,
  type MapViewRegion,
  type SeasonMapView,
  type SimCounts,
  type SimUnit,
  type TrainingEntryView,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { rosterUnits } from '../rules.ts';
import { COLORS, Patch, kitText, setKitText } from '../ui/kit/index.ts';
import { CATAPULT_W, catapultIconKey, ensureCatapultArt } from '../ui/catapultArt.ts';
import { UNIT_DEFS, unitTexture, type Faction, type TsUnit } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { costLine, everySecond, ROW_BTN_H, rowButton } from './buildUi.ts';
import { countdown, durationText, shortOf } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import {
  affordableCount,
  barracksLevel,
  counterOf,
  moveDurationText,
  ownNeighbours,
  trainBlocker,
  trainSummary,
  UNIT_NAME,
  UNIT_PLURAL,
  UNIT_ROLE,
  unitLockedText,
  countTotal,
} from './trainView.ts';

export type TrainUi = {
  economy: KingdomEconomyView;
  faction: Faction;
  now: number;
  busy: boolean;
  /** Unit card selected for a batch, and how many. */
  unit: SimUnit | null;
  count: number;
  /** A running batch waiting for a second tap to cancel (only half comes back). */
  confirmCancel: string | null;
  move: { open: boolean; to: string | null; counts: SimCounts };
  onPick: (u: SimUnit) => void;
  onCount: (n: number) => void;
  onTrain: () => void;
  onCancel: (t: TrainingEntryView) => void;
  onMoveOpen: (open: boolean) => void;
  onMoveTo: (regionId: string) => void;
  onMoveCount: (u: SimUnit, n: number) => void;
  onMove: () => void;
  /** Explain an action that is off (a toast). */
  onExplain: (text: string) => void;
  /** Open the region's formation editor (step 8). */
  onFormation?: () => void;
};

const SPRITE: Record<SimUnit, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'lancer',
  archer: 'archer',
  healer: 'monk',
  catapult: 'pawn', // placeholder: Combat V2 catapult art is UI work
};
const CARD_H = 108;
const GAP = 8;
const Q_ROW_H = 76;
const DEST_H = 56;
const BTN_W = 112;

/** The idle pose of a pack unit, cropped to its middle so the figure fills a `size` px box. */
function unitIcon(scene: Phaser.Scene, faction: Faction, u: SimUnit, x: number, y: number, size: number) {
  if (u === 'catapult') {
    // Combat V2: drawn in code (the pack has no siege engine); fits the same box as a unit's face.
    ensureCatapultArt(scene, faction);
    return scene.add.image(x, y + size * 0.1, catapultIconKey(faction)).setScale(size / CATAPULT_W);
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
    row.add(scene.add.rectangle(6, 6, w - 12, h - 12, 0xffd54a, 0.2).setOrigin(0, 0));
    const g = scene.add.graphics();
    g.lineStyle(3, 0xc99a2e, 1).strokeRoundedRect(3, 3, w - 6, h - 6, 8);
    row.add(g);
  }
  return row;
}

// ------------------------------------------------------------------------------------------- unit cards

function unitCards(r: MapViewRegion, ui: TrainUi, level: number): Block {
  const sig = `ucards:${r.id}:${level}:${ui.unit}:${ui.faction}:${rosterUnits()
    .map((u) => {
      const s = shortOf(ui.economy, trainCost(u, 1), ui.now);
      return s.map((x) => x.id).join('');
    })
    .join('|')}`;
  return {
    k: 'custom',
    h: rosterUnits().length * (CARD_H + GAP) - GAP,
    sig,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      rosterUnits().forEach((u, i) => {
        const def = TRAIN_UNITS[u];
        const open = unitUnlocked(u, level);
        const row = rowFrame(scene, i * (CARD_H + GAP), w, CARD_H, ui.unit === u);
        if (!open) row.setAlpha(0.6);
        const icon = unitIcon(scene, ui.faction, u, w - 36, 46, 60);
        if (icon) row.add(icon);
        const tx = w - 76;
        const room = tx - 14;
        row.add(kitText(scene, tx, 22, UNIT_NAME[u], { size: 17, bold: true }).setOrigin(1, 0.5));
        row.add(
          kitText(scene, 14, 22, `${arDigits(def.seconds)} ث للجندي`, {
            size: 14,
            bold: true,
            color: COLORS.ink,
          }).setOrigin(0, 0.5),
        );
        const role = kitText(scene, tx, 44, UNIT_ROLE[u], { size: 14, color: COLORS.ink }).setOrigin(1, 0.5);
        if (role.width > room) role.setScale(room / role.width);
        row.add(role);
        // Beats / beaten by, with the pack figure of the other unit as a mini icon.
        const { beats, beatenBy } = counterOf(u);
        let x = tx;
        const mark = (label: string, other: SimUnit, good: boolean) => {
          const t = kitText(scene, x, 68, label, {
            size: 14,
            bold: true,
            color: good ? COLORS.good : COLORS.bad,
          }).setOrigin(1, 0.5);
          row.add(t);
          x -= t.width + 8;
          const mi = unitIcon(scene, ui.faction, other, x - 13, 68, 26);
          if (mi) row.add(mi);
          x -= 26 + 14;
        };
        if (beats) mark('بيغلب', beats, true);
        if (beatenBy) mark('بيخسر قدام', beatenBy, false);
        if (open) {
          const short = new Set(shortOf(ui.economy, trainCost(u, 1), ui.now).map((s) => s.id));
          row.add(costLine(scene, w - 14, 91, def.cost, short, w - 28));
        } else {
          row.add(
            kitText(scene, w - 14, 91, unitLockedText(u), {
              size: 14,
              bold: true,
              color: COLORS.bad,
            }).setOrigin(1, 0.5),
          );
        }
        // The whole card is the button.
        const hit = scene.add.zone(0, 0, w, CARD_H).setOrigin(0, 0).setInteractive();
        hit.on('pointerup', () => {
          if (ctx.scrolled() || ui.busy) return;
          if (!open) ui.onExplain(unitLockedText(u));
          else ui.onPick(u);
        });
        row.add(hit);
        parent.add(row);
      });
    },
  };
}

/** 5 / 10 / 20 / max as four small buttons that always fit the sheet (the max one is wider). */
function quickPick(ui: TrainUi, cap: number, can: number): Block {
  const sizes = [5, 10, 20].filter((n) => n <= cap);
  return {
    k: 'custom',
    h: ROW_BTN_H,
    sig: `qpick:${cap}:${can}:${ui.busy}`,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      const gap = 8;
      const weights = [...sizes.map(() => 1), 1.9];
      const unit = (w - gap * (weights.length - 1)) / weights.reduce((a, b) => a + b, 0);
      let x = w;
      weights.forEach((wt, i) => {
        const bw = unit * wt;
        x -= bw;
        const last = i === weights.length - 1;
        const n = sizes[i];
        parent.add(
          rowButton(scene, {
            x,
            y: 0,
            w: bw,
            label: last ? (can > 0 ? `الأقصى ${arDigits(can)}` : 'الأقصى') : arDigits(n ?? 0),
            dim: ui.busy,
            scrolled: ctx.scrolled,
            onTap: () => {
              if (ui.busy) return;
              if (last) {
                if (can > 0) ui.onCount(can);
                else ui.onExplain('مفيش موارد تكفي جندي واحد');
              } else if (n) ui.onCount(n);
            },
          }),
        );
        x -= gap;
      });
    },
  };
}

/** Cost and time of the chosen batch as one line of icons. */
function batchSummary(ui: TrainUi, level: number, unit: SimUnit): Block {
  const s = trainSummary(ui.economy, level, unit, ui.count, ui.now);
  return {
    k: 'custom',
    h: 40,
    sig: `bsum:${unit}:${ui.count}:${level}:${s.short.map((x) => x.id).join('')}`,
    draw: ({ scene, parent, w }) => {
      const short = new Set(s.short.map((x) => x.id));
      parent.add(costLine(scene, w - 4, 20, s.cost, short, w - 110));
      parent.add(
        kitText(scene, 4, 20, durationText(s.durationMs), {
          size: 14,
          bold: true,
          color: '#7a5208',
        }).setOrigin(0, 0.5),
      );
    },
  };
}

/** The running and waiting batches of this region's barracks, with countdown and cancel. */
function trainQueueRows(r: MapViewRegion, ui: TrainUi): Block {
  const rows = ui.economy.training.filter((t) => t.regionId === r.id);
  if (!rows.length)
    return { k: 'text', text: 'مفيش تدريب شغال. اختار وحدة من فوق.', tone: 'muted', size: 14 };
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
        const right = w - 14;
        const room = w - 14 - BTN_W - 24;
        const icon = unitIcon(scene, ui.faction, t.unit, w - 30, 30, 36);
        if (icon) row.add(icon);
        const textRight = right - 40;
        const t1 = kitText(scene, textRight, 22, `${arDigits(t.count)} ${UNIT_PLURAL[t.unit]}`, {
          size: 16,
          bold: true,
        }).setOrigin(1, 0.5);
        if (t1.width > room - 40) t1.setScale((room - 40) / t1.width);
        row.add(t1);
        const g = scene.add.graphics();
        row.add(g);
        const label = kitText(scene, right, 58, '', {
          size: 14,
          bold: true,
          color: confirm ? COLORS.bad : '#7a5208',
        }).setOrigin(1, 0.5);
        row.add(label);
        everySecond(scene, label, () => {
          g.clear();
          if (confirm) setKitText(label, 'لو لغيته هيرجعلك نص التكلفة بس');
          else if (running && t.completesAt && t.startedAt) {
            const left = t.completesAt - gameNow();
            const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, t.completesAt - t.startedAt)));
            setKitText(label, `باقي ${countdown(left)}`);
            const end = right - label.width - 10;
            const len = Math.max(0, Math.min(room, end - 14));
            g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 54, len, 8, 4);
            if (f > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - len * f, 54, len * f, 8, 4);
          } else
            setKitText(label, `مستني (${arDigits(t.queuePosition ?? 1)})، ${durationText(t.durationMs)}`);
          if (label.width > room + 20) label.setScale((room + 20) / label.width);
        });
        row.add(
          rowButton(scene, {
            x: 10,
            y: (Q_ROW_H - ROW_BTN_H) / 2 - 8,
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

/** The train panel for a region with a finished barracks; a hint where there is none. */
export function trainBlocks(r: MapViewRegion, ui: TrainUi): Block[] {
  const level = barracksLevel(r);
  if (level < 1) {
    return [
      { k: 'heading', text: 'التدريب' },
      {
        k: 'text',
        text: 'ابني ثكنة في خانة فاضية عشان تدرّب جنود هنا. الثكنة بتكبّر الدفعة وبتفتح وحدات جديدة.',
        tone: 'muted',
        size: 14,
      },
    ];
  }
  const blocks: Block[] = [
    { k: 'heading', text: 'التدريب' },
    {
      k: 'chips',
      items: [
        { label: `ثكنة مستوى ${arDigits(level)}` },
        { label: `الدفعة لحد ${arDigits(maxBatch(level))}` },
        { label: `طابور ${arDigits(TRAIN_QUEUE_WAITING + 1)} دفعات` },
      ],
    },
    unitCards(r, ui, level),
  ];
  const u = ui.unit;
  if (u && unitUnlocked(u, level)) {
    const cap = maxBatch(level);
    const can = affordableCount(ui.economy, level, u, ui.now);
    const blocker = trainBlocker(ui.economy, r, u, ui.count);
    const short = trainSummary(ui.economy, level, u, ui.count, ui.now).short;
    blocks.push(
      { k: 'heading', text: `درّب ${UNIT_PLURAL[u]}` },
      {
        k: 'stepper',
        label: `العدد (لحد ${arDigits(cap)})`,
        value: ui.count,
        min: 1,
        max: cap,
        onChange: ui.onCount,
      },
      quickPick(ui, cap, can),
      batchSummary(ui, level, u),
      {
        k: 'button',
        label: `درّب ${arDigits(ui.count)} ${UNIT_PLURAL[u]}`,
        color: blocker || short.length ? 'grey' : 'blue',
        onTap: () => {
          if (ui.busy) return;
          if (blocker) ui.onExplain(blocker);
          else if (short.length)
            ui.onExplain(`ناقصك ${short.map((s) => `${arDigits(s.need)}`).join(' و')} من الموارد الحمرا`);
          else ui.onTrain();
        },
      },
    );
  }
  blocks.push({ k: 'heading', text: 'طابور الثكنة' }, trainQueueRows(r, ui));
  return blocks;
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

function destRows(ui: TrainUi, options: { id: string; name: string }[]): Block {
  return {
    k: 'custom',
    h: options.length * (DEST_H + GAP) - GAP,
    sig: `dest:${ui.move.to}:${options.map((o) => o.id).join()}`,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      options.forEach((o, i) => {
        const on = ui.move.to === o.id;
        const row = rowFrame(scene, i * (DEST_H + GAP), w, DEST_H, on);
        row.add(kitText(scene, w - 16, DEST_H / 2, o.name, { size: 17, bold: true }).setOrigin(1, 0.5));
        if (on)
          row.add(
            kitText(scene, 16, DEST_H / 2, 'المقصد', { size: 14, bold: true, color: COLORS.good }).setOrigin(
              0,
              0.5,
            ),
          );
        const hit = scene.add.zone(0, 0, w, DEST_H).setOrigin(0, 0).setInteractive();
        hit.on('pointerup', () => {
          if (!ctx.scrolled() && !ui.busy) ui.onMoveTo(o.id);
        });
        row.add(hit);
        parent.add(row);
      });
    },
  };
}

/** The garrison card: troops by type, troops on the road, and the move-troops flow. */
export function garrisonBlocks(map: SeasonMapView, r: MapViewRegion, ui: TrainUi): Block[] {
  const total = countTotal(r.garrison ?? {});
  const name = (id: string) => map.regions.find((x) => x.id === id)?.name ?? 'إقليم';
  const children: Block[] = total
    ? [
        garrisonCells(r, ui),
        { k: 'text', text: `${arDigits(total)} جندي في الحامية`, tone: 'muted', size: 14 },
      ]
    : [{ k: 'text', text: 'مفيش جنود هنا لسه.', tone: 'muted' }];
  const fort = r.slots?.find((s) => s.building === 'fort')?.level ?? 0;
  const guard = withHomeGuard(r.garrison ?? {}, fort).militia;
  if (guard > 0)
    children.push({
      k: 'text',
      text: `حرس: ${arDigits(guard)} حشد مجاني بيدافع لو الحامية فاضية أو صغيرة`,
      tone: 'muted',
      size: 14,
    });
  const blocks: Block[] = [{ k: 'card', title: 'الحامية', children }];
  for (const m of ui.economy.moves) {
    if (m.fromRegionId !== r.id && m.toRegionId !== r.id) continue;
    const n = countTotal(m.units);
    const left = durationText(Math.max(60_000, m.arrivesAt - ui.now));
    blocks.push({
      k: 'text',
      text:
        m.toRegionId === r.id
          ? `${arDigits(n)} جندي جايين من ${name(m.fromRegionId)}، يوصلوا بعد ${left}`
          : `${arDigits(n)} جندي ماشيين لـ ${name(m.toRegionId)}، يوصلوا بعد ${left}`,
      tone: 'gold',
      size: 14,
    });
  }
  if (total === 0) return blocks;
  const dests = ownNeighbours(map, r.id);
  if (!dests.length) {
    blocks.push({
      k: 'text',
      text: 'مفيش إقليم من أقاليمك على طريق قريب من هنا، فمفيش نقل.',
      tone: 'muted',
      size: 14,
    });
    return blocks;
  }
  if (!ui.move.open) {
    blocks.push({
      k: 'button',
      label: 'انقل جنود',
      color: 'blue',
      onTap: () => !ui.busy && ui.onMoveOpen(true),
    });
    return blocks;
  }
  blocks.push({ k: 'heading', text: 'انقل جنود لـ…' }, destRows(ui, dests));
  const chosen = ui.move.to;
  if (chosen) {
    for (const u of rosterUnits()) {
      const have = r.garrison?.[u] ?? 0;
      if (have < 1) continue;
      blocks.push({
        k: 'stepper',
        label: `${UNIT_PLURAL[u]} (عندك ${arDigits(have)})`,
        value: ui.move.counts[u] ?? 0,
        min: 0,
        max: have,
        onChange: (n) => ui.onMoveCount(u, n),
      });
    }
    const moving = countTotal(ui.move.counts);
    blocks.push(
      {
        k: 'text',
        text: `الطريق بياخد ${moveDurationText()}. الجنود مش في أي حامية وهما ماشيين.`,
        tone: 'muted',
        size: 14,
      },
      {
        k: 'buttons',
        items: [
          { label: 'إلغاء', color: 'grey', onTap: () => ui.onMoveOpen(false) },
          {
            label: moving ? `انقل ${arDigits(moving)} جندي` : 'اختار العدد',
            color: moving ? 'blue' : 'grey',
            onTap: () => {
              if (ui.busy) return;
              if (moving) ui.onMove();
              else ui.onExplain('اختار عدد الجنود اللي هتنقلهم');
            },
          },
        ],
      },
    );
  } else {
    blocks.push({ k: 'button', label: 'إلغاء', color: 'grey', onTap: () => ui.onMoveOpen(false) });
  }
  return blocks;
}
