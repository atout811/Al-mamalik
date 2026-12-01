/**
 * A running season's home screen: the world map (Phaser), the season chip, two map seals (far/close zoom,
 * back to your rooms) and the region card sheet. All of it is Phaser; React only stacks the canvases.
 *
 * The open card is one history step above the map, so the phone's back gesture (or Escape) closes the card
 * first; on the map itself, back keeps the rooms navigation from step 2.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ROOM, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { regionCardModel } from './regionCard.ts';
import { SeasonMapScene } from './SeasonMapScene.ts';

const SHEET_KEY = 'mamalikRegionCard';
const sheetIn = (state: unknown): string | null =>
  ((state as Record<string, unknown> | null)?.[SHEET_KEY] as string | undefined) ?? null;

export function SeasonMapScreen({
  map,
  roomName,
  onHome,
}: {
  map: SeasonMapView;
  roomName: string;
  onHome: () => void;
}) {
  const scene = useRef<SeasonMapScene | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const drop = useCallback(() => {
    setSelected(null);
    scene.current?.clearSelection();
  }, []);
  const close = useCallback(() => {
    // Leave the card's history step; the popstate below then drops the card.
    if (sheetIn(history.state)) history.back();
    else drop();
  }, [drop]);
  const open = useCallback(
    (id: string | null) => {
      if (id === null) {
        close();
        return;
      }
      const state = { ...(history.state as object | null), [SHEET_KEY]: id };
      if (sheetIn(history.state)) history.replaceState(state, '');
      else history.pushState(state, '');
      setSelected(id);
    },
    [close],
  );
  const select = useRef(open);
  select.current = open;

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (!sheetIn(e.state)) drop();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheetIn(history.state)) close();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [close, drop]);

  const makeScene = useCallback(
    (host: HTMLDivElement, dpr: number) => new SeasonMapScene(host, dpr, map, (id) => select.current(id)),
    [map],
  );
  const day = Math.max(
    1,
    Math.min(ROOM.seasonDays, Math.floor((Date.now() - map.season.startsAt) / 86_400_000) + 1),
  );
  const card = selected ? regionCardModel(map, selected, close) : null;

  return (
    <div className="world-map-wrap season-map">
      <AtlasCanvas makeScene={makeScene} sceneRef={scene} label={`خريطة ${roomName}`} pixelArt />
      <PanelCanvas
        mode="float"
        className="map-note-host"
        label="الموسم"
        model={{
          blocks: [
            {
              k: 'chips',
              items: [{ label: `${roomName} · اليوم ${arDigits(day)} من ${arDigits(ROOM.seasonDays)}` }],
            },
          ],
        }}
      />
      <PanelCanvas
        mode="float"
        className="map-tools-host"
        label="أدوات الخريطة"
        mapToolSeals
        model={{
          blocks: [
            {
              k: 'tools',
              items: [
                { glyph: 'fit' as const, onTap: () => scene.current?.toggleFar() },
                { glyph: 'list' as const, onTap: onHome },
              ],
            },
          ],
        }}
      />
      {card && (
        <PanelCanvas
          mode="modal"
          model={card}
          label={card.blocks[0]?.k === 'title' ? card.blocks[0].text : 'الإقليم'}
        />
      )}
    </div>
  );
}
