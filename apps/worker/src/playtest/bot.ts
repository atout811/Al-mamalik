import {
  abroadReason,
  FESTIVAL_KINDS,
  FOOD_PER_PERSON_PER_HOUR,
  POPULARITY,
  RATION_LEVELS,
  recruitHeadroom,
  TAX_LEVELS,
  ACTIVE_MILESTONE,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyUpkeep,
  EXPOSURE_WORDS,
  locationRule,
  ODDS_GLOSSARY,
  parseUnitList,
  unitsAfterLeaving,
  previewTraining,
  RESERVE_WORDS,
  RULE_WORDS,
  STANCE_WORDS,
  DIPLOMACY,
  CAPITAL_SIEGE,
  VASSALAGE,
  SCOUTING,
  intelAgeHours,
  MERCHANT,
  MERCHANT_INPUTS,
  MERCHANT_OUTPUTS,
  merchantQuote,
  currentAmount,
  RESOURCE_IDS,
  type ResourceId,
  MS_PER_HOUR,
  type Cargo,
  type PoliticsView,
  type RegionOwner,
  describeOwner,
  describeLateGame,
  BLACKSMITH,
  CATCH_UP,
  LEADER_BOUNTY,
  SEASON_PHASES,
  buildCost,
  buildSeconds,
  economyRisks,
  rangeText,
  warOdds,
  REGION_FIELD,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  type BattleEstimate,
  type VisibleDefence,
  autoAttackDraft,
  buildAttackPlan,
  BUILDING_IDS,
  BUILDINGS,
  DEFENCE_RULE_IDS,
  FORT_KINDS,
  regionField,
  suppliedRegions,
  UNIT_IDS,
  UNITS,
  unitTotal,
  DAMAGE,
  FORTS,
  damageFactor,
  fortRepairQuote,
  repairQuote,
} from '@mamalik/shared';
import type { KingdomView } from '../../../server/src/services/kingdoms.ts';
import type { MapView } from '../../../server/src/services/map.ts';
import type { JournalView } from '../../../server/src/services/journal.ts';
import type { SeasonSummary } from '../../../server/src/services/seasons.ts';
import type { ClockView } from './clock.ts';
import { client } from './http.ts';
import {
  armyEta,
  date,
  eta,
  id,
  number,
  perHour,
  resolveId,
  resourcesLine,
  timeLine,
  units,
} from './output.ts';
import type { Notifications } from './routes.ts';

const commands = {
  'settle <region>': 'Send settlers to empty land that borders your kingdom',
  status: 'See clock, economy, queues, military, regions, score and unread alerts',
  map: 'See regions, roads, defenders and supply connections',
  'wait <gameHours>': 'Wait until this many game hours have passed (max 10 real minutes), then return',
  'scout <region> [--send]': `Read the latest intel. --send buys a fresh border sighting for ${SCOUTING.borderScoutGold} gold.`,
  'build <building> [plot] [--at col,row]':
    'Build in the capital or an owned region (plot = region ID). Farm, woodcutter, quarry and mine are built in the CAPITAL (and in regions on matching terrain): in the capital you place them yourself with --at col,row (top-left cell) on or within two cells of their deposit; output depends on the distance to the deposit and to the granary/storehouse. Without --at the server picks the best default spot.',
  people:
    'See popularity (0-100), its plus and minus reasons, taxes, rations, festival and population growth',
  'tax <gifts|low|normal|high|harsh>':
    'Set taxes: gold per person against popularity. High taxes and short rations lapse to normal after ' +
    POPULARITY.harshGraceHours +
    'h without a new order, so being away cannot ruin the capital.',
  'rations <none|half|normal|double>':
    'Set food rations: food against popularity. People eat ' +
    FOOD_PER_PERSON_PER_HOUR +
    ' food per hour at normal.',
  'sites [--all]':
    "World resource sites in your regions: crew, tools, output per hour. --all also lists rivals' staffed sites (raid targets). A staffed site works while you are away; crews come out of your people.",
  'staff <region> <siteKey> <workers> [--tools]':
    'Set the crew of one site (0 sends everyone home). --tools buys its tools once (x1.5 output; the first site you equip is half price).',
  'raid <army> <region> <siteKey> [--preview|--yes]':
    'March to raid one site of a rival region: fights the garrison like a normal attack; on a win you carry off a few hours of its output and the site stands idle, but the region stays theirs.',
  'plunder <army> <region> [--preview|--yes]':
    'March to plunder a rival region or capital: on a win you carry off a share of their stored resources (they always keep some), the region stays theirs.',
  'burn <army> <region> <target> [--preview|--yes]':
    'March to burn one target: a production building outside a capital wall (farm, woodcutter, quarry, mine) or a staffed site key. Burned things make less until repaired.',
  damage: 'What is damaged in your kingdom (buildings, sites, walls), with the repair price.',
  'repair <building:type|site:region:key|fort:col:row>':
    'Repair something damaged: costs stone and wood plus time, and the bottom group pays half.',
  'festival <feast|games>': 'Hold a festival (pays resources, boosts popularity for a while; one at a time)',
  'upgrade <building> [plot]': 'Upgrade an existing building, defaulting to the capital',
  'cancel <queueId>': 'Cancel a build or training order and refund it',
  'train <unit> <count> [--yes]':
    'Queue troops. Shows cost, upkeep, population room and any income that would go negative; --yes confirms the last case.',
  'march <army> <region> [assault|siege] [auto|flank|careful|front|plan-json] [units-json] [--leave unit:n,...] [--drop region:unit:n,...] [--preview|--betray|--yes]':
    'Show the owner, odds, travel time, upkeep and what stays behind, then send the army. --leave keeps troops where they stand (exposure warning if that empties a border region); --drop leaves a garrison in one of your own regions on the road; --preview only shows the plan; --yes confirms weak odds, a certain loss, or a new deficit.',
  'dismiss <army> <unit> <count>':
    'Send troops home for good: frees population and upkeep, no refund. Troops must be standing, not marching.',
  'recall <army>': 'Turn a marching army around on its route',
  'costs [building|unit] [level]':
    'Show costs, time, upkeep, where a building may stand, and (when the server is up) your population room',
  'garrison <rule> [wall-json] [gate-json] [posts-json] [reserve-cell-json]':
    'Assign capital wall and gate troops; the rest stay in reserve. posts-json lists wall or tower cells the wall troops stand on; reserve-cell-json is where the reserve waits',
  'fortify <kind> <col> <row> | <edit-json>': 'Add a fort piece or submit a batch of place/remove edits',
  'cancel-fort': 'Cancel the active fortification order',
  'field <region> <orders-json>': 'Assign a stance and post placements at an outpost',
  'assault <siege>': 'Assault a region you are besieging',
  'rebellion <capital-army> [unit:n,...] [--preview|--yes]':
    'Choose troops at your capital to fight the occupying garrison. Preview first; --yes declares the rebellion.',
  'defence <on|off>': `Staff open wall and gate posts automatically after ${CAPITAL_SIEGE.defenceModeAfterHours}h away.`,
  'treaty list': `See pacts and kingdom IDs. Both players earn up to ${DIPLOMACY.keptPactGoldReward} gold for keeping an agreed term.`,
  'treaty propose <kingdom> [hours]': 'Propose a non-aggression pact to another kingdom',
  'treaty accept|reject|break <pact>': `Answer a proposal or give an active pact ${DIPLOMACY.noticeHours} hours’ notice`,
  'treaty renew <pact>':
    'Renew in one step: on an active pact the first side asks and the partner answers with the same command (each pays the fee), which adds the same duration; on a pact that just ended it sends a fresh offer. Pacts never renew on their own.',
  'gift <kingdom> <resource> <amount>': 'Send a resource caravan to another kingdom',
  'trade list': 'List open offers and your shipments',
  'trade offer <give-resource> <give-amount> <want-resource> <want-amount>': 'Post a public offer',
  'trade accept|cancel <offer>': 'Accept an offer or remove your own open offer',
  'market [<sell-resource> <buy-resource> <lots>]': 'Show merchant rates or convert surplus',
  reports: 'Read recent battle results and losses',
  journal: 'Read the latest 09:00 Cairo journal',
  'read-alerts': 'Mark current notifications read',
  seasons: 'List open seasons',
  'join <season> <kingdom-name>': 'Join an open season if a slot remains',
  'profile <display-name>': 'Set your player display name',
  'share <battle>': 'Create a local battle report link',
  'unshare <battle>': 'Revoke a battle report link',
  'push-key': 'Check whether the API offers browser push',
  'push-subscribe <subscription-json>': 'Register a push subscription with the API',
  'push-unsubscribe <endpoint>': 'Remove a push subscription',
  help: 'Show commands and config names',
};

type Reply = { kingdom: KingdomView; serverNow: number };
type Request = ReturnType<typeof client>;

const quantities = (items: object) =>
  Object.entries(items)
    .map(([key, value]) => `${value} ${key}`)
    .join(', ') || 'none';
const cargo = (item: Cargo) => `${item.amount} ${item.resource}`;

interface MarchPreview {
  goal?: {
    goal: string;
    plunder?: { taken: Record<string, number>; total: number };
    burn?: { target: string; kind: string; targets: string[] };
    blocked: string | null;
  };
  raid?: {
    kind: string;
    siteKey: string;
    resource: string;
    workers: number;
    stolen: number;
    idleHours: number;
    blocked: string | null;
  };
  estimate: BattleEstimate;
  winShare: number | null;
  targetRegionId: string;
  target: {
    regionId: string;
    name: string;
    isCapital: boolean;
    owner: RegionOwner;
    occupiedByName: string | null;
    protectedUntil: number | null;
  };
  arrivesAt: number;
  travelHours: number;
  truceDelayHours: number;
  capitalWarningDelayHours: number;
  serverNow: number;
  breakPactId?: string;
  vsLeader: boolean;
  leaderBountyMultiplier: number;
  upkeep: {
    atHome: Record<string, number>;
    whileAway: Record<string, number>;
    abroad: boolean;
    surcharge: Record<string, number> | null;
    surchargeReason: string | null;
    delta: Record<string, number>;
    foodRunsOutAt: number | null;
    warnings: { resource: string; before: number; after: number; newlyNegative: boolean }[];
  };
  leftBehind: {
    regionId: string;
    name: string;
    units: Record<string, number>;
    count: number;
    exposed: boolean;
    enemyBorder: boolean;
  };
  drops: { regionId: string; name: string; units: Record<string, number>; count: number }[];
}

function intelLine(source: BattleEstimate['source'], seenAt: number | undefined, now: number) {
  if (seenAt !== undefined)
    return ` | last sighting ${intelAgeHours(seenAt, now)}h ago (${date(seenAt)} Cairo)`;
  return source === 'unknown' ? ' | never scouted' : '';
}

function showMarchPreview(result: MarchPreview) {
  const { estimate, target, upkeep, leftBehind } = result;
  const odds = warOdds(result.winShare);
  if (result.goal) {
    const g = result.goal;
    if (g.blocked) console.log(`GOAL ${g.goal} not possible: ${g.blocked}`);
    else if (g.plunder)
      console.log(
        `PLUNDER: a win carries off about ${
          Object.entries(g.plunder.taken)
            .map(([r, n]) => `${n} ${r}`)
            .join(', ') || 'nothing'
        }. The region stays with its owner.`,
      );
    else if (g.burn)
      console.log(
        `BURN ${g.burn.target} (${g.burn.kind}); reduced output until repaired. Burnable here: ${g.burn.targets.join(', ')}.`,
      );
    else if (g.goal === 'siege') console.log('SIEGE: camp at the region and cut food until it surrenders.');
    else console.log('CAPTURE: a win takes the region or subjugates its capital.');
  }
  if (result.raid) {
    const r = result.raid;
    console.log(
      r.blocked
        ? `RAID not possible: ${r.blocked}`
        : `RAID on ${r.kind} ${r.siteKey} (${r.workers} workers): a win carries off up to ${Math.round(r.stolen)} ${r.resource} and idles the site ${r.idleHours}h. The region stays with its owner.`,
    );
  }
  console.log(
    `Target: ${target.name} [${id(target.regionId)}]${target.isCapital ? ' (a capital)' : ''} | held by: ${ownerText(target.owner)}${target.occupiedByName ? ` | occupied by ${target.occupiedByName}; defeating this garrison frees the capital` : ''}`,
  );
  if (target.protectedUntil) console.log(`Capital protected until ${date(target.protectedUntil)} Cairo.`);
  if (result.vsLeader)
    console.log(
      `BOUNTY: ${target.occupiedByName ?? (target.owner.kind === 'player' ? target.owner.name : 'this kingdom')} is #1. A win here counts x${result.leaderBountyMultiplier} battle points.`,
    );
  console.log(
    `Odds: ${odds?.label ?? estimate.outlook}${estimate.outlook === estimate.source ? '' : ` [from: ${estimate.source}]`} - ${ODDS_GLOSSARY[estimate.outlook] ?? ''}${estimate.defenders ? ` | defenders ${rangeText(estimate.defenders)}` : ''}${estimate.attackerLosses ? ` | possible losses ${rangeText(estimate.attackerLosses)}` : ''}${intelLine(estimate.source, estimate.seenAt, result.serverNow)}`,
  );
  console.log(
    `Arrives ${eta(result.arrivesAt, result.serverNow)} Cairo = ${number(result.travelHours)}h on the road${result.capitalWarningDelayHours > 0 ? ` + ${number(result.capitalWarningDelayHours)}h capital warning` : ''}${result.truceDelayHours > 0.05 ? ` + ${number(result.truceDelayHours)}h night truce (armies stand still 01:00 to 09:00 Cairo, so the same trip is longer when it crosses the night)` : ''}`,
  );
  console.log(
    `Upkeep of the marching column: ${perHour(upkeep.atHome)} per hour at home${upkeep.abroad ? `, ${perHour(upkeep.whileAway)} per hour while outside your land (+${perHour(upkeep.surcharge ?? {})}). ${upkeep.surchargeReason ?? ''}` : ' (the target is your own land, so no surcharge)'}`,
  );
  console.log(`Your total hourly bill changes by ${perHour(upkeep.delta)} (negative = saving).`);
  if (upkeep.foodRunsOutAt !== null)
    console.log(
      `WARNING starvation: food runs out by ${date(upkeep.foodRunsOutAt)} Cairo, before this march finishes.`,
    );
  for (const w of upkeep.warnings)
    console.log(
      `WARNING income ${w.resource} ${number(w.before)}/h -> ${number(w.after)}/h${w.newlyNegative ? ' (turns negative)' : ''}`,
    );
  console.log(
    `Staying at ${leftBehind.name}: ${leftBehind.count ? `${leftBehind.count} (${units(leftBehind.units)})` : 'nobody'}${leftBehind.exposed ? ' | WARNING exposed: another kingdom borders it and no troops stay, so anyone can walk in. Use --leave to keep a garrison.' : leftBehind.enemyBorder ? ' | a rival borders it' : ''}`,
  );
  for (const d of result.drops)
    console.log(`Garrison dropped at ${d.name} [${id(d.regionId)}]: ${d.count} (${units(d.units)})`);
}

/** Who holds a region, in words nobody can mistake: a kingdom by name, bandits, or empty land. */
const ownerText = (owner: RegionOwner) =>
  owner.kind === 'own'
    ? `YOURS (${owner.name})`
    : owner.kind === 'player'
      ? `PLAYER kingdom ${owner.name}`
      : owner.kind === 'bandits'
        ? 'BANDITS (neutral)'
        : 'empty land (nobody)';

/** Soldiers come out of the people: how many more can be trained before too few are left to work. */
const populationRoom = (k: KingdomView) => recruitHeadroom(k.population, k.militaryPopulation);

function costs(item?: string, level = 1, k?: KingdomView) {
  if (k)
    console.log(
      `Your people: ${k.population} of ${k.populationCap} (houses raise the cap; happy people come, unhappy people leave), ${k.militaryPopulation} of them soldiers or queued. You can train ${Math.max(0, populationRoom(k))} more before too few stay to work. Raise popularity (tax, rations, festival) to grow.`,
    );
  for (const id of BUILDING_IDS.filter((b) => !item || b === item)) {
    const def = BUILDINGS[id];
    console.log(
      `${id} L${level}${def.milestone > ACTIVE_MILESTONE ? ' (locked)' : ''} | ${quantities(buildCost(id, level))} | ${buildSeconds(id, level)}s | upkeep none | ${locationRule(id)}${id === 'blacksmith' ? ` | effect: +${BLACKSMITH.strengthPermillePerLevel / 10}% strength to all your troops per level (iron and stone sink)` : ''}`,
    );
  }
  for (const id of UNIT_IDS.filter((u) => !item || u === item)) {
    const def = UNITS[id];
    const home = armyUpkeep({ [id]: 1 }, false, ARMY_ABROAD_UPKEEP_MULTIPLIER);
    const away = armyUpkeep({ [id]: 1 }, true, ARMY_ABROAD_UPKEEP_MULTIPLIER);
    const roomNote = k
      ? ` | population: needs ${def.populationCost} each, you have room for ${Math.floor(Math.max(0, populationRoom(k)) / def.populationCost)}${populationRoom(k) <= 0 ? ' (FULL: build houses or dismiss troops)' : ''}`
      : ` | population ${def.populationCost} each`;
    console.log(
      `${id}${def.milestone > ACTIVE_MILESTONE ? ' (locked)' : ''} | ${quantities(def.cost)} | ${def.trainSeconds}s per unit | upkeep/h at home ${perHour(home)}, outside your land ${perHour(away)}${roomNote} | ${def.trainedAt} (${BUILDINGS[def.trainedAt].location}, any terrain)`,
    );
  }
  if (item && ![...BUILDING_IDS, ...UNIT_IDS].some((id) => id === item))
    throw new Error(`Unknown building or unit ${item}`);
  if (!item || UNIT_IDS.some((u) => u === item)) console.log(abroadReason());
}

const peopleLine = (k: KingdomView) => {
  const p = k.people;
  const reasons = p.reasons.map((r) => `${r.value > 0 ? '+' : ''}${r.value} ${r.kind}`).join(', ') || 'none';
  return `People ${k.population}/${k.populationCap} (${p.populationChangePerHour >= 0 ? '+' : ''}${p.populationChangePerHour}/h) | popularity ${Math.round(p.popularity)} (heading to ${Math.round(p.target)}, ${p.mood}) | reasons: ${reasons} | tax ${p.tax}${p.effectiveTax !== p.tax ? ` (now ${p.effectiveTax})` : ''}, rations ${p.ration}${p.effectiveRation !== p.ration ? ` (now ${p.effectiveRation})` : ''} | taxes ${Math.round(p.goldPerHour * 10) / 10} gold/h, eating ${Math.round(p.foodPerHour * 10) / 10} food/h${p.festival ? ` | festival ${p.festival.kind} until ${date(p.festival.until)} Cairo` : ''}`;
};

function help() {
  console.log('pnpm -s bot <name> <command> [args]');
  for (const [syntax, description] of Object.entries(commands)) console.log(`  ${syntax} — ${description}`);
  console.log('Odds words in march previews and scouts:');
  for (const [word, meaning] of Object.entries(ODDS_GLOSSARY)) console.log(`  ${word}: ${meaning}`);
  console.log(
    `Stances for outposts (field): ${Object.entries(STANCE_WORDS)
      .map(([id, text]) => `${id} = ${text}`)
      .join('; ')}.`,
  );
  console.log(
    `Capital defence rules (garrison): ${Object.entries(RULE_WORDS)
      .map(([id, text]) => `${id} = ${text}`)
      .join('; ')}.`,
  );
  console.log(RESERVE_WORDS);
  console.log(EXPOSURE_WORDS);
  console.log(abroadReason());
  console.log(
    `Season phases (status shows the current one): ${SEASON_PHASES.map((p, i) => `${i + 1} ${p.nameEn} - ${p.opensEn}`).join(' ')}`,
  );
  console.log(
    `Catch-up: the bottom third of players (rounded down, 1 to ${CATCH_UP.bottom.max} kingdoms) build ${Math.round((1 - CATCH_UP.buildTimeFactor) * 100)}% faster and train ${Math.round((1 - CATCH_UP.trainCostFactor) * 100)}% cheaper, automatically; status says when it applies. Beating the #1 player in battle counts x${LEADER_BOUNTY.multiplier} battle points (the march preview says when the target is #1).`,
  );
  console.log(
    `Blacksmith: every level adds ${BLACKSMITH.strengthPermillePerLevel / 10}% strength to all your troops, attacking and defending. It costs iron and stone, so it is the place for surplus.`,
  );
  console.log(
    `Buildings: ${BUILDING_IDS.filter((b) => BUILDINGS[b].milestone <= ACTIVE_MILESTONE).join(', ')}`,
  );
  console.log(`Units: ${UNIT_IDS.filter((u) => UNITS[u].milestone <= ACTIVE_MILESTONE).join(', ')}`);
  console.log(`Fort pieces: ${FORT_KINDS.join(', ')}\nGarrison rules: ${DEFENCE_RULE_IDS.join(', ')}`);
  console.log('Use full IDs or unique ID prefixes from the output.');
  console.log(
    'Field hold guards the outpost. Delay retreats at fallbackLossPct (' +
      REGION_FIELD.fallbackLossPct.min +
      '–' +
      REGION_FIELD.fallbackLossPct.max +
      '). Ambush requires forest.',
  );
  console.log(
    'Assign troops to the terrain posts shown in map, such as north or south. Unassigned troops stay in camp.',
  );
  console.log(
    'Example: field <region> {"stance":"delay","fallbackLossPct":40,"placements":{"north":{"archer":5}}}',
  );
  costs();
}

function showStatus(k: KingdomView, map: MapView, clock: ClockView, notes: Notifications) {
  const place = (regionId: string | null) => map.regions.find((r) => r.id === regionId)?.name ?? '—';
  const score = map.scores.find((s) => s.kingdomId === k.id);
  console.log(
    `${k.name} | ${timeLine(clock, k.season)}${score ? ` | #${score.rank}/${map.scores.length}, ${score.points}pts` : ''}`,
  );
  const lateGame = describeLateGame(map.lateGame, score, map.scores.length, k.id, clock.gameNow);
  console.log(`Season: ${lateGame.phase.en}`);
  if (lateGame.citadel) console.log(lateGame.citadel.en);
  if (lateGame.catchUp) console.log(lateGame.catchUp.en);
  if (lateGame.leader) console.log(lateGame.leader.en);
  if (score && score.breakdown.citadel > 0)
    console.log(`Citadel points so far: ${score.breakdown.citadel} of your ${score.points}`);
  console.log(resourcesLine(k.resources, clock.gameNow, true));
  const upkeep = Object.entries(k.resourceBreakdown).flatMap(([resource, sources]) =>
    sources.filter((s) => s.kind === 'upkeep').map((s) => [resource, -s.rate]),
  );
  console.log(`Army upkeep/h: ${quantities(Object.fromEntries(upkeep))}`);
  for (const risk of economyRisks(k.resources, clock.gameNow)) {
    const hours = risk.emptyInHours;
    const forecast =
      hours === 0
        ? ' | stock empty'
        : hours !== null && hours <= UPKEEP_WARNING_HOURS
          ? ` | stock empty in ${Math.ceil(hours)}h`
          : '';
    console.log(
      `WARNING ${risk.resource} ${risk.ratePerHour}/h${forecast}${risk.resource === 'food' && hours === 0 ? ` | armies lose ${STARVATION_LOSS_PER_HOUR * 100}% per hour` : ''}`,
    );
  }
  console.log(
    `Standing defence ${k.standingDefence ? 'on' : 'off'} (automatic posts after ${CAPITAL_SIEGE.defenceModeAfterHours}h away).`,
  );
  if (k.protectedUntil && k.protectedUntil > clock.gameNow)
    console.log(`Capital protected until ${date(k.protectedUntil)} Cairo.`);
  if (k.furyUntil && k.furyUntil > clock.gameNow)
    console.log(
      `Rebels’ fury: +${VASSALAGE.furyBonusPct}% production and training until ${date(k.furyUntil)} Cairo.`,
    );
  for (const r of k.regions.filter((r) => r.exposed))
    console.log(
      `WARNING ${r.name} is exposed | no troops stand there and another kingdom borders it, so anyone can walk in (leave a garrison; see help)`,
    );
  console.log(`Population ${k.population}/${k.populationCap} | military ${k.militaryPopulation}`);
  console.log(
    `Regions: ${k.regions.map((r) => `${id(r.id)} ${r.name}${r.id === k.capitalRegionId ? ' (capital)' : ''}`).join('; ') || 'none'}`,
  );
  console.log(peopleLine(k));
  console.log(
    `Buildings: ${k.buildings.map((b) => `${b.type} L${b.level}@${id(b.regionId)}`).join(', ') || 'none'}`,
  );
  console.log(
    `Build queue: ${k.queue.map((q) => `${id(q.id)} ${q.type} L${q.targetLevel}@${id(q.regionId)} ${eta(q.completesAt, clock.gameNow)}`).join('; ') || 'empty'}`,
  );
  console.log(
    `Training: ${k.training.map((q) => `${id(q.id)} ${q.count} ${q.unit} ${eta(q.completesAt, clock.gameNow)}`).join('; ') || 'empty'}`,
  );
  console.log(
    `Capital defenses: ${k.fort.pieces.map((p) => `${p.kind}@${p.col},${p.row}(${p.hp}hp)`).join(', ') || 'none'}`,
  );
  if (k.fort.order) console.log(`Fortifications finish ${eta(k.fort.order.completesAt, clock.gameNow)}`);
  console.log(
    `Garrison ${k.garrison.rule} | wall ${units(k.garrison.wall)} | gate ${units(k.garrison.gate)} | reserve ${units(k.garrison.reserve)}`,
  );
  console.log('Armies');
  if (!k.armies.length) console.log('  none');
  for (const a of k.armies) {
    const from = a.regionId ?? a.path?.[0] ?? null;
    console.log(
      `  ${id(a.id)}${a.returning ? ' (returning)' : ''} ${unitTotal(a.units)} (${units(a.units)}) @ ${place(from)}${a.targetRegionId ? ` → ${place(a.targetRegionId)} [${id(a.targetRegionId)}] ${armyEta(a.arrivesAt, clock.gameNow)}` : ''}`,
    );
  }
  for (const s of k.sieges)
    console.log(
      `Siege ${id(s.id)} ${s.role} vs ${s.otherName} at ${s.regionName} | famine ${eta(s.foodOutAt, clock.gameNow)} | surrender ${eta(s.famineEndsAt, clock.gameNow)}`,
    );
  if (k.vassalage)
    console.log(
      `Vassal of ${k.vassalage.overlordName}${k.vassalage.fightAt ? ` | rebellion fights ${eta(k.vassalage.fightAt, clock.gameNow)}` : ` | ${VASSALAGE.tributePct}% tribute; your lands stay yours. Train at the capital (first ${VASSALAGE.capitalFoodReserveTroops} protected from starvation), then use rebellion <capital-army> --preview.`}`,
    );
  console.log(
    `Incoming: ${k.incoming.map((a) => `${a.fromKingdomName} → ${place(a.targetRegionId)} ${eta(a.arrivesAt, clock.gameNow)}`).join('; ') || 'none'}`,
  );
  console.log(
    `Pacts: ${
      k.pacts
        .map((p) => {
          const left = (p.endsAt - clock.gameNow) / MS_PER_HOUR;
          const flags = [
            p.noticeBy ? 'notice given, ends early' : '',
            p.renewalBy ? (p.renewalBy === k.id ? 'you asked to renew' : 'partner asked to renew') : '',
            left <= DIPLOMACY.endWarningHours ? 'ENDING SOON: treaty renew' : '',
          ].filter(Boolean);
          return `${id(p.id)} with ${p.withName} ends ${date(p.endsAt)} Cairo (${number(Math.max(0, left))}h left)${flags.length ? ` [${flags.join('; ')}]` : ''}`;
        })
        .join('; ') || 'none'
    }`,
  );
  console.log(`Unread notifications: ${notes.unread}`);
  for (const n of notes.latest) console.log(`  ${n.title} — ${n.body}`);
}

async function showMap(request: Request, k: KingdomView, map: MapView) {
  const connected = suppliedRegions(map, k.capitalRegionId);
  const { gameNow } = await request<ClockView>('/dev/clock');
  const scouts = new Map(
    await Promise.all(
      map.regions
        .filter((r) => r.ownerKingdomId && r.ownerKingdomId !== k.id)
        .map(
          async (r) =>
            [
              r.id,
              (await request<{ visible: VisibleDefence }>(`/kingdoms/${k.id}/scout/${r.id}`)).visible,
            ] as const,
        ),
    ),
  );
  for (const r of map.regions) {
    const mine = r.ownerKingdomId === k.id;
    const own = k.regions.find((x) => x.id === r.id);
    const adj = map.edges.flatMap((e) => {
      const neighbor = e.a === r.id ? e.b : e.b === r.id ? e.a : null;
      return neighbor ? [`${id(neighbor)}${e.crossesRiver ? '~' : ''}`] : [];
    });
    const stationed = k.armies.find((a) => a.regionId === r.id && a.status === 'stationed');
    const sighting = scouts.get(r.id);
    const defenders = mine
      ? unitTotal(stationed?.units ?? {})
      : r.ownerKingdomId
        ? sighting?.kind === 'last_seen'
          ? `${sighting.scout.unitsConcealed ? '?' : unitTotal(sighting.scout.units)} (seen ${date(sighting.scout.seenAt)})`
          : sighting?.kind === 'adjacent'
            ? `${rangeText(sighting.troops)} (rough)${intelLine('adjacent', sighting.seenAt, gameNow)}`
            : `unknown${sighting?.kind === 'unknown' && sighting.troops ? ` ${rangeText(sighting.troops)}` : ''}${intelLine('unknown', sighting?.kind === 'unknown' ? sighting.seenAt : undefined, gameNow)}`
        : rangeText(r.banditRange);
    const field = r.isCapital
      ? 'capital'
      : `${own?.fieldOrders?.stance ?? (mine ? 'hold' : 'field')} ${regionField(r.terrain)
          .map((p) => p.id)
          .join('/')}`;
    const citadel =
      r.terrain === 'great_citadel'
        ? ` | GREAT CITADEL ${map.lateGame.citadel?.open ? `open, ${map.lateGame.citadel.pointsPerHour} pt/h to the holder` : 'sealed until day 8'}`
        : '';
    const bounty = map.scores.some((s) => s.kingdomId === (r.occupiedById ?? r.ownerKingdomId) && s.leader)
      ? ` | BOUNTY x${map.lateGame.leaderBountyMultiplier}`
      : '';
    console.log(
      `${id(r.id)} ${r.name} | ${ownerText(describeOwner(r, k.id))}${r.occupiedByName ? ` · occupied by ${r.occupiedByName}` : ''}${bounty} | ${r.terrain}${r.hasIron ? '+iron' : ''} ${field}${r.fortLevel ? ` fort L${r.fortLevel}` : ''}${citadel} | def ${defenders} | adj ${adj.join(',')} ${mine ? `| supply ${connected.has(r.id) ? 'yes' : 'cut'}` : ''}`.trimEnd(),
    );
  }
}

async function main() {
  const [name, command = 'help', ...rawArgs] = process.argv.slice(2);
  const preview = rawArgs.includes('--preview');
  const betray =
    (command === 'march' || command === 'raid' || command === 'plunder' || command === 'burn') &&
    rawArgs.includes('--betray');
  const confirm = rawArgs.includes('--yes');
  // Flags with a value (--leave, --drop) are pulled out of the positional arguments.
  const flagValues: Record<string, string[]> = { '--leave': [], '--drop': [] };
  const args: string[] = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const a = rawArgs[i] ?? '';
    if (command === 'march' && a in flagValues) {
      const value = rawArgs[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${a} needs a value. Run help for syntax.`);
      flagValues[a]?.push(value);
      i++;
    } else if (!['--preview', '--betray', '--yes', '--send', '--tools', '--all'].includes(a)) args.push(a);
  }
  if (!name || name === 'help' || name === '--help' || command === 'help') return help();
  if (!Object.keys(commands).some((syntax) => syntax.split(' ')[0] === command))
    throw new Error(`Unknown command ${command}. Run help.`);
  const arg = (index: number, label: string) => {
    const value = args[index];
    if (!value) throw new Error(`Missing ${label}. Run help for syntax.`);
    return value;
  };
  const json = (index: number, label: string): unknown => {
    try {
      return JSON.parse(arg(index, label));
    } catch {
      throw new Error(`Provide ${label} as valid JSON.`);
    }
  };
  /** A plan preset by name (auto, flank, careful, front) or the plan as JSON. */
  const planArg = (raw: string, units: Record<string, number>): unknown => {
    const auto = buildAttackPlan(autoAttackDraft(null, units), units);
    if (raw === 'auto') return auto;
    if (raw === 'front') return {};
    if (raw === 'careful') return { ...auto, retreatLossShare: 0.5 };
    if (raw === 'flank')
      return {
        ...auto,
        lanes: Object.fromEntries(Object.keys(units).map((u, i) => [u, i % 2 ? 'left' : 'right'])),
      };
    return json(3, 'attack plan');
  };
  const integer = (index: number, label: string) => {
    const value = Number(arg(index, label));
    if (!Number.isSafeInteger(value)) throw new Error(`${label} must be an integer`);
    return value;
  };
  const request = client(name);
  if (command === 'costs') {
    // With a running server the prices also show your own population room; without one they are static.
    const mine = await request<{ kingdoms: { id: string }[] }>('/me').catch(() => undefined);
    const first = mine?.kingdoms[0];
    const own = first ? await request<Reply>(`/kingdoms/${first.id}`).catch(() => undefined) : undefined;
    return costs(args[0], args[1] ? integer(1, 'level') : 1, own?.kingdom);
  }
  if (command === 'seasons') {
    const { seasons } = await request<{ seasons: SeasonSummary[] }>('/seasons');
    for (const s of seasons)
      console.log(`${s.id} ${s.name} | ${s.playerCount}/${s.maxPlayers} players | ends ${date(s.endsAt)}`);
    if (!seasons.length) console.log('No open seasons.');
    return;
  }
  if (command === 'join') {
    const { kingdomId } = await request<{ kingdomId: string }>(
      `/seasons/${encodeURIComponent(arg(0, 'season id'))}/join`,
      'POST',
      { kingdomName: arg(1, 'kingdom name') },
    );
    return console.log(`Joined as ${kingdomId}`);
  }
  if (command === 'profile') {
    await request('/me', 'PUT', { displayName: arg(0, 'display name') });
    return console.log('Profile saved');
  }
  if (command === 'read-alerts') {
    await request('/dev/notifications/read', 'POST');
    return console.log('Notifications marked read');
  }
  if (command === 'push-key') {
    const { publicKey } = await request<{ publicKey: string | null }>('/push/key');
    return console.log(publicKey ?? 'Browser push is off');
  }
  if (command === 'push-subscribe' || command === 'push-unsubscribe') {
    await request(
      '/push/subscription',
      command === 'push-subscribe' ? 'PUT' : 'DELETE',
      command === 'push-subscribe' ? json(0, 'subscription') : { endpoint: arg(0, 'endpoint') },
    );
    return console.log('Subscription updated');
  }

  const { kingdoms } = await request<{ kingdoms: { id: string; seasonId: string }[] }>('/me');
  const current = kingdoms[0];
  if (!current)
    throw new Error(`${name} has no kingdom. Run seasons and join, or use a bot from the seeded roster.`);
  const base = `/kingdoms/${current.id}`;
  const politics = () => request<PoliticsView>(`${base}/politics`);
  const politicalAct = <T>(path: string, body: unknown) =>
    request<T>(`${base}/politics${path}`, 'POST', body);
  const rivalId = (view: PoliticsView, value: string) =>
    view.kingdoms.find((k) => k.name.toLowerCase() === value.toLowerCase())?.id ??
    resolveId(
      value,
      view.kingdoms.map((k) => k.id),
    );
  if (command === 'treaty') {
    const action = arg(0, 'treaty action');
    const view = await politics();
    if (action === 'list') {
      for (const k of view.kingdoms) {
        console.log(
          `${id(k.id)} ${k.name}${k.oathbreakerUntil ? ` | Oathbreaker until ${date(k.oathbreakerUntil)} Cairo | satisfaction ${k.satisfaction}%` : ''}`,
        );
      }
      for (const t of view.treaties) {
        const deadline = t.status === 'pending' ? t.offerExpiresAt : t.endsAt;
        const left = deadline ? Math.max(0, (deadline - view.serverNow) / MS_PER_HOUR) : null;
        const label =
          t.status === 'pending'
            ? `offer expires ${deadline ? date(deadline) : ''} Cairo`
            : t.status === 'active'
              ? `ENDS ${deadline ? date(deadline) : ''} Cairo`
              : `${t.status} ${deadline ? date(deadline) : ''} Cairo`;
        console.log(
          `${id(t.id)} | ${id(t.proposerId)} → ${id(t.recipientId)} | ${t.status} | ${t.durationHours}h${t.status === 'pending' ? ` | ${t.feeGold} gold per side` : ''} | ${label}${left !== null && t.status !== 'ended' ? ` (${number(left)}h left)` : ''}${t.noticeBy ? ' | notice given' : ''}${t.renewalBy ? ` | renewal asked by ${id(t.renewalBy)}` : ''}`,
        );
      }
      if (!view.treaties.length) console.log('No treaties.');
      return;
    }
    if (action === 'propose') {
      const result = await politicalAct<{ id: string }>('/treaties', {
        recipientId: rivalId(view, arg(1, 'kingdom')),
        durationHours: args[2] ? integer(2, 'hours') : DIPLOMACY.pactHours.default,
      });
      return console.log(`Proposed pact ${id(result.id)}`);
    }
    if (action !== 'accept' && action !== 'reject' && action !== 'break' && action !== 'renew')
      throw new Error('Unknown treaty action.');
    const treatyId = resolveId(
      arg(1, 'pact'),
      view.treaties.map((t) => t.id),
    );
    const result = await politicalAct<{
      endsAt?: number;
      renewalRequested?: boolean;
      proposed?: boolean;
    }>(`/treaties/${treatyId}`, { action });
    if (action === 'renew')
      return console.log(
        result.proposed
          ? 'The pact had ended, so a fresh offer with the same terms was sent. It starts when the other side accepts.'
          : result.renewalRequested
            ? `Renewal asked. The other side must run treaty renew ${id(treatyId)} too (each pays ${DIPLOMACY.pactGold} gold). The pact still ends ${result.endsAt ? date(result.endsAt) : 'on time'} Cairo until then.`
            : `Pact renewed | now ends ${result.endsAt ? date(result.endsAt) : '?'} Cairo`,
      );
    return console.log(
      `${action === 'break' ? 'Notice given' : action === 'accept' ? 'Pact accepted' : 'Pact rejected'}${result.endsAt ? ` | ends ${date(result.endsAt)} Cairo` : ''}`,
    );
  }
  if (command === 'gift') {
    const result = await politicalAct<{ id: string; arrivesAt: number }>('/gifts', {
      recipientId: rivalId(await politics(), arg(0, 'kingdom')),
      cargo: { resource: arg(1, 'resource'), amount: integer(2, 'amount') },
    });
    return console.log(`Gift caravan ${id(result.id)} | arrives ${date(result.arrivesAt)} Cairo`);
  }
  if (command === 'trade') {
    const action = arg(0, 'trade action');
    if (action === 'offer') {
      const result = await politicalAct<{ id: string }>('/trades', {
        give: { resource: arg(1, 'give resource'), amount: integer(2, 'give amount') },
        want: { resource: arg(3, 'want resource'), amount: integer(4, 'want amount') },
      });
      return console.log(`Posted offer ${id(result.id)}`);
    }
    const view = await politics();
    if (action === 'list') {
      for (const o of view.offers) {
        const maker = view.kingdoms.find((k) => k.id === o.makerId)?.name ?? id(o.makerId);
        console.log(`${id(o.id)} | ${maker} gives ${cargo(o.give)} for ${cargo(o.want)} | ${o.status}`);
      }
      const kingdomName = (kingdomId: string) =>
        view.kingdoms.find((k) => k.id === kingdomId)?.name ?? id(kingdomId);
      for (const c of view.caravans) {
        const mine = c.senderId === current.id;
        const other = kingdomName(mine ? c.recipientId : c.senderId);
        const got = c.delivered ?? 0;
        const lost = Math.round((c.cargo.amount - got) * 10) / 10;
        const what = `${c.cargo.amount} ${c.cargo.resource}`;
        const text =
          c.status === 'travelling'
            ? `ON THE ROAD: ${mine ? `you send ${what} to ${other}` : `${other} sends you ${what}`}, arrives ${date(c.arrivesAt)} Cairo (${c.path.length - 1} hops)`
            : c.status === 'raided'
              ? `RAIDED on the road: the ${what} ${mine ? `you sent to ${other}` : `${other} sent you`} was all lost`
              : `ARRIVED: ${mine ? `${other} received ${Math.round(got * 10) / 10} of the ${what} you sent` : `you received ${Math.round(got * 10) / 10} of the ${what} ${other} sent`}${lost > 0 ? `; ${lost} ${c.cargo.resource} was lost because the receiver's storage was full` : ''}`;
        console.log(`${id(c.id)} | ${text}`);
      }
      if (!view.offers.length && !view.caravans.length) console.log('No trade offers or shipments.');
      return;
    }
    if (action !== 'accept' && action !== 'cancel') throw new Error('Unknown trade action.');
    const offerId = resolveId(
      arg(1, 'offer'),
      view.offers.map((o) => o.id),
    );
    const result = await politicalAct<{ caravans?: { id: string; arrivesAt: number }[] }>(
      `/trades/${offerId}`,
      { action },
    );
    console.log(action === 'cancel' ? 'Offer cancelled' : 'Offer accepted');
    for (const c of result.caravans ?? []) console.log(`${id(c.id)} | arrives ${date(c.arrivesAt)} Cairo`);
    return;
  }
  if (command === 'market') {
    if (!args.length) {
      for (const sell of MERCHANT_INPUTS) {
        const returns = MERCHANT_OUTPUTS.filter((buy) => buy !== sell)
          .map((buy) => cargo(merchantQuote(sell, buy, 1).receive))
          .join(' / ');
        console.log(`${MERCHANT.unitsPerLot} ${sell} → ${returns} (${MERCHANT.feePct}% fee included)`);
      }
      return;
    }
    if (args[0] === args[1]) throw new Error('Choose two different resources.');
    const result = await politicalAct<{ give: Cargo; receive: Cargo }>('/market', {
      sell: arg(0, 'sell resource'),
      buy: arg(1, 'buy resource'),
      lots: integer(2, 'lots'),
    });
    return console.log(`Exchanged ${cargo(result.give)} for ${cargo(result.receive)}`);
  }
  if (command === 'journal') {
    const { journals } = await request<{ journals: JournalView[] }>(`/seasons/${current.seasonId}/journals`);
    const latest = journals[0];
    return console.log(
      latest
        ? [latest.groupText, latest.myText].filter(Boolean).join('\n\n')
        : 'No journal published yet (09:00 Cairo).',
    );
  }

  const { kingdom: k, serverNow: now0 } = await request<Reply>(base);
  const getMap = async () => (await request<{ map: MapView }>(`/seasons/${current.seasonId}/map`)).map;
  const mapRegion = async (value: string) =>
    value === 'capital' && k.capitalRegionId
      ? k.capitalRegionId
      : resolveId(
          value,
          (await getMap()).regions.map((r) => r.id),
        );
  const act = (path: string, method: string, body?: unknown) =>
    request<Reply>(`${base}${path}`, method, body);
  if (command === 'wait') {
    const hours = Number(arg(0, 'game hours'));
    if (!(hours > 0)) throw new Error('game hours must be a positive number');
    const start = (await request<ClockView>('/dev/clock')).gameNow;
    const target = start + hours * 3_600_000;
    const deadline = Date.now() + 10 * 60_000;
    let now = start;
    while (now < target && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      now = (await request<ClockView>('/dev/clock')).gameNow;
    }
    return console.log(`Waited ${((now - start) / 3_600_000).toFixed(1)} game hours.`);
  }
  switch (command) {
    case 'status': {
      const [map, clock, notes] = await Promise.all([
        getMap(),
        request<ClockView>('/dev/clock'),
        request<Notifications>('/dev/notifications'),
      ]);
      return showStatus(k, map, clock, notes);
    }
    case 'map':
      return showMap(request, k, await getMap());
    case 'scout': {
      const region = await mapRegion(arg(0, 'region'));
      const {
        visible,
        owner,
        region: where,
      } = await request<{
        visible: VisibleDefence;
        owner: RegionOwner;
        region: { id: string; name: string; isCapital: boolean };
      }>(`${base}/scout/${region}`, rawArgs.includes('--send') ? 'POST' : 'GET');
      console.log(
        `${where.name} [${id(where.id)}]${where.isCapital ? ' (a capital)' : ''} | holder right now: ${ownerText(owner)}`,
      );
      if (visible.kind === 'bandits' || visible.kind === 'adjacent')
        return console.log(
          `${visible.terrain} | ${visible.kind === 'bandits' ? 'bandit camp' : 'rival kingdom, rough count'} | roughly ${rangeText(visible.troops)} defenders (${ODDS_GLOSSARY[visible.kind]})${intelLine(visible.kind, visible.seenAt, now0)}`,
        );
      if (visible.kind !== 'last_seen')
        return console.log(
          visible.kind === 'friendly'
            ? 'Owned region. See status.'
            : `Defence unknown${visible.troops ? ` | possible ${rangeText(visible.troops)}` : ''}${intelLine(visible.kind, visible.seenAt, now0)}. Use --send on a rival region at your border.`,
        );
      const { scout } = visible;
      return console.log(
        `${scout.terrain} | last seen (not live) ${date(scout.seenAt)} Cairo |${scout.unitsConcealed ? 'garrison concealed' : units(scout.units)} | ${scout.pieces.map((p) => `${p.kind}@${p.col},${p.row}`).join(', ') || 'no known forts'}`,
      );
    }
    case 'build':
    case 'upgrade': {
      const type = arg(0, 'building');
      let regionId = args[1] ? await mapRegion(args[1]) : k.capitalRegionId;
      if (
        !args[1] &&
        command === 'upgrade' &&
        !k.buildings.some((b) => b.type === type && b.regionId === regionId)
      ) {
        const options = k.buildings.filter((b) => b.type === type);
        if (options.length === 1) regionId = options[0]?.regionId ?? null;
        if (options.length > 1) throw new Error('Multiple buildings match. Specify a region.');
      }
      if (command === 'upgrade' && !k.buildings.some((b) => b.type === type && b.regionId === regionId))
        throw new Error(`No ${type} in that region`);
      const atFlag = args.findIndex((a) => a === '--at');
      const spot =
        atFlag >= 0
          ? String(args[atFlag + 1] ?? '')
              .split(',')
              .map(Number)
          : [];
      if (atFlag >= 0 && (spot.length !== 2 || spot.some((v) => !Number.isInteger(v))))
        throw new Error('Use --at col,row (two whole numbers).');
      const { kingdom, serverNow } = await act('/builds', 'POST', {
        type,
        regionId,
        ...(spot.length === 2 ? { col: spot[0], row: spot[1] } : {}),
      });
      const order = kingdom.queue.find((q) => q.type === type && q.regionId === regionId);
      return console.log(
        order
          ? `${id(order.id)} ${type} L${order.targetLevel} | ${eta(order.completesAt, serverNow)} Cairo`
          : `${type} order accepted`,
      );
    }
    case 'cancel': {
      const wanted = arg(0, 'queue id');
      if (![...k.queue, ...k.training].some((q) => q.id.startsWith(wanted))) {
        const past = await request<{ order: { kind: string; status: string } }>(
          `${base}/orders/${encodeURIComponent(wanted)}`,
        ).catch(() => undefined);
        if (past)
          return console.log(
            `That ${past.order.kind} order already ${past.order.status === 'done' ? 'finished' : past.order.status}, so there is nothing left to cancel or refund.`,
          );
        throw new Error(`No order with id ${wanted}. Run status to see your active orders.`);
      }
      const order = resolveId(
        arg(0, 'queue id'),
        [...k.queue, ...k.training].map((q) => q.id),
      );
      await act(`/${k.training.some((q) => q.id === order) ? 'training' : 'builds'}/${order}`, 'DELETE');
      return console.log('Order cancelled');
    }
    case 'train': {
      const unit = arg(0, 'unit');
      const count = integer(1, 'count');
      const def = UNIT_IDS.find((u) => u === unit) ? UNITS[unit as keyof typeof UNITS] : undefined;
      if (def) {
        const stock = Object.fromEntries(
          RESOURCE_IDS.map((r) => [r, currentAmount(k.resources[r], now0)]),
        ) as Record<ResourceId, number>;
        const rates = Object.fromEntries(RESOURCE_IDS.map((r) => [r, k.resources[r].ratePerHour])) as Record<
          ResourceId,
          number
        >;
        const helped = (await getMap()).scores.find((s) => s.kingdomId === k.id)?.catchUp;
        const preview = previewTraining({
          costFactor: helped ? CATCH_UP.trainCostFactor : 1,
          unit,
          count,
          buildingLevel:
            k.buildings.find((b) => b.regionId === k.capitalRegionId && b.type === def.trainedAt)?.level ?? 0,
          populationHeadroom: populationRoom(k),
          stock,
          ratesPerHour: rates,
        });
        console.log(
          `Order: ${count} ${unit} | cost ${preview.plan.ok ? quantities(preview.plan.cost) : 'n/a'} | population: needs ${preview.populationNeeded}, room ${Math.max(0, populationRoom(k))}${preview.populationShortfall > 0 ? ` -> SHORT by ${preview.populationShortfall} (build houses, or dismiss troops you do not need)` : ''}`,
        );
        if (preview.missing.length)
          console.log(`You cannot pay this yet: not enough ${preview.missing.join(', ')} in stock.`);
        console.log(
          `Upkeep once trained: +${perHour(preview.upkeepPerHour)} per hour while they stand in your land; food costs ${ARMY_ABROAD_UPKEEP_MULTIPLIER}× outside it.`,
        );
        const bad = preview.warnings.map(
          (w) =>
            `${w.resource} ${number(w.before)}/h -> ${number(w.after)}/h${w.newlyNegative ? ' (NEW)' : ''}`,
        );
        if (bad.length) console.log(`WARNING income below zero after this order: ${bad.join(', ')}`);
        if (preview.warnings.some((w) => w.newlyNegative) && !confirm)
          throw new Error(
            'Not ordered: this would push an income below zero, so stock would drain every hour. Re-run with --yes to order anyway, or train fewer, or raise income first.',
          );
      }
      const { kingdom, serverNow } = await act('/training', 'POST', { unit, count });
      const order = kingdom.training.find(
        (q) => !k.training.some((old) => old.id === q.id) && q.unit === unit,
      );
      return console.log(
        `${count} ${unit} ordered${order ? ` | ${id(order.id)} ${eta(order.completesAt, serverNow)} Cairo` : ''}`,
      );
    }
    case 'settle': {
      const targetRegionId = await mapRegion(arg(0, 'region'));
      await act('/settlements', 'POST', { kingdomId: k.id, targetRegionId });
      return console.log(`Settlers departed for ${id(targetRegionId)}`);
    }
    case 'plunder':
    case 'burn':
    case 'raid':
    case 'march': {
      const raiding = command === 'raid';
      const goalCommand = command === 'plunder' || command === 'burn';
      const armyId = resolveId(
        arg(0, 'army'),
        k.armies.map((a) => a.id),
      );
      const army = k.armies.find((a) => a.id === armyId && a.status === 'stationed');
      if (!army?.regionId) throw new Error('no_army: choose a stationed army');
      const targetRegionId = await mapRegion(arg(1, 'region'));
      const unitsAt = command === 'burn' ? 3 : command === 'plunder' ? 2 : raiding ? 3 : 4;
      let sent: Record<string, number> = args[unitsAt]
        ? (json(unitsAt, 'units') as Record<string, number>)
        : army.units;
      // --leave keeps those troops where they stand; the rest of the chosen units march.
      for (const text of flagValues['--leave'] ?? []) {
        const leave = parseUnitList(text);
        if (!leave) throw new Error(`--leave ${text}: use unit:count pairs such as spearman:10,archer:5`);
        const rest = unitsAfterLeaving(sent, leave);
        if (!rest)
          throw new Error(
            `--leave ${text}: you cannot leave more than the army has, and at least one soldier must march`,
          );
        sent = rest;
      }
      const drops: { regionId: string; units: Record<string, number> }[] = [];
      for (const text of flagValues['--drop'] ?? []) {
        const cut = text.indexOf(':');
        const dropUnits = cut > 0 ? parseUnitList(text.slice(cut + 1)) : null;
        if (!dropUnits) throw new Error(`--drop ${text}: use region:unit:count such as 3a0fc3fd:spearman:5`);
        drops.push({ regionId: await mapRegion(text.slice(0, cut)), units: dropUnits });
      }
      const order = {
        fromRegionId: army.regionId,
        targetRegionId,
        mode: raiding || goalCommand ? undefined : args[2],
        plan: !raiding && !goalCommand && args[3] ? planArg(args[3], sent) : undefined,
        ...(raiding ? { raidSite: arg(2, 'site key') } : {}),
        ...(command === 'plunder' ? { goal: 'plunder' } : {}),
        ...(command === 'burn' ? { goal: 'burn', burnTarget: arg(2, 'target') } : {}),
        units: sent,
        ...(drops.length ? { drops } : {}),
      };
      const result = await request<MarchPreview>(`${base}/marches/preview`, 'POST', order);
      showMarchPreview(result);
      if (result.breakPactId)
        console.log(
          `This march breaks a pact and marks you Oathbreaker for ${DIPLOMACY.betrayalHours}h. Confirm with --betray.`,
        );
      if (preview) return;
      const odds = warOdds(result.winShare);
      if (odds && odds.filled <= 2 && !confirm)
        throw new Error(`Not sent: ${odds.label}. Re-run with --yes to send anyway.`);
      if (
        (result.upkeep.foodRunsOutAt !== null || result.upkeep.warnings.some((w) => w.newlyNegative)) &&
        !confirm
      )
        throw new Error(
          'Not sent: this order risks starvation or a new deficit (see WARNING above). Re-run with --yes to send anyway.',
        );
      const { kingdom, serverNow } = await act('/marches', 'POST', {
        ...order,
        ...(betray && result.breakPactId ? { breakPactId: result.breakPactId } : {}),
      });
      const march = kingdom.armies.find(
        (a) =>
          a.status === 'marching' &&
          a.targetRegionId === result.targetRegionId &&
          !k.armies.some((old) => old.id === a.id && old.status === 'marching'),
      );
      return console.log(
        march?.targetRegionId
          ? `${id(march.id)} → ${id(march.targetRegionId)} | arrives ${eta(march.arrivesAt, serverNow)} Cairo${drops.length ? ` | ${drops.length} garrison column(s) also on their way` : ''}`
          : 'March ordered',
      );
    }
    case 'dismiss': {
      const armyId = resolveId(
        arg(0, 'army'),
        k.armies.map((a) => a.id),
      );
      const army = k.armies.find((a) => a.id === armyId);
      if (!army?.regionId || army.status !== 'stationed')
        throw new Error('Only troops standing in a region can be dismissed, not a marching column.');
      const unit = arg(1, 'unit');
      const count = integer(2, 'count');
      const result = await act('/dismissals', 'POST', { regionId: army.regionId, units: { [unit]: count } });
      const freed = UNIT_IDS.find((u) => u === unit);
      return console.log(
        `Dismissed ${count} ${unit}${freed ? `: frees ${count * UNITS[freed].populationCost} population and saves ${perHour(armyUpkeep({ [freed]: count }, false, ARMY_ABROAD_UPKEEP_MULTIPLIER))} per hour at home. No refund.` : ''} (${unitTotal(result.kingdom.armies.find((a) => a.regionId === army.regionId)?.units ?? {})} left there)`,
      );
    }
    case 'recall': {
      const armyId = resolveId(
        arg(0, 'army'),
        k.armies.map((a) => a.id),
      );
      const { kingdom, serverNow } = await act(`/marches/${armyId}/recall`, 'POST');
      const returning = kingdom.armies.find((a) => a.id === armyId);
      return console.log(
        returning
          ? `${id(armyId)} returning | arrives ${eta(returning.arrivesAt, serverNow)} Cairo`
          : 'Army back at its source',
      );
    }
    case 'garrison':
      await act('/garrison', 'PUT', {
        rule: arg(0, 'rule'),
        wall: args[1] ? json(1, 'wall units') : {},
        gate: args[2] ? json(2, 'gate units') : {},
        ...(args[3] ? { posts: json(3, 'wall post cells, e.g. [{"col":6,"row":0}]') } : {}),
        ...(args[4] ? { reserveAt: json(4, 'reserve cell, e.g. {"col":9,"row":9}') } : {}),
      });
      return console.log('Garrison orders saved');
    case 'fortify': {
      const edit =
        args.length === 1
          ? json(0, 'fort edit')
          : { place: [{ kind: arg(0, 'fort kind'), col: integer(1, 'column'), row: integer(2, 'row') }] };
      const { kingdom, serverNow } = await act('/fortifications', 'POST', edit);
      return console.log(
        kingdom.fort.order
          ? `Fort order ${id(kingdom.fort.order.id)} | finishes ${eta(kingdom.fort.order.completesAt, serverNow)} Cairo`
          : 'Fortifications updated',
      );
    }
    case 'cancel-fort':
      await act('/fortifications/order', 'DELETE');
      return console.log('Fort order cancelled');
    case 'field': {
      const region = await mapRegion(arg(0, 'region'));
      await act(`/regions/${region}/field`, 'PUT', json(1, 'field orders'));
      return console.log('Field orders saved');
    }
    case 'assault':
      await act(
        `/sieges/${resolveId(
          arg(0, 'siege'),
          k.sieges.map((s) => s.id),
        )}/assault`,
        'POST',
      );
      return console.log('Assault resolved. Run reports.');
    case 'sites': {
      const map = await getMap();
      const mine = new Set(k.regions.map((r) => r.id));
      const all = rawArgs.includes('--all');
      for (const r of map.regions) {
        const own = mine.has(r.id);
        if (!own && !(all && r.ownerKingdomId)) continue;
        for (const s of r.sites) {
          if (!own && s.workers <= 0) continue;
          const idle = s.idleUntil ? ` | IDLE until ${date(s.idleUntil)} Cairo` : '';
          console.log(
            `${id(r.id)} ${r.name}${own ? '' : ` (${r.ownerName})`} | ${s.key} | crew ${s.workers}${s.tools ? ' + tools' : ''} | ${s.ratePerHour}/h${idle}`,
          );
        }
      }
      return console.log(
        `Spare people for crews: ${k.people.recruitHeadroom}. Set a crew with: staff <region> <siteKey> <workers> [--tools]`,
      );
    }
    case 'staff': {
      const regionId = await mapRegion(arg(0, 'region'));
      const workers = Number(arg(2, 'workers'));
      if (!Number.isInteger(workers) || workers < 0) throw new Error('workers must be 0 or a whole number');
      const { kingdom } = await act('/sites', 'PUT', {
        regionId,
        siteKey: arg(1, 'siteKey'),
        workers,
        ...(rawArgs.includes('--tools') ? { tools: true } : {}),
      });
      return console.log(`Crew set. Spare people for crews: ${kingdom.people.recruitHeadroom}.`);
    }
    case 'damage': {
      const map = await getMap();
      const bottom = k.bonuses.catchUp;
      let any = false;
      const line = (
        what: string,
        level: number,
        until: number | null,
        quote: ReturnType<typeof repairQuote>,
      ) => {
        any = true;
        console.log(
          `${what} | ${DAMAGE.nameAr[level] ?? level} (output x${damageFactor(level)}) | repair ${quantities(quote.cost)} + ${quote.hours}h${until ? ` | REPAIRING until ${date(until)} Cairo` : ''}`,
        );
      };
      for (const b of k.buildings)
        if ((b.damage ?? 0) > 0)
          line(`building:${b.type}`, b.damage ?? 0, b.repairUntil ?? null, repairQuote(b.damage, bottom));
      for (const r of map.regions)
        if (r.ownerKingdomId === k.id)
          for (const s of r.sites)
            if ((s.damage ?? 0) > 0)
              line(
                `site:${id(r.id)}:${s.key}`,
                s.damage ?? 0,
                s.repairUntil ?? null,
                repairQuote(s.damage, bottom),
              );
      for (const p of k.fort.pieces) {
        const max = FORTS[p.kind].hp;
        if (p.hp < max)
          line(
            `fort:${p.col}:${p.row}`,
            p.hp * 2 < max ? 2 : 1,
            p.repairUntil ?? null,
            fortRepairQuote(p.hp, max, bottom),
          );
      }
      return console.log(any ? 'Repair with: repair <target>' : 'Nothing is damaged.');
    }
    case 'repair': {
      const [kind, a, b] = arg(0, 'target').split(':');
      let target: Record<string, unknown>;
      if (kind === 'building' && a) target = { kind, type: a };
      else if (kind === 'site' && a && b) target = { kind, regionId: await mapRegion(a), siteKey: b };
      else if (kind === 'fort' && a && b) target = { kind, col: Number(a), row: Number(b) };
      else throw new Error('use building:<type>, site:<region>:<siteKey> or fort:<col>:<row> (see: damage)');
      const result = await act('/repairs', 'POST', target);
      return console.log(
        `Repair started, done ${eta((result as unknown as { finishesAt: number }).finishesAt, result.serverNow)} Cairo.`,
      );
    }
    case 'people':
      return console.log(peopleLine(k));
    case 'tax':
    case 'rations': {
      const value = arg(0, command === 'tax' ? 'tax level' : 'ration level');
      const levels: readonly string[] = command === 'tax' ? TAX_LEVELS : RATION_LEVELS;
      if (!levels.includes(value)) throw new Error(`Choose one of: ${levels.join(', ')}.`);
      const { kingdom } = await act(
        '/popularity',
        'PUT',
        command === 'tax' ? { tax: value } : { ration: value },
      );
      return console.log(peopleLine(kingdom));
    }
    case 'festival': {
      const kind = arg(0, 'festival');
      if (!(FESTIVAL_KINDS as readonly string[]).includes(kind))
        throw new Error(`Choose one of: ${FESTIVAL_KINDS.join(', ')}.`);
      const { kingdom } = await act('/festivals', 'POST', { kind });
      return console.log(peopleLine(kingdom));
    }
    case 'defence': {
      const mode = arg(0, 'on or off');
      if (mode !== 'on' && mode !== 'off') throw new Error('Use defence on or defence off.');
      await act('/standing-defence', 'PUT', { enabled: mode === 'on' });
      return console.log(`Standing defence ${mode}.`);
    }
    case 'rebellion': {
      const armyId = resolveId(
        arg(0, 'capital army'),
        k.armies.map((a) => a.id),
      );
      const army = k.armies.find(
        (a) => a.id === armyId && a.status === 'stationed' && a.regionId === k.capitalRegionId,
      );
      if (!army) throw new Error('Choose a stationed army in your capital.');
      const chosen = args[1] ? parseUnitList(args[1]) : army.units;
      if (!chosen) throw new Error('Use unit:count pairs such as spearman:10,archer:5.');
      const order = { armyId, units: chosen };
      const result = await request<{
        estimate: BattleEstimate;
        firesAt: number;
        serverNow: number;
        occupierName: string;
      }>(`${base}/rebellion/preview`, 'POST', order);
      const { estimate } = result;
      console.log(
        `Rebellion against ${result.occupierName}: ${units(chosen)} | odds ${estimate.outlook} | occupying troops ${estimate.defenders ? rangeText(estimate.defenders) : 'unknown'}${estimate.attackerLosses ? ` | possible losses ${rangeText(estimate.attackerLosses)}` : ''} | fight ${eta(result.firesAt, result.serverNow)} Cairo`,
      );
      if (preview || !confirm) return console.log('Add --yes to declare rebellion with these troops.');
      await act('/rebellion', 'POST', order);
      return console.log('Rebellion declared.');
    }
    case 'reports':
      if (!k.battles.length) return console.log('No battles yet.');
      for (const b of k.battles) {
        const win = (b.role === 'attacker') === (b.result === 'attacker_won');
        const { attackerBefore, attackerAfter, defenderBefore, defenderAfter } = b.log;
        console.log(
          `${id(b.id)} ${date(b.foughtAt)} Cairo | ${win ? 'won' : 'lost'} as ${b.role} vs ${b.opponentName ?? 'bandits'} at ${b.regionName}${b.outcome === 'vassalised' ? ' | capital occupied; the defender becomes a vassal and keeps their lands' : b.outcome === 'liberated' ? ` | capital freed · rebels’ fury +${VASSALAGE.furyBonusPct}% production and training for ${VASSALAGE.furyHours}h` : b.outcome === 'rebellion' ? ' | the occupying garrison held' : b.captured ? ' | region changed hands' : ''} | attack ${unitTotal(attackerBefore)}→${unitTotal(attackerAfter)}, defense ${unitTotal(defenderBefore)}→${unitTotal(defenderAfter)}`,
        );
      }
      return;
    case 'share':
    case 'unshare': {
      const battleId = resolveId(
        arg(0, 'battle'),
        k.battles.map((b) => b.id),
      );
      if (command === 'unshare') {
        await request(`/battles/${battleId}/share`, 'DELETE');
        return console.log('Share revoked');
      }
      const { token } = await request<{ token: string }>(`/battles/${battleId}/share`, 'POST');
      return console.log(`http://127.0.0.1:5180/?share=${token}`);
    }
  }
}

await main().catch((err: Error) => {
  if (process.argv[3] === 'train') console.log(err.message);
  else console.error(err.message);
  process.exitCode = 1;
});
