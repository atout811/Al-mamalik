import { generateSeasonMap } from '@mamalik/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSeasonGeometry } from './mapGeometry.ts';
import { paintMountains, planMountains } from './mapMountains.ts';
import { paintRivers, planRivers } from './mapRivers.ts';
import { PixelLayer } from './pixelLayer.ts';

/** A 2D context that only counts the calls made on it. */
function countingContext() {
  const calls: Record<string, number> = {};
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (own, name: string) => (name in own ? own[name] : () => void (calls[name] = (calls[name] ?? 0) + 1)),
    set: (own, name: string, value) => {
      own[name] = value;
      return true;
    },
  });
  return { calls, ctx: ctx as unknown as CanvasRenderingContext2D };
}

afterEach(() => vi.unstubAllGlobals());

describe('PixelLayer', () => {
  it('places pixels in world units, blends see-through ones and drops what falls outside', () => {
    const layer = new PixelLayer(10, 20, 2, 1);
    layer.dot('#ff8000', 10, 20);
    layer.dot('rgba(0,0,0,0.5)', 9, 19, 2, 2);
    layer.dot('#ffffff', 12, 20);
    expect([...layer.data]).toEqual([128, 64, 0, 255, 0, 0, 0, 0]);
  });

  it('paints rivers and mountains without queueing a canvas call per pixel (that froze phones)', () => {
    const layers = countingContext();
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => layers.ctx }) });
    vi.stubGlobal('ImageData', vi.fn());
    const map = generateSeasonMap(10, 'c');
    const geo = buildSeasonGeometry(map.regions);
    const regions = map.regions.map((r, i) => ({
      id: `c${i}`,
      terrain: r.terrain as string,
      isCapital: false,
      sites: r.sites,
    }));
    const rivers = planRivers(geo, regions, []);
    const mountains = planMountains(geo, regions, [], 52);
    expect(rivers.length).toBeGreaterThan(0);
    expect(mountains.length).toBeGreaterThan(0);

    const ground = countingContext();
    paintRivers(ground.ctx, geo, rivers);
    paintMountains(ground.ctx, geo, mountains);
    expect(ground.calls.fillRect ?? 0).toBe(0);
    expect(layers.calls.fillRect ?? 0).toBe(0);
    // One stamp per river, two per mountain region (loose stones, then crags over their shadows).
    expect(ground.calls.drawImage).toBe(rivers.length + mountains.length * 2);
  });
});
