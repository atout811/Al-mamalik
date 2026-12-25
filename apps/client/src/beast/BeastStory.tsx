/**
 * Development only: how the scorpion event is announced, on a copy of a real season map (`sampleMap.json`). First the
 * sandstorm at the castle, some hours later the scorpion and Sanad's account of what is at stake. The hours are skipped
 * with a button here; in a season the server's clock decides.
 */
import { useCallback, useRef, useState } from 'react';
import { BEAST, beastHealth, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { SeasonMapScene } from '../season/SeasonMapScene.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { BeastTelling, type Tale } from './BeastTelling.tsx';
import sample from './sampleMap.json';

const { event } = BEAST;
const map = sample as unknown as SeasonMapView;
const players = map.kingdoms.length;
const HERE: Tale = { of: 'here', players, health: beastHealth(players), hours: event.hours, lesson: true };

export function BeastStory({ onDone }: { onDone: () => void }) {
  const scene = useRef<SeasonMapScene | null>(null);
  const [part, setPart] = useState<'storm' | 'wait' | 'here'>('storm');
  const makeScene = useCallback((host: HTMLDivElement, dpr: number) => {
    const s = new SeasonMapScene(host, dpr, map, () => undefined);
    if (import.meta.env.DEV) (window as unknown as { __story?: SeasonMapScene }).__story = s;
    return s;
  }, []);
  return (
    <div className="world-map-wrap season-map">
      <AtlasCanvas makeScene={makeScene} sceneRef={scene} label="خريطة التجربة" pixelArt />
      {part === 'wait' ? (
        <PanelCanvas
          mode="sheet"
          label="سند"
          model={{
            blocks: [
              {
                k: 'text',
                text: `في الموسم هيعدّي ${arDigits(event.omenHours)} ساعات. هنا عدّيهم بالزرار.`,
                size: 14,
                center: true,
              },
              {
                k: 'button',
                label: `الساعة بقت ${arDigits(event.opensAt - 12)} بالليل`,
                w: 260,
                onTap: () => setPart('here'),
              },
            ],
          }}
        />
      ) : (
        <BeastTelling
          key={part}
          scene={scene}
          tale={part === 'storm' ? { of: 'storm' } : HERE}
          onDone={part === 'storm' ? () => setPart('wait') : onDone}
        />
      )}
    </div>
  );
}
