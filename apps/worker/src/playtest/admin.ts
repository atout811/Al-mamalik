import { client } from './http.ts';
import { date, resourcesLine, timeLine } from './output.ts';
import type { Snapshot } from './routes.ts';

async function main() {
  if (process.argv[2] !== 'snapshot') throw new Error('Usage: pnpm -s playtest:admin snapshot');
  const { clock, season, kingdoms, battleCount, battles, events } = await client()<Snapshot>('/dev/snapshot');
  console.log(`Season ${season.id} | ${timeLine(clock, season)} | ends ${date(season.endsAt)}`);
  for (const k of kingdoms) {
    console.log(
      `#${k.rank} ${k.name} ${k.score}pts | ${k.regions.length} regions: ${k.regions.join(', ')} | armies: ${k.armySizes.join('+') || 'none'}`,
    );
    console.log(`  ${resourcesLine(k.resources, clock.gameNow)}`);
  }
  console.log(`Battles ${battleCount}${battleCount > battles.length ? ` (last ${battles.length})` : ''}`);
  for (const b of battles)
    console.log(`  ${date(b.at)} ${b.attacker} vs ${b.defender ?? 'bandits'} at ${b.region}: ${b.result}`);
  console.log('Events queued / failed');
  if (!events.length) console.log('  none');
  for (const e of events)
    console.log(
      `  ${e.type} ${e.status} ×${e.count} | first ${date(e.next)}${e.error ? ` | ${e.error}` : ''}`,
    );
}

await main().catch((err: Error) => {
  console.error(err.message);
  process.exitCode = 1;
});
