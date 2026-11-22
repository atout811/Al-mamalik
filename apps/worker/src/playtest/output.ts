import {
  cairoDayKey,
  currentAmount,
  GAME_TIME_ZONE,
  isTruce,
  MS_PER_HOUR,
  RESOURCE_IDS,
  truceHoursBetween,
  type KingdomResources,
} from '@mamalik/shared';
import type { ClockView } from './clock.ts';

const cairo = new Intl.DateTimeFormat('en-GB', {
  timeZone: GAME_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export const date = (at: number | string | Date) => cairo.format(new Date(at));
export const id = (uuid: string) => uuid.slice(0, 8);
export const number = (n: number) => String(Math.round(n * 10) / 10);
export function eta(at: number | null, now: number): string {
  if (at === null) return 'waiting';
  const hours = Math.max(0, at - now) / MS_PER_HOUR;
  return `${date(at)} (${hours >= 1 ? `${number(hours)}h` : `${Math.ceil(hours * 60)}m`})`;
}
/** `eta`, plus how much of the wait is the night truce stopping armies (01:00 to 09:00 Cairo). */
export function armyEta(at: number | null, now: number): string {
  if (at === null) return 'waiting';
  const truce = truceHoursBetween(now, at);
  return `${eta(at, now)}${truce > 0.05 ? ` incl. ${number(truce)}h night truce` : ''}`;
}
/** Resource amounts per hour as `3 food, 1.5 gold`; zero entries are left out. */
export const perHour = (amounts: Readonly<Record<string, number>>) =>
  Object.entries(amounts)
    .filter(([, n]) => Math.abs(n) > 1e-9)
    .map(([name, n]) => `${number(n)} ${name}`)
    .join(', ') || 'nothing';
export const units = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([name, n]) => `${n} ${name}`)
    .join(', ') || 'empty';

export function resolveId(input: string, ids: readonly string[]): string {
  const matches = ids.filter((key) => key.startsWith(input));
  if (matches.length === 1 && matches[0]) return matches[0];
  if (matches.length > 1) throw new Error(`Ambiguous id ${input}. Use a longer prefix.`);
  if (/^[0-9a-f-]{36}$/i.test(input)) return input;
  throw new Error(`Unknown id ${input}`);
}

export function timeLine(clock: ClockView, season: { startsAt: number; endsAt: number }) {
  const from = Date.parse(cairoDayKey(season.startsAt));
  const today = Date.parse(cairoDayKey(clock.gameNow));
  const length = (Date.parse(cairoDayKey(season.endsAt)) - from) / (24 * MS_PER_HOUR) + 1;
  const day = Math.min(length, Math.max(1, (today - from) / (24 * MS_PER_HOUR) + 1));
  return `${date(clock.gameNow)} Cairo | ${clock.paused ? 'paused' : `${clock.speed}×`} | truce ${isTruce(clock.gameNow) ? 'yes' : 'no'} | day ${day}/${length}${clock.gameNow >= season.endsAt ? ' (ended)' : ''}`;
}

export function resourcesLine(resources: KingdomResources, now: number, detailed = false) {
  return RESOURCE_IDS.map((name) => {
    const value = resources[name];
    const amount = currentAmount(value, now);
    const capacity = amount > value.cap ? ` (cap ${number(value.cap)}, overflow)` : `/${number(value.cap)}`;
    return `${name} ${number(amount)}${detailed ? `${capacity} (${number(value.ratePerHour)}/h)` : ''}`;
  }).join(' | ');
}
