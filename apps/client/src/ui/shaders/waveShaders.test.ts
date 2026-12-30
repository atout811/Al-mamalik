import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => {
  class Controller {
    active = true;
    camera: unknown;
    renderNode: string;
    constructor(camera: unknown, renderNode: string) {
      this.camera = camera;
      this.renderNode = renderNode;
    }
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
} from './waveShaders.ts';

describe('waveShaders', () => {
  it('defines GLSL template and boundedSampler', () => {
    for (const frag of [WATER_RIPPLE_FRAG]) {
      expect(frag).toContain('#pragma phaserTemplate(shaderName)');
      expect(frag).toContain('#pragma phaserTemplate(fragmentHeader)');
      expect(frag).toContain('boundedSampler(uMainSampler');
    }
  });

  it('constructs WaterRippleController with defaults', () => {
    const cam = {} as Phaser.Cameras.Scene2D.Camera;
    const ripple = new WaterRippleController(cam);
    expect(ripple.renderNode).toBe(WATER_RIPPLE_NODE_ID);
    expect(ripple.amplitude).toBe(0.0028);
    expect(ripple.frequency).toBe(38);
    expect(ripple.speed).toBe(2.2);
    expect(ripple.reduced).toBe(false);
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
    expect(addNodeConstructor).toHaveBeenCalledTimes(1);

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
  });
});
