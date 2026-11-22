import {
  BUILDINGS,
  GOAL_NAMES_AR,
  RESOURCES,
  SITE_DEFS,
  type AttackGoal,
  isBuildingId,
  lootText,
} from '@mamalik/shared';
import type { GoalEffect, GoalPreview } from '../api.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { ICON, iconKey, RESOURCE_ICONS } from '../ui/tsAssets.ts';

export interface GoalChoice {
  goal: AttackGoal;
  /** Burn: a capital building type or a site key. */
  burnTarget: string | null;
}

export const DEFAULT_GOAL: GoalChoice = { goal: 'capture', burnTarget: null };

const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;

/** Arabic name of a burn target: a building type (capital) or a site key such as `forest-0`. */
export function burnTargetName(target: string): string {
  if (isBuildingId(target)) return BUILDINGS[target].nameAr;
  const kind = target.replace(/-\d+$/, '') as keyof typeof SITE_DEFS;
  return SITE_DEFS[kind]?.nameAr ?? target;
}

/** What a stored plunder list looks like in text: "40 خشب، 25 حجر". */
export const takenText = (taken: Partial<Record<string, number>>): string =>
  Object.entries(taken)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join('، ');

/** The chosen burn target, or the first the server offers. */
export const effectiveBurn = (choice: GoalChoice, preview: GoalPreview | undefined): string | null =>
  choice.goal !== 'burn'
    ? null
    : choice.burnTarget && preview?.burn?.targets.includes(choice.burnTarget)
      ? choice.burnTarget
      : (preview?.burn?.targets[0] ?? null);

const goalIcons = {
  capture: { icon: iconKey(ICON.sword) },
  plunder: { icon: RESOURCE_ICONS.gold },
  burn: { symbol: '🔥' },
  siege: { symbol: '⛺' },
} satisfies Record<AttackGoal, { icon: string } | { symbol: string }>;

/** The valid goals, plus the outcome and burn target for the selected one. */
export function goalBlocks(
  choice: GoalChoice,
  onChange: (next: GoalChoice) => void,
  preview: GoalPreview | undefined,
  opts: { goals: readonly AttackGoal[]; isCapital: boolean; occupied?: boolean },
): Block[] {
  if (!opts.goals.length) return [];
  const out: Block[] = [
    {
      k: 'chips',
      tiles: true,
      items: opts.goals.map((g) => ({
        ...goalIcons[g],
        label: g === 'capture' && opts.isCapital ? (opts.occupied ? 'تحرير' : 'إخضاع') : GOAL_NAMES_AR[g],
        on: choice.goal === g,
        onTap: () => onChange({ goal: g, burnTarget: null }),
      })),
    },
  ];
  if (choice.goal === 'burn' && preview?.burn && preview.burn.targets.length > 1) {
    const chosen = effectiveBurn(choice, preview);
    out.push({
      k: 'chips',
      items: preview.burn.targets.map((t) => ({
        label: burnTargetName(t),
        on: chosen === t,
        onTap: () => onChange({ goal: 'burn', burnTarget: t }),
      })),
    });
  }
  const line = goalLine(choice.goal, preview, opts);
  if (line) out.push({ k: 'text', size: 15, tone: line.tone, text: line.text });
  return out;
}

function goalLine(
  goal: AttackGoal,
  preview: GoalPreview | undefined,
  { isCapital, occupied }: { isCapital: boolean; occupied?: boolean },
): { text: string; tone: 'ink' | 'bad' | 'gold' } | null {
  if (goal === 'capture')
    return {
      tone: 'ink',
      text: occupied
        ? 'لو غلبت الحامية، تحرّر صاحب العاصمة.'
        : isCapital
          ? 'لو كسبت، صاحب العاصمة يبقى تابع ليك.'
          : 'لو كسبت، الإقليم يبقى ليك وحدودك تكبر.',
    };
  if (goal === 'siege' && !preview?.blocked)
    return { tone: 'ink', text: 'جيشك يقطع الأكل عن العاصمة لحد ما تستسلم.' };
  if (!preview || preview.goal !== goal) return { tone: 'ink', text: 'بنحسب هتكسب إيه…' };
  if (preview.blocked === 'plunder_protected')
    return { tone: 'bad', text: 'مخازن العاصمة محمية فترة بعد آخر نهب.' };
  if (preview.blocked === 'burn_no_target')
    return { tone: 'bad', text: 'مفيش حاجة تتحرق هنا: لازم مبنى برّه السور أو موقع فيه عمال.' };
  if (preview.plunder?.total === 0) return { tone: 'ink', text: 'الغنيمة المتوقعة دلوقتي 0.' };
  if (preview.blocked) return { tone: 'bad', text: 'الغرض ده مينفعش على الهدف ده.' };
  if (goal === 'plunder' && preview.plunder)
    return {
      tone: 'gold',
      text: `لو كسبت، تاخد لحد ${takenText(preview.plunder.taken)}.`,
    };
  if (goal === 'burn' && preview.burn)
    return {
      tone: 'gold',
      text: `لو كسبت، إنتاج ${burnTargetName(preview.burn.target)} يقل لحد ما يتصلّح.`,
    };
  return null;
}

/** One line for a finished fight's report: what the goal did. Null when there is nothing to say. */
export function effectLine(
  effect: GoalEffect | null | undefined,
  role: 'attacker' | 'defender',
): string | null {
  if (!effect) return null;
  if (effect.goal === 'bandit_loot') {
    const overflow = lootText(effect.overflow);
    return `غنيمة قطاع الطرق: ${lootText(effect.taken) || 'المخزن مليان'}${overflow ? ` · ضاع ${overflow} عشان المخزن ما شالش` : ''}`;
  }
  if (effect.goal === 'plunder')
    return effect.total > 0
      ? role === 'attacker'
        ? `نهبت: ${takenText(effect.taken)}`
        : `اتنهب منك: ${takenText(effect.taken)}`
      : 'النهب: مفيش حاجة اتاخدت';
  if (effect.nothing) return 'الحرق: الهدف مكانش موجود';
  return `${effect.level >= 2 ? 'اتحرق' : 'اتضرب'}: ${burnTargetName(effect.target)}`;
}
