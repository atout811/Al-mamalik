/* eslint-disable @typescript-eslint/no-non-null-assertion -- an offline drawing script: every index comes from the array it reads */
/**
 * Draws the "districts" map for one room size and prints it as JSON: rivers split the land into one to four
 * districts, the castle stands on an island where they meet, and each district has its own tower.
 *
 * Offline only. The game never runs this: phones and the server must agree on every border, so it reads the chosen
 * drawings from `packages/shared/src/config/districtLayouts.json`. From `apps/worker`:
 *   pnpm exec tsx ../../tools/map/build_districts.ts <players> <seconds> [first seed] > one.json
 *   pnpm exec tsx ../../tools/map/build_districts.ts pack one.json two.json ...   (keeps the best of each size)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  castleSpread,
  DISTRICTS_MAP,
  type DistrictLayout,
} from '../../packages/shared/src/config/mapgenDistricts.ts';

/* eslint-disable-next-line @typescript-eslint/consistent-type-imports -- the package belongs to the client */
type Voronoi = typeof import('d3-delaunay');
const require = createRequire(new URL('../../apps/client/package.json', import.meta.url));
const { Delaunay } = (await import(
  new URL(`file:///${require.resolve('d3-delaunay').replaceAll('\\', '/')}`).href
)) as Voronoi;

type Pt = [number, number];
type Pair = [number, number];
const TAU = Math.PI * 2;
const { lake: LAKE, isle: ISLE } = DISTRICTS_MAP;
/** Half the width of a river; a room with one district has none. */
const RIVER = 46;
/** Directions of the rivers from the castle, in turns. */
const HEADS: Record<number, number[]> = {
  1: [0.42],
  2: [0.06, 0.53],
  3: [0.02, 0.353, 0.687],
  4: [0.02, 0.26, 0.51, 0.76],
};
/** How far apart two capitals must be, in roads. */
const APART = 3;

const spread = (a: readonly number[]) => Math.max(...a) - Math.min(...a);
const upto = (a: number, b: number) => {
  let x = b;
  while (x <= a) x += TAU;
  return x;
};
const inside = (poly: readonly Pt[], [x, y]: Pt) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]!;
    const [bx, by] = poly[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
  }
  return c;
};
const rng = (seed: number) => {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const hopsFrom = (adj: readonly number[][], from: number, shut: ReadonlySet<number>) => {
  const h = adj.map(() => 99);
  h[from] = 0;
  const queue = [from];
  for (const a of queue)
    for (const b of adj[a]!)
      if (h[b] === 99 && !shut.has(b)) {
        h[b] = h[a]! + 1;
        queue.push(b);
      }
  return h;
};

const refused: Record<string, number> = {};
const no = (why: string) => {
  refused[why] = (refused[why] ?? 0) + 1;
  return null;
};

/** One drawing, or null when this seed breaks a rule. The lower the score, the more alike the seats. */
function draw(players: number, seed: number): { score: number; layout: DistrictLayout } | null {
  const r = rng(seed);
  const D = players <= 6 ? 1 : players <= 12 ? 2 : players <= 15 ? 3 : 4;
  // Three or four districts are crowded: fewer rocks. With four rivers, bridges stand further apart.
  const rocks = D > 2 ? 0.25 : 0.42;
  const gap = D === 4 ? 800 : 520;
  const split = Array.from({ length: D }, (_, k) => Math.floor(players / D) + (k < players % D ? 1 : 0));
  const total = players * DISTRICTS_MAP.perPlayer + D;
  const size = Math.round(4150 * Math.sqrt((total + 6) / 95));
  const c = size / 2;
  const RY = size * 0.455;
  const RX = RY * (D === 1 ? 0.86 : D === 2 ? 0.7 : 0.78);
  const [p1, p2, p3] = [r() * TAU, r() * TAU, r() * TAU];
  // A rounded, uneven coast.
  const shore = (a: number) => {
    const box = 1 / Math.pow(Math.abs(Math.cos(a)) ** 3 + Math.abs(Math.sin(a)) ** 3, 1 / 3);
    const waves =
      0.045 * Math.sin(2 * a + p1) +
      0.04 * Math.sin(3 * a + p2) +
      0.022 * Math.sin(5 * a + p3) +
      0.012 * Math.sin(11 * a + p1);
    return 0.9 * box * (1 + waves);
  };
  const world = ([x, y]: Pt): Pt => [c + x * RX, c + y * RY];
  const turn = ([x, y]: Pt) => Math.atan2((y - c) / RY, (x - c) / RX);
  const lakeTurn = ([x, y]: Pt) => Math.atan2((y - c) / LAKE.y, (x - c) / LAKE.x);
  const inLake = ([x, y]: Pt, k = 1) => Math.hypot((x - c) / (LAKE.x * k), (y - c) / (LAKE.y * k)) < 1;
  const onLand = (p: Pt) => Math.hypot((p[0] - c) / RX, (p[1] - c) / RY) <= shore(turn(p));

  // Each river winds from the lake to the sea.
  const rivers = HEADS[D]!.map((head) => {
    const h = head * TAU;
    const wob = 0.11 + 0.05 * r();
    const phase = r() * TAU;
    const bow = (r() - 0.5) * 0.5;
    return Array.from({ length: 91 }, (_, i): Pt => {
      const t = i / 90;
      const a = h + bow * t * t + wob * Math.sin(phase + t * 7.5) * Math.min(1, t * 3);
      const from = 1 / Math.hypot(Math.cos(a) / ((LAKE.x * 0.6) / RX), Math.sin(a) / ((LAKE.y * 0.6) / RY));
      const d = from + (shore(a) * 1.08 - from) * t;
      return world([Math.cos(a) * d, Math.sin(a) * d]);
    });
  });
  const bank = (line: readonly Pt[], side: number) =>
    line.map((p, i): Pt => {
      const a = line[Math.max(0, i - 1)]!;
      const b = line[Math.min(line.length - 1, i + 1)]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const h = RIVER * (0.92 + 0.16 * Math.sin(i * 0.35)) * (1 + 0.5 * Math.max(0, (i - 74) / 16));
      return [p[0] - ((b[1] - a[1]) / l) * h * side, p[1] + ((b[0] - a[0]) / l) * h * side];
    });
  const arc = (a0: number, a1: number, step: number, at: (a: number) => Pt) => {
    const n = Math.ceil((a1 - a0) / step);
    return Array.from({ length: Math.max(0, n - 1) }, (_, i) => at(a0 + ((a1 - a0) * (i + 1)) / n));
  };
  const coastAt = (a: number) => world([Math.cos(a) * shore(a), Math.sin(a) * shore(a)]);
  const lakeAt = (a: number): Pt => [c + Math.cos(a) * LAKE.x, c + Math.sin(a) * LAKE.y];
  const outlines: Pt[][] =
    D === 1
      ? [arc(0, TAU + 0.02, 0.02, coastAt)]
      : rivers
          .map((_, k) => {
            const dry = (p: Pt) => !inLake(p) && onLand(p);
            const right = bank(rivers[k]!, 1).filter(dry);
            const left = bank(rivers[(k + 1) % D]!, -1).filter(dry);
            const a0 = turn(right.at(-1)!);
            const b0 = lakeTurn(right[0]!);
            return [
              ...right,
              ...arc(a0, upto(a0, turn(left.at(-1)!)), 0.02, coastAt),
              ...left.slice().reverse(),
              ...arc(b0, upto(b0, lakeTurn(left[0]!)), 0.08, lakeAt).reverse(),
            ];
          })
          .map((o) => o.map(([x, y]): Pt => [Math.round(x), Math.round(y)]));

  const points: Pt[] = [];
  const district: number[] = [];
  const edges: Pair[] = [];
  const walls: Pair[] = [];
  const finders = outlines.map((outline, d) => {
    const from = points.length;
    const xs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const samples: Pt[] = [];
    while (samples.length < 3500) {
      const p: Pt = [x0 + r() * (x1 - x0), y0 + r() * (y1 - y0)];
      if (inside(outline, p) && !inLake(p)) samples.push(p);
    }
    let pts = samples.slice(0, split[d]! * DISTRICTS_MAP.perPlayer + 1);
    for (let it = 0; it < 26; it++) {
      const del = Delaunay.from(pts);
      const sum = pts.map(() => [0, 0, 0] as [number, number, number]);
      let h = 0;
      for (const s of samples) {
        h = del.find(s[0], s[1], h);
        const a = sum[h]!;
        a[0] += s[0];
        a[1] += s[1];
        a[2]++;
      }
      pts = pts.map((p, i) => (sum[i]![2] ? [sum[i]![0] / sum[i]![2], sum[i]![1] / sum[i]![2]] : p));
    }
    pts = pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
    const del = Delaunay.from(pts);
    const vor = del.voronoi([-size, -size, 2 * size, 2 * size]);
    points.push(...pts);
    district.push(...pts.map(() => d));
    // Neighbours: two lands whose common side has room for a road, on land.
    for (let i = 0; i < pts.length; i++)
      for (const j of del.neighbors(i)) {
        if (i >= j) continue;
        const [a, b] = [vor.cellPolygon(i), vor.cellPolygon(j)] as [Pt[], Pt[]];
        const same = a.slice(0, -1).filter((p) => b.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01));
        if (same.length < 2) continue;
        const dry: Pt[] = [];
        for (let t = 0.5; t < 40; t++) {
          const p: Pt = [
            same[0]![0] + ((same[1]![0] - same[0]![0]) * t) / 40,
            same[0]![1] + ((same[1]![1] - same[0]![1]) * t) / 40,
          ];
          if (inside(outline, p) && !inLake(p, 1.05)) dry.push(p);
        }
        const long = (Math.hypot(same[1]![0] - same[0]![0], same[1]![1] - same[0]![1]) * dry.length) / 40;
        if (long < 80) continue;
        // The road runs from one middle to the other through the border: where it would get wet, rocks close it.
        const gate = dry[Math.floor(dry.length / 2)]!;
        const wet = [pts[i]!, pts[j]!].some((end) =>
          Array.from({ length: 11 }, (_, t): Pt => [
            gate[0] + ((end[0] - gate[0]) * t) / 10,
            gate[1] + ((end[1] - gate[1]) * t) / 10,
          ]).some(
            ([x, y]) =>
              inLake([x, y], 1.14) ||
              [-22, 22].some((d) => !inside(outline, [x + d, y]) || !inside(outline, [x, y + d])),
          ),
        );
        (wet ? walls : edges).push([from + i, from + j]);
      }
    return { outline, del, from };
  });
  const castle = points.length;
  const landAt = (p: Pt) => {
    const f = finders.find((x) => inside(x.outline, p));
    return f ? f.from + f.del.find(p[0], p[1]) : null;
  };
  const from0 = (p: Pt) => Math.hypot(p[0] - c, p[1] - c);

  // The tower stands in the middle of its district, away from the castle.
  const towers = outlines.map((_, d) => {
    const own = points.flatMap((_, i) => (district[i] === d ? [i] : []));
    const mid: Pt = [0, 0];
    for (const i of own) {
      mid[0] += points[i]![0] / own.length;
      mid[1] += points[i]![1] / own.length;
    }
    const far = (i: number) =>
      Math.hypot(points[i]![0] - mid[0], points[i]![1] - mid[1]) + (from0(points[i]!) < 420 ? 500 : 0);
    return own.reduce((a, b) => (far(b) < far(a) ? b : a));
  });

  // Rocks close some borders: passes to fight over that never cut a land off.
  let open = edges.slice();
  const degree = points.map((_, i) => open.filter((e) => e.includes(i)).length);
  const whole = (list: readonly Pair[], d: number) => {
    const own = points.flatMap((_, i) => (district[i] === d ? [i] : []));
    const adj = points.map(() => [] as number[]);
    for (const [a, b] of list) {
      adj[a]!.push(b);
      adj[b]!.push(a);
    }
    const h = hopsFrom(adj, own[0]!, new Set());
    return own.every((i) => h[i]! < 99);
  };
  for (const e of edges.map((e) => ({ e, k: r() })).sort((a, b) => a.k - b.k)) {
    const [a, b] = e.e;
    if (towers.includes(a) || towers.includes(b) || degree[a]! < 5 || degree[b]! < 5 || r() > rocks) continue;
    const less = open.filter((x) => x !== e.e);
    if (!whole(less, district[a]!)) continue;
    open = less;
    degree[a]!--;
    degree[b]!--;
    walls.push(e.e);
  }

  // Two or three bridges over every river, and the same number to the castle from each district.
  const bridges: { a: number; b: number; from: Pt; to: Pt }[] = [];
  const known = (a: number, b: number) =>
    bridges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  if (D > 1)
    for (const line of rivers) {
      const [right, left] = [bank(line, 1), bank(line, -1)];
      const beyond = (p: Pt, q: Pt): Pt => [p[0] + (p[0] - q[0]) * 0.12, p[1] + (p[1] - q[1]) * 0.12];
      const ok = line.flatMap((p, i) =>
        !inLake(p, 1.5) && onLand([c + (p[0] - c) * 1.06, c + (p[1] - c) * 1.06]) ? [i] : [],
      );
      const step = Math.hypot(line[40]![0] - line[41]![0], line[40]![1] - line[41]![1]);
      const count = Math.max(2, Math.round((ok.length * step) / gap));
      for (let k = 0; k < count; k++) {
        const aim = ok[Math.floor(((k + 0.55) * ok.length) / count)] ?? 0;
        let best: { a: number; b: number; i: number } | null = null;
        for (const i of ok) {
          const a = landAt(beyond(left[i]!, right[i]!));
          const b = landAt(beyond(right[i]!, left[i]!));
          if (a === null || b === null || a === b || known(a, b)) continue;
          if (!best || Math.abs(i - aim) < Math.abs(best.i - aim)) best = { a, b, i };
        }
        if (best) bridges.push({ a: best.a, b: best.b, from: left[best.i]!, to: right[best.i]! });
      }
    }
  const each = D === 1 ? 3 : 2;
  HEADS[D]!.forEach((_, k) => {
    const wet = (line: readonly Pt[], side: number) => lakeTurn(bank(line, side).find((p) => !inLake(p))!);
    const a0 = D === 1 ? 0.4 : wet(rivers[k]!, 1);
    const a1 = D === 1 ? 0.4 + TAU : upto(a0, wet(rivers[(k + 1) % D]!, -1));
    for (let j = 0; j < each; j++) {
      const a = a0 + ((a1 - a0) * (j + (D === 1 ? 0 : 1))) / (each + (D === 1 ? 0 : 1));
      const at = (w: { x: number; y: number }, g: number): Pt => [
        c + Math.cos(a) * w.x * g,
        c + Math.sin(a) * w.y * g,
      ];
      const land = landAt(at(LAKE, 1.12));
      if (land !== null && !known(land, castle))
        bridges.push({ a: land, b: castle, from: at(LAKE, 1.02), to: at(ISLE, 0.95) });
    }
  });
  const gates = split.map((_, d) => bridges.filter((b) => b.b === castle && district[b.a] === d).length);
  if (spread(gates) > 0 || gates[0]! < (D > 2 ? 1 : each)) return no('bridges');
  const roads: Pair[] = [...open, ...bridges.map((b): Pair => (b.a < b.b ? [b.a, b.b] : [b.b, b.a]))];
  const adj = Array.from({ length: castle + 1 }, () => [] as number[]);
  for (const [a, b] of roads) {
    adj[a]!.push(b);
    adj[b]!.push(a);
  }
  if (adj.some((l, i) => i !== castle && l.length < 2)) return no('dead end');
  const crossing = new Set(bridges.flatMap((b) => [b.a, b.b]));

  // Seats: moved one at a time until no rule is broken, then until they are as alike as this land allows.
  const all = adj.map((_, i) => hopsFrom(adj, i, new Set()));
  const seats = outlines.map((_, d) =>
    points.flatMap((_, i) =>
      district[i] === d &&
      !towers.includes(i) &&
      !crossing.has(i) &&
      adj[i]!.length >= 3 &&
      all[i]![castle]! >= (D === 1 ? 3 : 4)
        ? [i]
        : [],
    ),
  );
  if (seats.some((of, d) => of.length < split[d]! + 1)) return no('no seats');
  /** Everything that follows from where the capitals stand, and how far that is from the rules. */
  const assess = (caps: readonly number[]) => {
    let broken = 0;
    for (const a of caps) for (const b of caps) if (a < b) broken += 12 * Math.max(0, APART - all[a]![b]!);
    // The two lands held for each kingdom: never a crossing, a tower or a rival's doorstep.
    const taken = new Set(caps);
    const reserved = caps.map((cap) => {
      const own = adj[cap]!.filter(
        (i) =>
          !taken.has(i) &&
          !towers.includes(i) &&
          !crossing.has(i) &&
          !caps.some((o) => o !== cap && adj[o]!.includes(i)),
      )
        .sort((a, b) => all[b]![castle]! - all[a]![castle]! || a - b)
        .slice(0, 2);
      own.forEach((i) => taken.add(i));
      broken += 6 * (2 - own.length);
      return own;
    });
    // Held lands are never lost, so they must not stand in anybody's way: everyone walks to the castle over free land,
    // even with any one free land closed.
    const doors: number[] = [];
    const ways: number[] = [];
    caps.forEach((cap, k) => {
      const own = [cap, ...reserved[k]!];
      const shut = new Set([...taken].filter((i) => !own.includes(i)));
      const h = hopsFrom(adj, castle, shut);
      ways.push(h[cap]!);
      doors.push(new Set(own.flatMap((i) => adj[i]!).filter((i) => !taken.has(i))).size);
      broken += 3 * Math.max(0, 3 - doors[k]!);
      if (h[cap] === 99) broken += 10;
      // Only a land on the way can cut it.
      for (let at = cap; h[at]! < 99 && h[at]! > 1;) {
        at = adj[at]!.find((i) => h[i] === h[at]! - 1 && !shut.has(i))!;
        if (own.includes(at)) continue;
        shut.add(at);
        if (hopsFrom(adj, castle, shut)[cap] === 99) broken += 4;
        shut.delete(at);
      }
    });
    broken += 3 * Math.max(0, spread(ways) - castleSpread(players));
    return { broken, reserved, doors, ways };
  };
  /** The lower, the more alike the seats. */
  const judge = (caps: readonly number[], { doors, ways }: ReturnType<typeof assess>) => {
    const near = caps.map((a) => Math.min(...caps.filter((b) => b !== a).map((b) => all[a]![b]!)));
    const reach = caps.map((a) => caps.filter((b) => b !== a && all[a]![b]! <= 5).length);
    const room = caps.map(
      (a) => points.filter((_, i) => caps.every((b) => b === a || all[b]![i]! > all[a]![i]!)).length,
    );
    return (
      spread(caps.map((a) => all[a]![castle]!)) * 5 +
      spread(caps.map((a) => Math.min(...towers.map((t) => all[a]![t]!)))) * 4 +
      spread(near) * 3 +
      spread(reach) * 1.5 +
      spread(room) +
      spread(ways) * 5 +
      spread(doors) * 2
    );
  };
  const pick = (d: number) => seats[d]![Math.floor(r() * seats[d]!.length)]!;
  /** One way to seat everybody on this land, or null when it breaks a rule. */
  const seated = (): { score: number; layout: DistrictLayout } | null => {
    const best: number[] = [];
    for (const [d, n] of split.entries()) {
      const of = seats[d]!.slice();
      for (let k = 0; k < n; k++) best.push(of.splice(Math.floor(r() * of.length), 1)[0]!);
    }
    /** Moves one capital; the way back is to write the old one again. */
    const move = () => {
      const at = Math.floor(r() * players);
      const was = best[at]!;
      const to = pick(district[was]!);
      if (best.includes(to)) return null;
      best[at] = to;
      return () => (best[at] = was);
    };
    let now = assess(best);
    for (let k = 0; k < 2500 && now.broken > 0; k++) {
      const back = move();
      if (!back) continue;
      const next = assess(best);
      const more = next.broken - now.broken;
      if (more <= 0 || r() < Math.exp(-more / (4 * (1 - k / 2500) + 0.3))) now = next;
      else back();
    }
    if (now.broken > 0) return no(`seats ${now.broken}`);
    let score = judge(best, now);
    for (let k = 0; k < 600; k++) {
      const back = move();
      if (!back) continue;
      const next = assess(best);
      const v = next.broken > 0 ? Infinity : judge(best, next);
      if (v <= score) [now, score] = [next, v];
      else back();
    }
    const { reserved } = now;
    const round = ([x, y]: Pt): Pt => [Math.round(x), Math.round(y)];
    return {
      score,
      layout: {
        players,
        size,
        outlines: outlines.map((o) => o.map(round)),
        counts: split.map((n) => n * DISTRICTS_MAP.perPlayer + 1),
        points: points.map(round),
        capitals: best,
        reserved: reserved as Pair[],
        towers,
        roads: roads
          .map(([a, b]): Pair => (a < b ? [a, b] : [b, a]))
          .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
        walls,
        bridges: bridges.map((b) => ({ a: b.a, b: b.b, from: round(b.from), to: round(b.to) })),
      },
    };
  };
  let found: ReturnType<typeof seated> = null;
  for (let start = 0; start < 2; start++) {
    const next = seated();
    if (next && next.score < (found?.score ?? Infinity)) found = next;
  }
  return found;
}

if (process.argv[2] === 'pack') {
  const best = new Map<number, { score: number; layout: DistrictLayout }>();
  for (const file of process.argv.slice(3)) {
    const text = readFileSync(file, 'utf8').trim();
    if (!text) continue;
    const one = JSON.parse(text) as { score: number; layout: DistrictLayout };
    if (one.score < (best.get(one.layout.players)?.score ?? Infinity)) best.set(one.layout.players, one);
  }
  const all = [...best.values()].sort((a, b) => a.layout.players - b.layout.players);
  const target = new URL('../../packages/shared/src/config/districtLayouts.json', import.meta.url);
  writeFileSync(target, `[\n${all.map((x) => JSON.stringify(x.layout)).join(',\n')}\n]\n`);
  console.log(all.map((x) => `${x.layout.players}: ${x.score}`).join('\n'));
} else if (process.argv[2]) {
  const [players, seconds, first] = [2, 3, 4].map((i) => Number(process.argv[i] ?? 1)) as [
    number,
    number,
    number,
  ];
  const until = Date.now() + seconds * 1000;
  let best: { score: number; layout: DistrictLayout } | null = null;
  let tried = 0;
  for (let seed = first; Date.now() < until; seed++, tried++) {
    const next = draw(players, seed);
    if (next && next.score < (best?.score ?? Infinity)) best = next;
  }
  console.error(players, 'tried', tried, 'best', best?.score, JSON.stringify(refused));
  if (best) console.log(JSON.stringify(best));
}
