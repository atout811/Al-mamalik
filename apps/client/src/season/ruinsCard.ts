/**
 * Eras & Instant PvE Ruins expedition sheet (الأطلال والعصور, Milestone 1, 2026-12-20).
 * Pure PanelModel data for Phaser `PanelScene`: shows current Season Era, banked expedition charges
 * (cap 2, +1 per 12h for Rule 3 fairness), Relic loadout picker, and deterministic Hex Ruin puzzles.
 */
import {
  ALL_RELIC_IDS,
  LOADOUT_V12,
  RUIN_PUZZLES,
  availableRuinPuzzles,
  type ExpeditionChargeState,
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

export interface RuinsSheetInput {
  readonly eraState: SeasonEraState;
  readonly charges: ExpeditionChargeState;
  readonly unlockedRelics: readonly RelicId[];
  readonly selectedRelic: RelicId | null;
  readonly clearedRuins: readonly RuinPuzzleDef['id'][];
  readonly onSelectRelic: (id: RelicId | null) => void;
  readonly onAttackRuin: (puzzle: RuinPuzzleDef) => void;
  readonly onClose: () => void;
}

export function ruinsSheet(input: RuinsSheetInput): PanelModel {
  const { eraState, charges, unlockedRelics, selectedRelic, clearedRuins, onSelectRelic, onAttackRuin, onClose } =
    input;
  const openPuzzles = availableRuinPuzzles(eraState.era.id);
  const blocks: Block[] = [{ k: 'title', text: 'الأطلال والعصور', color: 'blue' }];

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
      { label: `شحنات الأطلال: ${arDigits(charges.charges)} / ${arDigits(charges.cap)}` },
      {
        label:
          charges.nextRegenInMs > 0
            ? `شحنة جديدة بعد ${formatDurationAr(charges.nextRegenInMs)}`
            : 'الشحنات كاملة',
      },
    ],
  });

  // 2. Relic Loadout Picker (1 Relic per army, sim_version: 12)
  blocks.push({ k: 'heading', text: 'أثر الجيش (واحد لكل معركة)' });
  if (unlockedRelics.length === 0) {
    blocks.push({
      k: 'text',
      text: 'صفّي أي طَلَل تحت عشان تفتح أثر جديد وتجهّزه لجيشك قبل المعارك.',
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

  // 3. Instant PvE Hex Ruin Puzzles
  blocks.push({ k: 'heading', text: 'الأطلال الفورية (معركة Hex الآن)' });
  blocks.push({
    k: 'text',
    text: 'القتال مع حراس الأطلال فوري عشان تجرّب تشكيلتك وتكسب آثار. لو خسرت الشحنة بترجعلك.',
    tone: 'muted',
  });

  for (const puzzle of RUIN_PUZZLES) {
    const isOpen = openPuzzles.some((p) => p.id === puzzle.id);
    const isCleared = clearedRuins.includes(puzzle.id);
    const reward = LOADOUT_V12.relics[puzzle.rewardRelic];
    const trap = puzzle.trap ? LOADOUT_V12.traps[puzzle.trap.id] : null;
    const terrainLabel = TERRAIN_AR[puzzle.terrain] ?? puzzle.terrain;
    const intel = `${arDigits(puzzle.guardians.length)} حراس · ${terrainLabel}${trap ? ` · فخ: ${trap.nameAr}` : ''}`;

    blocks.push({
      k: 'row',
      title: `${puzzle.nameAr}${isCleared ? ' · ✓ تم التطهير' : ''}`,
      subtitle: isOpen ? `${intel} — الجائزة: ${reward.nameAr}` : `يفتح في العصر ${arDigits(puzzle.minEra)}`,
      value: isOpen ? (charges.charges > 0 ? 'هجوم' : '0 شحنة') : 'مقفول',
      h: 76,
      ...(isOpen && charges.charges > 0 ? { onTap: () => onAttackRuin(puzzle) } : {}),
    });
    if (isOpen) {
      blocks.push({ k: 'text', text: `تلميح: ${puzzle.hintAr}`, tone: 'muted' });
    }
  }

  return {
    blocks,
    onClose,
  };
}
