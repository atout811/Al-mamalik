/** What a monster's sheets are made of: its picture and lines of text. */
import type { BeastKind } from '@mamalik/shared';
import { markDirty } from '../ui/gameLife.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { beastArt } from './art.ts';
import { KINDS } from './kinds.ts';

/** Its picture on the first screen. The panel does not know this file, so the block loads it itself. */
export const portrait = (kind: BeastKind): Block => ({
  k: 'custom',
  h: 128,
  sig: `beast:${kind}`,
  draw: ({ scene, parent, w }) => {
    const key = `pose:${kind}`;
    const show = () => {
      if (!parent.active || !scene.textures.exists(key)) return;
      parent.add(scene.add.image(w / 2, 64, key).setDisplaySize(128, 128));
      markDirty(scene.game);
    };
    if (scene.textures.exists(key)) return show();
    scene.load.setPath('');
    scene.load.image(key, beastArt(KINDS[kind].pose));
    scene.load.once('complete', show);
    scene.load.start();
  },
});

export const line = (
  t: string,
  more: { tone?: 'good' | 'bad' | 'muted' | 'gold'; size?: number; center?: boolean } = {},
): Block => ({ k: 'text', text: t, ...more });
