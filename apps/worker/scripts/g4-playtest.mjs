import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSites, unitTotal, WAR_CARD } from '@mamalik/shared';
import { chromium } from 'playwright';
import { buildApp } from '../../server/src/app.ts';
import { createSeason, joinSeason, startSeason } from '../../server/src/services/seasons.ts';
import { createTestDb } from '../../server/src/test/testDb.ts';
import { playtestVerifier } from '../src/playtest/auth.ts';
import { createClock } from '../src/playtest/clock.ts';
import { registerPlaytestRoutes } from '../src/playtest/routes.ts';
import { preparePlaytestTables } from '../src/playtest/storage.ts';

const apiPort = Number(process.env.PLAYTEST_API_PORT ?? 3100);
const clientPort = Number(process.env.PLAYTEST_CLIENT_PORT ?? 5180);
const client = `http://127.0.0.1:${clientPort}`;
const shots = fileURLToPath(new URL('../../../docs/g4/', import.meta.url));
const mapCanvas = '.world-atlas .world-map canvas';
const sheetCanvas = '.panel-sheet canvas';
const authorization = 'Bearer playtest:bot1';
const now = Date.UTC(2026, 10, 23, 21); // 23:00 Cairo, so a three-hour march crosses the truce.
const db = await createTestDb();
let app;
let browser;
let profile;

async function seedSeason(verify) {
  const { seasonId } = await createSeason(db, {
    name: 'اختبار الحرب',
    startsAt: now,
    seed: 'g4',
    seatsMax: 6,
  });
  const kingdoms = [];
  for (const [i, name] of ['نور', 'سليم', 'حسن', 'آدم', 'مريم', 'ياسمين'].entries()) {
    const { id: userId } = await verify(`playtest:bot${i + 1}`);
    const { kingdomId } = await joinSeason(db, { userId, seasonId, kingdomName: name, now });
    kingdoms.push(kingdomId);
  }
  await startSeason(db, seasonId, now);
  const [mine, rival, strong] = kingdoms;
  const [{ capital_region_id: home }] = await db.query(
    'select capital_region_id from kingdoms where id = $1',
    [mine],
  );
  const neighbors = await db.query(
    `select r.id, r.name, r.terrain, r.has_iron from region_adjacency e join regions r
      on r.id = case when e.region_a = $1 then e.region_b else e.region_a end
      where $1 in (e.region_a, e.region_b)
        and not exists (select 1 from kingdoms k where k.capital_region_id = r.id)
      order by r.owner_kingdom_id nulls first, r.map_x, r.map_y`,
    [home],
  );
  const plunder = neighbors.find((r) => generateSites(r.id, r.terrain, r.has_iron, false).length > 0);
  assert.ok(plunder, 'A home border region has a resource site');
  const [loss, capital] = neighbors.filter((r) => r.id !== plunder.id);
  assert.ok(loss && capital, 'The home capital has three border targets');
  const targets = [
    [plunder, rival, 'وادي العنبر', { spearman: 3 }],
    [loss, strong, 'حصن الصقر', { archer: 300, swordsman: 300 }],
    [capital, rival, 'عاصمة السرو', { spearman: 25 }],
  ];
  for (const [r, owner, name, army] of targets) {
    r.name = name;
    await db.query(
      "update regions set owner_kingdom_id = $2, name = $3, neutral_garrison = '{}'::jsonb where id = $1",
      [r.id, owner, name],
    );
    await db.query(
      "insert into armies (season_id, kingdom_id, region_id, status, units) values ($1, $2, $3, 'stationed', $4::jsonb)",
      [seasonId, owner, r.id, JSON.stringify(army)],
    );
  }
  const [site] = generateSites(plunder.id, plunder.terrain, plunder.has_iron, false);
  await db.query(
    'insert into site_staffing (region_id, site_key, kingdom_id, workers) values ($1, $2, $3, 8)',
    [plunder.id, site.key, rival],
  );
  await db.query(
    'update kingdoms set capital_region_id = $1, wood_amount = 950, wood_cap = 1000 where id = $2',
    [capital.id, rival],
  );
  await db.query(
    "insert into buildings (kingdom_id, region_id, type, level, outside_walls) values ($1, $2, 'farm', 1, true)",
    [rival, capital.id],
  );
  await db.query('update kingdoms set wood_amount = 0, gold_amount = 100 where id = $1', [mine]);
  await db.query(
    "insert into armies (season_id, kingdom_id, region_id, status, units) values ($1, $2, $3, 'stationed', '{\"spearman\":80}'::jsonb)",
    [seasonId, mine, home],
  );
  return { seasonId, mine, home, plunder, loss, capital };
}

async function launchBrowser() {
  let failure;
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launchPersistentContext(profile, {
        channel,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
      });
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

try {
  const verify = playtestVerifier(db, async () => {
    throw new Error('Playtest token required');
  });
  const { seasonId, mine, home, plunder, loss, capital } = await seedSeason(verify);
  const clock = createClock({ realOrigin: 0, gameOrigin: now, speed: 1, paused: true });
  await preparePlaytestTables(db);
  app = buildApp({ db, verifyToken: verify, now: clock.now, appUrl: client });
  registerPlaytestRoutes(app, db, clock, verify, seasonId);
  await app.listen({ host: '127.0.0.1', port: apiPort });

  profile = await mkdtemp(join(tmpdir(), 'mamalik-g4-'));
  browser = await launchBrowser();
  await mkdir(shots, { recursive: true });
  const page = browser.pages()[0];
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error);
  });
  await page.addInitScript(() => {
    const games = new WeakMap();
    globalThis.g4Scene = (selector) =>
      games.get(globalThis.document.querySelector(selector))?.scene.scenes[0];
    globalThis.g4Capture = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      // Observe the real Phaser objects. All player actions still enter through canvas touch events.
      Phaser.Game.prototype.start = function (...args) {
        games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
    const descendants = (items) => items.flatMap((item) => [item, ...descendants(item.list ?? [])]);
    globalThis.g4Label = (item) =>
      item.text
        ?.replace(/[\u202b\u202c]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    globalThis.g4Labels = (root) =>
      descendants(root.list).filter((item) => item.type === 'Text' && item.visible);
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('g4-original')) return route.continue();
    url.searchParams.set('g4-original', '1');
    const source = JSON.stringify(url.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `
      import Phaser from ${source};
      globalThis.g4Capture(Phaser);
      export { default } from ${source};
      export * from ${source};
    `,
    });
  });

  const tap = ({ x, y }) => page.touchscreen.tap(x, y);
  const awaitLabel = (text) =>
    page.waitForFunction(
      ({ selector, text }) => {
        const scene = globalThis.g4Scene(selector);
        return (
          scene?.built &&
          !scene.tweens.isTweening(scene.fixed) &&
          globalThis.g4Labels(scene.content).some((item) => globalThis.g4Label(item)?.includes(text))
        );
      },
      { selector: sheetCanvas, text },
    );
  const labelPoint = async (label) => {
    await awaitLabel(label);
    return page.evaluate(
      ({ selector, label }) => {
        const scene = globalThis.g4Scene(selector);
        const text = globalThis.g4Labels(scene.content).find((item) => globalThis.g4Label(item) === label);
        if (!text) throw new Error(`Missing label: ${label}`);
        const pos = text.getWorldTransformMatrix();
        const box = scene.game.canvas.getBoundingClientRect();
        const y = pos.ty - scene.scroll;
        if (y < 0 || y >= scene.view.h) throw new Error(`Clipped label: ${label}`);
        return { x: box.left + scene.view.x + pos.tx, y: box.top + scene.view.y + y };
      },
      { selector: sheetCanvas, label },
    );
  };
  const tapLabel = async (label) => tap(await labelPoint(label));
  const shot = (name) => page.screenshot({ path: join(shots, name) });
  const waitReady = async (label) => {
    await awaitLabel(label);
    await page.waitForFunction(
      ({ selector, label }) =>
        globalThis
          .g4Scene(selector)
          ?.model.blocks.some((block) => block.k === 'button' && block.label === label && !block.disabled),
      { selector: sheetCanvas, label },
    );
  };
  const openRegion = async ({ id, name }) => {
    await tap(
      await page.evaluate(
        ({ selector, id }) => {
          const scene = globalThis.g4Scene(selector);
          const index = scene.atlas.regions.findIndex((r) => r.id === id);
          const [x, y] = scene.geo.centres[index];
          const box = scene.game.canvas.getBoundingClientRect();
          return {
            x: box.left + box.width / 2 + (x - scene.x) * scene.zoom,
            y: box.top + box.height / 2 + (y - scene.y) * scene.zoom,
          };
        },
        { selector: mapCanvas, id },
      ),
    );
    await page.getByRole('dialog', { name, exact: true }).waitFor();
  };
  const close = async () => {
    await tap({ x: 12, y: 95 });
    await page.locator(sheetCanvas).waitFor({ state: 'hidden' });
  };
  const order = (r) => r.url().endsWith('/marches') && r.request().method() === 'POST';
  const targetMarches = (id) =>
    db.query(
      `select a.units, coalesce(e.payload->>'goal', 'capture') as goal
       from armies a join scheduled_events e on e.id = a.scheduled_event_id
       where a.kingdom_id = $1 and a.target_region_id = $2 and a.status = 'marching'`,
      [mine, id],
    );

  await page.goto(`${client}/?playtest=bot1`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.locator(mapCanvas).waitFor({ timeout: 45_000 });
  await page.waitForFunction((selector) => {
    const scene = globalThis.g4Scene(selector);
    return scene?.ready && !scene.intro && !scene.target;
  }, mapCanvas);
  await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  assert.deepEqual(
    await page.evaluate(() => [globalThis.innerWidth, globalThis.innerHeight, globalThis.devicePixelRatio]),
    [390, 844, 3],
  );

  await openRegion(capital);
  for (const label of ['إخضاع', 'نهب', 'حرق', 'حصار', 'ارسم الخطة']) await awaitLabel(label);
  await shot('02-enemy-capital.png');
  await close();

  await openRegion(plunder);
  await waitReady('احتل بـ80 جندي');
  await awaitLabel('عدد الحامية مجهول');
  await awaitLabel('الفرصة مجهولة');
  await awaitLabel('ابعت كشّاف');
  await shot('03-unknown-defenders.png');
  const [scoutReply] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/scout/') && r.request().method() === 'POST'),
    tapLabel('ابعت كشّاف · 5 دهب'),
  ]);
  assert.equal(scoutReply.status(), 200, await scoutReply.text());
  await awaitLabel('الحامية حوالي');
  await awaitLabel('اللي يكفي');
  await awaitLabel('بيطلع');
  await shot('01-enemy-region.png');
  assert.ok(
    !(await page.evaluate(
      (selector) =>
        globalThis
          .g4Labels(globalThis.g4Scene(selector).content)
          .some((item) => globalThis.g4Label(item) === 'حصار'),
      sheetCanvas,
    )),
  );
  await tapLabel('نهب');
  await waitReady('انهب بـ80 جندي');
  await tapLabel('النص');
  await waitReady('انهب بـ40 جندي');
  await awaitLabel('هدنة الليل');
  await shot('05-truce.png');
  const [plunderReply] = await Promise.all([page.waitForResponse(order), tapLabel('انهب بـ40 جندي')]);
  assert.equal(plunderReply.status(), 201, await plunderReply.text());
  await page.locator(sheetCanvas).waitFor({ state: 'hidden' });
  assert.deepEqual(await targetMarches(plunder.id), [{ units: { spearman: 40 }, goal: 'plunder' }]);
  await page.locator('.completion-notice').waitFor({ state: 'hidden' });

  await openRegion(loss);
  const [scoutLoss] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/scout/') && r.request().method() === 'POST'),
    tapLabel('ابعت كشّاف · 5 دهب'),
  ]);
  assert.equal(scoutLoss.status(), 200, await scoutLoss.text());
  await waitReady('هاجم برضه');
  await awaitLabel('خسارة أكيدة');
  await awaitLabel('هتخسر لحد ما ينسحبوا');
  await shot('04-certain-loss.png');
  const preview = await app.inject({
    method: 'POST',
    url: `/kingdoms/${mine}/marches/preview?enough=1`,
    headers: { authorization },
    payload: { fromRegionId: home, targetRegionId: loss.id, units: { spearman: 40 } },
  });
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.json().winShare, 0);
  assert.equal(preview.json().enoughUnits, null);
  let shortPosts = 0;
  const countMarch = (r) => {
    if (r.url().endsWith('/marches') && r.method() === 'POST') shortPosts += 1;
  };
  page.on('request', countMarch);
  const point = await labelPoint('هاجم برضه');
  await tap(point);
  await page.waitForTimeout(300);
  assert.equal(shortPosts, 0, 'A short tap must not submit a march');
  assert.deepEqual(await targetMarches(loss.id), []);
  const cdp = await browser.newCDPSession(page);
  const lossReply = page.waitForResponse(order);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(WAR_CARD.holdToConfirmMs + 100);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal((await lossReply).status(), 201);
  assert.equal(shortPosts, 1, 'The long press sends exactly once');
  const [march] = await targetMarches(loss.id);
  assert.equal(unitTotal(march.units), 40);
  assert.equal(march.goal, 'capture');
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log('G4 plunder, scouting, truce and hold-to-confirm passed at 390 × 844, DPR 3');
} finally {
  await browser?.close();
  if (profile) await rm(profile, { recursive: true, force: true });
  await app?.close();
  await db.close();
}
