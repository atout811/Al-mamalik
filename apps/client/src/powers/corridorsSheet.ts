/** The list of the corridors: one for each power, how far this kingdom has come, and the way in. */
import { CORRIDOR, mayTryPower, ownsPower, type PowerId, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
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

export function corridorsSheet(o: {
  readonly map: SeasonMapView;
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
      text: 'كل دهليز 5 مراحل، وآخره وحش بيحرس قدرة. اللي يوقّعه ياخدها لآخر الموسم. جنودك ما بيموتوش هنا.',
    },
  ];
  for (const c of map.corridors ?? []) {
    const here = open?.power === c.power;
    // One fight at a time: the others wait for it.
    const may = CORRIDOR.built.includes(c.power) && !ownsPower(c) && (!open || here);
    const state = ownsPower(c)
      ? 'معاك'
      : !CORRIDOR.built.includes(c.power)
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
      subtitle: arDigits(POWER_ABOUT.assault[c.power]),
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
