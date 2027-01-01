/** The four powers in the player's words, and choosing one before a battle. */
import type Phaser from 'phaser';
import { POWER_IDS, powersFor, type CorridorView, type PowerId } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block } from '../ui/panel/blocks.ts';

export const powerIcon = (id: PowerId): string => `paint:power:${id}`;
/** For a canvas of its own, which does not load the kit's pictures. */
export const loadPowers = (scene: Phaser.Scene): void => {
  for (const id of POWER_IDS) scene.load.image(powerIcon(id), `/assets/ui/painted/icons/power-${id}.png`);
};

export const POWER_NAME: Record<PowerId, string> = {
  storm: 'العاصفة',
  dome: 'الدرع',
  reaper: 'حاصد الأرواح',
  net: 'سيد الفخاخ',
};
/** On a card under the thumb. */
export const POWER_SHORT: Record<PowerId, string> = {
  storm: 'عاصفة',
  dome: 'قبة',
  reaper: 'حاصد',
  net: 'شبكة',
};
export type PowerPlace = 'assault' | 'defence' | 'den';
export const POWER_ABOUT: Record<PowerPlace, Record<PowerId, string>> = {
  assault: {
    storm: 'صاعقة بعد ثانية على كل اللي في الدايرة',
    dome: 'قبة 4 ثواني، اللي جواها ما يتأذيش',
    reaper: 'أول فرقة تقع منهم تقوم معاك',
    net: 'شبكة توقّف اللي تحتها 6 ثواني',
  },
  defence: {
    storm: 'سحابة على مكان تختاره، تضرب أول ما حد يدخل تحتها',
    dome: 'قبة 9 ثواني على الراية أول ما حد يقرّب منها',
    reaper: 'أول فرقة تقع من المهاجم تقوم وتحارب معاك',
    net: 'شبكة مستخبية، توقّف أول ناس تقرّب منها 5 ثواني',
  },
  den: {
    storm: 'على مكان تختاره: تكسر منه وتوقّع من اللي فيه',
    dome: 'ضربتهم الجاية ما تأذيش حد',
    reaper: 'أول مكان يقع، ناسه يقوموا ويقفوا قدام جيشك',
    net: 'مكان تختاره ما يضربش الدور ده، واللي فيه يقعوا أسرع',
  },
};

/** What goes along if he says nothing: a power of his own, never the one he has for a single battle. */
export const usualPower = (all: readonly CorridorView[] | undefined): PowerId | null =>
  powersFor(all ?? []).find((p) => !p.once)?.id ?? null;

/** The row on the sheet of a battle that waits; nothing for a kingdom without a power. */
export function powerBlocks(o: {
  corridors: readonly CorridorView[] | undefined;
  place: PowerPlace;
  picked: PowerId | null;
  onPick: (id: PowerId | null) => void;
}): Block[] {
  const mine = powersFor(o.corridors ?? []);
  if (!mine.length) return [];
  const once = mine.find((p) => p.id === o.picked)?.once;
  return [
    {
      k: 'card',
      title: 'قدرة المملكة',
      children: [
        {
          k: 'chips',
          items: [
            ...mine.map((p) => ({
              label: POWER_NAME[p.id],
              icon: powerIcon(p.id),
              on: p.id === o.picked,
              onTap: () => o.onPick(p.id),
            })),
            { label: 'من غير', on: o.picked === null, onTap: () => o.onPick(null) },
          ],
        },
        {
          k: 'text',
          size: 15,
          center: true,
          text: o.picked
            ? arDigits(
                `${POWER_ABOUT[o.place][o.picked]}. ${once ? 'دي تجربة: معركة واحدة بس.' : 'مرة واحدة في المعركة.'}`,
              )
            : 'هتدخل من غير قدرة.',
        },
      ],
    },
  ];
}
