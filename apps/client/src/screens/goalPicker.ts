/**
 * The attack goal picker (M5 step 8): what a won fight should do. A small chip row shared by the 2-tap attack
 * sheet and the full march sheet, plus the line that says what the goal would do. The server validates the goal;
 * this only describes it.
 */
import {
  BUILDINGS,
  GOAL_NAMES_AR,
  RESOURCES,
  SITE_DEFS,
  type AttackGoal,
  isBuildingId,
} from '@mamalik/shared';
import type { GoalEffect, GoalPreview } from '../api.ts';
import { lootText } from '@mamalik/shared';
import type { Block } from '../ui/panel/blocks.ts';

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

/** The chips (and, for burn, the target chips) plus one line on the expected effect. */
export function goalBlocks(
  choice: GoalChoice,
  onChange: (next: GoalChoice) => void,
  preview: GoalPreview | undefined,
  opts: { siege: boolean },
): Block[] {
  const goals: AttackGoal[] = ['capture', 'plunder', 'burn', ...(opts.siege ? (['siege'] as const) : [])];
  const out: Block[] = [
    { k: 'heading', text: 'الغرض من الهجوم' },
    {
      k: 'chips',
      items: goals.map((g) => ({
        label: GOAL_NAMES_AR[g],
        on: choice.goal === g,
        onTap: () => onChange({ goal: g, burnTarget: null }),
      })),
    },
  ];
  if (choice.goal === 'burn' && preview?.burn && preview.burn.targets.length > 0) {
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
  const line = goalLine(choice.goal, preview);
  if (line) out.push({ k: 'text', size: 15, tone: line.tone, text: line.text });
  return out;
}

export function goalLine(
  goal: AttackGoal,
  preview: GoalPreview | undefined,
): { text: string; tone: 'ink' | 'bad' | 'gold' } | null {
  if (goal === 'capture')
    return { tone: 'ink', text: 'لو كسبت، الإقليم يبقى ليك أو صاحب العاصمة يبقى تابع ليك.' };
  if (goal === 'siege' && !preview?.blocked)
    return { tone: 'ink', text: 'حصار: تقطع الأكل عن الإقليم لحد ما يستسلم. الجيش يفضل حواليه.' };
  if (!preview || preview.goal !== goal) return { tone: 'ink', text: 'بنحسب الأثر المتوقع…' };
  if (preview.blocked === 'plunder_protected')
    return { tone: 'bad', text: 'مخازن العاصمة محمية فترة بعد آخر نهب.' };
  if (preview.blocked === 'burn_no_target')
    return { tone: 'bad', text: 'مفيش حاجة تتحرق هنا: لازم مبنى برّه السور أو موقع فيه عمال.' };
  if (preview.plunder?.total === 0)
    return { tone: 'ink', text: 'لو المخازن فضلت زي دلوقتي، مش هترجع بحاجة.' };
  if (preview.blocked) return { tone: 'bad', text: 'الغرض ده مينفعش على الهدف ده.' };
  if (goal === 'plunder' && preview.plunder)
    return {
      tone: 'gold',
      text: `نهب: لو غلبت الحامية تاخد حوالي ${takenText(preview.plunder.taken)}. صاحبها يفضل معاه جزء، والإقليم مش بيتاخد.`,
    };
  if (goal === 'burn' && preview.burn)
    return {
      tone: 'gold',
      text: `حرق ${burnTargetName(preview.burn.target)}: يطلع أقل إنتاج لحد ما صاحبه يصلّحه. جيش كبير يحرقه خالص، جيش مكسور يلسعه بس.`,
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
