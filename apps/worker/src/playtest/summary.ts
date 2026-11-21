import { MS_PER_HOUR } from '@mamalik/shared';

export interface SummaryInput {
  title: string;
  startsAt: number;
  endsAt: number;
  runMinutes: number;
  table: { rank: number; name: string; persona: string; points: number; regions: number }[];
  /** Points over game time, one line per kingdom. */
  series: Record<string, { at: number; points: number }[]>;
  battles: {
    n: number;
    at: number;
    region: string;
    attacker: string;
    defender: string | null;
    result: string;
    /** Relative link to a recording, when one was made. */
    video?: string;
  }[];
  notes: Record<string, string[]>;
  /** Relative links to screenshots, with captions. */
  shots: { src: string; caption: string }[];
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

const COLORS = ['#b3541e', '#2f6f4f', '#3b5b92', '#8a5a9e', '#a8871f', '#2a7f86', '#9c3d54', '#5d6b2c'];

/** Points-per-day chart as inline SVG: no scripts, no external files. */
export function pointsChart(series: SummaryInput['series'], startsAt: number, days: number): string {
  const W = 720;
  const H = 280;
  const pad = { l: 44, r: 90, t: 12, b: 28 };
  const all = Object.values(series).flat();
  const max = Math.max(10, ...all.map((p) => p.points));
  const x = (at: number) => pad.l + ((at - startsAt) / (days * 24 * MS_PER_HOUR)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const parts: string[] = [];
  for (let d = 0; d <= days; d += 7)
    parts.push(
      `<line x1="${x(startsAt + d * 24 * MS_PER_HOUR)}" x2="${x(startsAt + d * 24 * MS_PER_HOUR)}" y1="${pad.t}" y2="${H - pad.b}" stroke="#ccc"/><text x="${x(startsAt + d * 24 * MS_PER_HOUR)}" y="${H - 8}" font-size="11" text-anchor="middle">day ${d}</text>`,
    );
  for (let i = 0; i <= 4; i++) {
    const v = Math.round((max * i) / 4);
    parts.push(
      `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eee"/><text x="${pad.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end">${v}</text>`,
    );
  }
  Object.entries(series).forEach(([name, pts], i) => {
    const color = COLORS[i % COLORS.length] ?? '#333';
    const path = pts
      .map((p, j) => `${j ? 'L' : 'M'}${x(p.at).toFixed(1)},${y(p.points).toFixed(1)}`)
      .join(' ');
    const last = pts[pts.length - 1];
    parts.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>`);
    if (last)
      parts.push(
        `<text x="${W - pad.r + 6}" y="${y(last.points) + 4}" font-size="12" fill="${color}">${esc(name)} ${last.points}</text>`,
      );
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per day" style="width:100%;max-width:${W}px">${parts.join('')}</svg>`;
}

const day = (at: number, startsAt: number) => `day ${Math.floor((at - startsAt) / (24 * MS_PER_HOUR)) + 1}`;

export function buildSummary(s: SummaryInput): string {
  const days = Math.round((s.endsAt - s.startsAt) / (24 * MS_PER_HOUR));
  const table = s.table
    .map(
      (r) =>
        `<tr><td>${r.rank}</td><td>${esc(r.name)}</td><td>${esc(r.persona)}</td><td>${r.points}</td><td>${r.regions}</td></tr>`,
    )
    .join('');
  const battles = s.battles.length
    ? s.battles
        .map(
          (b) =>
            `<tr><td>${b.n}</td><td>${day(b.at, s.startsAt)}</td><td>${esc(b.attacker)} → ${esc(b.defender ?? 'bandits')}</td><td>${esc(b.region)}</td><td>${esc(b.result)}</td><td>${b.video ? `<a href="${esc(b.video)}">video</a>` : ''}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="6">No battles.</td></tr>';
  const shots = s.shots
    .map(
      (m) =>
        `<figure><a href="${esc(m.src)}"><img src="${esc(m.src)}" alt="${esc(m.caption)}" loading="lazy"></a><figcaption>${esc(m.caption)}</figcaption></figure>`,
    )
    .join('');
  const notes = Object.entries(s.notes)
    .map(
      ([name, lines]) => `<h3>${esc(name)}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:16px;color:#2a2118;background:#faf5ea}
table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:left}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}figure{margin:0}img{width:100%;border:1px solid #ccc}
figcaption{font-size:12px;color:#665}h1,h2{margin:20px 0 6px}</style></head><body>
<h1>${esc(s.title)}</h1><p>${days}-day season, played in ${s.runMinutes} real minutes.</p>
<h2>Final table</h2><table><tr><th>#</th><th>Kingdom</th><th>Player</th><th>Points</th><th>Regions</th></tr>${table}</table>
<h2>Points per day</h2>${pointsChart(s.series, s.startsAt, days)}
<h2>Battles</h2><table><tr><th>#</th><th>When</th><th>Fight</th><th>Region</th><th>Result</th><th>Replay</th></tr>${battles}</table>
<h2>Screenshots</h2><div class="shots">${shots}</div>
<h2>Bot notes</h2>${notes}
</body></html>`;
}
