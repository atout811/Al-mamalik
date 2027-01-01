/** The list of the corridors: one for each power, how far this kingdom has come, and the way in. */
import { CORRIDOR, mayTryPower, ownsPower, type PowerId, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { formatDuration } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { POWER_ABOUT, POWER_NAME, powerIcon } from './words.ts';

/** In the menu: what he has, or how far he is. */
export function corridorsRow(map: SeasonMapView): string {
  const all = map.corridors ?? [];
  if (map.corridorNow?.open) return 'عندك معركة مفتوحة';
  const mine = all.filter(ownsPower);
  if (mine.length) return `معاك: ${mine.map((c) => POWER_NAME[c.power]).join('، ')}`;
  return 'كل دهليز آخره قدرة لمملكتك';
}

/** "يوم 1 بيفتح أول مرحلتين، ..." from the config, so that the words follow the numbers. */
export function opening(): string {
  const days = [...new Set<number>(CORRIDOR.opensOn)];
  return `${days
    .map((d) => {
      const at = CORRIDOR.opensOn.flatMap((x, i) => (x === d ? [i + 1] : []));
      const beast = at.includes(CORRIDOR.stages);
      return `يوم ${d}: ${beast ? 'الوحش' : `${at.length > 1 ? 'المرحلتين' : 'المرحلة'} ${at.join(' و')}`}`;
    })
    .join('، ')}.`;
}

export function corridorsSheet(o: {
  readonly map: SeasonMapView;
  readonly now: number;
  readonly onEnter: (power: PowerId) => void;
  readonly onClose: () => void;
}): PanelModel {
  const { map } = o;
  const open = map.corridorNow?.open;
  const blocks: Block[] = [
    {
      k: 'text',
      size: 16,
      center: true,
      text: `كل دهليز ${CORRIDOR.stages} مراحل، وآخره وحش بيحرس قدرة. اللي يوقّعه ياخدها لآخر الموسم. ${opening()} جنودك ما بيموتوش هنا.`,
    },
  ];
  const walks = map.corridorNow?.walks ?? [];
  for (const c of map.corridors ?? []) {
    const wait = (map.corridorNow?.opensAt[c.stage] ?? 0) - o.now;
    const here = open?.power === c.power;
    // One fight at a time: the others wait for it.
    const may = walks.includes(c.power) && !ownsPower(c) && (!open || here);
    const state = ownsPower(c)
      ? 'معاك'
      : !walks.includes(c.power)
        ? 'لسه مقفول'
        : here
          ? 'معركة مفتوحة'
          : mayTryPower(c)
            ? 'معاك لمعركة واحدة'
            : c.stage
              ? `عدّيت ${c.stage} من ${CORRIDOR.stages}`
              : 'ابدأ';
    blocks.push({
      k: 'row',
      icon: powerIcon(c.power),
      title: arDigits(`${POWER_NAME[c.power]} · ${state}`),
      subtitle: arDigits(
        may && !here && wait > 0
          ? `${c.stage === CORRIDOR.stages - 1 ? 'الوحش بيظهر' : `المرحلة ${c.stage + 1} بتفتح`} بعد ${formatDuration(wait)}`
          : POWER_ABOUT.assault[c.power],
      ),
      h: 76,
      wrapTitle: true,
      ...(may ? { value: '‹', onTap: () => o.onEnter(c.power) } : {}),
    });
  }
  return {
    title: 'دهاليز القدرات',
    maxHeight: 0.9,
    blocks: blocks.map((b) => (b.k === 'text' ? { ...b, text: arDigits(b.text) } : b)),
    onClose: o.onClose,
  };
}
