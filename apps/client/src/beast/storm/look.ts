/** The storm's corridor in pictures and words. */
import { foeArt, kindArt } from '../den/camp.ts';
import { icon } from '../turns/moves.ts';
import type { Look } from '../corridor/look.ts';
import { BOLT } from './sky.ts';
import { SAYS, STAGES } from './words.ts';

export const STORM_LOOK: Look = {
  power: 'storm',
  path: SAYS.path,
  beast: SAYS.beast,
  foe: SAYS.her,
  stages: STAGES,
  painted: ['road-pass', 'road-open', 'yard', 'entry'],
  pictures: [kindArt('barricade'), foeArt('raider'), kindArt('pen'), foeArt('chief'), 'beast-body'],
  sign: BOLT,
  lent: SAYS.lent,
  tried: SAYS.tried,
  triumph: 'وقّعتها!',
  owned: 'قدرة العاصفة بقت بتاعتك لآخر الموسم.',
  worn: 'اللي نقص منها هيفضل ناقص المرة الجاية.',
  warns: [
    { icon: BOLT, text: 'لو السما منوّرة عليها، اضرب اللي رافعاه من قريب، وإلا هتشرب الصاعقة.' },
    { icon: icon('sanad'), text: 'لو منوّرة عليك، امسكها عندك والصاعقة تيجي فيها.' },
    { icon: BOLT, text: 'معاك عاصفة واحدة. الزرار على الشمال.' },
  ],
  does: { shoela: SAYS.rain },
  shade: 0x0e1230,
};
