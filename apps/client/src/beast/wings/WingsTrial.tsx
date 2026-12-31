/** Trial page of its own (`wings.html`): the scorpion fight with the army commanded by wings. Nothing is saved. */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BEAST, BeastFight, type BattleReplayView, type V6xType } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { drawFighterToken } from '../../formation/fighterToken.ts';
import { ReplayPlayerV6 } from '../../replayV6/ReplayPlayerV6.tsx';
import { COLORS, kitText } from '../../ui/kit/index.ts';
import type { Block } from '../../ui/panel/blocks.ts';
import { PanelCanvas } from '../../ui/panel/PanelCanvas.tsx';
import { battleOf, line, PORTRAIT, resultOf } from '../beastCards.ts';
import { BeastLayer } from '../beastLayer.ts';
import { wingPlaces } from './wings.ts';
import { ALL, unitLine, unitName, WingsControls } from './wingsControls.ts';

type Slots = readonly (V6xType | null)[];
const FIRST: Slots = ['halberdier', 'shieldbearer', 'cavalry', 'archer'];
const SLOT_NAMES = ['الميسرة', 'القلب', 'الميمنة', 'الاحتياط'];

/** Three wings and the reserve behind them, as they will stand; under them the seven kinds. */
const board = (slots: Slots, onSlots: (s: Slots) => void): Block => ({
  k: 'custom',
  h: 372,
  sig: `wings:${slots.join()}`,
  draw: ({ scene, parent, w, scrolled }) => {
    const cell = (
      x: number,
      y: number,
      cw: number,
      ch: number,
      unit: V6xType | null,
      label: string,
      on: boolean,
      onTap: () => void,
    ) => {
      const box = scene.add
        .graphics()
        .fillStyle(on ? 0x1f6f66 : 0xd9c594, on ? 1 : 0.6)
        .fillRoundedRect(x - cw / 2 + 3, y + 3, cw - 6, ch - 6, 10)
        .lineStyle(on ? 3 : 1.5, on ? 0xf2c14e : 0x8f6b3a, 1)
        .strokeRoundedRect(x - cw / 2 + 3, y + 3, cw - 6, ch - 6, 10);
      const text = kitText(scene, x, y + ch - 18, label, {
        size: 13,
        bold: true,
        color: on ? COLORS.cream : COLORS.ink,
        align: 'center',
      }).setOrigin(0.5);
      if (text.width > cw - 12) text.setScale((cw - 12) / text.width);
      const hit = scene.add.zone(x, y + ch / 2, cw, ch).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => {
        if (!scrolled()) onTap();
      });
      parent.add([box, text, hit]);
      if (unit) parent.add(drawFighterToken(scene, unit, 1, { r: 19, badge: false }).setPosition(x, y + 34));
    };
    const third = w / 3;
    slots.forEach((u, i) => {
      const x = i < 3 ? third * (i + 0.5) : w / 2;
      cell(
        x,
        i < 3 ? 0 : 92,
        third,
        90,
        u,
        u ? `${SLOT_NAMES[i]}: ${unitName(u)}` : (SLOT_NAMES[i] ?? ''),
        !!u,
        () => onSlots(slots.map((o, k) => (k === i ? null : o))),
      );
    });
    ALL.forEach((u, i) => {
      const inRow = i < 4 ? 4 : 3;
      const x = w / 2 + ((inRow - 1) / 2 - (i % 4)) * (w / 4);
      const at = slots.indexOf(u);
      cell(x, 198 + Math.floor(i / 4) * 86, w / 4, 86, u, unitName(u), false, () => {
        const free = slots.indexOf(null);
        if (at >= 0) onSlots(slots.map((o, k) => (k === at ? null : o)));
        else if (free >= 0) onSlots(slots.map((o, k) => (k === free ? u : o)));
      });
      if (at >= 0)
        parent.add(
          scene.add
            .graphics()
            .fillStyle(0x3a2a1a, 0.45)
            .fillRoundedRect(x - w / 8 + 3, 201 + Math.floor(i / 4) * 86, w / 4 - 6, 80, 10),
        );
    });
  },
});

interface Hunt {
  readonly health: number;
  readonly tries: number;
  readonly best: number;
  readonly last: number;
}
const FRESH: Hunt = { health: BEAST.health, tries: 0, best: 0, last: 0 };

export function WingsTrial() {
  const [hunt, setHunt] = useState(FRESH);
  const [stage, setStage] = useState<'how' | 'pick'>('how');
  const [slots, setSlots] = useState<Slots>(FIRST);
  const [run, setRun] = useState<{
    battle: BattleReplayView;
    fight: BeastFight;
    layer: BeastLayer;
    controls: WingsControls;
  }>();
  const game = useRef(0);
  if (run)
    return (
      <ReplayPlayerV6
        battle={run.battle}
        log={run.fight.log}
        viewer="attacker"
        guest={run.layer}
        live={run.controls}
        card={resultOf(hunt.health, run.fight.log)}
        onClose={() => {
          const damage = Math.round(run.fight.log.beast.damage);
          setHunt({
            health: Math.max(0, hunt.health - damage),
            tries: hunt.tries + 1,
            best: Math.max(hunt.best, damage),
            last: damage,
          });
          setRun(undefined);
          setStage('pick');
        }}
      />
    );

  const units = slots.filter((u): u is V6xType => u !== null);
  const full = units.length === BEAST.squads;
  const left = BEAST.tries - hunt.tries;
  const over = hunt.health <= 0 || left <= 0;
  const start = () => {
    game.current += 1;
    const fight = new BeastFight({
      units,
      seed: `${Date.now()}-${game.current}`,
      health: hunt.health,
      places: wingPlaces(),
    });
    const controls = new WingsControls(fight, () => resultOf(hunt.health, fight.log));
    (window as unknown as { __wings?: unknown }).__wings = { fight, controls };
    setRun({
      fight,
      controls,
      layer: new BeastLayer(fight.log, { now: hunt.health, full: BEAST.health }),
      battle: battleOf(fight.log),
    });
  };
  const share = hunt.health / BEAST.health;
  const how: Block[] = [
    // A short phone needs the room for the words.
    ...(window.innerHeight >= 740 ? [PORTRAIT] : []),
    line(`الشاشة ${arDigits(3)} أجنحة، وكل جناح بتأمره بحركة صباع في أي مكان عليه:`, { center: true }),
    line('لفوق: اهجموا', { tone: 'gold' }),
    line('لتحت: ارجعوا', { tone: 'gold' }),
    line('على الجنب: روحوا ناحية الجناح اللي جنبكم', { tone: 'gold' }),
    line('لمسة: اثبتوا مكانكم', { tone: 'gold' }),
    line('الاحتياط بتسحبه بإيدك للجناح اللي محتاجه، ومش بيرجع احتياط تاني.', { size: 14 }),
    line('البوق بيرجّع الجيش كله. جنودك بيبعدوا لوحدهم عن الدواير الصغيرة، لكن المقص الكبير عليك إنت.', {
      size: 14,
    }),
  ];
  const pick: Block[] = over
    ? [
        PORTRAIT,
        line(
          hunt.health <= 0
            ? `كسبتها في ${arDigits(hunt.tries)} محاولات!`
            : `المحاولات خلصت. أحسن محاولة: ${arDigits(hunt.best)}`,
          { tone: hunt.health <= 0 ? 'good' : 'bad', center: true },
        ),
      ]
    : [
        { k: 'bar', fill: share, label: `دمها ${arDigits(`${Math.ceil(share * 100)}%`)}` },
        line(`فاضلك ${arDigits(left)} محاولات${hunt.tries ? ` · آخر مرة نزّلت ${arDigits(hunt.last)}` : ''}`, {
          center: true,
          size: 14,
        }),
        board(slots, setSlots),
        ...units.map((u) => line(`${unitName(u)}: ${unitLine[u]}`, { size: 13 })),
      ];
  const button = { k: 'button', w: 290 } as const;
  const bottomBar: Block[] =
    stage === 'how'
      ? [{ ...button, label: 'رتّب جيشك', onTap: () => setStage('pick') }]
      : over
        ? [{ ...button, label: 'من الأول', onTap: () => setHunt(FRESH) }]
        : [
            {
              ...button,
              label: full ? 'ادخل المعركة' : `فاضل ${arDigits(BEAST.squads - units.length)}`,
              disabled: !full,
              onTap: start,
            },
          ];
  return createPortal(
    <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
      <PanelCanvas
        mode="modal"
        label="قيادة الأجنحة"
        model={{
          title: stage === 'how' ? 'قيادة الجيش' : 'رتّب جيشك',
          maxHeight: 0.96,
          blocks: stage === 'how' ? how : pick,
          bottomBar,
        }}
      />
    </div>,
    document.body,
  );
}
