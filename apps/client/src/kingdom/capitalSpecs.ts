import type { BuildingId } from '@mamalik/shared';
import { keepSpec, type KeepBlock } from './capitalIso.ts';

type Job =
  | 'home'
  | 'cargo'
  | 'bins'
  | 'crops'
  | 'timber'
  | 'stone'
  | 'ore'
  | 'paddock'
  | 'spears'
  | 'targets'
  | 'stalls'
  | 'engine'
  | 'forge'
  | 'herbs'
  | 'market'
  | 'embassy'
  | 'screen'
  | 'hall'
  | 'lookout'
  | 'redoubt';

type Profile = readonly [job: Job, width: number, depth: number, rise: number];

const profiles = {
  houses: ['home', 0.68, 0.68, 22],
  storehouse: ['cargo', 0.9, 0.52, 20],
  granary: ['bins', 0.48, 0.5, 16],
  farm: ['crops', 0.41, 0.43, 17],
  woodcutter: ['timber', 0.63, 0.49, 16],
  quarry: ['stone', 0.46, 0.43, 16],
  mine: ['ore', 0.72, 0.62, 24],
  stud_farm: ['paddock', 0.52, 0.48, 18],
  barracks: ['spears', 0.91, 0.62, 26],
  archery_range: ['targets', 0.88, 0.34, 17],
  stable: ['stalls', 0.77, 0.61, 21],
  siege_workshop: ['engine', 0.81, 0.63, 24],
  blacksmith: ['forge', 0.71, 0.67, 21],
  healer: ['herbs', 0.77, 0.62, 23],
  market: ['market', 0.91, 0.44, 19],
  embassy: ['embassy', 0.77, 0.73, 31],
  spy_den: ['screen', 0.72, 0.68, 19],
  hero_hall: ['hall', 0.86, 0.73, 32],
  watchtower: ['lookout', 0.55, 0.55, 40],
  fort: ['redoubt', 0.85, 0.78, 32],
} as const satisfies Record<Exclude<BuildingId, 'castle'>, Profile>;

const spans = [
  [66, 74, 86, 96, 108],
  [94, 108, 124, 140, 152],
] as const;

export function buildingSpec(type: BuildingId, level: number, size: number) {
  if (level < 1) return null;
  if (type === 'castle') {
    const blocks = keepSpec(level);
    return { kind: 'keep' as const, span: blocks[0].width, blocks };
  }
  const tier = level >= 7 ? 4 : level >= 4 ? 3 : level >= 3 ? 2 : level >= 2 ? 1 : 0;
  const [job, width, depth, rise] = profiles[type];
  const span = spans[size === 2 ? 0 : 1][tier] / 64;
  const base = tier >= 3 ? 4 : 0;
  const material = tier >= 3 ? 'limestone' : 'mudbrick';
  const civic = job === 'herbs' || job === 'embassy' || job === 'hall';
  const main: KeepBlock = {
    col: -span / 2,
    row: -span / 2,
    width: span * width * (tier >= 2 ? 0.72 : 1),
    depth: span * depth,
    base,
    top: base + rise + tier * 5 + (tier >= 3 ? Math.min(level, 10) - (tier === 3 ? 4 : 7) : 0),
    material,
    crown: civic && tier >= 2 ? 'glazed' : tier >= 3 || job === 'lookout' ? 'merlons' : 'parapet',
    entrance: 'hall',
  };
  const annex: KeepBlock | null =
    tier >= 2
      ? {
          col: main.col + main.width + span * 0.015,
          row: -span * 0.31,
          width: Math.min(span * 0.38, span / 2 - (main.col + main.width + span * 0.015)),
          depth: span * 0.48,
          base,
          top: main.top - (tier === 4 ? 9 : 14),
          material,
          crown: tier >= 3 && (job === 'lookout' || job === 'redoubt') ? 'merlons' : 'parapet',
        }
      : null;
  return { kind: 'plot' as const, job, tier, span, main, annex, civic };
}

export type PlotSpec = Extract<NonNullable<ReturnType<typeof buildingSpec>>, { kind: 'plot' }>;
