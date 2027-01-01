/** What a player reads before he opens a battle that waits for him: it is one try, so nothing here is a surprise. */
import {
  isV6Unit,
  v6BattleTerrain,
  type AssaultView,
  type PowerId,
  type SeasonMapView,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { chipTime } from '../season/marchView.ts';
import { powerBlocks } from '../powers/words.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import type { Army } from './engine.ts';
import { LAND_LINE, NAMES } from './words.ts';

const regionName = (map: SeasonMapView, id: string): string =>
  map.regions.find((r) => r.id === id)?.name ?? 'الأرض';
export const kingdomName = (map: SeasonMapView, id: string | null): string =>
  map.kingdoms.find((k) => k.id === id)?.name ?? 'قطاع الطرق';

export function assaultSheet(o: {
  map: SeasonMapView;
  view: AssaultView;
  now: number;
  busy: boolean;
  /** The kingdom's power that goes along. */
  power: PowerId | null;
  onPower: (id: PowerId | null) => void;
  onStart: () => void;
  onPractise: (army: Army) => void;
  onClose: () => void;
}): PanelModel {
  const { map, view, now } = o;
  const region = map.regions.find((r) => r.id === view.regionId);
  const units = map.armies.find((a) => a.id === view.armyId)?.units ?? {};
  const army: Army = Object.fromEntries(
    Object.entries(units).filter(([u, n]) => isV6Unit(u) && (n ?? 0) > 0),
  );
  const list = Object.entries(army).map(([u, n]) => `${arDigits(n ?? 0)} ${NAMES[u as keyof Army]}`);
  return {
    onClose: o.onClose,
    blocks: [
      { k: 'title', text: `معركة ${regionName(map, view.regionId)}`, color: 'red' },
      {
        k: 'text',
        text: view.open
          ? 'المعركة لسه مفتوحة، واللي عملته فيها محفوظ.'
          : `جيشك قدام ${kingdomName(map, view.otherKingdomId)}.`,
        size: 16,
        center: true,
      },
      ...(view.open
        ? []
        : [
            {
              k: 'text' as const,
              text: `لو مادخلتش هيهجم لوحده بعد ${chipTime(view.dueAt - now)}، ومحدش هيدوس على كروته.`,
              size: 16,
              center: true,
            },
          ]),
      { k: 'card', title: 'جيشك', children: [{ k: 'text', text: list.join('، ') || 'مفيش جنود', size: 15 }] },
      // Once it is open, what he took is taken.
      ...(view.open
        ? []
        : powerBlocks({ corridors: map.corridors, place: 'assault', picked: o.power, onPick: o.onPower })),
      ...(region?.terrain
        ? [{ k: 'text' as const, text: LAND_LINE[v6BattleTerrain(region.terrain)], size: 15, center: true }]
        : []),
      {
        k: 'text',
        text: 'مرة واحدة حتى لو قفلت اللعبة. لو ما كسبتش هتخسر نص اللي فاضلين معاك.',
        size: 14,
        tone: 'muted',
        center: true,
      },
    ],
    // Always in sight, and side by side: with a power to pick, the page is longer than a phone.
    bottomBar: [
      {
        k: 'buttons',
        items: [
          {
            label: view.open ? 'كمّل المعركة' : 'ادخل المعركة',
            color: 'red',
            onTap: () => !o.busy && o.onStart(),
          },
          ...(view.open
            ? []
            : [
                {
                  label: 'اتدرّب الأول',
                  color: 'blue' as const,
                  onTap: () => !o.busy && o.onPractise(army),
                },
              ]),
        ],
      },
    ],
  };
}
