/**
 * "دليل اللعبة": short pages to read any time. Every number comes from the shared config or from this season, so a
 * balance change never leaves the book behind.
 */
import {
  AID,
  ASSAULT_PIECES,
  BATTLE_KIT,
  BUILD_LANES,
  ERA_RULES,
  FORMATION_V6,
  LANDMARKS,
  NIGHT_TRUCE,
  NON_AGGRESSION,
  SCORE_V6,
  SCOUT,
  SKILL_PICKS,
  CAMPS,
  CORRIDOR,
  EXPEDITION,
  ACTIVE_ECONOMY,
  V6_UNITS,
  stockpileOf,
  type SeasonMapView,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { opening } from '../powers/corridorsSheet.ts';
import { countersLine } from '../formation/countersText.ts';
import { eraBlocks } from '../season/eraCard.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

export type BookPage = 'win' | 'economy' | 'soldiers' | 'battle' | 'quests' | 'politics' | 'eras' | 'away';

const TITLES: Readonly<Record<BookPage, readonly [title: string, subtitle: string]>> = {
  win: ['إزاي تكسب', 'النقط بتيجي منين'],
  economy: ['الموارد والبنا', 'إنتاج، مخزن، ومرتبات'],
  soldiers: ['الجنود', 'مين بيغلب مين'],
  battle: ['المعركة', 'الهجوم والدفاع والفخاخ'],
  quests: ['المعسكرات والقدرات', 'معارك ليك لوحدك'],
  politics: ['العهود والسياسة', 'أصحابك وأعداءك'],
  eras: ['العصور', 'إيه بيفتح وإمتى'],
  away: ['وانت مش موجود', 'إيه اللي بيحميك'],
};

/** Pages for what only some seasons have. */
const HAS: Readonly<Partial<Record<BookPage, (map: SeasonMapView) => boolean>>> = {
  eras: (map) => !!map.season.eraPlan,
  quests: ({ season }) => !!(season.activeEconomy || season.powers || season.skills),
};

const SO = SCORE_V6.objectives;

export function bookLines(page: Exclude<BookPage, 'eras'>, map: SeasonMapView): string[] {
  const { landmarks, season } = map;
  const pts = LANDMARKS.points;
  const eras = !!season.eraPlan;
  switch (page) {
    case 'win':
      return [
        'صاحب أعلى نقط لما الموسم يخلص هو الملك.',
        `عاصمتك بـ ${SCORE_V6.independentCapital} نقطة في الآخر، ومحدش بيقدر ياخدها منك.`,
        'كل أرض بتزوّد نقطك، بس الزيادة بتقل كل ما أرضك تكبر.',
        `كل يوم: تكسب لاعب ترتيبه أعلى منك بـ ${SO.rankedWin}، وتصد هجوم بـ ${SO.repel}، وتحافظ على عهد بـ ${SO.treatyKeep}.`,
        ...(landmarks
          ? [
              `القلعة بـ ${pts.castle} والبرج بـ ${pts.tower}، للي ماسكهم الساعة ${SCORE_V6.holdHour - 12} بالليل ومعاه المكان من ${LANDMARKS.minHeldHours} ساعات على الأقل.`,
            ]
          : []),
        ...(eras
          ? [
              `في عصر الأرض: أول ${ERA_RULES.landRace.lands} أراضي من قطاع الطرق، كل واحدة بـ ${ERA_RULES.landRace.points}.`,
            ]
          : []),
        'نقطك وترتيبك في «المزيد» ثم «الموسم».',
      ];
    case 'economy':
      return [
        'الأكل والخشب والحجر والحديد والدهب بييجوا من مواقع الموارد في أرضك. النجوم هي غنى الموقع.',
        `المخزن بيشيل إنتاج ${stockpileOf(season.activeEconomy === true).hours} ساعة. لو اتملى، الزيادة بتضيع.`,
        ...(season.activeEconomy
          ? [
              'المباني بتديك نص دخلك بس. الباقي من اللعب: المعسكرات والبعثة والغارات.',
              `كل جندي يرجع من غارة بيشيل ${ACTIVE_ECONOMY.loot.perSoldier} من الموارد.`,
            ]
          : []),
        'المباني بتتدفع خشب وحجر وحديد. الدهب للمرتبات والسوق والتجهيزات.',
        'كل جندي بياكل وليه مرتب كل ساعة. لو الدهب خلص، العساكر بتهرب.',
        `عندك ${BUILD_LANES.main.active} بنّايين للمملكة كلها، و${BUILD_LANES.capital.active} زيادة للعاصمة بس. ماتسيبهمش فاضيين.`,
        'من الإقليم السابع، كل إقليم زيادة بيكلّفك دهب.',
        'لو أرضك اتقطعت عن العاصمة، بتنتج النص.',
        'ناقصك مورد؟ السوق في «المزيد».',
      ];
    case 'soldiers':
      return [
        ...V6_UNITS.map(countersLine),
        'خلّط الأنواع: جيش من نوع واحد سهل يتغلب.',
        `الإقليم بيشيل ${FORMATION_V6.garrisonMax} جندي، و${FORMATION_V6.maxFighters} منهم بيحاربوا في المعركة الواحدة.`,
      ];
    case 'battle':
      if (season.assault)
        return [
          ...(season.den
            ? [
                'قطاع الطرق في أوكار، وبتقتحم الوكر بالدور: دوس على المكان، واختار الفرقة اللي تضربه.',
                'في الوكر كل نوع جنود فرقة واحدة بضربة مختلفة، فنوّع جيشك. والوكر بيكبر كل ما مملكتك تكبر.',
                'أراضي اللاعبين والقلعة والأبراج معركتها مختلفة، واللي جاي كله عنها.',
              ]
            : []),
          'لما جيشك يوصل بيستناك على الباب ساعة. ادخل اهجم بإيدك، ولو اتأخرت بيهجم لوحده.',
          'دوس على فرقة، وحط صباعك على الأرض: هتشوف هتمشي فين. ارفعه تنزل.',
          'كل فرقة ليها مهارة مرة واحدة: دوس على كارتها وهي في المعركة.',
          'بتكسب لما فرقة تفضل عند الراية، أو لما الحراس يخلصوا.',
          'لو ما كسبتش، نص الجنود اللي فاضلين معاك بيقعوا وهم راجعين، سواء انسحبت أو الوقت خلص.',
          'البوابة والبرج اللي تاخدهم بيبقوا معاك في نفس المعركة.',
          `دفاعك: ${ASSAULT_PIECES.walls} قطع سور وبوابة وبرج و${ASSAULT_PIECES.traps} فخاخ، وكل مستوى حصن بيزوّد قطعة سور.`,
          'دفاع واحد لكل أراضيك، وتقدر تعمل لأي أرض دفاع لوحدها.',
          'الفخاخ بس هي اللي المهاجم مش بيشوفها.',
        ];
      return [
        'المعركة بتحصل لوحدها لما الجيش يوصل. شغلك هو الترتيب قبلها.',
        'حط التروس والرماح قدام، والرماة والنفّاطين ورا.',
        'في لوح التشكيلة: خطة جاهزة، أو دوس على فرقة وقولها تتحرك إمتى وتعمل إيه.',
        `الكشّاف بـ ${SCOUT.cost} دهب بيقولك عندهم كام جندي قبل ما تهجم.`,
        ...(season.battleKit
          ? [
              'ميزة الهجوم وميزة الدفاع ببلاش، وتختار واحدة.',
              `التجهيزة بـ ${BATTLE_KIT.preps.war_drums.gold} دهب للهجمة، والفخ بـ ${BATTLE_KIT.traps.fire_trench.gold} دهب وبيفضل في أرضك لحد ما حد يدوسه.`,
            ]
          : []),
        'أرض المعركة بتفرق: دوس على اسمها فوق اللوح وشوف مين أقوى فيها.',
      ];
    case 'quests':
      return [
        ...(season.activeEconomy
          ? [
              `معاك ${CAMPS.tries.first} محاولات في الأول، وبترجع واحدة كل ${CAMPS.tries.everyHours} ساعة لحد ${CAMPS.tries.most}.`,
              `المعسكر معركة قصيرة بـ ${CAMPS.army} جندي ببلاش، ومحدش من جيشك بيموت. الأصعب بياخد محاولات أكتر وبيكسّبك أكتر.`,
              `كل ${CAMPS.chestEvery} محاولات كسبانة بيجيلك صندوق.`,
              `البعثة مرة في اليوم: ${EXPEDITION.roads.safe.soldiers} جندي يغيبوا ${EXPEDITION.hours} ساعات ويرجعوا بصندوق. الطريق الخطر بيكسّب أكتر، وممكن يموت فيه ناس.`,
            ]
          : []),
        ...(season.powers
          ? [
              `الدهليز ${CORRIDOR.stages} مراحل آخرها وحش، واللي يغلبه ياخد قدرة لمملكته لآخر الموسم.`,
              `مراحله بتتفتح على أيام. ${opening()}`,
              `بعد المرحلة ${CORRIDOR.trialAfter} تقدر تجرّب القدرة في معركة واحدة.`,
              'قدرة واحدة في كل معركة، ومرة واحدة فيها. في الدفاع بتحطها في «دفاعك» وبتشتغل لوحدها.',
            ]
          : []),
        ...(season.skills
          ? [
              `سند بيتعلم مهارتين: واحدة بمستوى ${SKILL_PICKS.opensAt[0]} وواحدة بمستوى ${SKILL_PICKS.opensAt[1]}. اختارهم من «تطوير الجنود».`,
              'المهارات بتشتغل لوحدها وبتفضل لآخر الموسم، وليك تبديل واحد بس.',
            ]
          : []),
      ];
    case 'politics':
      return [
        'عهد عدم اعتداء: مش هتهاجموا بعض طول المدة.',
        `تحالف دفاعي أو كامل: حليفك يقدر يبعتلك لحد ${AID.maxTroops} جندي في الهجوم أو الدفاع.`,
        'العهد بيبدأ لما الطرف التاني يوافق. ابعته من كارت أي أرض من أراضيه.',
        `نقض العهد مسموح، بس بتفضل «ناقض العهد» قدام الكل ${NON_AGGRESSION.markHours} ساعة.`,
        'الرسايل الخاصة في «الأخبار»، ومحدش غيركم بيشوفها.',
        'مين مع مين؟ شوف «الديوان».',
      ];
    case 'away':
      return [
        'البنا والتدريب والموارد بيكمّلوا وانت قافل.',
        'أي هجوم على أرضك بيوصلك إنذاره أول ما يطلع، وبياخد ساعة على الأقل.',
        `من ${NIGHT_TRUCE.startHour} بالليل لـ ${NIGHT_TRUCE.endHour} الصبح هدنة: مفيش معارك بين الممالك.`,
        'بعد أي معركة، الأرض بتتحمي ساعة.',
        season.assault
          ? 'دفاعك بيحارب لوحده، فجهّزه قبل ما تقفل.'
          : 'تشكيلة الدفاع بتحارب لوحدها، فرتّبها قبل ما تقفل.',
        'لو هتغيب يوم، شغّل «درع الغياب» من «المزيد». وانت كمان مش هتقدر تهاجم.',
        'العاصمة بتتنهب بس، وعمرها ما بتتاخد.',
      ];
  }
}

export function guideBookSheet(o: {
  map: SeasonMapView;
  now: number;
  page: BookPage | null;
  tipsOn: boolean;
  onPage: (p: BookPage | null) => void;
  onTips: () => void;
  onClose: () => void;
}): PanelModel {
  const { page, map } = o;
  if (!page) {
    const pages = (Object.keys(TITLES) as BookPage[]).filter((p) => HAS[p]?.(map) ?? true);
    return {
      title: 'دليل اللعبة',
      maxHeight: 0.88,
      scrollKey: 'book',
      onClose: o.onClose,
      blocks: [
        ...pages.map((p): Block => ({
          k: 'row',
          title: TITLES[p][0],
          subtitle: TITLES[p][1],
          value: '‹',
          h: 64,
          onTap: () => o.onPage(p),
        })),
        {
          k: 'row',
          title: 'نصايح سند',
          subtitle: 'نصيحة واحدة بالكتير في كل زيارة',
          value: o.tipsOn ? 'شغّالة' : 'مقفولة',
          h: 64,
          onTap: o.onTips,
        },
      ],
    };
  }
  return {
    title: TITLES[page][0],
    maxHeight: 0.88,
    scrollKey: `book:${page}`,
    onClose: o.onClose,
    blocks: [
      ...(page === 'eras'
        ? eraBlocks(map.season, o.now)
        : bookLines(page, map).map((text): Block => ({ k: 'text', size: 15, text: `• ${arDigits(text)}` }))),
      { k: 'button', label: 'كل الصفحات', color: 'grey', onTap: () => o.onPage(null) },
    ],
  };
}

export function guideBookRow(onTap: () => void): Block {
  return {
    k: 'row',
    title: 'دليل اللعبة',
    subtitle: 'النقط والجنود والعهود باختصار',
    value: '‹',
    h: 64,
    onTap,
  };
}
