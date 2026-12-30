/**
 * `FilterWaterRipple` (`WaterRippleController`): a gentle water surface movement with a crest shimmer.
 * A safe no-op on Canvas/headless; it freezes cleanly (`uAmp = 0`) when `reduced` is true.
 */
import Phaser from 'phaser';

export const WATER_RIPPLE_NODE_ID = 'FilterWaterRipple';

export const WATER_RIPPLE_FRAG = [
  '#pragma phaserTemplate(shaderName)',
  'precision mediump float;',
  'uniform sampler2D uMainSampler;',
  'uniform float uTime;',
  'uniform float uAmp;',
  'uniform float uFreq;',
  'uniform float uSpeed;',
  'varying vec2 outTexCoord;',
  '#pragma phaserTemplate(fragmentHeader)',
  'void main() {',
  '  if (uAmp <= 0.0001) {',
  '    gl_FragColor = texture2D(uMainSampler, outTexCoord);',
  '    return;',
  '  }',
  '  vec2 uv = outTexCoord;',
  '  float dx = sin(uv.y * uFreq + uTime * uSpeed) * uAmp;',
  '  float dy = cos(uv.x * uFreq * 0.7 + uTime * uSpeed * 0.8) * uAmp * 0.5;',
  '  vec4 c = boundedSampler(uMainSampler, uv + vec2(dx, dy));',
  '  float crest = max(0.0, sin(uv.y * uFreq * 1.15 - uTime * uSpeed * 1.1 + uv.x * 6.0));',
  '  c.rgb += vec3(0.05, 0.09, 0.08) * crest * step(0.0001, uAmp) * c.a;',
  '  gl_FragColor = c;',
  '}',
].join('\n');

const BaseController = (Phaser.Filters?.Controller ??
  class {
    active = true;
    camera: Phaser.Cameras.Scene2D.Camera;
    renderNode: string;
    constructor(camera: Phaser.Cameras.Scene2D.Camera, renderNode: string) {
      this.camera = camera;
      this.renderNode = renderNode;
    }
    setPaddingOverride() {
      return this;
    }
    destroy() {}
  }) as typeof Phaser.Filters.Controller;

export type WaterRippleConfig = {
  amplitude?: number;
  frequency?: number;
  speed?: number;
  reduced?: boolean;
};

export class WaterRippleController extends BaseController {
  time = 0;
  amplitude: number;
  frequency: number;
  speed: number;
  reduced: boolean;

  constructor(camera: Phaser.Cameras.Scene2D.Camera, config: WaterRippleConfig = {}) {
    super(camera, WATER_RIPPLE_NODE_ID);
    this.amplitude = config.amplitude ?? 0.0028;
    this.frequency = config.frequency ?? 38;
    this.speed = config.speed ?? 2.2;
    this.reduced = config.reduced ?? false;
  }
}

function isWebGLScene(scene: Phaser.Scene): boolean {
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
  const webglType = Phaser.WEBGL ?? 2;
  return Boolean(renderer && renderer.type === webglType && renderer.gl && renderer.renderNodes);
}

/** Registers the `FilterWaterRipple` RenderNode once per WebGLRenderer. */
export function registerWaveFilters(scene: Phaser.Scene): boolean {
  if (!isWebGLScene(scene)) return false;
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  const BaseFilterShader = Phaser.Renderer?.WebGL?.RenderNodes?.BaseFilterShader;
  if (!BaseFilterShader) return false;

  if (!renderer.renderNodes.hasNode(WATER_RIPPLE_NODE_ID)) {
    class FilterWaterRippleNode extends BaseFilterShader {
      constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager) {
        super(WATER_RIPPLE_NODE_ID, manager, undefined, WATER_RIPPLE_FRAG);
      }

      override setupUniforms(
        controller: Phaser.Filters.Controller,
        _drawingContext: Phaser.Renderer.WebGL.DrawingContext,
      ): void {
        const ctrl = controller as WaterRippleController;
        this.programManager.setUniform('uTime', ctrl.time);
        this.programManager.setUniform('uAmp', ctrl.reduced ? 0 : Math.max(0, ctrl.amplitude));
        this.programManager.setUniform('uFreq', ctrl.frequency);
        this.programManager.setUniform('uSpeed', ctrl.speed);
      }
    }
    renderer.renderNodes.addNodeConstructor(WATER_RIPPLE_NODE_ID, FilterWaterRippleNode);
  }

  return true;
}
