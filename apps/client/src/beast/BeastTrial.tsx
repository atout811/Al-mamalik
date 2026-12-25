/**
 * Development only (`?beast=1`): the scorpion «أم العقارب» fought live, away from any season (owner, 2026-12-25). Her first
 * phase alone: choose four squads, lead them by hand for a minute and a half. Everything runs on the device; nothing is
 * saved, and the hours between two tries are not built.
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BEAST, BeastFight, type BattleReplayView, type V6xType } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { battleOf, FIRST, line, pickBlocks, PORTRAIT, resultOf } from './beastCards.ts';
import { BeastControls } from './beastControls.ts';
import { BeastLayer } from './beastLayer.ts';
import { BeastLessonFight } from './BeastLessonFight.tsx';
import { BeastStory } from './BeastStory.tsx';

interface Hunt {
  readonly health: number;
  readonly tries: number;
  readonly best: number;
  readonly last: number;
}
const FRESH: Hunt = { health: BEAST.health, tries: 0, best: 0, last: 0 };

export function BeastTrial() {
  const [hunt, setHunt] = useState<Hunt>(FRESH);
  const [stage, setStage] = useState<'story' | 'lesson' | 'intro' | 'pick'>('story');
  const [units, setUnits] = useState<readonly V6xType[]>(FIRST);
  const [fight, setFight] = useState<{
    battle: BattleReplayView;
    fight: BeastFight;
    layer: BeastLayer;
    controls: BeastControls;
  }>();
  const game = useRef(0);
  if (stage === 'lesson') return <BeastLessonFight onDone={() => setStage('intro')} />;
  if (stage === 'story')
    return createPortal(
      <div className="replay-overlay" style={{ background: '#1d5560' }} dir="rtl">
        <BeastStory onDone={() => setStage('lesson')} />
      </div>,
      document.body,
    );
  if (fight)
    return (
      <ReplayPlayerV6
        battle={fight.battle}
        log={fight.fight.log}
        viewer="attacker"
        guest={fight.layer}
        live={fight.controls}
        card={resultOf(hunt.health, fight.fight.log)}
        onClose={() => {
          const damage = Math.round(fight.fight.log.beast.damage);
          setHunt({
            health: Math.max(0, hunt.health - damage),
            tries: hunt.tries + 1,
            best: Math.max(hunt.best, damage),
            last: damage,
          });
          setFight(undefined);
          setStage('intro');
        }}
      />
    );

  const start = () => {
    // A new seed every time: her blows cannot be learnt by heart.
    game.current += 1;
    const made = new BeastFight({ units, seed: `${Date.now()}-${game.current}`, health: hunt.health });
    setFight({
      fight: made,
      layer: new BeastLayer(made.log, { now: hunt.health, full: BEAST.health }),
      controls: new BeastControls(made, () => resultOf(hunt.health, made.log)),
      battle: battleOf(made.log),
    });
  };
  const share = hunt.health / BEAST.health;
  const left = BEAST.tries - hunt.tries;
  const over = hunt.health <= 0 || left <= 0;
  const full = units.length === BEAST.squads;

  const intro: Block[] = [
    PORTRAIT,
    { k: 'bar', fill: share, label: `دمها ${arDigits(`${Math.ceil(share * 100)}%`)}` },
    ...(hunt.health <= 0
      ? [
          line(`درعها اتشقق في ${arDigits(hunt.tries)} محاولات. أحسن محاولة: ${arDigits(hunt.best)}`, {
            tone: 'good',
            center: true,
          }),
        ]
      : left <= 0
        ? [
            line(`محاولاتك خلصت وهي لسه واقفة. أحسن محاولة: ${arDigits(hunt.best)}`, {
              tone: 'bad',
              center: true,
            }),
          ]
        : [
            line(
              `فاضلك ${arDigits(left)} محاولات` +
                (hunt.tries ? ` · آخر مرة نزّلت ${arDigits(hunt.last)}` : ''),
              { center: true },
            ),
            line('المعركة لايف ودقيقة ونص. في التجربة المحاولات ورا بعض من غير انتظار.', { size: 14 }),
          ]),
  ];
  /** Pinned, so a short phone always shows the way on. */
  const bottomBar: Block[] =
    stage === 'pick'
      ? [
          {
            k: 'button',
            label: full ? 'ادخل المعركة' : `فاضل ${arDigits(BEAST.squads - units.length)}`,
            disabled: !full,
            w: 290,
            onTap: start,
          },
        ]
      : [
          {
            k: 'button',
            label: over ? 'من الأول' : 'اختار فرقك',
            w: 290,
            onTap: over ? () => setHunt(FRESH) : () => setStage('pick'),
          },
          { k: 'button', label: 'شرح سند تاني', color: 'grey', w: 220, onTap: () => setStage('lesson') },
        ];
  return createPortal(
    <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
      <PanelCanvas
        mode="modal"
        label="أم العقارب"
        model={{
          title: 'أم العقارب',
          maxHeight: 0.96,
          blocks: stage === 'pick' ? pickBlocks(units, setUnits) : intro,
          bottomBar,
        }}
      />
    </div>,
    document.body,
  );
}
