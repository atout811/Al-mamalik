/** node build.ts  ->  dist/index.html, one file that opens anywhere. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const here = import.meta.dirname + '/';
const art = here + '../../apps/client/public/assets/v6/characters/';
const A: Record<string, unknown> = {};
for (const t of ['sanad', 'haddam', 'sakhr', 'barq', 'watar', 'shoela', 'balsam']) {
  const m = JSON.parse(readFileSync(art + t + '.json', 'utf8')) as { frames: Record<string, { frame: { x: number; y: number } }>; meta: { clips: unknown } };
  A[t] = {
    img: 'data:image/webp;base64,' + readFileSync(art + t + '.webp').toString('base64'),
    frames: Object.fromEntries(Object.entries(m.frames).map(([k, v]) => [k, { x: v.frame.x, y: v.frame.y }])),
    clips: m.meta.clips,
  };
}
const rig = JSON.parse(readFileSync(here + 'rig.json', 'utf8'));
rig.img = 'data:image/webp;base64,' + readFileSync(here + 'rig.webp').toString('base64');
const js = ['config', 'sim', 'formations', 'motion', 'view']
  .map((f) => stripTypeScriptTypes(readFileSync(here + f + '.ts', 'utf8')).replace(/^\s*import\s[\s\S]*?from\s*'[^']+';/gm, '').replace(/^export /gm, ''))
  .join('\n');
mkdirSync(here + 'dist', { recursive: true });
const html = readFileSync(here + 'page.html', 'utf8').replace('/*CODE*/', () => `const ART=${JSON.stringify(A)}, RIG=${JSON.stringify(rig)};\n${js}`);
writeFileSync(here + 'dist/index.html', html);
console.log('built', (html.length / 1e6).toFixed(2), 'MB');
