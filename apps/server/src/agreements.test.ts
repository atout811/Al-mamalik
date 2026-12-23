import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { nextClashAt, type AgreementTerms } from '@mamalik/shared';
import {
  hasPassage,
  proposeAgreement,
  readAgreements,
  respondToAgreement,
  settleProtectionAtClash,
} from './services/agreements.ts';
import { dispatchAid, withdrawAid } from './services/aid.ts';
import { scheduleJournal } from './services/journal.ts';
import { processDueEvents } from './services/events.ts';
import { seedActiveSeason, seedStandingArmy, type SeededSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const at = Date.UTC(2026, 11, 2, 8);
const hour = 3_600_000;
const iso = (time: number) => new Date(time).toISOString();
let db: TestDb;
let season: SeededSeason;
let a: SeededSeason['kingdoms'][number];
let b: SeededSeason['kingdoms'][number];
let c: SeededSeason['kingdoms'][number];

beforeEach(async () => {
  db = await createTestDb();
  const players = ['أحمد', 'منى', 'محمود'].map((name) => ({ id: randomUUID(), name }));
  for (const { id, name } of players) {
    await db.addAuthUser(id);
    await db.query('insert into players (id,display_name) values ($1,$2)', [id, name]);
  }
  season = await seedActiveSeason(db, players, at);
  const [first, second, third] = season.kingdoms;
  if (!first || !second || !third) throw new Error('Expected three kingdoms');
  [a, b, c] = [first, second, third];
  const [left, right] = [b.capitalRegionId, season.neutralRegionId].sort();
  await db.query('insert into region_adjacency (season_id,region_a,region_b) values ($1,$2,$3)', [
    season.seasonId,
    left,
    right,
  ]);
  await db.query(
    `update kingdoms set gold_amount=100,gold_cap=1000,food_amount=100,food_cap=1000,
       wood_amount=100,wood_cap=1000,resources_updated_at=$2 where season_id=$1`,
    [season.seasonId, iso(at)],
  );
});

afterEach(async () => db.close());

const propose = (terms: AgreementTerms) => proposeAgreement(db, a.id, { otherKingdomId: b.id, terms }, at);
const accept = (id: string) => respondToAgreement(db, b.id, id, { action: 'accept', revision: 0 }, at);
const events = (time: number) => processDueEvents(db, time, { seasonId: season.seasonId });
async function stock(id: string) {
  const [row] = await db.query<{ gold: number; wood: number; food: number }>(
    'select gold_amount as gold, wood_amount as wood, food_amount as food from kingdoms where id=$1',
    [id],
  );
  return row;
}

it('lets the proposer accept countered terms, charges passage once, and checks direction, purpose and expiry', async () => {
  const terms = { kind: 'passage', purpose: 'trade', hours: 4, price: 25 } as const;
  const offer = await propose(terms);
  const counter = await respondToAgreement(
    db,
    b.id,
    offer.id,
    {
      action: 'counter',
      revision: 0,
      terms: { ...terms, price: 30 },
    },
    at + hour,
  );
  expect(counter).toMatchObject({ awaitingId: a.id, revision: 1 });
  await expect(
    respondToAgreement(db, a.id, offer.id, { action: 'accept', revision: 0 }, at + hour),
  ).rejects.toMatchObject({ code: 'agreement_unavailable' });
  await expect(accept(offer.id)).rejects.toMatchObject({ code: 'agreement_unavailable' });
  const accepted = await respondToAgreement(db, a.id, offer.id, { action: 'accept', revision: 1 }, at + hour);
  expect(await stock(a.id)).toMatchObject({ gold: 70 });
  expect(await stock(b.id)).toMatchObject({ gold: 130 });
  expect(await hasPassage(db, season.seasonId, a.id, b.id, 'trade', at + hour)).toBe(true);
  expect(await hasPassage(db, season.seasonId, a.id, b.id, 'offensive', at + hour)).toBe(false);
  expect(await hasPassage(db, season.seasonId, b.id, a.id, 'trade', at + hour)).toBe(false);
  expect(await hasPassage(db, season.seasonId, a.id, b.id, 'trade', accepted.endsAt ?? 0)).toBe(false);
  await expect(
    respondToAgreement(db, a.id, offer.id, { action: 'accept', revision: 1 }, at + hour),
  ).rejects.toMatchObject({
    code: 'agreement_unavailable',
  });
  expect(await stock(a.id)).toMatchObject({ gold: 70 });
});

it('ships both sides on roads and skips a later installment without creating debt', async () => {
  const offer = await propose({
    kind: 'trade',
    send: { food: 80 },
    want: { wood: 50 },
    intervalHours: 8,
    installments: 2,
  });
  await accept(offer.id);
  expect(await stock(a.id)).toMatchObject({ food: 100, wood: 100 });
  await events(at);
  expect(await stock(a.id)).toMatchObject({ food: 20, wood: 100 });
  expect(await stock(b.id)).toMatchObject({ food: 100, wood: 50 });
  await events(at + 8 * hour);
  await events(at + 8 * hour);
  expect(await stock(a.id)).toMatchObject({ food: 20, wood: 150 });
  expect(await stock(b.id)).toMatchObject({ food: 180, wood: 50 });
  const [agreement] = await readAgreements(db, a.id, at + 8 * hour);
  expect(agreement).toMatchObject({
    status: 'fulfilled',
    shipments: [{ status: 'delivered' }, { status: 'delivered' }, { status: 'missed' }],
  });
});

it('loads several resources on one caravan, each with its own amount', async () => {
  const offer = await propose({
    kind: 'trade',
    send: { food: 30, wood: 45 },
    want: { gold: 20, wood: 10 },
    intervalHours: 8,
    installments: 1,
  });
  await accept(offer.id);
  await events(at);
  expect(await stock(a.id)).toMatchObject({ food: 70, wood: 55, gold: 100 });
  expect(await stock(b.id)).toMatchObject({ food: 100, wood: 90, gold: 80 });
  await events(at + 8 * hour);
  expect(await stock(a.id)).toMatchObject({ food: 70, wood: 65, gold: 120 });
  expect(await stock(b.id)).toMatchObject({ food: 130, wood: 135, gold: 80 });
});

it('sends nothing at all when one resource of the load is short', async () => {
  const offer = await propose({
    kind: 'trade',
    send: { food: 30, wood: 101 },
    intervalHours: 8,
    installments: 1,
  });
  await accept(offer.id);
  await events(at);
  expect(await stock(a.id)).toMatchObject({ food: 100, wood: 100 });
  expect((await readAgreements(db, a.id, at))[0]?.shipments).toMatchObject([{ status: 'missed' }]);
});

it('still runs a trade saved in the old one-resource shape', async () => {
  const offer = await propose({ kind: 'trade', send: { food: 1 }, intervalHours: 8, installments: 1 });
  await db.query('update diplomatic_agreements set terms=$2::jsonb where id=$1', [
    offer.id,
    JSON.stringify({
      kind: 'trade',
      resource: 'food',
      amount: 25,
      wantResource: 'wood',
      wantAmount: 15,
      intervalHours: 8,
      installments: 1,
    }),
  ]);
  expect((await readAgreements(db, b.id, at))[0]?.terms).toMatchObject({
    send: { food: 25 },
    want: { wood: 15 },
  });
  await accept(offer.id);
  await events(at);
  await events(at + 8 * hour);
  expect(await stock(a.id)).toMatchObject({ food: 75, wood: 115 });
  expect(await stock(b.id)).toMatchObject({ food: 125, wood: 85 });
});

it('does not debit either kingdom when the requested cargo is unaffordable', async () => {
  const offer = await propose({
    kind: 'trade',
    send: { food: 25 },
    want: { wood: 101 },
    intervalHours: 8,
    installments: 1,
  });
  await accept(offer.id);
  await events(at);
  expect(await stock(a.id)).toMatchObject({ food: 100, wood: 100 });
  expect(await stock(b.id)).toMatchObject({ food: 100, wood: 100 });
  expect((await readAgreements(db, a.id, at))[0]?.shipments).toMatchObject([{ status: 'missed' }]);
});

it('intercepts a traveling shipment once when an unpermitted third kingdom takes the road', async () => {
  const offer = await propose({
    kind: 'trade',
    send: { food: 20 },
    intervalHours: 8,
    installments: 1,
  });
  await accept(offer.id);
  await events(at);
  await db.query('update regions set owner_kingdom_id=$2 where id=$1', [season.neutralRegionId, c.id]);
  await events(at + 8 * hour);
  await events(at + 8 * hour);
  expect(await stock(a.id)).toMatchObject({ food: 80 });
  expect(await stock(b.id)).toMatchObject({ food: 100 });
  expect(await stock(c.id)).toMatchObject({ food: 120 });
  expect((await readAgreements(db, a.id, at + 8 * hour))[0]).toMatchObject({
    status: 'fulfilled',
    shipments: [{ status: 'intercepted' }],
  });
});

async function prepareProtection() {
  await db.query('update seasons set config=$2 where id=$1', [
    season.seasonId,
    JSON.stringify({ dailyClash: true, speed: 1, truce: false, days: 21 }),
  ]);
  await db.query(
    `insert into treaties (season_id,proposer_id,recipient_id,duration_hours,status,kind,proposal_ends_at,accepted_at,ends_at)
      values ($1,$2,$3,72,'active','defensive',$4,$4,$5)`,
    [season.seasonId, a.id, b.id, iso(at), iso(at + 72 * hour)],
  );
  return nextClashAt(at, { startsAt: at, speed: 1 });
}

it('pays for an on-time clash without battle and refunds the later missed clash', async () => {
  const clashAt = await prepareProtection();
  const offer = await propose({
    kind: 'protection',
    regionId: a.capitalRegionId,
    unit: 'swordsman',
    count: 10,
    clashAt,
    clashes: 2,
    price: 40,
  });
  await accept(offer.id);
  expect(await stock(a.id)).toMatchObject({ gold: 20 });
  expect(await stock(b.id)).toMatchObject({ gold: 100 });
  await seedStandingArmy(db, b.id, b.capitalRegionId, { swordsman: 10 });
  await db.query('update regions set owner_kingdom_id=$2 where id=$1', [season.neutralRegionId, b.id]);
  const aid = await dispatchAid(
    db,
    b.id,
    {
      fromRegionId: b.capitalRegionId,
      targetRegionId: a.capitalRegionId,
      unit: 'swordsman',
      count: 10,
    },
    at,
  );
  expect(aid.arrivesAt).toBe(at + hour / 2);
  await scheduleJournal(db, season.seasonId, clashAt);
  await events(clashAt);
  await db.transaction((tx) => settleProtectionAtClash(tx, season.seasonId, clashAt));
  await db.transaction((tx) => settleProtectionAtClash(tx, season.seasonId, clashAt));
  expect(await stock(a.id)).toMatchObject({ gold: 20 });
  // 40 paid, less the wages of the soldiers sent.
  expect((await stock(b.id))?.gold).toBeGreaterThan(135);
  expect((await readAgreements(db, a.id, clashAt))[0]?.status).toBe('active');
  // They stay until withdrawn, so the second promise is only missed if they leave.
  await withdrawAid(db, b.id, aid.id, clashAt);
  const secondClash = nextClashAt(clashAt, { startsAt: at, speed: 1 });
  await events(secondClash);
  expect(await stock(a.id)).toMatchObject({ gold: 60 });
  expect((await stock(b.id))?.gold).toBeLessThan(140);
  expect((await readAgreements(db, a.id, secondClash))[0]?.status).toBe('partial');
});

it('refunds each missed clash while leaving escrow for later promised clashes', async () => {
  const clashAt = await prepareProtection();
  const offer = await propose({
    kind: 'protection',
    regionId: a.capitalRegionId,
    unit: 'levy',
    count: 10,
    clashAt,
    clashes: 2,
    price: 40,
  });
  await accept(offer.id);
  expect(await stock(a.id)).toMatchObject({ gold: 20 });
  await db.transaction((tx) => settleProtectionAtClash(tx, season.seasonId, clashAt));
  expect(await stock(a.id)).toMatchObject({ gold: 60 });
  expect(await stock(b.id)).toMatchObject({ gold: 100 });
  expect((await readAgreements(db, b.id, clashAt))[0]?.status).toBe('active');
  const secondClash = nextClashAt(clashAt, { startsAt: at, speed: 1 });
  await db.transaction((tx) => settleProtectionAtClash(tx, season.seasonId, secondClash));
  expect(await stock(a.id)).toMatchObject({ gold: 100 });
  expect(await stock(b.id)).toMatchObject({ gold: 100 });
  expect((await readAgreements(db, b.id, secondClash))[0]?.status).toBe('refunded');
});
