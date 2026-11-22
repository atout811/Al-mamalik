import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCost, currentAmount, isHomeCamp, MS_PER_HOUR, STARTING_ARMY } from '@mamalik/shared';
import { chromium } from 'playwright';

const profile = await mkdtemp(join(tmpdir(), 'mamalik-g2-'));
const shots = fileURLToPath(new URL('../../../docs/g2/', import.meta.url));
const apiPort = process.env.PLAYTEST_API_PORT ?? 3100;
const clientPort = process.env.PLAYTEST_CLIENT_PORT ?? 5180;
const bot = process.env.BOT ?? 'bot1';
const mapCanvas = '.world-atlas .world-map canvas';
const capitalCanvas = '.capital-atlas .world-map canvas';
const objectiveCanvas = '.map-dock-host canvas';
const tabCanvas = '.tab-host canvas';
const sheetCanvas = '.panel-sheet canvas, .panel-docked canvas, .panel-modal canvas';
const peopleCanvas = '.panel-host[aria-label="الشعب"] canvas';
const noticeCanvas = '.completion-notice canvas';
const trainingCanvas = '.screen-command .panel-page canvas';
const quest = 'خد أول أرض: ابعت جيشك على المعسكر الصغير جنبك';
const hint = 'الناس مش بتزيد: خفّض الضرايب أو زوّد الأكل';
let browser;

async function api(path, method = 'GET', body) {
  const response = await fetch(`http://127.0.0.1:${apiPort}${path}`, {
    method,
    headers: {
      authorization: `Bearer playtest:${bot}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json();
  assert.ok(response.ok, `${path}: ${JSON.stringify(payload)}`);
  return payload;
}

const readClock = () => api('/dev/clock');
const setClock = (body) => api('/dev/clock', 'POST', body);
const advanceTo = async (at) =>
  setClock({ advanceHours: Math.max(0, (at + 2 - (await readClock()).gameNow) / MS_PER_HOUR) });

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
    globalThis.g2Scene = (selector) =>
      games.get(globalThis.document.querySelector(selector))?.scene.scenes[0];
    globalThis.g2CaptureGames = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      Phaser.Game.prototype.start = function (...args) {
        games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
    const items = (roots) => roots.flatMap((item) => [item, ...items(item.list ?? [])]);
    globalThis.g2Texts = (scene) =>
      items(scene?.content?.list ?? scene?.children?.list ?? []).filter(
        (item) => item.visible && item.type === 'Text',
      );
    globalThis.g2Text = (item) =>
      item.text
        .replace(/[\u202b\u202c]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const source = new URL(route.request().url());
    if (source.searchParams.has('g2-original')) return route.continue();
    source.searchParams.set('g2-original', '1');
    const specifier = JSON.stringify(source.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import Phaser from ${specifier};
      globalThis.g2CaptureGames(Phaser);
      export { default } from ${specifier};
      export * from ${specifier};`,
    });
  });
  await mkdir(shots, { recursive: true });
  await setClock({ paused: true });
  const seat = (await api('/me')).kingdoms[0];
  const base = `/kingdoms/${seat.id}`;
  const kingdom = async () => (await api(base)).kingdom;
  const map = async () => (await api(`/seasons/${seat.seasonId}/map`)).map;
  const tap = ({ x, y }) => page.touchscreen.tap(x, y);
  const shot = (name) => page.screenshot({ path: join(shots, name), timeout: 20000 });
  const waitText = (selector, label) =>
    page.waitForFunction(
      ({ selector, label }) =>
        globalThis
          .g2Texts(globalThis.g2Scene(selector))
          .some((item) => globalThis.g2Text(item).includes(label)),
      { selector, label },
    );
  const textPoint = (selector, label) =>
    page.evaluate(
      ({ selector, label }) => {
        const scene = globalThis.g2Scene(selector);
        const item = globalThis.g2Texts(scene).find((item) => globalThis.g2Text(item) === label);
        if (!item) throw new Error(`Missing label: ${label}`);
        const box = scene.game.canvas.getBoundingClientRect();
        const { centerX, centerY } = item.getBounds();
        return {
          x: box.left + (scene.view?.x ?? 0) + centerX,
          y: box.top + (scene.view?.y ?? 0) + centerY - (scene.scroll ?? 0),
        };
      },
      { selector, label },
    );
  const tapText = async (selector, label) => {
    await waitText(selector, label);
    await page.waitForFunction((selector) => {
      const scene = globalThis.g2Scene(selector);
      return !scene?.fixed || (scene.fixed.y === 0 && !scene.tweens.isTweening(scene.fixed));
    }, selector);
    await tap(await textPoint(selector, label));
  };
  const hudTap = async (label) => {
    await page.waitForFunction(({ selector, label }) => globalThis.g2Scene(selector)?.hud?.spot(label), {
      selector: capitalCanvas,
      label,
    });
    const point = await page.evaluate(
      ({ selector, label }) => {
        const scene = globalThis.g2Scene(selector);
        const [x, y] = scene.hud.spot(label);
        const box = scene.game.canvas.getBoundingClientRect();
        return { x: box.left + x, y: box.top + y + (label === 'dock' ? 28 : 0) };
      },
      { selector: capitalCanvas, label },
    );
    await tap(point);
  };
  const ready = async (selector) => {
    await page.locator(selector).waitFor({ timeout: 45000 });
    await page.waitForFunction(
      (s) => {
        const scene = globalThis.g2Scene(s);
        return scene?.ready && !scene.intro && !scene.target;
      },
      selector,
      { timeout: 45000 },
    );
    await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  };
  const responseFor = (suffix, method = 'POST') =>
    page.waitForResponse((r) => r.url().endsWith(suffix) && r.request().method() === method);
  const worldTap = async (selector, col, row) =>
    tap(
      await page.evaluate(
        ({ selector, col, row }) => {
          const scene = globalThis.g2Scene(selector);
          const box = scene.game.canvas.getBoundingClientRect();
          return {
            x: box.left + box.width / 2 + (col - scene.x) * scene.zoom,
            y: box.top + box.height / 2 + (row - scene.y) * scene.zoom,
          };
        },
        { selector, col, row },
      ),
    );

  const first = await kingdom();
  const openedAt = (await readClock()).gameNow;
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    hourCycle: 'h23',
  });
  assert.equal(hour.format(openedAt), '10', 'Use a local season starting at 10:00 Cairo');
  assert.equal(first.regions.length, 3);
  assert.ok(first.people.populationChangePerHour >= 1);
  assert.deepEqual(first.armies[0].units, STARTING_ARMY);
  const visibleMap = await map();
  const camp = visibleMap.regions.find(
    (r) =>
      isHomeCamp(r) &&
      visibleMap.edges.some(
        ({ a, b }) =>
          (a === first.capitalRegionId && b === r.id) || (b === first.capitalRegionId && a === r.id),
      ),
  );
  assert.ok(camp);

  const openedInBrowserAt = Date.now();
  await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${bot}`);
  await ready(mapCanvas);
  await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => globalThis.devicePixelRatio), 3);
  // Enter the capital and verify the everyday build tray before following the guidance shortcut.
  await tapText(tabCanvas, 'العاصمة');
  await ready(capitalCanvas);
  await hudTap('dock');
  await page.waitForFunction((s) => {
    const layer = globalThis.g2Scene(s)?.hud?.layer;
    return layer?.getByName('tray-title') && layer.getByName('coach-hand');
  }, capitalCanvas);
  const tray = await page.evaluate((s) => {
    const hud = globalThis.g2Scene(s).hud.layer;
    const hand = hud
      .getByName('coach-hand')
      .list.find((part) => part.type === 'Zone')
      .getBounds();
    const title = hud.getByName('tray-title').getBounds();
    const iconSizes = ['farm', 'woodcutter'].map((id) => {
      const image = hud.getByName(`tray-art:${id}`);
      return image && Math.round(Math.max(image.displayWidth, image.displayHeight));
    });
    return {
      intersects:
        hand.left < title.right &&
        hand.right > title.left &&
        hand.top < title.bottom &&
        hand.bottom > title.top,
      iconSizes,
    };
  }, capitalCanvas);
  assert.equal(tray.intersects, false, 'Coach hand must stay outside the tray title');
  assert.deepEqual(tray.iconSizes, [46, 46]);
  await shot('04-tray.png');
  await tapText(tabCanvas, 'الخريطة');

  for (const [order, label, action] of [
    ['farm', 'ابني مزرعة', 'افتح بناء مزرعة'],
    ['barracks', 'ابني ثكنة', 'افتح بناء ثكنة'],
  ]) {
    await tapText(objectiveCanvas, label);
    await tapText(sheetCanvas, action);
    await ready(capitalCanvas);
    if (order === 'farm') await shot('05-ghost.png');
    const reply = responseFor('/builds');
    await hudTap('ok');
    assert.equal((await reply).status(), 201);
    assert.ok((await kingdom()).queue.some((q) => q.type === order));
    await tapText(tabCanvas, 'الخريطة');
  }
  await tapText(objectiveCanvas, quest);
  await tapText(sheetCanvas, 'ورّيني المعسكر');
  await ready(mapCanvas);
  await page.waitForFunction(
    ({ selector, id }) => {
      const scene = globalThis.g2Scene(selector);
      return scene?.questTarget === id && !!scene.questRing;
    },
    { selector: mapCanvas, id: camp.id },
  );
  await shot('01-camp-glow.png');
  const [campX, campY] = await page.evaluate(
    ({ selector, id }) => {
      const scene = globalThis.g2Scene(selector);
      return scene.geo.centres[scene.atlas.regions.findIndex((r) => r.id === id)];
    },
    { selector: mapCanvas, id: camp.id },
  );
  await worldTap(mapCanvas, campX, campY);
  await page.getByRole('dialog', { name: camp.name, exact: true }).waitFor();
  await page.waitForFunction(
    (s) =>
      globalThis
        .g2Scene(s)
        ?.model?.blocks.some((b) => b.k === 'button' && b.label === 'طهّر الأرض وخدها' && !b.disabled),
    sheetCanvas,
  );
  await shot('07-camp-card.png');
  const sent = responseFor('/marches');
  await tapText(sheetCanvas, 'طهّر الأرض وخدها');
  const marchReply = await sent;
  assert.equal(marchReply.status(), 201);
  const march = (await marchReply.json()).kingdom.armies.find((army) => army.targetRegionId === camp.id);
  assert.deepEqual(march.units, STARTING_ARMY);
  assert.ok(march.departsAt - openedAt < 5 * 60000);
  assert.ok(Date.now() - openedInBrowserAt < 5 * 60000);
  await advanceTo(march.arrivesAt);
  const [fight] = (await kingdom()).liveBattles;
  assert.ok(fight);
  await advanceTo(fight.endsAt);
  const won = await kingdom();
  assert.ok(won.regions.some((r) => r.id === camp.id));
  assert.equal(won.regions.length, 4);
  assert.ok(fight.endsAt < first.season.startsAt + 12 * MS_PER_HOUR);
  await waitText(noticeCanvas, 'احتليت');
  await shot('02-victory.png');
  await tapText(noticeCanvas, 'اقفل');
  await waitText(objectiveCanvas, 'استوطن الأرض الفاضية');
  console.log(`G2: starter army took a fourth region at ${new Date(fight.endsAt).toISOString()}`);

  // Set up the stalled-growth and city-card scenarios through the local API.
  await api(`${base}/popularity`, 'PUT', { tax: 'high' });
  const houseOrder = await api(`${base}/builds`, 'POST', { regionId: first.capitalRegionId, type: 'houses' });
  const houseDue = houseOrder.kingdom.queue.find((q) => q.type === 'houses').completesAt;
  await advanceTo(houseDue + 3 * MS_PER_HOUR);
  const before = await kingdom();
  assert.ok(before.people.populationChangePerHour <= 0 && before.population < before.populationCap);
  await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${bot}&view=capital`);
  await ready(capitalCanvas);
  await tapText(
    '.capital-atlas .map-note-host canvas',
    before.regions.find((r) => r.id === first.capitalRegionId).name,
  );
  await waitText(peopleCanvas, hint);
  await shot('03-growth-hint.png');

  await tapText(tabCanvas, 'الجيوش');
  await waitText(trainingCanvas, hint);
  const lowTax = await textPoint(trainingCanvas, 'خفّض الضرايب');
  if (lowTax.y > 720) {
    await page.mouse.move(lowTax.x, 600);
    await page.mouse.wheel(0, lowTax.y - 600);
    await page.waitForFunction((s) => globalThis.g2Scene(s)?.scroll > 0, trainingCanvas);
  }
  const tax = responseFor('/popularity', 'PUT');
  await tapText(trainingCanvas, 'خفّض الضرايب');
  assert.equal((await tax).status(), 200);
  const beforeDemolition = await kingdom();
  assert.equal(beforeDemolition.people.tax, 'low');

  await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${bot}&view=capital`);
  await ready(capitalCanvas);
  const house = before.buildings.find((b) => b.type === 'houses');
  assert.ok(house);
  await worldTap(capitalCanvas, (house.col + 3.5) * 64, (house.row + 3.5) * 64);
  await waitText(capitalCanvas, 'اهدم');
  await ready(capitalCanvas);
  await shot('08-building-card.png');
  await hudTap('اهدم');
  await page.getByRole('dialog', { name: 'متأكد؟ هترجعلك نص التكلفة' }).waitFor();
  await waitText(sheetCanvas, 'هيرجعلك');
  await page.waitForFunction((s) => {
    const scene = globalThis.g2Scene(s);
    return scene?.built && scene.fixed.y === 0 && !scene.tweens.isTweening(scene.fixed);
  }, sheetCanvas);
  await shot('06-demolish.png');
  const demolition = responseFor('/building-demolitions');
  await tapText(sheetCanvas, 'اهدم');
  assert.equal((await demolition).status(), 200);
  const after = await kingdom();
  assert.ok(!after.buildings.some((b) => b.type === 'houses'));
  assert.ok(after.populationCap < before.populationCap);
  const at = (await readClock()).gameNow;
  const refund = currentAmount(after.resources.wood, at) - currentAmount(beforeDemolition.resources.wood, at);
  assert.ok(Math.abs(refund - Math.floor(buildCost('houses', 1).wood / 2)) < 0.000001);
  assert.deepEqual(errors, []);
  console.log('G2: growth hint, low tax, and house demolition passed');
} finally {
  await browser?.close();
  await rm(profile, { recursive: true, force: true });
}
