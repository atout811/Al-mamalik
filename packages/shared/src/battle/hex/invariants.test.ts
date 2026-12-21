import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_HEX } from '../../config/battleSimHex.ts';
import { LOADOUT_V12 } from '../../config/loadoutV12.ts';
import { hexCellToOwnFrame, simulateCombatHex } from './sim.ts';
import type { CombatV6Fighter, HexEvent } from './types.ts';

function fighter(type: CombatV6Fighter['type'], c: number, r: number, level = 2): CombatV6Fighter {
  const pos = hexCellToOwnFrame(c, r);
  return { type, level, x: pos.x, y: pos.y };
}

describe('Hex Combat TLA+ Invariant Verification', () => {
  it('quicksand_sigil actually roots the triggered attacker for the full rootMs (freeAt not overwritten)', () => {
    // Attacker shieldbearer steps forward onto (3,5) where quicksand_sigil sits.
    const atk = [fighter('shieldbearer', 3, 6)];
    const def = [fighter('hakim', 3, 9)];
    const { log } = simulateCombatHex(
      { attacker: atk, defender: def, terrain: 'plain', seed: 'tla-quicksand-root' },
      undefined,
      { defenderTrap: { id: 'quicksand_sigil', c: 3, r: 5 } },
    );

    const trapEv = log.events.find((e) => e.k === 'trap' && e.id === 'quicksand_sigil');
    expect(trapEv).toBeDefined();
    if (!trapEv || trapEv.k !== 'trap') return;

    const stunEv = log.events.find((e) => e.k === 'stun' && e.s === trapEv.target && e.t === trapEv.t);
    expect(stunEv).toBeDefined();
    if (!stunEv || stunEv.k !== 'stun') return;
    expect(stunEv.ms).toBe(LOADOUT_V12.traps.quicksand_sigil.rootMs);

    // The rooted unit MUST NOT start a new move/windup/skill before trapEv.t + stunEv.ms!
    const nextAction = log.events.find(
      (e) =>
        e.t > trapEv.t &&
        's' in e &&
        e.s === trapEv.target &&
        (e.k === 'move' || e.k === 'windup' || e.k === 'taunt' || e.k === 'rear' || e.k === 'charge'),
    );
    if (nextAction) {
      expect(nextAction.t).toBeGreaterThanOrEqual(trapEv.t + stunEv.ms);
    }
  });

  it('quicksand_sigil breaks a cavalry charge (no charge hit while rooted)', () => {
    // Cavalry at (3,6) charges toward hakim at (3,9), landing adjacent to quicksand_sigil at (3,5) or (3,6)
    const atk = [fighter('cavalry', 3, 7)];
    const def = [fighter('hakim', 3, 7)];
    // Mirror of defender (3,7) is (3,2); attacker (3,7) is at (3,7) -> rides up and charges into (3,3).
    // Place quicksand_sigil at (3,3) so the cavalry lands right on it during charge!
    let sawTrapOnCharge = false;
    for (let i = 0; i < 15; i++) {
      const { log } = simulateCombatHex(
        { attacker: atk, defender: def, terrain: 'plain', seed: `tla-qcharge-${i}` },
        undefined,
        { defenderTrap: { id: 'quicksand_sigil', c: 3, r: 3 } },
      );
      const trapEv = log.events.find((e) => e.k === 'trap' && e.id === 'quicksand_sigil');
      const chargeEv = log.events.find((e) => e.k === 'charge');
      if (trapEv && chargeEv && trapEv.t === chargeEv.t) {
        sawTrapOnCharge = true;
        // Must NOT land a charge hit after triggering quicksand!
        const chargeHit = log.events.find((e) => e.k === 'hit' && e.hit === 'charge' && e.t >= trapEv.t);
        expect(chargeHit).toBeUndefined();
      }
    }
    expect(sawTrapOnCharge).toBe(true);
  });

  it('mirror_ward reflects shooter damage (not 0 when hitting a hakim)', () => {
    // Attacker archer shoots defender hakim (hakim has atk: 0).
    const atk = [fighter('archer', 3, 6)];
    const def = [fighter('hakim', 3, 7)];
    const { log } = simulateCombatHex(
      { attacker: atk, defender: def, terrain: 'plain', seed: 'tla-mirror-hakim' },
      undefined,
      { defenderTrap: { id: 'mirror_ward', c: 3, r: 5 } },
    );

    const trapEv = log.events.find((e) => e.k === 'trap' && e.id === 'mirror_ward');
    expect(trapEv).toBeDefined();
    if (!trapEv || trapEv.k !== 'trap') return;

    const reflectedHit = log.events.find(
      (e) => e.k === 'hit' && e.t === trapEv.t && e.target === trapEv.target,
    );
    expect(reflectedHit).toBeDefined();
    if (!reflectedHit || reflectedHit.k !== 'hit') return;
    // Archer atk is 196 * 0.65 ≈ 127 (must be > 80, NOT 0!)
    expect(reflectedHit.dmg).toBeGreaterThan(80);
  });

  it('oil_rune credits burn damage to defender totalDamage, not attacker, and does not self-kill', () => {
    // Attacker shieldbearer meets defender shieldbearer right at (3,5) so it stays in the oil puddle.
    // Defender has atk=0 (hakim at (3,5) mirrored -> (3,4) in front) so all defender damage comes from oil_rune!
    const atk = [fighter('shieldbearer', 3, 6)];
    const def = [fighter('hakim', 3, 6)];
    const { log, result } = simulateCombatHex(
      { attacker: atk, defender: def, terrain: 'plain', seed: 'tla-oil-credit' },
      undefined,
      { defenderTrap: { id: 'oil_rune', c: 3, r: 5 } },
    );

    const trapEv = log.events.find((e) => e.k === 'trap' && e.id === 'oil_rune');
    expect(trapEv).toBeDefined();
    const burnHits = log.events.filter(
      (e): e is Extract<HexEvent, { k: 'hit' }> => e.k === 'hit' && e.hit === 'burn',
    );
    expect(burnHits.length).toBeGreaterThan(0);
    // Hakim has atk=0, so ALL defender totalDamage comes from oil_rune burn ticks!
    expect(result.totalDamage.defender).toBeGreaterThan(0);
    // Burn hit source must be a defender unit, not the attacker victim itself
    const atkIds = new Set(log.units.filter((u) => u.side === 'attacker').map((u) => u.id));
    for (const h of burnHits) {
      expect(atkIds.has(h.s)).toBe(false);
    }
  });

  it('ember_banner boosts ALL targets of an AoE sweep cast, not just the first target', () => {
    // 1 attacker swordsman vs 2 adjacent defender shieldbearers, compare with vs without ember_banner
    const atk = [fighter('swordsman', 3, 6)];
    const def = [fighter('shieldbearer', 3, 6), fighter('shieldbearer', 2, 6)];
    const noVarianceCfg = { ...BATTLE_SIM_HEX, variance: 0 };
    const base = simulateCombatHex(
      { attacker: atk, defender: def, terrain: 'plain', seed: 'tla-ember-aoe' },
      noVarianceCfg,
    );
    const ember = simulateCombatHex(
      { attacker: atk, defender: def, terrain: 'plain', seed: 'tla-ember-aoe' },
      noVarianceCfg,
      { attackerRelic: 'ember_banner' },
    );
    const firstSweep = ember.log.events.find((e) => e.k === 'sweep');
    expect(firstSweep).toBeDefined();
    if (!firstSweep || firstSweep.k !== 'sweep') return;
    const baseHits = base.log.events.filter(
      (e): e is Extract<HexEvent, { k: 'hit' }> => e.k === 'hit' && e.hit === 'sweep' && e.t === firstSweep.t,
    );
    const emberHits = ember.log.events.filter(
      (e): e is Extract<HexEvent, { k: 'hit' }> => e.k === 'hit' && e.hit === 'sweep' && e.t === firstSweep.t,
    );
    if (baseHits.length >= 2 && emberHits.length >= 2) {
      // Every target hit by the first sweep should get the 1.2x ember boost
      for (let i = 0; i < Math.min(baseHits.length, emberHits.length); i++) {
        expect((emberHits[i] as (typeof emberHits)[number]).dmg).toBeGreaterThan(
          (baseHits[i] as (typeof baseHits)[number]).dmg,
        );
      }
    }
  });

  it('never shoves a unit that dies in the exact same tick (no zombie shove)', () => {
    // Run 40 full 12v12 battles and verify no unit receives a push and death at the same timestamp
    const full = [
      fighter('shieldbearer', 1, 6),
      fighter('shieldbearer', 3, 6),
      fighter('shieldbearer', 5, 6),
      fighter('swordsman', 2, 6),
      fighter('swordsman', 4, 6),
      fighter('halberdier', 2, 7),
      fighter('halberdier', 4, 7),
      fighter('cavalry', 0, 7),
      fighter('cavalry', 6, 7),
      fighter('archer', 1, 8),
      fighter('archer', 5, 8),
      fighter('sapper', 3, 8),
    ];
    for (let i = 0; i < 40; i++) {
      const { log } = simulateCombatHex({
        attacker: full,
        defender: full,
        terrain: 'plain',
        seed: `tla-zpush-${i}`,
      });
      const pushes = log.events.filter((e): e is Extract<HexEvent, { k: 'push' }> => e.k === 'push');
      for (const p of pushes) {
        const sameTickDeath = log.events.find((e) => e.k === 'death' && e.s === p.s && e.t === p.t);
        expect(
          sameTickDeath,
          `seed tla-zpush-${i}: unit ${p.s} pushed and killed at t=${p.t}`,
        ).toBeUndefined();
      }
    }
  });
});
