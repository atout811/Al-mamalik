/**
 * The region card: a bottom sheet with the region's owner, terrain, richness, sites and stars, and free slots.
 * What is hidden by the fog says so. Your own region adds the build rows and the queue (step 4, `buildCard.ts`).
 */
import { decreeMultiplier, type MapViewRegion, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch, type BannerColor } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { flagKey } from '../screens/roomArt.ts';
import { dangerChip } from './buildUi.ts';
import { queueBlocks, siteRows, slotRows, type BuildUi } from './buildCard.ts';
import { garrisonBlocks, trainBlocks, type TrainUi } from './trainCard.ts';
import type { AttackOption } from './marchView.ts';
import {
  COLOR_FACTION,
  ensureSiteTextures,
  RICHNESS_NAME,
  SITE_ICON,
  SITE_NAME,
  STAR_EMPTY_KEY,
  STAR_KEY,
  TERRAIN_NAME,
} from './siteArt.ts';

/** Ribbon row nearest each of the 12 player colours (the pack has blue, red, yellow, purple; black is neutral). */
const RIBBON_FOR_COLOR: readonly BannerColor[] = [
  'blue',
  'red',
  'yellow',
  'purple',
  'yellow',
  'red',
  'red',
  'blue',
  'blue',
  'yellow',
  'red',
  'red',
];

/** The card never covers more than this share of the screen: the dimmed map stays visible above it. */
const SHEET_MAX = 0.7;
/** Your own region holds the build rows: a taller sheet, the map still shows above it. */
const OWN_SHEET_MAX = SHEET_MAX;
const ROW_H = 54;
const ROW_GAP = 8;

/** Whose land: flag in the owner colour, name, and what it is to you (ink, readable: you decide from it). */
function ownerRow(who: string, role: string, color: number | null): Block {
  const h = 64;
  return {
    k: 'custom',
    h,
    sig: `owner:${who}:${role}:${color}`,
    draw: ({ scene, parent, w }) => {
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      if (color !== null) row.add(scene.add.image(w - 30, h / 2, flagKey(scene, color)).setScale(0.5));
      const x = color !== null ? w - 56 : w - 16;
      const width = x - 12;
      const name = kitText(scene, x, 22, who, { size: 17, bold: true }).setOrigin(1, 0.5);
      if (name.width > width) name.setScale(width / name.width);
      row.add(name);
      row.add(
        kitText(scene, x, 46, role, { size: 14, bold: true, color: COLORS.ink, width }).setOrigin(1, 0.5),
      );
      parent.add(row);
    },
  };
}

function sitesBlock(region: MapViewRegion): Block {
  const sites = region.sites ?? [];
  return {
    k: 'custom',
    h: Math.max(1, sites.length) * (ROW_H + ROW_GAP) - ROW_GAP,
    sig: `sites:${region.id}:${JSON.stringify(sites)}`,
    draw: ({ scene, parent, w }) => {
      ensureSiteTextures(scene);
      if (!sites.length) {
        parent.add(kitText(scene, w - 14, ROW_H / 2, 'مفيش مواقع هنا', { size: 15, color: COLORS.inkSoft }));
        return;
      }
      sites.forEach((s, i) => {
        const y = i * (ROW_H + ROW_GAP);
        const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, ROW_H, 0.5)]);
        const icon = SITE_ICON[s.kind];
        if (scene.textures.exists(icon.key)) {
          const img = scene.add.image(w - 32, ROW_H / 2 + 6, icon.key, icon.frame ?? 0).setOrigin(0.5, 0.7);
          img.setScale((36 / Math.max(img.width, img.height)) * (s.kind === 'forest' ? 1.4 : 1));
          row.add(img);
        }
        row.add(
          kitText(scene, w - 62, ROW_H / 2, SITE_NAME[s.kind], { size: 17, bold: true }).setOrigin(1, 0.5),
        );
        // Stars on the end side, read right to left like the name.
        for (let k = 0; k < 3; k++) {
          row.add(
            scene.add
              .image(22 + (2 - k) * 22, ROW_H / 2, k < s.stars ? STAR_KEY : STAR_EMPTY_KEY)
              .setDisplaySize(20, 20),
          );
        }
        parent.add(row);
      });
    },
  };
}

/** The attack action on land that is not mine: a red button, or the reason in words (with a shortcut). */
function attackBlocks(
  f: NonNullable<NonNullable<Parameters<typeof regionCardModel>[5]>['foreign']>,
): Block[] {
  const out: Block[] = [];
  if (f.option.kind === 'attack')
    out.push(
      { k: 'button', label: 'هاجم الأرض دي', color: 'red', onTap: f.onAttack },
      {
        k: 'text',
        text: `الجيش يطلع من ${f.option.fromName} (تقدر تغيّرها في الخطوة الجاية).`,
        tone: 'muted',
        size: 14,
      },
    );
  else if (f.option.kind === 'no_troops')
    out.push(
      { k: 'text', text: 'مفيش جنود في أرضك اللي جنبها — درّب في الثكنة.', tone: 'bad', size: 14 },
      { k: 'button', label: 'روح للثكنة', onTap: f.onTrain },
    );
  else
    out.push({
      k: 'text',
      text: 'مفيش أرض ليك جنبها: لازم توصل لها بأرض من أرضك الأول.',
      tone: 'bad',
      size: 14,
    });
  if (f.truce && f.option.kind === 'attack')
    out.push({
      k: 'text',
      text: `الهدنة دلوقتي: الجيش هيقف لحد ${arDigits(9)} الصبح.`,
      tone: 'gold',
      size: 14,
    });
  return out;
}

export function regionCardModel(
  map: SeasonMapView,
  regionId: string,
  onClose: () => void,
  /** Your own region's build controls; absent for a member without a kingdom. */
  build?: BuildUi & { now: number },
  /** Your own region's army controls (train, garrison, move troops). */
  train?: TrainUi,
  /** Step 9: send an army from here (own region) or at this land (from a region that reaches it). */
  war?: {
    onAttack?: () => void;
    danger?: string;
    /** Land that is not mine: the attack action, or why there is none (never hidden). */
    foreign?: {
      option: AttackOption;
      onAttack: () => void;
      onTrain: () => void;
      /** Info only: an army sent now waits for the end of the night truce. */
      truce: boolean;
    };
  },
  /** Own region card: the pinned [بناء] [تدريب] [هجوم] bar scrolls the card or opens the attack. */
  jump?: {
    scrollTo?: { id: string; n: number };
    onJump: (id: 'build' | 'train') => void;
    onNoTroops: () => void;
  },
  politics: readonly Block[] = [],
): PanelModel | null {
  const r = map.regions.find((x) => x.id === regionId);
  if (!r) return null;
  const owner = r.ownerId ? map.kingdoms.find((k) => k.id === r.ownerId) : undefined;
  const mine = !!owner && owner.id === map.myKingdomId;
  const color: BannerColor = owner ? (RIBBON_FOR_COLOR[owner.color % 12] ?? 'blue') : 'black';

  if (r.fog === 'unseen') {
    return {
      siteArt: true,
      maxHeight: SHEET_MAX,
      onClose,
      blocks: [
        { k: 'title', text: r.isCapital && owner ? `عاصمة ${owner.name}` : 'أرض مجهولة', color },
        ...politics,
        {
          k: 'text',
          text: 'محدش من مملكتك شاف الأرض دي لسه. لما توصل أرضك لجنبها هتبان مواقعها ونجومها.',
          tone: 'muted',
        },
      ],
    };
  }

  const who = owner ? (mine ? `${owner.name} · إنت` : owner.name) : 'قطاع طرق';
  const role = mine
    ? r.isCapital
      ? 'عاصمتك'
      : 'أرضك'
    : owner
      ? r.isCapital
        ? 'عاصمة مملكته'
        : 'أرض مملكة تانية'
      : 'أرض محايدة: لازم تهزمهم الأول علشان تاخدها';
  const chips = [
    r.terrain ? { label: TERRAIN_NAME[r.terrain] } : null,
    r.richness ? { label: `أرض ${RICHNESS_NAME[r.richness]}` } : null,
    r.slotCount !== null ? { label: `خانات فاضية ${arDigits(r.slotCount)}` } : null,
  ].filter((x): x is { label: string } => x !== null);

  const sitesCard: Block = { k: 'card', title: 'المواقع', children: [sitesBlock(r)] };
  const blocks: Block[] = [
    { k: 'title', text: r.name ?? 'أرض', color },
    { k: 'chips', items: chips },
    ownerRow(who, role, owner?.color ?? null),
    ...politics,
    sitesCard,
  ];
  if (r.fog === 'remembered') {
    blocks.splice(2, 0, {
      k: 'text',
      text: 'دي آخر صورة شفتها للأرض دي. ممكن تكون اتغيرت من ساعتها.',
      tone: 'muted',
      size: 14,
    });
  }
  if (war?.danger) blocks.splice(2, 0, dangerChip(war.danger));
  if (mine && build) {
    blocks.splice(blocks.length - 1, 1);
    if (r.economy && !r.economy.supplied)
      blocks.splice(2, 0, dangerChip('مقطوع عن العاصمة، بيطلّع نص إنتاجه'));
    blocks.push(
      { k: 'heading', text: 'المواقع', anchor: 'build' },
      siteRows(r, build, build.now),
      { k: 'heading', text: 'خانات البنا' },
      slotRows(r, build, build.now),
      { k: 'heading', text: 'طابور البنا' },
      ...queueBlocks(map, build),
    );
    if (train) blocks.push(...trainBlocks(r, train));
  }
  if (mine && train) {
    if (train.onFormation)
      blocks.push({
        k: 'row',
        title: 'التشكيلة',
        subtitle: 'رتّب الفرق اللي بتدافع عن الإقليم',
        value: '‹',
        h: 64,
        onTap: train.onFormation,
      });
    blocks.push(...garrisonBlocks(map, r, train));
    if (war?.onAttack)
      blocks.push({ k: 'button', label: 'هجوم: ابعت جيش من هنا', color: 'red', onTap: war.onAttack });
  } else if (mine) {
    const troops = Object.values(r.garrison ?? {}).reduce((s, n) => s + (n ?? 0), 0);
    blocks.push({
      k: 'card',
      title: 'الحامية',
      children: [
        {
          k: 'text',
          text: troops ? `${arDigits(troops)} جندي` : 'مفيش جنود هنا لسه.',
          tone: troops ? 'ink' : 'muted',
        },
      ],
    });
  } else {
    blocks.push({
      k: 'text',
      text: owner
        ? 'المباني والحامية ما بيبانوش غير بالاستطلاع.'
        : 'قطاع الطرق قوتهم على قد غنى الأرض. عددهم ما بيبانش غير بالاستطلاع.',
      tone: 'muted',
      size: 14,
    });
    if (war?.foreign) {
      blocks.splice(blocks.indexOf(sitesCard), 0, ...attackBlocks(war.foreign));
    }
  }
  return {
    siteArt: true,
    ...(build ? { buildingArt: build.faction, unitArt: build.faction } : {}),
    maxHeight: mine && build ? OWN_SHEET_MAX : SHEET_MAX,
    onClose,
    blocks,
    ...(mine && build && jump
      ? {
          topBar: [
            {
              k: 'buttons' as const,
              items: [
                { label: 'بناء', color: 'blue' as const, onTap: () => jump.onJump('build') },
                { label: 'تدريب', color: 'blue' as const, onTap: () => jump.onJump('train') },
                {
                  label: 'هجوم',
                  color: 'red' as const,
                  onTap: () => (war?.onAttack ? war.onAttack() : jump.onNoTroops()),
                },
              ],
            },
          ],
          ...(jump.scrollTo ? { scrollTo: jump.scrollTo } : {}),
        }
      : {}),
  };
}

/**
 * My capital's card with every control inert, for the panel pool to draw once off screen before the first tap
 * (see `warmPanelPool`). Without a kingdom or a stockpile: only the art of my colour is named.
 */
export function warmRegionCard(map: SeasonMapView, now: number): PanelModel {
  const color = map.kingdoms.find((k) => k.id === map.myKingdomId)?.color ?? 0;
  const faction = COLOR_FACTION[color % 12] ?? 'blue';
  const capital = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId;
  const economy = map.economy;
  const art: PanelModel = { blocks: [], siteArt: true, buildingArt: faction, unitArt: faction };
  if (!capital || !economy) return art;
  const noop = () => undefined;
  const card = regionCardModel(
    map,
    capital,
    noop,
    {
      economy,
      durationMultiplier: decreeMultiplier(map.decree ?? null, 'build'),
      faction,
      now,
      openSlot: null,
      confirmCancel: null,
      busy: false,
      onSite: noop,
      onSlot: noop,
      onOpenSlot: noop,
      onCancel: noop,
      onExplain: noop,
    },
    {
      economy,
      durationMultiplier: decreeMultiplier(map.decree ?? null, 'train'),
      faction,
      now,
      busy: false,
      unit: null,
      count: 1,
      confirmCancel: null,
      move: { open: false, to: null, counts: {} },
      onPick: noop,
      onCount: noop,
      onTrain: noop,
      onCancel: noop,
      onMoveOpen: noop,
      onMoveTo: noop,
      onMoveCount: noop,
      onMove: noop,
      onExplain: noop,
      onFormation: noop,
    },
    { onAttack: noop },
    { onJump: noop, onNoTroops: noop },
  );
  return card ?? art;
}
