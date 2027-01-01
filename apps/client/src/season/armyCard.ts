/**
 * The small sheets of the free armies (docs/GDD.md §7–8), built only from the panel kit: split (a stepper per
 * unit type, a blue confirm), merge (pick the other army standing in the same region), rename (the browser's
 * own text field, styled by the kit) and the bottom panel that appears while a move is being planned.
 * Pure data and callbacks; the screen sends the commands.
 */
import {
  type ALL_SIM_UNITS,
  armyTotal,
  type MapArmyView,
  type SeasonMapView,
  type SimCounts,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { allUnitsNow } from '../rules.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import {
  armyChipText,
  headCount,
  splitBlocker,
  splitProblem,
  unitsOf,
  type MovePreview,
} from './armyView.ts';
import { durationText } from './economyView.ts';
import { arrivalText } from './marchView.ts';
import { seasonByHand } from './seasonClock.ts';
import { BARRACKS_MAX, fitCounts, regionRoom } from './trainV6.ts';
import { UNIT_PLURAL } from './trainView.ts';

const regionName = (map: Pick<SeasonMapView, 'regions'>, id: string | null | undefined) =>
  map.regions.find((r) => r.id === id)?.name ?? 'إقليم';

/** One line listing what the army holds: "10 levy · 4 archers" in Arabic digits. */
export function unitsLine(units: SimCounts): string {
  const parts = allUnitsNow()
    .filter((u) => (units[u] ?? 0) > 0)
    .map((u) => `${arDigits(units[u] ?? 0)} ${UNIT_PLURAL[u]}`);
  return parts.length ? parts.join(' · ') : 'مفيش جنود';
}

/** How full one of my regions is, counting training and soldiers on the way, and how many more fit. */
export function roomLine(map: SeasonMapView, regionId: string): string {
  const { load, room } = regionRoom(map, regionId);
  const parts = [
    load.queued ? `${arDigits(load.queued)} بيتدربوا` : '',
    load.incoming ? `${arDigits(load.incoming)} جايين في السكة` : '',
  ].filter(Boolean);
  const inside = parts.length ? `، منهم ${parts.join(' و')}` : '';
  return `في ${regionName(map, regionId)} ${arDigits(load.total)} من ${arDigits(BARRACKS_MAX)} جندي${inside}. ${
    room > 0 ? `فاضل مكان لـ ${arDigits(room)}.` : 'مفيش مكان فاضي.'
  }`;
}

export type SplitUi = {
  map: SeasonMapView;
  army: MapArmyView;
  /** How many of each unit type go to the new army. */
  counts: SimCounts;
  busy: boolean;
  onCount: (u: (typeof ALL_SIM_UNITS)[number], n: number) => void;
  onExplain: (text: string) => void;
  onConfirm: () => void;
  onClose: () => void;
};

/** "قسّم الجيش": the new army gets what the steppers say, the rest stays. Off with a reason at 3 armies. */
export function splitSheet(ui: SplitUi): PanelModel {
  const { army: a } = ui;
  const blocked = splitBlocker(ui.map, a);
  const problem = blocked ?? splitProblem(a, ui.counts);
  const blocks: Block[] = [
    { k: 'title', text: `تقسيم ${a.name ?? 'الجيش'}`, color: 'blue' },
    {
      k: 'text',
      text: `في ${regionName(ui.map, a.regionId)}: ${unitsLine(unitsOf(a))}. اللي تختاره بيطلع جيش جديد، والباقي يفضل مكانه.`,
      size: 14,
      tone: 'muted',
    },
  ];
  if (blocked) blocks.push({ k: 'text', text: blocked, size: 15, tone: 'bad' });
  for (const u of allUnitsNow()) {
    const have = unitsOf(a)[u] ?? 0;
    if (have < 1) continue;
    blocks.push({
      k: 'stepper',
      liveKey: `split-step:${u}`,
      label: `${UNIT_PLURAL[u]} للجيش الجديد (من ${arDigits(have)})`,
      value: ui.counts[u] ?? 0,
      min: 0,
      max: have,
      step: have >= 50 ? 5 : 1,
      onChange: (n) => ui.onCount(u, n),
    });
  }
  const moved = armyTotal(ui.counts);
  blocks.push({
    k: 'text',
    liveKey: 'split-summary',
    text: `الجديد ${arDigits(moved)} · الأصلي ${arDigits(headCount(a) - moved)}`,
    size: 15,
    tone: 'ink',
  });
  blocks.push({
    k: 'buttons',
    liveKey: 'split-actions',
    items: [
      { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
      {
        label: ui.busy ? 'بيتقسم…' : 'قسّم',
        color: problem ? 'grey' : 'blue',
        onTap: () => {
          if (ui.busy) return;
          if (problem) ui.onExplain(problem);
          else ui.onConfirm();
        },
      },
    ],
  });
  return { maxHeight: 0.8, onClose: ui.onClose, blocks };
}

export type MergeUi = {
  army: MapArmyView;
  partners: MapArmyView[];
  /** The army picked to join this one, or null. */
  picked: string | null;
  busy: boolean;
  onPick: (id: string) => void;
  onExplain: (text: string) => void;
  onConfirm: () => void;
  onClose: () => void;
};

/** "ادمج": choose which other army standing here joins this one (this one keeps its name and formation). */
export function mergeSheet(ui: MergeUi): PanelModel {
  const { army: a } = ui;
  const picked = ui.partners.find((p) => p.id === ui.picked);
  const blocks: Block[] = [
    { k: 'title', text: `دمج في ${a.name ?? 'الجيش'}`, color: 'blue' },
    {
      k: 'text',
      text: `اختار الجيش اللي هينضم. الجيش ده بيحتفظ باسمه${seasonByHand() ? '' : ' وتشكيلته'}.`,
      size: 14,
      tone: 'muted',
    },
  ];
  if (!ui.partners.length)
    blocks.push({ k: 'text', text: 'مفيش جيش تاني واقف في نفس الإقليم.', tone: 'muted' });
  for (const p of ui.partners)
    blocks.push({
      k: 'row',
      title: `${p.name ?? 'جيش'}${p.id === ui.picked ? ' ✓' : ''}`,
      subtitle: `${arDigits(headCount(p))} جندي · ${unitsLine(unitsOf(p))}`,
      value: p.id === ui.picked ? '' : '‹',
      h: 64,
      onTap: () => !ui.busy && ui.onPick(p.id),
    });
  blocks.push({
    k: 'buttons',
    items: [
      { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
      {
        label: ui.busy ? 'بيندمج…' : 'ادمج',
        color: picked ? 'blue' : 'grey',
        onTap: () => {
          if (ui.busy) return;
          if (picked) ui.onConfirm();
          else ui.onExplain('اختار الجيش اللي هينضم الأول');
        },
      },
    ],
  });
  return { maxHeight: 0.7, onClose: ui.onClose, blocks };
}

export type RenameUi = {
  army: MapArmyView;
  name: string;
  busy: boolean;
  onName: (v: string) => void;
  onSave: () => void;
  onClose: () => void;
};

/** The rename sheet: one native field (the kit styles it) and a blue save. */
export function renameSheet(ui: RenameUi): PanelModel {
  const clean = ui.name.trim();
  return {
    maxHeight: 0.6,
    onClose: ui.onClose,
    blocks: [
      { k: 'title', text: 'اسم الجيش', color: 'blue' },
      {
        k: 'input',
        id: 'army-name',
        label: `اسم الجيش (${armyChipText(ui.army)})`,
        value: ui.name,
        maxLength: 32,
        onChange: ui.onName,
        onEnter: ui.onSave,
      },
      {
        k: 'buttons',
        items: [
          { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
          {
            label: ui.busy ? 'بيتحفظ…' : 'احفظ',
            color: clean ? 'blue' : 'grey',
            onTap: () => !ui.busy && clean && ui.onSave(),
          },
        ],
      },
    ],
  };
}

export type MoveTroopsUi = {
  map: SeasonMapView;
  fromRegionId: string;
  canChooseTarget: boolean;
  toRegionId: string | null;
  counts: SimCounts;
  preview: MovePreview;
  now: number;
  busy: boolean;
  onChooseTarget: () => void;
  onCount: (u: (typeof ALL_SIM_UNITS)[number], n: number) => void;
  onSetAll: (counts: SimCounts) => void;
  onExplain: (text: string) => void;
  onConfirm: () => void;
  onClose: () => void;
};

/** Sheet for moving chosen troops from one owned region to any connected owned region. */
export function moveTroopsSheet(ui: MoveTroopsUi): PanelModel {
  const from = ui.map.regions.find((r) => r.id === ui.fromRegionId);
  const garrison = from?.garrison ?? {};
  const moved = armyTotal(ui.counts);
  const totalHere = armyTotal(garrison);
  const room = ui.toRegionId ? regionRoom(ui.map, ui.toRegionId).room : Infinity;
  // A full destination keeps the choice as it is: the button below says why it cannot go.
  const fit = (c: SimCounts) => (room > 0 ? fitCounts(c, room) : { ...c });
  const most = armyTotal(fit(garrison));
  const blocks: Block[] = [
    { k: 'title', text: `تحريك قوات من ${regionName(ui.map, ui.fromRegionId)}`, color: 'blue' },
  ];

  blocks.push({ k: 'heading', text: 'الجنود' });
  if (totalHere > 0) {
    const half: SimCounts = {};
    for (const u of allUnitsNow()) {
      const n = Math.floor((garrison[u] ?? 0) / 2);
      if (n > 0) half[u] = n;
    }
    blocks.push({
      k: 'chips',
      items: [
        {
          label: most < totalHere ? `أقصى عدد (${arDigits(most)})` : 'الكل',
          on: moved === most,
          onTap: () => ui.onSetAll(fit(garrison)),
        },
        {
          label: 'النص',
          on: moved > 0 && moved < most && moved === armyTotal(half),
          onTap: () => ui.onSetAll(fit(armyTotal(half) > 0 ? half : garrison)),
        },
      ],
    });
  }
  for (const u of allUnitsNow()) {
    const have = garrison[u] ?? 0;
    if (have < 1) continue;
    blocks.push({
      k: 'stepper',
      liveKey: `movetroops-step:${u}`,
      label: `${UNIT_PLURAL[u]} (عندك ${arDigits(have)})`,
      value: ui.counts[u] ?? 0,
      min: 0,
      max: Math.min(have, (ui.counts[u] ?? 0) + Math.max(0, room - moved)),
      step: have >= 50 ? 5 : 1,
      onChange: (n) => ui.onCount(u, n),
    });
  }

  if (ui.toRegionId) {
    blocks.push({ k: 'text', text: 'الوجهة: ' + regionName(ui.map, ui.toRegionId) });
    blocks.push({
      k: 'text',
      liveKey: 'movetroops-room',
      text: roomLine(ui.map, ui.toRegionId),
      size: 14,
      tone: moved > room || room <= 0 ? 'bad' : 'muted',
    });
  }
  if (ui.canChooseTarget) {
    blocks.push({
      k: 'button',
      label: ui.toRegionId ? 'غيّر الوجهة من الخريطة' : 'اختار الإقليم من الخريطة',
      color: 'blue',
      onTap: () => {
        if (!ui.busy) ui.onChooseTarget();
      },
    });
  } else {
    blocks.push({ k: 'text', text: 'مفيش إقليم تاني من أرضك متوصل بطريق من هنا.', tone: 'muted' });
  }

  const blocker = !ui.toRegionId
    ? 'اختار الإقليم اللي القوات رايحاله'
    : room <= 0
      ? roomLine(ui.map, ui.toRegionId)
      : moved <= 0
        ? 'اختار الجنود اللي هيتحركوا'
        : moved > room
          ? `المكان الفاضي يكفي ${arDigits(room)} بس. قلّل العدد.`
          : !ui.preview
            ? 'مفيش طريق متصل بين الإقليمين'
            : null;

  if (ui.toRegionId && ui.preview && moved > 0) {
    const roads = ui.preview.path.length - 1;
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'text',
          liveKey: 'movetroops-eta',
          text: `${arDigits(moved)} جندي لـ ${regionName(ui.map, ui.toRegionId)}: يوصلوا ${arrivalText(ui.preview.arrivesAt, ui.now)} (بعد ${durationText(ui.preview.ms)}، ${arDigits(roads)} ${roads === 1 ? 'طريق' : 'طرق'})`,
          size: 14,
        },
      ],
    });
  }

  blocks.push({
    k: 'buttons',
    liveKey: 'movetroops-actions',
    items: [
      { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
      {
        label: ui.busy ? 'بيتحركوا…' : 'حرّك القوات',
        color: blocker ? 'grey' : 'blue',
        onTap: () => {
          if (ui.busy) return;
          if (blocker) ui.onExplain(blocker);
          else ui.onConfirm();
        },
      },
    ],
  });

  return { maxHeight: 0.82, onClose: ui.onClose, blocks };
}

export type MovePanelUi = {
  map: SeasonMapView;
  army: MapArmyView;
  /** The chosen destination, or null while the player is still picking on the map. */
  target: string | null;
  preview: MovePreview;
  now: number;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * The bottom panel while an army move is planned: first the hint (own regions glow gold on the map), then the
 * arrival time of the chosen road with the blue "حرّك".
 */
export function movePanel(ui: MovePanelUi): PanelModel {
  const name = ui.army.name ?? 'الجيش';
  if (!ui.target || !ui.preview) {
    return {
      blocks: [
        {
          k: 'card',
          children: [
            {
              k: 'text',
              text: `حرّك ${name}: دوس على إقليم من أرضك (المنوّر بالدهبي).`,
              size: 15,
            },
          ],
        },
        { k: 'button', label: 'إلغاء', color: 'grey', onTap: ui.onClose },
      ],
    };
  }
  const roads = ui.preview.path.length - 1;
  const fits = headCount(ui.army) <= regionRoom(ui.map, ui.target).room;
  return {
    blocks: [
      {
        k: 'card',
        children: [
          {
            k: 'text',
            text: `${name} لـ ${regionName(ui.map, ui.target)}: يوصل ${arrivalText(ui.preview.arrivesAt, ui.now)} (بعد ${durationText(ui.preview.ms)}، ${arDigits(roads)} ${roads === 1 ? 'طريق' : 'طرق'})`,
            size: 15,
          },
          ...(fits
            ? []
            : [
                {
                  k: 'text' as const,
                  text: `${roomLine(ui.map, ui.target)} الجيش فيه ${arDigits(headCount(ui.army))}.`,
                  size: 14,
                  tone: 'bad' as const,
                },
              ]),
        ],
      },
      {
        k: 'buttons',
        items: [
          { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
          {
            label: ui.busy ? 'بيتحرك…' : 'حرّك',
            color: fits ? 'blue' : 'grey',
            disabled: !fits,
            onTap: () => fits && !ui.busy && ui.onConfirm(),
          },
        ],
      },
    ],
  };
}
