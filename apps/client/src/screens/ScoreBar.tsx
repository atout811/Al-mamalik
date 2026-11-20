import { useState } from 'react';
import { POINTS } from '@mamalik/shared';
import type { MapView } from '../api.ts';

/** "Rank 3 of 5 · 180 points · 14 days left". Tap it to see how points are earned and the table. */
export function ScoreBar({ map, now }: { map: MapView; now: number }) {
  const [open, setOpen] = useState(false);
  const me = map.scores.find((s) => s.kingdomId === map.myKingdomId);
  if (!me) return null;
  const daysLeft = Math.max(0, Math.ceil((map.season.endsAt - now) / 86_400_000));
  const b = me.breakdown;
  return (
    <div className="score-bar" dir="rtl">
      <button
        className="score-summary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        aria-label="النقط وإزاي بتتكسب"
      >
        <span>
          المركز <b>{me.rank}</b> من {map.scores.length}
        </span>
        <span>
          <b>{me.points}</b> نقطة
        </span>
        <span>باقي {daysLeft} يوم</span>
      </button>
      {open && (
        <div className="score-detail">
          <strong>إزاي بتتكسب النقط</strong>
          <ul>
            <li>عاصمتك مستقلة آخر الموسم: {POINTS.independentCapital}</li>
            <li>كل تابع عندك: {POINTS.perVassal}</li>
            <li>إقليم نادر (دهب، خيول، حديد): {POINTS.rareRegion}</li>
            <li>إقليم عادي: {POINTS.ordinaryRegion}</li>
            <li>كل معركة تكسبها: {POINTS.battleWon}</li>
            <li>القلعة الكبرى: {POINTS.citadelHour} كل ساعة (لسه مش متحسوبة)</li>
          </ul>
          <small className="muted">
            نقطك: عاصمة {b.capital} · توابع {b.vassals} · نادر {b.rare} · عادي {b.ordinary} · معارك{' '}
            {b.battles}
          </small>
          <ol className="score-table">
            {map.scores.map((s) => (
              <li key={s.kingdomId} className={s.kingdomId === map.myKingdomId ? 'me' : ''}>
                <span>{s.rank}</span>
                <span>{s.name}</span>
                <b>{s.points}</b>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
