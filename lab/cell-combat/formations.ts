import type { Fighter } from './sim.ts';
import type { UnitType } from './config.ts';
const L: Record<string, UnitType> = { S: 'sanad', K: 'sakhr', B: 'barq', W: 'watar' };
/** Four lines, front first. S shield, K spear, B horse, W archer, dot empty. */
export function parse(lines: readonly string[]): Fighter[] {
  return lines.flatMap((l, i) => [...l].flatMap((ch, c) => (L[ch] ? [{ type: L[ch], c, r: 6 + i }] : [])));
}
export const FORMATIONS: Record<string, { name: string; f: Fighter[] }> = {
  wall: { name: 'الحيطة', f: parse(['..SSS..', '..KKK..', 'B.....B', '.WW.WW.']) },
  bait: { name: 'الطُعم', f: parse(['.S.S.S.', 'B.K.K.B', '..W.W..', 'W..K..W']) },
  wings: { name: 'الجناحين', f: parse(['B.SS..B', 'B.KK..B', '.......', 'W..WW.W']) },
  storm: { name: 'السهام', f: parse(['S..S..S', '.K.K.K.', 'W.....W', '.WW.WW.']) },
};

/** The centre question: the same 4 shields, 4 spears and 4 archers, drawn five ways. */
export const CENTRE = {
  wedge: parse(['..SSS..', '..KSK..', '...KK..', '.WW.WW.']),
  line: parse(['SKSKSKS', '......K', '.......', '.WW.WW.']),
  deep: parse(['.SSSS..', '.KKKK..', '.......', '.WW.WW.']),
  /** Men pulled out to both flanks, a light centre. */
  light: parse(['S..S..S', 'K.....K', 'K.....K', '.WWSWW.']),
};
