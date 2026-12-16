import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { RegionFormationView, SeasonMapView, FormationTemplateView } from '@mamalik/shared';
import { simulateBattle } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { resolveArmyAttack, resolveRegionDefence } from './services/formations.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let roomId = '';
let capitalId = '';
let otherId = '';

beforeEach(async () => {
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => T0 });
  for (const [who, name] of [
    [A, 'كريم'],
    [B, 'منى'],
    [C, 'سيف'],
  ] as const) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'الشلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
  const map = (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(A) })).json()
    .map as SeasonMapView;
  capitalId = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId ?? '';
  otherId = map.kingdoms.find((k) => k.id !== map.myKingdomId)?.capitalRegionId ?? '';
  await setGarrison(capitalId, { levy: 60, archer: 30, spearman: 25 });
});
afterEach(() => db.close());

async function setGarrison(regionId: string, units: Record<string, number>) {
  for (const [u, n] of Object.entries(units))
    await db.query(
      `insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)
       on conflict (region_id, unit_type) do update set count = excluded.count`,
      [regionId, u, n],
    );
}

const call = (method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object, who = A) =>
  app.inject({ method, url: `/rooms/${roomId}/${path}`, headers: as(who), ...(payload ? { payload } : {}) });
const view = (res: { json(): unknown }) => (res.json() as { formation: RegionFormationView }).formation;
const templates = (res: { json(): unknown }) =>
  (res.json() as { templates: FormationTemplateView[] }).templates;

const handSet = {
  cells: [
    { unit: 'levy', size: 30, col: 0, row: 0 },
    { unit: 'spearman', size: 25, col: 0, row: 2 },
    { unit: 'archer', size: 30, col: 1, row: 2 },
    { unit: 'levy', size: 30, col: null, row: null },
  ],
  fortPieces: [
    { piece: 'fence', col: 0, row: 0 },
    { piece: 'fence', col: 0, row: 2 },
    { piece: 'fence', col: 0, row: 4 },
  ],
};

describe('region defence formation', () => {
  it('starts from the built-in formation with the fort pieces placed', async () => {
    const res = await call('GET', `regions/${capitalId}/formation`);
    expect(res.statusCode).toBe(200);
    const f = view(res);
    expect(f.source).toBe('auto');
    expect(f.fortLevel).toBe(1);
    expect(f.fortPieces).toHaveLength(3);
    expect(f.cells.reduce((n, c) => n + c.size, 0)).toBe(115);
    expect(f.garrison).toEqual({ levy: 60, archer: 30, spearman: 25 });
  });

  it('saves by hand and checks the rules', async () => {
    const res = await call('PUT', `regions/${capitalId}/formation`, handSet);
    expect(res.statusCode).toBe(200);
    expect(view(res).source).toBe('saved');
    expect(view(res).cells).toEqual(handSet.cells);
    expect(view(res).fortPieces).toEqual(handSet.fortPieces);

    const tooMany = { ...handSet, cells: [{ unit: 'archer', size: 31, col: 1, row: 1 }] };
    expect((await call('PUT', `regions/${capitalId}/formation`, tooMany)).json().error).toBe(
      'formation_not_enough_troops',
    );
    const wall = { cells: [], fortPieces: [{ piece: 'wall', col: 0, row: 0 }] };
    expect((await call('PUT', `regions/${capitalId}/formation`, wall)).json().error).toBe(
      'formation_bad_piece',
    );
    const seven = {
      cells: [0, 1, 2, 3, 4]
        .map((row) => ({ unit: 'levy', size: 5, col: 0, row }))
        .concat([
          { unit: 'levy', size: 5, col: 1, row: 0 },
          { unit: 'levy', size: 5, col: 1, row: 1 },
        ]),
    };
    expect((await call('PUT', `regions/${capitalId}/formation`, seven)).json().error).toBe(
      'formation_board_full',
    );
    expect((await call('PUT', `regions/${otherId}/formation`, handSet)).statusCode).toBe(403);
    expect((await call('GET', `regions/${capitalId}/formation`, undefined, B)).statusCode).toBe(403);
  });

  it('fits the saved formation to the garrison at battle time', async () => {
    await call('PUT', `regions/${capitalId}/formation`, handSet);
    await setGarrison(capitalId, { levy: 40, archer: 10 });
    await db.query(`delete from garrisons where region_id = $1 and unit_type = 'spearman'`, [capitalId]);
    const { side, fortLevel } = await resolveRegionDefence(db, capitalId);
    expect(fortLevel).toBe(1);
    expect(side.squads.map((s) => [s.unit, s.size, s.col])).toEqual([
      ['levy', 30, 0],
      ['archer', 10, 1],
      ['levy', 10, null],
      ['levy', 2, null], // home guard tops the garrison up to its size (GDD §8)
    ]);
    expect(side.fortPieces).toHaveLength(3);
  });
});

describe('fort placement rule', () => {
  const fort2 = () =>
    db.query(`update region_slots set level = 2 where region_id = $1 and building = 'fort'`, [capitalId]);
  const wall = [{ piece: 'wall', col: 0, row: 1 }];
  const tower = [{ piece: 'tower', col: 1, row: 1 }];

  it('refuses to save a squad on a wall or a non-archer on a tower', async () => {
    await fort2();
    const onWall = { cells: [{ unit: 'levy', size: 10, col: 0, row: 1 }], fortPieces: wall };
    expect((await call('PUT', `regions/${capitalId}/formation`, onWall)).json().error).toBe(
      'formation_bad_placement',
    );
    const wrongTower = { cells: [{ unit: 'levy', size: 10, col: 1, row: 1 }], fortPieces: tower };
    expect((await call('PUT', `regions/${capitalId}/formation`, wrongTower)).json().error).toBe(
      'formation_bad_placement',
    );
    const archerTower = { cells: [{ unit: 'archer', size: 10, col: 1, row: 1 }], fortPieces: tower };
    expect((await call('PUT', `regions/${capitalId}/formation`, archerTower)).statusCode).toBe(200);
  });

  it('moves a legacy illegal squad off the wall at battle time, keeping every soldier', async () => {
    await fort2();
    // Saved before the rule: a levy squad stands where a wall now is.
    await db.query(
      `insert into formations (kingdom_id, region_id, template_id, cells, fort_pieces, updated_at)
       select owner_kingdom_id, $1, null, $2::jsonb, $3::jsonb, now() from regions where id = $1`,
      [
        capitalId,
        JSON.stringify([
          { unit: 'levy', size: 30, col: 0, row: 1 },
          { unit: 'archer', size: 30, col: 1, row: 1 },
        ]),
        JSON.stringify([...wall, ...tower]),
      ],
    );
    const { side } = await resolveRegionDefence(db, capitalId);
    expect(side.squads.reduce((n, c) => n + c.size, 0)).toBeGreaterThanOrEqual(60);
    const levy = side.squads.find((c) => c.unit === 'levy' && c.size === 30);
    expect(levy?.col).not.toBeNull();
    expect(side.squads.some((c) => c.col === 0 && c.row === 1)).toBe(false);
    expect(side.squads.find((c) => c.unit === 'archer')).toMatchObject({ col: 1, row: 1 });
    expect(() =>
      simulateBattle({ squads: side.squads }, side, { terrain: 'plain', fortLevel: 2 }, 'legacy'),
    ).not.toThrow();
  });
});

describe('home guard', () => {
  it('an empty region defends with a free levy militia that is never stored', async () => {
    await db.query('delete from garrisons where region_id = $1', [capitalId]);
    const { side, militia } = await resolveRegionDefence(db, capitalId);
    expect(militia).toBeGreaterThan(0);
    expect(side.squads.reduce((n, q) => n + q.size, 0)).toBe(militia);
    const v = view(await call('GET', `regions/${capitalId}/formation`));
    expect(v.homeGuard).toBe(militia);
    expect(v.garrison).toEqual({});
  });

  it('keeps free militia out of the editable formation so it can be saved unchanged', async () => {
    await db.query('delete from garrisons where region_id = $1', [capitalId]);
    await setGarrison(capitalId, { archer: 10 });
    const before = view(await call('GET', `regions/${capitalId}/formation`));
    expect(before.homeGuard).toBeGreaterThan(0);
    expect(before.cells.reduce((n, c) => n + c.size, 0)).toBe(10);
    const saved = await call('PUT', `regions/${capitalId}/formation`, {
      cells: before.cells,
      fortPieces: before.fortPieces,
    });
    expect(saved.statusCode).toBe(200);
    const { side, militia } = await resolveRegionDefence(db, capitalId);
    expect(side.squads.reduce((n, c) => n + c.size, 0)).toBe(10 + militia);
  });

  it('bandits get no home guard: they fight with exactly the men they have', async () => {
    const [camp] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id is null order by id limit 1',
    );
    await db.query('delete from garrisons where region_id = $1', [camp?.id]);
    await setGarrison(camp?.id ?? '', { levy: 6, archer: 1, spearman: 4 });
    const { side, militia } = await resolveRegionDefence(db, camp?.id ?? '');
    expect(militia).toBe(0);
    const fought: Record<string, number> = {};
    for (const q of side.squads) fought[q.unit] = (fought[q.unit] ?? 0) + q.size;
    expect(fought).toEqual({ levy: 6, archer: 1, spearman: 4 });
  });
});

describe('templates', () => {
  const tCells = [
    { unit: 'levy', share: 0.5, col: 0, row: 1 },
    { unit: 'levy', share: 0.5, col: 0, row: 3 },
    { unit: 'archer', share: 1, col: 2, row: 2 },
  ];

  it('creates up to 5, one default, unique names', async () => {
    const first = await call('POST', 'formation-templates', { name: 'حدود', cells: tCells, isDefault: true });
    expect(first.statusCode).toBe(200);
    expect(templates(first)[0]).toMatchObject({ slot: 1, name: 'حدود', isDefault: true, linked: 0 });
    expect((await call('POST', 'formation-templates', { name: 'حدود', cells: [] })).json().error).toBe(
      'template_name_taken',
    );
    const second = await call('POST', 'formation-templates', { name: 'داخلي', cells: [], isDefault: true });
    expect(
      templates(second)
        .filter((t) => t.isDefault)
        .map((t) => t.name),
    ).toEqual(['داخلي']);
    for (const n of ['٣', '٤', '٥']) await call('POST', 'formation-templates', { name: n, cells: [] });
    expect((await call('POST', 'formation-templates', { name: '٦', cells: [] })).json().error).toBe(
      'template_limit',
    );
    const bad = [
      { unit: 'levy', share: 0.8, col: 0, row: 0 },
      { unit: 'levy', share: 0.8, col: 0, row: 1 },
    ];
    const id = templates(second)[0]?.id ?? '';
    expect((await call('PATCH', `formation-templates/${id}`, { cells: bad })).json().error).toBe(
      'formation_bad_cell',
    );
    expect(templates(await call('DELETE', `formation-templates/${id}`))).toHaveLength(4);
  });

  it('a region without a formation takes the default template', async () => {
    await call('POST', 'formation-templates', { name: 'حدود', cells: tCells, isDefault: true });
    const f = view(await call('GET', `regions/${capitalId}/formation`));
    expect(f.source).toBe('template');
    expect(f.cells).toEqual([
      { unit: 'levy', size: 30, col: 0, row: 1 },
      { unit: 'levy', size: 30, col: 0, row: 3 },
      { unit: 'archer', size: 30, col: 2, row: 2 },
      // The spearmen the template has no place for take the first free front cell, not the reserve.
      { unit: 'spearman', size: 25, col: 0, row: 2 },
    ]);
  });

  it('links, follows template edits and the garrison, unlinks keeping squads', async () => {
    const id = templates(await call('POST', 'formation-templates', { name: 'حدود', cells: tCells })).at(
      0,
    )?.id;
    const linked = view(await call('PUT', `regions/${capitalId}/formation/template`, { templateId: id }));
    expect(linked).toMatchObject({ source: 'template', templateId: id });
    expect(templates(await call('GET', 'formation-templates'))[0]?.linked).toBe(1);

    await call('PATCH', `formation-templates/${id}`, {
      cells: [{ unit: 'archer', share: 1, col: 0, row: 0 }],
    });
    await setGarrison(capitalId, { archer: 44 });
    const after = view(await call('GET', `regions/${capitalId}/formation`));
    expect(after.cells[0]).toEqual({ unit: 'archer', size: 44, col: 0, row: 0 });

    const unlinked = view(await call('PUT', `regions/${capitalId}/formation/template`, { templateId: null }));
    expect(unlinked.source).toBe('saved');
    expect(unlinked.cells).toEqual(after.cells);

    // Linking can carry the region's fort pieces; saving by hand unlinks.
    const pieces = [{ piece: 'fence', col: 0, row: 0 }];
    const kept = view(
      await call('PUT', `regions/${capitalId}/formation/template`, { templateId: id, fortPieces: pieces }),
    );
    expect(kept.fortPieces[0]).toEqual(pieces[0]);
    expect(kept.fortPieces).toHaveLength(3);
    const bad = { templateId: id, fortPieces: [{ piece: 'fence', col: 2, row: 0 }] };
    expect((await call('PUT', `regions/${capitalId}/formation/template`, bad)).json().error).toBe(
      'formation_bad_piece',
    );
    await call('PUT', `regions/${capitalId}/formation/template`, { templateId: id });
    expect(view(await call('PUT', `regions/${capitalId}/formation`, handSet)).templateId).toBeNull();
  });
});

describe('attack formation', () => {
  async function army(status = 'marching') {
    const [s] = await db.query<{ season_id: string; kingdom_id: string }>(
      'select r.season_id, r.owner_kingdom_id as kingdom_id from regions r where r.id = $1',
      [capitalId],
    );
    const [a] = await db.query<{ id: string }>(
      `insert into armies (season_id, kingdom_id, status, goal, raid_action, origin_region_id, target_region_id,
         path, departs_at, arrives_at)
       values ($1, $2, $3, 'raid', 'loot', $4, $5, $6::jsonb, $7, $8) returning id`,
      [
        s?.season_id,
        s?.kingdom_id,
        status,
        capitalId,
        otherId,
        JSON.stringify([capitalId, otherId]),
        new Date(T0).toISOString(),
        new Date(T0 + 4 * 3_600_000).toISOString(),
      ],
    );
    await db.query(
      `insert into army_units (army_id, unit_type, count) values ($1, 'swordsman', 40), ($1, 'archer', 20)`,
      [a?.id],
    );
    return a?.id ?? '';
  }

  it('is stored for the battle and checked against the army', async () => {
    const armyId = await army();
    const start = (await call('GET', `armies/${armyId}/formation`)).json().formation;
    expect(start.units).toEqual({ swordsman: 40, archer: 20 });
    const cells = [
      { unit: 'swordsman', size: 40, col: 0, row: 2 },
      { unit: 'archer', size: 20, col: 2, row: 2 },
    ];
    const res = await call('PUT', `armies/${armyId}/formation`, { cells });
    expect(res.statusCode).toBe(200);
    expect((await resolveArmyAttack(db, armyId)).squads.map((s) => s.size)).toEqual([40, 20]);
    const pieces = { cells: [{ unit: 'archer', size: 21, col: 0, row: 0 }] };
    expect((await call('PUT', `armies/${armyId}/formation`, pieces)).json().error).toBe(
      'formation_not_enough_troops',
    );
    expect((await call('PUT', `armies/${armyId}/formation`, { cells }, B)).statusCode).toBe(404);
  });

  it('refuses once the army is no longer marching', async () => {
    const armyId = await army('returning');
    const cells = [{ unit: 'swordsman', size: 40, col: 0, row: 2 }];
    expect((await call('PUT', `armies/${armyId}/formation`, { cells })).json().error).toBe(
      'army_not_marching',
    );
  });
});
