import {
  BUILDINGS,
  GAME_TIME_ZONE,
  RESOURCES,
  TERRAINS,
  UNITS,
  type ApiErrorCode,
  type RefusalDetails,
  type RefusalValue,
} from '@mamalik/shared';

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

/** A date-time in game time (Cairo), Arabic month names, Latin digits. */
export function formatGameTime(utc: number): string {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: GAME_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(utc);
}

/** "٢ ساعة و٥ دقيقة" style countdown, in Latin digits: "2س 05د", "4د 09ث", "45ث". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}س ${pad(m)}د`;
  if (m > 0) return `${m}د ${pad(s)}ث`;
  return `${s}ث`;
}

export const ERROR_MESSAGES: Record<ApiErrorCode | 'internal' | 'network', string> = {
  same_kingdom: 'اختار مملكة تانية.',
  pact_exists: 'فيه عهد ساري أو عرض لسه معلق بينكم.',
  pact_unavailable: 'العهد ده مبقاش متاح للإجراء ده.',
  pact_hostilities: 'ارجعوا الجيوش وانهوا الحصار قبل ما تعقدوا العهد.',
  pact_partner_cannot_pay: 'الطرف التاني مش معاه دهب يكفي رسوم العهد.',
  pact_confirmation_required: 'راجع أمر المسير وأكّد نقض العهد أو استنى لما العهد ينتهي.',
  trade_limit: 'اقفل عرض مفتوح الأول.',
  trade_unavailable: 'العرض ده مبقاش متاح.',
  trade_maker_cannot_pay: 'صاحب العرض مش معاه البضاعة دلوقتي.',
  market_storage_full: 'فضّي مكان في المخزن أو بدّل كمية أقل.',
  caravan_after_season: 'القافلة مش هتلحق توصل قبل نهاية الموسم.',
  quest_incomplete: 'كمّل المهمة والخطوات اللي قبلها الأول.',
  rate_limited: 'كتير أوي، استنى شوية وجرب تاني.',
  unauthorized: 'لازم تسجل دخول تاني.',
  bad_request: 'فيه حاجة ناقصة أو غلط في البيانات.',
  not_found: 'مش لاقيين الحاجة دي.',
  profile_required: 'اكتب اسمك الأول.',
  season_closed: 'الموسم ده خلص.',
  season_full: 'الموسم ده اتملى.',
  already_joined: 'انت داخل الموسم ده خلاص.',
  name_taken: 'الاسم ده محجوز، اختار اسم تاني.',
  season_not_started: 'الموسم لسه ما بدأش.',
  building_unavailable: 'المبنى ده لسه مش متاح.',
  wrong_location: 'المبنى ده مينفعش في الأرض دي.',
  no_production_here: 'الأرض دي مفيهاش إنتاج للمبنى ده.',
  already_building: 'المبنى ده بيتبني أو مستني في الطابور.',
  max_level: 'المبنى وصل لأعلى مستوى.',
  castle_level_too_low: 'ارفع مستوى القلعة الأول.',
  queue_full: 'الطابور مليان.',
  not_enough_resources: 'الموارد مش كفاية.',
  unit_unavailable: 'الوحدة دي لسه مش متاحة.',
  bad_count: 'العدد مش مظبوط (من 1 لـ 500).',
  no_training_building: 'لازم تبني المبنى بتاع التدريب الأول في العاصمة.',
  not_enough_population: 'السكان مش كفاية لجنود زيادة. ابني بيوت.',
  training_queue_full: 'طابور التدريب مليان.',
  no_army: 'مفيش جيش في المكان ده.',
  not_enough_units: 'العدد اللي طلبته أكبر من اللي عندك.',
  no_route: 'مفيش طريق للمكان ده.',
  same_region: 'الجيش أصلاً في الإقليم ده.',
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
  garrison_bad_rule: 'قاعدة الدفاع دي مش معروفة.',
  garrison_bad_unit: 'وحدة مش معروفة أو عدد غلط.',
  garrison_not_enough_units: 'مفيش جنود كفاية في العاصمة.',
  garrison_wall_full: 'السور مش بيشيل الجنود دول. ابني أسوار أو أبراج أكتر.',
  garrison_gate_full: 'البوابة مش بتشيل الجنود دول. ابني بوابة تانية.',
  field_bad_position: 'الموقع ده مش موجود في الميدان.',
  field_bad_stance: 'الكمين متاح في الغابات بس.',
  field_bad_threshold: 'اختار نسبة خسائر بين ١ و٩٩٪ للانسحاب.',
  field_bad_unit: 'راجع الوحدات والأعداد في الميدان.',
  army_too_small: 'الجيش صغير على عاصمة. محتاج 40 جندي على الأقل.',
  capital_protected: 'العاصمة دي لسه محمية بعد ما سقطت.',
  vassal_cannot_attack_overlord: 'انت تابع، مينفعش تهاجم سيدك. اعلن الثورة.',
  vassal_capital_locked: 'عاصمة التابع مقفولة. الثورة بس هي اللي بتحررها.',
  vassal_garrison_required: 'لازم تسيب حامية في عاصمة التابع.',
  siege_not_foreign: 'الحصار على أراضي لاعب تاني بس.',
  siege_not_found: 'الحصار ده خلص.',
  not_a_vassal: 'انت مش تابع.',
  rebellion_pending: 'الثورة معلنة وهتبدأ كمان شوية.',
  truce_hours: 'مفيش معارك أثناء هدنة الليل (1 ص – 9 ص).',
  army_not_marching: 'اختار جيش لسه في طريقه للهدف.',
  internal: 'حصلت مشكلة عندنا، جرب تاني كمان شوية.',
  network: 'مفيش اتصال بالسيرفر.',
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
};

const label = (value: string) => valueLabels[value] ?? value;
function refusalValue(value: RefusalValue): string {
  if (typeof value === 'number') return String(Math.round(value * 10) / 10);
  if (typeof value === 'string') return label(value);
  if (Array.isArray(value)) return value.map(label).join('، ');
  return Object.entries(value)
    .map(([id, n]) => `${label(id)} ${Math.round(Number(n) * 10) / 10}`)
    .join('، ');
}

export function errorMessage(err: unknown): string {
  const { code, details } = (err ?? {}) as { code?: string; details?: RefusalDetails };
  const message =
    code && code in ERROR_MESSAGES
      ? ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES]
      : ERROR_MESSAGES.internal;
  const text = [message];
  if (details?.need !== undefined) text.push(`المطلوب ${refusalValue(details.need)}`);
  if (details?.have !== undefined) text.push(`المتاح ${refusalValue(details.have)}`);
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
