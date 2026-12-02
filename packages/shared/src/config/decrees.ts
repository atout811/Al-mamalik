import type { StockResource } from './economy.ts';
import { arabicDigits } from '../journal/journal.ts';

export type DecreeEffect = StockResource | 'foodUpkeep' | 'build' | 'train' | 'march';

export interface DailyDecree {
  readonly title: string;
  readonly line: string;
  readonly effect: DecreeEffect;
  readonly multiplier: number;
}

const percent = (n: number) => `${arabicDigits(n)}\u066a`;

export const DECREES = [
  { title: 'موسم الحصاد', line: `إنتاج الأكل بيزيد ${percent(25)}`, effect: 'food', multiplier: 1.25 },
  { title: 'يوم الحطّابين', line: `إنتاج الخشب بيزيد ${percent(20)}`, effect: 'wood', multiplier: 1.2 },
  { title: 'صخر صعب', line: `إنتاج الحجر بيقل ${percent(20)}`, effect: 'stone', multiplier: 0.8 },
  { title: 'عِرق دهب', line: `إنتاج الدهب بيزيد ${percent(20)}`, effect: 'gold', multiplier: 1.2 },
  {
    title: 'تموين الجيش',
    line: `العساكر بياكلوا أقل بـ${percent(25)}`,
    effect: 'foodUpkeep',
    multiplier: 0.75,
  },
  { title: 'يوم البنّايين', line: `وقت البنا بيقل ${percent(20)}`, effect: 'build', multiplier: 0.8 },
  { title: 'يوم التدريب', line: `وقت التدريب بيقل ${percent(20)}`, effect: 'train', multiplier: 0.8 },
  { title: 'طرق موحلة', line: `وقت مشي الجيوش بيزيد ${percent(25)}`, effect: 'march', multiplier: 1.25 },
] as const satisfies readonly DailyDecree[];
