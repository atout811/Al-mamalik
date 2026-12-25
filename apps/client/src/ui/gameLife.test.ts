import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    Core: {
      Events: {
        PRE_STEP: 'prestep',
        STEP: 'step',
        POST_STEP: 'poststep',
        PRE_RENDER: 'prerender',
        POST_RENDER: 'postrender',
        BOOT: 'boot',
      },
    },
    Scale: { Events: { RESIZE: 'resize' } },
  },
}));

const { renderOnDemand } = await import('./gameLife.ts');

const makeGame = (update: () => void) => ({
  isBooted: false,
  isPaused: false,
  step: (_time: number, _delta: number) => {},
  loop: { sleep: vi.fn() },
  events: { emit: vi.fn(), once: vi.fn() },
  renderer: { preRender: vi.fn(), postRender: vi.fn() },
  scene: { update: vi.fn(update), render: vi.fn() },
});

describe('renderOnDemand', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps drawing after an error in a frame, and reports each error once', () => {
    const game = makeGame(() => {
      throw new Error('broken flag');
    });
    renderOnDemand(game as never, { isBusy: () => true });
    for (let k = 0; k < 3; k++) expect(() => game.step(k * 16, 16)).not.toThrow();
    expect(game.scene.render).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
    expect(() => vi.runAllTimers()).toThrow('broken flag');
  });

  it('survives an error while drawing too', () => {
    const game = makeGame(() => {});
    game.scene.render.mockImplementationOnce(() => {
      throw new Error('lost picture');
    });
    renderOnDemand(game as never, { isBusy: () => true });
    expect(() => game.step(0, 16)).not.toThrow();
    game.step(16, 16);
    expect(game.renderer.postRender).toHaveBeenCalledOnce();
  });
});
