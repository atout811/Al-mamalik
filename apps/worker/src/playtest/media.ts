import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext } from 'playwright';

const VIEWPORT = { width: 390, height: 844 };
const GL_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
];

/**
 * Headless browser for round media. Uses the machine's own Edge or Chrome, so nothing has to be downloaded,
 * and keeps its profile in the OS temp directory, never in the repository.
 */
export class Camera {
  private constructor(
    private readonly profile: string,
    private readonly context: BrowserContext,
  ) {}

  static async open(): Promise<Camera> {
    const { chromium } = await import('playwright');
    const profile = await mkdtemp(join(tmpdir(), 'mamalik-round-'));
    let lastError: unknown;
    for (const channel of ['msedge', 'chrome', undefined] as const) {
      try {
        const context = await chromium.launchPersistentContext(profile, {
          headless: true,
          viewport: VIEWPORT,
          deviceScaleFactor: 1,
          args: GL_ARGS,
          ...(channel ? { channel } : {}),
        });
        return new Camera(profile, context);
      } catch (err) {
        lastError = err;
      }
    }
    throw new Error(`No browser available for media (tried Edge, Chrome, bundled): ${String(lastError)}`);
  }

  /** Open `url`, give the Phaser scene `settleMs` to draw, save a PNG. */
  async shot(url: string, file: string, settleMs = 7000): Promise<void> {
    const page = await this.context.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(settleMs);
      await page.screenshot({ path: file });
    } finally {
      await page.close();
    }
  }

  /** Record `seconds` of `url` as WebM. Each recording gets its own context so the video holds one page only. */
  async video(url: string, file: string, seconds = 10): Promise<void> {
    const { chromium } = await import('playwright');
    const dir = await mkdtemp(join(tmpdir(), 'mamalik-video-'));
    const browserDir = await mkdtemp(join(tmpdir(), 'mamalik-vprofile-'));
    let context: BrowserContext | undefined;
    let launchError: unknown;
    try {
      for (const channel of ['msedge', 'chrome', undefined] as const) {
        try {
          context = await chromium.launchPersistentContext(browserDir, {
            headless: true,
            viewport: VIEWPORT,
            recordVideo: { dir, size: { width: 360, height: 780 } },
            args: GL_ARGS,
            ...(channel ? { channel } : {}),
          });
          break;
        } catch (err) {
          launchError = err;
        }
      }
      if (!context) throw new Error(`No browser available for video: ${String(launchError).slice(0, 300)}`);
      const page = await context.newPage();
      const recording = page.video();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(seconds * 1000);
      await page.close();
      const path = await recording?.path();
      await context.close();
      context = undefined;
      if (path) {
        await mkdir(join(file, '..'), { recursive: true });
        await rename(path, file);
      }
    } finally {
      await context?.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
      await rm(browserDir, { recursive: true, force: true });
    }
  }

  async close(): Promise<void> {
    await this.context.close().catch(() => undefined);
    await rm(this.profile, { recursive: true, force: true });
  }
}
