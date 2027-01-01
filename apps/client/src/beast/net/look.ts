/** The net's corridor in pictures and words. */
import { powerIcon } from '../../powers/words.ts';
import type { Look } from '../corridor/look.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import { PLANT } from './body.ts';
import { ROPE } from './ropes.ts';
import { BEAST, SAYS, STAGES } from './words.ts';

export const NET_LOOK: Look = {
  power: 'net',
  path: SAYS.path,
  beast: BEAST.name,
  foe: BEAST.short,
  stages: STAGES,
  painted: ['entry', 'road-open', 'yard', 'road-pass'],
  pictures: [kindArt('gate'), foeArt('brute'), kindArt('wall'), foeArt('chief'), 'beast-net-body'],
  sign: powerIcon('net'),
  lent: SAYS.lent,
  tried: SAYS.tried,
  triumph: BEAST.down,
  owned: SAYS.owned,
  worn: BEAST.worn,
  warns: [
    { icon: ROPE.wrap, text: BEAST.warnWeb },
    { icon: ROPE.spread, text: BEAST.warnThrow },
    { icon: powerIcon('net'), text: SAYS.button },
  ],
  shade: 0x21180e,
  body: PLANT,
};
