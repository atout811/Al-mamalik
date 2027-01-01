/** The dome's corridor in pictures and words. */
import { powerIcon } from '../../powers/words.ts';
import type { Look } from '../corridor/look.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import { icon } from '../turns/moves.ts';
import { TORTOISE } from './body.ts';
import { BEAST, SAYS, STAGES } from './words.ts';

export const DOME_LOOK: Look = {
  power: 'dome',
  path: SAYS.path,
  beast: BEAST.name,
  foe: BEAST.short,
  stages: STAGES,
  painted: ['entry', 'road-pass', 'yard', 'road-open'],
  pictures: [kindArt('gate'), foeArt('brute'), kindArt('pen'), foeArt('chief'), 'beast-dome-body'],
  sign: powerIcon('dome'),
  lent: SAYS.lent,
  tried: SAYS.tried,
  triumph: BEAST.won,
  owned: 'قدرة الدرع بقت بتاعتك لآخر الموسم.',
  worn: BEAST.worn,
  warns: [
    { icon: powerIcon('dome'), text: BEAST.warns[0] },
    { icon: icon('sanad'), text: BEAST.warns[1] },
    { icon: powerIcon('dome'), text: BEAST.warns[2] },
  ],
  shade: 0x0c2326,
  body: TORTOISE,
};
