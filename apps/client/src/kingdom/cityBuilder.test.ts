/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests pick known cards */
import { describe, expect, it } from 'vitest';
import { STARTING_RESOURCES } from '@mamalik/shared';
import { BLURBS, COACH_LINES, coachStep, trayCards } from './cityBuilder.ts';

const capital = { id: 'cap', terrain: 'plains', hasIron: false };
const castle = { regionId: 'cap', type: 'castle', level: 1 };
const base = {
  capital,
  buildings: [castle],
  queue: [] as { regionId: string; type: string; status: 'queued' | 'in_progress' }[],
  resources: STARTING_RESOURCES,
  seasonActive: true,
  timeFactor: 1,
  wallsAllowed: true,
};

describe('tray cards', () => {
  it('list what can be built in the capital, production first, then the road and the wall', () => {
    const cards = trayCards(base);
    const ids = cards.map((c) => c.id);
    expect(ids[0]).toBe('farm');
    expect(ids).not.toContain('castle');
    expect(ids.slice(-2)).toEqual(['road', 'wall']);
    // only first-milestone buildings are in the game yet
    expect(ids).not.toContain('market');
  });

  it('each building card says what it gives, what it costs and how long it takes', () => {
    const farm = trayCards(base).find((c) => c.id === 'farm')!;
    expect(farm.blurb).toBe(BLURBS.farm);
    expect(farm.chips.length).toBeGreaterThan(0);
    expect(farm.time).not.toBe('');
    expect(farm.why).toBeNull();
  });

  it('a card you cannot afford says what is missing', () => {
    const poor = trayCards({ ...base, resources: { ...STARTING_RESOURCES, wood: 5 } }).find(
      (c) => c.id === 'farm',
    )!;
    expect(poor.why).toContain('خشب');
    expect(poor.chips.find((c) => c.resource === 'wood')?.short).toBe(true);
  });

  it('a card is gone once the building is built or ordered', () => {
    const built = trayCards({ ...base, buildings: [castle, { regionId: 'cap', type: 'farm', level: 1 }] });
    expect(built.some((c) => c.id === 'farm')).toBe(false);
    const ordered = trayCards({ ...base, queue: [{ regionId: 'cap', type: 'farm', status: 'in_progress' }] });
    expect(ordered.some((c) => c.id === 'farm')).toBe(false);
  });

  it('nothing can be built after the season ends, and the reason is said', () => {
    const cards = trayCards({ ...base, seasonActive: false });
    expect(cards.every((c) => c.why !== null)).toBe(true);
  });

  it('the wall needs the castle', () => {
    expect(trayCards({ ...base, wallsAllowed: false }).find((c) => c.id === 'wall')?.why).toBe(
      'ارفع القلعة الأول',
    );
  });

  it('every building has a one-line blurb and no dev words', () => {
    for (const line of Object.values(BLURBS)) {
      expect(line.length).toBeGreaterThan(8);
      expect(line).not.toMatch(/[A-Za-z_]/);
    }
  });
});

describe('coach marks', () => {
  it('walk a new player through ابني, the farm, the fertile ground and the check mark', () => {
    expect(coachStep({ active: true, trayOpen: false, ghost: null })).toBe('build');
    expect(coachStep({ active: true, trayOpen: true, ghost: null })).toBe('pick');
    expect(coachStep({ active: true, trayOpen: false, ghost: { type: 'farm', onDeposit: false } })).toBe(
      'place',
    );
    expect(coachStep({ active: true, trayOpen: false, ghost: { type: 'farm', onDeposit: true } })).toBe(
      'confirm',
    );
    expect(COACH_LINES.build).toBe('دوس ابني');
    expect(COACH_LINES.pick).toBe('اختار مزرعة');
    expect(COACH_LINES.place).toBe('حطها على الأرض الخصبة');
    expect(COACH_LINES.confirm).toBe('دوس ✓');
  });

  it('stay quiet when skipped or done, and when the player picks something else', () => {
    expect(coachStep({ active: false, trayOpen: false, ghost: null })).toBeNull();
    expect(
      coachStep({ active: true, trayOpen: false, ghost: { type: 'barracks', onDeposit: true } }),
    ).toBeNull();
  });
});
