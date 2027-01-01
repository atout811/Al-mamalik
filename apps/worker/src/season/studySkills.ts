/**
 * What each pair of a character's skills is worth, by bots. `tsx src/season/studySkills.ts assault <attacker|defender> <pair> [seeds]`
 * or `tsx src/season/studySkills.ts den <hand> <pair> [fights]`; a pair is `cover+stop`, one skill, or `none`.
 */
import { assault, den, type SkillId } from '@mamalik/shared';

const [where = 'assault', who = 'attacker', pair = 'none', n = '12'] = process.argv.slice(2);
const mine = pair === 'none' ? [] : (pair.split('+') as SkillId[]);
if (where === 'assault') {
  const { CAMPS, CAMP_IDS, HABITS, fight } = assault;
  // Sanad among others, in different company; the same armies on both sides.
  const armies: assault.Army[] = [
    { shieldbearer: 32, swordsman: 16, archer: 32, hakim: 16 },
    { shieldbearer: 16, swordsman: 16, archer: 16, halberdier: 16, cavalry: 16, hakim: 16 },
    { shieldbearer: 32, cavalry: 32, sapper: 16, swordsman: 16 },
  ];
  const lands = ['plain', 'forest', 'mountain', 'river'] as const;
  const out: string[] = [];
  let all = 0;
  let won = 0;
  for (const camp of CAMP_IDS) {
    let w = 0;
    let m = 0;
    armies.forEach((army, a) =>
      lands.forEach((terrain, l) => {
        for (const habit of Object.values(HABITS))
          for (let s = 0; s < Number(n); s++) {
            const skills = { shieldbearer: mine };
            const other = armies[(a + 1 + (s % 2)) % armies.length] as assault.Army;
            const setup: assault.Setup = {
              plan: CAMPS[camp],
              terrain,
              attack: { army: who === 'attacker' ? army : other, ...(who === 'attacker' ? { skills } : {}) },
              defence: { army: who === 'attacker' ? other : army, ...(who === 'attacker' ? {} : { skills }) },
            };
            m++;
            if (fight(setup, 5000 + a * 977 + l * 131 + s, habit).won === (who === 'attacker')) w++;
          }
      }),
    );
    all += m;
    won += w;
    out.push(`${camp} ${Math.round((100 * w) / m)}`);
  }
  console.log(`${who} ${pair.padEnd(13)} ${((100 * won) / all).toFixed(1)}%  [${out.join(', ')}] n=${all}`);
} else {
  const armies = [
    ['sanad', 'sakhr', 'haddam', 'barq', 'balsam'],
    ['sanad', 'haddam', 'watar', 'balsam'],
    ['sanad', 'barq', 'shoela'],
  ] as den.Squad[][];
  const all = armies.map((a) =>
    den.rate(
      den.share(a).map((t) => (t.squad === 'sanad' ? { ...t, skills: mine } : t)),
      den.HANDS[who as 'average'],
      den.reads,
      Number(n),
      100,
    ),
  );
  const mean = (f: (r: (typeof all)[number]) => number) => all.reduce((s, r) => s + f(r), 0) / all.length;
  console.log(
    `den ${who} ${pair.padEnd(13)} ${(mean((r) => r.won + r.fled) * 100).toFixed(1)}%  men ${mean((r) => r.men).toFixed(0)}  [${all.map((r) => Math.round((r.won + r.fled) * 100)).join(', ')}]`,
  );
}
