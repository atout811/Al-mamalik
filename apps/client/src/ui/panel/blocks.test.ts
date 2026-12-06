import { describe, expect, it, vi } from 'vitest';
import {
  modelSig,
  panelSignature,
  resolveBlock,
  samePanelModel,
  type Block,
  type PanelModel,
} from './blocks.ts';

describe('panel/blocks M1 signature & structural equality', () => {
  it('samePanelModel matches panelSignature equivalence while ignoring callbacks, data, and input.value', () => {
    const draw = vi.fn();
    const patch = vi.fn(() => true);
    const make = (tapTag: string, inputVal: string, customData: unknown): PanelModel => ({
      title: 'الإقليم',
      maxHeight: 0.8,
      onClose: () => tapTag,
      topBar: [{ k: 'chips', liveKey: 'tabs', items: [{ label: 'بناء', on: true, onTap: () => tapTag }] }],
      blocks: [
        { k: 'text', liveKey: 't1', text: 'نص', tone: 'ink' },
        { k: 'stepper', liveKey: 's1', label: 'العدد', value: 5, min: 1, max: 20, onChange: () => tapTag },
        { k: 'input', id: 'name', label: 'الاسم', value: inputVal, onChange: () => tapTag },
        {
          k: 'card',
          title: 'بطاقة',
          children: [{ k: 'bar', fill: 0.4, label: '٤٠٪' }],
        },
        { k: 'custom', liveKey: 'c1', h: 120, sig: 'c:1', data: customData, draw, patch },
      ],
    });

    const a = make('a', 'أول', { count: 1, fn: () => 1 });
    const b = make('b', 'تاني مختلف', { count: 99, fn: () => 2 });

    expect(samePanelModel(a, a)).toBe(true);
    expect(samePanelModel(a, b)).toBe(true);
    expect(panelSignature(a)).toBe(panelSignature(b));
    expect(modelSig(a)).toBe(modelSig(b));
  });

  it('samePanelModel detects changes in block values, liveKey, and custom.sig', () => {
    const base: PanelModel = {
      blocks: [
        { k: 'text', liveKey: 't1', text: 'أ' },
        { k: 'custom', liveKey: 'c1', h: 80, sig: 's:1', draw: vi.fn() },
      ],
    };
    const changedText: PanelModel = {
      blocks: [
        { k: 'text', liveKey: 't1', text: 'ب' },
        { k: 'custom', liveKey: 'c1', h: 80, sig: 's:1', draw: vi.fn() },
      ],
    };
    const changedKey: PanelModel = {
      blocks: [
        { k: 'text', liveKey: 't2', text: 'أ' },
        { k: 'custom', liveKey: 'c1', h: 80, sig: 's:1', draw: vi.fn() },
      ],
    };
    const changedSig: PanelModel = {
      blocks: [
        { k: 'text', liveKey: 't1', text: 'أ' },
        { k: 'custom', liveKey: 'c1', h: 80, sig: 's:2', draw: vi.fn() },
      ],
    };

    expect(samePanelModel(base, changedText)).toBe(false);
    expect(samePanelModel(base, changedKey)).toBe(false);
    expect(samePanelModel(base, changedSig)).toBe(false);
    expect(panelSignature(base)).not.toBe(panelSignature(changedSig));
  });

  it('resolveBlock walks nested card children and button items paths', () => {
    const fn = vi.fn();
    const blocks: Block[] = [
      {
        k: 'card',
        children: [{ k: 'buttons', items: [{ label: 'أ', onTap: fn }, { label: 'ب' }] }],
      },
    ];
    const item = resolveBlock(blocks, [0, 'children', 0, 'items', 0]);
    expect(item?.['label']).toBe('أ');
    expect(item?.['onTap']).toBe(fn);
  });
});
