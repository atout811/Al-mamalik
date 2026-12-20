import { describe, expect, it, vi } from 'vitest';
import { computeExpeditionCharges, resolveSeasonEra } from '@mamalik/shared';
import { ruinsSheet } from './ruinsCard.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('ruinsSheet (Milestone 1 Eras & Instant PvE Ruins)', () => {
  it('renders current Era, banked charges, and tappable Era-1 ruins', () => {
    const onAttack = vi.fn();
    const model = ruinsSheet({
      eraState: resolveSeasonEra(0, 7 * DAY_MS),
      charges: computeExpeditionCharges(2, 0, 0),
      unlockedRelics: [],
      selectedRelic: null,
      clearedRuins: [],
      onSelectRelic: vi.fn(),
      onAttackRuin: onAttack,
      onClose: vi.fn(),
    });
    const title = model.blocks[0];
    expect(title?.k === 'title' ? title.text : '').toBe('الأطلال والعصور');
    const rows = model.blocks.filter((b) => b.k === 'row');
    // 3 ruins listed: 2 open in Era 1 (tappable), 1 locked until Era 2
    expect(rows.length).toBe(3);
    const tappable = rows.filter((r) => 'onTap' in r && typeof r.onTap === 'function');
    expect(tappable.length).toBe(2);
    tappable[0]?.onTap?.();
    expect(onAttack).toHaveBeenCalledTimes(1);
  });

  it('disables ruin attacks when 0 charges remain', () => {
    const model = ruinsSheet({
      eraState: resolveSeasonEra(3 * DAY_MS, 7 * DAY_MS),
      charges: computeExpeditionCharges(0, 0, 1000),
      unlockedRelics: ['iron_tether'],
      selectedRelic: 'iron_tether',
      clearedRuins: ['phalanx_tomb'],
      onSelectRelic: vi.fn(),
      onAttackRuin: vi.fn(),
      onClose: vi.fn(),
    });
    const ruinRows = model.blocks.filter((b) => b.k === 'row' && 'value' in b && b.value === '0 شحنة');
    expect(ruinRows.length).toBe(3);
    expect(ruinRows.every((r) => !('onTap' in r && r.onTap))).toBe(true);
  });
});
