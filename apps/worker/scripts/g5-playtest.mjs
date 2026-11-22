import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_MARCH_HOURS, MS_PER_HOUR, unitTotal } from '@mamalik/shared';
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
const shots = fileURLToPath(new URL('../../../docs/g5/', import.meta.url));
const mapCanvas = '.world-atlas .world-map canvas';
const sheetCanvas = '.panel-sheet canvas';
const starts = Date.UTC(2026, 10, 23, 7);
const db = await createTestDb();
let app;
let browser;
let profile;

async function seedSeason(verify) {
  const { seasonId } = await createSeason(db, {
    name: 'تجربة دفاع الحدود',
    startsAt: starts,
    seed: 'g5',
    seatsMax: 6,
  });
  const kingdoms = [];
  for (const [i, name] of ['نور', 'سليم', 'حسن', 'آدم', 'مريم', 'ياسمين'].entries()) {
    const { id: userId } = await verify(`playtest:bot${i + 1}`);
    const { kingdomId } = await joinSeason(db, { userId, seasonId, kingdomName: name, now: starts });
    kingdoms.push(kingdomId);
  }
  await startSeason(db, seasonId, starts);
  const [mine, rival] = kingdoms;
  const [{ capital_region_id: home }] = await db.query(
    'select capital_region_id from kingdoms where id = $1',
    [mine],
  );
  const [target, forest] = await db.query(
    'select id, map_x, map_y from regions where owner_kingdom_id = $1 and id <> $2 order by map_x, map_y',
    [mine, home],
  );
  assert.ok(forest);
  const [source] = await db.query(
    `select r.id from region_adjacency e join regions r on r.id = case when e.region_a = $1 then e.region_b else e.region_a end
     where $1 in (e.region_a, e.region_b) and r.owner_kingdom_id is null
     order by abs(r.map_x - $2) - abs(r.map_y - $3), r.map_x, r.map_y`,
    [target.id, target.map_x, target.map_y],
  );
  assert.ok(source, 'The home border has an adjacent region for the rival army');
  target.name = 'تل العنبر';
  forest.name = 'غابة الصقر';
  for (const [region, terrain] of [
    [target, 'plains'],
    [forest, 'forest'],
  ]) {
    await db.query('update regions set name = $2, terrain = $3 where id = $1', [
      region.id,
      region.name,
      terrain,
    ]);
  }
  await db.query("update regions set owner_kingdom_id = $2, neutral_garrison = '{}'::jsonb where id = $1", [
    source.id,
    rival,
  ]);
  await db.query(
    'update kingdoms set wood_amount = 800, wood_cap = 1000, stone_amount = 800, stone_cap = 1000 where id = $1',
    [mine],
  );
  await db.query('delete from armies where kingdom_id = $1', [mine]);
  for (const [owner, region, units] of [
    [mine, home, { archer: 4, spearman: 8 }],
    [rival, source.id, { spearman: 24 }],
  ]) {
    await db.query(
      "insert into armies (season_id, kingdom_id, region_id, status, units) values ($1, $2, $3, 'stationed', $4::jsonb)",
      [seasonId, owner, region, JSON.stringify(units)],
    );
  }
  await db.query("insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, 'fort', 1)", [
    mine,
    target.id,
  ]);
  return { seasonId, mine, rival, home, target, forest, source };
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
        reducedMotion: 'reduce',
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
  const { seasonId, mine, rival, home, target, forest, source } = await seedSeason(verify);
  const clock = createClock({ realOrigin: 0, gameOrigin: starts, speed: 1, paused: true });
  await preparePlaytestTables(db);
  app = buildApp({ db, verifyToken: verify, now: clock.now, appUrl: client });
  registerPlaytestRoutes(app, db, clock, verify, seasonId);
  await app.listen({ host: '127.0.0.1', port: apiPort });
  async function api(url, method = 'GET', payload, bot = 'bot1') {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer playtest:${bot}` },
      payload,
    });
    assert.ok(res.statusCode < 300, `${method} ${url}: ${res.body}`);
    return res.json();
  }
  const get = async (id = mine, bot = 'bot1') =>
    (await api(`/kingdoms/${id}`, 'GET', undefined, bot)).kingdom;
  const advance = (at) => api('/dev/clock', 'POST', { advanceHours: (at + 1 - clock.now()) / MS_PER_HOUR });

  profile = await mkdtemp(join(tmpdir(), 'mamalik-g5-'));
  browser = await launchBrowser();
  const page = browser.pages()[0];
  page.setDefaultTimeout(18_000);
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error);
  });
  await mkdir(shots, { recursive: true });
  await page.addInitScript(() => {
    const games = new WeakMap();
    globalThis.g5Scene = (selector) =>
      games.get(globalThis.document.querySelector(selector))?.scene.scenes[0];
    globalThis.g5Capture = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      Phaser.Game.prototype.start = function (...args) {
        games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
    const descendants = (list) => list.flatMap((item) => [item, ...descendants(item.list ?? [])]);
    globalThis.g5Label = (item) =>
      item.text
        ?.replace(/[\u202b\u202c\u2066\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    globalThis.g5Labels = (scene) =>
      descendants(scene.content.list).filter((item) => item.type === 'Text' && item.visible);
    globalThis.g5MapPoint = (scene, x, y) => {
      const box = scene.game.canvas.getBoundingClientRect();
      return {
        x: box.left + box.width / 2 + (x - scene.x) * scene.zoom,
        y: box.top + box.height / 2 + (y - scene.y) * scene.zoom,
      };
    };
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('g5-original')) return route.continue();
    url.searchParams.set('g5-original', '1');
    const source = JSON.stringify(url.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import Phaser from ${source}; globalThis.g5Capture(Phaser); export { default } from ${source}; export * from ${source};`,
    });
  });
  const tap = ({ x, y }) => page.touchscreen.tap(x, y);
  const awaitLabel = (label, selector = sheetCanvas) =>
    page.waitForFunction(
      ({ selector, label }) => {
        const scene = globalThis.g5Scene(selector);
        return (
          scene?.built &&
          !scene.tweens.isTweening(scene.fixed) &&
          globalThis.g5Labels(scene).some((item) => globalThis.g5Label(item)?.includes(label))
        );
      },
      { selector, label },
    );
  const tapLabel = async (label, selector = sheetCanvas) => {
    await awaitLabel(label, selector);
    await tap(
      await page.evaluate(
        ({ selector, label }) => {
          const scene = globalThis.g5Scene(selector);
          const item = globalThis.g5Labels(scene).find((item) => globalThis.g5Label(item) === label);
          if (!item) throw new Error(`Missing control: ${label}`);
          const pos = item.getWorldTransformMatrix();
          const box = scene.game.canvas.getBoundingClientRect();
          const y = pos.ty - scene.scroll;
          if (y < 0 || y >= scene.view.h) throw new Error(`Control is clipped: ${label}`);
          return { x: box.left + scene.view.x + pos.tx, y: box.top + scene.view.y + y };
        },
        { selector, label },
      ),
    );
  };
  const command = async (path, method, label, status) => {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(path) && r.request().method() === method),
      tapLabel(label),
    ]);
    assert.equal(res.status(), status, await res.text());
    return (await res.json()).kingdom;
  };
  const open = async ({ id, name }) => {
    await page.waitForFunction((selector) => {
      const scene = globalThis.g5Scene(selector);
      return scene?.ready && !scene.intro && !scene.target;
    }, mapCanvas);
    await tap(
      await page.evaluate(
        ({ selector, id }) => {
          const scene = globalThis.g5Scene(selector);
          const index = scene.atlas.regions.findIndex((r) => r.id === id);
          const [x, y] = scene.geo.centres[index];
          // Tap inside the polygon, off its tower, collection crate and soldier sprites.
          for (const [dx, dy] of [
            [60, 0],
            [-60, 0],
            [0, -60],
            [0, 60],
            [45, -45],
            [-45, -45],
          ]) {
            if (scene.geo.regionAt(x + dx, y + dy) !== index) continue;
            const point = globalThis.g5MapPoint(scene, x + dx, y + dy);
            if (point.x > 15 && point.x < 330 && point.y > 65 && point.y < 750) return point;
          }
          return globalThis.g5MapPoint(scene, x, y);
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
  const screenshot = (name) => page.screenshot({ path: join(shots, name) });

  await page.goto(`${client}/?playtest=bot1`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.locator(mapCanvas).waitFor({ timeout: 45_000 });
  await page.waitForFunction((selector) => globalThis.g5Scene(selector)?.ready, mapCanvas);
  await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  assert.deepEqual(
    await page.evaluate(() => [globalThis.innerWidth, globalThis.innerHeight, globalThis.devicePixelRatio]),
    [390, 844, 3],
  );

  await open(target);
  await awaitLabel('مفيش حامية: أي جيش ياخده');
  await screenshot('01-empty-garrison.png');
  const reinforced = await command('/marches', 'POST', 'زوّد +10', 201);
  const march = reinforced.armies.find((a) => a.targetRegionId === target.id);
  assert.equal(unitTotal(march.units), 10);
  assert.equal(march.path[0], home);
  assert.ok(march.arrivesAt >= starts + MIN_MARCH_HOURS * MS_PER_HOUR);
  await awaitLabel('10 جندي جايين');
  const queued = await command('/builds', 'POST', 'طوّر', 201);
  const work = queued.queue.find((item) => item.regionId === target.id && item.type === 'fort');
  assert.equal(work.targetLevel, 2);
  const stance = await command(`/regions/${target.id}/field`, 'PUT', 'انسحب', 200);
  assert.deepEqual(stance.regions.find((r) => r.id === target.id).fieldOrders, { stance: 'delay' });
  await awaitLabel('لو خسروا 40%');
  await advance(Math.max(work.completesAt, march.arrivesAt));
  await awaitLabel('الحامية 10');
  const added = await command('/marches', 'POST', 'زوّد +2', 201);
  const second = added.armies.find((a) => a.targetRegionId === target.id);
  assert.equal(unitTotal(second.units), 2);
  await advance(second.arrivesAt);
  await awaitLabel('الحامية 12');
  await awaitLabel('يصمد قدام حوالي');
  await awaitLabel('سور خشب وخندق (2)');
  await page.locator('.completion-notice').waitFor({ state: 'hidden', timeout: 45_000 });
  await screenshot('02-garrison-12.png');
  await close();
  await page.waitForFunction(
    ({ selector, id }) => {
      const scene = globalThis.g5Scene(selector);
      return (
        scene?.children.getByName(`region-fort:${id}`)?.visible &&
        scene.children.getByName(`region-garrison:${id}`)?.visible
      );
    },
    { selector: mapCanvas, id: target.id },
  );
  await screenshot('04-map-fort.png');
  const neighbor = (await api(`/seasons/${seasonId}/map`, 'GET', undefined, 'bot2')).map.regions.find(
    (r) => r.id === target.id,
  );
  assert.equal(neighbor.fortLevel, 2);
  assert.equal(neighbor.fieldOrders, undefined);
  await open(forest);
  await command(`/regions/${forest.id}/field`, 'PUT', 'كمين', 200);
  await awaitLabel('يضربوا الأول +25%');
  await screenshot('03-forest-ambush.png');
  await close();

  const attacked = await api(
    `/kingdoms/${rival}/marches`,
    'POST',
    { fromRegionId: source.id, targetRegionId: target.id, units: { spearman: 24 } },
    'bot2',
  );
  const attack = attacked.kingdom.armies.find((a) => a.targetRegionId === target.id);
  await advance(attack.arrivesAt);
  const live = (await get()).liveBattles.find((b) => b.regionId === target.id);
  assert.ok(live);
  await advance(live.endsAt);
  assert.equal((await get()).battles[0].log.field.stance, 'delay');
  const notice = '.completion-notice:not(.panel-float-note) canvas';
  await tapLabel('اقفل', notice);
  const banner = await page.waitForFunction(
    ({ selector, id }) => {
      const scene = globalThis.g5Scene(selector);
      const pin = scene?.regionPins?.placed.find(
        (p) => p.regionId === id && p.kind === 'banner' && p.obj.visible,
      );
      return pin && globalThis.g5MapPoint(scene, pin.obj.x, pin.obj.y);
    },
    { selector: mapCanvas, id: target.id },
  );
  await tap(await banner.jsonValue());
  const replayCanvas = '.replay-overlay canvas';
  await page.locator(replayCanvas).waitFor();
  await page.waitForFunction((selector) => {
    const scene = globalThis.g5Scene(selector);
    return (
      scene?.fitted &&
      [...scene.actors.values()]
        .filter((a) => a.label.visible)
        .some((a) => Math.abs(a.label.displayHeight * scene.zoom - a.label.height) < 1)
    );
  }, replayCanvas);
  await screenshot('05-region-replay.png');
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log('G5 reinforcement, wall, stance, map markers and live-game replay passed at 390 × 844, DPR 3');
} finally {
  await browser?.close();
  if (profile) await rm(profile, { recursive: true, force: true });
  await app?.close();
  await db.close();
}
