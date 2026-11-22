import { marchResult, unitTotal, type Completion } from '@mamalik/shared';
import type { KingdomView } from '../api.ts';
import type { SfxName } from './tsAssets.ts';

type MarchMoment = {
  kind: 'march';
  id: string;
  at: number;
  line: string;
  regionId: string;
  nextRegionId: string;
  armyId: string;
};
type ArrivalMoment = { kind: 'arrival'; id: string; at: number; line: string };
type BattleMoment = Extract<Completion, { kind: 'battle' }> & { arrival?: boolean };
export type Moment = Exclude<Completion, { kind: 'battle' }> | BattleMoment | MarchMoment | ArrivalMoment;
export type MapMoment = Extract<Moment, { regionId: string }>;
type Snapshot = Pick<
  KingdomView,
  'results' | 'queue' | 'fort' | 'training' | 'armies' | 'incoming' | 'sieges'
>;

export function momentCue(moment: Moment): SfxName {
  switch (moment.kind) {
    case 'build':
    case 'fort':
      return 'buildDone';
    case 'battle':
      return moment.won ? 'win' : 'lose';
    case 'settle':
      return 'win';
    case 'train':
      return 'draw';
    default:
      return moment.kind;
  }
}

/** Compare confirmed snapshots. Initial history, rerenders and an expired client countdown are silent. */
export function newFeedback(
  before: Snapshot,
  after: Snapshot,
  serverNow: number,
  regionName: (id: string) => string,
): { starts: SfxName[]; moments: Moment[] } {
  const oldResults = new Set(before.results.map(({ id }) => id));
  const moments: Moment[] = after.results.filter(({ id }) => !oldResults.has(id)).reverse();
  const starts: SfxName[] = [];
  const started = (
    old: readonly { id: string; status: string }[],
    next: readonly { id: string; status: string }[],
  ) =>
    next.some(
      (entry) =>
        entry.status === 'in_progress' &&
        !old.some((previous) => previous.id === entry.id && previous.status === 'in_progress'),
    );
  if (
    started(before.queue, after.queue) ||
    (after.fort.order && before.fort.order?.id !== after.fort.order.id)
  )
    starts.push('buildStart');
  if (started(before.training, after.training)) starts.push('train');

  const oldArmies = new Set(before.armies.filter((army) => army.status === 'marching').map(({ id }) => id));
  const armies = new Set(after.armies.filter((army) => army.status === 'marching').map(({ id }) => id));
  for (const army of after.armies) {
    const [regionId, nextRegionId] = army.path ?? [];
    if (
      oldArmies.has(army.id) ||
      army.status !== 'marching' ||
      army.departsAt === null ||
      !regionId ||
      !nextRegionId ||
      !army.targetRegionId
    )
      continue;
    const troops = unitTotal(army.units);
    moments.push({
      kind: 'march',
      id: `march:${army.id}:${army.departsAt}`,
      at: army.departsAt,
      regionId,
      nextRegionId,
      armyId: army.id,
      line: marchResult(troops, regionName(army.targetRegionId)),
    });
  }

  const incoming = new Set(after.incoming.map(({ armyId }) => armyId));
  const arrivals = [
    ...before.armies
      .filter((a) => a.status === 'marching' && !armies.has(a.id))
      .map((a) => ({
        id: a.id,
        regionId: a.targetRegionId,
        at: a.arrivesAt,
        ours: true,
      })),
    ...before.incoming
      .filter((a) => !incoming.has(a.armyId))
      .map((a) => ({
        id: a.armyId,
        regionId: a.targetRegionId,
        at: a.arrivesAt,
        ours: false,
      })),
  ];
  for (const { id, regionId, at, ours } of arrivals) {
    if (!regionId || at === null || at > serverNow) continue;
    const battle = moments.find((m) => m.kind === 'battle' && m.regionId === regionId && m.at === at);
    if (battle?.kind === 'battle') {
      // Replace the result object rather than mutating a server snapshot.
      moments[moments.indexOf(battle)] = { ...battle, arrival: true };
    } else if (
      (ours && after.armies.some((a) => a.status === 'stationed' && a.regionId === regionId)) ||
      after.sieges.some((s) => s.regionId === regionId && s.startedAt === at)
    ) {
      moments.push({
        kind: 'arrival',
        id: `arrival:${id}:${at}`,
        at,
        line: `${ours ? 'جيشك وصل لـ' : 'جيش العدو وصل لـ'} ${regionName(regionId)}`,
      });
    }
  }
  return { starts, moments: moments.sort((a, b) => a.at - b.at) };
}
