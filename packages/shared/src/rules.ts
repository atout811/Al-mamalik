/**
 * Plain-language explanations of rules players kept stumbling over (playtest round 2). The server puts them
 * in refusals, the bot prints them in help and `costs`, and the app has Arabic twins of the same ideas.
 */
import { BUILDINGS, type BuildingId } from './config/buildings.ts';
import { ARMY_ABROAD_UPKEEP_MULTIPLIER, ARMY_ABROAD_UPKEEP_RESOURCES } from './config/units.ts';
import { PLACED_BUILDINGS } from './config/capitalSite.ts';
import { REGION_DEFENCE } from './config/regionField.ts';
import { RESOURCES, type ResourceId } from './config/resources.ts';
import { MS_PER_HOUR } from './resources/currentAmount.ts';
import { TERRAINS } from './config/terrain.ts';

const resourceName = (id: ResourceId) => RESOURCES.find((r) => r.id === id)?.nameEn.toLowerCase() ?? id;
const list = (items: readonly string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;

export type RegionOwner =
  | { kind: 'own'; kingdomId: string; name: string }
  | { kind: 'player'; kingdomId: string; name: string }
  | { kind: 'bandits'; kingdomId: null; name: null }
  | { kind: 'empty'; kingdomId: null; name: null };

/** Who holds a region, as the march preview, scout and map name it: a kingdom with its name, bandits, or nobody. */
export function describeOwner(
  region: { ownerKingdomId: string | null; ownerName: string | null; banditTroops: number },
  myKingdomId: string,
): RegionOwner {
  if (region.ownerKingdomId) {
    const name = region.ownerName ?? '?';
    return region.ownerKingdomId === myKingdomId
      ? { kind: 'own', kingdomId: region.ownerKingdomId, name }
      : { kind: 'player', kingdomId: region.ownerKingdomId, name };
  }
  return region.banditTroops > 0
    ? { kind: 'bandits', kingdomId: null, name: null }
    : { kind: 'empty', kingdomId: null, name: null };
}

/** Where a building may stand, in one sentence. */
export function locationRule(id: BuildingId): string {
  const def = BUILDINGS[id];
  const where =
    def.location === 'capital'
      ? 'in the capital only'
      : def.location === 'region'
        ? 'in an outer region, never in the capital'
        : 'in any region you own';
  if (!def.production) return `${def.nameEn}: build ${where}.`;
  const land = def.production.map((p) => {
    const name = TERRAINS[p.terrain].nameEn.toLowerCase();
    return `${name}${p.requiresIron ? ' that has iron' : ''} (makes ${resourceName(p.resource)})`;
  });
  const capital = PLACED_BUILDINGS[id]
    ? ` In the capital, place it on or within two cells of a ${PLACED_BUILDINGS[id].deposit} deposit; closer to the deposit and the stockpile, inside the walls, makes more.`
    : '';
  return `${def.nameEn}: build ${where}, on ${list(land)}.${capital}`;
}

/** Why an army outside your land costs more, for the march preview and the unit price lines. */
export function abroadReason(): string {
  const names = ARMY_ABROAD_UPKEEP_RESOURCES.map(resourceName).join(' and ');
  return `Troops outside your own regions eat ${ARMY_ABROAD_UPKEEP_MULTIPLIER}x ${names}, because supplies have to be carried from home. Pay does not change.`;
}

/** What the words in a battle estimate mean. */
export const ODDS_GLOSSARY: Readonly<Record<string, string>> = {
  favorable: 'every simulated fight against the visible defence was a win for you',
  uncertain: 'some simulated fights were wins and some were losses; expect a costly, close fight',
  unfavorable: 'every simulated fight was a loss; adding troops or archers is needed before you go',
  unknown: 'defence is unknown; the possible range uses public limits and gives no reliable odds',
  friendly: 'the region is yours; the army just moves in and stands there',
  bandits: 'neutral land held by bandits; their numbers are a public range that grows over time',
  adjacent: 'a paid border sighting; the troop range is rough and may change',
  last_seen: 'a rival region you fought in before; this is what you saw then, not what is there now',
};

/** Region stances for outposts (not the capital). */
export const STANCE_WORDS: Readonly<Record<string, string>> = {
  hold: 'the garrison fights to the last man where it stands',
  delay: `the garrison fights, then retreats to the nearest reachable friendly region at ${REGION_DEFENCE.fallbackLossPct}% losses`,
  ambush: 'the garrison hides and strikes first in forest and mountain regions',
};

/** Capital defence rules. */
export const RULE_WORDS: Readonly<Record<string, string>> = {
  reserve_to_breach: 'if the wall or gate is broken, the reserve troops run to the gap',
  archers_hunt_siege: 'archers shoot siege machines (rams, catapults, ladders) before anything else',
  knights_sortie: 'knights ride out to hit siege machines when their escort is thin',
};

/** What "exposed" means. */
export const EXPOSURE_WORDS =
  'Exposed: a region of yours that touches another kingdom and has no troops standing in it. Anyone can walk in and take it, and you only get a few hours of warning. Leave a garrison (march with --leave, or train and keep some troops there).';

/** What the reserve is. */
export const RESERVE_WORDS =
  'Reserve: troops standing in the capital that are not assigned to the wall or the gate. They count as defenders where they stand. Rule reserve_to_breach sends them to a broken wall.';

/** Latest observation age, in whole game hours. */
export const intelAgeHours = (seenAt: number, now: number) =>
  Math.floor(Math.max(0, now - seenAt) / MS_PER_HOUR);
