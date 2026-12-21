import { expect, it } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';
import { completePactDeadline } from './services/politics.ts';
import { buildApp } from './app.ts';
import { seedActiveSeason, seedStandingArmy } from './test/fixtures.ts';
import { createTestDb } from './test/testDb.ts';

it('keeps requests private and prevents spoofed, duplicate and over-cap dispatches', async () => {
  const db = await createTestDb();
  const now = Date.UTC(2026, 11, 2, 10);
  const app = buildApp({ db, now: () => now, verifyToken: async (id) => ({ id }) });
  try {
    const players = ['أحمد', 'هشام', 'منى'].map((name, i) => ({
      name,
      id: 'aca2e98b-d912-473b-8ff5-cc3796baffb' + i,
    }));
    for (const p of players) {
      await db.addAuthUser(p.id);
      await db.query('insert into players (id, display_name) values ($1, $2)', [p.id, p.name]);
    }
    const season = await seedActiveSeason(db, players, now);
    const [a, b, c] = season.kingdoms;
    if (!a || !b || !c) throw Error('fixture');
    const targetRegionId = season.neutralRegionId;
    await db.query('update seasons set config = $1 where id = $2', [
      JSON.stringify({ dailyClash: true, truce: false, speed: 1, days: 21 }),
      season.seasonId,
    ]);
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [b.id, targetRegionId]);
    await seedStandingArmy(db, a.id, a.capitalRegionId, { swordsman: 18 });
    const call = (who: typeof a, path: string, payload?: object) =>
      app.inject({
        method: payload ? 'POST' : 'GET',
        url: '/rooms/' + season.roomId + '/' + path,
        headers: { authorization: 'Bearer ' + who.playerId },
        ...(payload ? { payload } : {}),
      });
    const map = async (who: typeof a) => (await call(who, 'map')).json<{ map: SeasonMapView }>().map;
    const force = { targetRegionId, unit: 'swordsman', count: 10 };
    const request = { ...force, allyId: a.id };
    const dispatch = { ...force, fromRegionId: a.capitalRegionId, slot: 4 };
    expect((await call(b, 'aid/request', request)).statusCode).toBe(409);
    const offer = await call(a, 'pacts', { regionId: targetRegionId, hours: 48, kind: 'defensive' });
    expect(offer.statusCode, offer.body).toBe(200);
    const accept = await call(b, 'pacts/' + offer.json().pactId, { action: 'accept' });
    expect(accept.statusCode, accept.body).toBe(200);
    const share = { regionId: targetRegionId, recipientId: b.id };
    await db.query('update kingdoms set gold_amount=200,gold_cap=400,resources_updated_at=$2 where id=$1', [
      a.id,
      new Date(now).toISOString(),
    ]);
    const report = await call(a, 'scout', { regionId: targetRegionId });
    expect(report.statusCode, report.body).toBe(200);
    expect((await call(a, 'scout/share', { ...share, recipientId: c.id })).statusCode).toBe(403);
    expect((await call(a, 'scout/share', share)).statusCode).toBe(200);
    const seen = (await map(b)).regions.find((r) => r.id === targetRegionId);
    expect(seen?.sharedScout).toEqual(report.json().report);
    expect(seen?.scout).toBeUndefined();
    expect((await call(b, 'scout/share', { ...share, recipientId: a.id })).statusCode).toBe(404);
    const allyCapital = async () => (await map(a)).regions.find((r) => r.id === b.capitalRegionId);
    expect((await allyCapital())?.fog).toBe('unseen');
    const [left, right] = [targetRegionId, c.capitalRegionId].sort();
    await db.query('insert into region_adjacency(season_id,region_a,region_b) values ($1,$2,$3)', [
      season.seasonId,
      left,
      right,
    ]);
    const march = {
      fromRegionId: a.capitalRegionId,
      targetRegionId: c.capitalRegionId,
      units: { swordsman: 5 },
    };
    expect((await call(a, 'armies/preview', march)).statusCode).toBe(409);
    const passage = { kind: 'passage', purpose: 'offensive', hours: 24, price: 0 };
    const offerPass = await call(a, 'agreements', { otherKingdomId: b.id, terms: passage });
    expect(offerPass.statusCode, offerPass.body).toBe(200);
    const url = 'agreements/' + offerPass.json().agreement.id;
    const counter = await call(b, url, {
      action: 'counter',
      revision: offerPass.json().agreement.revision,
      terms: { ...passage, hours: 12 },
    });
    expect(counter.statusCode, counter.body).toBe(200);
    expect((await map(c)).agreements).toEqual([]);
    expect(
      (await call(b, url, { action: 'accept', revision: counter.json().agreement.revision })).statusCode,
    ).toBe(409);
    expect(
      (await call(a, url, { action: 'accept', revision: offerPass.json().agreement.revision })).statusCode,
    ).toBe(409);
    const grant = await call(a, url, { action: 'accept', revision: counter.json().agreement.revision });
    expect(grant.statusCode, grant.body).toBe(200);
    expect((await call(a, 'armies/preview', march)).statusCode).toBe(200);
    await db.query('update diplomatic_agreements set ends_at=$1 where id=$2', [
      new Date(now).toISOString(),
      offerPass.json().agreement.id,
    ]);
    expect((await call(a, 'armies/preview', march)).statusCode).toBe(409);
    const upgrade = await call(a, 'pacts', { regionId: targetRegionId, hours: 48, kind: 'full' });
    expect((await call(b, 'pacts/' + upgrade.json().pactId, { action: 'accept' })).statusCode).toBe(200);
    expect(await allyCapital()).toMatchObject({ fog: 'visible', garrison: null, economy: null });
    expect((await map(c)).regions.find((r) => r.id === b.capitalRegionId)?.fog).toBe('unseen');
    const preview = await call(a, 'armies/preview', march);
    expect(preview.statusCode, preview.body).toBe(200);
    const invite = await call(a, 'campaigns', {
      allyId: b.id,
      ownTargetRegionId: c.capitalRegionId,
      allyTargetRegionId: c.capitalRegionId,
      ownRole: 'raid',
      allyRole: 'raid',
    });
    expect(invite.statusCode, invite.body).toBe(200);
    const campaignId = invite.json().campaign.id;
    expect((await map(c)).campaigns).toEqual([]);
    const join = await call(b, 'campaigns/' + campaignId, { action: 'accept' });
    expect(join.statusCode, join.body).toBe(200);
    const raid = await call(a, 'armies', { ...march, goal: 'raid', raidAction: 'loot', campaignId });
    expect(raid.statusCode, raid.body).toBe(200);
    const [army] = await db.query<{ path: string[]; warned_kingdom_id: string; arrives_at: Date }>(
      "select path,warned_kingdom_id,arrives_at from armies where status='marching' and kingdom_id=$1",
      [a.id],
    );
    expect(army?.path).toEqual([a.capitalRegionId, targetRegionId, c.capitalRegionId]);
    expect(army?.warned_kingdom_id).toBe(c.id);
    expect((army?.arrives_at.getTime() ?? 0) - now).toBeGreaterThanOrEqual(3 * 3600000);
    expect((await map(b)).campaigns?.find((c) => c.id === campaignId)?.proposerArmyId).toBeTruthy();
    const ask = await call(b, 'aid/request', request);
    expect(ask.statusCode, ask.body).toBe(200);
    expect((await map(a)).aid).toContainEqual(
      expect.objectContaining({ status: 'requested', senderId: a.id, recipientId: b.id }),
    );
    expect((await map(c)).aid).toEqual([]);
    expect((await call(a, 'aid/dispatch', { ...dispatch, count: 31 })).statusCode).toBe(400);
    expect((await call(c, 'aid/dispatch', { ...dispatch, senderId: a.id })).statusCode).toBe(400);
    const plan = await call(a, 'aid/preview', dispatch);
    expect(plan.statusCode, plan.body).toBe(200);
    const { path, clashAt, arrivesAt, returnsAt } = plan.json().preview;
    expect(path).toEqual([a.capitalRegionId, targetRegionId]);
    expect(arrivesAt).toBeLessThanOrEqual(clashAt);
    expect(returnsAt).toBeGreaterThan(clashAt);
    expect((await call(a, 'aid/dispatch', { ...dispatch, expectedClashAt: clashAt - 1 })).statusCode).toBe(
      409,
    );
    const send = await call(a, 'aid/dispatch', { ...dispatch, expectedClashAt: clashAt });
    expect(send.statusCode, send.body).toBe(200);
    expect((await call(a, 'aid/dispatch', dispatch)).statusCode).toBe(409);
    expect((await map(b)).aid?.filter((x) => x.status === 'marching')).toHaveLength(1);
    expect((await map(c)).aid).toEqual([]);
    const active = (await map(a)).pacts?.find((p) => p.kind === 'full');
    if (!active) throw Error('missing full pact');
    await db.transaction((tx) => completePactDeadline(tx, { treatyId: active.id }, active.endsAt));
    expect(await allyCapital()).toMatchObject({ fog: 'remembered', seenAt: active.endsAt, garrison: null });
  } finally {
    await app.close();
    await db.close();
  }
});
