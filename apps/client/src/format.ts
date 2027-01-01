import {
  BEAST,
  FORMATION,
  FORMATION_V6,
  GAME_TIME_ZONE,
  MS_PER_HOUR,
  RESOURCES,
  TERRAINS,
  type ApiErrorCode,
  type RefusalDetails,
  type RefusalValue,
} from '@mamalik/shared';
import { arDigits } from './digits.ts';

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
  pact_confirmation_required: 'راجع أمر المسير وأكّد نقض العهد أو استنى لما العهد ينتهي.',
  scout_border_only: 'تقدر تبعت كشّاف لأرض مش بتاعتك على حدودك.',
  scout_cooldown: 'استنى شوية قبل ما تبعت كشّاف تاني للأرض دي.',
  shield_already_active: 'درع الغياب شغّال بالفعل.',
  shield_spent: 'استخدمت كل ساعات درع الغياب في الموسم ده.',
  shield_armies_marching: 'استنى لما الجيوش اللي طالعة منك أو جاية عليك تخلص أو ترجع.',
  shield_inactive: 'درع الغياب انتهى.',
  own_shield_active: 'اقفل درع الغياب قبل ما تبعت جيش.',
  target_shield_active: 'الأرض دي محمية بدرع الغياب.',
  market_bad_quantity: 'الكمية مش مظبوطة (من 1 لـ 20 رزمة).',
  landmark_sealed: 'القلعة لسه مقفولة. بتفتح في معادها اللي على كارتها.',
  beast_gone: 'أم العقارب مبقتش هنا.',
  assault_over: 'المعركة دي خلصت.',
  assault_truce: 'هدنة الليل شغّالة. جيشك مستني على الباب لحد ما تخلص.',
  assault_changed: 'المعركة دي اتلعبت من مكان تاني.',
  power_locked: 'القدرة دي لسه مش معاك.',
  skill_closed: 'المكان ده بيفتح بمستوى أعلى للشخصية.',
  skill_unknown: 'المهارة دي مش للشخصية دي.',
  skill_taken: 'المهارة دي معاك أصلًا.',
  skill_fixed: 'غيّرت مهارة للشخصية دي قبل كده، ومفيش تغيير تاني.',
  beast_wait: `محاولاتك خلصت. بيجيلك محاولة كل ${hoursWord(BEAST.everyHours)}.`,
  era_peace: 'الهجوم بين الممالك لسه مقفول. استنى الحرب تفتح.',
  landmark_power_unavailable: 'مفيش قوة تختارها دلوقتي',
  market_price_changed: 'السعر اتغيّر. شوف السعر الجديد وجرّب تاني.',
  market_not_enough_gold: 'الدهب مش كفاية.',
  market_not_enough_resource: 'مفيش كفاية في المخزن.',
  market_resource_full: 'المخزن مش هيشيل الكمية دي. اصرف منه الأول أو اشتري أقل.',
  market_gold_full: 'خزنة الدهب مش هتشيل الكمية دي. اصرف دهب الأول أو بيع أقل.',
  caravan_after_season: 'القافلة مش هتلحق توصل قبل نهاية الموسم.',
  rate_limited: 'كتير أوي، استنى شوية وجرب تاني.',
  unauthorized: 'لازم تسجل دخول تاني.',
  forbidden: 'مدير الموسم هو اللي يقدر يبدأه.',
  bad_request: 'فيه حاجة ناقصة أو غلط في البيانات.',
  not_found: 'مش لاقيين الحاجة دي.',
  profile_required: 'اكتب اسمك الأول.',
  season_closed: 'الموسم ده خلص.',
  season_over: 'الموسم ده خلص.',
  season_not_ended: 'الموسم لازم يخلص الأول.',
  season_not_started: 'الموسم لسه ما بدأش.',
  building_unavailable: 'المبنى ده لسه مش متاح.',
  demolish_busy: 'استنى الشغل اللي في المبنى يخلص.',
  demolish_under_attack: 'مينفعش تهدم وفيه هجوم جاي على الإقليم.',
  already_building: 'المبنى ده بيتبني أو مستني في الطابور.',
  max_level: 'المبنى وصل لأعلى مستوى.',
  queue_full: 'الطابور مليان.',
  not_enough_resources: 'الموارد مش كفاية.',
  unit_unavailable: 'الوحدة دي لسه مش متاحة.',
  garrison_full: `الإقليم بيشيل ${FORMATION_V6.garrisonMax} جندي بالكتير، باللي بيتدربوا واللي جايين في السكة.`,
  army_too_big: `الجيش الهجومي ${FORMATION_V6.maxFighters} جندي بالكتير.`,
  ambush_not_allowed: 'الكمين ده مش هينفع: لازم 12 لـ 15 جندي من نوع واحد، وقدامهم صف، والأرض مش جبل.',
  bad_count: 'العدد مش مظبوط (من 1 لـ 500).',
  same_region: 'الجيش أصلاً في الإقليم ده.',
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
  upgrade_not_open: 'المستوى ده لسه ما اتفتحش.',
  chest_gone: 'الصندوق ده اتفتح أو وقته خلص.',
  chest_no_room: 'المخزن مليان. اصرف شوية وافتحه تاني.',
  not_active_economy: 'الموسم ده مفيهوش معسكرات.',
  no_tries: 'محاولاتك خلصت. بترجع واحدة كل ساعتين.',
  camp_gone: 'المعسكر ده مشي. بص على الخريطة تاني.',
  camp_over: 'المعركة دي خلصت.',
  expedition_wait: 'البعثة مرة واحدة في اليوم.',
  expedition_late: 'الموسم هيخلص قبل ما البعثة ترجع.',
  expedition_attacked: 'فيه هجوم جاي على الإقليم ده. جنوده يفضلوا فيه.',
  corridor_changed: 'الدهليز اتغير. افتحه تاني.',
  corridor_closed: 'الدهليز ده لسه مقفول.',
  corridor_later: 'المرحلة دي لسه ما فتحتش. كل يوم بيفتح جديد.',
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
  region_reserved: 'الأرض دي محجوزة للمملكة اللي بتبدأ جنبها.',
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
