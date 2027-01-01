/** The reaper's corridor in pictures and words. */
import { powerIcon } from '../../powers/words.ts';
import type { Look } from '../corridor/look.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import { icon } from '../turns/moves.ts';
import { SPIRIT } from './body.ts';
import { CREATURE, SAYS, STAGES } from './words.ts';

export const SCYTHE = powerIcon('reaper');

export const REAPER_LOOK: Look = {
  power: 'reaper',
  path: SAYS.path,
  beast: SAYS.beast,
  foe: SAYS.her,
  stages: STAGES,
  painted: ['entry', 'yard', 'road-open', 'road-pass'],
  pictures: [kindArt('gate'), kindArt('fence'), kindArt('pen'), foeArt('chief'), 'beast-reaper-body'],
  sign: SCYTHE,
  lent: SAYS.lent,
  tried: SAYS.tried,
  triumph: CREATURE.beaten,
  owned: 'قدرة حاصد الأرواح بقت بتاعتك لآخر الموسم.',
  worn: CREATURE.worn,
  warns: [
    { icon: icon('watar'), text: CREATURE.guards },
    { icon: SCYTHE, text: CREATURE.rule },
    { icon: SCYTHE, text: 'معاك حصاد واحد. الزرار على الشمال.' },
  ],
  shade: 0x0c2420,
  body: SPIRIT,
};
