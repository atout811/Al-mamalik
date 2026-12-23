/**
 * The march sheets of the season map (step 9), built only from the panel kit:
 * - the setup sheet: units from the garrison, attack formation, goal (occupy / raid: loot or burn), the arrival
 *   with the truce shift, and the red "ابعت الجيش";
 * - the army sheet for a tapped marker (owner, size, target and time for my own, recall);
 * - the red warning banner under the HUD.
 */
import {
  BATTLE_KIT,
  FORMATION_V6,
  homeGuardSize,
  MARCH_RULES,
  NIGHT_TRUCE,
  realHoursMs,
  type FormationTemplateViewRanks,
  type MapArmyView,
  type MapWarningView,
  type MarchDrag,
  type MarchLeg,
  type RanksFormationSquad,
  type SeasonMapView,
  type SimCounts,
  type SimUnit,
  type AttackBuffId,
  v6BattleTerrain,
  V6_UNIT_NAMES,
  type MarchAmbush,
  type MarchKit,
} from '@mamalik/shared';
import {
  attackBuffChoices,
  planPrepChoices,
  prepChoices,
  prepGold,
  purseText,
  type KitChoice,
  type PrepChoice,
} from '../ui/kitChoices.ts';
import { kitPicker } from '../ui/kitPicker.ts';
import { seasonClock } from './seasonClock.ts';
import { arDigits } from '../digits.ts';
import { isCombatV6, rosterUnits } from '../rules.ts';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { everySecond } from './buildUi.ts';
import { durationText, stockNow } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { chipTime } from './mapArmies.ts';
import {
  activeWarnings,
  arrivalText,
  fillArmy,
  goalsFor,
  leavesEmpty,
  SIZE_NAME,
  stayingHome,
  v6OutcomeHint,
  WARNING_SHEET_MAX_HEIGHT,
} from './marchView.ts';
import { SITE_NAME, TERRAIN_NAME } from './siteArt.ts';
import { countTotal, UNIT_PLURAL } from './trainView.ts';
import { campaignDetail, campaignSide, marchCampaigns } from './campaignCard.ts';
import { unitsLine } from './armyCard.ts';

export type MarchFormation =
  | { kind: 'auto' }
  | { kind: 'template'; id: string }
  /** Tactical Ranks: 1–8 squads totaling up to 100 soldiers in my own deploy half. */
  | { kind: 'squads'; squads: RanksFormationSquad[] };

export type MarchDraft = {
  /** Set when a persistent army (v2.1) is sent: its whole roster goes, from the region it stands in. */
  armyId?: string;
  redirect?: true;
  campaignId?: string | undefined;
  from: string;
  target: string | null;
  counts: SimCounts;
  formation: MarchFormation;
  goal: 'occupy' | 'raid' | null;
  raidAction: 'loot' | 'burn';
  burn: { type: 'site' | 'slot'; position: number } | null;
  preview: {
    arrivesAt: number;
    truceHours: number;
    slow?: MarchDrag;
    legs?: MarchLeg[];
    pactPartner?: string;
    pactId?: string;
    targetIsCore?: true;
  } | null;
  previewFailed: string | null;
  /** The road of the last preview: it stays on the sheet while a new time is being worked out. */
  road?: MarchLeg[] | undefined;
  /** The send would leave the region with no own troops and the player was warned once (second tap sends). */
  confirmEmpty?: boolean;
  /** Seasons with a battle kit: what the army carries, and the tiles whose words are shown. */
  kit?: MarchKit;
  kitSeen?: { buff: AttackBuffId; prep: PrepChoice };
  /** The side ambush holds the preparation slot; its squad (`kit.ambush`) is picked on the board. */
  ambush?: boolean;
};

export type MarchUi = {
  map: SeasonMapView;
  draft: MarchDraft;
  canChangeSource: boolean;
  canChangeTarget: boolean;
  /** The army being sent (army mode): shown as one line instead of the region's unit steppers. */
  army?: MapArmyView;
  templates: readonly FormationTemplateViewRanks[];
  now: number;
  busy: boolean;
  onChooseSource: () => void;
  onChooseTarget: () => void;
  onCount: (u: SimUnit, n: number) => void;
  /** Combat V6 quick fill: replace all counts at once. */
  onFill?: (counts: SimCounts) => void;
  onFormation: (f: MarchFormation) => void;
  onKit?: (kit: MarchKit, seen: NonNullable<MarchDraft['kitSeen']>, ambush: boolean) => void;
  onEditFormation: () => void;
  onCampaign?: (id: string | undefined) => void;
  onGoal: (g: 'occupy' | 'raid') => void;
  onRaidAction: (a: 'loot' | 'burn') => void;
  onBurn: (b: { type: 'site' | 'slot'; position: number }) => void;
  onExplain: (text: string) => void;
  onSend: () => void;
  onClose: () => void;
};

const name = (map: SeasonMapView, id: string | null) =>
  map.regions.find((r) => r.id === id)?.name ?? 'أرض مجهولة';

/** What is still missing before the army can leave, or null when it is ready. */
export function marchBlocker(d: MarchDraft, map: SeasonMapView): string | null {
  if (
    d.armyId &&
    !map.armies.some(
      (a) =>
        a.id === d.armyId &&
        a.mine &&
        (d.redirect ? a.status === 'returning' : a.status === 'idle' && a.regionId === d.from),
    )
  )
    return 'الجيش مش جاهز للهجوم دلوقتي. اختار جيش تاني من جيوشك.';
  const current = d.armyId ? map.armies.find((a) => a.id === d.armyId) : undefined;
  if (current && rosterUnits().some((u) => (current.units?.[u] ?? 0) !== (d.counts[u] ?? 0)))
    return 'عدد جنود الجيش اتغير. اختار الجيش تاني عشان تحدّث التشكيلة.';
  if (!d.target) return 'اختار الأرض اللي هتهجم عليها';
  if (countTotal(d.counts) <= 0) return 'اختار الجنود اللي هيطلعوا';
  const goals = goalsFor(map, d.target);
  if (!d.goal || (d.goal === 'occupy' && !goals.occupy) || (d.goal === 'raid' && !goals.raid))
    return 'اختار الهدف: احتلال ولا غارة';
  if (d.goal === 'raid' && d.raidAction === 'burn' && !d.burn) return 'اختار المبنى اللي هتحرقه';
  if (d.ambush && !d.kit?.ambush) return 'حدّد فرقة الكمين الأول';
  if (!d.preview) return d.previewFailed ?? 'بنحسب وقت الوصول…';
  if (d.campaignId) {
    const campaign = marchCampaigns(map, d.target, gameNow()).find((entry) => entry.id === d.campaignId);
    if (!campaign || campaignSide(campaign, map.myKingdomId).role !== d.goal)
      return 'راجع دورك في الحملة أو اختار هجوم مستقل.';
    if (campaign.clashAt !== d.preview.arrivesAt) return 'الجيش هيوصل في حسم مختلف عن الحملة.';
  }
  return null;
}

/** "إقليم واحد", "إقليمين", "3 أقاليم", "11 إقليم". */
const regionCount = (n: number) =>
  n === 1 ? 'إقليم واحد' : n === 2 ? 'إقليمين' : `${arDigits(n)} ${n <= 10 ? 'أقاليم' : 'إقليم'}`;

/** Every region on the way to the target: its ground, what slows the army there, and the time it takes. */
function roadCard(d: MarchDraft, map: SeasonMapView): Block | null {
  const legs = d.preview?.legs ?? d.road;
  if (!legs?.length || legs.at(-1)?.regionId !== d.target) return null;
  const timed = d.preview?.legs;
  const total = timed?.every((l) => l.ms !== undefined) ? timed.reduce((s, l) => s + (l.ms ?? 0), 0) : null;
  return {
    k: 'card',
    // Parentheses, not "·": beside Arabic digits the dot reads as a zero.
    title: `الطريق: ${regionCount(legs.length)}${total === null ? '' : ` (${durationText(total)})`}`,
    children: legs.map((leg, i): Block => {
      const terrain = map.regions.find((r) => r.id === leg.regionId)?.terrain;
      const ms = timed?.[i]?.ms;
      return {
        k: 'row',
        title: `${name(map, leg.regionId)}${i === legs.length - 1 ? ' (الهدف)' : ''}`,
        subtitle: [
          terrain ? TERRAIN_NAME[terrain] : 'أرض مجهولة',
          ...(leg.river ? ['عبور نهر'] : []),
          ...(leg.river || terrain === 'mountain' ? ['بيبطّأ الجيش'] : []),
        ].join(' · '),
        value: ms === undefined ? (d.preview ? '' : '…') : durationText(ms),
        h: 56,
      };
    }),
  };
}

/** The buff the army carries (free, one) and the preparation bought for this attack (one or none). */
function kitBlocks(ui: MarchUi): Block[] {
  const { map, draft: d } = ui;
  if (!d.kit || !map.season.battleKit) return [];
  const { kit } = d;
  const ambush = !!d.ambush;
  const picked: PrepChoice | null = ambush ? 'side_ambush' : kit.prep;
  const seen = d.kitSeen ?? { buff: kit.buff, prep: picked ?? 'war_drums' };
  const ground = v6BattleTerrain(map.regions.find((r) => r.id === d.target)?.terrain);
  const free = map.expedition?.freeKits ?? 0;
  const gold = goldInStock(map, ui.now);
  return [
    { k: 'heading', text: 'ميزة الهجوم' },
    ...kitPicker('attack', attackBuffChoices(), seen.buff, kit.buff, (c) =>
      ui.onKit?.({ ...kit, buff: c.id }, { ...seen, buff: c.id }, ambush),
    ),
    { k: 'heading', text: `التجهيزة · ${purseText(gold, free)}` },
    ...kitPicker(
      'prep',
      map.season.battlePlan ? planPrepChoices(free, ground) : (prepChoices(free) as KitChoice<PrepChoice>[]),
      seen.prep,
      picked,
      (c) => {
        const next = { ...seen, prep: c.id };
        const bare: MarchKit = { buff: kit.buff, prep: null };
        if (picked === c.id) return ui.onKit?.(bare, next, false);
        if (!free && prepGold(c.id) > gold) {
          ui.onKit?.(kit, next, ambush);
          ui.onExplain('دهبك مش مكفّي التجهيزة دي');
          return;
        }
        ui.onKit?.(c.id === 'side_ambush' ? bare : { ...bare, prep: c.id }, next, c.id === 'side_ambush');
      },
    ),
    ...(ambush
      ? [
          {
            k: 'button' as const,
            label: kit.ambush ? ambushText(kit.ambush) : 'حدّد فرقة الكمين',
            color: kit.ambush ? ('grey' as const) : ('blue' as const),
            onTap: ui.onEditFormation,
          },
        ]
      : []),
    {
      k: 'text',
      text: picked
        ? `${free ? 'التجهيزة دي ببلاش من الأطلال' : `هتدفع ${arDigits(prepGold(picked))} دهب لما الجيش يطلع`}، ومش هترجع حتى لو رجّعته.`
        : 'التجهيزة اختيارية، وبتخلص مع الهجمة.',
      size: 14,
      tone: picked ? 'gold' : 'muted',
      center: true,
    },
  ];
}

/** "في الكمين: 15 برق من الشمال". */
export const ambushText = (a: MarchAmbush): string =>
  `في الكمين: ${arDigits(a.count)} ${V6_UNIT_NAMES[a.unit].pluralAr} من ${a.side === 'left' ? 'الشمال' : 'اليمين'}`;

export const goldInStock = (map: SeasonMapView, now: number): number =>
  map.economy ? (stockNow(map.economy, now).find((s) => s.id === 'gold')?.amount ?? 0) : 0;

/** The setup sheet, opened once a target is picked on the map. */
export function marchSheet(ui: MarchUi): PanelModel {
  const { map, draft: d } = ui;
  const from = map.regions.find((r) => r.id === d.from);
  const target = map.regions.find((r) => r.id === d.target);
  const owner = target?.ownerId ? map.kingdoms.find((k) => k.id === target.ownerId) : undefined;
  const blocks: Block[] = [
    { k: 'title', text: `هجوم على ${name(map, d.target)}`, color: 'red' },
    {
      k: 'text',
      text: owner
        ? `أرض ${owner.name}${target?.isCapital ? '، وده عاصمته: غارة بس' : ''}`
        : 'أرض قطاع طرق: لو كسبت تبقى بتاعتك',
      size: 14,
      tone: 'muted',
    },
  ];
  if (!ui.army) blocks.push({ k: 'text', text: 'الجيش طالع من ' + name(map, d.from), size: 14 });
  if (ui.canChangeTarget || ui.canChangeSource) {
    blocks.push({
      k: 'chips',
      items: [
        ...(ui.canChangeTarget ? [{ label: 'غيّر الهدف', on: false, onTap: ui.onChooseTarget }] : []),
        ...(ui.canChangeSource ? [{ label: 'غيّر إقليم الانطلاق', on: false, onTap: ui.onChooseSource }] : []),
      ],
    });
  }

  const campaigns = d.redirect ? [] : marchCampaigns(map, d.target, ui.now);
  if (campaigns.length || d.campaignId) {
    blocks.push({
      k: 'card',
      title: 'المشاركة في حملة',
      children: [
        ...campaigns.map((campaign): Block => ({
          k: 'row',
          title: campaignDetail(campaign, map, ui.now),
          value: campaign.id === d.campaignId ? '✓' : '',
          wrapTitle: true,
          h: 68,
          onTap: () => {
            if (!ui.busy) ui.onCampaign?.(campaign.id);
          },
        })),
        {
          k: 'button',
          label: 'هجوم مستقل',
          color: d.campaignId ? 'grey' : 'blue',
          disabled: ui.busy,
          onTap: () => ui.onCampaign?.(undefined),
        },
      ],
    });
  }
  const road = roadCard(d, map);
  if (road) blocks.push(road);
  blocks.push({ k: 'heading', text: 'الجنود' });
  if (!ui.army && isCombatV6() && rosterUnits().some((u) => (from?.garrison?.[u] ?? 0) > 0)) {
    const full = fillArmy(from?.garrison ?? {});
    blocks.push({
      k: 'chips',
      liveKey: 'march-fill',
      items: [
        {
          label: `املا ${arDigits(countTotal(full))}`,
          on: false,
          onTap: () => ui.onFill?.(full),
        },
        { label: 'صفّر', on: false, onTap: () => ui.onFill?.({}) },
      ],
    });
  }
  let any = false;
  if (ui.army)
    blocks.push({
      k: 'card',
      title: ui.army.name ?? 'الجيش',
      children: [
        { k: 'text', text: `${arDigits(countTotal(d.counts))} جندي: ${unitsLine(d.counts)}`, size: 15 },
        {
          k: 'text',
          text: d.redirect
            ? 'الجيش كله هيهاجم من مكانه على الطريق.'
            : `طالع من ${name(map, d.from)}. الجيش كله بيطلع.`,
          size: 14,
          tone: 'muted',
        },
        ...(d.redirect && ui.army.cargo
          ? [{ k: 'text' as const, text: 'الغنيمة اللي شايلها هتفضل معاه.', size: 14 }]
          : []),
      ],
    });
  for (const u of ui.army ? [] : rosterUnits()) {
    const have = from?.garrison?.[u] ?? 0;
    if (have < 1) continue;
    any = true;
    blocks.push({
      k: 'stepper',
      liveKey: `march-step:${u}`,
      label: `${UNIT_PLURAL[u]} (عندك ${arDigits(have)})`,
      value: d.counts[u] ?? 0,
      min: 0,
      // Tactical Ranks: an attack army is at most 100 soldiers in all.
      max: isCombatV6()
        ? Math.max(0, Math.min(have, FORMATION_V6.maxFighters - (countTotal(d.counts) - (d.counts[u] ?? 0))))
        : have,
      step: have >= 25 ? 5 : 1,
      onChange: (n) => ui.onCount(u, n),
    });
  }
  if (!any && !ui.army)
    blocks.push({ k: 'text', text: 'مفيش جنود في الإقليم ده. درّب في الثكنة الأول.', tone: 'muted' });
  const garrison = from?.garrison ?? {};
  const emptied = !ui.army && any && leavesEmpty(garrison, d.counts);
  if (any && !ui.army) {
    const left = stayingHome(garrison, d.counts);
    const guard = homeGuardSize(from?.slots?.find((s) => s.building === 'fort')?.level ?? 0);
    blocks.push({
      k: 'text',
      liveKey: 'march-home',
      text: emptied
        ? `⚠ هيفضل في البيت ${arDigits(0)}: الإقليم هيدافع عنه الحرس المجاني بس (${arDigits(guard)} حشد). أي حد يهجم عليه ممكن ياخده.`
        : `هيفضل في البيت ${arDigits(left)}`,
      size: 14,
      tone: emptied ? 'bad' : 'muted',
    });
  }

  const attack = ui.templates.filter((t) => t.kind === 'attack');
  blocks.push(
    { k: 'heading', text: 'التشكيلة' },
    {
      k: 'chips',
      items: [
        {
          label: ui.army ? 'تشكيلة الجيش' : 'تلقائي',
          on: d.formation.kind === 'auto',
          onTap: () => ui.onFormation({ kind: 'auto' }),
        },
        ...attack.map((t) => ({
          label: t.name,
          on: d.formation.kind === 'template' && d.formation.id === t.id,
          onTap: () => ui.onFormation({ kind: 'template', id: t.id }),
        })),
        {
          label: d.formation.kind === 'squads' ? 'بإيدك ✓' : 'رتّبها بإيدك',
          on: d.formation.kind === 'squads',
          onTap: () => ui.onEditFormation(),
        },
      ],
    },
  );

  blocks.push(...kitBlocks(ui));

  if (isCombatV6()) {
    // Combat V6 has no goal choice: a win takes the land, except on a protected core (loot only).
    blocks.push({
      k: 'text',
      text: v6OutcomeHint(target, d.preview?.targetIsCore),
      size: 15,
      tone: 'ink',
    });
  } else {
    const goals = d.target ? goalsFor(map, d.target) : { occupy: false, raid: false };
    blocks.push(
      { k: 'heading', text: 'الهدف' },
      {
        k: 'chips',
        items: [
          {
            label: 'احتلال',
            on: d.goal === 'occupy',
            disabled: !goals.occupy,
            onTap: () =>
              goals.occupy ? ui.onGoal('occupy') : ui.onExplain('العاصمة ما بتتحتلش في الموسم ده: غارة بس'),
          },
          {
            label: 'غارة',
            on: d.goal === 'raid',
            disabled: !goals.raid,
            onTap: () =>
              goals.raid ? ui.onGoal('raid') : ui.onExplain('أرض قطاع الطرق بتتاخد بالاحتلال بس'),
          },
        ],
      },
    );
    if (d.goal === 'occupy')
      blocks.push({
        k: 'text',
        text: `لو كسبت: الأرض بتبقى بتاعتك، كل مبنى بينزل مستوى، و${durationText(realHoursMs(seasonClock(), MARCH_RULES.stabilizingHours))} بتطلّع نص إنتاجها.`,
        size: 14,
        tone: 'muted',
      });
    if (d.goal === 'raid') {
      blocks.push({
        k: 'chips',
        items: [
          { label: 'نهب', on: d.raidAction === 'loot', onTap: () => ui.onRaidAction('loot') },
          { label: 'حرق', on: d.raidAction === 'burn', onTap: () => ui.onRaidAction('burn') },
        ],
      });
      if (d.raidAction === 'loot')
        blocks.push({
          k: 'text',
          text: 'بتاخد من مخزونه على قد ما جيشك يشيل، ولحد خُمس المخزون.',
          size: 14,
          tone: 'muted',
        });
      else {
        const sites = target?.sites ?? [];
        const slots = target?.slotCount ?? 0;
        blocks.push(
          { k: 'text', text: 'اختار مبنى واحد ينزل مستوى. الحرق ما بينهبش حاجة.', size: 14, tone: 'muted' },
          {
            k: 'chips',
            items: [
              ...sites.map((s, i) => ({
                label: `${SITE_NAME[s.kind]} ${'★'.repeat(s.stars)}`,
                on: d.burn?.type === 'site' && d.burn.position === i,
                onTap: () => ui.onBurn({ type: 'site', position: i }),
              })),
              ...Array.from({ length: slots }, (_, i) => ({
                label: `خانة ${arDigits(i + 1)}`,
                on: d.burn?.type === 'slot' && d.burn.position === i,
                onTap: () => ui.onBurn({ type: 'slot', position: i }),
              })),
            ],
          },
        );
      }
    }
  }

  const blocker = marchBlocker(d, map);
  if (blocker && d.armyId && blocker !== d.previewFailed && !!d.preview)
    blocks.push({ k: 'text', text: blocker, tone: 'bad', size: 14 });
  if (d.preview?.pactPartner)
    blocks.push({
      k: 'text',
      text: `انت في عهد مع ${d.preview.pactPartner}، لو هجمت هتبقى ناقض العهد`,
      tone: 'bad',
      size: 16,
    });
  if (d.preview) {
    blocks.push({
      k: 'text',
      text: `يوصل ${arrivalText(d.preview.arrivesAt, ui.now)} (بعد ${durationText(d.preview.arrivesAt - ui.now)})`,
      size: 15,
      tone: 'ink',
    });
    const { slow } = d.preview;
    if (slow)
      blocks.push({
        k: 'text',
        text: `الأبطأ: ${slow.units.map((u) => UNIT_PLURAL[u]).join(' و')}. من ${slow.units.length > 1 ? 'غيرهم' : 'غيره'} يوصل بعد ${durationText(slow.arrivesAt - ui.now)}`,
        size: 14,
        tone: 'ink',
      });
    if (d.preview.truceHours > 0)
      blocks.push({
        k: 'text',
        text: seasonClock().paced
          ? `هدنة الليل: مفيش معارك بين اللاعبين من ${arDigits(NIGHT_TRUCE.startHour)} بالليل لـ ${arDigits(NIGHT_TRUCE.endHour)} الصبح، فالمعركة هتبدأ الساعة ${arDigits(NIGHT_TRUCE.endHour)}.`
          : `هدنة الليل بتأخره ${durationText(d.preview.truceHours * 3_600_000)}: الجيوش بتقف من ${arDigits(1)} لـ ${arDigits(9)} الصبح.`,
        size: 14,
        tone: 'gold',
      });
    if (owner)
      blocks.push({
        k: 'text',
        text: `${owner.name} هيتحذّر أول ما تأكّد الهجوم، ويقدر يعدّل دفاعه.`,
        size: 14,
        tone: 'muted',
      });
  } else if (d.previewFailed) blocks.push({ k: 'text', text: d.previewFailed, size: 14, tone: 'bad' });
  else if (countTotal(d.counts) > 0)
    blocks.push({ k: 'text', text: 'بنحسب وقت الوصول…', size: 14, tone: 'muted' });

  const n = countTotal(d.counts);
  // Pinned under the scroll: the send button is in sight however long the sheet gets.
  const actions: Block = {
    k: 'buttons',
    liveKey: 'march-actions',
    items: [
      { label: 'إلغاء', color: 'grey', onTap: ui.onClose },
      {
        label: ui.busy
          ? 'بيطلع…'
          : emptied && d.confirmEmpty
            ? 'أكّد: ابعت كله'
            : n
              ? `ابعت الجيش (${arDigits(n)})`
              : 'ابعت الجيش',
        color: blocker ? 'grey' : 'red',
        onTap: () => {
          if (ui.busy) return;
          if (blocker) ui.onExplain(blocker);
          else ui.onSend();
        },
      },
    ],
  };
  return {
    maxHeight: 0.82,
    onClose: ui.onClose,
    blocks,
    bottomBar: [actions],
    ...(d.kit ? { buffArt: true } : {}),
  };
}

export type ArmySheetUi = {
  map: SeasonMapView;
  armies: MapArmyView[];
  now: number;
  busy: boolean;
  confirmRecall: string | null;
  onRecall: (a: MapArmyView) => void;
  onRedirect: (a: MapArmyView) => void;
  onFormation: (a: MapArmyView) => void;
  /** Allied soldiers with (or asked to join) this army of mine, and the way to ask. */
  allied?: (a: MapArmyView) => Block[];
  onClose: () => void;
};

/** One line per army in a tapped marker. Other players' armies show only owner and rough size. */
export function armySheet(ui: ArmySheetUi): PanelModel {
  const { map } = ui;
  const owner = (a: MapArmyView) => map.kingdoms.find((k) => k.id === a.kingdomId)?.name ?? 'مملكة';
  const warned = new Set(map.warnings.map((w) => w.armyId));
  const blocks: Block[] = [
    {
      k: 'title',
      text: ui.armies.length > 1 ? `${arDigits(ui.armies.length)} جيوش على الطريق` : 'جيش على الطريق',
      color: ui.armies.some((a) => warned.has(a.id)) ? 'red' : 'blue',
    },
  ];
  if (!ui.armies.length) blocks.push({ k: 'text', text: 'الجيش ده وصل خلاص.', tone: 'muted' });
  for (const a of ui.armies) {
    const head = a.mine ? (a.name ?? 'جيشك') : `جيش ${owner(a)}`;
    const lines: string[] = [];
    if (a.mine) {
      const total = countTotal(a.units ?? {});
      const goal =
        a.status === 'moving'
          ? 'ماشي في أرضك'
          : a.goal === 'occupy'
            ? 'احتلال'
            : a.raidAction === 'burn'
              ? 'غارة حرق'
              : 'غارة نهب';
      lines.push(`${arDigits(total)} جندي · ${a.status === 'returning' ? 'راجع البيت' : goal}`);
    } else lines.push(SIZE_NAME[a.size]);
    if (a.targetRegionId && a.arrivesAt)
      lines.push(
        `${a.status === 'returning' ? 'لـ' : 'على'} ${name(map, a.targetRegionId)} · يوصل ${arrivalText(a.arrivesAt, ui.now)}`,
      );
    if (a.kit) {
      const { buff, prep, ambush } = a.kit;
      const names = [BATTLE_KIT.buffs[buff].nameAr, ...(prep ? [BATTLE_KIT.preps[prep].nameAr] : [])];
      lines.push(`معاه ${names.join(' و')}`);
      if (ambush) lines.push(ambushText(ambush));
    }
    if (a.cargo) {
      const loot = Object.values(a.cargo).reduce((s, n) => s + n, 0);
      if (loot > 0) lines.push(`شايل غنيمة ${arDigits(Math.floor(loot))}`);
    }
    blocks.push({ k: 'card', title: head, children: lines.map((t) => ({ k: 'text', text: t, size: 15 })) });
    if (warned.has(a.id))
      blocks.push({
        k: 'text',
        text: 'جاي عليك. عدّل تشكيلة الإقليم أو ابعت جنود زيادة قبل ما يوصل.',
        size: 14,
        tone: 'bad',
      });
    if (a.mine) blocks.push(...(ui.allied?.(a) ?? []));
    if (a.mine && a.status === 'returning')
      blocks.push({
        k: 'button',
        label: 'غيّر وجهة الجيش',
        color: 'blue',
        onTap: () => !ui.busy && ui.onRedirect(a),
      });
    if (a.mine && a.status === 'marching')
      blocks.push({
        k: 'buttons',
        items: [
          { label: 'عدّل التشكيلة', onTap: () => !ui.busy && ui.onFormation(a) },
          {
            label: ui.confirmRecall === a.id ? 'أكيد؟ رجّعه' : 'رجّع الجيش',
            color: 'red',
            onTap: () => !ui.busy && ui.onRecall(a),
          },
        ],
      });
  }
  return { maxHeight: 0.7, onClose: ui.onClose, blocks };
}

type WarnBannerData = {
  w: MapWarningView;
  who: string;
  regionName: string;
  more: string;
  onTap: (w: MapWarningView) => void;
};
const warnBannerTickers = new WeakMap<Phaser.GameObjects.Container, () => void>();

/** Solid red, tappable, under the HUD: the most urgent attack on me (and how many more). */
export function warningBanner(
  map: SeasonMapView,
  now: number,
  onTap: (w: MapWarningView) => void,
): Block | null {
  const list = activeWarnings(map, now);
  const w = list[0];
  if (!w) return null;
  const who = map.kingdoms.find((k) => k.id === w.attackerKingdomId)?.name ?? 'جيش';
  const regionName = name(map, w.regionId);
  const more = list.length > 1 ? ` (+${arDigits(list.length - 1)})` : '';
  const data: WarnBannerData = { w, who, regionName, more, onTap };
  const h = 44;
  return {
    k: 'custom',
    h,
    sig: 'warn:banner',
    data,
    draw: ({ scene, parent, w: width, latest }) => {
      const g = scene.add.graphics();
      g.fillStyle(0x8a2a20, 1).fillRoundedRect(0, 0, width, h, h / 2);
      g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(0, 0, width, h, h / 2);
      const room = width - 28;
      const t = kitText(scene, width - 16, h / 2, '', {
        size: 14,
        bold: true,
        color: COLORS.cream,
      }).setOrigin(1, 0.5);
      const c = scene.add.container(0, 0, [g, t]);
      const zone = scene.add.zone(0, 0, width, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => c.setAlpha(0.8));
      zone.on('pointerout', () => c.setAlpha(1));
      zone.on('pointerup', () => {
        c.setAlpha(1);
        const d = (latest().data as WarnBannerData | undefined) ?? data;
        d.onTap(d.w);
      });
      parent.add([c, zone]);
      let lastText = '';
      const tick = () => {
        const d = (latest().data as WarnBannerData | undefined) ?? data;
        const text = `⚠ جيش ${d.who} جاي على ${d.regionName} · ${chipTime(d.w.arrivesAt - gameNow())}${d.more}`;
        if (lastText !== text) {
          lastText = text;
          setKitText(t, text);
          t.setScale(t.width > room ? room / t.width : 1);
        }
      };
      warnBannerTickers.set(parent, tick);
      everySecond(scene, parent, tick);
    },
    patch: ({ parent }) => {
      const tick = warnBannerTickers.get(parent);
      if (!tick) return false;
      tick();
      return true;
    },
  };
}

export function warningSheet(
  map: SeasonMapView,
  selectedId: string,
  now: number,
  actions: {
    choose: (w: MapWarningView) => void;
    defend: (w: MapWarningView) => void;
    /** Present when an ally can still be asked for soldiers. */
    askAlly?: ((w: MapWarningView) => void) | null;
    close: () => void;
  },
): PanelModel {
  const warnings = activeWarnings(map, now);
  const warning = warnings.find((w) => w.armyId === selectedId);
  const attacker = (w: MapWarningView) =>
    map.kingdoms.find((k) => k.id === w.attackerKingdomId)?.name ?? 'مملكة مجهولة';
  const blocks: Block[] = warning
    ? [
        {
          k: 'text',
          text: `جيش ${attacker(warning)} · ${warning.approxSize > 0 ? `حوالي ${arDigits(warning.approxSize)} جندي` : SIZE_NAME[warning.size]}`,
          size: 15,
        },
        ...(warning.dominantUnit && !warning.units
          ? [{ k: 'text' as const, text: `أغلبهم ${UNIT_PLURAL[warning.dominantUnit]}`, size: 14 }]
          : []),
        ...(warning.ally
          ? [
              {
                k: 'text' as const,
                text: `معاهم ${arDigits(warning.ally.count)} جندي من ${map.kingdoms.find((k) => k.id === warning.ally?.kingdomId)?.name ?? 'حليفهم'}`,
                size: 15,
                tone: 'bad' as const,
              },
            ]
          : []),
        { k: 'text', text: `يوصل بعد ${chipTime(warning.arrivesAt - now)}`, size: 16, tone: 'bad' },
        {
          k: 'button',
          label: 'ظبّط الدفاع',
          disabled:
            !map.myKingdomId ||
            !map.regions.some((r) => r.id === warning.regionId && r.ownerId === map.myKingdomId),
          onTap: () => actions.defend(warning),
        },
        ...(actions.askAlly
          ? [
              {
                k: 'button' as const,
                label: 'اطلب جنود من حليف',
                color: 'blue' as const,
                onTap: () => actions.askAlly?.(warning),
              },
            ]
          : []),
      ]
    : [{ k: 'text', text: 'لو حصلت معركة، نتيجتها هتظهر في الواردات.', size: 15 }];
  const others = warnings.filter((w) => w.armyId !== selectedId);
  if (others.length) {
    for (const w of others)
      blocks.push({
        k: 'row',
        title: `هجوم تاني · ${name(map, w.regionId)}`,
        subtitle: `جيش ${attacker(w)} · بعد ${chipTime(w.arrivesAt - now)}`,
        value: '‹',
        h: 56,
        onTap: () => actions.choose(w),
      });
  }
  return {
    title: warning ? `هجوم على ${name(map, warning.regionId)}` : 'الإنذار انتهى',
    maxHeight: WARNING_SHEET_MAX_HEIGHT,
    onClose: actions.close,
    blocks,
  };
}
