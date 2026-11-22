import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CAPITAL_BASE_RATE_PER_HOUR,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  FESTIVALS,
  FOOD_PER_PERSON_PER_HOUR,
  MS_PER_HOUR,
  POPULARITY,
  STARTING_POPULATION,
  STARTING_ARMY,
  TAXES,
  armyUpkeep,
  currentAmount,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const startingUpkeep = armyUpkeep(STARTING_ARMY, false, ARMY_ABROAD_UPKEEP_MULTIPLIER);
const USER = '11111111-1111-4111-8111-111111111111';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';

interface View {
  population: number;
  populationCap: number;
  resources: Record<string, { amount: number; ratePerHour: number; cap: number; updatedAt: number }>;
  resourceBreakdown: Record<string, { kind: string; rate: number }[]>;
  people: {
    popularity: number;
    target: number;
    mood: string;
    tax: string;
    ration: string;
    effectiveTax: string;
    graceEndsAt: number | null;
    festival: { kind: string; until: number } | null;
    reasons: { kind: string; value: number }[];
    recruitHeadroom: number;
    populationChangePerHour: number;
  };
}
const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
const setPeople = (payload: object) =>
  app.inject({ method: 'PUT', url: `/kingdoms/${kingdomId}/popularity`, headers, payload });
const festival = (kind: string) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdomId}/festivals`, headers, payload: { kind } });
const hours = (h: number) => STARTS + h * MS_PER_HOUR;

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'p',
  });
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('popularity', () => {
  it('starts growing at neutral popularity, with normal tax, rations and army upkeep', async () => {
    const v = await get();
    expect(v.people).toMatchObject({
      popularity: POPULARITY.start,
      tax: 'normal',
      ration: 'normal',
      mood: 'content',
    });
    expect(v.population).toBe(STARTING_POPULATION);
    expect(v.people.populationChangePerHour).toBe(1);
    expect(v.resources['food']?.ratePerHour).toBeCloseTo(
      CAPITAL_BASE_RATE_PER_HOUR.food - STARTING_POPULATION * FOOD_PER_PERSON_PER_HOUR - startingUpkeep.food,
    );
    expect(v.resources['gold']?.ratePerHour).toBeCloseTo(
      CAPITAL_BASE_RATE_PER_HOUR.gold +
        STARTING_POPULATION * TAXES.normal.goldPerPerson -
        startingUpkeep.gold,
    );
    expect(v.resourceBreakdown['gold']?.some((s) => s.kind === 'people')).toBe(true);
  });

  it('gifts cost gold and raise popularity, so people come and the cap holds', async () => {
    expect((await setPeople({ tax: 'gifts', ration: 'double' })).statusCode).toBe(200);
    const v = await get();
    expect(v.people).toMatchObject({ tax: 'gifts', ration: 'double', target: 80 });
    expect(v.resources['gold']?.ratePerHour).toBeLessThan(CAPITAL_BASE_RATE_PER_HOUR.gold);
    clock = hours(24 * 6);
    await processDueEvents(db, clock);
    const later = await get();
    expect(later.population).toBeGreaterThan(STARTING_POPULATION);
    expect(later.population).toBeLessThanOrEqual(later.populationCap);
    expect(later.people.mood === 'thrilled' || later.people.mood === 'happy').toBe(true);
  });

  it('harsh taxes bring gold but the grace lapses them to normal while the player is away', async () => {
    await setPeople({ tax: 'harsh' });
    const now = await get();
    expect(now.people.graceEndsAt).toBe(hours(POPULARITY.harshGraceHours));
    expect(now.resources['gold']?.ratePerHour).toBeGreaterThan(
      CAPITAL_BASE_RATE_PER_HOUR.gold +
        STARTING_POPULATION * TAXES.normal.goldPerPerson -
        startingUpkeep.gold,
    );
    clock = hours(24 * 3);
    await processDueEvents(db, clock);
    const later = await get();
    expect(later.people.effectiveTax).toBe('normal');
    expect(later.people.popularity).toBeGreaterThan(40);
    expect(later.population).toBeGreaterThanOrEqual(POPULARITY.minPopulation);
  });

  it('holds a festival: pays, lifts popularity, ends by itself, and only one at a time', async () => {
    const def = FESTIVALS.games;
    const before = await get();
    expect((await festival('games')).statusCode).toBe(201);
    const v = await get();
    expect(v.people.festival?.kind).toBe('games');
    expect(v.people.reasons.some((r) => r.kind === 'festival')).toBe(true);
    expect(currentAmount(v.resources['gold'] as never, clock)).toBeCloseTo(
      currentAmount(before.resources['gold'] as never, clock) - (def.cost.gold ?? 0),
      3,
    );
    const again = await festival('feast');
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('festival_active');
    clock = hours(def.hours + 1);
    await processDueEvents(db, clock);
    expect((await get()).people.festival).toBeNull();
  });

  it('refuses a festival it cannot pay for, and bad settings', async () => {
    await db.query('update kingdoms set gold_amount = 5 where id = $1', [kingdomId]);
    const poor = await festival('games');
    expect(poor.statusCode).toBe(409);
    expect(poor.json().error).toBe('not_enough_resources');
    expect((await setPeople({ tax: 'ridiculous' })).statusCode).toBe(400);
    expect((await setPeople({})).statusCode).toBe(400);
  });

  it('schedules a wake-up no later than the end of the festival', async () => {
    await festival('feast');
    const events = await db.query<{ fires_at: Date }>(
      `select fires_at from scheduled_events where type = 'popularity_watch' and status = 'pending' and payload->>'kingdomId' = $1`,
      [kingdomId],
    );
    expect(events.length).toBe(1);
    expect(events[0]?.fires_at.getTime()).toBeLessThanOrEqual(hours(FESTIVALS.feast.hours));
  });
});
