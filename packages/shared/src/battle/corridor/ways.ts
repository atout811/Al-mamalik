/** The corridors that are built, by the power at their end. `CORRIDOR.built` says which of them can be walked. */
import type { PowerId } from '../../config/powers.ts';
import { domeWay } from './dome.ts';
import type { Way, Ways } from './engine.ts';
import { netWay } from './net.ts';
import { reaperWay } from './reaper.ts';
import { stormWay } from './storm.ts';

export const WAYS: Ways = { storm: stormWay, dome: domeWay, reaper: reaperWay, net: netWay };
export function wayOf(power: PowerId): Way {
  const way = WAYS[power];
  if (!way) throw new Error(`no such corridor yet: ${power}`);
  return way;
}
