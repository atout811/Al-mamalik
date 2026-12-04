import { describe, expect, it } from 'vitest';
import type { MapArmyView, SeasonMapView } from '@mamalik/shared';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { mergeSheet, movePanel, renameSheet, splitSheet, unitsLine } from './armyCard.ts';

const army = (id: string, over: Partial<MapArmyView> = {}): MapArmyView => ({
  id,
  kingdomId: 'me',
  color: 0,
  mine: true,
  status: 'idle',
  name: `جيش ${id}`,
  regionId: 'a',
  from: 'a',
  to: 'a',
  progress: 0,
  legEndsAt: 0,
  size: 'small',
  targetRegionId: null,
  arrivesAt: null,
  units: { levy: 10, archer: 4 },
  ...over,
});
const map = (armies: MapArmyView[]) =>
  ({ myKingdomId: 'me', regions: [{ id: 'a', name: 'سهل' }], roads: [], armies }) as unknown as SeasonMapView;
const buttons = (m: PanelModel) => {
  const b = m.blocks.find((x: Block) => x.k === 'buttons');
  return b && b.k === 'buttons' ? b.items : [];
};

describe('unitsLine', () => {
  it('lists the unit types an army holds', () => {
    expect(unitsLine({ levy: 10, archer: 4 })).toContain('١٠');
    expect(unitsLine({})).toBe('مفيش جنود');
  });
});

describe('splitSheet', () => {
  const ui = (counts: Record<string, number>, armies = [army('1')]) => ({
    map: map(armies),
    army: armies[0] as MapArmyView,
    counts,
    busy: false,
    onCount: () => undefined,
    onExplain: () => undefined,
    onConfirm: () => undefined,
    onClose: () => undefined,
  });
  it('has a stepper per unit type and a blue confirm when the split is fine', () => {
    const m = splitSheet(ui({ levy: 5 }));
    expect(m.blocks.filter((b) => b.k === 'stepper')).toHaveLength(2);
    expect(buttons(m)[1]?.color).toBe('blue');
  });
  it('greys the confirm and explains it when nothing or everything moves', () => {
    const said: string[] = [];
    const m = splitSheet({ ...ui({}), onExplain: (t) => said.push(t) });
    expect(buttons(m)[1]?.color).toBe('grey');
    buttons(m)[1]?.onTap?.();
    expect(said).toHaveLength(1);
  });
  it('is off with a reason when the kingdom already has three armies', () => {
    const three = [army('1'), army('2'), army('3')];
    const m = splitSheet(ui({ levy: 5 }, three));
    expect(buttons(m)[1]?.color).toBe('grey');
    expect(m.blocks.some((b) => b.k === 'text' && b.tone === 'bad')).toBe(true);
  });
});

describe('mergeSheet and renameSheet', () => {
  it('needs a pick before the blue confirm works', () => {
    const base = {
      army: army('1'),
      partners: [army('2')],
      busy: false,
      onPick: () => undefined,
      onExplain: () => undefined,
      onConfirm: () => undefined,
      onClose: () => undefined,
    };
    expect(buttons(mergeSheet({ ...base, picked: null }))[1]?.color).toBe('grey');
    expect(buttons(mergeSheet({ ...base, picked: '2' }))[1]?.color).toBe('blue');
  });
  it('shows the native name field and a save that needs a name', () => {
    const base = {
      army: army('1'),
      busy: false,
      onName: () => undefined,
      onSave: () => undefined,
      onClose: () => undefined,
    };
    const m = renameSheet({ ...base, name: 'الحرس' });
    expect(m.blocks.some((b) => b.k === 'input')).toBe(true);
    expect(buttons(m)[1]?.color).toBe('blue');
    expect(buttons(renameSheet({ ...base, name: '  ' }))[1]?.color).toBe('grey');
  });
});

describe('movePanel', () => {
  it('asks for a region first, then shows the arrival with a blue confirm', () => {
    const base = {
      map: map([army('1')]),
      army: army('1'),
      now: 0,
      busy: false,
      onConfirm: () => undefined,
      onClose: () => undefined,
    };
    const asking = movePanel({ ...base, target: null, preview: null });
    expect(buttons(asking)).toHaveLength(0);
    expect(asking.blocks.some((b) => b.k === 'button')).toBe(true);
    const ready = movePanel({
      ...base,
      target: 'a',
      preview: { path: ['b', 'a'], ms: 3_600_000, arrivesAt: 3_600_000 },
    });
    expect(buttons(ready).map((b) => b.label)).toEqual(['إلغاء', 'حرّك']);
    expect(buttons(ready)[1]?.color).toBe('blue');
  });
});
