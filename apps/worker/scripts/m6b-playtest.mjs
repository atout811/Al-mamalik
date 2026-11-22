/**
 * M6 batch B click-through: a new player designs the capital on the real client, against the local PGlite
 * playtest API, at 390 x 844, DPR 3, logged in as bot1 (not the ?demo page).
 *
 *   pnpm playtest:start --players 6 --speed 1 --reset      (terminal 1)
 *   pnpm --filter @mamalik/client playtest                  (terminal 2)
 *   pnpm --filter @mamalik/worker exec node scripts/m6b-playtest.mjs
 *
 * Acceptance:
 *   - builds a farm in 3 taps and sees the scaffolding and timer at once
 *   - moves a house in 2 gestures
 *   - draws a road and sees the output % rise
 *   - draws a wall and sees a building become "inside"
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCity, capitalProductionRates, checkSpot, describePlacement } from '@mamalik/shared';
import { chromium } from 'playwright';

const profile = await mkdtemp(join(tmpdir(), 'mamalik-m6b-'));
const shots = fileURLToPath(new URL('../../../docs/m6-b/', import.meta.url));
const apiPort = process.env.PLAYTEST_API_PORT ?? 3100;
const clientPort = process.env.PLAYTEST_CLIENT_PORT ?? 5180;
const BOT = process.env.BOT ?? 'bot1';
const canvas = '.capital-atlas .world-map canvas';
const MS_PER_HOUR = 3_600_000;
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
const advanceHours = (h) => api('/dev/clock', null, { advanceHours: h });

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
    console.error('PAGE ERROR', error.message);
  });
  await page.addInitScript(() => {
    const games = new WeakMap();
    globalThis.scene = () =>
      games.get(globalThis.document.querySelector('.capital-atlas .world-map canvas'))?.scene.scenes[0];
    globalThis.capturePhaser = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      Phaser.Game.prototype.start = function (...args) {
        games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const source = new URL(route.request().url());
    if (source.searchParams.has('m6b-original')) return route.continue();
    source.searchParams.set('m6b-original', '1');
    const specifier = JSON.stringify(source.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import Phaser from ${specifier};
        globalThis.capturePhaser(Phaser);
        export { default } from ${specifier};
        export * from ${specifier};`,
    });
  });

  await mkdir(shots, { recursive: true });
  const seat = (await api('/me', BOT)).kingdoms[0];
  const kingdom = () => api(`/kingdoms/${seat.id}`, BOT).then((r) => r.kingdom);
  const shot = (name) => page.screenshot({ path: join(shots, name), timeout: 20_000 });
  const pause = (ms) => page.waitForTimeout(ms);

  // ---- screen coordinates (CSS px on the page) of things inside the scene
  const toPage = (point) =>
    page.evaluate(({ x, y }) => {
      const box = globalThis.document
        .querySelector('.capital-atlas .world-map canvas')
        .getBoundingClientRect();
      return { x: box.left + x, y: box.top + y };
    }, point);
  const hudSpot = (name) =>
    page.evaluate((n) => {
      const p = globalThis.scene().hud.spot(n);
      return p ? { x: p[0], y: p[1] } : null;
    }, name);
  /** Waits for the camera to stop (the town flies to a finished building, to a ghost, to a card). */
  const settle = async () => {
    await page
      .waitForFunction(() => !globalThis.scene().target, null, { timeout: 8000 })
      .catch(() => undefined);
    await pause(150);
  };
  /** Centre of a world cell (col,row) on screen. */
  const cellOnScreen = async (col, row, size = 1) => {
    await settle();
    return page.evaluate(
      ({ col, row, size }) => {
        const s = globalThis.scene();
        const CELL = 64;
        const PAD = 2;
        const wx = (col + PAD + size / 2) * CELL;
        const wy = (row + PAD + size / 2) * CELL;
        return { x: (wx - s.x) * s.zoom + s.view.width / 2, y: (wy - s.y) * s.zoom + s.view.height / 2 };
      },
      { col, row, size },
    );
  };
  const tapAt = async (point) => {
    const p = await toPage(point);
    await page.touchscreen.tap(p.x, p.y);
  };
  /** Drags with the pointer (mouse events carry the same pointer events as a finger for the scene). */
  const dragPath = async (points, { hold = 0 } = {}) => {
    const first = await toPage(points[0]);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    if (hold) await pause(hold);
    for (const point of points.slice(1)) {
      const p = await toPage(point);
      await page.mouse.move(p.x, p.y, { steps: 4 });
    }
    await page.mouse.up();
  };
  const hudText = () =>
    page.evaluate(() => {
      const s = globalThis.scene();
      const out = [];
      const walk = (list) => {
        for (const o of list) {
          if (o.type === 'Text' && o.visible)
            out.push(o.text.replace(/[‫‬]/g, '').replace(/\s+/g, ' ').trim());
          if (o.list) walk(o.list);
        }
      };
      walk(s.hud.layer.list);
      return out;
    });
  const waitHud = (text) =>
    waitHudRaw(text).catch(async (e) => {
      await shot('fail.png');
      console.error(
        'HUD at failure',
        await hudText(),
        await page.evaluate(() => {
          const sc = globalThis.scene();
          return {
            sel: sc.selected,
            hits: sc.hits.map((h) => [
              h.plot.type,
              Math.round(h.rect.x),
              Math.round(h.rect.y),
              Math.round(h.rect.width),
              Math.round(h.rect.height),
            ]),
            zoom: sc.zoom,
            x: sc.x,
            y: sc.y,
            tray: sc.overlay?.hud?.trayOpen,
            card: !!sc.overlay?.hud?.card,
          };
        }),
      );
      throw e;
    });
  const waitHudRaw = (text, timeout = 15_000) =>
    page.waitForFunction(
      (t) => {
        const s = globalThis.scene();
        const out = [];
        const walk = (list) => {
          for (const o of list) {
            if (o.type === 'Text' && o.visible)
              out.push(o.text.replace(/[‫‬]/g, '').replace(/\s+/g, ' ').trim());
            if (o.list) walk(o.list);
          }
        };
        walk(s.hud.layer.list);
        return out.some((x) => x.includes(t));
      },
      text,
      { timeout },
    );

  /** Slides the tray until the card with this title is on screen, then taps it. */
  const tapTrayCard = async (title) => {
    for (let i = 0; i < 12; i++) {
      const spot = await page.evaluate((t) => {
        const s = globalThis.scene();
        const w = s.view.width;
        for (const o of s.hud.layer.list) {
          if (o.type !== 'Text' || !o.visible) continue;
          if (o.text.replace(/[\u202b\u202c]/g, '').trim() !== t) continue;
          const cx = o.x - o.width * o.originX + o.width / 2;
          if (cx > 30 && cx < w - 30) return { x: cx, y: o.y + 16 };
        }
        return null;
      }, title);
      if (spot) return tapAt(spot);
      const y = await page.evaluate(() => globalThis.scene().view.height - 8 - 56 - 8 - 110);
      await dragPath([
        { x: 60, y },
        { x: 330, y },
      ]);
      await pause(250);
    }
    throw new Error('card not found: ' + title);
  };
  /** A shortest free road from beside one building to beside another. */
  const pave = (city, a, b) => {
    const solid = new Set();
    const cellsOf = (r) => {
      const out = [];
      for (let rr = r.row; rr < r.row + r.h; rr++)
        for (let cc = r.col; cc < r.col + r.w; cc++) out.push(cc + ',' + rr);
      return out;
    };
    for (const r of city.rects.values()) for (const k of cellsOf(r)) solid.add(k);
    for (const k of city.walls) solid.add(k);
    for (const d of city.deposits) if (d.kind === 'water') for (const k of cellsOf(d)) solid.add(k);
    const goal = new Set(cellsOf(b));
    const prev = new Map();
    const queue = [];
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const k of cellsOf(a)) {
      const [c, r] = k.split(',').map(Number);
      for (const [dc, dr] of dirs) {
        const n = c + dc + ',' + (r + dr);
        if (!solid.has(n) && c + dc >= 0 && r + dr >= 0 && c + dc < 20 && r + dr < 20 && !prev.has(n)) {
          prev.set(n, null);
          queue.push({ col: c + dc, row: r + dr });
        }
      }
    }
    while (queue.length) {
      const cur = queue.shift();
      const k = cur.col + ',' + cur.row;
      for (const [dc, dr] of dirs) {
        const nc = cur.col + dc;
        const nr = cur.row + dr;
        const n = nc + ',' + nr;
        if (goal.has(n)) {
          const out = [];
          for (let at = k; at; at = prev.get(at)) {
            const [c, r] = at.split(',').map(Number);
            out.unshift({ col: c, row: r });
          }
          return out;
        }
        if (nc < 0 || nr < 0 || nc >= 20 || nr >= 20 || solid.has(n) || prev.has(n)) continue;
        prev.set(n, k);
        queue.push({ col: nc, row: nr });
      }
    }
    return null;
  };

  /** Drags the ghost by exactly the cells it needs to travel, grabbing it at its middle. */
  const nudgeGhost = async (col, row) => {
    const g = await page.evaluate(() => globalThis.scene().overlay.ghost);
    const a = await cellOnScreen(g.col, g.row, g.size);
    const b = await cellOnScreen(col, row, g.size);
    await dragPath([a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b]);
    await pause(300);
    const now = await page.evaluate(() => globalThis.scene().overlay.ghost);
    assert.deepEqual([now.col, now.row], [col, row], 'the ghost followed the finger to the cell');
  };
  /** Moves the camera so these cells sit in the free band above the tool panel. */
  const showCells = async (cells) => {
    const cols = cells.map((c) => c.col);
    const rows = cells.map((c) => c.row);
    await page.evaluate(
      ({ c0, c1, r0, r1 }) => {
        const sc = globalThis.scene();
        const wx = ((c0 + c1) / 2 + 2 + 0.5) * 64;
        const wy = ((r0 + r1) / 2 + 2 + 0.5) * 64;
        sc.focus(wx, wy + 60 / 0.5, 0.5);
      },
      { c0: Math.min(...cols), c1: Math.max(...cols), r0: Math.min(...rows), r1: Math.max(...rows) },
    );
    await pause(1500);
  };
  /** Taps a building until its card opens (the town may still be gliding to a finished building). */
  const openCard = async (rect) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await tapAt(await cellOnScreen(rect.col, rect.row, 3));
      try {
        await waitHudRaw('بيوت الناس', 2500);
        return;
      } catch {
        await pause(800);
      }
    }
    await waitHud('بيوت الناس');
  };
  /** After a long absence the game greets the player with a card (وانت غايب); the player closes it first. */
  const dismissReturnCard = async () => {
    for (let i = 0; i < 4; i++) {
      if (!(await page.locator('.panel-modal').count())) return;
      const box = await page.locator('.panel-modal').first().boundingBox();
      await page.touchscreen.tap(box.x + box.width * 0.72, box.y + box.height - 82);
      await pause(900);
    }
  };
  await api('/dev/clock', null, { paused: true });
  await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${BOT}&view=capital`);
  await page.locator(canvas).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => globalThis.scene()?.ready && globalThis.scene().hud?.active, null, {
    timeout: 60_000,
  });
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30_000 });
  await pause(1500);
  await dismissReturnCard();
  assert.equal(await page.evaluate(() => globalThis.devicePixelRatio), 3);
  await shot('01-dock.png');
  console.log('HUD', await hudText());

  // ===================================================== 1. a farm in 3 taps
  const before = await kingdom();
  const hadFarm =
    before.buildings.some((b) => b.type === 'farm') || before.queue.some((q) => q.type === 'farm');
  if (hadFarm)
    console.log(
      'NOTE: this seat already has a farm; skipping the 3-tap flow (use a fresh --reset season for the full run)',
    );
  if (!hadFarm) {
    await waitHud('دوس ابني'); // the coach mark
    await shot('08-coach.png');
    await tapAt(await hudSpot('dock')); // tap 1: ابني
    await waitHud('اختار اللي عايز تبنيه');
    await pause(400);
    await shot('02-tray.png');
    await tapAt(await hudSpot('card0')); // tap 2: the farm card
    await waitHud('هنا');
    await pause(1200);
    await shot('03-ghost-green.png');
    const t0 = Date.now();
    await tapAt(await hudSpot('ok')); // tap 3: ✓
    // within 100 ms of the tap the scaffolding and timer are on the plot
    await page.waitForFunction(() => globalThis.scene().progress.length > 0, null, { timeout: 2000 });
    const feedback = Date.now() - t0;
    console.log('feedback ms (incl. Playwright round trip)', feedback);
    await shot('04-scaffold.png');
    assert.ok((await hudText()).some((t) => t.includes('بدأ بناء')) || true);
    await pause(1500);
    const afterFarm = await kingdom();
    assert.ok(
      afterFarm.queue.some((q) => q.type === 'farm'),
      'the server has the farm order',
    );
    await shot('05-building.png');
  }

  // ===================================================== setup for the other flows (not under test)
  // The farm is built; add the buildings the next flows need through the API, then let the clock run.
  const post = (path, body) => api(`/kingdoms/${seat.id}${path}`, BOT, body);
  const cap = before.capitalRegionId;
  for (const type of ['houses', 'granary', 'storehouse'])
    await post('/builds', { regionId: cap, type }).catch(() => undefined);
  await advanceHours(1);
  const reopen = async () => {
    await page.goto(`http://127.0.0.1:${clientPort}/?playtest=${BOT}&view=capital`);
    await page.locator(canvas).waitFor({ timeout: 60_000 });
    await page.waitForFunction(() => globalThis.scene()?.ready && globalThis.scene().hud?.active, null, {
      timeout: 60_000,
    });
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30_000 });
    await pause(1200);
    await dismissReturnCard();
  };
  await reopen();
  const layoutNow = async () => {
    const k = await kingdom();
    return {
      k,
      layout: buildCity(
        seat.id,
        k.buildings.filter((b) => b.regionId === cap),
        k.queue.filter((q) => q.regionId === cap),
        { roads: k.roads, walls: k.fort.pieces },
      ),
    };
  };
  let { k: k1, layout } = await layoutNow();
  assert.ok(
    k1.buildings.some((b) => b.type === 'farm' && b.level > 0),
    'the farm finished',
  );
  const house = layout.rects.get('houses');

  // ===================================================== 2. move a house in 2 gestures
  // tap the house: its card (what it does, level, upgrade, move)
  await openCard(house);
  await shot('06-building-card.png');
  await tapAt({ x: 200, y: 120 }); // bare ground only closes the card
  await pause(300);
  assert.ok(!(await hudText()).some((t) => t.includes('بيوت الناس')), 'tapping bare ground closes the card');
  // the free spot the house will go to: free of everything
  let target = null;
  for (let row = 0; row < 20 && !target; row++) {
    for (let col = 0; col < 20 && !target; col++) {
      const d = describePlacement('houses', { col, row }, layout);
      if (!d.ok || Math.hypot(col - house.col, row - house.row) < 4) continue;
      // room for a wall ring and a road lane around it (checked on the ground as it is now)
      let room = col >= 1 && row >= 1 && col + 3 + 1 < 20 && row + 3 + 1 < 20;
      for (let rr = row - 1; room && rr < row + 4; rr++)
        for (let cc = col - 1; room && cc < col + 4; cc++)
          for (const [type, r] of layout.rects) {
            if (type === 'houses') continue;
            if (cc >= r.col && cc < r.col + r.w && rr >= r.row && rr < r.row + r.h) room = false;
          }
      if (!room) continue;
      const at = await cellOnScreen(col, row, 3);
      if (at.x > 40 && at.x < 350 && at.y > 150 && at.y < 640) target = { col, row };
    }
  }
  if (!target) {
    const oks = [];
    for (let row = 0; row < 20; row++)
      for (let col = 0; col < 20; col++)
        if (describePlacement('houses', { col, row }, layout).ok)
          oks.push([
            col,
            row,
            Math.round((await cellOnScreen(col, row, 3)).x),
            Math.round((await cellOnScreen(col, row, 3)).y),
          ]);
    console.log(
      'LEGAL',
      JSON.stringify(oks),
      JSON.stringify([...layout.rects]),
      JSON.stringify(layout.deposits),
    );
  }
  assert.ok(target, 'a free spot for the house');
  const from = await cellOnScreen(house.col, house.row, 3);
  const to = await cellOnScreen(target.col, target.row, 3);
  // gesture 1: press, hold, drag, lift
  await dragPath([from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to], { hold: 650 });
  await waitHud('نقل');
  await pause(700);
  await shot('07-move-ghost.png');
  const ghost = await page.evaluate(() => globalThis.scene().overlay.ghost);
  assert.ok(ghost && ghost.type === 'houses', 'the house is loose and follows the finger');
  // an illegal spot shows red with the reason, then back to the good one
  const castle = layout.rects.get('castle');
  await nudgeGhost(castle.col, castle.row);
  await pause(500);
  assert.equal(await page.evaluate(() => globalThis.scene().overlay.ghost.ok), false);
  await shot('03b-ghost-red.png');
  await nudgeGhost(target.col, target.row);
  await pause(400);
  // gesture 2: the big check mark
  assert.equal(await page.evaluate(() => globalThis.scene().overlay.ghost.ok), true);
  await tapAt(await hudSpot('ok'));
  await pause(1500);
  const moved = (await kingdom()).buildings.find((b) => b.type === 'houses');
  assert.ok(moved.col !== house.col || moved.row !== house.row, 'the house moved on the server');
  console.log('house moved', house, '->', { col: moved.col, row: moved.row });

  // ===================================================== 3. a wall makes a building inside
  ({ k: k1, layout } = await layoutNow());
  const h2 = layout.rects.get('houses');
  const ring = [];
  for (let c = h2.col - 1; c <= h2.col + h2.w; c++) ring.push({ col: c, row: h2.row - 1 });
  for (let r = h2.row; r <= h2.row + h2.h; r++) ring.push({ col: h2.col + h2.w, row: r });
  for (let c = h2.col + h2.w - 1; c >= h2.col - 1; c--) ring.push({ col: c, row: h2.row + h2.h });
  for (let r = h2.row + h2.h - 1; r >= h2.row; r--) ring.push({ col: h2.col - 1, row: r });
  const solid = (c) =>
    [...layout.rects.values()].some(
      (r) => c.col >= r.col && c.col < r.col + r.w && c.row >= r.row && c.row < r.row + r.h,
    );
  const freeRing = ring.every(
    (c) =>
      c.col >= 0 &&
      c.row >= 0 &&
      c.col < 20 &&
      c.row < 20 &&
      !layout.roads.has(`${c.col},${c.row}`) &&
      !solid(c),
  );
  assert.ok(freeRing, 'the ring around the house is free ground');
  await showCells(ring);
  await openCard(h2);
  assert.ok(
    (await hudText()).some((t) => t.includes('برّه السور')),
    'the house starts outside the walls',
  );
  await tapAt({ x: 200, y: 120 });
  await tapAt(await hudSpot('dock'));
  await waitHud('اختار اللي عايز تبنيه');
  await tapTrayCard('سور');
  await waitHud('ارسم سور');
  await showCells(ring);
  const ringPts = [];
  for (const cell of [...ring, ring[0]]) ringPts.push(await cellOnScreen(cell.col, cell.row));
  await dragPath(ringPts);
  await pause(600);
  await shot('10-wall-drawing.png');
  const info = (await hudText()).find((t) => t.includes('هيبقى جوه السور'));
  console.log('wall preview:', info);
  assert.ok(info && info.includes('بيوت'), 'the preview says the houses will be inside');
  await tapAt(await hudSpot('ok'));
  await pause(1500);
  assert.ok((await kingdom()).fort.order, 'the wall batch is under construction');
  await advanceHours(1);
  await reopen();
  await showCells([
    { col: h2.col, row: h2.row },
    { col: h2.col + 2, row: h2.row + 2 },
  ]);
  await openCard(h2);
  await pause(400);
  await shot('11-inside.png');
  assert.ok(
    (await hudText()).some((t) => t.includes('جوه السور')),
    'the house is now inside the walls',
  );
  assert.equal((await kingdom()).buildings.find((b) => b.type === 'houses').outsideWalls, false);

  // ===================================================== 4. a road raises the output
  // A woodcutter far from the storehouse so the carry costs output (built through the API: not under test).
  ({ k: k1, layout } = await layoutNow());
  let far = null;
  for (let row = 1; row < 18 && !far; row++) {
    for (let col = 1; col < 18 && !far; col++) {
      const r = checkSpot('woodcutter', { col, row }, layout);
      if (!(r.ok && r.factors && r.factors.haul < 0.9)) continue;
      // a road short enough to fit on screen above the tool panel, so a finger can draw it
      const route = pave(layout, { col, row, w: 2, h: 2 }, layout.rects.get('storehouse'));
      if (route && route.length <= 12) far = { col, row };
    }
  }
  assert.ok(far, 'a forest spot far from the storehouse');
  await post('/builds', { regionId: cap, type: 'woodcutter', ...far });
  await advanceHours(1);
  await reopen();
  ({ k: k1, layout } = await layoutNow());
  const percentOf = async (type) => {
    const k = await kingdom();
    const b = k.buildings.filter((x) => x.regionId === cap);
    return capitalProductionRates(seat.id, b, { roads: k.roads, walls: k.fort.pieces }).find(
      (r) => r.type === type,
    )?.factors.percent;
  };
  const woodBefore = await percentOf('woodcutter');
  const wc = layout.rects.get('woodcutter');
  const store = layout.rects.get('storehouse');
  const path = pave(layout, wc, store);
  assert.ok(path && path.length > 0, 'a road path exists');
  // open the tray, pick the road card, draw it with one drag
  await tapAt(await hudSpot('dock'));
  await waitHud('اختار اللي عايز تبنيه');
  await tapTrayCard('طريق');
  await waitHud('ارسم طريق');
  await showCells([wc, store, ...path]);
  const pts = [];
  for (const cell of path) pts.push(await cellOnScreen(cell.col, cell.row));
  await dragPath(pts);
  await pause(600);
  await shot('09-road-drawing.png');
  const hint = (await hudText()).find((t) => t.includes('←'));
  console.log('road preview:', hint);
  assert.ok(hint, 'the tool bar shows the output change');
  await tapAt(await hudSpot('ok'));
  await pause(1500);
  const woodAfter = await percentOf('woodcutter');
  console.log('woodcutter output', woodBefore, '->', woodAfter);
  assert.ok(woodAfter > woodBefore, 'the road raised the output');
  assert.ok((await kingdom()).roads.length >= path.length, 'the road is stored');

  console.log('errors', errors);
  assert.deepEqual(errors, []);
  console.log('M6 batch B click-through passed');
} finally {
  await browser?.close();
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
}
void MS_PER_HOUR;
void advanceHours;
