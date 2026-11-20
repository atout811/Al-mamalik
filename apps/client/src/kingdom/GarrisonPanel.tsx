import { useEffect, useMemo, useRef, useState } from 'react';
import {
  boardFromOrders,
  checkBoard,
  DEFENCE_RULE_IDS,
  DEFENCE_RULES,
  GARRISON_GROUP_NAMES,
  isUnitId,
  moveSquad,
  ordersFromDrag,
  UNITS,
  unitsTotal,
  type DefenceRuleId,
  type DefenceZone,
  type DragBoard,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { ERROR_MESSAGES } from '../format.ts';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const ZONES: readonly DefenceZone[] = ['wall', 'gate', 'reserve'];
const ZONE_ICON: Record<DefenceZone, string> = { wall: '🧱', gate: '🚪', reserve: '🛡️' };
/** Long-press time before a finger lifts a squad, so ordinary swipes still scroll. */
export const LONG_PRESS_MS = 380;
const CHUNKS = [5, 10, Infinity] as const;

interface Lift {
  unit: UnitId;
  from: DefenceZone;
  x: number;
  y: number;
}

/**
 * Drag to defend (M3 step 3): squads are tokens that are long-pressed and dragged onto the wall, the gate
 * or the reserve of the capital. Capacity shows while dragging; tapping a token then a zone also works.
 * Saves through the existing garrison command (`ordersFromDrag` → `validateGarrison` on the server).
 */
export function GarrisonPanel(props: {
  stationed: UnitCounts;
  pieces: readonly { kind: string }[];
  saved: { wall: UnitCounts; gate: UnitCounts; rule: DefenceRuleId };
  busy: boolean;
  onSave: (orders: { wall: UnitCounts; gate: UnitCounts; rule: DefenceRuleId }) => void;
  onClose: () => void;
}) {
  const { stationed, saved } = props;
  const [board, setBoard] = useState<DragBoard>(() => boardFromOrders(stationed, saved));
  const [rule, setRule] = useState<DefenceRuleId>(saved.rule);
  const [chunk, setChunk] = useState<number>(Infinity);
  const [lift, setLift] = useState<Lift | null>(null);
  const [picked, setPicked] = useState<{ unit: UnitId; from: DefenceZone } | null>(null);
  const [over, setOver] = useState<DefenceZone | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const pieces = props.pieces as { kind: never }[];
  const { cap, error } = useMemo(
    () => checkBoard(board, rule, stationed, pieces),
    [board, rule, stationed, pieces],
  );
  const ids = (Object.keys(stationed) as UnitId[]).filter((id) => (stationed[id] ?? 0) > 0);
  const reserveOf = (id: UnitId) =>
    Math.max(0, (stationed[id] ?? 0) - (board.wall[id] ?? 0) - (board.gate[id] ?? 0));
  const count = (z: DefenceZone, id: UnitId) => (z === 'reserve' ? reserveOf(id) : (board[z][id] ?? 0));
  const used = (z: 'wall' | 'gate') => unitsTotal(board[z]);

  const drop = (unit: UnitId, from: DefenceZone, to: DefenceZone) =>
    setBoard((b) => moveSquad(b, stationed, cap, unit, from, to, chunk));
  const zoneAt = (x: number, y: number): DefenceZone | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-zone]');
    return (el?.dataset['zone'] as DefenceZone | undefined) ?? null;
  };

  // While a squad is lifted the page must not scroll under the finger.
  useEffect(() => {
    const el = root.current;
    if (!el || !lift) return;
    const stop = (e: TouchEvent) => e.preventDefault();
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, [lift]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const startPress = (e: React.PointerEvent, unit: UnitId, from: DefenceZone) => {
    if ((from !== 'reserve' ? (board[from][unit] ?? 0) : reserveOf(unit)) <= 0) return;
    const { clientX, clientY, pointerType } = e;
    e.currentTarget.setPointerCapture(e.pointerId);
    const begin = () => {
      setPicked(null);
      setLift({ unit, from, x: clientX, y: clientY });
    };
    window.clearTimeout(timer.current);
    if (pointerType === 'mouse') begin();
    else timer.current = window.setTimeout(begin, LONG_PRESS_MS);
  };
  const move = (e: React.PointerEvent) => {
    if (!lift) return;
    setLift({ ...lift, x: e.clientX, y: e.clientY });
    setOver(zoneAt(e.clientX, e.clientY));
  };
  const end = (e: React.PointerEvent, unit: UnitId, from: DefenceZone) => {
    const wasPressing = timer.current !== undefined;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (lift) {
      const to = zoneAt(e.clientX, e.clientY);
      if (to && to !== lift.from) drop(lift.unit, lift.from, to);
      else if (to) setPicked({ unit: lift.unit, from: lift.from });
      setLift(null);
      setOver(null);
    } else if (wasPressing) {
      // A short tap picks the squad; a tap on a zone then drops it there.
      setPicked((p) => (p && p.unit === unit && p.from === from ? null : { unit, from }));
    }
  };

  const tapZone = (z: DefenceZone) => {
    if (!picked) return;
    drop(picked.unit, picked.from, z);
    setPicked(null);
  };

  const fillOf = (z: 'wall' | 'gate') => (cap[z] > 0 ? Math.min(100, (used(z) / cap[z]) * 100) : 0);

  return (
    <div className="defence-board" ref={root} dir="rtl">
      <div className="fort-row">
        <span className="fort-sum">اسحب الفرق (اضغط مطوّلاً ثم اسحب) على السور أو البوابة أو الاحتياطي</span>
        <button className="btn small secondary" onClick={props.onClose}>
          إلغاء
        </button>
        <button
          className="btn small"
          disabled={props.busy || error !== null}
          onClick={() => {
            const o = ordersFromDrag(board, rule);
            props.onSave({ wall: o.wall, gate: o.gate, rule });
          }}
        >
          احفظ
        </button>
      </div>
      {ids.length === 0 ? (
        <p className="fort-sum">مفيش جنود في العاصمة. درّب جيش الأول.</p>
      ) : (
        <>
          <div className="chunk-row" role="radiogroup" aria-label="حجم النقل">
            {CHUNKS.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={chunk === c}
                className={chunk === c ? 'chip on' : 'chip'}
                onClick={() => setChunk(c)}
              >
                {c === Infinity ? 'الفرقة كلها' : `${c} جنود`}
              </button>
            ))}
          </div>
          {ZONES.map((z) => (
            <div
              key={z}
              data-zone={z}
              className={`defence-zone zone-${z}${over === z ? ' over' : ''}${picked ? ' pickable' : ''}`}
              onClick={() => tapZone(z)}
            >
              <div className="zone-head">
                <b>
                  {ZONE_ICON[z]} {GARRISON_GROUP_NAMES[z]}
                </b>
                {z !== 'reserve' && (
                  <small className={used(z) >= cap[z] ? 'zone-full' : undefined}>
                    {used(z)}/{cap[z]}
                  </small>
                )}
              </div>
              {z !== 'reserve' && (
                <div className="zone-meter" aria-hidden="true">
                  <i style={{ inlineSize: `${fillOf(z)}%` }} />
                </div>
              )}
              <div className="zone-squads">
                {ids
                  .filter((id) => count(z, id) > 0)
                  .map((id) => (
                    <button
                      key={id}
                      className={`squad${picked?.unit === id && picked.from === z ? ' picked' : ''}${
                        lift?.unit === id && lift.from === z ? ' lifted' : ''
                      }`}
                      aria-label={`${unitName(id)} ${count(z, id)} في ${GARRISON_GROUP_NAMES[z]}`}
                      onPointerDown={(e) => startPress(e, id, z)}
                      onPointerMove={move}
                      onPointerUp={(e) => end(e, id, z)}
                      onPointerCancel={() => {
                        window.clearTimeout(timer.current);
                        timer.current = undefined;
                        setLift(null);
                        setOver(null);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {unitName(id)} <b>{count(z, id)}</b>
                    </button>
                  ))}
                {ids.every((id) => count(z, id) === 0) && <small className="muted">فاضي</small>}
              </div>
            </div>
          ))}
        </>
      )}
      {lift && (
        <div className="squad ghost" style={{ left: lift.x, top: lift.y }} aria-hidden="true">
          {unitName(lift.unit)}
        </div>
      )}
      <div className="fort-tools" role="radiogroup" aria-label="قاعدة الدفاع">
        {DEFENCE_RULE_IDS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={rule === id}
            className={rule === id ? 'chip on' : 'chip'}
            onClick={() => setRule(id)}
          >
            {DEFENCE_RULES[id].nameAr}
          </button>
        ))}
      </div>
      <p className="fort-sum">{DEFENCE_RULES[rule].descriptionAr}</p>
      {error ? <p className="fort-err">{ERROR_MESSAGES[error]}</p> : null}
    </div>
  );
}
