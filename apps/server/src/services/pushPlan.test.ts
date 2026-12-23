import { describe, expect, it } from 'vitest';
import type { PushKind } from '@mamalik/shared';
import { battlesText, planPushes, type PushContext, type WaitingPush } from './pushPlan.ts';

const MIN = 60_000;
/** 14:00 and 03:00 in Cairo (UTC+2 in winter). */
const DAY = Date.UTC(2026, 11, 23, 12);
const NIGHT = Date.UTC(2026, 11, 23, 1);
let next = 0;
const row = (kind: PushKind, extra: Partial<WaitingPush> = {}): WaitingPush => ({
  id: String((next += 1)),
  kind,
  title: kind,
  body: 'b',
  url: '/x',
  data: {},
  expiresAt: null,
  ...extra,
});
const ctx = (extra: Partial<PushContext> = {}): PushContext => ({
  now: DAY,
  level: 'important',
  lastSent: {},
  unseenBattles: [],
  busyKingdoms: new Set(),
  ...extra,
});
const titles = (rows: WaitingPush[], c: PushContext) => planPushes(rows, c).send.map((s) => s.title);

describe('planPushes', () => {
  it('leaves single builds, trainings and army returns to players who asked for everything', () => {
    const rows = [row('build'), row('training'), row('army'), row('idle')];
    const calm = planPushes(rows, ctx());
    expect(calm.send.map((s) => s.title)).toEqual(['idle']);
    expect(calm.skip.map((s) => s.reason)).toEqual(['level', 'level', 'level']);
    expect(titles(rows, ctx({ level: 'all' }))).toEqual(['build', 'training', 'army']);
  });

  it('sends only attacks at night and keeps the rest for the morning', () => {
    const rows = [row('attack'), row('betrayal'), row('battle'), row('journal')];
    const night = planPushes(rows, ctx({ now: NIGHT }));
    expect(night.send.map((s) => s.title)).toEqual(['attack']);
    expect(night.skip).toEqual([]);
    // 08:59 still waits, 09:00 does not.
    expect(titles(rows.slice(1), ctx({ now: Date.UTC(2026, 11, 23, 6, 59) }))).toEqual([]);
    expect(titles(rows.slice(1), ctx({ now: Date.UTC(2026, 11, 23, 7) }))).toHaveLength(3);
  });

  it('never groups attacks', () => {
    expect(titles([row('attack'), row('attack')], ctx({ lastSent: { attack: DAY - 1 } }))).toHaveLength(2);
  });

  it('sums battle results, with those already notified and not seen yet', () => {
    const one = planPushes([row('battle', { data: { won: true } })], ctx()).send[0];
    expect(one).toMatchObject({ title: 'battle', url: '/x', tag: 'battle' });
    const rows = [row('battle', { data: { won: true } }), row('battle', { data: { won: false } })];
    const many = planPushes(rows, ctx({ unseenBattles: [true] })).send;
    expect(many).toHaveLength(1);
    expect(many[0]).toMatchObject({ title: '3 معارك خلصت', body: 'كسبت 2 وخسرت 1', url: '/' });
    expect(many[0]?.ids).toEqual(rows.map((r) => r.id));
    expect(battlesText([true, true])).toEqual({ title: 'معركتين خلصوا', body: 'كسبتهم كلهم' });
    expect(battlesText(Array<boolean>(11).fill(false))).toEqual({
      title: '11 معركة خلصت',
      body: 'خسرتهم كلهم',
    });
  });

  it('waits between two of the same grouped kind', () => {
    const at = (kind: PushKind, ago: number) => titles([row(kind)], ctx({ lastSent: { [kind]: DAY - ago } }));
    expect(at('battle', 29 * MIN)).toEqual([]);
    expect(at('battle', 30 * MIN)).toEqual(['battle']);
    expect(at('idle', 179 * MIN)).toEqual([]);
    expect(at('idle', 180 * MIN)).toEqual(['idle']);
    const hungry = [row('hunger', { data: { lost: 2 } }), row('hunger', { data: { lost: 3 } })];
    expect(planPushes(hungry, ctx()).send.map((s) => s.body.slice(0, 6))).toEqual(['5 جندي']);
  });

  it('sends one journal per real Cairo day', () => {
    expect(titles([row('journal'), row('journal')], ctx())).toHaveLength(1);
    expect(titles([row('journal')], ctx({ lastSent: { journal: DAY - 4 * 60 * MIN } }))).toEqual([]);
    expect(titles([row('journal')], ctx({ lastSent: { journal: DAY - 15 * 60 * MIN } }))).toHaveLength(1);
  });

  it('drops what is out of date', () => {
    const rows = [row('allyAttack', { expiresAt: DAY }), row('idle', { data: { kingdomId: 'k' } })];
    const plan = planPushes(rows, ctx({ busyKingdoms: new Set(['k']) }));
    expect(plan.send).toEqual([]);
    expect(plan.skip.map((s) => s.reason)).toEqual(['expired', 'not_idle']);
  });
});
