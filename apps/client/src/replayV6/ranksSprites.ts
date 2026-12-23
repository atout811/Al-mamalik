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
  // Arrow, pointing right.
  fieldTexture(scene, 'ranks-fx-arrow', 12, 5, (c) => {
    c.lineCap = 'round';
    c.strokeStyle = '#2a1708';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(1.5, 2.5);
    c.lineTo(9, 2.5);
    c.stroke();
    c.strokeStyle = '#fff0bd';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#f4fbff';
    c.beginPath();
    c.moveTo(12, 2.5);
    c.lineTo(8, 0.6);
    c.lineTo(8, 4.4);
    c.closePath();
    c.fill();
    c.fillStyle = '#c94a34';
    c.fillRect(0.5, 1, 2.5, 1);
    c.fillRect(0.5, 3, 2.5, 1);
  });
  // Oil pot with a lit wick.
  fieldTexture(scene, 'ranks-fx-pot', 10, 10, (c) => {
    c.fillStyle = '#b4622b';
    c.strokeStyle = '#2a1708';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(5, 6, 3.4, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillRect(3.8, 1.8, 2.4, 1.6);
    c.fillStyle = '#ffd54a';
    c.beginPath();
    c.arc(5, 1.4, 1.3, 0, Math.PI * 2);
    c.fill();
  });
  // White ring, soft disc and shield: tinted where used.
  fieldTexture(scene, 'ranks-fx-ring', 32, 32, (c) => {
    c.strokeStyle = '#fff';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(16, 16, 15, 0, Math.PI * 2);
    c.stroke();
  });
  fieldTexture(scene, 'ranks-fx-dot', 8, 8, (c) => {
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(4, 4, 4, 0, Math.PI * 2);
    c.fill();
  });
  fieldTexture(scene, 'ranks-fx-shield', 9, 11, (c) => {
    c.fillStyle = '#fff';
    c.strokeStyle = '#2a1708';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(1, 1);
    c.lineTo(8, 1);
    c.lineTo(8, 6);
    c.lineTo(4.5, 10);
    c.lineTo(1, 6);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = 'rgba(42,23,8,0.55)';
    c.fillRect(4, 2.5, 1, 5);
  });
  const radial = (key: string, stops: readonly [number, string][]) =>
    fieldTexture(scene, key, 32, 32, (c) => {
      const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
      for (const [at, color] of stops) g.addColorStop(at, color);
      c.fillStyle = g;
      c.fillRect(0, 0, 32, 32);
    });
  radial('ranks-fx-fire', [
    [0, 'rgba(255,246,170,0.95)'],
    [0.35, 'rgba(255,150,30,0.9)'],
    [0.7, 'rgba(204,58,12,0.6)'],
    [1, 'rgba(120,20,0,0)'],
  ]);
  radial('ranks-fx-heal', [
    [0, 'rgba(225,255,235,0.55)'],
    [0.55, 'rgba(90,240,165,0.35)'],
    [1, 'rgba(40,200,120,0)'],
  ]);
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
