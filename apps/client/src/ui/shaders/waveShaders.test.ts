import { describe, expect, it, vi } from 'vitest';

const setPaddingMock = vi.fn();

vi.mock('phaser', () => {
  class Controller {
    active = true;
    camera: unknown;
    renderNode: string;
    constructor(camera: unknown, renderNode: string) {
      this.camera = camera;
      this.renderNode = renderNode;
    }
    setPaddingOverride = setPaddingMock;
    destroy = vi.fn();
  }
  class BaseFilterShader {
    name: string;
    manager: unknown;
    programManager = { setUniform: vi.fn() };
    constructor(name: string, manager: unknown) {
      this.name = name;
      this.manager = manager;
    }
  }
  return {
    default: {
      WEBGL: 2,
      CANVAS: 1,
      Filters: { Controller },
      Renderer: { WebGL: { RenderNodes: { BaseFilterShader } } },
    },
  };
});

import type Phaser from 'phaser';
import {
  registerWaveFilters,
  WATER_RIPPLE_FRAG,
  WATER_RIPPLE_NODE_ID,
  WaterRippleController,
  WIND_SWAY_FRAG,
  WIND_SWAY_NODE_ID,
  WindSwayController,
} from './waveShaders.ts';

describe('waveShaders', () => {
  it('defines GLSL templates and boundedSampler in both shaders', () => {
    for (const frag of [WATER_RIPPLE_FRAG, WIND_SWAY_FRAG]) {
      expect(frag).toContain('#pragma phaserTemplate(shaderName)');
      expect(frag).toContain('#pragma phaserTemplate(fragmentHeader)');
      expect(frag).toContain('boundedSampler(uMainSampler');
    }
  });

  it('constructs WaterRippleController and WindSwayController with defaults and padding', () => {
    setPaddingMock.mockClear();
    const cam = {} as Phaser.Cameras.Scene2D.Camera;
    const ripple = new WaterRippleController(cam);
    expect(ripple.renderNode).toBe(WATER_RIPPLE_NODE_ID);
    expect(ripple.amplitude).toBe(0.0028);
    expect(ripple.frequency).toBe(38);
    expect(ripple.speed).toBe(2.2);
    expect(ripple.reduced).toBe(false);

    const sway = new WindSwayController(cam, { phase: 1.4 });
    expect(sway.renderNode).toBe(WIND_SWAY_NODE_ID);
    expect(sway.amplitude).toBe(0.018);
    expect(sway.speed).toBe(2.6);
    expect(sway.phase).toBe(1.4);
    expect(setPaddingMock).toHaveBeenCalledWith(-4, 0, 4, 0);
  });

  it('registers once on WebGL, freezes uAmp when reduced, and no-ops on Canvas', () => {
    const canvasScene = { renderer: { type: 1 } } as unknown as Phaser.Scene;
    expect(registerWaveFilters(canvasScene)).toBe(false);

    const nodes = new Map<string, unknown>();
    const addNodeConstructor = vi.fn((id: string, ctor: unknown) => {
      nodes.set(id, ctor);
    });
    const scene = {
      renderer: {
        type: 2,
        gl: {},
        renderNodes: {
          hasNode: (id: string) => nodes.has(id),
          addNodeConstructor,
        },
      },
      cameras: { main: {} },
    } as unknown as Phaser.Scene;

    expect(registerWaveFilters(scene)).toBe(true);
    expect(registerWaveFilters(scene)).toBe(true);
    expect(addNodeConstructor).toHaveBeenCalledTimes(2);

    type NodeInstance = {
      setupUniforms: (c: unknown, ctx: unknown) => void;
      programManager: { setUniform: ReturnType<typeof vi.fn> };
    };
    const RippleNode = nodes.get(WATER_RIPPLE_NODE_ID) as new (m: unknown) => NodeInstance;
    const rNode = new RippleNode({});
    const ripple = new WaterRippleController(scene.cameras.main, { amplitude: 0.003, reduced: true });
    ripple.time = 4.2;
    rNode.setupUniforms(ripple, {});
    expect(rNode.programManager.setUniform).toHaveBeenCalledWith('uTime', 4.2);
    expect(rNode.programManager.setUniform).toHaveBeenCalledWith('uAmp', 0);

    const SwayNode = nodes.get(WIND_SWAY_NODE_ID) as new (m: unknown) => NodeInstance;
    const sNode = new SwayNode({});
    const sway = new WindSwayController(scene.cameras.main, { amplitude: 0.02, phase: 0.7 });
    sway.time = 2.5;
    sNode.setupUniforms(sway, {});
    expect(sNode.programManager.setUniform).toHaveBeenCalledWith('uTime', 2.5);
    expect(sNode.programManager.setUniform).toHaveBeenCalledWith('uAmp', 0.02);
    expect(sNode.programManager.setUniform).toHaveBeenCalledWith('uPhase', 0.7);
  });
});
