/**
 * The people sheet (M5 step 4): the popularity meter with its plus and minus reasons, and the three controls
 * (taxes, food rations, festival). Plain data for the panel scene; every tap is a server command.
 */
import {
  FESTIVALS,
  FESTIVAL_KINDS,
  RATIONS,
  RATION_LEVELS,
  RESOURCES,
  TAXES,
  TAX_LEVELS,
  type FestivalKind,
  type Mood,
  type PopularityReasonKind,
  type RationLevel,
  type TaxLevel,
} from '@mamalik/shared';
import type { PeopleView } from '../api.ts';
import { formatDeadline } from '../format.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';
import type { Block, Tone } from '../ui/panel/blocks.ts';

const n = (v: number, digits = 0) =>
  v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v), digits)}`;

export const MOOD_WORDS: Record<Mood, string> = {
  thrilled: 'فرحانين جداً',
  happy: 'مبسوطين',
  content: 'راضيين',
  unhappy: 'زعلانين',
  angry: 'غضبانين',
};

const REASON_WORDS: Record<PopularityReasonKind, string> = {
  tax: 'الضرايب',
  ration: 'حصة الأكل',
  festival: 'المهرجان شغال',
  defeat: 'هزيمة قريبة',
  famine: 'مجاعة (الأكل خلص)',
  crowding: 'البيوت زحمة',
  administration: 'إدارة الأقاليم الزيادة',
  layout: 'ترتيب المدينة',
  grace: 'رجعنا للعادي لأنك غايب',
};

/** One short line for a reason: "+20 الضرايب" in the right colour. */
export function reasonLines(people: PeopleView): { text: string; tone: Tone }[] {
  return people.reasons.map((r) => {
    const label =
      r.kind === 'tax'
        ? `${REASON_WORDS.tax}: ${TAXES[people.effectiveTax].nameAr}`
        : r.kind === 'ration'
          ? `${REASON_WORDS.ration}: ${RATIONS[people.effectiveRation].nameAr}`
          : REASON_WORDS[r.kind];
    return r.kind === 'grace'
      ? { text: label, tone: 'muted' as const }
      : { text: `${label} (${signed(r.value)})`, tone: r.value >= 0 ? ('good' as const) : ('bad' as const) };
  });
}

/** The meter: a bar from angry (right, red) to thrilled (left, green) with a marker and a dash for the target. */
function meterBlock(people: PeopleView): Block {
  return {
    k: 'custom',
    h: 54,
    sig: `${Math.round(people.popularity)}|${Math.round(people.target)}|${people.mood}`,
    draw: ({ scene, parent, w }) => {
      const g = scene.add.graphics();
      const barH = 18;
      const y = 22;
      const zones = [0x9b2a22, 0xd9733a, 0xe8c24a, 0x9cc24d, 0x3fae49];
      const zw = w / zones.length;
      g.fillStyle(0x1d2733, 1).fillRoundedRect(-2, y - 2, w + 4, barH + 4, 8);
      zones.forEach((c, i) => {
        // right to left: 0 on the right, 100 on the left
        g.fillStyle(c, 1).fillRect(w - (i + 1) * zw, y, zw + 0.5, barH);
      });
      const at = (v: number) => w - (Math.min(100, Math.max(0, v)) / 100) * w;
      const mx = at(people.popularity);
      g.fillStyle(0xfff6dc, 1).fillTriangle(mx - 8, y - 12, mx + 8, y - 12, mx, y + 2);
      g.lineStyle(2, 0x1d2733, 1).strokeTriangle(mx - 8, y - 12, mx + 8, y - 12, mx, y + 2);
      const tx = at(people.target);
      g.fillStyle(0xfff6dc, 0.9).fillRect(tx - 1.5, y, 3, barH);
      parent.add(g);
      parent.add(
        kitText(scene, w / 2, 8, `${n(people.popularity)}% · ${MOOD_WORDS[people.mood]}`, {
          size: 16,
          bold: true,
          color: COLORS.ink,
          align: 'center',
        }),
      );
    },
  };
}

export interface PeopleActions {
  setTax: (tax: TaxLevel) => void;
  setRation: (ration: RationLevel) => void;
  festival: (kind: FestivalKind) => void;
}

export function growthHintBlocks(
  population: number,
  populationCap: number,
  rate: number,
  busy: boolean,
  lowerTax: () => void,
): Block[] {
  if (rate > 0 || population >= populationCap) return [];
  return [
    { k: 'text', size: 15, tone: 'bad', text: 'الناس مش بتزيد: خفّض الضرايب أو زوّد الأكل' },
    { k: 'chips', items: [{ label: 'خفّض الضرايب', disabled: busy, onTap: lowerTax }] },
  ];
}

const costWords = (cost: Readonly<Partial<Record<string, number>>>) =>
  Object.entries(cost)
    .map(([r, v]) => `${n(v ?? 0)} ${RESOURCES.find((x) => x.id === r)?.nameAr ?? 'مورد'}`)
    .join(' + ');

export function peopleBlocks(opts: {
  people: PeopleView;
  population: number;
  populationCap: number;
  now: number;
  busy: boolean;
  /** What the player owns now, for the festival buttons. */
  stock: Readonly<Record<string, number>>;
  act: PeopleActions;
}): Block[] {
  const { people, now, busy, act } = opts;
  const rate = people.populationChangePerHour;
  const taxPerHour = (t: TaxLevel) => TAXES[t].goldPerPerson * opts.population;
  const eatPerHour = (r: RationLevel) => RATIONS[r].foodFactor * 0.1 * opts.population;
  const blocks: Block[] = [
    meterBlock(people),
    {
      k: 'text',
      size: 15,
      tone: 'muted',
      text: `الناس ${n(opts.population)} من ${n(opts.populationCap)}${
        rate ? ` · ${rate > 0 ? 'بيزيدوا' : 'بيمشوا'} ${n(Math.abs(rate), 1)} في الساعة` : ' · ثابتين'
      }`,
    },
    ...growthHintBlocks(opts.population, opts.populationCap, rate, busy, () => act.setTax('low')),
    ...reasonLines(people).map((l): Block => ({ k: 'text', size: 15, tone: l.tone, text: l.text })),
    { k: 'heading', text: 'الضرايب' },
    {
      k: 'chips',
      items: TAX_LEVELS.map((t) => ({
        label: TAXES[t].nameAr,
        on: people.tax === t,
        disabled: busy,
        onTap: () => act.setTax(t),
      })),
    },
    {
      k: 'text',
      size: 14,
      tone: 'muted',
      text: `دهب في الساعة (${signed(taxPerHour(people.tax), 1)}) · الرضا (${signed(TAXES[people.tax].popularity)})`,
    },
    { k: 'heading', text: 'الأكل' },
    {
      k: 'chips',
      items: RATION_LEVELS.map((r) => ({
        label: RATIONS[r].nameAr,
        on: people.ration === r,
        disabled: busy,
        onTap: () => act.setRation(r),
      })),
    },
    {
      k: 'text',
      size: 14,
      tone: 'muted',
      text: `الأكل في الساعة (${n(eatPerHour(people.ration), 1)}) · الرضا (${signed(RATIONS[people.ration].popularity)})`,
    },
  ];
  if (people.graceEndsAt && people.graceEndsAt > now)
    blocks.push({
      k: 'text',
      size: 14,
      tone: 'gold',
      text: `الإعداد القاسي بيرجع عادي ${formatDeadline(people.graceEndsAt, now)} لو مارجعتش (عشان ماتخسرش شعبك وانت غايب).`,
    });
  blocks.push({ k: 'heading', text: 'المهرجان' });
  if (people.festival) {
    blocks.push({
      k: 'text',
      size: 15,
      tone: 'good',
      text: `${FESTIVALS[people.festival.kind].nameAr} شغال · بيخلص ${formatDeadline(people.festival.until, now)}`,
    });
  } else {
    blocks.push({
      k: 'buttons',
      items: FESTIVAL_KINDS.map((kind) => {
        const def = FESTIVALS[kind];
        const poor = Object.entries(def.cost).some(([r, v]) => (opts.stock[r] ?? 0) < (v ?? 0));
        return {
          label: `${def.nameAr} +${n(def.popularity)}`,
          color: 'red' as const,
          disabled: busy || poor,
          onTap: () => act.festival(kind),
        };
      }),
    });
    blocks.push({
      k: 'text',
      size: 13,
      tone: 'muted',
      text: FESTIVAL_KINDS.map(
        (k) => `${FESTIVALS[k].nameAr}: ${costWords(FESTIVALS[k].cost)} · ${n(FESTIVALS[k].hours)} ساعة`,
      ).join('\n'),
    });
  }
  return blocks;
}

/** The compact card on the map: mood and meter in two lines. */
export function peopleChip(people: PeopleView): Block[] {
  return [
    {
      k: 'row',
      title: `الشعب · ${MOOD_WORDS[people.mood]}`,
      value: `${n(people.popularity)}%`,
      h: 46,
    },
  ];
}
