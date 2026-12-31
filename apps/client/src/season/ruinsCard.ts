/**
 * Eras & Instant PvE Ruins expedition sheet (الأطلال والعصور).
 * Pure PanelModel data for Phaser `PanelScene`: shows current Season Era, banked expedition charges
 * (cap 2, +1 per 12h for Rule 3 fairness), Relic loadout picker, and deterministic Tactical Ranks Ruin puzzles
 * (80-soldier practice roster vs 100 revealed guardian squads + revealed trap).
 */
import {
  ALL_RELIC_IDS,
  LOADOUT_V12,
  RUIN_PUZZLES,
  V6_UNIT_NAMES,
  availableRuinPuzzles,
  type ExpeditionChargeState,
  type RanksFormationSquad,
  type RelicId,
  type RuinPuzzleDef,
  type SeasonEraState,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

const TERRAIN_AR: Readonly<Record<string, string>> = {
  plain: 'سهل',
  forest: 'غابة',
  mountain: 'جبل',
  river: 'نهر',
};

function formatDurationAr(ms: number): string {
  const totalMin = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${arDigits(days)} ي ${arDigits(hours)} س`;
  if (hours > 0) return `${arDigits(hours)} س ${arDigits(mins)} د`;
  return `${arDigits(mins)} د`;
}

function positionLabelAr(x: number, y: number): string {
  // Defender own-frame x/y mirrored 180° to attacker's view:
  const ax = 400 - x;
  const side = ax < 150 ? 'الشمال' : ax > 250 ? 'اليمين' : 'النص';
  const depth = y < 365 ? 'قدّام' : y < 425 ? 'الوسط' : 'ورا';
  return `${depth} (${side})`;
}

export interface RuinsSheetInput {
  readonly eraState: SeasonEraState;
  readonly charges: ExpeditionChargeState;
  /** Seasons with a battle kit: free traps or preparations left. */
  readonly kit?: { readonly free: number };
  /** `false`: the season has no ruins, and the sheet tells its era alone. */
  readonly ruins?: boolean;
  readonly unlockedRelics: readonly RelicId[];
  readonly selectedRelic: RelicId | null;
  readonly clearedRuins: readonly RuinPuzzleDef['id'][];
  readonly onSelectRelic: (id: RelicId | null) => void;
  readonly onAttackRuin: (puzzle: RuinPuzzleDef) => void;
  readonly onClose: () => void;
}

export function ruinsSheet(input: RuinsSheetInput): PanelModel {
  const {
    eraState,
    charges,
    unlockedRelics,
    selectedRelic,
    clearedRuins,
    onSelectRelic,
    onAttackRuin,
    onClose,
  } = input;
  const openPuzzles = availableRuinPuzzles(eraState.era.id);
  const blocks: Block[] = [
    { k: 'title', text: input.ruins === false ? 'العصور' : 'الأطلال والعصور', color: 'blue' },
  ];

  // 1. Season Era Header & Progression
  blocks.push({ k: 'heading', text: `العصر ${arDigits(eraState.era.id)} · ${eraState.era.nameAr}` });
  blocks.push({ k: 'text', text: eraState.era.subtitleAr, tone: 'muted' });
  blocks.push({
    k: 'chips',
    items: [
      {
        label: eraState.nextEra
          ? `${eraState.nextEra.nameAr} بعد ${formatDurationAr(eraState.nextEraInMs)}`
          : 'العصر الأخير مفتوح',
      },
      ...(input.ruins === false
        ? []
        : [
            { label: `شحنات الأطلال: ${arDigits(charges.charges)} / ${arDigits(charges.cap)}` },
            {
              label:
                charges.nextRegenInMs > 0
                  ? `شحنة جديدة بعد ${formatDurationAr(charges.nextRegenInMs)}`
                  : 'الشحنات كاملة',
            },
          ]),
    ],
  });
  if (input.ruins === false) return { blocks, onClose };

  // 2. Relic Loadout Picker (1 Relic per army, active from Era 2)
  if (input.kit) {
    blocks.push({ k: 'heading', text: 'مكاسبك من الأطلال' });
    blocks.push({
      k: 'text',
      text: input.kit.free
        ? `معاك ${arDigits(input.kit.free)} ببلاش: أول فخ أو تجهيزة تختارهم مش هتدفع فيهم دهب.`
        : arDigits('كل فوز بيديك فخ أو تجهيزة ببلاش بدل 150 دهب.'),
      tone: 'gold',
    });
  } else blocks.push({ k: 'heading', text: 'أثر الدفاع والهجوم الجاي' });
  if (input.kit) {
    // Buffs are picked where they are used: the attack sheet and the defence board.
  } else if (!eraState.era.trapsAndRelicsOpen) {
    blocks.push({ k: 'text', text: 'الآثار اللي بتكسبها بتفضل معاك، وتقدر تجهّزها لما الفخاخ والآثار تفتح.' });
  } else if (unlockedRelics.length === 0) {
    blocks.push({
      k: 'text',
      text: 'صفّي أي إقليم أطلال تحت عشان تفتح أثر جديد وتجهّزه لجيشك قبل المعارك.',
      tone: 'muted',
    });
  } else {
    blocks.push({
      k: 'chips',
      items: [
        { label: 'بدون أثر', on: selectedRelic === null, onTap: () => onSelectRelic(null) },
        ...ALL_RELIC_IDS.filter((id) => unlockedRelics.includes(id)).map((id) => {
          const def = LOADOUT_V12.relics[id];
          return { label: def.nameAr, on: selectedRelic === id, onTap: () => onSelectRelic(id) };
        }),
      ],
    });
    const activeDef = selectedRelic ? LOADOUT_V12.relics[selectedRelic] : null;
    if (activeDef) {
      blocks.push({
        k: 'text',
        text: `${activeDef.summaryAr} (${activeDef.tradeoffAr})`,
        tone: 'muted',
      });
    }
  }

  // 3. Instant PvE Tactical Ranks Ruin Puzzles
  blocks.push({ k: 'heading', text: 'الأطلال الفورية (تحدي الصفوف)' });
  blocks.push({
    k: 'text',
    text: arDigits(
      `جيش تدريب 80 جندي قدام 100 حارس مكشوفين. اكسب بالتكتيك عشان ${input.kit ? 'تاخد الجايزة' : 'تفتح آثار وفخاخ'}؛ لو خسرت الشحنة بترجعلك.`,
    ),
    tone: 'muted',
  });

  for (const puzzle of RUIN_PUZZLES) {
    const isOpen = openPuzzles.some((p) => p.id === puzzle.id);
    const isCleared = clearedRuins.includes(puzzle.id);
    const trap = puzzle.trap ? LOADOUT_V12.traps[puzzle.trap.id] : null;
    const terrainLabel = TERRAIN_AR[puzzle.terrain] ?? puzzle.terrain;
    const guardCount = puzzle.guardianSquads.reduce((s, g) => s + g.count, 0);
    const intel = `${arDigits(guardCount)} حارس (${arDigits(puzzle.guardianSquads.length)} فرق) · ${terrainLabel}${trap && !input.kit ? ` · فخ: ${trap.nameAr}` : ''}`;

    blocks.push({
      k: 'row',
      title: `${puzzle.nameAr}${isCleared ? ' · ✓ تم التطهير' : ''}`,
      subtitle: isOpen
        ? input.kit
          ? intel
          : `${intel} — الجائزة: ${rewardText(puzzle, false)}`
        : `يفتح في العصر ${arDigits(puzzle.minEra)}`,
      value: isOpen ? (charges.charges > 0 ? 'جهّز' : '0 شحنة') : 'مقفول',
      h: 76,
      ...(isOpen && charges.charges > 0 ? { onTap: () => onAttackRuin(puzzle) } : {}),
    });
    if (isOpen) {
      if (input.kit) blocks.push({ k: 'text', text: `الجائزة: ${rewardText(puzzle, true)}`, tone: 'gold' });
      blocks.push({ k: 'text', text: `تلميح: ${arDigits(puzzle.hintAr)}`, tone: 'muted' });
    }
  }

  return {
    blocks,
    onClose,
  };
}

/** What winning this ruin gives. */
function rewardText(puzzle: RuinPuzzleDef, battleKit: boolean): string {
  if (!battleKit) return LOADOUT_V12.relics[puzzle.rewardRelic].nameAr;
  return puzzle.rewardFreeKits === 1 ? 'فخ أو تجهيزة ببلاش' : 'فخين أو تجهيزتين ببلاش';
}

/** Briefing sheet for one Ruin puzzle before launching the Ranks formation editor or battle. */
export function ruinPlan(
  puzzle: RuinPuzzleDef,
  squads: readonly RanksFormationSquad[],
  edit: () => void,
  fight: () => void,
  onClose: () => void,
  disabled: boolean,
  battleKit = false,
): PanelModel {
  const blocks: Block[] = [
    { k: 'title', text: puzzle.nameAr, color: 'blue' },
    { k: 'text', text: arDigits(puzzle.hintAr) },
    { k: 'heading', text: 'تشكيلة الحراس المكشوفة (100 حارس)' },
  ];

  const sorted = [...puzzle.guardianSquads].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const g of sorted) {
    const orderNote = g.order === 'hold' ? ' · ثابت' : g.order === 'attack' ? ' · هجومي' : '';
    blocks.push({
      k: 'text',
      text: `${arDigits(g.count)} ${V6_UNIT_NAMES[g.unit].nameAr} (مستوى ${arDigits(g.level)}) — ${positionLabelAr(g.x, g.y)}${orderNote}`,
    });
  }

  if (puzzle.trap) {
    const trap = LOADOUT_V12.traps[puzzle.trap.id];
    const tx = 400 - puzzle.trap.x;
    const side = tx < 150 ? 'الشمال' : tx > 250 ? 'اليمين' : 'النص';
    blocks.push({
      k: 'text',
      text: `فخ مكشوف: ${trap.nameAr} في وسط الميدان (${side}). ${trap.summaryAr}`,
      tone: 'muted',
    });
  }

  const deployed = squads.reduce((s, sq) => s + sq.count, 0);
  blocks.push(
    { k: 'heading', text: 'جيشك للتدريب' },
    {
      k: 'text',
      text: `${arDigits(deployed)} جندي في ${arDigits(squads.length)} فرق (مستوى ${arDigits(2)}). رتّب الصفوف والأوامر وارجع هنا؛ بتصرف شحنة واحدة لو كسبت بس.`,
    },
    { k: 'row', title: 'رتّب التشكيلة والأوامر', value: '‹', h: 60, onTap: edit },
    {
      k: 'row',
      title: disabled ? 'الهجوم غير متاح' : 'هاجم الحراس',
      subtitle: `المكافأة · ${rewardText(puzzle, battleKit)}`,
      h: 68,
      ...(!disabled ? { onTap: fight } : {}),
    },
  );
  return { blocks, onClose };
}
