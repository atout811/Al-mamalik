/** What the doors of a corridor do to a stage: `node studyDoors.ts <stage 0-4> [fights] [power]`. Fights of an average and a weak hand that look up. */
import { CORRIDOR, POWER_IDS, corridor, den } from '@mamalik/shared';

const stage = Number(process.argv[2] ?? 1);
const fights = Number(process.argv[3] ?? 40);
const power = POWER_IDS.find((p) => p === process.argv[4]) ?? 'storm';
const ARMIES = {
  '3 kinds': den.share(['sanad', 'haddam', 'watar'], 100),
  '4 kinds': den.share(['sanad', 'sakhr', 'haddam', 'watar'], 100),
  '5 kinds': den.share(['sanad', 'sakhr', 'haddam', 'barq', 'balsam'], 100),
};
for (const hand of ['average', 'weak'] as const)
  for (const [name, army] of Object.entries(ARMIES)) {
    const won = (troops: den.Muster, more = {}) =>
      Math.round(
        (100 *
          Array.from({ length: fights }, (_, i) =>
            corridor.fight(troops, stage, corridor.PLAYERS[hand], 'watches', 1 + i * 7919, {
              power,
              ...more,
            }),
          ).filter((r) => r.won).length) /
          fights,
      );
    const hero = army.map((t) =>
      t.squad === 'haddam' ? { ...t, level: 1 + CORRIDOR.doors.hero.levels } : t,
    );
    console.log(
      `stage ${stage + 1} ${hand} ${name}: plain ${won(army)}% risk ${won(army, { risk: CORRIDOR.doors.risk.harm })}% hero ${won(hero)}%`,
    );
  }
