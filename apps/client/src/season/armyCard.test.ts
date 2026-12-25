import { describe, expect, it, vi } from 'vitest';
import type { MapArmyView, SeasonMapView } from '@mamalik/shared';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { mergeSheet, movePanel, moveTroopsSheet, renameSheet, splitSheet, unitsLine } from './armyCard.ts';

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
  units: { swordsman: 10, archer: 4 },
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
    expect(unitsLine({ swordsman: 10, archer: 4 })).toContain('١٠');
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
    const m = splitSheet(ui({ swordsman: 5 }));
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
  it('still allows splitting regardless of army count (no army cap)', () => {
    const three = [army('1'), army('2'), army('3')];
    const m = splitSheet(ui({ swordsman: 5 }, three));
    expect(buttons(m)[1]?.color).toBe('blue');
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

describe('moveTroopsSheet', () => {
  it('opens the map after editing counts and requires a reviewed destination before sending', () => {
    const onChooseTarget = vi.fn();
    const onConfirm = vi.fn();
    const onExplain = vi.fn();
    const ui = {
      map: {
        ...map([]),
        regions: [
          { id: 'a', name: 'سهل', garrison: { levy: 8 } },
          { id: 'b', name: 'مرج' },
        ],
      } as SeasonMapView,
      fromRegionId: 'a',
      canChooseTarget: true,
      counts: { levy: 4 },
      now: 0,
      busy: false,
      onChooseTarget,
      onCount: vi.fn(),
      onSetAll: vi.fn(),
      onExplain,
      onConfirm,
      onClose: vi.fn(),
    };
    const draft = moveTroopsSheet({ ...ui, toRegionId: null, preview: null });
    const pickIndex = draft.blocks.findIndex((b) => b.k === 'button');
    expect(pickIndex).toBeGreaterThan(draft.blocks.findIndex((b) => b.k === 'stepper'));
    const pick = draft.blocks[pickIndex];
    if (pick?.k === 'button') pick.onTap?.();
    expect(onChooseTarget).toHaveBeenCalledOnce();
    buttons(draft)[1]?.onTap?.();
    expect(onExplain).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();

    const ready = moveTroopsSheet({
      ...ui,
      toRegionId: 'b',
      preview: { path: ['a', 'b'], ms: 3600000, arrivesAt: 3600000 },
    });
    expect(ready.blocks).toContainEqual(expect.objectContaining({ k: 'text', text: 'الوجهة: مرج' }));
    buttons(ready)[1]?.onTap?.();
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('room at the destination', () => {
  const full = (garrison: number, moving: number) =>
    ({
      ...map([]),
      regions: [
        { id: 'a', name: 'سهل', garrison: { swordsman: 80, archer: 20 } },
        { id: 'b', name: 'مرج', garrison: { archer: garrison } },
      ],
      economy: { training: [], moves: [{ toRegionId: 'b', units: { archer: moving } }] },
    }) as unknown as SeasonMapView;
  const sheet = (m: SeasonMapView, counts: Record<string, number>) => {
    const ui = {
      map: m,
      fromRegionId: 'a',
      canChooseTarget: true,
      toRegionId: 'b',
      counts,
      preview: { path: ['a', 'b'], ms: 1, arrivesAt: 1 },
      now: 0,
      busy: false,
      onChooseTarget: vi.fn(),
      onCount: vi.fn(),
      onSetAll: vi.fn(),
      onExplain: vi.fn(),
      onConfirm: vi.fn(),
      onClose: vi.fn(),
    };
    return { ui, m: moveTroopsSheet(ui) };
  };
  it('counts soldiers on the way, offers the most that fits and stops the steppers there', () => {
    const { ui, m } = sheet(full(100, 20), { swordsman: 24, archer: 6 });
    expect(JSON.stringify(m.blocks)).toContain('١٢٠ من ١٥٠ جندي، منهم ٢٠ جايين في السكة. فاضل مكان لـ ٣٠.');
    const chips = m.blocks.find((b) => b.k === 'chips');
    if (chips?.k !== 'chips') throw new Error('no chips');
    expect(chips.items[0]?.label).toBe('أقصى عدد (٣٠)');
    chips.items[0]?.onTap?.();
    expect(ui.onSetAll).toHaveBeenCalledWith({ swordsman: 24, archer: 6 });
    expect(m.blocks.flatMap((b) => (b.k === 'stepper' ? [b.max] : []))).toEqual([24, 6]);
    buttons(m)[1]?.onTap?.();
    expect(ui.onConfirm).toHaveBeenCalledOnce();
  });
  it('explains instead of sending when too many are chosen or no place is left', () => {
    for (const s of [sheet(full(100, 20), { swordsman: 31 }), sheet(full(140, 10), { swordsman: 1 })]) {
      expect(buttons(s.m)[1]?.color).toBe('grey');
      buttons(s.m)[1]?.onTap?.();
      expect(s.ui.onExplain).toHaveBeenCalledOnce();
      expect(s.ui.onConfirm).not.toHaveBeenCalled();
    }
  });
});

describe('movePanel', () => {
  it('says why a standing army cannot walk to a region without room for it', () => {
    const onConfirm = vi.fn();
    const m = movePanel({
      map: {
        ...map([army('1')]),
        regions: [{ id: 'b', name: 'مرج', garrison: { archer: 140 } }],
      } as unknown as SeasonMapView,
      army: army('1'),
      target: 'b',
      preview: { path: ['a', 'b'], ms: 1, arrivesAt: 1 },
      now: 0,
      busy: false,
      onConfirm,
      onClose: vi.fn(),
    });
    expect(JSON.stringify(m.blocks)).toContain('فاضل مكان لـ ١٠. الجيش فيه ١٤.');
    buttons(m)[1]?.onTap?.();
    expect(onConfirm).not.toHaveBeenCalled();
  });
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
