import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { proposeCampaign, readCampaigns, respondCampaign } from './services/campaigns.ts';
import { processDueEvents } from './services/events.ts';
import { completeJournal } from './services/journal.ts';
import { startMarch } from './services/march.ts';
import { seedActiveSeason, seedStandingArmy } from './test/fixtures.ts';
import { createTestDb } from './test/testDb.ts';

it('confirms separate campaign legs and recalls only the ally that withdraws', async () => {
  const db = await createTestDb();
  try {
    const at = Date.UTC(2026, 11, 2, 8);
    const players = ['أحمد', 'هشام', 'منى'].map((name) => ({ name, id: randomUUID() }));
    for (const player of players) {
      await db.addAuthUser(player.id);
      await db.query('insert into players (id,display_name) values ($1,$2)', [player.id, player.name]);
    }
    const {
      seasonId,
      neutralRegionId: target,
      kingdoms: [a, b, enemy],
    } = await seedActiveSeason(db, players, at);
    if (!a || !b || !enemy) throw new Error('missing kingdoms');
    await db.query('update seasons set config=$2 where id=$1', [
      seasonId,
      JSON.stringify({ dailyClash: true, combatV5: true, truce: false, speed: 1, days: 21 }),
    ]);
    await db.query('update regions set owner_kingdom_id=$2 where id=$1', [target, enemy.id]);
    await db.query('insert into region_adjacency (season_id,region_a,region_b) values ($1,$2,$3)', [
      seasonId,
      ...[b.capitalRegionId, target].sort(),
    ]);
    const now = new Date(at).toISOString();
    await db.query(
      `insert into treaties (season_id,proposer_id,recipient_id,duration_hours,status,kind,proposal_ends_at,accepted_at,ends_at)
       values ($1,$2,$3,48,'active','defensive',$4,$4,$4::timestamptz + interval '48 hours')`,
      [seasonId, a.id, b.id, now],
    );
    for (const k of [a, b]) await seedStandingArmy(db, k.id, k.capitalRegionId, { swordsman: 12 });
    await seedStandingArmy(db, enemy.id, target, { archer: 2 });
    const campaign = await proposeCampaign(
      db,
      a.id,
      {
        allyId: b.id,
        ownTargetRegionId: target,
        allyTargetRegionId: target,
        ownRole: 'raid',
        allyRole: 'occupy',
      },
      at,
    );
    expect(await readCampaigns(db, enemy.id, at)).toEqual([]);
    const order = { targetRegionId: target, units: { swordsman: 10 }, campaignId: campaign.id };
    await expect(
      startMarch(
        db,
        a.id,
        { ...order, fromRegionId: a.capitalRegionId, goal: 'raid', raidAction: 'loot' },
        at,
      ),
    ).rejects.toMatchObject({ code: 'campaign_unavailable' });
    await respondCampaign(db, b.id, campaign.id, { action: 'accept' }, at);
    await expect(
      startMarch(
        db,
        b.id,
        { ...order, fromRegionId: b.capitalRegionId, goal: 'raid', raidAction: 'loot' },
        at,
      ),
    ).rejects.toMatchObject({ code: 'campaign_unavailable' });
    const first = await startMarch(
      db,
      a.id,
      { ...order, fromRegionId: a.capitalRegionId, goal: 'raid', raidAction: 'loot' },
      at,
    );
    const second = await startMarch(
      db,
      b.id,
      { ...order, fromRegionId: b.capitalRegionId, goal: 'occupy' },
      at + 1,
    );
    expect(first.arrivesAt).toBe(campaign.clashAt);
    expect(second.arrivesAt).toBe(campaign.clashAt);
    expect((await readCampaigns(db, a.id, at))[0]).toMatchObject({
      proposerArmyId: first.armyId,
      recipientArmyId: second.armyId,
      status: 'active',
    });
    await respondCampaign(db, b.id, campaign.id, { action: 'withdraw' }, at + 60_000);
    expect((await readCampaigns(db, a.id, at))[0]?.status).toBe('withdrawn');
    const armies = await db.query<{ id: string; status: string }>(
      'select id,status from armies where id=any($1::uuid[])',
      [[first.armyId, second.armyId]],
    );
    expect(armies).toEqual(
      expect.arrayContaining([
        { id: first.armyId, status: 'marching' },
        { id: second.armyId, status: 'returning' },
      ]),
    );
    await db.query(
      'update kingdoms set food_amount=1000, food_cap=1000, gold_amount=1000, gold_cap=1000, resources_updated_at=$2 where season_id=$1',
      [seasonId, now],
    );
    await processDueEvents(db, campaign.clashAt, { seasonId });
    await db.transaction((tx) => completeJournal(tx, { seasonId }, campaign.clashAt));
    const battles = await db.query<{ effect: { campaignId?: string } }>(
      'select effect from battles where season_id=$1',
      [seasonId],
    );
    expect(battles).toEqual([{ effect: expect.objectContaining({ campaignId: campaign.id }) }]);
    const journal = await db.query<{ body: string }>(
      'select body from chronicle_entries where season_id=$1',
      [seasonId],
    );
    expect(journal.some((j) => j.body.includes('حملة أحمد وهشام'))).toBe(true);
  } finally {
    await db.close();
  }
});
