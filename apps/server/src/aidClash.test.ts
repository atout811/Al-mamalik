import { randomUUID } from 'node:crypto';
import { buildArenaV5, placementProblemV5, type SimV5SquadInput } from '@mamalik/shared';
import { reserveAidV5 } from './services/formations.ts';
import { expect, it } from 'vitest';
import { dispatchAid, previewAid, readAid, requestAid } from './services/aid.ts';
import { regionTroops } from './services/armyRoster.ts';
import { processDueEvents } from './services/events.ts';
import { completeJournal } from './services/journal.ts';
import { startMarch } from './services/march.ts';
import { seedActiveSeason, seedStandingArmy } from './test/fixtures.ts';
import { createTestDb } from './test/testDb.ts';

it('deploys allied troops in a V5 clash and returns only the surviving aid to the sender', async () => {
  const db = await createTestDb();
  try {
    const at = Date.UTC(2026, 11, 2, 8);
    const players = ['أحمد', 'هشام', 'منى', 'مها'].map((name) => ({ name, id: randomUUID() }));
    for (const player of players) {
      await db.addAuthUser(player.id);
      await db.query('insert into players (id, display_name) values ($1,$2)', [player.id, player.name]);
    }
    const {
      seasonId,
      neutralRegionId: targetRegionId,
      kingdoms: [sender, defender, attacker, other],
    } = await seedActiveSeason(db, players, at);
    if (!sender || !defender || !attacker || !other) throw new Error('missing kingdoms');
    await db.query('update seasons set config = $2 where id=$1', [
      seasonId,
      JSON.stringify({ dailyClash: true, combatV5: true, truce: false, speed: 1, days: 21 }),
    ]);
    await db.query('update regions set owner_kingdom_id=$2 where id=$1', [targetRegionId, defender.id]);
    const road = [attacker.capitalRegionId, targetRegionId].sort();
    await db.query('insert into region_adjacency (season_id,region_a,region_b) values ($1,$2,$3)', [
      seasonId,
      ...road,
    ]);
    const now = new Date(at).toISOString();
    await db.query(
      `insert into treaties (season_id,proposer_id,recipient_id,duration_hours,status,kind,proposal_ends_at,accepted_at,ends_at)
       values ($1,$2,$3,48,'active','defensive',$4,$4,$4::timestamptz + interval '48 hours'),
              ($1,$5,$3,48,'active','defensive',$4,$4,$4::timestamptz + interval '48 hours')`,
      [seasonId, sender.id, defender.id, now, other.id],
    );
    await seedStandingArmy(db, sender.id, sender.capitalRegionId, { archer: 36 });
    await seedStandingArmy(db, attacker.id, attacker.capitalRegionId, { spearman: 30 });
    const request = { allyId: sender.id, targetRegionId, unit: 'archer' as const, count: 20 };
    const first = await requestAid(db, defender.id, request, at);
    const revised = await requestAid(db, defender.id, { ...request, count: 30 }, at);
    expect(revised).toMatchObject({ id: first.id, count: 30 });
    await requestAid(db, defender.id, { ...request, allyId: other.id }, at);
    const order = {
      fromRegionId: sender.capitalRegionId,
      targetRegionId,
      unit: 'archer' as const,
      count: 30,
      slot: 12,
    };
    const preview = await previewAid(db, sender.id, order, at);
    expect(preview.path).toEqual([sender.capitalRegionId, targetRegionId]);
    expect(await regionTroops(db, sender.capitalRegionId)).toEqual({ archer: 36 });
    await expect(
      dispatchAid(db, sender.id, { ...order, expectedClashAt: preview.clashAt + 1 }, at),
    ).rejects.toMatchObject({ code: 'aid_unavailable' });
    const aid = await dispatchAid(db, sender.id, { ...order, expectedClashAt: preview.clashAt }, at);
    expect(aid).toMatchObject({
      departsAt: at,
      path: preview.path,
      arrivesAt: preview.arrivesAt,
      clashAt: preview.clashAt,
    });
    expect(await readAid(db, other.id, at)).toEqual([]);
    expect(await regionTroops(db, sender.capitalRegionId)).toEqual({ archer: 6 });
    const army = await startMarch(
      db,
      attacker.id,
      {
        fromRegionId: attacker.capitalRegionId,
        targetRegionId,
        goal: 'raid',
        raidAction: 'loot',
        units: { spearman: 30 },
      },
      at,
    );
    // The lightweight season fixture has no producing sites. Fund its troops through this clash.
    await db.query(
      'update kingdoms set food_amount=1000, food_cap=1000, gold_amount=1000, gold_cap=1000, resources_updated_at=$2 where season_id=$1',
      [seasonId, now],
    );
    expect(army.arrivesAt).toBe(aid.clashAt);
    await processDueEvents(db, aid.clashAt, { seasonId });
    await db.transaction((tx) => completeJournal(tx, { seasonId }, aid.clashAt));
    const [battle] = await db.query<{
      log: { squads: { side: string; unit: string; size: number }[] };
      effect: unknown;
    }>('select log, effect from battles where season_id=$1', [seasonId]);
    expect(battle?.log.squads).toContainEqual(
      expect.objectContaining({ side: 'defender', unit: 'archer', size: 30 }),
    );
    expect((await regionTroops(db, targetRegionId)).archer ?? 0).toBe(0);
    const [returned] = await readAid(db, sender.id, aid.clashAt);
    if (!returned?.arrivesAt) throw new Error('expected surviving allied archers on the return road');
    expect(returned.status).toBe('returning');
    expect(returned.arrivesAt).toBe(preview.returnsAt);
    await processDueEvents(db, returned.arrivesAt, { seasonId });
    expect((await regionTroops(db, sender.capitalRegionId)).archer).toBe(6 + returned.count);
    expect(await readAid(db, sender.id, aid.clashAt)).toEqual([]);
  } finally {
    await db.close();
  }
});

it('reserves an allied squad on a physically filled V5 board without merging it into local levy', () => {
  const arena = { ...buildArenaV5({ terrain: 'plain', key: 'aid-capacity' }), squadCap: 100 };
  const squads: SimV5SquadInput[] = [];
  const zone = arena.zones.defender;
  for (let y = zone.y0; y <= zone.y1; y++)
    for (let x = 0; x < arena.width; x++) {
      const candidate = { x, y, unit: 'levy' as const, size: 2 };
      if (!placementProblemV5(arena, 'defender', [...squads, candidate])) squads.push(candidate);
    }
  const guard = squads.at(-1);
  if (!guard) throw new Error('empty deployment');
  squads[squads.length - 1] = { ...guard, size: 10 };
  const fit = reserveAidV5(arena, { squads }, { slot: 7, unit: 'levy', count: 15 }, 10);
  expect(fit.squads[0]).toMatchObject({ unit: 'levy', size: 15 });
  expect(fit.squads.at(-1)).toMatchObject({ unit: 'levy', size: 10 });
  expect(fit.squads.slice(1, -1).reduce((n, q) => n + q.size, 0)).toBe(2 * (squads.length - 1));
  expect(placementProblemV5(arena, 'defender', fit.squads)).toBeNull();
});
