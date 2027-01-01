/** What the scorpion's sheets are made of: her picture and lines of text. */
import { markDirty } from '../ui/gameLife.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { beastArt } from './art.ts';

/** Her picture on the first screen. The panel does not know this file, so the block loads it itself. */
export const PORTRAIT: Block = {
  k: 'custom',
  h: 128,
  sig: 'beast',
  draw: ({ scene, parent, w }) => {
    const show = () => {
      if (!parent.active || !scene.textures.exists('pose')) return;
      parent.add(scene.add.image(w / 2, 64, 'pose').setDisplaySize(128, 128));
      markDirty(scene.game);
    };
    if (scene.textures.exists('pose')) return show();
    scene.load.setPath('');
    scene.load.image('pose', beastArt('pose'));
    scene.load.once('complete', show);
    scene.load.start();
  },
};

export const line = (
  t: string,
  more: { tone?: 'good' | 'bad' | 'muted' | 'gold'; size?: number; center?: boolean } = {},
): Block => ({ k: 'text', text: t, ...more });
