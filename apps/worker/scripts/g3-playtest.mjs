import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MS_PER_HOUR, nearbyEmptyLand } from '@mamalik/shared';
import { chromium } from 'playwright';

const profile = await mkdtemp(join(tmpdir(), 'mamalik-g3-'));
const shots = fileURLToPath(new URL('../../../docs/g3/', import.meta.url));
const apiPort = process.env.PLAYTEST_API_PORT ?? 3100;
const clientPort = process.env.PLAYTEST_CLIENT_PORT ?? 5180;
const mapCanvas = '.world-atlas .world-map canvas';
const sheetCanvas = '.panel-sheet canvas, .panel-modal canvas';
const noticeCanvas = '.completion-notice canvas';
let browser;

async function api(path, bot, body) {
  const response = await fetch(`http://127.0.0.1:${apiPort}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(bot ? { authorization: `Bearer playtest:${bot}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json();
  assert.ok(response.ok, `${path}: ${JSON.stringify(payload)}`);
  return payload;
}

const readClock = () => api('/dev/clock');
async function advanceTo(at) {
  const { gameNow } = await readClock();
  return api('/dev/clock', null, { advanceHours: Math.max(0, (at + 2 - gameNow) / MS_PER_HOUR) });
}

try {
  let launchError;
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      browser = await chromium.launchPersistentContext(profile, {
        channel,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'no-preference',
      });
      break;
    } catch (error) {
      launchError = error;
    }
  }
  if (!browser) throw launchError;
  const page = browser.pages()[0];
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error);
  });
  await page.addInitScript(() => {
    const games = new WeakMap();
    globalThis.g3Scene = (selector) =>
      games.get(globalThis.document.querySelector(selector))?.scene.scenes[0];
    globalThis.g3CaptureGames = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      // Observe the Phaser scenes for assertions and touch coordinates. Actions use the real canvas.
      Phaser.Game.prototype.start = function (...args) {
        games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
    globalThis.g3Items = (roots) => roots.flatMap((item) => [item, ...globalThis.g3Items(item.list ?? [])]);
    globalThis.g3Text = (item) =>
      item.text
        ?.replace(/[\u202b\u202c]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const source = new URL(route.request().url());
    if (source.searchParams.has('g3-original')) return route.continue();
    source.searchParams.set('g3-original', '1');
    const specifier = JSON.stringify(source.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import Phaser from ${specifier};
        globalThis.g3CaptureGames(Phaser);
        export { default } from ${specifier};
        export * from ${specifier};`,
    });
  });

  const open = async (bot) => {
    await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${bot}`);
    await page.locator(mapCanvas).waitFor({ timeout: 45_000 });
    await page.waitForFunction((selector) => {
      const scene = globalThis.g3Scene(selector);
      return scene?.ready && !scene.intro && !scene.target;
    }, mapCanvas);
    await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  };
  const tap = ({ x, y }) => page.touchscreen.tap(x, y);
  const screenshot = (name) => page.screenshot({ path: join(shots, name), timeout: 20_000 });
  const tapRegion = async (id, name) => {
    const point = await page.evaluate(
      ({ selector, id }) => {
        const scene = globalThis.g3Scene(selector);
        const index = scene.atlas.regions.findIndex((r) => r.id === id);
        const [x, y] = scene.geo.centres[index];
        const box = scene.game.canvas.getBoundingClientRect();
        return {
          x: box.left + box.width / 2 + (x - scene.x) * scene.zoom,
          y: box.top + box.height / 2 + (y - scene.y) * scene.zoom,
        };
      },
      { selector: mapCanvas, id },
    );
    await tap(point);
    await page.getByRole('dialog', { name, exact: true }).waitFor();
    await page.waitForFunction((selector) => {
      const scene = globalThis.g3Scene(selector);
      return scene?.built && scene.fixed.y === 0 && !scene.tweens.isTweening(scene.fixed);
    }, sheetCanvas);
  };
  const waitText = (selector, text) =>
    page.waitForFunction(
      ({ selector, text }) => {
        const scene = globalThis.g3Scene(selector);
        return (
          scene?.built &&
          globalThis
            .g3Items(scene.content.list)
            .some((item) => item.type === 'Text' && item.visible && globalThis.g3Text(item).includes(text))
        );
      },
      { selector, text },
    );
  const tapText = async (selector, label) => {
    await waitText(selector, label);
    const point = await page.evaluate(
      ({ selector, label }) => {
        const scene = globalThis.g3Scene(selector);
        const item = globalThis
          .g3Items(scene.content.list)
          .find((item) => item.type === 'Text' && item.visible && globalThis.g3Text(item) === label);
        const box = scene.game.canvas.getBoundingClientRect();
        const pos = item.getWorldTransformMatrix();
        const y = pos.ty - scene.scroll;
        if (y < 0 || y >= scene.view.h) throw new Error(`Clipped label: ${label}`);
        return { x: box.left + scene.view.x + pos.tx, y: box.top + scene.view.y + y };
      },
      { selector, label },
    );
    await tap(point);
  };
  const getSeat = async (bot) => (await api('/me', bot)).kingdoms[0];
  const getMap = (bot, seat) => api(`/seasons/${seat.seasonId}/map`, bot).then(({ map }) => map);
  const getKingdom = (bot, seat) => api(`/kingdoms/${seat.id}`, bot).then(({ kingdom }) => kingdom);
  const observeGrowth = (id) =>
    page.evaluate(
      ({ selector, id }) => {
        const scene = globalThis.g3Scene(selector);
        globalThis.g3SawGrowth = false;
        // Record an actual scaled frame so screenshots can still be taken after the short tween.
        const sample = () => {
          const border = scene.ownerBorders.get(id);
          if (scene.borderGrowth?.regionId !== id || !border || border.scaleX >= 1) return;
          globalThis.g3SawGrowth = true;
          scene.events.off('postupdate', sample);
        };
        scene.events.on('postupdate', sample);
      },
      { selector: mapCanvas, id },
    );
  const waitForGrowth = () => page.waitForFunction(() => globalThis.g3SawGrowth);

  await mkdir(shots, { recursive: true });
  await api('/dev/clock', null, { paused: true });
  const first = await getSeat('bot1');
  const initialMap = await getMap('bot1', first);
  const wild = nearbyEmptyLand(initialMap)[0];
  assert.ok(wild?.hasIron, 'Start with a fresh six-player playtest season');
  await open('bot1');
  assert.equal(await page.evaluate(() => globalThis.devicePixelRatio), 3);
  await tapRegion(wild.id, wild.name);
  for (const line of [
    'استوطن',
    '100',
    '80',
    '8 من السكان',
    'هتنتج حديد',
    'في الساعة',
    'نقطة آخر الموسم',
    'يوصلوا بعد',
    'جارك هيشوف علمك وانت رايح',
  ]) {
    await waitText(sheetCanvas, line);
  }
  await screenshot('01-settle-card.png');
  const settleReply = page.waitForResponse(
    (r) => r.url().endsWith('/settlements') && r.request().method() === 'POST',
  );
  await tapText(sheetCanvas, 'استوطن');
  assert.equal((await settleReply).status(), 201);
  await page.locator(sheetCanvas).waitFor({ state: 'hidden' });
  const claim = (await getMap('bot1', first)).settlements.find((s) => s.regionId === wild.id);
  assert.ok(claim);
  await advanceTo(Math.round((claim.departsAt + claim.arrivesAt) / 2));
  await page.waitForFunction(
    ({ selector, id }) => {
      const scene = globalThis.g3Scene(selector);
      return scene?.settlementCarts.some(
        ({ claim, cart, from, to }) =>
          claim.id === id &&
          cart.visible &&
          Math.abs(cart.x - (from[0] + to[0]) / 2) < 3 &&
          Math.abs(cart.y - (from[1] + to[1]) / 2) < 3,
      );
    },
    { selector: mapCanvas, id: claim.id },
  );
  await screenshot('02-settlers-walking.png');
  await advanceTo(claim.arrivesAt);
  await page.waitForFunction(
    ({ selector, id }) =>
      globalThis.g3Scene(selector)?.atlas.settlements.some((s) => s.id === id && s.status === 'building'),
    { selector: mapCanvas, id: claim.id },
  );
  await observeGrowth(wild.id);
  await advanceTo(claim.doneAt);
  await waitForGrowth();
  await waitText(noticeCanvas, 'حدودك كبرت');
  await screenshot('03-border-grow.png');
  await page.waitForFunction(
    ({ selector, id, owner }) => {
      const scene = globalThis.g3Scene(selector);
      return (
        scene?.ownerBorders.get(id)?.scaleX === 1 &&
        scene.atlas.regions.some(
          (r) =>
            r.id === id &&
            r.detail?.ownerKingdomId === owner &&
            r.detail.sites.some((site) => site.workers === 8),
        )
      );
    },
    { selector: mapCanvas, id: wild.id, owner: first.id },
  );

  // Give a second fresh kingdom an army through ordinary build and train commands.
  const second = await getSeat('bot2');
  const base = `/kingdoms/${second.id}`;
  const { capitalRegionId } = await getKingdom('bot2', second);
  const { kingdom: queued } = await api(`${base}/builds`, 'bot2', {
    type: 'barracks',
    regionId: capitalRegionId,
  });
  await advanceTo(queued.queue.find((q) => q.type === 'barracks').completesAt);
  const { kingdom: training } = await api(`${base}/training`, 'bot2', { unit: 'spearman', count: 20 });
  await advanceTo(training.training[0].completesAt);
  const warMap = await getMap('bot2', second);
  const adjacent = warMap.edges.flatMap(({ a, b }) =>
    a === capitalRegionId ? [b] : b === capitalRegionId ? [a] : [],
  );
  const camp = warMap.regions.find(
    (r) => adjacent.includes(r.id) && r.terrain === 'river' && r.banditTroops > 0,
  );
  assert.ok(camp);
  await open('bot2');
  await tapRegion(camp.id, camp.name);
  await waitText(sheetCanvas, 'الغنيمة · 60 أكل');
  const labels = await page.evaluate(
    (selector) =>
      globalThis
        .g3Items(globalThis.g3Scene(selector).content.list)
        .filter((item) => item.type === 'Text')
        .map(globalThis.g3Text),
    sheetCanvas,
  );
  assert.ok(!labels.some((label) => /^(نهب|حرق|حصار)$/.test(label)), `Neutral goal chips found: ${labels}`);
  await page.waitForFunction(
    (selector) =>
      !!globalThis
        .g3Scene(selector)
        ?.model?.blocks?.find((b) => b.k === 'button' && b.label === 'طهّر الأرض وخدها' && !b.disabled),
    sheetCanvas,
  );
  await screenshot('04-bandit-card.png');
  const marchReply = page.waitForResponse(
    (r) => r.url().endsWith('/marches') && r.request().method() === 'POST',
  );
  await tapText(sheetCanvas, 'طهّر الأرض وخدها');
  const march = await marchReply;
  assert.equal(march.status(), 201);
  const outbound = (await march.json()).kingdom.armies.find((a) => a.status === 'marching');
  await advanceTo(outbound.arrivesAt);
  const live = (await getKingdom('bot2', second)).liveBattles[0];
  await observeGrowth(camp.id);
  await advanceTo(live.endsAt);
  const result = (await getKingdom('bot2', second)).battles[0];
  assert.equal(result.effect?.goal, 'bandit_loot');
  await waitForGrowth();
  await waitText(noticeCanvas, 'احتليت');
  await tapText(noticeCanvas, 'اقفل');
  await page.locator(noticeCanvas).waitFor({ state: 'hidden' });
  const tabs = await page.locator('.tab-host canvas').boundingBox();
  await tap({ x: tabs.x + tabs.width * (7 / 12), y: tabs.y + tabs.height / 2 });
  await tapText('.panel-page canvas', 'التقارير (1)');
  await waitText('.panel-page canvas', 'غنيمة قطاع الطرق');
  await screenshot('05-loot-report.png');
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log('G3 settlement and bandit capture passed on the real app at 390 × 844, DPR 3');
} finally {
  await browser?.close();
  await rm(profile, { recursive: true, force: true });
}
