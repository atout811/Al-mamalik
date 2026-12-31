import { describe, expect, it, vi } from 'vitest';
import { computeExpeditionCharges, resolveSeasonEra } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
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

  it('tells the era alone in a season without ruins', () => {
    const model = ruinsSheet({
      ruins: false,
      eraState: resolveSeasonEra(0, 7 * DAY_MS),
      charges: computeExpeditionCharges(2, 0, 0),
      unlockedRelics: [],
      selectedRelic: null,
      clearedRuins: [],
      onSelectRelic: vi.fn(),
      onAttackRuin: vi.fn(),
      onClose: vi.fn(),
    });
    expect(JSON.stringify(model.blocks)).toContain(resolveSeasonEra(0, 7 * DAY_MS).era.nameAr);
    expect(JSON.stringify(model.blocks)).not.toMatch(/أطلال|شحن|أثر/);
    expect(model.onClose).toBeTypeOf('function');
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

  it('shows free traps and preparations instead of relics in a season with a battle kit', () => {
    const texts = (free: number) =>
      JSON.stringify(
        ruinsSheet({
          eraState: resolveSeasonEra(0, 7 * DAY_MS),
          charges: computeExpeditionCharges(2, 0, 0),
          kit: { free },
          unlockedRelics: [],
          selectedRelic: null,
          clearedRuins: [],
          onSelectRelic: vi.fn(),
          onAttackRuin: vi.fn(),
          onClose: vi.fn(),
        }).blocks,
      );
    expect(texts(0)).toContain('الجائزة: فخ أو تجهيزة ببلاش');
    expect(texts(0)).not.toContain('أثر');
    expect(texts(2)).toContain(`معاك ${arDigits(2)} ببلاش`);
  });
});
