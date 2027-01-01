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
    const built = CORRIDOR.built.includes(c.power);
    const own = ownsPower(c);
    // One fight at a time: the others wait for it.
    const busy = !!open && open.power !== c.power;
    blocks.push({
      k: 'card',
      title: POWER_NAME[c.power],
      children: [
        {
          k: 'row',
          icon: powerIcon(c.power),
          title: own
            ? 'معاك لآخر الموسم'
            : mayTryPower(c)
              ? 'معاك لمعركة واحدة'
              : `المراحل: ${c.stage} من ${CORRIDOR.stages}`,
          subtitle: POWER_ABOUT.assault[c.power],
          h: 72,
          wrapTitle: true,
        },
        ...(own
          ? []
          : [
              {
                k: 'button' as const,
                label: !built ? 'لسه مقفول' : open?.power === c.power ? 'كمّل المعركة' : 'ادخل الدهليز',
                color: built && !busy ? ('red' as const) : ('grey' as const),
                disabled: !built || busy,
                onTap: () => o.onEnter(c.power),
              },
            ]),
      ],
    });
  }
  return {
    title: 'دهاليز القدرات',
    maxHeight: 0.9,
    blocks: blocks.map((b) => (b.k === 'text' ? { ...b, text: arDigits(b.text) } : b)),
    onClose: o.onClose,
  };
}
