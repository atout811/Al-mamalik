/**
 * The region card: a bottom sheet for any tapped region on the map.
 * - Own regions use the unified 3-tab sheet (`الأرض والبناء` · `التدريب` · `الجيش`) with a pinned
 *   3-tab bar, 2×2 empty-slot builder, zero-scroll trainer, and army/defence actions.
 * - Foreign, bandit, and unseen regions show fog/politics/scouting/attack details.
 */
import {
  WAR_RULES,
  decreeMultiplier,
  type KingdomEconomyView,
  type MapViewRegion,
  type SeasonMapView,
} from '@mamalik/shared';
import { formatDeadline } from '../format.ts';
import { gameNow } from './gameClock.ts';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch, type BannerColor } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { flagKey } from '../screens/roomArt.ts';
import { dangerChip } from './buildUi.ts';
import { denCard } from './denCard.ts';
import type { LandmarkCard } from './landmarkCard.ts';
import { arrivalText, type AttackOption } from './marchView.ts';
import {
  buildTabBlocks,
  defenceLabel,
  regionTabsBar,
  type RegionBuildUi,
  type RegionTab,
} from './regionBuildCard.ts';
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
import { garrisonBlocks, trainBlocks, type TrainUi } from './trainCard.ts';
import { countTotal } from './trainView.ts';
import type { Faction } from '../ui/gameArt.ts';

/** What the card needs of the build state: the stockpile, art colour and busy flag. */
export type BuildUi = {
  economy: KingdomEconomyView;
  durationMultiplier?: number;
  faction: Faction;
  busy: boolean;
};

/** Ribbon row nearest each of the 20 player colours (the ribbon sheet has blue, red, yellow, purple; black is neutral). */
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
  'blue',
  'blue',
  'purple',
  'yellow',
  'purple',
  'purple',
  'blue',
  'red',
];

/** Foreign/unseen cards keep more of the dimmed map visible above them. */
const SHEET_MAX = 0.7;
const OWN_SHEET_MAX = 0.8;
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
  else if (f.option.kind === 'era_peace')
    out.push({
      k: 'text',
      text: `عصر الأرض: مفيش هجوم بين الممالك. الحرب بتفتح ${arDigits(formatDeadline(f.option.until, gameNow()))}.`,
      tone: 'gold',
      size: 14,
    });
  else if (f.option.kind === 'armies_unavailable')
    out.push(
      {
        k: 'text',
        text: 'مفيش جيش جاهز في إقليم يقدر يوصل للأرض دي. شوف جيوشك وتحركاتها والاحتياطي.',
        tone: 'bad',
        size: 14,
      },
      { k: 'button', label: 'شوف جيوشك', onTap: f.onArmies ?? f.onTrain },
    );
  else if (f.option.kind === 'no_troops')
    out.push(
      { k: 'text', text: 'مفيش جنود في أرضك اللي جنبها — درّب في الثكنة.', tone: 'bad', size: 14 },
      { k: 'button', label: 'روح للثكنة', onTap: f.onTrain },
    );
  else if (f.option.kind === 'army_sent')
    out.push(
      {
        k: 'text',
        text: `جيشك في الطريق ليها${f.option.arrivesAt ? `، يوصل ${arrivalText(f.option.arrivesAt, gameNow())}` : ''}. تقدر تبعت غيره بعد ما معركته تخلص.`,
        tone: 'gold',
        size: 14,
      },
      { k: 'button', label: 'شوف جيوشك', onTap: f.onArmies ?? f.onTrain },
    );
  else if (f.option.kind === 'reserved')
    out.push({
      k: 'text',
      text: `محجوزة لمملكة ${f.option.owner} من أول الموسم، ومفيش مملكة تانية تقدر تاخدها.`,
      tone: 'gold',
      size: 14,
    });
  else if (f.option.kind === 'mountains')
    out.push({
      k: 'text',
      text: 'بينكم جبل: مفيش طريق من أرضك ليها. علشان تهاجمها لازم توصل لها من ناحية تانية.',
      tone: 'bad',
      size: 14,
    });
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
      text: f.pacedTruce
        ? `هدنة الليل شغالة: لو بعت هجوم على لاعب وهيوصل قبل ${arDigits(9)} الصبح، المعركة تبدأ الساعة ${arDigits(9)}.`
        : `الهدنة دلوقتي: الجيش هيقف لحد ${arDigits(9)} الصبح.`,
      tone: 'gold',
      size: 14,
    });
  return out;
}

export type OwnRegionTabsUi = {
  tab: RegionTab;
  onTab: (t: RegionTab) => void;
  buildUi: RegionBuildUi;
  /** Seasons with the war rules: turn the walk-in of soldiers from inside on or off. */
  onRefill?: (on: boolean) => void;
};

export function regionCardModel(
  map: SeasonMapView,
  regionId: string,
  onClose: () => void,
  /** Your own region's build controls; absent for a member without a kingdom. */
  build?: BuildUi & { now: number },
  /** Your own region's army controls (train, reserve). */
  train?: TrainUi,
  /** Step 9: send an army from here (own region) or at this land (from a region that reaches it). */
  war?: {
    onMove?: () => void;
    onAttack?: () => void;
    onArmies?: () => void;
    danger?: string;
    /** Land that is not mine: the attack action, or why there is none (never hidden). */
    foreign?: {
      option: AttackOption;
      onAttack: () => void;
      onTrain: () => void;
      onArmies?: () => void;
      /** Info only: an army sent now waits for the end of the night truce. */
      truce: boolean;
      /** A paced season: only attacks on players wait, nobody halts on the road. */
      pacedTruce?: boolean;
    };
  },
  /** Own region card: jump helpers + fallback when no troops exist. */
  jump?: {
    scrollTo?: { id: string; n: number };
    onJump: (id: 'train') => void;
    onNoTroops: () => void;
  },
  politics: readonly Block[] = [],
  ownTabs?: OwnRegionTabsUi,
  aid: readonly Block[] = [],
  /** The castle or a tower stands here (`landmarkCard.ts`). */
  landmark?: LandmarkCard | null,
): PanelModel | null {
  const r = map.regions.find((x) => x.id === regionId);
  if (!r) return null;
  const owner = r.ownerId ? map.kingdoms.find((k) => k.id === r.ownerId) : undefined;
  const mine = !!owner && owner.id === map.myKingdomId;
  const color: BannerColor = owner
    ? (RIBBON_FOR_COLOR[owner.color % RIBBON_FOR_COLOR.length] ?? 'blue')
    : 'black';

  if (r.fog === 'unseen') {
    return {
      siteArt: true,
      ...(landmark ? { landmarkArt: true } : {}),
      maxHeight: SHEET_MAX,
      onClose,
      blocks: [
        {
          k: 'title',
          text: r.isCapital && owner ? `عاصمة ${owner.name}` : (landmark?.title ?? 'أرض مجهولة'),
          color,
        },
        ...(landmark?.blocks ?? []),
        ...politics,
        ...aid,
        {
          k: 'text',
          text: 'محدش من مملكتك شاف الأرض دي لسه. لما توصل أرضك لجنبها هتبان مواقعها ونجومها.',
          tone: 'muted',
        },
      ],
    };
  }

  // Own region: unified 3-tab sheet (الأرض والبناء · التدريب · الجيش)
  if (mine && build && ownTabs) {
    const tab = ownTabs.tab;
    const buildBadge = build.economy.queue.filter((q) => q.regionId === r.id).length;
    const trainBadge = build.economy.training.filter((t) => t.regionId === r.id).length;
    const armyCount = countTotal(r.garrison ?? {});

    const blocks: Block[] = [];
    if (war?.danger) blocks.push(dangerChip(war.danger));

    if (tab === 'build') {
      if (landmark) blocks.push(...landmark.blocks);
      blocks.push(...buildTabBlocks(r, ownTabs.buildUi));
    } else if (tab === 'train') {
      if (train) blocks.push(...trainBlocks(r, train));
    } else {
      blocks.push(...aid);
      if (train) {
        blocks.push(...garrisonBlocks(map, r, train));
        if (r.isCapital && train.v6) {
          blocks.push({ k: 'button', label: 'تطوير الجنود', color: 'blue', onTap: train.v6.onUpgrades });
        }
        if (train.onFormation) {
          blocks.push({
            k: 'button',
            label: defenceLabel(map.season.assault === true),
            color: 'blue',
            onTap: train.onFormation,
          });
          if (map.season.battleKit && !map.season.assault)
            blocks.push({
              k: 'text',
              text: 'ومن جوّه «تجهيز»: ميزة الدفاع والفخ.',
              tone: 'muted',
              center: true,
            });
        }
        if (war?.onMove) {
          blocks.push({ k: 'button', label: 'تحريك قوات لإقليم تاني', color: 'blue', onTap: war.onMove });
        }
        if (war?.onAttack) {
          blocks.push({ k: 'button', label: 'هجوم: ابعت قوات من هنا', color: 'red', onTap: war.onAttack });
        } else {
          blocks.push({
            k: 'button',
            label: 'هجوم: درّب جنود الأول',
            color: 'grey',
            onTap: () => {
              jump?.onNoTroops();
              ownTabs.onTab('train');
            },
          });
        }
        if (ownTabs.onRefill) {
          const on = !r.refillOff;
          const set = ownTabs.onRefill;
          blocks.push(
            { k: 'heading', text: 'جنود من جوه المملكة' },
            {
              k: 'chips',
              even: true,
              items: [
                { label: 'يكمّلوا لوحدهم', on, onTap: () => !on && set(true) },
                { label: 'مقفول', on: !on, onTap: () => on && set(false) },
              ],
            },
            {
              k: 'text',
              text: `لو جيش جاي عليك أو بعد ما تصد هجوم، بيمشي جنود من أقرب أقاليمك الداخلية لحد ما يبقى هنا ${arDigits(WAR_RULES.refillTo)}. كل إقليم بيسيب عنده ${arDigits(WAR_RULES.refillKeep)}.`,
              tone: 'muted',
              size: 14,
            },
          );
        }
      }
    }

    return {
      title: r.isCapital ? `${r.name ?? 'أرض'} · عاصمتك` : (r.name ?? 'أرضك'),
      siteArt: true,
      ...(landmark ? { landmarkArt: true } : {}),
      buildingArt: build.faction,

      maxHeight: OWN_SHEET_MAX,
      scrollKey: `${r.id}:${tab}`,
      onClose,
      topBar: [
        regionTabsBar({
          tab,
          onTab: ownTabs.onTab,
          buildBadge,
          trainBadge,
          armyCount,
        }),
      ],
      blocks,
    };
  }

  // Fallback / foreign / bandit / observer region card
  const who = owner ? (mine ? `${owner.name} · إنت` : owner.name) : 'قطاع طرق';
  const role = mine
    ? r.isCapital
      ? 'عاصمتك'
      : 'أرضك'
    : owner
      ? r.isCapital
        ? 'عاصمة مملكته'
        : 'أرض مملكة تانية'
      : r.reservedFor
        ? r.reservedFor === map.myKingdomId
          ? 'محجوزة ليك وحدك: اهزمهم وخدها'
          : 'أرض البداية لمملكة تانية'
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
    ...(landmark?.blocks ?? []),
    ...politics,
    ...aid,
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
  if (mine) {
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
    if (r.den) blocks.splice(blocks.indexOf(sitesCard), 0, denCard(r.den));
    else
      blocks.push({
        k: 'text',
        text: owner
          ? 'المباني والحامية ما بيبانوش غير بالاستطلاع.'
          : 'قطاع الطرق قوتهم على قد غنى الأرض. عددهم ما بيبانش غير بالاستطلاع.',
        tone: 'muted',
        size: 14,
      });
    if (war?.foreign && !landmark?.sealed) {
      blocks.splice(blocks.indexOf(sitesCard), 0, ...attackBlocks(war.foreign));
    }
  }
  return {
    siteArt: true,
    ...(landmark ? { landmarkArt: true } : {}),
    ...(build ? { buildingArt: build.faction } : {}),
    maxHeight: SHEET_MAX,
    onClose,
    blocks,
  };
}

/**
 * My capital's card with every control inert, for the panel pool to draw once off screen before the first tap
 * (see `warmPanelPool`). Without a kingdom or a stockpile: only the art of my colour is named.
 */
export function warmRegionCard(map: SeasonMapView, now: number): PanelModel {
  const color = map.kingdoms.find((k) => k.id === map.myKingdomId)?.color ?? 0;
  const faction = COLOR_FACTION[color % COLOR_FACTION.length] ?? 'blue';
  const capital = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId;
  const economy = map.economy;
  const art: PanelModel = { blocks: [], siteArt: true, buildingArt: faction };
  if (!capital || !economy) return art;
  const noop = () => undefined;
  const buildMult = decreeMultiplier(map.decree ?? null, 'build');
  const card = regionCardModel(
    map,
    capital,
    noop,
    {
      economy,
      durationMultiplier: buildMult,
      faction,
      now,
      busy: false,
    },
    {
      economy,
      durationMultiplier: decreeMultiplier(map.decree ?? null, 'train'),
      buildDurationMultiplier: buildMult,
      faction,
      now,
      busy: false,
      color,
      unit: null,
      count: 1,
      confirmCancel: null,
      onPick: noop,
      onCount: noop,
      onTrain: noop,
      onCancel: noop,
      onExplain: noop,
      onFormation: noop,
    },
    { onAttack: noop },
    { onJump: noop, onNoTroops: noop },
    [],
    {
      tab: 'build',
      onTab: noop,
      buildUi: {
        economy,
        durationMultiplier: buildMult,
        faction,
        color,
        now,
        busy: false,
        expandedSlot: null,
        confirmCancel: null,
        onExpandSlot: noop,
        onOrder: noop,
        onCancelBuild: noop,
        onExplain: noop,
        onOpenTrain: noop,
      },
    },
  );
  return card ?? art;
}
