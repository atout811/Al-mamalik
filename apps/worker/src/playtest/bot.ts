import {
  ACTIVE_MILESTONE,
  buildCost,
  buildSeconds,
  economyRisks,
  rangeText,
  REGION_FIELD,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  type BattleEstimate,
  type VisibleDefence,
  BUILDING_IDS,
  BUILDINGS,
  DEFENCE_RULE_IDS,
  FORT_KINDS,
  regionField,
  suppliedRegions,
  UNIT_IDS,
  UNITS,
  unitTotal,
} from '@mamalik/shared';
import type { KingdomView } from '../../../server/src/services/kingdoms.ts';
import type { MapView } from '../../../server/src/services/map.ts';
import type { JournalView } from '../../../server/src/services/journal.ts';
import type { SeasonSummary } from '../../../server/src/services/seasons.ts';
import type { ClockView } from './clock.ts';
import { client } from './http.ts';
import { date, eta, id, resolveId, resourcesLine, timeLine, units } from './output.ts';
import type { Notifications } from './routes.ts';

const commands = {
  status: 'See clock, economy, queues, military, regions, score and unread alerts',
  map: 'See regions, roads, defenders and supply connections',
  'scout <region>': 'See the last known enemy defenses in a region',
  'build <building> [plot]': 'Build in the capital or an owned region (plot = region ID)',
  'upgrade <building> [plot]': 'Upgrade an existing building, defaulting to the capital',
  'cancel <queueId>': 'Cancel a build or training order and refund it',
  'train <unit> <count>': 'Queue a batch of troops',
  'march <army> <region> [assault|siege] [plan-json] [units-json] [--preview]':
    'Show the estimate, then send the whole army or selected units. --preview only shows the estimate.',
  'recall <army>': 'Turn a marching army around on its route',
  'costs [building|unit] [level]': 'Show costs, time, upkeep and permitted terrain',
  'garrison <rule> [wall-json] [gate-json]': 'Assign capital wall and gate troops; the rest stay in reserve',
  'fortify <kind> <col> <row> | <edit-json>': 'Add a fort piece or submit a batch of place/remove edits',
  'cancel-fort': 'Cancel the active fortification order',
  'field <region> <orders-json>': 'Assign a stance and post placements at an outpost',
  'assault <siege>': 'Assault a region you are besieging',
  rebellion: 'Declare rebellion against your overlord',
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

function costs(item?: string, level = 1) {
  for (const id of BUILDING_IDS.filter((b) => !item || b === item)) {
    const def = BUILDINGS[id];
    const terrain =
      def.production?.map((p) => p.terrain + (p.requiresIron ? '+iron' : '')).join(', ') ?? 'any terrain';
    console.log(
      `${id} L${level}${def.milestone > ACTIVE_MILESTONE ? ' (locked)' : ''} | ${quantities(buildCost(id, level))} | ${buildSeconds(id, level)}s | upkeep none | ${def.location}, ${terrain}`,
    );
  }
  for (const id of UNIT_IDS.filter((u) => !item || u === item)) {
    const def = UNITS[id];
    console.log(
      `${id}${def.milestone > ACTIVE_MILESTONE ? ' (locked)' : ''} | ${quantities(def.cost)} | ${def.trainSeconds}s per unit | upkeep/h ${quantities(def.upkeepPerHour)} | ${def.trainedAt} (${BUILDINGS[def.trainedAt].location}, any terrain)`,
    );
  }
  if (item && ![...BUILDING_IDS, ...UNIT_IDS].some((id) => id === item))
    throw new Error(`Unknown building or unit ${item}`);
}

function help() {
  console.log('pnpm -s bot <name> <command> [args]');
  for (const [syntax, description] of Object.entries(commands)) console.log(`  ${syntax} — ${description}`);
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
  for (const r of k.regions.filter((r) => r.exposed))
    console.log(`WARNING ${r.name} is exposed | no garrison, enemy border`);
  console.log(`Population ${k.population}/${k.populationCap} | military ${k.militaryPopulation}`);
  console.log(
    `Regions: ${k.regions.map((r) => `${id(r.id)} ${r.name}${r.id === k.capitalRegionId ? ' (capital)' : ''}`).join('; ') || 'none'}`,
  );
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
      `  ${id(a.id)}${a.returning ? ' (returning)' : ''} ${unitTotal(a.units)} (${units(a.units)}) @ ${place(from)}${a.targetRegionId ? ` → ${place(a.targetRegionId)} [${id(a.targetRegionId)}] ${eta(a.arrivesAt, clock.gameNow)}` : ''}`,
    );
  }
  for (const s of k.sieges)
    console.log(
      `Siege ${id(s.id)} ${s.role} vs ${s.otherName} at ${s.regionName} | famine ${eta(s.foodOutAt, clock.gameNow)} | surrender ${eta(s.famineEndsAt, clock.gameNow)}`,
    );
  if (k.vassalage)
    console.log(
      `Vassal of ${k.vassalage.overlordName}${k.vassalage.rebellionAt ? ` | rebellion ${eta(k.vassalage.rebellionAt, clock.gameNow)}` : ''}`,
    );
  console.log(
    `Incoming: ${k.incoming.map((a) => `${a.fromKingdomName} → ${place(a.targetRegionId)} ${eta(a.arrivesAt, clock.gameNow)}`).join('; ') || 'none'}`,
  );
  console.log(`Unread notifications: ${notes.unread}`);
  for (const n of notes.latest) console.log(`  ${n.title} — ${n.body}`);
}

async function showMap(request: Request, k: KingdomView, map: MapView) {
  const connected = suppliedRegions(map, k.capitalRegionId);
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
            ? `${rangeText(sighting.troops)} (rough)`
            : '?'
        : rangeText(r.banditRange);
    const field = r.isCapital
      ? 'capital'
      : `${own?.fieldOrders?.stance ?? (mine ? 'hold' : 'field')} ${regionField(r.terrain)
          .map((p) => p.id)
          .join('/')}`;
    console.log(
      `${id(r.id)} ${r.name} | ${r.ownerName ?? 'neutral'} | ${r.terrain}${r.hasIron ? '+iron' : ''} ${field}${r.fortLevel ? ` fort L${r.fortLevel}` : ''} | def ${defenders} | adj ${adj.join(',')} ${mine ? `| supply ${connected.has(r.id) ? 'yes' : 'cut'}` : ''}`.trimEnd(),
    );
  }
}

async function main() {
  const [name, command = 'help', ...rawArgs] = process.argv.slice(2);
  const preview = command === 'march' && rawArgs.includes('--preview');
  const args = preview ? rawArgs.filter((a) => a !== '--preview') : rawArgs;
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
  const integer = (index: number, label: string) => {
    const value = Number(arg(index, label));
    if (!Number.isSafeInteger(value)) throw new Error(`${label} must be an integer`);
    return value;
  };
  if (command === 'costs') return costs(args[0], args[1] ? integer(1, 'level') : 1);
  const request = client(name);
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
  if (command === 'journal') {
    const { journals } = await request<{ journals: JournalView[] }>(`/seasons/${current.seasonId}/journals`);
    const latest = journals[0];
    return console.log(
      latest
        ? [latest.groupText, latest.myText].filter(Boolean).join('\n\n')
        : 'No journal published yet (09:00 Cairo).',
    );
  }

  const { kingdom: k } = await request<Reply>(base);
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
      const { visible } = await request<{ visible: VisibleDefence }>(`${base}/scout/${region}`);
      if (visible.kind === 'bandits' || visible.kind === 'adjacent')
        return console.log(
          `${visible.terrain} | ${visible.kind} | roughly ${rangeText(visible.troops)} defenders`,
        );
      if (visible.kind !== 'last_seen')
        return console.log(
          visible.kind === 'friendly' ? 'Owned region. See status.' : 'No scouting information.',
        );
      const { scout } = visible;
      return console.log(
        `${scout.terrain} | seen ${date(scout.seenAt)} Cairo | ${scout.unitsConcealed ? 'garrison concealed' : units(scout.units)} | ${scout.pieces.map((p) => `${p.kind}@${p.col},${p.row}`).join(', ') || 'no known forts'}`,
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
      const { kingdom, serverNow } = await act('/builds', 'POST', { type, regionId });
      const order = kingdom.queue.find((q) => q.type === type && q.regionId === regionId);
      return console.log(
        order
          ? `${id(order.id)} ${type} L${order.targetLevel} | ${eta(order.completesAt, serverNow)} Cairo`
          : `${type} order accepted`,
      );
    }
    case 'cancel': {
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
      const { kingdom, serverNow } = await act('/training', 'POST', { unit, count });
      const order = kingdom.training.find(
        (q) => !k.training.some((old) => old.id === q.id) && q.unit === unit,
      );
      return console.log(
        `${count} ${unit} ordered${order ? ` | ${id(order.id)} ${eta(order.completesAt, serverNow)} Cairo` : ''}`,
      );
    }
    case 'march': {
      const armyId = resolveId(
        arg(0, 'army'),
        k.armies.map((a) => a.id),
      );
      const army = k.armies.find((a) => a.id === armyId && a.status === 'stationed');
      if (!army?.regionId) throw new Error('no_army: choose a stationed army');
      const targetRegionId = await mapRegion(arg(1, 'region'));
      const order = {
        fromRegionId: army.regionId,
        targetRegionId,
        mode: args[2],
        plan: args[3] ? json(3, 'attack plan') : undefined,
        units: args[4] ? json(4, 'units') : army.units,
      };
      const result = await request<{
        estimate: BattleEstimate;
        targetRegionId: string;
        arrivesAt: number;
        serverNow: number;
      }>(`${base}/marches/preview`, 'POST', order);
      const { estimate } = result;
      console.log(
        `Estimate for ${id(result.targetRegionId)} | ${estimate.outlook} (${estimate.source})${estimate.defenders ? ` | defenders ${rangeText(estimate.defenders)}` : ''}${estimate.attackerLosses ? ` | possible losses ${rangeText(estimate.attackerLosses)}` : ''} | arrives ${eta(result.arrivesAt, result.serverNow)} Cairo`,
      );
      if (preview) return;
      const { kingdom, serverNow } = await act('/marches', 'POST', order);
      const march = kingdom.armies.find(
        (a) => a.status === 'marching' && !k.armies.some((old) => old.id === a.id),
      );
      return console.log(
        march?.targetRegionId
          ? `${id(march.id)} → ${id(march.targetRegionId)} | arrives ${eta(march.arrivesAt, serverNow)} Cairo`
          : 'March ordered',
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
    case 'rebellion':
      await act('/rebellion', 'POST');
      return console.log('Rebellion declared');
    case 'reports':
      if (!k.battles.length) return console.log('No battles yet.');
      for (const b of k.battles) {
        const win = (b.role === 'attacker') === (b.result === 'attacker_won');
        const { attackerBefore, attackerAfter, defenderBefore, defenderAfter } = b.log;
        console.log(
          `${id(b.id)} ${date(b.foughtAt)} Cairo | ${win ? 'won' : 'lost'} as ${b.role} vs ${b.opponentName ?? 'bandits'} at ${b.regionName}${b.captured ? ' (captured)' : ''} | attack ${unitTotal(attackerBefore)}→${unitTotal(attackerAfter)}, defense ${unitTotal(defenderBefore)}→${unitTotal(defenderAfter)}`,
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
  console.error(err.message);
  process.exitCode = 1;
});
