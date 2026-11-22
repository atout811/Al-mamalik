import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_DEFS } from '@mamalik/shared';
import { chromium } from 'playwright';

const profile = await mkdtemp(join(tmpdir(), 'mamalik-g0-'));
const shots = fileURLToPath(new URL('../../../docs/g0/', import.meta.url));
const url = 'http://127.0.0.1:5180/?playtest=bot1';
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
let browser;
try {
  let launchError;
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      browser = await chromium.launchPersistentContext(profile, {
        channel,
        args,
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
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript(() => {
    globalThis.g0Games = new WeakMap();
    globalThis.g0Scene = (selector) => {
      const canvas = globalThis.document.querySelector(selector);
      return globalThis.g0Games.get(canvas)?.scene.scenes[0];
    };
    // Inspect the real canvases for tap coordinates and rendered text. The pointer still goes through Playwright.
    globalThis.g0CaptureGames = (Phaser) => {
      const start = Phaser.Game.prototype.start;
      Phaser.Game.prototype.start = function (...args) {
        globalThis.g0Games.set(this.canvas, this);
        return start.apply(this, args);
      };
    };
  });
  await page.route(/\/deps\/phaser\.js(\?|$)/, async (route) => {
    const source = new URL(route.request().url());
    if (source.searchParams.has('g0-original')) return route.continue();
    source.searchParams.set('g0-original', '1');
    const specifier = JSON.stringify(source.href);
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import Phaser from ${specifier};
        globalThis.g0CaptureGames(Phaser);
        export { default } from ${specifier};
        export * from ${specifier};`,
    });
  });
  const mapCanvas = '.world-atlas .world-map canvas';
  const panel = '.panel-sheet, .panel-modal';
  const panelCanvas = '.panel-sheet canvas, .panel-modal canvas';
  const screenshot = (name) => page.screenshot({ path: join(shots, name) });
  const openMap = async () => {
    await page.goto(url);
    await page.locator(mapCanvas).waitFor({ timeout: 45000 });
    await page.waitForFunction((selector) => {
      const map = globalThis.g0Scene(selector);
      return map?.ready && !map.intro && !map.target;
    }, mapCanvas);
    await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  };
  const mapState = () =>
    page.evaluate((selector) => {
      const scene = globalThis.g0Scene(selector);
      const box = scene.game.canvas.getBoundingClientRect();
      const screen = (x, y) => ({
        x: box.left + box.width / 2 + (x - scene.x) * scene.zoom,
        y: box.top + box.height / 2 + (y - scene.y) * scene.zoom,
      });
      const regions = scene.atlas.regions.map((region, index) => ({
        id: region.id,
        detail: region.detail,
        ...screen(...scene.geo.centres[index]),
      }));
      const capitalIndex = regions.findIndex(
        (r) => r.detail?.isCapital && r.detail.ownerKingdomId === scene.atlas.myKingdomId,
      );
      return {
        zoom: scene.zoom,
        regions,
        capital: regions[capitalIndex],
        capitalPlates: scene.labels
          .filter(({ text }) => text.visible && scene.geo.regionAt(text.x, text.y) === capitalIndex)
          .map(({ id }) => id),
        mine: scene.atlas.myKingdomId,
      };
    }, mapCanvas);
  const tap = ({ x, y }) => page.touchscreen.tap(x, y);
  const checkSheet = async (title) => {
    await page.getByRole('dialog', { name: title, exact: true }).waitFor();
    assert.equal(await page.locator(panel).count(), 1);
    await page.waitForFunction(
      ({ selector, title }) => {
        const scene = globalThis.g0Scene(selector);
        return (
          scene?.built &&
          scene.fixed.y === 0 &&
          !scene.tweens.isTweening(scene.fixed) &&
          scene.fixed.list.some(
            (item) =>
              item.type === 'Text' &&
              item.visible &&
              item.text.replace(/[\u202b\u202c]/g, '').replace(/\s+/g, ' ') === title,
          )
        );
      },
      { selector: panelCanvas, title },
    );
  };
  const sheetPoint = (label) =>
    page.evaluate(
      ({ selector, label }) => {
        const scene = globalThis.g0Scene(selector);
        const box = scene.game.canvas.getBoundingClientRect();
        if (label === 'handle') return { x: box.left + box.width / 2, y: box.top + scene.frame.top + 10 };
        if (label === 'scrim') return { x: box.left + box.width / 2, y: box.top + scene.frame.top / 2 };
        const item = scene.content.list
          .flatMap((block) => block.list ?? [])
          .find((item) => item.type === 'Text' && item.text.replace(/[\u202b\u202c]/g, '') === label);
        if (!item) throw new Error(`Text missing from sheet: ${label}`);
        const pos = item.getWorldTransformMatrix();
        const y = pos.ty - scene.scroll;
        if (y < 0 || y >= scene.view.h) throw new Error(`Text is clipped: ${label}`);
        return { x: box.left + scene.view.x + pos.tx, y: box.top + scene.view.y + y };
      },
      { selector: panelCanvas, label },
    );
  const exactSite = (regionId) =>
    page.evaluate(
      ({ selector, regionId }) => {
        const scene = globalThis.g0Scene(selector);
        const box = scene.game.canvas.getBoundingClientRect();
        const regionIndex = scene.atlas.regions.findIndex((r) => r.id === regionId);
        for (const icon of scene.sites.icons) {
          if (icon.region !== regionId) continue;
          const { sprite, key } = icon;
          for (let py = 3; py < sprite.height; py += 4) {
            for (let px = 3; px < sprite.width; px += 4) {
              if (!scene.textures.getPixelAlpha(px, py, sprite.texture.key, sprite.frame.name)) continue;
              const x = sprite.x + (px + 0.5 - sprite.displayOriginX) * sprite.scaleX;
              const y = sprite.y + (py + 0.5 - sprite.displayOriginY) * sprite.scaleY;
              if (scene.geo.regionAt(x, y) !== regionIndex || scene.armyAt(x, y)) continue;
              const screenX = box.left + box.width / 2 + (x - scene.x) * scene.zoom;
              const screenY = box.top + box.height / 2 + (y - scene.y) * scene.zoom;
              if (screenX > 16 && screenX < 374 && screenY > 172 && screenY < 680)
                return { x: screenX, y: screenY, key };
            }
          }
        }
        throw new Error('No visible site pixel inside the selected region');
      },
      { selector: mapCanvas, regionId },
    );

  await mkdir(shots, { recursive: true });
  await openMap();
  const map = await mapState();
  assert.equal(map.zoom, 1);
  assert.deepEqual(map.capitalPlates, [map.capital.id]);
  await screenshot('05-capital-name.png');
  await tap(map.capital);
  await checkSheet(map.capital.detail.name);
  await tap(await sheetPoint('ادخل العاصمة'));
  await page.locator('.capital-atlas .world-map canvas').waitFor();
  await page.locator('.loading-screen').waitFor({ state: 'hidden' });
  const people = await page.locator('.capital-atlas .map-note-host canvas').boundingBox();
  assert.ok(people);
  await tap({ x: people.x + people.width / 2, y: people.y + people.height / 2 });
  await checkSheet('الشعب');
  await tap({ x: 294, y: 28 }); // The capital HUD uses some of the strip for its back seal.
  await checkSheet('أكل');
  await openMap();
  const visible = map.regions.filter((r) => r.detail && r.x > 24 && r.x < 355 && r.y > 172 && r.y < 690);
  const own = visible.find((r) => r.detail.ownerKingdomId === map.mine && !r.detail.isCapital);
  const neutral = visible.find((r) => !r.detail.ownerKingdomId && !r.detail.sites.length);
  const withSite = visible.find((r) => !r.detail.ownerKingdomId && r.detail.sites.length);
  assert.ok(own && neutral && withSite, 'The starting view must include all three tap targets');

  await tap(own);
  await checkSheet(own.detail.name);
  await screenshot('01-own-region.png');
  await tap(await sheetPoint('المزيد…'));
  await checkSheet(own.detail.name);
  const back = await sheetPoint('رجوع');
  await screenshot('04-region-more.png');
  await tap(back);
  await tap(await sheetPoint('المزيد…'));
  await tap(await sheetPoint('scrim'));
  await page.locator(panel).waitFor({ state: 'hidden' });

  await openMap();
  await tap(neutral);
  await checkSheet(neutral.detail.name);
  await screenshot('02-neutral-region.png');
  const handle = await sheetPoint('handle');
  const cdp = await browser.newCDPSession(page);
  for (const [type, touchPoints] of [
    ['touchStart', [handle]],
    ['touchMove', [{ x: handle.x, y: handle.y + 30 }]],
    ['touchMove', [{ x: handle.x, y: handle.y + 85 }]],
    ['touchEnd', []],
  ]) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
  await cdp.detach();
  await page.locator(panel).waitFor({ state: 'hidden' });

  await openMap();
  await tap(withSite);
  await checkSheet(withSite.detail.name);
  await screenshot('03-region-with-site.png');
  const siteName = SITE_DEFS[withSite.detail.sites[0].kind].nameAr;
  const siteTitle = (kind) => `${SITE_DEFS[kind].nameAr} · ${withSite.detail.name}`;
  await tap(await sheetPoint(siteName));
  await checkSheet(siteTitle(withSite.detail.sites[0].kind));
  await tap({ x: 336, y: 28 }); // Top-bar food chip replaces the site sheet.
  await checkSheet('أكل');
  await tap({ x: 69, y: 28 }); // HUD handle replaces the resource sheet.
  await page.locator('.hud-host.open').waitFor();
  await page.locator(panel).waitFor({ state: 'hidden' });
  await tap({ x: 69, y: 28 });
  await page.locator('.hud-host.open').waitFor({ state: 'hidden' });

  await openMap();
  await tap(await exactSite(withSite.id));
  await checkSheet(withSite.detail.name);
  await tap(await sheetPoint('scrim'));
  await page.locator(panel).waitFor({ state: 'hidden' });

  await openMap();
  await page.mouse.move(withSite.x, withSite.y);
  await page.mouse.wheel(0, -400);
  await page.mouse.wheel(0, -400);
  await page.waitForFunction((selector) => globalThis.g0Scene(selector)?.tier === 'detail', mapCanvas);
  const icon = await exactSite(withSite.id);
  await tap(icon);
  await checkSheet(siteTitle(withSite.detail.sites.find((site) => site.key === icon.key).kind));
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log('G0 playtest passed at 390×844, DPR 3');
} finally {
  await browser?.close();
  await rm(profile, { recursive: true, force: true });
}
