/** The "ابني" button: which of my regions can start a build right now, best first, and the pager between them. */
import type { KingdomEconomyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { SLOT_CHOICES, siteAction, slotAction, type Action } from './economyView.ts';

/** Paid for and picked up by a free builder at once (a build that would only wait in the queue does not count). */
const startsNow = (a: Action) => a.ok && a.startsNow && a.short.length === 0;

function canBuildHere(r: MapViewRegion, e: KingdomEconomyView, now: number): boolean {
  if ((r.sites ?? []).some((_, i) => startsNow(siteAction(r, i, e, now)))) return true;
  return (r.slots ?? []).some((s, i) =>
    s.building
      ? startsNow(slotAction(r, i, e, now))
      : SLOT_CHOICES.some((b) => startsNow(slotAction(r, i, e, now, b))),
  );
}

const RICHNESS_RANK = { rich: 0, normal: 1, poor: 2 } as const;

/** The capital first, then the richer land. */
export function buildableRegions(map: SeasonMapView, now: number): string[] {
  const e = map.economy;
  if (!e || !map.myKingdomId) return [];
  return map.regions
    .filter((r) => r.ownerId === map.myKingdomId && r.fog !== 'unseen' && canBuildHere(r, e, now))
    .sort(
      (a, b) =>
        Number(b.isCapital) - Number(a.isCapital) ||
        RICHNESS_RANK[a.richness ?? 'normal'] - RICHNESS_RANK[b.richness ?? 'normal'],
    )
    .map((r) => r.id);
}

export function freeBuilders(e: KingdomEconomyView): number {
  const free = (l: { active: number; maxActive: number }) => Math.max(0, l.maxActive - l.active);
  return free(e.lanes.main) + free(e.lanes.capital);
}

/** The region before or after `current`, round and round. */
export function tourStep(ids: readonly string[], current: string, step: 1 | -1): string | null {
  const i = ids.indexOf(current);
  if (i < 0 || ids.length < 2) return null;
  return ids[(i + step + ids.length) % ids.length] ?? null;
}

type PagerData = { text: string; onStep: (step: 1 | -1) => void };
const labels = new WeakMap<object, ReturnType<typeof kitText>>();

/** One row under the region tabs: an arrow at each end, and which of the buildable regions this is. */
export function tourPager(ids: readonly string[], current: string, onStep: (step: 1 | -1) => void): Block {
  const data: PagerData = {
    text: `أرض ${arDigits(ids.indexOf(current) + 1)} من ${arDigits(ids.length)} تقدر تبني فيها`,
    onStep,
  };
  const h = 44;
  return {
    k: 'custom',
    h,
    sig: 'tour-pager',
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      const label = kitText(scene, w / 2, h / 2, data.text, {
        size: 14,
        bold: true,
        color: COLORS.ink,
        align: 'center',
      }).setOrigin(0.5);
      parent.add(label);
      labels.set(parent, label);
      // RTL: the next region is on the left.
      for (const [step, x, dir] of [
        [-1, w - 28, 1],
        [1, 28, -1],
      ] as const) {
        const g = scene.add.graphics();
        g.fillStyle(0xe3d3a8, 1).fillRoundedRect(x - 28, 2, 56, h - 4, 14);
        g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(x - 28, 2, 56, h - 4, 14);
        g.fillStyle(WORLD.ink, 1).fillTriangle(
          x - 5 * dir,
          h / 2 - 8,
          x - 5 * dir,
          h / 2 + 8,
          x + 7 * dir,
          h / 2,
        );
        const zone = scene.add
          .zone(x - 28, 0, 56, h)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true });
        zone.on('pointerdown', () => g.setAlpha(0.7));
        zone.on('pointerout', () => g.setAlpha(1));
        zone.on('pointerup', () => {
          g.setAlpha(1);
          if (!scrolled()) ((latest().data as PagerData | undefined) ?? data).onStep(step);
        });
        parent.add([g, zone]);
      }
    },
    patch: ({ parent, latest }) => {
      const label = labels.get(parent);
      if (!label) return false;
      setKitText(label, ((latest().data as PagerData | undefined) ?? data).text);
      return true;
    },
  };
}
