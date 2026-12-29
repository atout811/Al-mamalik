import {
  BEAST,
  BUILDINGS,
  FORMATION,
  FORMATION_V6,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  GAME_TIME_ZONE,
  MS_PER_HOUR,
  RESOURCES,
  TERRAINS,
  UNITS,
  type ApiErrorCode,
  type RefusalDetails,
  type RefusalValue,
} from '@mamalik/shared';
import { arDigits } from './digits.ts';

/** Arabic twins of the plain-language rules in `shared/rules.ts`, for the army and march screens. */
export const ABROAD_REASON_AR = `أكل الجنود برّه أراضيك بيزيد لـ ${ARMY_ABROAD_UPKEEP_MULTIPLIER} ضعف بسبب نقل المؤن. المرتب بيفضل زي ما هو.`;
export const EXPOSED_AR =
  'مكشوف: إقليم ليك على حدود مملكة تانية ومفيهوش ولا جندي. أي حد يقدر يدخله، وانت بتاخد إنذار ساعات قليلة بس. سيب فيه حامية.';
export const ODDS_AR: Record<string, string> = {
  favorable: 'كل المحاكاة كسبت: فرص الفوز كويسة',
  uncertain: 'المحاكاة فيها كسب وخسارة: المعركة مش مضمونة وهتكلف',
  unfavorable: 'كل المحاكاة خسرت: زوّد الجنود أو الرماة قبل ما تروح',
  unknown: 'مفيش رصد حديث يكفي لتقدير فرص الفوز',
};
export const STANCE_AR = {
  hold: 'صمود: الحامية بتحارب لآخر جندي مكانها',
  delay: 'أخّر وانسحب: الحامية بتحارب وبعدين ترجع للعاصمة لما خسائرها توصل للنسبة',
  ambush: 'كمين: الحامية مستخبية وبتضرب الأول (في الغابات بس)',
} as const;
export const RESERVE_AR =
  'الاحتياطي: الجنود اللي في العاصمة وما اتوزعوش على السور أو البوابة. بيتحسبوا من حامية العاصمة. قاعدة "الاحتياطي للفتحة" بتبعتهم لمكان السور المكسور.';

/** "10 أكل ، 2.5 دهب" for an hourly bill; zero entries are left out. */
export function formatBill(amounts: Readonly<Record<string, number>>): string {
  return (
    Object.entries(amounts)
      .filter(([, n]) => n > 1e-9)
      .map(([id, n]) => `${Math.round(n * 10) / 10} ${RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد'}`)
      .join(' ، ') || 'مفيش'
  );
}

/** Whole units, Latin digits, thousands separators. Stock is fractional internally; players see floors. */
export function formatAmount(n: number): string {
  return Math.floor(n).toLocaleString('en-US');
}

/** "+30/ساعة" style rate; negative rates keep their sign. */
export function formatRate(perHour: number): string {
  const rounded = Math.round(perHour * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString('en-US')}/ساعة`;
}

/** Just the signed number of a per-hour rate: "+30", "-2.5", "0". */
export function formatPerHour(perHour: number): string {
  const rounded = Math.round(perHour * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString('en-US')}`;
}

const gameDate = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: GAME_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const gameClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: GAME_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Cairo date and spoken clock, with Western digits. */
export function formatGameTime(utc: number): string {
  const [hour, minute] = gameClock.format(utc).split(':').map(Number) as [number, number];
  const period =
    hour < 5 ? 'بالليل' : hour < 12 ? 'الصبح' : hour < 15 ? 'الضهر' : hour < 18 ? 'العصر' : 'بالليل';
  const clock = String(hour % 12 || 12) + (minute ? `:${String(minute).padStart(2, '0')}` : '');
  return `${gameDate.format(utc)}، ${clock} ${period}`;
}

/** A short wait is relative; anything more than two hours away gets a Cairo date and clock. */
export function formatDeadline(utc: number, now: number): string {
  const remaining = utc - now;
  if (remaining > 2 * MS_PER_HOUR) return formatGameTime(utc);
  if (remaining > 0 && remaining < 60_000) return 'خلال أقل من دقيقة';
  return `بعد ${formatDuration(remaining)}`;
}

/** Arabic count word: 1 → "ساعة", 2 → "ساعتين", 3–10 → "3 ساعات", 11+ → "11 ساعة". Western digits. */
function counted(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n} ${n >= 3 && n <= 10 ? few : many}`;
}
const hoursWord = (n: number) => counted(n, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
const minutesWord = (n: number) => counted(n, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
const secondsWord = (n: number) => counted(n, 'ثانية', 'ثانيتين', 'ثواني', 'ثانية');

/**
 * A duration the way people say it, in Western digits: "ساعتين", "3 ساعات", "ساعة ونص", "نص ساعة",
 * "4 دقايق و9 ثواني", "45 ثانية". Seconds are only shown under 10 minutes.
 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) {
    if (m === 0) return hoursWord(h);
    if (m === 15) return `${hoursWord(h)} وربع`;
    if (m === 30) return `${hoursWord(h)} ونص`;
    return `${hoursWord(h)} و${minutesWord(m)}`;
  }
  if (m === 0) return secondsWord(sec);
  if (m === 15) return 'ربع ساعة';
  if (m === 30) return 'نص ساعة';
  if (m >= 10 || sec === 0) return minutesWord(m);
  return `${minutesWord(m)} و${secondsWord(sec)}`;
}

export const ERROR_MESSAGES: Record<ApiErrorCode | 'internal' | 'network', string> = {
  room_not_found: 'مفيش غرفة بالكود ده. اتأكد منه من صاحبك.',
  room_full: 'الغرفة اتملت، مفيهاش مكان.',
  season_already_started: 'الموسم في الغرفة دي بدأ خلاص. استنى الموسم الجاي.',
  room_too_small: 'محتاجين لاعيبة أكتر عشان الموسم يبدأ.',
  room_season_running: 'مينفعش تخرج والموسم شغال. استنى لما يخلص.',
  same_kingdom: 'اختار مملكة تانية.',
  campaign_unavailable: 'الحملة مبقتش متاحة للجيش ده أو ميعاد وصوله مختلف.',
  agreement_unavailable: 'العرض ده مبقاش متاح.',
  agreement_terms: 'راجع شروط الاتفاق قبل ما تبعته.',
  agreement_funds: 'الرصيد مش كفاية للشروط دي.',
  aid_requires_alliance: 'جنود الحليف محتاجين تحالف دفاعي أو كامل شغّال.',
  aid_target: 'المكان ده مبقاش متاح لجنود الحليف.',
  aid_unavailable: 'الطلب ده مبقاش متاح.',
  aid_taken: 'فيه حليف تاني بعت جنوده هنا خلاص.',
  aid_too_late: 'الوقت مش هيكفي. الجنود لازم يطلعوا قبل المعركة بـ 40 دقيقة.',
  aid_pact_with_target: 'الحليف ده عنده عهد مع المملكة اللي بتهاجمها.',
  defensive_alliance_limit: 'مملكة منكم وصلت للحد الأقصى من الحلفاء الدفاعيين.',
  full_alliance_limit: 'التحالف الكامل وصل للحد الأقصى من الممالك.',
  pact_exists: 'فيه عهد ساري أو عرض لسه معلق بينكم.',
  pact_unavailable: 'العهد ده مبقاش متاح للإجراء ده.',
  pact_hostilities: 'ارجعوا الجيوش وانهوا الحصار قبل ما تعقدوا العهد.',
  pact_partner_cannot_pay: 'الطرف التاني مش معاه دهب يكفي رسوم العهد.',
  pact_confirmation_required: 'راجع أمر المسير وأكّد نقض العهد أو استنى لما العهد ينتهي.',
  trade_limit: 'اقفل عرض مفتوح الأول.',
  trade_unavailable: 'العرض ده مبقاش متاح.',
  trade_maker_cannot_pay: 'صاحب العرض مش معاه البضاعة دلوقتي.',
  scout_border_only: 'تقدر تبعت كشّاف لأرض مش بتاعتك على حدودك.',
  scout_cooldown: 'استنى شوية قبل ما تبعت كشّاف تاني للأرض دي.',
  shield_already_active: 'درع الغياب شغّال بالفعل.',
  shield_spent: 'استخدمت كل ساعات درع الغياب في الموسم ده.',
  shield_armies_marching: 'استنى لما الجيوش اللي طالعة منك أو جاية عليك تخلص أو ترجع.',
  shield_inactive: 'درع الغياب انتهى.',
  own_shield_active: 'اقفل درع الغياب قبل ما تبعت جيش.',
  target_shield_active: 'الأرض دي محمية بدرع الغياب.',
  market_storage_full: 'المخزن مش هيساع الكمية. فضّي مكان أو بدّل كمية أقل.',
  market_bad_quantity: 'الكمية مش مظبوطة (من 1 لـ 20 رزمة).',
  landmark_sealed: 'القلعة لسه مقفولة. بتفتح في معادها اللي على كارتها.',
  beast_gone: 'أم العقارب مبقتش هنا.',
  beast_wait: `لسه بدري. بتقدر تهاجمها مرة كل ${hoursWord(BEAST.event.everyHours)}.`,
  era_peace: 'الهجوم بين الممالك لسه مقفول. استنى الحرب تفتح.',
  landmark_power_unavailable: 'مفيش قوة تختارها دلوقتي',
  market_price_changed: 'السعر اتغيّر. شوف السعر الجديد وجرّب تاني.',
  market_not_enough_gold: 'الدهب مش كفاية.',
  market_not_enough_resource: 'مفيش كفاية في المخزن.',
  market_resource_full: 'المخزن مش هيشيل الكمية دي. اصرف منه الأول أو اشتري أقل.',
  market_gold_full: 'خزنة الدهب مش هتشيل الكمية دي. اصرف دهب الأول أو بيع أقل.',
  caravan_after_season: 'القافلة مش هتلحق توصل قبل نهاية الموسم.',
  quest_incomplete: 'كمّل المهمة والخطوات اللي قبلها الأول.',
  rate_limited: 'كتير أوي، استنى شوية وجرب تاني.',
  unauthorized: 'لازم تسجل دخول تاني.',
  forbidden: 'مدير الموسم هو اللي يقدر يبدأه.',
  expedition_changed: 'حالة الأطلال اتغيّرت، راجع الشحنات وجرّب تاني.',
  bad_request: 'فيه حاجة ناقصة أو غلط في البيانات.',
  not_found: 'مش لاقيين الحاجة دي.',
  profile_required: 'اكتب اسمك الأول.',
  season_closed: 'الموسم ده خلص.',
  season_over: 'الموسم ده خلص.',
  season_not_ended: 'الموسم لازم يخلص الأول.',
  season_full: 'الموسم ده اتملى.',
  already_joined: 'انت داخل الموسم ده خلاص.',
  name_taken: 'الاسم ده محجوز، اختار اسم تاني.',
  season_not_started: 'الموسم لسه ما بدأش.',
  building_unavailable: 'المبنى ده لسه مش متاح.',
  wrong_location:
    'المبنى ده مينفعش في الأرض دي. المباني الأساسية في العاصمة بس، ومباني الإنتاج في الأقاليم بس (مش العاصمة).',
  no_production_here:
    'الأرض دي مفيهاش إنتاج للمبنى ده: المزرعة في السهول أو ضفاف النهر، الحطّاب في الغابات، المحجر في الجبال، والمنجم في جبل فيه حديد أو منجم دهب.',
  out_of_bounds: 'المكان ده برّه العاصمة.',
  blocked_by_building: 'المكان ده فيه مبنى تاني.',
  on_water: 'مينفعش تبني على الميّة.',
  on_road: 'المكان ده طريق. شيل الطريق الأول.',
  on_wall: 'المكان ده فيه سور.',
  not_built: 'المبنى ده لسه ما اتبناش.',
  move_fixed: 'المبنى ده مينفعش يتنقل.',
  demolish_castle: 'مينفعش تهدم القلعة.',
  demolish_storage: 'لازم تسيب آخر مخزن وآخر صومعة.',
  demolish_busy: 'استنى الشغل اللي في المبنى يخلص.',
  demolish_under_attack: 'مينفعش تهدم وفيه هجوم جاي على الإقليم.',
  move_busy: 'المبنى ده بيتبني أو بيتطوّر دلوقتي. استنى يخلص.',
  move_same_spot: 'ده نفس المكان.',
  road_empty_edit: 'ارسم طريق الأول.',
  road_too_many: 'طريق طويل مرة واحدة. ارسمه على مرتين.',
  road_limit: 'وصلت أقصى عدد للطرق.',
  road_bad_cell: 'الخانة دي برّه العاصمة.',
  road_on_building: 'مينفعش طريق فوق مبنى.',
  road_on_wall: 'مينفعش طريق فوق سور.',
  road_nothing_to_remove: 'مفيش طريق هنا تتشال.',
  no_deposit_near: 'المبنى ده لازم يبقى على المنجم أو الغابة أو الأرض بتاعته، أو قريب منها (لحد خانتين).',
  already_building: 'المبنى ده بيتبني أو مستني في الطابور.',
  max_level: 'المبنى وصل لأعلى مستوى.',
  castle_level_too_low: 'ارفع مستوى القلعة الأول.',
  queue_full: 'الطابور مليان.',
  not_enough_resources: 'الموارد مش كفاية.',
  unit_unavailable: 'الوحدة دي لسه مش متاحة.',
  garrison_full: `الإقليم بيشيل ${FORMATION_V6.garrisonMax} جندي بالكتير، باللي بيتدربوا واللي جايين في السكة.`,
  army_too_big: `الجيش الهجومي ${FORMATION_V6.maxFighters} جندي بالكتير.`,
  ambush_not_allowed: 'الكمين ده مش هينفع: لازم 12 لـ 15 جندي من نوع واحد، وقدامهم صف، والأرض مش جبل.',
  bad_count: 'العدد مش مظبوط (من 1 لـ 500).',
  no_training_building: 'لازم تبني المبنى بتاع التدريب الأول في العاصمة.',
  not_enough_population:
    'الجنود بيطلعوا من الشعب ولازم ناس تفضل تشتغل. ارفع الرضا عشان الناس تزيد، أو ابني بيوت، أو سرّح جنود مش محتاجهم.',
  training_queue_full: 'طابور التدريب مليان.',
  no_army: 'مفيش جنود واقفين في المكان ده، ولازم يفضل جندي واحد على الأقل في الطابور اللي ماشي.',
  not_enough_units: 'العدد اللي طلبته أكبر من اللي عندك.',
  no_route: 'مفيش طريق للمكان ده.',
  same_region: 'الجيش أصلاً في الإقليم ده.',
  settle_not_empty: 'الأرض دي مش فاضية.',
  settle_not_neighbor: 'الأرض دي لازم تكون جنب حدودك.',
  settle_already_sent: 'مستوطنينك رايحين للأرض دي.',
  fort_busy: 'فيه دفعة تحصينات لسه بتتبني. استنى تخلص أو الغيها.',
  fort_empty_edit: 'مفيش تعديل تبعته.',
  fort_too_many: 'تعديلات كتير مرة واحدة.',
  fort_bad_cell: 'المربع ده برة العاصمة.',
  fort_bad_kind: 'القطعة دي مش معروفة.',
  fort_cell_taken: 'المربع ده فيه قطعة تانية.',
  fort_on_building: 'المربع ده مخصص لمبنى.',
  fort_nothing_to_remove: 'مفيش حاجة تتهد في المربع ده.',
  fort_needs_wall: 'البوابة والبرج لازم يلزقوا في سور، والزيت في بوابة.',
  fort_limit: 'وصلت الحد الأقصى للقطع دي. ارفع مستوى القلعة.',
  fort_castle_level: 'محتاج قلعة الأول.',
  garrison_bad_rule:
    'قاعدة الدفاع دي مش معروفة. القواعد: الاحتياطي للفتحة (لو السور اتفتح الاحتياطي يجري عليه)، الرماة على المعدات، خروج الفرسان.',
  garrison_bad_unit: 'وحدة مش معروفة أو عدد غلط.',
  garrison_not_enough_units: 'مفيش جنود كفاية في العاصمة.',
  garrison_wall_full: 'السور مش بيشيل الجنود دول. ابني أسوار أو أبراج أكتر.',
  garrison_gate_full: 'البوابة مش بتشيل الجنود دول. ابني بوابة تانية.',
  garrison_bad_post: 'حط جنود السور على سور أو برج، والاحتياطي في مكان فاضي.',
  field_bad_position: 'الموقع ده مش موجود في الميدان.',
  field_bad_stance: 'الكمين ينفع في الغابات والجبال بس.',
  field_bad_threshold: 'اختار نسبة خسائر بين 1 و99% للانسحاب.',
  field_bad_unit: 'راجع الوحدات والأعداد في الميدان.',
  army_too_small: 'الجيش صغير على عاصمة. محتاج 40 جندي على الأقل.',
  capital_protected: 'العاصمة دي لسه محمية.',
  reserve_protected: 'الإقليم ده محجوز لحد ما باب الانضمام يقفل.',
  vassal_cannot_attack_overlord: 'انت تابع، مينفعش تهاجم سيدك. اعلن الثورة.',
  vassal_capital_locked: 'فيه حامية احتلال في العاصمة. مملكة تالتة تقدر تحرّرها بهجوم بعد الحماية.',
  vassal_land_protected: 'التابع بيحتفظ بأقاليمه. مينفعش تهاجمها وهو بيدفعلك الجزية.',
  vassal_garrison_required: 'سيب العدد المطلوب من جنودك في عاصمة التابع عشان تفضل ماسكها.',
  siege_not_foreign: 'الحصار على أراضي لاعب تاني بس.',
  siege_not_found: 'الحصار ده خلص.',
  not_a_vassal: 'انت مش تابع.',
  rebellion_pending: 'الثورة معلنة وهتبدأ كمان شوية.',
  truce_hours: 'مفيش معارك أثناء هدنة الليل (1 ص – 9 ص).',
  army_not_marching: 'اختار جيش لسه في طريقه للهدف.',
  drop_not_on_route: 'الحامية دي تتسيب في إقليم من أراضيك على الطريق بس.',
  drop_not_yours: 'الحامية دي تتسيب في إقليم بتاعك بس.',
  order_finished: 'الأمر ده خلص خلاص، مفيش حاجة تتلغي أو ترجع.',
  trade_receiver_full: 'مخزن المستلم هيبقى مليان لما الشحنة توصل، فجزء منها هيضيع. جرّب كمية أقل.',
  pact_renewal_unavailable: 'العهد ده مينفعش يتجدد دلوقتي (إما فيه إنذار إنهاء أو انت طلبت التجديد قبل كده).',
  festival_active: 'فيه مهرجان شغال دلوقتي. استنى لحد ما يخلص.',
  site_not_found: 'الموقع ده مش موجود في الإقليم.',
  site_not_yours: 'تقدر تشغّل مواقع الأقاليم اللي بتملكها بس.',
  raid_not_foreign: 'الغارة على موقع في إقليم مملكة تانية (مش عاصمتها).',
  raid_no_site: 'اختار موقع موجود في الإقليم المستهدف.',
  raid_site_idle: 'الموقع ده واقف أصلاً بعد غارة.',
  raid_site_empty: 'مفيش حد شغال في الموقع ده، فمفيش حاجة تتنهب.',
  site_crew_too_big: 'الطاقم أكبر من اللي الموقع يستوعبه.',
  goal_not_foreign: 'النهب والحرق على إقليم عدو توصله مباشرة.',
  plunder_protected: 'مخازن العاصمة محمية فترة بعد آخر نهب.',
  burn_no_target: 'مفيش حاجة تتحرق هنا: موقع فيه عمال، أو مبنى برّه السور.',
  burn_already_burned: 'الهدف ده محروق أصلاً.',
  nothing_to_repair: 'مفيش حاجة محتاجة تصليح.',
  repair_in_progress: 'التصليح شغال أصلاً.',
  site_not_built: 'لازم تبنيه الأول قبل ما ترقّيه.',
  slot_taken: 'الخانة دي فيها مبنى. اختار خانة فاضية أو رقّي اللي فيها.',
  building_once_per_region: 'الإقليم ده فيه واحد من المبنى ده أصلاً.',
  region_not_found: 'الإقليم ده مش على الخريطة.',
  not_your_region: 'اختار إقليم من أقاليمك.',
  no_barracks: 'ابني ثكنة في الإقليم ده الأول.',
  unit_locked: 'رقّي الثكنة عشان تفتح الوحدة دي.',
  batch_too_big: 'مستوى الثكنة بيحدد أقصى دفعة.',
  no_road: 'لازم يكون بين الإقليمين طريق.',
  bad_units: 'اختار جندي واحد على الأقل.',
  not_enough_troops: 'مفيش جيش جاهز في الإقليم فيه العدد والأنواع اللي اخترتها. راجع جيوشك.',
  too_many_moves: 'فيه مجموعات كتير في الطريق. استنى شوية.',
  formation_too_many_squads: `أقصى حاجة ${arDigits(FORMATION_V6.maxSquads)} فرق و${arDigits(FORMATION_V6.maxFighters)} جندي في التشكيلة.`,
  formation_board_full: 'عدد المقاتلين أكبر من المسموح على اللوح.',
  formation_bad_cell: 'كل مقاتل في خانة لوحده جوه نصّك من الساحة.',
  formation_bad_size: `كل فرقة لازم فيها ${arDigits(FORMATION_V6.minSquadSize)} جنود على الأقل (إلا لو النوع كله أقل من ${arDigits(FORMATION_V6.minSquadSize)}).`,
  formation_not_enough_troops: 'الفرق محتاجة جنود أكتر من اللي في الحامية.',
  formation_bad_piece: 'قطع الحصن دي مش مسموحة هنا.',
  formation_bad_placement: 'البرج للرماة بس، ومفيش فرقة تقف على السور.',
  not_combat_v5: 'الموسم ده مش بقواعد القتال الخامسة.',
  not_combat_v6: 'الموسم ده مش بقواعد القتال السادسة.',
  upgrade_in_progress: 'فيه ترقية شغالة دلوقتي. استنى لما تخلص.',
  formation_empty: 'حط فرقة واحدة على الأقل في الساحة.',
  template_limit: `عندك ${arDigits(FORMATION.templatesMax)} قوالب. امسح واحد الأول.`,
  template_name_taken: 'فيه قالب بالاسم ده. اختار اسم تاني.',
  own_region_target: 'اختار إقليم مش بتاعك.',
  neutral_occupy_only: 'أرض قطاع الطرق مالهاش غير الاحتلال.',
  capital_raid_only: 'العاصمة ماتتحتلش، تتغار عليها بس.',
  raid_action_required: 'اختار الغارة نهب ولا حرق.',
  burn_target_required: 'اختار المبنى اللي هتحرقه.',
  burn_target_missing: 'المبنى ده مش موجود في الإقليم.',
  too_many_armies: `وصلت للحد الأقصى: ${arDigits(3)} جيوش. استخدم جيش جاهز أو ادمج جيشين في نفس الإقليم قبل التقسيم.`,
  attack_template_not_found: 'اختار قالب هجوم من قوالبك.',
  army_already_sent: 'ليك جيش رايح الإقليم ده. ابعت غيره بعد ما معركته تخلص.',
  army_not_returning: 'الجيش مش راجع على الطريق دلوقتي.',
  army_not_recallable: 'الجيش ده مش على طريق الذهاب، مايتسحبش.',
  clash_pending: 'معارك ساعة الحرب لسه بتتحسم، جرّب بعد شوية.',
  bad_days: `اختار مدة من يوم لـ ${arDigits(21)} يوم.`,
  bad_speed: 'اختار سرعة من اللي موجودين.',
  bad_truce: 'الهدنة يا شغالة يا مقفولة.',
  bad_combat_v2: 'قواعد القتال الجديدة يا شغالة يا مقفولة.',
  bad_combat_v3: 'قواعد القتال V3 يا شغالة يا مقفولة.',
  internal: 'حصلت مشكلة عندنا، جرب تاني كمان شوية.',
  network: 'الاتصال باللعبة اتقطع. جرّب تاني.',
};

const valueLabels: Record<string, string> = {
  ...Object.fromEntries(RESOURCES.map((v) => [v.id, v.nameAr])),
  ...Object.fromEntries(Object.values(TERRAINS).map((v) => [v.id, v.nameAr])),
  ...Object.fromEntries(Object.values(UNITS).map((v) => [v.id, v.nameAr])),
  ...Object.fromEntries(Object.values(BUILDINGS).map((v) => [v.id, v.nameAr])),
  capital: 'العاصمة',
  region: 'إقليم',
  any: 'أي مكان',
  'mountain+iron': 'جبل فيه حديد',
  stance: 'وضع الدفاع',
  placements: 'توزيع الجنود',
  units: 'الوحدات',
  count: 'العدد',
  north: 'الشمال',
  south: 'الجنوب',
  east: 'الشرق',
  west: 'الغرب',
  completed: 'خلص',
  cancelled: 'اتلغى',
  'military building': 'مبنى عسكري',
};

const label = (value: string) => (Object.hasOwn(valueLabels, value) ? valueLabels[value] : undefined);
function refusalValue(value: RefusalValue): string | undefined {
  if (typeof value === 'number') return String(Math.round(value * 10) / 10);
  if (typeof value === 'string') return label(value);
  if (Array.isArray(value)) return value.map(label).filter(Boolean).join('، ') || undefined;
  return (
    Object.entries(value)
      .flatMap(([id, n]) => {
        const name = label(id);
        return name ? [`${name} ${Math.round(Number(n) * 10) / 10}`] : [];
      })
      .join('، ') || undefined
  );
}

export function errorMessage(err: unknown): string {
  const { code, details } = (err ?? {}) as { code?: string; details?: RefusalDetails };
  const message =
    code && Object.hasOwn(ERROR_MESSAGES, code)
      ? ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES]
      : ERROR_MESSAGES.internal;
  const text = [message];
  if (details?.storage) {
    const { resource, room, incoming } = details.storage;
    text.push(
      `المساحة الفاضية لـ${label(resource) ?? 'المورد'} ${Math.floor(room)}، والكمية اللي هتستلمها ${incoming}`,
    );
  }
  const need = details?.need === undefined ? undefined : refusalValue(details.need);
  const have = details?.have === undefined ? undefined : refusalValue(details.have);
  if (need) text.push(`المطلوب ${need}`);
  if (have) text.push(`المتاح ${have}`);
  return text.join(' · ');
}

/** Short number for the HUD chips: 950, 1.2k, 12k, 1.4M. */
export function formatCompact(n: number): string {
  const v = Math.floor(n);
  if (v < 1000) return String(v);
  if (v < 10_000) return `${Math.floor(v / 100) / 10}k`;
  if (v < 1_000_000) return `${Math.floor(v / 1000)}k`;
  return `${Math.floor(v / 100_000) / 10}M`;
}

export const ODDS_LABELS_AR = {
  friendly: 'أرضك',
  unknown: 'الدفاع مجهول',
  unfavorable: 'فرص الفوز ضعيفة',
  uncertain: 'النتيجة مش مضمونة',
  favorable: 'فرص الفوز كويسة',
} as const;

/** The one numeral system in the game: Western digits with thousands separators (design review D6). */
export const formatNum = (n: number): string => Math.round(n).toLocaleString('en-US');
