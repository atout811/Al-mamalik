/**
 * Combat V6 training tab (region sheet, tab "التدريب"): barracks load bar `N / 18`, a grid of the seven types (token,
 * name, kingdom level), the selected type's card (role, cost, time, upkeep, level pips), a quantity stepper with
 * "fill to 12" / "fill to 18" shortcuts that count queued and incoming troops, the train button with its refusal,
 * the live queue, and the door to the upgrade sheet. Older seasons keep `trainCard.ts`.
 */
import type Phaser from 'phaser';
import {
  TRAIN_QUEUE_WAITING,
  ACTIVE_ECONOMY,
  V6_LEVELS,
  V6_TRAIN,
  V6_TRAIN_BATCH_PRESETS,
  V6_UNITS,
  V6_UNIT_NAMES,
  unitsAtSeasonTime,
  type EraSeason,
  realMs,
  type KingdomEconomyView,
  type MapViewRegion,
  type StockResource,
  type TrainingEntryView,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { counterNames } from '../formation/countersText.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import type { RunningUpgradeV6, UnitLevelsV6 } from '../formation/levelsV6.ts';
import { COLORS, Patch, kitText, setKitText } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { ROW_BTN_H, costLine, everySecond, rowButton } from './buildUi.ts';
import { countdown, shortOf, shortText, stockNow } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { seasonActive, seasonClock, seasonWarRules } from './seasonClock.ts';
import type { TrainUi } from './trainCard.ts';
import { barracksLevel } from './trainView.ts';
import {
  BARRACKS_MAX,
  FIGHT_MAX,
  REFUSAL_TEXT_V6,
  V6_ROLE,
  affordableV6,
  barracksLoad,
  batchV6,
  maxOrder,
  orderCap,
  roomTo,
  trainBlockerV6,
} from './trainV6.ts';

/** The V6 part of the screen's training state. */
export type TrainV6Ui = {
  season?: EraSeason;
  unit: V6Unit;
  count: number;
  levels: UnitLevelsV6;
  upgrade: RunningUpgradeV6 | null;
  onPick: (u: V6Unit) => void;
  onCount: (n: number) => void;
  onTrain: (u: V6Unit, n: number) => void;
  onUpgrades: () => void;
};

const GAP = 8;
const TILE_H = 78;
const COLS = 4;

/** "12 ث", "2 د و5 ث", "ساعة": a time that can be only seconds (training is quick). */
export function timeText(ms: number): string {
  // Seconds say nothing about a wait of ten minutes or more.
  const s = ms >= 600_000 ? Math.round(ms / 60_000) * 60 : Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${arDigits(s)} ث`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${arDigits(m)} د و${arDigits(s % 60)} ث` : `${arDigits(m)} د`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${arDigits(h)} س و${arDigits(m % 60)} د` : `${arDigits(h)} س`;
}

const decimal = (n: number): string => arDigits(String(Math.round(n * 100) / 100)).replace('.', '٫');

/** One fighter's wage, per hour. */
export const upkeepText = (u: V6Unit): string => {
  const d = V6_TRAIN[u].upkeep;
  const share = seasonActive() ? ACTIVE_ECONOMY.upkeep : 1;
  return `إعاشة ${decimal(d.food * share)} أكل و${decimal(d.gold * share)} ذهب في الساعة`;
};

/** Four small discs, `level` filled, drawn from `right` towards the left. */
export function drawPips(
  scene: Phaser.Scene,
  right: number,
  y: number,
  level: number,
  r = 5,
  toLevel = 0,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  for (let i = 0; i < V6_LEVELS.max; i++) {
    const x = right - r - i * (r * 2 + 4);
    const on = i < level;
    const next = !on && i < toLevel;
    g.fillStyle(on ? 0xc99a2e : 0x3a2210, on ? 1 : next ? 0.38 : 0.18).fillCircle(x, y, r);
    g.lineStyle(1.5, 0x3a2210, 1).strokeCircle(x, y, r);
  }
  return g;
}

export const frame = (scene: Phaser.Scene, y: number, w: number, h: number, warm: boolean) => {
  const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
  if (warm) {
    // Lit from inside, so the carved frame stays whole.
    row.add(scene.add.rectangle(8, 9, w - 16, h - 18, 0xffd54a, 0.3).setOrigin(0, 0));
    const g = scene.add.graphics();
    g.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(9, 10, w - 18, h - 20, 3);
    row.add(g);
  }
  return row;
};

/** Pure grid: RTL, 4 per row, tile at least 44 px both ways at 360 px. */
export function gridRects(w: number, n: number): { x: number; y: number; w: number; h: number }[] {
  const tw = Math.floor((w - GAP * (COLS - 1)) / COLS);
  return Array.from({ length: n }, (_, i) => ({
    x: w - tw - (i % COLS) * (tw + GAP),
    y: Math.floor(i / COLS) * (TILE_H + GAP),
    w: tw,
    h: TILE_H,
  }));
}

function typeGrid(r: MapViewRegion, ui: TrainUi, v6: TrainV6Ui, available: readonly V6Unit[]): Block {
  const units = V6_UNITS.filter((u) => available.includes(u));
  const rows = Math.ceil(units.length / COLS);
  const lv = units.map((u) => v6.levels[u] ?? 1).join('');
  return {
    k: 'custom',
    h: rows * TILE_H + (rows - 1) * GAP,
    sig: `v6grid:${r.id}:${v6.unit}:${lv}:${ui.color ?? 0}`,
    draw: ({ scene, parent, w, scrolled }) => {
      gridRects(w, units.length).forEach((rc, i) => {
        const u = units[i];
        if (!u) return;
        const on = u === v6.unit;
        const tile = frame(scene, 0, rc.w, rc.h, on);
        tile.setPosition(rc.x, rc.y);
        const tok = drawFighterToken(scene, u, v6.levels[u] ?? 1, { r: 16 });
        tok.setPosition(rc.w / 2, 30);
        tile.add(tok);
        const name = kitText(scene, rc.w / 2, 62, V6_UNIT_NAMES[u].nameAr, {
          size: 13,
          bold: true,
          align: 'center',
        }).setOrigin(0.5);
        if (name.width > rc.w - 22) name.setScale((rc.w - 22) / name.width);
        tile.add(name);
        const zone = scene.add.zone(0, 0, rc.w, rc.h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        zone.on('pointerup', () => {
          if (!scrolled()) v6.onPick(u);
        });
        tile.add(zone);
        parent.add(tile);
      });
    },
  };
}

type Detail = {
  unit: V6Unit;
  count: number;
  level: number;
  ms: number;
  cost: Record<string, number>;
  short: Set<StockResource>;
};

function detailCard(ui: TrainUi, d: Detail): Block {
  const h = 182;
  const counters = counterNames(d.unit);
  return {
    k: 'custom',
    h,
    sig: `v6detail:${d.unit}:${d.count}:${d.level}:${[...d.short].join()}:${d.ms}`,
    draw: ({ scene, parent, w }) => {
      const card = frame(scene, 0, w, h, false);
      const tok = drawFighterToken(scene, d.unit, d.level, { r: 22 });
      tok.setPosition(w - 44, 40);
      card.add(tok);
      const tx = w - 82;
      const name = kitText(scene, tx, 20, V6_UNIT_NAMES[d.unit].nameAr, { size: 17, bold: true }).setOrigin(
        1,
        0.5,
      );
      const role = kitText(scene, tx, 44, V6_ROLE[d.unit], { size: 12, color: COLORS.inkSoft }).setOrigin(
        1,
        0.5,
      );
      if (role.width > tx - 12) role.setScale((tx - 12) / role.width);
      card.add([name, role]);
      card.add(drawPips(scene, tx, 66, d.level));
      card.add(
        kitText(scene, tx - V6_LEVELS.max * 14 - 4, 66, `مستوى ${arDigits(d.level)} للمملكة`, {
          size: 12,
          color: COLORS.inkSoft,
        }).setOrigin(1, 0.5),
      );
      card.add(costLine(scene, w - 12, 94, d.cost, d.short, w - 24));
      const time = kitText(scene, w - 12, 118, `${timeText(d.ms)} للدفعة`, {
        size: 13,
        bold: true,
        color: '#7a5208',
      }).setOrigin(1, 0.5);
      const up = kitText(scene, 12, 118, upkeepText(d.unit), { size: 11, color: COLORS.inkSoft }).setOrigin(
        0,
        0.5,
      );
      const maxUp = w - 24 - time.width - 8;
      if (up.width > maxUp) up.setScale(maxUp / up.width);
      card.add([time, up]);
      card.add(
        kitText(scene, w - 12, 138, 'التكلفة والوقت للدفعة، والإعاشة للفرد', {
          size: 12,
          color: COLORS.inkSoft,
        }).setOrigin(1, 0.5),
      );
      // Who it beats (right) and who beats it (left), each in its own half.
      const half = (x: number, text: string, color: string) => {
        const t = kitText(scene, x, 162, text, { size: 12, bold: true, color }).setOrigin(1, 0.5);
        if (t.width > w / 2 - 16) t.setScale((w / 2 - 16) / t.width);
        card.add(t);
      };
      half(w - 12, counters.beats ? `بيغلب: ${counters.beats}` : 'دعم: بيعالج', COLORS.good);
      half(w / 2 - 4, `بيخسر قدام: ${counters.losesTo}`, COLORS.bad);
      parent.add(card);
      void ui;
    },
  };
}

type QueueData = { rows: TrainingEntryView[]; ui: TrainUi };
const Q_H = 62;

function queueRows(r: MapViewRegion, ui: TrainUi): Block {
  const rows = ui.economy.training.filter((t) => t.regionId === r.id);
  if (!rows.length) return { k: 'text', text: 'طابور الثكنة فاضي حالياً.', tone: 'muted', size: 13 };
  const data: QueueData = { rows, ui };
  return {
    k: 'custom',
    h: rows.length * (Q_H + GAP) - GAP,
    sig: `v6q:${rows.map((t) => `${t.id}${t.status}`).join(',')}:${ui.confirmCancel ?? ''}:${ui.busy ? 1 : 0}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      const ticks: (() => void)[] = [];
      rows.forEach((t, i) => {
        const u = t.unit as unknown as V6Unit;
        const row = frame(scene, i * (Q_H + GAP), w, Q_H, false);
        const known = V6_UNITS.includes(u);
        if (known) {
          const tok = drawFighterToken(scene, u, 1, { r: 15, badge: false });
          tok.setPosition(w - 28, Q_H / 2);
          row.add(tok);
        }
        const nm = known ? V6_UNIT_NAMES[u].pluralAr : String(t.unit);
        row.add(
          kitText(scene, w - 56, 19, `${arDigits(t.count)} ${nm}`, { size: 15, bold: true }).setOrigin(
            1,
            0.5,
          ),
        );
        const confirm = ui.confirmCancel === t.id;
        const label = kitText(scene, w - 56, 43, '', {
          size: 13,
          bold: true,
          color: confirm ? COLORS.bad : '#7a5208',
        }).setOrigin(1, 0.5);
        row.add(label);
        const btnW = 96;
        row.add(
          rowButton(scene, {
            x: 8,
            y: (Q_H - ROW_BTN_H) / 2,
            w: btnW,
            color: 'red',
            label: confirm ? 'أيوه، الغيه' : 'إلغاء',
            dim: ui.busy,
            scrolled,
            onTap: () => {
              const d = (latest().data as QueueData | undefined) ?? data;
              const cur = d.rows[i] ?? t;
              if (!d.ui.busy) d.ui.onCancel(cur);
            },
          }),
        );
        let last = '';
        ticks.push(() => {
          const running = t.status === 'in_progress' && t.completesAt;
          const text = confirm
            ? 'هيرجعلك نص التكلفة بس'
            : running
              ? `باقي ${countdown((t.completesAt ?? 0) - gameNow())}`
              : `مستني (${arDigits(t.queuePosition ?? 1)})`;
          if (text !== last) {
            last = text;
            setKitText(label, text);
            label.setScale(label.width > w - 56 - btnW - 24 ? (w - 56 - btnW - 24) / label.width : 1);
          }
        });
        parent.add(row);
      });
      everySecond(scene, parent, () => ticks.forEach((f) => f()));
    },
  };
}

/** Quick amounts when one order may fill the region. */
const WAR_PRESETS = [10, 25, 50, 100] as const;

/** Training tab of a V6 season. */
export function trainBlocksV6(r: MapViewRegion, ui: TrainUi, v6: TrainV6Ui): Block[] {
  const available = unitsAtSeasonTime(v6.season, ui.now);
  if (!available.includes(v6.unit)) v6 = { ...v6, unit: 'shieldbearer' };
  const level = barracksLevel(r);
  const e: KingdomEconomyView = ui.economy;
  const load = barracksLoad(r, e);
  const mine = e.training.filter((t) => t.regionId === r.id);
  const have = Object.fromEntries(stockNow(e, ui.now).map((s) => [s.id, s.amount])) as Record<
    StockResource,
    number
  >;
  const unit = v6.unit;
  const can = maxOrder(load, level, affordableV6(unit, have));
  const batchCap = orderCap(level);
  const cap = Math.max(1, Math.min(roomTo(load, BARRACKS_MAX), batchCap));
  const count = Math.max(1, Math.min(cap, v6.count));
  const { cost, baseMs } = batchV6(unit, count, level);
  const ms = realMs(seasonClock(), baseMs * (ui.durationMultiplier ?? 1));
  const short = shortOf(e, cost, ui.now);
  const blocker = trainBlockerV6({
    barracksLevel: level,
    load,
    waiting: mine.filter((t) => t.status === 'queued').length,
    running: mine.some((t) => t.status === 'in_progress'),
    count,
    short,
  });
  const why = blocker === 'not_enough' ? shortText(short) : blocker ? REFUSAL_TEXT_V6[blocker] : null;
  const name = V6_UNIT_NAMES[unit].nameAr;

  const roomFight = Math.min(roomTo(load, FIGHT_MAX), batchCap);
  const roomFull = Math.min(roomTo(load, BARRACKS_MAX), batchCap);
  const fill = (target: number, room: number) => () => {
    if (room > 0) v6.onCount(room);
    else
      ui.onExplain(
        target === FIGHT_MAX && load.total >= FIGHT_MAX
          ? `صف القتال (${arDigits(FIGHT_MAX)}) مكتمل`
          : REFUSAL_TEXT_V6.garrison_full,
      );
  };
  const barNote = [
    `الثكنة ${arDigits(load.total)} / ${arDigits(BARRACKS_MAX)}`,
    load.queued ? `${arDigits(load.queued)} بيتدرّب` : '',
    load.incoming ? `${arDigits(load.incoming)} جاي` : '',
  ]
    .filter(Boolean)
    .join('، ');

  return [
    ...(seasonWarRules() && r.economy?.supplied === false
      ? [{ k: 'text', text: 'الإقليم محاصر: التدريب هنا أبطأ مرتين.', tone: 'bad', size: 14 } as const]
      : []),
    { k: 'bar', fill: Math.min(1, load.total / BARRACKS_MAX), label: barNote },
    {
      k: 'text',
      text: `${arDigits(FIGHT_MAX)} بيقاتلوا والباقي (لحد ${arDigits(BARRACKS_MAX - FIGHT_MAX)}) احتياطي. ${arDigits(Math.min(FIGHT_MAX, load.total))} / ${arDigits(FIGHT_MAX)} في الصف`,
      tone: 'muted',
      size: 12,
    },
    typeGrid(r, ui, v6, available),
    ...(available.length < V6_UNITS.length
      ? [
          {
            k: 'text',
            text: v6.season?.eraPlan ? 'هدّام وبلسم بيفتحوا مع الحرب.' : 'هدّام وبلسم بيفتحوا في العصر التاني.',
            tone: 'muted',
            size: 12,
          } as const,
        ]
      : []),
    detailCard(ui, {
      unit,
      count,
      level: v6.levels[unit] ?? 1,
      ms,
      cost,
      short: new Set(short.map((s) => s.id)),
    }),
    {
      k: 'stepper',
      label: `العدد (يكفي ${arDigits(can)})`,
      value: count,
      min: 1,
      max: cap,
      step: cap >= 25 ? 5 : 1,
      onChange: (n) => v6.onCount(n),
    },
    {
      k: 'chips',
      items: (seasonWarRules() ? WAR_PRESETS : V6_TRAIN_BATCH_PRESETS)
        .filter((n) => n <= batchCap)
        .map((n) => {
          const clamped = Math.min(n, cap);
          return {
            label: `+${arDigits(n)}`,
            on: count === clamped && clamped === n,
            disabled: n > cap,
            onTap: () => v6.onCount(clamped),
          };
        }),
    },
    {
      k: 'buttons',
      items: [
        {
          label: `كمّل لـ ${arDigits(FIGHT_MAX)}`,
          color: roomFight > 0 ? 'blue' : 'grey',
          onTap: fill(FIGHT_MAX, roomFight),
        },
        {
          label: `كمّل لـ ${arDigits(BARRACKS_MAX)}`,
          color: roomFull > 0 ? 'blue' : 'grey',
          onTap: fill(BARRACKS_MAX, roomFull),
        },
      ],
    },
    {
      k: 'button',
      label: `درّب ${arDigits(count)} ${name} (${timeText(ms)})`,
      color: blocker ? 'grey' : 'blue',
      onTap: () => {
        if (ui.busy) return;
        if (why) ui.onExplain(why);
        else v6.onTrain(unit, count);
      },
    },
    ...(why ? ([{ k: 'text', text: why, tone: 'bad', size: 13 }] as Block[]) : []),
    { k: 'heading', text: `طابور الثكنة (${arDigits(mine.length)}/${arDigits(TRAIN_QUEUE_WAITING + 1)})` },
    queueRows(r, ui),
    ...(v6.upgrade
      ? ([
          {
            k: 'text',
            text: `بيتطور دلوقتي: ${V6_UNIT_NAMES[v6.upgrade.unit].nameAr} لمستوى ${arDigits(v6.upgrade.toLevel)}`,
            tone: 'muted',
            size: 12,
          },
        ] as Block[])
      : []),
    { k: 'button', label: 'تطوير الجنود', color: 'blue', onTap: v6.onUpgrades },
  ];
}
