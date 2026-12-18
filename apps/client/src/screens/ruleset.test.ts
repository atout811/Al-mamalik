import { afterEach, describe, expect, it, vi } from 'vitest';
import { rulesetOf, rulesetPatch, RULESET_LABEL } from './ruleset.ts';
import { isCombatV5, rosterUnits, setCombatV5 } from '../rules.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  setCombatV5(false);
});

describe('lobby ruleset choice', () => {
  it('reads the season flags, newest first', () => {
    expect(rulesetOf(null)).toBe('default');
    expect(rulesetOf({ combatV2: true })).toBe('v2');
    expect(rulesetOf({ combatV3: true })).toBe('v3');
    expect(rulesetOf({ combatV4: true })).toBe('v4');
    expect(rulesetOf({ combatV5: true })).toBe('v5');
    expect(rulesetOf({ combatV6: true })).toBe('v6');
    expect(rulesetOf({ combatV5: true, combatV6: true })).toBe('v6');
  });

  it('each choice turns every other ruleset off', () => {
    expect(rulesetPatch('v5')).toEqual({
      combatV2: false,
      combatV3: false,
      combatV4: false,
      combatV5: true,
      combatV6: false,
    });
    expect(rulesetPatch('v6')).toMatchObject({ combatV5: false, combatV6: true });
    expect(rulesetPatch('v4')).toEqual({
      combatV2: false,
      combatV3: false,
      combatV4: true,
      combatV5: false,
      combatV6: false,
    });
    expect(rulesetPatch('default')).toEqual({
      combatV2: false,
      combatV3: false,
      combatV4: false,
      combatV5: false,
      combatV6: false,
    });
    expect(RULESET_LABEL.v5).toContain('V5');
  });

  it('choosing V5 POSTs combatV5: true to the room settings', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ room: { id: 'r1' } }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { origin: 'http://localhost', search: '' } });
    const { v5api } = await import('../formation/v5api.ts');
    await v5api.roomSettings('r1', rulesetPatch('v5'));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/rooms/r1/settings');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({
      combatV5: true,
      combatV2: false,
      combatV3: false,
    });
  });

  it('a V5 season fields all seven units', () => {
    setCombatV5(true);
    expect(isCombatV5()).toBe(true);
    expect(rosterUnits()).toContain('cavalry');
    expect(rosterUnits()).toContain('catapult');
  });
});

describe('V5 formation requests', () => {
  it('save sends exactly the strict V5 body to the region formation route', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ formation: {} }) }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { origin: 'http://localhost', search: '' } });
    const { v5api } = await import('../formation/v5api.ts');
    const { defenceBody } = await import('../formation/draftV5.ts');
    const body = defenceBody({
      cells: [{ unit: 'spearman', size: 12, x: 18, y: 8 }],
      fortPieces: [{ piece: 'wall', x: 18, y: 12 }],
    });
    await v5api.saveFormation('r1', 'reg1', body);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/rooms/r1/regions/reg1/formation');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({
      cells: [{ unit: 'spearman', size: 12, x: 18, y: 8 }],
      fortPieces: [{ piece: 'wall', x: 18, y: 12 }],
    });
  });

  it('a refusal surfaces the server code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: 'formation_bad_cell' }) })),
    );
    vi.stubGlobal('window', { location: { origin: 'http://localhost', search: '' } });
    const { v5api } = await import('../formation/v5api.ts');
    await expect(v5api.regionArena('r1', 'reg1')).rejects.toMatchObject({
      status: 409,
      code: 'formation_bad_cell',
    });
  });
});
