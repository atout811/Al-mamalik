/** The row of big icons a player picks a buff or a trap from. */
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch } from './kit/index.ts';
import { buffIconKey } from './buffIcons.ts';
import type { KitChoice } from './kitChoices.ts';
import type { Block } from './panel/blocks.ts';

const TILE_H = 106;

/** `seen` is the tile whose words are shown; `picked` is the one that goes to battle (null = none). */
export function kitPicker<Id extends string>(
  id: string,
  choices: readonly KitChoice<Id>[],
  seen: Id,
  picked: Id | null,
  onTap: (c: KitChoice<Id>) => void,
): Block[] {
  const shown = choices.find((c) => c.id === seen) ?? (choices[0] as KitChoice<Id>);
  return [
    {
      k: 'custom',
      h: TILE_H,
      sig: `kit:${id}:${seen}:${picked}`,
      draw: ({ scene, parent, w, scrolled }) => {
        const gap = 8;
        const tw = Math.min(150, (w - gap * (choices.length - 1)) / choices.length);
        // Four tiles on a small phone are narrower than the ring at its full size.
        const ring = Math.min(37, tw / 2 - 3);
        const right = (w + tw * choices.length + gap * (choices.length - 1)) / 2;
        choices.forEach((c, i) => {
          const x = right - tw - i * (tw + gap);
          const on = c.id === picked;
          const tile = scene.add.container(x, 0, [
            new Patch(scene, on ? 'btnBlue' : 'paper2', 0, 0, tw, TILE_H, 0.5),
          ]);
          const g = scene.add.graphics();
          if (on) {
            g.fillStyle(0xffe27a, 0.3).fillCircle(tw / 2, 42, ring);
            g.lineStyle(3, 0xffd34e, 1).strokeCircle(tw / 2, 42, ring);
          } else if (c.id === seen) g.lineStyle(2, 0xf2c14e, 0.8).strokeCircle(tw / 2, 42, ring);
          tile.add(g);
          const img = scene.add
            .image(tw / 2, 42, buffIconKey(c.icon))
            .setDisplaySize(ring * 1.73, ring * 1.73);
          tile.add(img);
          const name = kitText(scene, tw / 2, 89, c.name, {
            size: 15,
            bold: true,
            align: 'center',
            color: COLORS.cream,
          }).setOrigin(0.5);
          if (name.width > tw - 12) name.setScale((tw - 12) / name.width);
          tile.add(name);
          const hit = scene.add.zone(tw / 2, TILE_H / 2, tw, TILE_H).setInteractive({ useHandCursor: true });
          // Only a press that began here counts: a redraw can put a new tile under a finger that is lifting.
          let held = false;
          hit.on('pointerdown', () => (held = true));
          hit.on('pointerout', () => (held = false));
          hit.on('pointerup', () => {
            const was = held;
            held = false;
            if (was && !scrolled()) onTap(c);
          });
          tile.add(hit);
          parent.add(tile);
        });
      },
    },
    {
      k: 'text',
      text: arDigits(
        shown.price ? `${shown.price === 'ببلاش' ? '' : 'بـ '}${shown.price}: ${shown.effect}` : shown.effect,
      ),
      size: 15,
      center: true,
    },
    {
      k: 'text',
      text: `العيب: ${shown.drawback}`,
      size: 14,
      tone: 'muted',
      center: true,
    },
  ];
}
