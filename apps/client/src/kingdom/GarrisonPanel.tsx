import { useMemo, useState } from 'react';
import {
  DEFENCE_RULE_IDS,
  DEFENCE_RULES,
  GARRISON_GROUP_NAMES,
  garrisonCapacity,
  isUnitId,
  UNITS,
  unitsTotal,
  validateGarrison,
  type DefenceRuleId,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { ERROR_MESSAGES } from '../format.ts';

type Split = Partial<Record<UnitId, number>>;
type Group = 'wall' | 'gate';
const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);

/** Wall / gate / reserve split of the troops in the capital + the defence rule (M2 step 3). */
export function GarrisonPanel(props: {
  stationed: UnitCounts;
  pieces: readonly { kind: 'wall_wood' | 'wall_stone' | 'gate' | 'tower' | string }[];
  saved: { wall: UnitCounts; gate: UnitCounts; rule: DefenceRuleId };
  busy: boolean;
  onSave: (orders: { wall: UnitCounts; gate: UnitCounts; rule: DefenceRuleId }) => void;
  onClose: () => void;
}) {
  const { stationed, saved } = props;
  const [wall, setWall] = useState<Split>({ ...saved.wall });
  const [gate, setGate] = useState<Split>({ ...saved.gate });
  const [rule, setRule] = useState<DefenceRuleId>(saved.rule);
  const cap = useMemo(() => garrisonCapacity(props.pieces as { kind: never }[]), [props.pieces]);
  const check = useMemo(
    () => validateGarrison({ wall, gate, rule, stationed, pieces: props.pieces as { kind: never }[] }),
    [wall, gate, rule, stationed, props.pieces],
  );
  const ids = (Object.keys(stationed) as UnitId[]).filter((id) => (stationed[id] ?? 0) > 0);

  const bump = (group: Group, id: UnitId, d: number) => {
    const set = group === 'wall' ? setWall : setGate;
    set((s) => ({ ...s, [id]: Math.max(0, (s[id] ?? 0) + d) }));
  };
  const reserveOf = (id: UnitId) => Math.max(0, (stationed[id] ?? 0) - (wall[id] ?? 0) - (gate[id] ?? 0));

  return (
    <>
      <div className="fort-row">
        <span className="fort-sum">
          {GARRISON_GROUP_NAMES.wall} {unitsTotal(wall)}/{cap.wall} · {GARRISON_GROUP_NAMES.gate}{' '}
          {unitsTotal(gate)}/{cap.gate}
        </span>
        <button className="btn small secondary" onClick={props.onClose}>
          إلغاء
        </button>
        <button
          className="btn small"
          disabled={props.busy || !check.ok}
          onClick={() => check.ok && props.onSave({ wall: check.orders.wall, gate: check.orders.gate, rule })}
        >
          احفظ
        </button>
      </div>
      {ids.length === 0 ? (
        <p className="fort-sum">مفيش جنود في العاصمة. درّب جيش الأول.</p>
      ) : (
        <div className="garrison-table">
          <div className="garrison-head">
            <span />
            <span>{GARRISON_GROUP_NAMES.wall}</span>
            <span>{GARRISON_GROUP_NAMES.gate}</span>
            <span>{GARRISON_GROUP_NAMES.reserve}</span>
          </div>
          {ids.map((id) => (
            <div className="garrison-line" key={id}>
              <span>
                {unitName(id)} <small>({stationed[id]})</small>
              </span>
              {(['wall', 'gate'] as const).map((g) => (
                <span className="stepper" key={g}>
                  <button
                    className="chip"
                    aria-label={`قلل ${unitName(id)} ${GARRISON_GROUP_NAMES[g]}`}
                    onClick={() => bump(g, id, -1)}
                  >
                    −
                  </button>
                  <b>{(g === 'wall' ? wall : gate)[id] ?? 0}</b>
                  <button
                    className="chip"
                    aria-label={`زوّد ${unitName(id)} ${GARRISON_GROUP_NAMES[g]}`}
                    onClick={() => bump(g, id, 1)}
                  >
                    +
                  </button>
                </span>
              ))}
              <b className="garrison-reserve">{reserveOf(id)}</b>
            </div>
          ))}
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
      {!check.ok ? <p className="fort-err">{ERROR_MESSAGES[check.error]}</p> : null}
    </>
  );
}
