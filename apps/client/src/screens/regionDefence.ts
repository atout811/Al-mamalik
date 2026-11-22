import {
  FIELD_POSITIONS,
  FIELD_STANCES,
  REGION_DEFENCE,
  currentAmount,
  defenceEstimate,
  fieldDeployment,
  fieldFort,
  planBuild,
  positionEffect,
  shortfall,
  splitUnitCount,
  unitTotal,
  validateRegionFieldOrders,
  type FieldStance,
  type TerrainId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { DEMO, DEMO_BUILD_MS } from '../demo.ts';
import { ERROR_MESSAGES, formatDuration, formatGameTime } from '../format.ts';
import { paintTownFort } from '../kingdom/townArt.ts';
import { CELL, WALL_FRAMES } from '../kingdom/townLayout.ts';
import { resourceName, routePreview } from '../map/mapLive.ts';
import { kitText } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { buildingTexture, ICON, iconKey, tilesetTexture } from '../ui/tsAssets.ts';
import type { KingdomState } from '../useKingdom.ts';

const ltr = (text: string) => `\u2066${text}\u2069`;

const STANCES: Record<FieldStance, { label: string; text: string; icon?: string; symbol?: string }> = {
  hold: { label: 'اصمد', icon: iconKey(ICON.shield), text: 'اصمد: يحاربوا لآخر واحد والسور معاهم' },
  delay: {
    label: 'انسحب',
    icon: iconKey(ICON.back),
    text: `انسحب: لو خسروا ${ltr(`${REGION_DEFENCE.fallbackLossPct}%`)} يرجعوا لأقرب أرض ليك`,
  },
  ambush: {
    label: 'كمين',
    symbol: '🌲',
    text: `كمين: يضربوا الأول ${ltr(`+${(REGION_DEFENCE.firstStrikePermille - 1000) / 10}%`)}، بس لو العدو كشفك يضيع`,
  },
};

export const wallName = (level: number) =>
  level >= REGION_DEFENCE.fort.stoneLevel
    ? 'سور حجر وخندق'
    : level === REGION_DEFENCE.fort.moatLevel
      ? 'سور خشب وخندق'
      : 'سور خشب';

/** The map's tower, its Tiny Swords walls and the region's stationed troop count. */
function portrait(terrain: TerrainId, level: number, troops: number): Block {
  return {
    k: 'custom',
    h: 94,
    sig: `region:${terrain}:${level}:${troops}`,
    draw: ({ scene, parent, w }) => {
      const frame = scene.add.graphics();
      frame.fillStyle(0x506945).fillRoundedRect(0, 0, w, 94, 10);
      frame.lineStyle(2, 0x6e573a).strokeRoundedRect(0, 0, w, 94, 10);
      parent.add(frame);
      const ground = scene.add
        .tileSprite(w / 2, 47, w - 16, 78, tilesetTexture(1), WALL_FRAMES.grass)
        .setTileScale(0.42)
        .setTint(terrain === 'forest' ? 0x8da470 : 0xbfc9a0);
      parent.add(ground);
      const fort = scene.add.container(w / 2 - 18, 46).setScale(0.24, 0.18);
      parent.add(fort);
      const pieces = fieldFort(terrain, level);
      for (const p of pieces.filter((p) => p.row < 10 || p.kind === 'moat')) {
        fort.add(paintTownFort(scene, (p.col - 10) * CELL, (p.row - 10) * CELL, { ...p, faction: 'blue' }));
      }
      parent.add(
        scene.add
          .image(w / 2 - 23, 70, buildingTexture('blue', 'tower'))
          .setOrigin(0.5, 1)
          .setScale(0.32),
      );
      const front = scene.add.container(fort.x, fort.y).setScale(fort.scaleX, fort.scaleY);
      parent.add(front);
      for (const p of pieces.filter((p) => p.row >= 10 && p.kind !== 'moat')) {
        front.add(paintTownFort(scene, (p.col - 10) * CELL, (p.row - 10) * CELL, { ...p, faction: 'blue' }));
      }
      const x = w - 41;
      parent.add(scene.add.image(x, 38, iconKey(ICON.shield)).setDisplaySize(40, 40));
      parent.add(
        kitText(scene, x, 65, String(troops), { size: 19, bold: true, align: 'center', color: '#fff2d4' }),
      );
    },
  };
}

function terrainLine(terrain: TerrainId) {
  const unit = terrain === 'river' || terrain === 'mountain' ? 'spearman' : 'archer';
  const post = fieldDeployment(terrain, { [unit]: 1 }, 'auto').find((p) => p.units[unit]);
  if (!post) return '';
  const bonus = ((positionEffect(post.kind, unit)?.damagePermille ?? 1000) - 1000) / 10;
  const troops = unit === 'archer' ? 'الرماة' : 'حاملي الرمح';
  return bonus ? `الأرض: ${FIELD_POSITIONS[post.kind].nameAr} بيقوّي ${troops} ${ltr(`+${bonus}%`)}` : '';
}

export function regionDefenceBlocks(
  state: KingdomState,
  kingdom: KingdomView,
  map: MapView,
  region: KingdomView['regions'][number],
  level: number,
  troops: number,
): Block[] {
  const { id, terrain } = region;
  const { now, busy, run } = state;
  const closed =
    now < kingdom.season.startsAt || now >= kingdom.season.endsAt || kingdom.season.status === 'ended';
  const step = REGION_DEFENCE.garrisonStep;
  const stationed = kingdom.armies.filter(
    (a) => a.status === 'stationed' && a.regionId && unitTotal(a.units) > 0,
  );
  const otherRegions = new Set(
    stationed.flatMap((a) => (a.regionId && a.regionId !== id ? [a.regionId] : [])),
  );
  const onSite = stationed.find((a) => a.regionId === id);
  const options = (from: string, to: string, units: NonNullable<typeof onSite>['units']) => {
    const sent = splitUnitCount(units, step);
    const route = routePreview(map, from, to, sent, now);
    if (!route || route.blockedAt || route.arrivesAt === null) return [];
    return [{ from, to, units: sent, hours: route.hours, arrivesAt: route.arrivesAt }];
  };
  const nearest = (a: { hours: number; from: string; to: string }, b: typeof a) =>
    a.hours - b.hours || a.from.localeCompare(b.from) || a.to.localeCompare(b.to);
  const add = stationed
    .flatMap((army) =>
      army.regionId && otherRegions.has(army.regionId) ? options(army.regionId, id, army.units) : [],
    )
    .sort(nearest)[0];
  const remove = onSite
    ? ([...otherRegions].flatMap((to) => options(id, to, onSite.units)).sort(nearest)[0] ??
      (kingdom.capitalRegionId ? options(id, kingdom.capitalRegionId, onSite.units)[0] : undefined))
    : undefined;
  const move = (march: NonNullable<typeof add>) =>
    void run(() => api.march(kingdom.id, march.from, march.to, march.units));
  const moving = kingdom.armies.flatMap((a) => {
    if (a.status !== 'marching' || a.arrivesAt === null) return [];
    const inbound = a.targetRegionId === id;
    const outbound = a.path?.[0] === id && kingdom.regions.some((r) => r.id === a.targetRegionId);
    if (!inbound && !outbound) return [];
    return [`${unitTotal(a.units)} جندي ${inbound ? 'جايين' : 'راجعين'} · ${formatGameTime(a.arrivesAt)}`];
  });
  const next = add ?? remove;

  const work = kingdom.queue.find((q) => q.regionId === id && q.type === 'fort');
  const plan = planBuild({
    type: 'fort',
    region: { ...region, isCapital: false },
    buildings: kingdom.buildings,
    queue: kingdom.queue,
    timeFactor: kingdom.bonuses?.buildTimeFactor ?? 1,
  });
  const have = {
    food: currentAmount(kingdom.resources.food, now),
    wood: currentAmount(kingdom.resources.wood, now),
    stone: currentAmount(kingdom.resources.stone, now),
    iron: currentAmount(kingdom.resources.iron, now),
    gold: currentAmount(kingdom.resources.gold, now),
    horses: currentAmount(kingdom.resources.horses, now),
  };
  const missing = plan.ok ? shortfall(have, plan.cost) : [];
  const wall = level ? `${wallName(level)} (${level})` : 'مفيش سور';
  const cost = plan.ok
    ? Object.entries(plan.cost)
        .map(([resource, amount]) => `${amount} ${resourceName(resource as keyof typeof plan.cost)}`)
        .join(' · ')
    : '';
  const wallLine = work
    ? work.completesAt === null
      ? 'في طابور البنا'
      : `يخلص ${formatGameTime(work.completesAt)}`
    : plan.ok
      ? `${cost} · ${formatDuration(DEMO ? DEMO_BUILD_MS : plan.seconds * 1000)}${missing.length ? ` · ناقصك ${missing.map(resourceName).join(' و')}` : ''}`
      : ERROR_MESSAGES[plan.error];
  const stance = region.fieldOrders?.stance ?? 'hold';
  const terrainEffect = terrainLine(terrain);
  return [
    portrait(terrain, level, troops),
    {
      k: 'chips',
      items: [
        { label: `الحامية ${troops}` },
        {
          label: `زوّد ${ltr(`+${add ? unitTotal(add.units) : step}`)}`,
          disabled: busy || closed || !add,
          onTap: () => {
            if (add) move(add);
          },
        },
        {
          label: `رجّع ${ltr(`−${remove ? unitTotal(remove.units) : step}`)}`,
          disabled: busy || closed || !remove,
          onTap: () => {
            if (remove) move(remove);
          },
        },
      ],
    },
    ...moving.map((text): Block => ({ k: 'text', size: 14, tone: 'good', text })),
    ...(!moving.length && next
      ? [
          {
            k: 'text',
            size: 14,
            tone: 'muted',
            text: `${add ? 'التعزيز يوصل' : 'الرجوع يوصل'} ${formatGameTime(next.arrivesAt)}`,
          } satisfies Block,
        ]
      : []),
    {
      k: 'row',
      title: wall,
      subtitle: wallLine,
      h: 65,
      icon: iconKey(ICON.hammer),
      ...(plan.ok && !missing.length && !busy && !closed ? { value: level ? 'طوّر' : 'ابني' } : {}),
      ...(plan.ok && !missing.length && !busy && !closed
        ? { onTap: () => void run(() => api.build(kingdom.id, id, 'fort'), false) }
        : {}),
    },
    {
      k: 'chips',
      tiles: true,
      items: FIELD_STANCES.filter((s) => !validateRegionFieldOrders(terrain, { stance: s })).map((s) => {
        const { label, icon, symbol } = STANCES[s];
        const tile = { label, ...(icon ? { icon } : {}), ...(symbol ? { symbol } : {}) };
        return {
          ...tile,
          on: s === stance,
          disabled: busy || closed,
          onTap: () => {
            if (s !== stance) void run(() => api.setRegionField(kingdom.id, id, { stance: s }));
          },
        };
      }),
    },
    { k: 'text', size: 15, text: STANCES[stance].text },
    {
      k: 'text',
      tone: troops ? 'good' : 'muted',
      text: troops
        ? `يصمد قدام حوالي ${defenceEstimate({ terrain, troops, fortLevel: level })} جندي`
        : 'مفيش حامية: أي جيش ياخده',
    },
    ...(terrainEffect ? [{ k: 'text', size: 14, tone: 'muted', text: terrainEffect } satisfies Block] : []),
    ...(state.actionError
      ? [{ k: 'text', size: 14, tone: 'bad', text: state.actionError } satisfies Block]
      : []),
  ];
}
