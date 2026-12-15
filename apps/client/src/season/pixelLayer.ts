/**
 * Pixel art painted on the CPU and stamped onto a canvas in one draw.
 *
 * Never paint pixel by pixel with `fillRect` on a big canvas: browsers queue every call for the GPU, and tens of
 * thousands of them under a clip path froze phones (the GPU is shared with the system UI) when the map opened.
 */
const parsed = new Map<string, readonly [number, number, number, number]>();

/** `#rrggbb` or `rgba(r,g,b,a)` to 0–255 channels (alpha 0–1). */
function parse(colour: string): readonly [number, number, number, number] {
  const have = parsed.get(colour);
  if (have) return have;
  let out: readonly [number, number, number, number];
  if (colour.startsWith('#')) {
    const n = parseInt(colour.slice(1), 16);
    out = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  } else {
    const [r = 0, g = 0, b = 0, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
    out = [r, g, b, a];
  }
  parsed.set(colour, out);
  return out;
}

export class PixelLayer {
  readonly data: Uint8ClampedArray<ArrayBuffer>;

  /** Covers `w` × `h` pixels from (x0, y0), both whole numbers in the target's units. */
  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  /** Fill a rectangle, like `fillRect` at rounded coordinates. Anything outside the layer is dropped. */
  dot(colour: string, x: number, y: number, w = 1, h = 1): void {
    const [r, g, b, a] = parse(colour);
    const left = Math.round(x) - this.x0;
    const top = Math.round(y) - this.y0;
    const right = Math.min(this.w, left + w);
    const bottom = Math.min(this.h, top + h);
    const d = this.data;
    for (let py = Math.max(0, top); py < bottom; py++)
      for (let px = Math.max(0, left); px < right; px++) {
        const i = (py * this.w + px) * 4;
        const under = ((d[i + 3] as number) / 255) * (1 - a);
        const alpha = a + under;
        d[i] = (r * a + (d[i] as number) * under) / alpha;
        d[i + 1] = (g * a + (d[i + 1] as number) * under) / alpha;
        d[i + 2] = (b * a + (d[i + 2] as number) * under) / alpha;
        d[i + 3] = alpha * 255;
      }
  }

  /** The layer as a canvas of its own, or null without a 2D context. */
  toCanvas(): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.putImageData(new ImageData(this.data, this.w, this.h), 0, 0);
    return canvas;
  }

  /** Draw the layer where it belongs, under the target's own clip and scale. */
  stamp(ctx: CanvasRenderingContext2D): void {
    const canvas = this.toCanvas();
    if (canvas) ctx.drawImage(canvas, this.x0, this.y0);
  }
}
