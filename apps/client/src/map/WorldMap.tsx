import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { MapRegion, MapView } from '../api.ts';
import { MY_RING_COLOUR, ownerColours, regionColour, toPixels } from './mapStyle.ts';

interface Props {
  map: MapView;
  selectedId: string | null;
  onSelect: (regionId: string | null) => void;
}

const MAX_SIZE = 640;

/** Phaser draws the map; React owns everything around it. The scene is rebuilt when the data changes. */
class MapScene extends Phaser.Scene {
  constructor(
    private map: MapView,
    private selectedId: string | null,
    private onSelect: (id: string | null) => void,
  ) {
    super('map');
  }

  ready = false;

  create() {
    this.ready = true;
    this.draw();
  }

  update_(map: MapView, selectedId: string | null) {
    this.map = map;
    this.selectedId = selectedId;
    this.draw();
  }

  private draw() {
    this.children.removeAll(true);
    const size = this.scale.width;
    const { map } = this;
    const colours = ownerColours(map.regions);
    const byId = new Map<string, MapRegion>(map.regions.map((r) => [r.id, r]));
    const at = (r: MapRegion) => toPixels(r, size);

    this.add
      .rectangle(size / 2, size / 2, size, size, 0x111827)
      .setInteractive()
      .on('pointerdown', () => {
        this.onSelect(null);
      });

    const lines = this.add.graphics();
    for (const e of map.edges) {
      const a = byId.get(e.a);
      const b = byId.get(e.b);
      if (!a || !b) continue;
      const pa = at(a);
      const pb = at(b);
      lines.lineStyle(e.crossesRiver ? 2 : 1.5, e.crossesRiver ? 0x38bdf8 : 0x374151, 1);
      lines.lineBetween(pa.x, pa.y, pb.x, pb.y);
    }

    const radius = Math.max(9, size / 32);
    for (const r of map.regions) {
      const p = at(r);
      const mine = r.ownerKingdomId === map.myKingdomId;
      const citadel = r.terrain === 'great_citadel';
      const dot = this.add
        .circle(p.x, p.y, citadel ? radius * 1.5 : radius, regionColour(r, colours))
        .setStrokeStyle(
          r.id === this.selectedId ? 4 : mine ? 3 : 1.5,
          mine || r.id === this.selectedId ? MY_RING_COLOUR : 0x0b1020,
        )
        .setInteractive({ useHandCursor: true });
      dot.on('pointerdown', () => this.onSelect(r.id));
      if (r.banditTroops > 0) {
        this.add
          .text(p.x, p.y, '⚔', { fontSize: `${Math.round(radius * 1.2)}px`, color: '#f9fafb' })
          .setOrigin(0.5);
      }
    }
  }
}

export function WorldMap({ map, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MapScene | null>(null);
  const latest = useRef({ map, selectedId, onSelect });
  latest.current = { map, selectedId, onSelect };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const size = Math.min(el.clientWidth || MAX_SIZE, MAX_SIZE);
    const s = new MapScene(latest.current.map, latest.current.selectedId, (id) =>
      latest.current.onSelect(id),
    );
    scene.current = s;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: el,
      width: size,
      height: size,
      backgroundColor: '#111827',
      scene: s,
      audio: { noAudio: true },
    });
    return () => {
      scene.current = null;
      game.destroy(true);
    };
  }, []);

  useEffect(() => {
    // The scene may not have started yet on the first render; it draws itself in create().
    if (scene.current?.ready) scene.current.update_(map, selectedId);
  }, [map, selectedId]);

  return <div ref={host} className="world-map" dir="ltr" />;
}
