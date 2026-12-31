import { describe, expect, it } from 'vitest';
import {
  boxBandits,
  canUseSquad,
  chiefOf,
  drainEvents,
  holdGate,
  inBox,
  isGateBroken,
  newRaid,
  outcome,
  PICKS,
  RAID,
  seeded,
  SQUADS,
  stepRaid,
  fireSquad,
  type Raid,
  type Rng,
  type Squad,
} from './raid.ts';

interface Bot {
  act(r: Raid, rng: Rng): void;
}

/** Pick the best ready squad for what is currently in the kill box. */
function smartSquad(r: Raid, minPack: number): Squad | null {
  const inside = boxBandits(r);
  const chief = chiefOf(r);
  const chiefIn = !!chief && inBox(chief);
  const riderCharging = r.bandits.some(
    (b) =>
      b.kind === 'rider' && (b.state === 'charging' || b.state === 'charge_warn') && b.y < RAID.road.gate,
  );

  // Urgent Sakhr spear hedge against a charging rider.
  if (riderCharging && canUseSquad(r, 'sakhr') && r.now >= r.spearsUntil) return 'sakhr';
  // Urgent repair/heal if low.
  if (canUseSquad(r, 'sanad') && (r.gateHp < r.gateMaxHp * 0.55 || isGateBroken(r) || inside.length >= 3))
    return 'sanad';
  if (canUseSquad(r, 'balsam') && (r.men < r.maxMen * 0.72 || r.gateHp < r.gateMaxHp * 0.6)) return 'balsam';

  const danger = inside.some((b) => b.y > 0.62);
  const exposed = inside.some((b) => r.now < b.exposedUntil);
  if (!chiefIn && !danger && !exposed && inside.length < minPack) return null;

  const order: Squad[] = chiefIn
    ? ['haddam', 'shoela', 'watar', 'barq', 'sakhr', 'sanad', 'balsam']
    : ['shoela', 'barq', 'haddam', 'watar', 'sakhr', 'sanad', 'balsam'];
  return order.find((s) => canUseSquad(r, s)) ?? null;
}

/** Skilled human: opens for axemen and Chief lure, slams for riders and trapped packs, strikes cleanly. */
function makePlayer(opts: {
  /** Probability of reacting right to an axeman windup. */
  dodgeAxe: number;
  /** Probability of shutting in time for a charging rider. */
  blockRider: number;
  /** Probability of opening to lure the Chief and shutting behind him. */
  lureChief: number;
  /** Decision reaction interval in ms. */
  thinkMs: number;
  /** Minimum pack size before opening/firing. */
  pack: number;
  /** Probability of firing a squad on the wrong beat (wasted on empty box). */
  wasteChance?: number;
}): Bot {
  let nextThink = 0;
  let commitAxeId = -1;
  let dodgeThisAxe = false;
  let commitRiderId = -1;
  let blockThisRider = false;
  return {
    act(r, rng) {
      if (r.now < nextThink) return;
      nextThink = r.now + opts.thinkMs;

      // 1. Axeman or Chief break-out windup?
      const axe = r.bandits.find((b) => b.state === 'windup' || b.state === 'chief_break');
      if (axe) {
        if (axe.id !== commitAxeId) {
          commitAxeId = axe.id;
          dodgeThisAxe = rng() < opts.dodgeAxe;
        }
        if (dodgeThisAxe && axe.until - r.now <= 320) {
          holdGate(r, false);
          return;
        }
      }

      // 2. Charging rider approaching the gate?
      const rider = r.bandits.find(
        (b) => b.kind === 'rider' && b.state === 'charging' && b.y < RAID.road.gate && b.y > 0.04,
      );
      if (rider) {
        if (rider.id !== commitRiderId) {
          commitRiderId = rider.id;
          blockThisRider = rng() < opts.blockRider;
        }
        if (blockThisRider) {
          // Good hands open early then slam inside the 680ms window for a Perfect Slam!
          if (rider.y < 0.16 && opts.dodgeAxe > 0.8) holdGate(r, false);
          else holdGate(r, true);
          const s = smartSquad(r, opts.pack);
          if (s) fireSquad(r, s);
          return;
        }
      }

      // 3. Chief logic: lure him when stalking, slam shut once inside!
      const chief = chiefOf(r);
      const inside = boxBandits(r);
      if (chief) {
        if (inBox(chief)) {
          if (rng() < opts.lureChief) holdGate(r, true);
          const s = smartSquad(r, 1);
          if (s) fireSquad(r, s);
          return;
        }
        if (chief.state === 'chief_charge' || chief.state === 'chief_warn') {
          // Wait for him to cross into the kill box!
          holdGate(r, false);
          return;
        }
        if (chief.state === 'stalk' && inside.length <= 2 && rng() < opts.lureChief) {
          holdGate(r, false);
          return;
        }
      }

      // 4. Normal gate flow: let a pack in when ready to strike, shut once enough are inside.
      const waiting = r.bandits.filter((b) => b.y < RAID.road.gate && b.kind !== 'chief').length;
      const anyAttackReady = r.picked.some((s) => s !== 'balsam' && canUseSquad(r, s));
      if (inside.length >= opts.pack || (inside.length >= 1 && !anyAttackReady)) {
        holdGate(r, true);
      } else if (waiting > 0 && inside.length < opts.pack && anyAttackReady) {
        holdGate(r, false);
      } else {
        holdGate(r, true);
      }

      // Occasional misplay: firing into an empty box.
      if (opts.wasteChance && inside.length === 0 && rng() < opts.wasteChance) {
        const s = r.picked.find((q) => canUseSquad(r, q));
        if (s) fireSquad(r, s);
        return;
      }

      const s = smartSquad(r, opts.pack);
      if (s) fireSquad(r, s);
    },
  };
}

function makeBots(): Record<string, () => Bot> {
  return {
    good: () => makePlayer({ dodgeAxe: 0.94, blockRider: 0.95, lureChief: 0.96, thinkMs: 90, pack: 3 }),
    average: () =>
      makePlayer({
        dodgeAxe: 0.52,
        blockRider: 0.62,
        lureChief: 0.58,
        thinkMs: 280,
        pack: 2,
        wasteChance: 0.12,
      }),
    masher: () => {
      let next = 0;
      return {
        act(r, rng) {
          if (r.now < next) return;
          next = r.now + 130 + rng() * 140;
          holdGate(r, rng() < 0.5);
          const pick = r.picked[Math.floor(rng() * r.picked.length)] as Squad;
          fireSquad(r, pick);
        },
      };
    },
    'never-opens': () => {
      let next = 0;
      return {
        act(r) {
          holdGate(r, true);
          if (r.now < next) return;
          next = r.now + 400;
          const s = smartSquad(r, 1);
          if (s) fireSquad(r, s);
        },
      };
    },
    'always-open': () => {
      let next = 0;
      return {
        act(r) {
          holdGate(r, false);
          if (r.now < next) return;
          next = r.now + 400;
          const s = smartSquad(r, 1);
          if (s) fireSquad(r, s);
        },
      };
    },
  };
}

function simulate(botFactory: () => Bot, seed: number, picked?: readonly Squad[]) {
  const rng = seeded(seed);
  const botRng = seeded(seed * 7919 + 17);
  const r = newRaid(picked, rng);
  const bot = botFactory();
  const dt = 40;
  while (!outcome(r) && r.now < 120000) {
    bot.act(r, botRng);
    stepRaid(r, dt, rng);
    drainEvents(r);
  }
  return {
    won: outcome(r) === 'won',
    secs: r.now / 1000,
    men: r.men,
    gateHp: Math.round(r.gateHp),
    traps: r.stats.chiefTraps,
    dodges: r.stats.axeDodges,
  };
}

describe('the bandit raid', () => {
  const factories = makeBots();
  const table = Object.fromEntries(
    Object.entries(factories).map(([name, factory]) => {
      const runs = Array.from({ length: 120 }, (_, i) => simulate(factory, i + 1));
      const mean = (f: (x: (typeof runs)[number]) => number) =>
        runs.reduce((n, x) => n + f(x), 0) / runs.length;
      return [
        name,
        {
          won: Number(mean((x) => (x.won ? 1 : 0)).toFixed(3)),
          secs: Number(mean((x) => x.secs).toFixed(1)),
          men: Number(mean((x) => x.men).toFixed(1)),
          traps: Number(mean((x) => x.traps).toFixed(2)),
          dodges: Number(mean((x) => x.dodges).toFixed(2)),
        },
      ];
    }),
  );

  it('rewards reading the gate, and beats masher, never-opens, and always-open', () => {
    if (process.env.SHOW) console.table(table);
    expect(table.good?.won).toBeGreaterThan(0.88);
    expect(table.average?.won).toBeGreaterThanOrEqual(0.4);
    expect(table.average?.won).toBeLessThanOrEqual(0.65);
    expect(table.masher?.won).toBeLessThan(0.12);
    expect(table['never-opens']?.won).toBeLessThan(0.05);
    expect(table['always-open']?.won).toBeLessThan(0.05);
    // Good runs finish around one minute.
    expect(table.good?.secs).toBeGreaterThan(36);
    expect(table.good?.secs).toBeLessThan(72);
  });

  it('lets a good hand win across nearly all 35 squad trios', () => {
    const trios = SQUADS.flatMap((a, i) =>
      SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
    );
    expect(trios.length).toBe(35);
    const byTrio = trios.map((picked) => {
      const goodRuns = Array.from({ length: 24 }, (_, i) =>
        simulate(factories.good as () => Bot, i + 1, picked),
      );
      const avgRuns = Array.from({ length: 24 }, (_, i) =>
        simulate(factories.average as () => Bot, i + 1, picked),
      );
      return {
        picked: picked.join(' '),
        good: goodRuns.filter((x) => x.won).length / goodRuns.length,
        avg: avgRuns.filter((x) => x.won).length / avgRuns.length,
      };
    });
    if (process.env.SHOW) console.table(byTrio);
    const strongTrios = byTrio.filter((t) => t.good >= 0.75).length;
    expect(strongTrios).toBeGreaterThanOrEqual(30);
    // Every single squad belongs to strong winning trios.
    for (const s of SQUADS) {
      const best = Math.max(...byTrio.filter((t) => t.picked.includes(s)).map((t) => t.good));
      expect(best, s).toBeGreaterThan(0.85);
    }
  });

  it('lets an axeman whiff when the gate lifts, and breaks the gate if held', () => {
    const rng = seeded(7);
    const r = newRaid(['sanad', 'shoela', 'watar'], rng);
    r.queue.length = 0;
    r.queue.push({ at: 0, kind: 'axeman' });
    // Hold closed until windup begins, then lift right before it lands.
    let dodged = false;
    for (let i = 0; i < 160; i++) {
      const axe = r.bandits.find((b) => b.kind === 'axeman');
      if (axe?.state === 'windup' && axe.until - r.now <= 160) holdGate(r, false);
      stepRaid(r, 40, rng);
      if (drainEvents(r).some((e) => e.kind === 'axe_whiff')) {
        dodged = true;
        break;
      }
    }
    expect(dodged).toBe(true);
    expect(r.gateHp).toBe(r.gateMaxHp);
  });

  it('impales charging riders on Sakhr spears', () => {
    const rng = seeded(9);
    const r = newRaid(['sakhr', 'shoela', 'watar'], rng);
    r.queue.length = 0;
    r.queue.push({ at: 0, kind: 'rider' });
    let impaled = false;
    for (let i = 0; i < 100; i++) {
      const rider = r.bandits.find((b) => b.kind === 'rider');
      if (rider?.state === 'charging') fireSquad(r, 'sakhr');
      stepRaid(r, 40, rng);
      if (drainEvents(r).some((e) => e.kind === 'rider_impale')) {
        impaled = true;
        break;
      }
    }
    expect(impaled).toBe(true);
  });

  it('lures and traps the Chief only when the gate opens and then shuts behind him', () => {
    const rng = seeded(11);
    const r = newRaid(['sanad', 'haddam', 'watar'], rng);
    r.queue.length = 0;
    r.now = RAID.chief.arriveAt;
    stepRaid(r, 40, rng);
    const chief = chiefOf(r);
    expect(chief).toBeDefined();
    // Keeping the gate shut keeps him outside.
    for (let i = 0; i < 50; i++) stepRaid(r, 40, rng);
    expect(chief?.state).toBe('stalk');
    // Opening the gate lures him in; shutting behind him traps him.
    holdGate(r, false);
    let trapped = false;
    for (let i = 0; i < 120; i++) {
      if (chief && inBox(chief) && chief.y >= RAID.road.gate + 0.05) holdGate(r, true);
      stepRaid(r, 40, rng);
      if (drainEvents(r).some((e) => e.kind === 'chief_trapped')) {
        trapped = true;
        break;
      }
    }
    expect(trapped).toBe(true);
    expect(chief?.trapped).toBe(true);
  });

  it('is deterministic with the same seed and always keeps 3 picked squads', () => {
    const a = simulate(factories.good as () => Bot, 42);
    const b = simulate(factories.good as () => Bot, 42);
    expect(a).toEqual(b);
    expect(newRaid(['watar'], seeded(1)).picked.length).toBe(PICKS);
  });
});
