/** Small drawn textures used by the Tactical Ranks replay (arrows, fire, glows, pills). Made once, reused. */
import type Phaser from 'phaser';

/** Textures are painted this many times larger than their size on the field, so zooming stays sharp. */
export const FX_RES = 4;

/** A canvas texture of `w`×`h` field units, painted once (again only if `redraw`). */
export function fieldTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void,
  redraw = false,
): string {
  let tex = scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : null;
  if (tex && !redraw) return key;
  tex ??= scene.textures.createCanvas(key, Math.ceil(w * FX_RES), Math.ceil(h * FX_RES));
  if (!tex) return key;
  const c = tex.getContext();
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, tex.width, tex.height);
  c.scale(FX_RES, FX_RES);
  paint(c);
  c.restore();
  tex.refresh();
  return key;
}

export function makeFxTextures(scene: Phaser.Scene): void {
  // White ring: tinted where used.
  fieldTexture(scene, 'ranks-fx-ring', 32, 32, (c) => {
    c.strokeStyle = '#fff';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(16, 16, 15, 0, Math.PI * 2);
    c.stroke();
  });
}

export interface PillStyle {
  readonly fg: string;
  readonly bg: string;
}

/** Field size of an event pill's texture. */
export const EVENT_PILL_W = 112;
export const EVENT_PILL_H = 24;

export function eventPillTexture(scene: Phaser.Scene, label: string, style: PillStyle): string {
  return fieldTexture(scene, `ranks-pill-${label}`, EVENT_PILL_W, EVENT_PILL_H, (c) => {
    c.direction = 'rtl';
    c.font = 'bold 12px Cairo, sans-serif';
    const w = Math.min(EVENT_PILL_W - 2, Math.max(54, c.measureText(label).width + 14));
    c.fillStyle = style.bg;
    c.strokeStyle = '#25160c';
    c.lineWidth = 1.4;
    c.beginPath();
    c.roundRect((EVENT_PILL_W - w) / 2, 2, w, 20, 7);
    c.fill();
    c.stroke();
    c.fillStyle = style.fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, EVENT_PILL_W / 2, 12.5);
  });
}
