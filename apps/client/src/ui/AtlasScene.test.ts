import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { AtlasScene } from './AtlasScene.ts';

vi.mock('phaser', () => ({
  default: {
    Scene: class {
      scale = { canvas: null, resize: vi.fn() };
      cameras = {
        main: {
          setBackgroundColor: vi.fn(),
          setZoom: vi.fn().mockReturnThis(),
          centerOn: vi.fn(),
        },
      };
      events = new EventEmitter();
    },
    Math: {
      Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)),
    },
  },
}));

class TestScene extends AtlasScene {
  protected paint() {}
  tap = vi.fn();
}

class TestHost extends EventTarget {
  clientWidth = 390;
  clientHeight = 640;
  getBoundingClientRect = () => ({ left: 0, top: 0 });
  setPointerCapture = vi.fn();

  pointer(type: string, pointerId: number, clientX: number, clientY: number) {
    this.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY, button: 0 }));
  }
}

function setup() {
  let notify = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true, addEventListener: vi.fn() }) });
  const host = new TestHost();
  const scene = new TestScene(host as unknown as HTMLDivElement, 2, 544, 310, 560, 480, 1.16);
  return { scene, host, disconnect, notify: () => notify() };
}

afterEach(() => vi.unstubAllGlobals());

it('skips resize while scale has no canvas and ignores queued callbacks after destruction', () => {
  const { scene, host, disconnect, notify } = setup();
  scene.create();
  notify();
  expect(scene.scale.resize).not.toHaveBeenCalled();

  Object.assign(scene.scale, { canvas: {} });
  notify();
  expect(scene.scale.resize).toHaveBeenCalledExactlyOnceWith(780, 1280);
  expect(scene.cameras.main.setZoom).toHaveBeenCalledWith((390 / 560) * 1.16 * 2);

  scene.events.emit('destroy');
  expect(scene.ready).toBe(false);
  expect(disconnect).toHaveBeenCalledOnce();
  host.clientWidth = 360;
  notify();
  expect(scene.scale.resize).toHaveBeenCalledTimes(1);
});

it('pans and pinches with captured pointers and fits the scene without dispatching a tap', () => {
  const { host, scene } = setup();
  Object.assign(scene.scale, { canvas: {} });
  scene.create();
  const camera = scene.cameras.main;
  const fitZoom = 390 / 560;
  const initialZoom = fitZoom * 1.16;
  host.pointer('pointerdown', 1, 155, 320);
  host.pointer('pointermove', 1, 185, 344);
  host.pointer('pointerup', 1, 185, 344);
  expect(host.setPointerCapture).toHaveBeenCalledWith(1);
  expect(camera.centerOn).toHaveBeenLastCalledWith(272 - 30 / initialZoom, 155 - 24 / initialZoom);

  host.pointer('pointerdown', 2, 150, 240);
  host.pointer('pointerdown', 3, 240, 240);
  host.pointer('pointermove', 3, 290, 240);
  host.pointer('pointerup', 3, 290, 240);
  host.pointer('pointerup', 2, 150, 240);
  expect(camera.setZoom).toHaveBeenLastCalledWith(((initialZoom * 140) / 90) * 2);
  expect(scene.tap).not.toHaveBeenCalled();

  scene.zoomBy(0);
  expect(camera.setZoom).toHaveBeenLastCalledWith(fitZoom * 2);
  expect(camera.centerOn).toHaveBeenLastCalledWith(272, 155);
  scene.events.emit('shutdown');
});
