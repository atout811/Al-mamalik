/**
 * Phaser 4 WebGL RenderNode & Filter Controller for 12-kingdom palette swapping.
 * Recolours Tiny Swords team-blue pixels (hue 182°–248°, sat >= 0.2) to any target hex colour while
 * preserving wood, stone, skin, gold and dark ink outlines, matching CPU `swapPixels()` (`factionArt.ts`).
 */
import Phaser from 'phaser';
import { registerGpuPaletteBaker, rgbToHsl } from '../../season/factionArt.ts';

export const PALETTE_SWAP_NODE_ID = 'FilterPaletteSwap';
export const TEAM_BLUE_HUE_MIN = 182;
export const TEAM_BLUE_HUE_MAX = 248;
export const TEAM_BLUE_SAT_MIN = 0.2;
export const BASE_BLUE_HEX = 0x3d8aa6;

const HUE_MIN_01 = (TEAM_BLUE_HUE_MIN / 360).toFixed(6);
const HUE_MAX_01 = (TEAM_BLUE_HUE_MAX / 360).toFixed(6);
const SAT_MIN = TEAM_BLUE_SAT_MIN.toFixed(2);

export const PALETTE_SWAP_FRAG = [
  '#pragma phaserTemplate(shaderName)',
  'precision mediump float;',
  'uniform sampler2D uMainSampler;',
  'uniform vec3 uTargetHsl;',
  'uniform vec3 uBaseHsl;',
  'uniform float uEnabled;',
  'varying vec2 outTexCoord;',
  '#pragma phaserTemplate(fragmentHeader)',
  'vec3 rgb2hsl(vec3 c) {',
  '  float maxC = max(c.r, max(c.g, c.b));',
  '  float minC = min(c.r, min(c.g, c.b));',
  '  float l = (maxC + minC) * 0.5;',
  '  if (maxC - minC < 0.0001) {',
  '    return vec3(0.0, 0.0, l);',
  '  }',
  '  float d = maxC - minC;',
  '  float s = l > 0.5 ? d / max(2.0 - maxC - minC, 0.0001) : d / max(maxC + minC, 0.0001);',
  '  float h = 0.0;',
  '  if (maxC == c.r) {',
  '    h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);',
  '  } else if (maxC == c.g) {',
  '    h = (c.b - c.r) / d + 2.0;',
  '  } else {',
  '    h = (c.r - c.g) / d + 4.0;',
  '  }',
  '  return vec3(h / 6.0, s, l);',
  '}',
  'vec3 hsl2rgb(vec3 hsl) {',
  '  float hue = hsl.x * 12.0;',
  '  float a = hsl.y * min(hsl.z, 1.0 - hsl.z);',
  '  vec3 k = mod(vec3(0.0, 8.0, 4.0) + hue, 12.0);',
  '  vec3 f = hsl.z - a * clamp(min(k - 3.0, 9.0 - k), -1.0, 1.0);',
  '  return clamp(f, 0.0, 1.0);',
  '}',
  'void main() {',
  '  vec4 c = texture2D(uMainSampler, outTexCoord);',
  '  if (c.a <= 0.001 || uEnabled < 0.5) {',
  '    gl_FragColor = c;',
  '    return;',
  '  }',
  '  vec3 rgb = clamp(c.rgb / c.a, 0.0, 1.0);',
  '  vec3 hsl = rgb2hsl(rgb);',
  `  if (hsl.x < ${HUE_MIN_01} || hsl.x > ${HUE_MAX_01} || hsl.y < ${SAT_MIN}) {`,
  '    gl_FragColor = c;',
  '    return;',
  '  }',
  '  float nh = mod(uTargetHsl.x + (hsl.x - uBaseHsl.x) * 0.5 + 1.0, 1.0);',
  '  float ns = clamp(hsl.y * (uTargetHsl.y / max(uBaseHsl.y, 0.001)), 0.0, 1.0);',
  '  float nl = clamp(hsl.z + (uTargetHsl.z - uBaseHsl.z), 0.0, 1.0);',
  '  vec3 outRgb = hsl2rgb(vec3(nh, ns, nl));',
  '  gl_FragColor = vec4(outRgb * c.a, c.a);',
  '}',
].join('\n');

/** Converts `0xRRGGBB` to normalized `[h/360, s, l]` in `0..1`. */
export function colorToHsl01(rgb: number): [number, number, number] {
  const [h, s, l] = rgbToHsl((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
  return [h / 360, s, l];
}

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

export class PaletteSwapController extends BaseController {
  targetColor: number;
  enabled: boolean;

  constructor(camera: Phaser.Cameras.Scene2D.Camera, targetColor: number = BASE_BLUE_HEX, enabled = true) {
    super(camera, PALETTE_SWAP_NODE_ID);
    this.targetColor = targetColor;
    this.enabled = enabled;
  }
}

function isWebGLScene(scene: Phaser.Scene): boolean {
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
  const webglType = Phaser.WEBGL ?? 2;
  return Boolean(renderer && renderer.type === webglType && renderer.gl && renderer.renderNodes);
}

/** Registers the `FilterPaletteSwap` RenderNode once per WebGLRenderer. Safe no-op in Canvas/headless. */
export function registerPaletteSwapFilter(scene: Phaser.Scene): boolean {
  if (!isWebGLScene(scene)) return false;
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  if (renderer.renderNodes.hasNode(PALETTE_SWAP_NODE_ID)) return true;

  const BaseFilterShader = Phaser.Renderer?.WebGL?.RenderNodes?.BaseFilterShader;
  if (!BaseFilterShader) return false;

  const baseHsl = colorToHsl01(BASE_BLUE_HEX);
  class FilterPaletteSwapNode extends BaseFilterShader {
    constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager) {
      super(PALETTE_SWAP_NODE_ID, manager, undefined, PALETTE_SWAP_FRAG);
    }

    override setupUniforms(
      controller: Phaser.Filters.Controller,
      _drawingContext: Phaser.Renderer.WebGL.DrawingContext,
    ): void {
      const ctrl = controller as PaletteSwapController;
      this.programManager.setUniform('uBaseHsl', baseHsl);
      this.programManager.setUniform('uTargetHsl', colorToHsl01(ctrl.targetColor));
      this.programManager.setUniform('uEnabled', ctrl.enabled ? 1.0 : 0.0);
    }
  }

  renderer.renderNodes.addNodeConstructor(PALETTE_SWAP_NODE_ID, FilterPaletteSwapNode);
  return true;
}

export type FilterableTarget = Phaser.GameObjects.GameObject & {
  enableFilters?: () => unknown;
  filters?: { internal: { add: (c: Phaser.Filters.Controller) => unknown } } | null;
};

/** Applies a live `PaletteSwapController` onto a bounded GameObject (WebGL only; returns `null` otherwise). */
export function applyPaletteSwapFilter(
  scene: Phaser.Scene,
  target: FilterableTarget,
  colorHex: number,
): PaletteSwapController | null {
  if (!registerPaletteSwapFilter(scene)) return null;
  target.enableFilters?.();
  if (!target.filters?.internal) return null;
  const controller = new PaletteSwapController(scene.cameras.main, colorHex);
  target.filters.internal.add(controller);
  return controller;
}

/**
 * One-time GPU palette-swap bake from `baseKey` into a new `DynamicTexture` `outKey`.
 * Self-registers `FilterPaletteSwap`, preserves exact dimensions (`forceEven = false`) and all named frames,
 * and cleans up temporary GameObjects/Controllers. Returns `false` if WebGL is unavailable so CPU fallback runs.
 */
export function bakePaletteTextureGPU(
  scene: Phaser.Scene,
  baseKey: string,
  targetHex: number,
  outKey: string,
): boolean {
  if (!registerPaletteSwapFilter(scene)) return false;
  if (!scene.textures?.exists(baseKey)) return false;
  if (scene.textures.exists(outKey)) return true;
  if (typeof scene.textures.addDynamicTexture !== 'function' || typeof scene.make?.image !== 'function') {
    return false;
  }

  const src = scene.textures.get(baseKey);
  const baseFrame = src.get('__BASE') as
    { realWidth?: number; realHeight?: number; width?: number; height?: number } | undefined;
  const sourceImg = src.getSourceImage() as { width?: number; height?: number } | undefined;
  const w = baseFrame?.realWidth || baseFrame?.width || sourceImg?.width || 0;
  const h = baseFrame?.realHeight || baseFrame?.height || sourceImg?.height || 0;
  if (w <= 0 || h <= 0) return false;

  const dt = scene.textures.addDynamicTexture(outKey, 2, 2, false);
  if (!dt) return false;
  // Phaser 4.2.1 allocates a texture at the creation size and never frees it: create tiny, then resize.
  dt.setSize(w, h, false);

  let img: Phaser.GameObjects.Image | undefined;
  let ctrl: PaletteSwapController | undefined;
  try {
    dt.clear();
    const imgConfig: Phaser.Types.GameObjects.GameObjectConfig & {
      key: string;
      frame?: string | number;
    } = { x: w / 2, y: h / 2, key: baseKey, frame: '__BASE', add: false };
    img = scene.make.image(imgConfig as Phaser.Types.GameObjects.GameObjectConfig);
    img.enableFilters();
    ctrl = new PaletteSwapController(scene.cameras.main, targetHex);
    img.filters?.internal.add(ctrl);
    dt.draw(img).render();

    for (const name of src.getFrameNames()) {
      if (name === '__BASE') continue;
      const f = src.get(name);
      if (f) dt.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
    }
    return true;
  } catch {
    if (scene.textures.exists(outKey)) scene.textures.remove(outKey);
    return false;
  } finally {
    img?.filters?.internal.clear();
    ctrl?.destroy();
    img?.destroy();
  }
}

registerGpuPaletteBaker(bakePaletteTextureGPU);
