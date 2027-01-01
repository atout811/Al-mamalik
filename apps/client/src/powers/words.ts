/** The four powers in the player's words, and choosing one before a battle. */
import type Phaser from 'phaser';
import { POWER_IDS, powersFor, type CorridorView, type PowerId } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';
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

const TILE_H = 78;
/** All of them in one row, with a place for none: a picture, and its short name under it. */
function tiles(ids: readonly PowerId[], picked: PowerId | null, onPick: (id: PowerId | null) => void): Block {
  const all: readonly (PowerId | null)[] = [...ids, null];
  return {
    k: 'custom',
    h: TILE_H,
    sig: `powers:${ids.join()}:${picked ?? '-'}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const gap = 5;
      const wide = Math.min(74, (w - gap * (all.length - 1)) / all.length);
      const first = (w + wide * all.length + gap * (all.length - 1)) / 2 - wide;
      all.forEach((id, i) => {
        const x = first - i * (wide + gap);
        const on = id === picked;
        const g = scene.add.graphics();
        g.fillStyle(on ? 0x17877e : 0x3a2415, 1).fillRoundedRect(x, 0, wide, TILE_H - 2, 9);
        g.lineStyle(on ? 3 : 1.5, on ? 0xffe27a : 0x8a6a3a, 1).strokeRoundedRect(x, 0, wide, TILE_H - 2, 9);
        const name = kitText(scene, x + wide / 2, id ? 64 : TILE_H / 2, id ? POWER_SHORT[id] : 'من غير', {
          size: 13,
          bold: true,
          align: 'center',
          color: COLORS.cream,
        });
        if (name.width > wide - 6) name.setScale((wide - 6) / name.width);
        const hit = scene.add.zone(x, 0, wide, TILE_H).setOrigin(0).setInteractive({ useHandCursor: true });
        hit.on('pointerup', () => !scrolled() && onPick(id));
        parent.add([g, name, hit]);
        if (id) parent.add(scene.add.image(x + wide / 2, 30, powerIcon(id)).setDisplaySize(46, 46));
      });
    },
  };
}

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
        tiles(
          mine.map((p) => p.id),
          o.picked,
          o.onPick,
        ),
        {
          k: 'text',
          size: 15,
          center: true,
          text: o.picked
            ? arDigits(
                `${POWER_NAME[o.picked]}: ${POWER_ABOUT[o.place][o.picked]}. ${once ? 'دي تجربة: معركة واحدة بس.' : 'مرة واحدة في المعركة.'}`,
              )
            : 'هتدخل من غير قدرة.',
        },
      ],
    },
  ];
}
