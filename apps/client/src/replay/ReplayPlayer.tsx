import { useEffect, useMemo, useRef, useState } from 'react';
import { FORTS, siegeReportLines, type Phase, type SiegeLog } from '@mamalik/shared';
import { ReplayGrid, type ReplayGridHandle } from '../kingdom/ReplayGrid.tsx';
import type { Placed } from '../kingdom/layout.ts';
import { replayAt, timelineMarks } from './state.ts';

/** One tick is half a second of replay at 1x (a 120-tick battle is a minute). */
const TICKS_PER_SECOND = 2;
const PHASE_AR: Record<Phase, string> = {
  approach: 'الاقتراب',
  siege: 'الحصار',
  assault: 'الاقتحام',
  inside: 'القتال جوه',
  result: 'النتيجة',
};
const LABELS = {
  phase: (p: Phase) => `مرحلة ${PHASE_AR[p]}`,
  breach: (k: keyof typeof FORTS) => `${FORTS[k].nameAr} وقع`,
  lost: 'فرقة اتبادت',
  trap: 'فخ أباد فرقة',
  end: 'النهاية',
};

/** Plays a stored sim v2 log on the capital grid. Time lives here; Phaser only draws the tick it is given. */
export function ReplayPlayer({
  log,
  placed,
  title,
  onClose,
}: {
  log: SiegeLog;
  placed: Placed[];
  title: string;
  onClose: () => void;
}) {
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  const handle = useRef<ReplayGridHandle | null>(null);
  const speed = fast ? 2 : 1;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (nowMs: number) => {
      const dt = Math.min(0.1, (nowMs - last) / 1000);
      last = nowMs;
      let reachedEnd = false;
      setTick((t) => {
        const next = t + dt * TICKS_PER_SECOND * speed;
        if (next >= log.endTick) {
          reachedEnd = true;
          return log.endTick;
        }
        return next;
      });
      if (reachedEnd) setPlaying(false);
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, log.endTick]);

  const marks = useMemo(() => timelineMarks(log, LABELS), [log]);
  const lines = useMemo(() => siegeReportLines(log), [log]);
  const whole = Math.floor(tick);
  const state = useMemo(() => replayAt(log, whole), [log, whole]);
  const atEnd = tick >= log.endTick;
  const pct = (t: number) => `${(t / Math.max(1, log.endTick)) * 100}%`;
  const alive = (side: 'attacker' | 'defender') =>
    state.squads.filter((s) => s.side === side && !s.lost).reduce((n, s) => n + s.count, 0);

  const toggle = () => {
    if (atEnd) {
      setTick(0);
      setPlaying(true);
    } else setPlaying((p) => !p);
  };
  const seek = (t: number) => {
    setPlaying(false);
    setTick(Math.max(0, Math.min(log.endTick, t)));
  };

  return (
    <div className="replay-overlay" dir="rtl" role="dialog" aria-label={title}>
      <header className="replay-head">
        <strong>{title}</strong>
        <span className="replay-phase">{PHASE_AR[state.phase]}</span>
        <button className="btn small secondary" onClick={onClose}>
          اقفل
        </button>
      </header>

      <div className="replay-stage">
        <ReplayGrid log={log} placed={placed} tick={tick} handle={handle} />
        <div className="map-tools">
          <button className="icon-btn" aria-label="تكبير" onClick={() => handle.current?.zoomBy(1.4)}>
            +
          </button>
          <button className="icon-btn" aria-label="تصغير" onClick={() => handle.current?.zoomBy(1 / 1.4)}>
            −
          </button>
          <button className="icon-btn" aria-label="المعركة كلها" onClick={() => handle.current?.zoomBy(0)}>
            ⤢
          </button>
        </div>
        <div className="replay-score" aria-live="off">
          <span className="us">⚔️ مهاجمين {alive('attacker')}</span>
          <span className="them">🛡️ مدافعين {alive('defender')}</span>
        </div>
      </div>

      <div className="replay-controls">
        <button
          className="btn small"
          onClick={toggle}
          aria-label={playing ? 'وقّف' : atEnd ? 'من الأول' : 'شغّل'}
        >
          {playing ? '⏸' : atEnd ? '↺' : '▶'}
        </button>
        <button
          className={fast ? 'chip on' : 'chip'}
          aria-pressed={fast}
          onClick={() => setFast((f) => !f)}
          aria-label="سرعة مضاعفة"
        >
          ×2
        </button>
        <div className="replay-track" dir="ltr">
          <input
            type="range"
            min={0}
            max={log.endTick}
            step={0.1}
            value={tick}
            aria-label="مكان في المعركة"
            onChange={(e) => seek(Number(e.target.value))}
          />
          <div className="replay-marks" aria-hidden="false">
            {marks.map((m, i) => (
              <button
                key={`${m.t}-${m.kind}-${i}`}
                className={`mark ${m.kind}`}
                style={{ insetInlineStart: pct(m.t) }}
                title={m.label}
                aria-label={`${m.label} — ${Math.round(m.t / TICKS_PER_SECOND)} ث`}
                onClick={() => seek(m.t)}
              />
            ))}
          </div>
        </div>
        <span className="replay-time">
          {Math.round(whole / TICKS_PER_SECOND)}/{Math.round(log.endTick / TICKS_PER_SECOND)} ث
        </span>
      </div>

      <ul className="replay-report">
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
