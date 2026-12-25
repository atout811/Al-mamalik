import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));

const { MapLife } = await import('./mapLife.ts');

/** A flag as the map sees it: Phaser takes `anims` away from a destroyed sprite. */
class Flag extends EventEmitter {
  anims: { isPlaying: boolean; isPaused: boolean; pause: () => void } | undefined = {
    isPlaying: true,
    isPaused: false,
    pause: vi.fn(),
  };
  setData() {}
  destroy() {
    this.emit('destroy');
    this.anims = undefined;
  }
}

const farAway = { x: 5000, y: 5000, right: 5100, bottom: 5100 } as never;

describe('MapLife', () => {
  it('forgets a flag that a redraw removed without clearing its group', () => {
    const life = new MapLife({} as never, {} as never, () => false);
    const old = new Flag();
    const kept = new Flag();
    life.loop(old as never, 10, 10, 'builds');
    life.loop(kept as never, 20, 20, 'builds');
    old.destroy();
    expect(() => life.tick(1000, farAway, true)).not.toThrow();
    expect(kept.anims?.pause).toHaveBeenCalledOnce();
  });
});
