/** The characters' skills in the player's words (`BAL-02`). The numbers come from the rules. */
import type Phaser from 'phaser';
import { ASSAULT_SKILL, DEN_SKILL, SANAD_SKILLS, type SkillId } from '@mamalik/shared';

export const skillIcon = (id: SkillId): string => `paint:skill:${id}`;
/** For a canvas of its own, which does not load the kit's pictures. */
export const loadSkills = (scene: Phaser.Scene): void => {
  for (const id of SANAD_SKILLS) scene.load.image(skillIcon(id), `/assets/ui/painted/icons/skill-${id}.png`);
};

export const SKILL_NAME: Record<SkillId, string> = {
  cover: 'ساتر السهام',
  stop: 'صدّ الخيل',
  shove: 'دفعة البداية',
  banner: 'حارس الراية',
};
/** Over him when it does its work. */
export const SKILL_SHOUT: Record<SkillId, string> = {
  cover: 'ساتر!',
  stop: 'صدّ الخيل!',
  shove: 'زقّهم!',
  banner: 'ثابت عند الراية!',
};
const share = (n: number): string => `${Math.round(n * 100)}%`;
const less = (left: number): string => share(1 - left);
const seconds = (ms: number): string =>
  ms === 1000 ? 'ثانية' : ms === 1500 ? 'ثانية ونص' : ms === 2000 ? 'ثانيتين' : `${ms / 1000} ثواني`;
/** What it does where land is fought over, on either side, and where bandits are. */
export const SKILL_ABOUT: Record<SkillId, { readonly land: string; readonly den: string }> = {
  cover: {
    land: `السهام والنار أضعف ${less(ASSAULT_SKILL.cover.share)} عليه وعلى اللي جنبه`,
    den: `السهام أضعف ${less(DEN_SKILL.cover.share)} على الجيش كله`,
  },
  stop: {
    land: `خيلهم لو دخلت فيه تقف ${seconds(ASSAULT_SKILL.stop.daze)} وما تأذيش`,
    den: `وهو قدام، الهجمة اللي صدّيتها صح يعدّي منها ${share(DEN_SKILL.stop.perfect)}`,
  },
  shove: {
    land: `أول خبطة لكل فرقة توقّف اللي قدامها ${seconds(ASSAULT_SKILL.shove.daze)}`,
    den: 'مرة في كل مكان، ضربته السليمة توقّف اللي هيضرب',
  },
  banner: {
    land: `قريب من الراية، كل ضربة عليه أضعف ${less(ASSAULT_SKILL.banner.share)}`,
    den: `عند الزعيم، الضرب عليه وهو قدام أضعف ${less(DEN_SKILL.banner.share)}`,
  },
};
export const skillList = (ids: Iterable<SkillId>): string =>
  [...new Set(ids)].map((id) => SKILL_NAME[id]).join('، ');
