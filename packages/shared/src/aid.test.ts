import { expect, it } from 'vitest';
import { DispatchAidCommand, RequestAidCommand } from './aid.ts';

const force = { targetRegionId: 'dbebc001-316b-4218-87ac-d1d668ce109a', unit: 'spearman', count: 30 };
const allyId = 'af84fe4e-8b85-4421-bec2-dc8255f2bf22';
const dispatch = { ...force, fromRegionId: allyId, slot: 14 };

it('allows a full contingent in the final slot and requests without a deployment', () => {
  expect(DispatchAidCommand.parse(dispatch)).toEqual(dispatch);
  expect(RequestAidCommand.parse({ ...force, allyId })).toEqual({ ...force, allyId });
  expect(DispatchAidCommand.safeParse({ ...dispatch, slot: 0 }).success).toBe(true);
});

it.each([
  { count: 0 },
  { count: 31 },
  { count: 1.5 },
  { unit: 'guard' },
  { senderId: allyId },
  { clashAt: 1 },
])('rejects invalid or server-owned fields %o', (change) => {
  expect(RequestAidCommand.safeParse({ ...force, allyId, ...change }).success).toBe(false);
  expect(DispatchAidCommand.safeParse({ ...dispatch, ...change }).success).toBe(false);
});
it.each([-1, 15, 0.5])('rejects invalid slot %s', (slot) => {
  expect(DispatchAidCommand.safeParse({ ...dispatch, slot }).success).toBe(false);
});
