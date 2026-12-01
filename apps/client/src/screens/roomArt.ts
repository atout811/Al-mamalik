/**
 * Drawn pieces for the room screens: the kingdom flag (pole + pennant in the player's colour) used as a
 * member row icon, the member list, and the step-2 placeholder season map.
 */
import Phaser from 'phaser';
import type { RoomLobby, SeasonMapView } from '../api.ts';
import { COLORS, kitText, Patch, playerColor, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';

/** Texture key of a 64×64 flag (drawn at 2×, shown at 0.5 like the pack icons). */
export function flagKey(scene: Phaser.Scene, color: number): string {
  const key = `room-flag-${color}`;
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({}, false);
  g.fillStyle(WORLD.ink, 1).fillRoundedRect(14, 6, 6, 54, 3);
  g.fillStyle(playerColor(color), 1);
  g.lineStyle(4, WORLD.ink, 1);
  g.beginPath();
  g.moveTo(20, 10);
  g.lineTo(56, 20);
  g.lineTo(20, 34);
  g.closePath();
  g.fillPath();
  g.strokePath();
  g.fillStyle(WORLD.paper, 1).fillCircle(17, 8, 5);
  g.generateTexture(key, 64, 64);
  g.destroy();
  return key;
}

/** Long names are cut with an ellipsis so a row never wraps onto its own subtitle. */
export const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

const MEMBER_H = 60;
const MEMBER_GAP = 8;

/** One card row per member: flag in their colour on the start side, name, and who they are. */
export function memberRows(members: RoomLobby['members']): Block {
  return {
    k: 'custom',
    h: members.length * (MEMBER_H + MEMBER_GAP) - MEMBER_GAP,
    sig: JSON.stringify(members),
    draw: ({ scene, parent, w }) => {
      members.forEach((m, i) => {
        const tags = [m.isMe ? 'إنت' : '', m.role === 'owner' ? 'صاحب الغرفة' : ''].filter(Boolean);
        // Built by hand rather than with kitRow: the screen is Arabic, so the flag and name stay on the
        // right even when a player's name is Latin.
        const y = i * (MEMBER_H + MEMBER_GAP);
        const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, MEMBER_H, 0.5)]);
        row.add(scene.add.image(w - 34, MEMBER_H / 2, flagKey(scene, m.color)).setScale(0.5));
        const textW = w - 76;
        const name = kitText(scene, w - 58, tags.length ? 20 : MEMBER_H / 2, clip(m.name, 22), {
          size: 17,
          bold: true,
        }).setOrigin(1, 0.5);
        if (name.width > textW) name.setScale(textW / name.width);
        row.add(name);
        if (tags.length)
          row.add(
            kitText(scene, w - 58, 42, tags.join(' · '), { size: 14, color: COLORS.inkSoft }).setOrigin(
              1,
              0.5,
            ),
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

/**
 * Placeholder season map (step 2): land, roads, and each region as a marker in its owner's colour, with
 * a flag and name chip on every capital. Step 3 replaces it with the real diorama map.
 */
export function seasonMapBlock(map: SeasonMapView, w: number): Block {
  const h = Math.round(Math.min(w, 520));
  return {
    k: 'custom',
    h,
    sig: `map:${map.season.id}:${map.regions.length}:${w}`,
    draw: ({ scene, parent, w: bw }) => {
      const size = Math.min(bw, h);
      const ox = (bw - size) / 2;
      const pad = 34;
      const at = (x: number, y: number) => ({
        x: ox + pad + x * (size - 2 * pad),
        y: pad + y * (size - 2 * pad),
      });
      const g = scene.add.graphics();
      // Sea, foam, then one continuous landmass.
      g.fillStyle(WORLD.water, 1).fillRoundedRect(ox, 0, size, size, 18);
      g.fillStyle(WORLD.foam, 0.8).fillCircle(ox + size / 2, size / 2, size / 2 - 6);
      g.fillStyle(WORLD.cliff, 1).fillCircle(ox + size / 2, size / 2 + 4, size / 2 - 12);
      g.fillStyle(WORLD.grass, 1).fillCircle(ox + size / 2, size / 2, size / 2 - 12);
      const byId = new Map(map.regions.map((r) => [r.id, r]));
      g.lineStyle(3, 0xc8a96a, 1);
      for (const [a, b] of map.roads) {
        const ra = byId.get(a);
        const rb = byId.get(b);
        if (!ra || !rb) continue;
        const pa = at(ra.x, ra.y);
        const pb = at(rb.x, rb.y);
        g.lineBetween(pa.x, pa.y, pb.x, pb.y);
      }
      const owner = new Map(map.kingdoms.map((k) => [k.id, k]));
      for (const r of map.regions) {
        const p = at(r.x, r.y);
        const k = r.ownerId ? owner.get(r.ownerId) : undefined;
        g.fillStyle(k ? playerColor(k.color) : WORLD.neutral, 1);
        g.lineStyle(2, WORLD.ink, 1);
        g.fillCircle(p.x, p.y, k ? 8 : 5).strokeCircle(p.x, p.y, k ? 8 : 5);
      }
      parent.add(g);
      for (const k of map.kingdoms) {
        const r = k.capitalRegionId ? byId.get(k.capitalRegionId) : undefined;
        if (!r) continue;
        const p = at(r.x, r.y);
        const mine = k.id === map.myKingdomId;
        if (mine) {
          const ring = scene.add.graphics();
          ring.lineStyle(3, 0xffffff, 1).strokeCircle(p.x, p.y, 13);
          parent.add(ring);
        }
        parent.add(scene.add.image(p.x + 4, p.y - 14, flagKey(scene, k.color)).setScale(0.5));
        parent.add(nameChip(scene, p.x, p.y + 22, mine ? `${k.name} · إنت` : k.name));
      }
    },
  };
}

/** Paper pill with ink border and the name: text over the map always sits on a chip. */
function nameChip(scene: Phaser.Scene, x: number, y: number, text: string) {
  const t = kitText(scene, 0, 0, `‏${text}`, { size: 12, bold: true, align: 'center' }).setOrigin(0.5);
  const w = Math.min(120, t.width + 16);
  if (t.width > w - 12) t.setScale((w - 12) / t.width);
  const bg = scene.add.graphics();
  bg.fillStyle(WORLD.paper, 1).fillRoundedRect(-w / 2, -12, w, 24, 12);
  bg.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(-w / 2, -12, w, 24, 12);
  return scene.add.container(x, y, [bg, t]);
}
