import { GAME_TIME_ZONE, type ApiErrorCode } from '@mamalik/shared';

/** Whole units, Latin digits, thousands separators. Stock is fractional internally; players see floors. */
export function formatAmount(n: number): string {
  return Math.floor(n).toLocaleString('en-US');
}

/** "+30/ساعة" style rate; negative rates keep their sign. */
export function formatRate(perHour: number): string {
  const rounded = Math.round(perHour * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString('en-US')}/ساعة`;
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

export const ERROR_MESSAGES: Record<ApiErrorCode | 'internal' | 'network', string> = {
  unauthorized: 'لازم تسجل دخول تاني.',
  bad_request: 'فيه حاجة ناقصة أو غلط في البيانات.',
  not_found: 'مش لاقيين الحاجة دي.',
  profile_required: 'اكتب اسمك الأول.',
  season_closed: 'الموسم ده خلص.',
  season_full: 'الموسم ده اتملى.',
  already_joined: 'انت داخل الموسم ده خلاص.',
  name_taken: 'الاسم ده محجوز، اختار اسم تاني.',
  internal: 'حصلت مشكلة عندنا، جرب تاني كمان شوية.',
  network: 'مفيش اتصال بالسيرفر.',
};

export function errorMessage(err: unknown): string {
  const code = (err as { code?: string }).code;
  return code && code in ERROR_MESSAGES
    ? ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES]
    : ERROR_MESSAGES.internal;
}
