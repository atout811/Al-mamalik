import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CFG, withHorse, type Horse, type UnitType } from './config.ts';
import { FORMATIONS, parse } from './formations.ts';
import { cellDist, checkFormation, makeRng, mirror, simulate, type Fighter, type Log } from './sim.ts';

const W = FORMATIONS.wall!.f, B = FORMATIONS.bait!.f;
const rng = makeRng('tests');
const randomArmy = (): Fighter[] => {
  const cells = Array.from({ length: 28 }, (_, i) => ({ c: i % 7, r: 6 + Math.floor(i / 7) })).sort(() => rng() - 0.5);
  const t: UnitType[] = ['sanad', 'haddam', 'sakhr', 'barq', 'watar', 'shoela', 'balsam'];
  const army = cells.slice(0, 1 + Math.floor(rng() * 12)).map((c) => ({ ...c, type: t[Math.floor(rng() * t.length)]! }));
  // Ensure at least one damage dealer so pure-healer armies don't stall until timeout.
  if (army.every((u) => u.type === 'balsam')) army[0] = { ...army[0]!, type: 'sanad' };
  return army;
};
const HORSES: Horse[] = ['leap', 'flank', 'charge'];
const battles: Log[] = HORSES.flatMap((h) => Array.from({ length: 300 }, (_, i) => simulate(randomArmy(), randomArmy(), 'r' + i, withHorse(h))));

test('same input and seed give the same log; listing order does not matter', () => {
  const a = JSON.stringify(simulate(W, B, 'x'));
  assert.equal(JSON.stringify(simulate(W, B, 'x')), a);
  assert.equal(JSON.stringify(simulate([...W].reverse(), [...B].reverse(), 'x')), a);
  assert.notEqual(JSON.stringify(simulate(W, B, 'y')), a);
});

test('every preset is legal and bad formations are refused', () => {
  for (const f of Object.values(FORMATIONS)) { assert.equal(checkFormation(f.f), null); assert.equal(f.f.length, 12); }
  assert.equal(checkFormation([{ type: 'sanad', c: 0, r: 3 }]), 'zone');
  assert.equal(checkFormation([{ type: 'sanad', c: 0, r: 6 }, { type: 'barq', c: 0, r: 6 }]), 'overlap');
  assert.equal(checkFormation([]), 'count');
});

test('the two seats of the board are the same board', () => {
  for (let c = 0; c < 7; c++) for (let r = 0; r < 10; r++) for (let c2 = 0; c2 < 7; c2++)
    assert.equal(cellDist({ c, r }, { c: c2, r: 4 }), cellDist(mirror({ c, r }), mirror({ c: c2, r: 4 })));
});

test('mirror matches favour neither side', () => {
  for (const h of HORSES) for (const k of ['wall', 'bait', 'wings', 'storm', 'full', 'breakers']) {
    let w = 0;
    for (let i = 0; i < 1500; i++) w += +(simulate(FORMATIONS[k]!.f, FORMATIONS[k]!.f, 'mm' + i, withHorse(h)).winner === 'attacker');
    assert.ok(Math.abs(w / 1500 - 0.5) < 0.05, `${h} ${k} ${w / 1500}`);
  }
});

test('no two living fighters ever share a cell and walks are one cell long', () => {
  for (const l of battles) {
    const at = new Map<string, number>(); const pos = new Map<number, string>();
    const set = (id: number, c: number, r: number) => { const k = c + ',' + r; assert.ok(!at.has(k), 'shared cell'); const o = pos.get(id); if (o) at.delete(o); at.set(k, id); pos.set(id, k); };
    for (const u of l.units) set(u.id, u.c, u.r);
    for (const e of l.events) {
      if (e.k === 'move') assert.equal(cellDist(e.from, e.to), 1);
      if (e.k === 'push') assert.equal(cellDist(e.from, e.to), 1);
      if (e.k === 'move' || e.k === 'leap' || e.k === 'charge' || e.k === 'push') set(e.s, e.to.c, e.to.r);
      if (e.k === 'death') at.delete(pos.get(e.s)!);
    }
  }
});

test('nobody acts after death, and everybody dies from a blow landing at that moment', () => {
  for (const l of battles) {
    const dead = new Set<number>(); let hit: { t: number; target: number; hp: number }[] = [];
    for (const e of l.events) {
      if (e.k === 'hit') { hit.push(e); }
      if (e.k === 'death') { assert.ok(hit.some((h) => h.t === e.t && h.target === e.s && h.hp === 0)); dead.add(e.s); }
      if (['move', 'windup', 'arrow', 'flask', 'taunt', 'sweep', 'antidote', 'rear', 'leap', 'charge', 'aim', 'volley', 'cauldron'].includes(e.k)) assert.ok(!dead.has((e as { s: number }).s), e.k);
    }
  }
});

test('a walking fighter finishes its step before doing anything else', () => {
  for (const l of battles) {
    const busy = new Map<number, number>();
    for (const e of l.events) {
      if (e.k === 'move') { assert.ok(e.t >= (busy.get(e.s) ?? 0)); busy.set(e.s, e.t + e.ms); }
      if (e.k === 'windup' || e.k === 'taunt' || e.k === 'aim') assert.ok(e.t >= (busy.get(e.s) ?? 0));
    }
  }
});

test('battles end, and not by the clock', () => {
  assert.ok(battles.every((l) => l.ms <= CFG.maxMs));
  assert.ok(battles.filter((l) => l.reason === 'timeout').length <= 9);
});

test('a spear beside the archer stops the leaping horse', () => {
  const horse = parse(['.......', '...B...', '.......', '.......']);
  const alone = simulate(horse, parse(['.......', '.......', '.......', '...W...']), 'g', withHorse('leap'));
  const guarded = simulate(horse, parse(['.......', '.......', '...K...', '...W...']), 'g', withHorse('leap'));
  assert.ok(alone.events.some((e) => e.k === 'hit' && e.hit === 'leap'));
  assert.ok(guarded.events.some((e) => e.k === 'stopped'));
  assert.ok(!guarded.events.some((e) => e.k === 'hit' && e.hit === 'leap'));
});

test('the riding horse never jumps: every ride step is one cell and a charge is at most three', () => {
  for (const l of battles.slice(300)) for (const e of l.events) {
    assert.notEqual(e.k, 'leap');
    if (e.k === 'charge') assert.ok(cellDist(e.from, e.to) >= 1 && cellDist(e.from, e.to) <= 3);
  }
});

test('a free spear posted on the flank stops the ride, the same spear on the far side does not', () => {
  const horse = parse(['.......', '......B', '.......', '.......']);
  // seen from the defender's own seat the horse comes down his left edge
  const near = parse(['.......', '.......', 'K......', '.W.....']), far = parse(['.......', '.......', '......K', '.W.....']);
  for (const h of ['flank', 'charge'] as Horse[]) {
    assert.ok(simulate(horse, near, 'q', withHorse(h)).events.some((e) => e.k === 'stopped'), h);
    assert.ok(!simulate(horse, far, 'q', withHorse(h)).events.some((e) => e.k === 'stopped' && e.t < 5000), h);
  }
});

test('a backed shield shoves a lone footman back; a footman with a comrade behind him holds', () => {
  const on = { ...CFG, push: { ...CFG.push, on: true } };
  const us = parse(['...S...', '..KK...', '.......', '.......']);
  const lone = parse(['...S...', '.......', '.......', '.......']), deep = parse(['...S...', '..KK...', '.......', '.......']);
  const pushes = (d: Fighter[]) => { const l = simulate(us, d, 'p', on); return l.events.filter((e) => e.k === 'push' && l.units[e.by]!.side === 'attacker' && e.t < 4000).length; };
  assert.ok(pushes(lone) > 0);
  assert.equal(pushes(deep), 0);
});

test('a skill is used only on a full charge, and calls and volleys never overlap another big moment', () => {
  for (const l of battles) {
    const full = l.units.map((u) => u.energy!); let free = 0;
    for (const e of l.events) {
      if (e.k === 'hit') { full[e.s] = e.es!; full[e.target] = e.et!; }
      if (e.k === 'heal' && e.es !== undefined) full[e.s] = e.es;
      const who = e.k === 'taunt' || e.k === 'aim' || e.k === 'antidote' || (e.k === 'windup' && (e.hit === 'brace' || e.hit === 'sweep')) ? e.s : -1;
      if (who >= 0) { assert.ok(full[who]! >= 99, `${e.k} at ${full[who]}`); full[who] = 0; }
      if (e.k === 'rear') full[e.s] = 0;
      if (e.k === 'stopped') full[e.by] = 0;
      if (e.k === 'taunt' || e.k === 'aim' || e.k === 'antidote' || (e.k === 'windup' && e.hit === 'sweep')) {
        assert.ok(e.t >= free, e.k);
        const dur = e.k === 'taunt' ? CFG.stage.tauntMs
          : e.k === 'antidote' ? CFG.stage.antidoteMs
          : e.k === 'windup' ? CFG.stage.sweepMs
          : l.units[e.s]!.type === 'shoela' ? CFG.shoela.aimMs + CFG.shoela.fallMs : CFG.volley.aimMs + CFG.volley.fallMs;
        free = e.t + dur;
      }
    }
  }
});

test('Haddam breaks shield walls with sweep and armor shred', () => {
  const axes = parse(['..HHH..', '.......', '.......', '.......']);
  const shields = parse(['..SSS..', '.......', '.......', '.......']);
  const l = simulate(axes, shields, 'haddam-1');
  assert.ok(l.events.some((e) => e.k === 'sweep'));
  assert.ok(l.events.some((e) => e.k === 'hit' && e.hit === 'sweep'));
  let wins = 0;
  for (let i = 0; i < 40; i++) wins += +(simulate(axes, shields, 'h' + i).winner === 'attacker');
  assert.ok(wins > 24, `expected Haddam to beat Sanad, got ${wins}/40`);
});

test('Shoela splashes flasks and ignites clumps with cauldron burn', () => {
  const fire = parse(['..SS...', '.......', '..FF...', '.......']);
  const clump = parse(['..SSS..', '..KK...', '.......', '.......']);
  const l = simulate(fire, clump, 'shoela-1');
  assert.ok(l.events.some((e) => e.k === 'flask'));
  assert.ok(l.events.some((e) => e.k === 'cauldron'));
  assert.ok(l.events.some((e) => e.k === 'hit' && e.hit === 'burn'));
});

test('Balsam heals injured allies and casts antidote shield', () => {
  const withHeal = parse(['..SS...', '.......', '..MM...', '.......']);
  const foes = parse(['..SS...', '..KK...', '.......', '.......']);
  const l = simulate(withHeal, foes, 'balsam-1');
  assert.ok(l.events.some((e) => e.k === 'heal' && e.kind === 'heal' && e.amount > 0));
  assert.ok(l.events.some((e) => e.k === 'antidote'));
});
