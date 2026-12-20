import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeProgress, edgeProgress, hexBoot, impactWeight } from './motion.ts';

test('movement stays on a logged edge and arrives at its exact destination', () => {
  for (const start of [true, false]) for (const end of [true, false]) {
    const walk = (p: number) => edgeProgress(p, start, end);
    for (const progress of [walk, chargeProgress]) {
      assert.equal(progress(0), 0);
      assert.ok(Math.abs(progress(1) - 1) < 1e-10);
      for (let i = 1; i <= 100; i++) assert.ok(progress(i / 100) > progress((i - 1) / 100));
    }
  }
});

test('each supporting boot keeps the same ground point on horizontal and diagonal steps', () => {
  for (const [dx, dy] of [[48, 0], [-48, 0], [24, 54], [-24, 54], [24, -54], [-24, -54]] as const) {
    for (const middle of [false, true]) {
      let checked = 0;
      for (let i = 0; i <= 100; i++) {
        const q = i / 100;
        const boot = hexBoot(q, middle);
        assert.ok(Math.abs(boot.offset) < 0.25);
        if (boot.lift > 1e-9) continue;
        checked++;
        const anchor = middle && q > 0 && q < 1 ? 0.5 : Math.round(q);
        assert.ok(Math.hypot(dx * (q + boot.offset - anchor), dy * (q + boot.offset - anchor)) < 1e-8);
      }
      assert.ok(checked >= 40);
    }
  }
});

test('a horse accelerates through a charge and settles after a stop without residual tilt', () => {
  assert.ok(chargeProgress(0.25) < 1 - chargeProgress(0.75));
  assert.equal(impactWeight(-10, 105, 440), 0);
  assert.equal(impactWeight(105, 105, 440), 1);
  assert.equal(impactWeight(440, 105, 440), 0);
  assert.equal(impactWeight(560, 105, 440), 0);
});
