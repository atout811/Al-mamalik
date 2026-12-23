/**
 * Development only (`?trial=1`): a free battle with the game's own rules. Pick two
 * armies, the enemy's plan and the ground, arrange the squads on the real board, watch the real replay.
 * Everything runs on the device; nothing is saved. Also a place to try every
 * buff, trap and preparation of `BATTLE_KIT`.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import {
  ATTACK_BUFF_IDS,
  ATTACK_PREP_IDS,
  BATTLE_KIT,
  DEFENCE_BUFF_IDS,
  KIT_TRAP_IDS,
  placeKitTrap,
  scoutMix,
  scoutSaw,
  V6_UNIT_NAMES,
  type SideAmbush,
  type V6Unit,
  BATTLE_SIM_RANKS,
  createRng,
  isCombatRanksLog,
  type AttackBuffId,
  type AttackPrepId,
  type DefenceBuffId,
  type KitTrap,
  type KitTrapId,
  type BattleKit,
  BATTLE_PLANS,
  simulateCombatRanks,
  toCombatRanksSide,
  planFormation,
  type BattleReplayView,
  type CountsV6,
  type RanksFormationSquad,
  type BattlePlanId,
  type V6xTerrain,
} from '@mamalik/shared';
import type { DraftV6 } from '../formation/draftV6.ts';
import { FormationSceneRanks } from '../formation/FormationSceneRanks.ts';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import {
  BUFF_ICON,
  PREP_ICON,
  attackBuffChoices,
  defenceBuffChoices,
  prepChoices,
  purseText,
  trapChoices,
  type KitChoice,
} from '../ui/kitChoices.ts';
import { arDigits } from '../digits.ts';
import { kitPicker } from '../ui/kitPicker.ts';
import { ReplayPlayerV6 } from './ReplayPlayerV6.tsx';

const ARMIES: readonly { readonly name: string; readonly units: CountsV6 }[] = [
  {
    name: 'من كله',
    units: { shieldbearer: 25, swordsman: 15, halberdier: 15, cavalry: 15, archer: 15, sapper: 8, hakim: 7 },
  },
  { name: 'رماة كتير', units: { shieldbearer: 30, archer: 60, hakim: 10 } },
  { name: 'فرسان كتير', units: { shieldbearer: 25, cavalry: 50, archer: 25 } },
  { name: 'رماح ودروع', units: { shieldbearer: 40, halberdier: 40, archer: 20 } },
  { name: 'هدّامين', units: { swordsman: 50, shieldbearer: 25, archer: 25 } },
  { name: 'نفط ورماح', units: { shieldbearer: 35, sapper: 45, halberdier: 20 } },
  { name: 'نفط وهدّامين', units: { swordsman: 30, sapper: 45, archer: 25 } },
];
const GROUNDS: readonly { readonly id: V6xTerrain; readonly name: string }[] = [
  { id: 'plain', name: 'سهل' },
  { id: 'forest', name: 'غابة' },
  { id: 'mountain', name: 'جبل' },
  { id: 'river', name: 'نهر' },
];

interface Setup {
  readonly role: 'attacker' | 'defender';
  /** The enemy may bring a buff and a trap; the player is not told. */
  readonly surprise: boolean;
  /** What is known of the enemy: the scout's words, everything, or nothing. */
  readonly view: 'scout' | 'open' | 'none';
  readonly mine: number;
  readonly enemy: number;
  readonly enemyPlan: number;
  readonly ground: number;
}

const VIEW_NAME = { scout: 'تقرير الكشّاف', open: 'كل حاجة', none: 'ولا حاجة' } as const;
const NEXT_VIEW = { scout: 'open', open: 'none', none: 'scout' } as const;

const at = <T,>(list: readonly T[], i: number): T => list[i % list.length] as T;
const lineUp = (s: Setup, army: number, plan: BattlePlanId) =>
  planFormation(at(ARMIES, army).units, at(GROUNDS, s.ground).id, plan);
const enemyLine = (s: Setup) => lineUp(s, s.enemy, at(BATTLE_PLANS, s.enemyPlan).id);

const START_GOLD = 600;
const NO_GOLD = 'الدهب خلص. ارجع واختار الدور من تاني عشان يتجدد.';

type Hidden = Omit<SideAmbush, 'level'>;

/** What the player brings. The trap stays, paid once, until it acts; a preparation is paid for one attack. */
interface MyKit {
  readonly attack: AttackBuffId;
  readonly defence: DefenceBuffId;
  readonly prep: AttackPrepId | 'side_ambush' | null;
  /** Bought with `side_ambush`: the squad that hides. */
  readonly ambush: Hidden | null;
  readonly trap: KitTrap | null;
  readonly gold: number;
}
const FRESH: MyKit = {
  attack: 'victory_call',
  defence: 'mirror_shield',
  prep: null,
  ambush: null,
  trap: null,
  gold: START_GOLD,
};

const prepGold = (id: AttackPrepId | 'side_ambush') =>
  id === 'side_ambush' ? BATTLE_KIT.ambush.gold : BATTLE_KIT.preps[id].gold;
/** The live preparations and the one under trial. */
const trialPreps = (ground: V6xTerrain): KitChoice<AttackPrepId | 'side_ambush'>[] => [
  ...prepChoices(),
  ...((BATTLE_KIT.ambush.closedOn as readonly string[]).includes(ground)
    ? []
    : [
        {
          id: 'side_ambush' as const,
          icon: 'ambush' as const,
          name: BATTLE_KIT.ambush.nameAr,
          effect: BATTLE_KIT.ambush.summaryAr,
          drawback: BATTLE_KIT.ambush.drawbackAr,
          price: `${BATTLE_KIT.ambush.gold} دهب`,
        },
      ]),
];

const names = (units: readonly V6Unit[]) => units.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');
const scoutLines = (units: CountsV6): string[] => {
  const mix = scoutMix(units);
  return [
    `الكشّاف: حوالي ${arDigits(mix.total)} جندي، من غير حصن`,
    ...(mix.many.length ? [`كتير: ${names(mix.many)}`] : []),
    ...(mix.some.length ? [`متوسط: ${names(mix.some)}`] : []),
    ...(mix.few.length ? [`قليل: ${names(mix.few)}`] : []),
  ];
};

function battleKit(s: Setup, my: MyKit, seed: string): BattleKit {
  const roll = createRng(`enemy-kit:${seed}`);
  const brings = () => s.surprise && roll.next() < 0.65;
  const any = <T,>(list: readonly T[]): T => at(list, Math.floor(roll.next() * list.length));
  if (s.role === 'attacker')
    return {
      attackerBuff: my.attack,
      ...(my.prep && my.prep !== 'side_ambush' ? { attackerPrep: my.prep } : {}),
      ...(my.ambush ? { ambush: { ...my.ambush, level: 1 } } : {}),
      ...(brings()
        ? { trap: placeKitTrap(any(KIT_TRAP_IDS), 135 + roll.next() * 130, 250, at(GROUNDS, s.ground).id) }
        : {}),
      ...(brings() ? { defenderBuff: any(DEFENCE_BUFF_IDS) } : {}),
    };
  return {
    ...(brings() ? { attackerBuff: any(ATTACK_BUFF_IDS) } : {}),
    ...(brings() ? { attackerPrep: any(ATTACK_PREP_IDS) } : {}),
    defenderBuff: my.defence,
    ...(my.trap ? { trap: my.trap } : {}),
  };
}

function fight(s: Setup, mine: readonly RanksFormationSquad[], my: MyKit, seed: string): BattleReplayView {
  const terrain = at(GROUNDS, s.ground).id;
  const own = toCombatRanksSide(mine, {});
  const enemy = toCombatRanksSide(enemyLine(s), {});
  const attacking = s.role === 'attacker';
  const { log, result } = simulateCombatRanks(
    { attacker: attacking ? own : enemy, defender: attacking ? enemy : own, terrain, seed },
    BATTLE_SIM_RANKS,
    undefined,
    battleKit(s, my, seed),
  );
  return {
    id: '',
    kind: 'training',
    regionName: null,
    attacker: { name: attacking ? 'إنت' : 'العدو', color: 0 },
    defender: { name: attacking ? 'العدو' : 'إنت', color: 1 },
    winner: result.winner,
    goal: 'occupy',
    effect: {},
    foughtAt: 0,
    log,
  };
}

export function TrialBattle() {
  const [setup, setSetup] = useState<Setup>({
    role: 'attacker',
    surprise: true,
    view: 'scout',
    mine: 0,
    enemy: 1,
    enemyPlan: 0,
    ground: 0,
  });
  const [stage, setStage] = useState<'pick' | 'kit' | 'board' | 'replay'>('pick');
  const [my, setMy] = useState<MyKit>(FRESH);
  const [seen, setSeen] = useState<{ prep: AttackPrepId | 'side_ambush'; trap: KitTrapId }>({
    prep: 'war_drums',
    trap: 'fire_trench',
  });
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<DraftV6>({ squads: [] });
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const round = useRef(0);

  const afterBattle = () => {
    const burned = isCombatRanksLog(battle?.log) && battle.log.events.some((e) => e.kind === 'kittrap');
    if (setup.role === 'defender' && my.trap) {
      if (burned) setMy({ ...my, trap: null });
      setNote(burned ? 'الفخ اشتغل وخلص. عايز واحد تاني؟' : 'محدش داس الفخ، فلسه موجود من غير ما تدفع تاني.');
    } else if (my.prep) {
      setMy({ ...my, prep: null, ambush: null });
      setDraft({ squads: [] });
      setNote('التجهيزة خلصت مع الهجمة. تدفع في واحدة تانية؟');
    } else setNote('');
    setStage('kit');
  };
  if (stage === 'replay' && battle) {
    return <ReplayPlayerV6 battle={battle} log={battle.log} viewer={setup.role} onClose={afterBattle} />;
  }
  if (stage === 'board') {
    return (
      <TrialBoard
        setup={setup}
        first={draft}
        my={my}
        onTrap={(trap) => setMy((m) => ({ ...m, trap }))}
        onAmbush={(ambush) => setMy((m) => ({ ...m, ambush }))}
        onStart={(d) => {
          round.current += 1;
          setDraft(d);
          setBattle(fight(setup, d.squads, my, `trial-${round.current}`));
          setStage('replay');
        }}
        onClose={(d) => {
          setDraft(d);
          setStage('kit');
        }}
      />
    );
  }
  if (stage === 'kit') {
    const attacking = setup.role === 'attacker';
    return createPortal(
      <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
        <PanelCanvas
          key={setup.role}
          mode="modal"
          label="المميزات"
          model={{
            title: attacking ? 'جهّز هجومك' : 'جهّز دفاعك',
            maxHeight: 0.94,
            buffArt: true,
            onClose: () => setStage('pick'),
            blocks: [
              ...(note ? [{ k: 'text' as const, text: note, size: 15, center: true }] : []),
              { k: 'heading', text: attacking ? 'ميزة الهجوم' : 'ميزة الدفاع' },
              ...(attacking
                ? [
                    ...kitPicker('attack', attackBuffChoices(), my.attack, my.attack, (c) =>
                      setMy({ ...my, attack: c.id }),
                    ),
                    { k: 'heading' as const, text: `التجهيزة · ${purseText(my.gold, 0)}` },
                    ...kitPicker(
                      'prep',
                      trialPreps(at(GROUNDS, setup.ground).id),
                      seen.prep,
                      my.prep,
                      (c) => {
                        setSeen({ ...seen, prep: c.id });
                        const gold = my.gold + (my.prep ? prepGold(my.prep) : 0);
                        const price = prepGold(c.id);
                        // Soldiers who were hiding are back in the line.
                        if (my.ambush) setDraft({ squads: [] });
                        if (my.prep === c.id) setMy({ ...my, prep: null, ambush: null, gold });
                        else if (gold >= price)
                          setMy({ ...my, prep: c.id, ambush: null, gold: gold - price });
                        else setNote(NO_GOLD);
                      },
                    ),
                  ]
                : [
                    ...kitPicker('defence', defenceBuffChoices(), my.defence, my.defence, (c) =>
                      setMy({ ...my, defence: c.id }),
                    ),
                    { k: 'heading' as const, text: `الفخ · ${purseText(my.gold, 0)}` },
                    ...kitPicker('trap', trapChoices(), seen.trap, my.trap?.id ?? null, (c) => {
                      setSeen({ ...seen, trap: c.id });
                      const gold = my.gold + (my.trap ? BATTLE_KIT.traps[my.trap.id].gold : 0);
                      const price = BATTLE_KIT.traps[c.id].gold;
                      if (my.trap?.id === c.id) setMy({ ...my, trap: null, gold });
                      else if (gold >= price)
                        setMy({
                          ...my,
                          trap: placeKitTrap(
                            c.id,
                            my.trap?.x ?? 200,
                            my.trap?.y ?? 250,
                            at(GROUNDS, setup.ground).id,
                          ),
                          gold: gold - price,
                        });
                      else setNote(NO_GOLD);
                    }),
                  ]),
              {
                k: 'button',
                label: 'رصّ جيشك',
                w: 290,
                onTap: () => {
                  if (!draft.squads.length) setDraft({ squads: lineUp(setup, setup.mine, 'free') });
                  setStage('board');
                },
              },
            ],
          }}
        />
      </div>,
      document.body,
    );
  }
  const row = (label: string, onTap: () => void) => ({
    k: 'button' as const,
    label,
    color: 'grey' as const,
    w: 290,
    onTap,
  });
  const pair = (...items: [string, Partial<Setup>][]) => ({
    k: 'buttons' as const,
    items: items.map(([label, change]) => ({
      label,
      color: 'grey' as const,
      onTap: () => setSetup({ ...setup, ...change }),
    })),
  });
  return createPortal(
    <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
      <PanelCanvas
        mode="modal"
        label="تجربة القتال"
        key="pick"
        model={{
          title: 'تجربة القتال',
          maxHeight: 0.9,
          blocks: [
            { k: 'text', text: 'دوس على أي سطر عشان تغيّره.', size: 15 },
            {
              k: 'buttons',
              items: [
                {
                  label: setup.role === 'attacker' ? 'إنت: بتهاجم' : 'إنت: بتدافع',
                  color: 'grey',
                  onTap: () => {
                    const role = setup.role === 'attacker' ? 'defender' : 'attacker';
                    setSetup({ ...setup, role });
                    setMy(FRESH);
                  },
                },
                {
                  label: `عارف عنه: ${VIEW_NAME[setup.view]}`,
                  color: 'grey',
                  onTap: () => setSetup({ ...setup, view: NEXT_VIEW[setup.view] }),
                },
              ],
            },
            row(setup.surprise ? 'مميزات العدو: مفاجأة' : 'مميزات العدو: من غير', () =>
              setSetup({ ...setup, surprise: !setup.surprise }),
            ),
            pair(
              [`جيشك: ${at(ARMIES, setup.mine).name}`, { mine: (setup.mine + 1) % ARMIES.length }],
              [`العدو: ${at(ARMIES, setup.enemy).name}`, { enemy: (setup.enemy + 1) % ARMIES.length }],
            ),
            pair(
              [
                `خطته: ${at(BATTLE_PLANS, setup.enemyPlan).nameAr}`,
                { enemyPlan: (setup.enemyPlan + 1) % BATTLE_PLANS.length },
              ],
              [`الأرض: ${at(GROUNDS, setup.ground).name}`, { ground: (setup.ground + 1) % GROUNDS.length }],
            ),
            {
              k: 'button',
              label: 'اختار ميزتك',
              w: 290,
              onTap: () => {
                setDraft({ squads: [] });
                setNote('');
                setStage('kit');
              },
            },
          ],
        }}
      />
    </div>,
    document.body,
  );
}

function TrialBoard(props: {
  setup: Setup;
  first: DraftV6;
  my: MyKit;
  onTrap: (trap: KitTrap) => void;
  onAmbush: (a: Hidden | null) => void;
  onStart: (d: DraftV6) => void;
  onClose: (d: DraftV6) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const { setup, first } = live.current;
    const terrain = at(GROUNDS, setup.ground).id;
    const units = at(ARMIES, setup.mine).units;
    const enemy = {
      squads: enemyLine(setup).map(({ unit, count, rows, x, y }) => ({
        unit,
        count,
        rows,
        x,
        y,
        level: 1,
      })),
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let draft = first;
    let trap = live.current.my.trap;
    let hidden = live.current.my.ambush;
    const foe = at(ARMIES, setup.enemy).units;
    const inLine = (): CountsV6 =>
      hidden ? { ...units, [hidden.unit]: (units[hidden.unit] ?? 0) - hidden.count } : units;
    let plan: BattlePlanId | null = null;
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => live.current.onStart(draft);
    const boot = () => {
      if (game || stopped) return;
      const scene: FormationSceneRanks = new FormationSceneRanks(
        {
          title: 'تجربة القتال',
          kind: setup.role === 'attacker' ? 'attack' : 'defence',
          kit: () => {
            const { my } = live.current;
            const buff = BUFF_ICON[setup.role === 'attacker' ? my.attack : my.defence];
            return {
              buff,
              prep: my.prep && my.prep !== 'side_ambush' ? PREP_ICON[my.prep] : my.prep && 'ambush',
              trap,
            };
          },
          onKitTrapMove: (next) => {
            trap = next;
            live.current.onTrap(next);
          },
          terrain: () => terrain,
          roster: inLine,
          lab: {
            ...(setup.view === 'scout'
              ? { report: scoutLines(foe), saw: (t) => scoutSaw(scoutMix(foe), t) }
              : {}),
            ...(live.current.my.prep === 'side_ambush'
              ? {
                  ambush: {
                    get: () => hidden,
                    set: (next) => {
                      hidden = next;
                      live.current.onAmbush(next);
                    },
                  },
                }
              : {}),
          },
          levels: () => ({}),
          fortLevel: () => 0,
          templateLabel: () => '',
          draft: () => draft,
          saved: () => first,
          busy: () => false,
          note: () => (trap ? `اسحب ${BATTLE_KIT.traps[trap.id].nameAr} للمكان اللي تحبه` : ''),
          startLabel: 'ابدأ المعركة',
          enemyPreview: () => (setup.view === 'open' ? enemy : null),
          onChange: (d) => {
            draft = d;
            plan = null;
          },
          planner: {
            plans: BATTLE_PLANS,
            active: () => plan,
            onPlan: (id) => {
              plan = id as BattlePlanId;
              draft = { squads: planFormation(inLine(), terrain, plan) };
              if (hidden && draft.squads.length > 7) {
                hidden = null;
                live.current.onAmbush(null);
                draft = { squads: planFormation(units, terrain, plan) };
                scene.toast('الخطة دي محتاجة كل الفرق، فالكمين رجع للصف', 'info');
              }
              scene.refresh();
            },
          },
          onSave: start,
          onSaveAndClose: start,
          onTemplates: () => undefined,
          onPreview: start,
          onClose: () => live.current.onClose(draft),
        },
        dpr,
      );
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene,
        banner: false,
        ...PIXEL_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * dpr)),
          height: Math.max(1, Math.round(el.clientHeight * dpr)),
        },
      });
      renderOnDemand(game, { heartbeatMs: Infinity, isBusy: () => scene.isRenderBusy() });
    };
    void document.fonts.load('bold 18px Cairo', 'تجربة').then(boot, boot);
    return () => {
      stopped = true;
      destroyGame(game);
    };
  }, []);

  return createPortal(
    <div className="replay-overlay" role="dialog" aria-label="تجربة القتال" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="application" aria-label="لوح الرصّ" />
    </div>,
    document.body,
  );
}
