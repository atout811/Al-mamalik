import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  attackerHints,
  defenderLessons,
  FORTS,
  rematchLines,
  siegeHeat,
  siegeReportLines,
  type Cell,
  type Phase,
  type SiegeLog,
} from '@mamalik/shared';
import { ReplayGrid, type ReplayGridHandle } from '../kingdom/ReplayGrid.tsx';
import type { Placed } from '../kingdom/layout.ts';
import { atlasChrome } from '../ui/sceneArt.ts';
import { setBattleMusic } from '../ui/sound.ts';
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
  onFix,
  before,
  role = 'defender',
}: {
  log: SiegeLog;
  placed: Placed[];
  title: string;
  onClose: () => void;
  /** "Fix it": the player closes the replay and opens the defence editor on this cell. */
  onFix?: (focus: Cell) => void;
  /** The same attack against the layout as it was: shows a before/after summary (rematch). */
  before?: SiegeLog;
  role?: 'defender' | 'attacker';
}) {
  const [state, setState] = useState(() => replayAt(log, 0));
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  const [heatOn, setHeatOn] = useState(false);
  const [tab, setTab] = useState<'defender' | 'attacker'>(role);
  const handle = useRef<ReplayGridHandle | null>(null);
  const track = useRef<HTMLInputElement>(null);
  const cursor = useRef({ tick: 0, state });
  const speed = fast ? 2 : 1;

  const showTick = useCallback(
    (tick: number, playing = false) => {
      const frame = cursor.current;
      frame.tick = tick;
      if (frame.state.tick !== Math.floor(tick)) {
        frame.state = replayAt(log, tick);
        setState(frame.state);
      }
      const input = track.current;
      const thumb = Math.round(tick * 10) / 10;
      if (input && input.valueAsNumber !== thumb) input.valueAsNumber = thumb;
      handle.current?.setFrame(frame.state, tick, playing);
    },
    [log],
  );

  useEffect(() => {
    setBattleMusic(true);
    return () => setBattleMusic(false);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (nowMs: number) => {
      const dt = Math.min(0.1, (nowMs - last) / 1000);
      last = nowMs;
      const next = Math.min(log.endTick, cursor.current.tick + dt * TICKS_PER_SECOND * speed);
      showTick(next, true);
      if (next >= log.endTick) setPlaying(false);
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, log.endTick, showTick]);

  const marks = useMemo(() => timelineMarks(log, LABELS), [log]);
  const lines = useMemo(() => siegeReportLines(log), [log]);
  const lessons = useMemo(() => defenderLessons(log), [log]);
  const hints = useMemo(() => attackerHints(log), [log]);
  const compare = useMemo(() => (before ? rematchLines(before, log) : null), [before, log]);
  const whole = state.tick;
  const atEnd = whole >= log.endTick;
  const heat = useMemo(() => (heatOn ? siegeHeat(log, whole) : null), [heatOn, log, whole]);
  const pct = (t: number) => `${(t / Math.max(1, log.endTick)) * 100}%`;
  const alive = useMemo(() => {
    const totals = { attacker: 0, defender: 0 };
    for (const squad of state.squads) if (!squad.lost) totals[squad.side] += squad.count;
    return totals;
  }, [state]);

  const toggle = () => {
    if (atEnd) {
      showTick(0);
      setPlaying(true);
    } else setPlaying((p) => !p);
  };
  const seek = (t: number) => {
    setPlaying(false);
    showTick(Math.max(0, Math.min(log.endTick, t)));
  };

  return (
    <div className="replay-overlay" dir="rtl" role="dialog" aria-label={title} style={atlasChrome}>
      <header className="replay-head">
        <strong>{title}</strong>
        <span className="replay-phase">{PHASE_AR[state.phase]}</span>
        <button className="btn small secondary" onClick={onClose}>
          اقفل
        </button>
      </header>

      <div className="replay-stage">
        <ReplayGrid log={log} placed={placed} initialState={state} heat={heat} handle={handle} />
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
          <span className="us">⚔️ مهاجمين {alive.attacker}</span>
          <span className="them">🛡️ مدافعين {alive.defender}</span>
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
        <button
          className={heatOn ? 'chip on' : 'chip'}
          aria-pressed={heatOn}
          onClick={() => setHeatOn((h) => !h)}
          aria-label="خريطة الحرارة"
        >
          🔥
        </button>
        <div className="replay-track" dir="ltr">
          <input
            ref={track}
            type="range"
            min={0}
            max={log.endTick}
            step={0.1}
            defaultValue={0}
            aria-label="مكان في المعركة"
            onInput={(e) => seek(e.currentTarget.valueAsNumber)}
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

      {heatOn && (
        <p className="heat-legend">
          <span className="wall">ضرر السور</span> <span className="breach">اتهدم</span>{' '}
          <span className="tower">ضرب الأبراج (نقط = قتلى)</span> <span className="trap">فخاخ</span>
        </p>
      )}

      <div className="replay-details">
        <div className="lessons">
          {compare && (
            <ul className="lesson-compare">
              {compare.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
          <div className="fort-tools" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'defender'}
              className={tab === 'defender' ? 'chip on' : 'chip'}
              onClick={() => setTab('defender')}
            >
              🛡️ دروس للمدافع
            </button>
            <button
              role="tab"
              aria-selected={tab === 'attacker'}
              className={tab === 'attacker' ? 'chip on' : 'chip'}
              onClick={() => setTab('attacker')}
            >
              ⚔️ نصايح للمهاجم
            </button>
          </div>
          {tab === 'defender' ? (
            <ul className="lesson-list">
              {lessons.map((l) => (
                <li key={l.id}>
                  <span>{l.textAr}</span>
                  {onFix && l.focus ? (
                    <button className="btn small" onClick={() => onFix(l.focus as Cell)}>
                      صلّحها
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <ul className="lesson-list">
              {hints.map((h, i) => (
                <li key={i}>
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ul className="replay-report">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
