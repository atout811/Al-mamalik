/**
 * Drawn pieces for the room screens: the kingdom flag (pole + pennant in the player's colour) used as a
 * member row icon, and the member list.
 */
import Phaser from 'phaser';
import type { RoomLobby } from '../api.ts';
import { drawEmblemSymbol, emblemColors, emblemForColor, FLAG_SYMBOLS } from '../ui/emblemArt.ts';
import { COLORS, kitText, Patch, playerColor, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';

/**
 * A kingdom's second cue beside its colour (docs/visual-language.md "Player colours"): a paper symbol on the
 * pennant, one per colour index, so close colours and colour-blind players still tell flags apart.
 */
export { FLAG_SYMBOLS };

/** Pennant wave per frame (fly-end offset in px at 2× art scale). */
const WAVES = [0, 2.5, 0, -2.5];

function drawFlag(g: Phaser.GameObjects.Graphics, ox: number, color: number, wave: number) {
  g.fillStyle(WORLD.ink, 1).fillRoundedRect(ox + 12, 6, 6, 54, 3);
  // A swallow-tailed pennant; the fly end rises and falls with the wave.
  const pts = [
    [18, 9],
    [40, 9 + wave * 0.5],
    [58, 11 + wave],
    [51, 22 + wave],
    [58, 33 + wave],
    [40, 33 + wave * 0.5],
    [18, 35],
  ].map(([x, y]) => new Phaser.Math.Vector2(ox + (x as number), y as number));
  g.fillStyle(playerColor(color), 1).fillPoints(pts, true);
  // Painted cloth: a shaded lower fold and a lit upper band (light from the upper left).
  const v = (x: number, y: number) => new Phaser.Math.Vector2(ox + x, y);
  g.fillStyle(WORLD.ink, 0.22).fillPoints(
    [
      v(18, 26),
      v(40, 26 + wave * 0.5),
      v(54, 27 + wave),
      v(58, 33 + wave),
      v(40, 33 + wave * 0.5),
      v(18, 35),
    ],
    true,
  );
  g.fillStyle(0xffffff, 0.22).fillPoints(
    [v(18, 9), v(40, 9 + wave * 0.5), v(58, 11 + wave), v(56, 15 + wave), v(40, 14 + wave * 0.5), v(18, 15)],
    true,
  );
  g.lineStyle(3.5, WORLD.ink, 1).strokePoints(pts, true, true);
  drawEmblemSymbol(g, ox + 32, 22 + wave * 0.4, emblemForColor(color) ?? 'disc', 6.5, ...emblemColors(color));
  // Brass finial, not a paper dot.
  g.fillStyle(WORLD.ink, 1).fillCircle(ox + 15, 6, 6);
  g.fillStyle(0xd9a441, 1).fillCircle(ox + 15, 6, 4.4);
  g.fillStyle(0xfbe3a0, 1).fillCircle(ox + 13.8, 4.6, 1.8);
}

/** Texture key of a 64×64 still flag (drawn at 2×, shown at 0.5 like the pack icons). */
export function flagKey(scene: Phaser.Scene, color: number): string {
  const key = `room-flag-${color}`;
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({}, false);
  drawFlag(g, 0, color, 0);
  g.generateTexture(key, 64, 64);
  g.destroy();
  return key;
}

/**
 * A waving flag: four 64×64 frames in one texture and a looping animation of the same key (play it unless
 * motion is reduced; frame 0 is the still flag).
 */
export function wavingFlagKey(scene: Phaser.Scene, color: number): string {
  const key = `room-flagw-${color}`;
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({}, false);
  WAVES.forEach((w, i) => drawFlag(g, i * 64, color, w));
  g.generateTexture(key, 64 * WAVES.length, 64);
  g.destroy();
  const tex = scene.textures.get(key);
  WAVES.forEach((_, i) => tex.add(i, 0, i * 64, 0, 64, 64));
  if (!scene.anims.exists(key))
    scene.anims.create({
      key,
      frames: WAVES.map((_, i) => ({ key, frame: i })),
      frameRate: 5,
      repeat: -1,
    });
  return key;
}

/** Long names are cut with an ellipsis so a row never wraps onto its own subtitle. */
export const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

const MEMBER_H = 60;
const MEMBER_GAP = 8;

/** Over this many members the list takes two columns: 20 single rows would be two phone screens long. */
export const WIDE_LIST = 6;

/** Where each member's card goes in a list `w` wide, reading from the right, and how tall the list is. */
export function memberGrid(count: number, w: number) {
  const cols = count > WIDE_LIST ? 2 : 1;
  const cardW = (w - (cols - 1) * MEMBER_GAP) / cols;
  const step = MEMBER_H + MEMBER_GAP;
  return {
    cardW,
    h: Math.ceil(count / cols) * step - MEMBER_GAP,
    at: (i: number) => ({
      x: w - cardW - (i % cols) * (cardW + MEMBER_GAP),
      y: Math.floor(i / cols) * step,
    }),
  };
}

/** One card per member: flag in their colour on the start side, name, and who they are. */
export function memberRows(members: RoomLobby['members']): Block {
  return {
    k: 'custom',
    h: memberGrid(members.length, 0).h,
    sig: JSON.stringify(members),
    draw: ({ scene, parent, w: full }) => {
      const grid = memberGrid(members.length, full);
      const w = grid.cardW;
      const narrow = w < full;
      members.forEach((m, i) => {
        const owner = m.role === 'owner' ? (narrow && m.isMe ? 'صاحبها' : 'صاحب الغرفة') : '';
        const tags = [m.isMe ? 'إنت' : '', owner].filter(Boolean);
        // Built by hand rather than with kitRow: the screen is Arabic, so the flag and name stay on the
        // right even when a player's name is Latin.
        const { x, y } = grid.at(i);
        const row = scene.add.container(x, y, [new Patch(scene, 'paper', 0, 0, w, MEMBER_H, 0.5)]);
        const flagX = narrow ? 26 : 34;
        const textX = w - (narrow ? 46 : 58);
        row.add(scene.add.image(w - flagX, MEMBER_H / 2, flagKey(scene, m.color)).setScale(0.5));
        const textW = textX - (narrow ? 12 : 18);
        const name = kitText(scene, textX, tags.length ? 20 : MEMBER_H / 2, clip(m.name, narrow ? 15 : 22), {
          size: narrow ? 15 : 17,
          bold: true,
        }).setOrigin(1, 0.5);
        // Cut a long name before it has to shrink too small to read.
        for (let n = m.name.length; n > 4 && name.width * 0.8 > textW; n--) setKitText(name, clip(m.name, n));
        if (name.width > textW) name.setScale(textW / name.width);
        row.add(name);
        if (tags.length)
          row.add(
            kitText(scene, textX, 42, tags.join(' · '), {
              size: narrow ? 13 : 14,
              color: COLORS.inkSoft,
            }).setOrigin(1, 0.5),
          );
        parent.add(row);
      });
    },
  };
}

/** Empty seats in the lobby: dashed outlines, so the room visibly waits for more friends. */
export function emptySeats(count: number): Block {
  return {
    k: 'custom',
    h: count * (MEMBER_H + MEMBER_GAP) - MEMBER_GAP,
    sig: `seats:${count}`,
    draw: ({ scene, parent, w }) => {
      const g = scene.add.graphics();
      for (let i = 0; i < count; i++) {
        const y = i * (MEMBER_H + MEMBER_GAP);
        dashedRect(g, 1, y + 1, w - 2, MEMBER_H - 2, COLORS.inkSoft);
        parent.add(
          kitText(scene, w - 18, y + MEMBER_H / 2, 'مكان فاضي', {
            size: 15,
            color: COLORS.inkSoft,
          }).setOrigin(1, 0.5),
        );
      }
      parent.addAt(g, 0);
    },
  };
}

function dashedRect(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, css: string) {
  const color = Phaser.Display.Color.HexStringToColor(css).color;
  g.lineStyle(2, color, 0.7);
  const dash = 8;
  const gap = 6;
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.lineBetween(
        x1 + ((x2 - x1) * d) / len,
        y1 + ((y2 - y1) * d) / len,
        x1 + ((x2 - x1) * e) / len,
        y1 + ((y2 - y1) * e) / len,
      );
    }
  };
  line(x, y, x + w, y);
  line(x + w, y, x + w, y + h);
  line(x + w, y + h, x, y + h);
  line(x, y + h, x, y);
}
