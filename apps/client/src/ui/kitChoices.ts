/** The buffs, traps and preparations as tiles for `kitPicker`, and the picture of each. */
import {
  ATTACK_BUFF_IDS,
  ATTACK_PREP_IDS,
  BATTLE_KIT,
  DEFENCE_BUFF_IDS,
  KIT_TRAP_IDS,
  ambushClosedOn,
  type AttackPrepId,
  type BattleBuffId,
  type KitTrapId,
  type V6xTerrain,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { BuffIcon } from './buffIcons.ts';

export const BUFF_ICON: Readonly<Record<BattleBuffId, BuffIcon>> = {
  victory_call: 'horn',
  sandstorm: 'storm',
  mirror_shield: 'mirror',
  steadfast: 'chain',
};
export const TRAP_ICON: Readonly<Record<KitTrapId, BuffIcon>> = {
  fire_trench: 'fire',
  sand_pit: 'pit',
  wood_stakes: 'stakes',
};
export const PREP_ICON: Readonly<Record<AttackPrepId, BuffIcon>> = {
  war_drums: 'drum',
  trap_guard: 'guard',
  rally_banner: 'banner',
};

/** What can take an attack's one preparation slot. */
export type PrepChoice = AttackPrepId | 'side_ambush';
export const prepGold = (id: PrepChoice): number =>
  id === 'side_ambush' ? BATTLE_KIT.ambush.gold : BATTLE_KIT.preps[id].gold;

export interface KitChoice<Id extends string = string> {
  readonly id: Id;
  readonly icon: BuffIcon;
  readonly name: string;
  readonly effect: string;
  readonly drawback: string;
  readonly price?: string;
}

function buffChoice<Id extends BattleBuffId>(id: Id): KitChoice<Id> {
  const def = BATTLE_KIT.buffs[id];
  return {
    id,
    icon: BUFF_ICON[id],
    name: def.nameAr,
    effect: def.summaryAr,
    drawback: def.drawbackAr,
  };
}

export const attackBuffChoices = () => ATTACK_BUFF_IDS.map((id) => buffChoice(id));
export const defenceBuffChoices = () => DEFENCE_BUFF_IDS.map((id) => buffChoice(id));

const price = (gold: number, free: number) => (free > 0 ? 'ببلاش' : `${gold} دهب`);

export const prepChoices = (free = 0): KitChoice<AttackPrepId>[] =>
  ATTACK_PREP_IDS.map((id) => {
    const def = BATTLE_KIT.preps[id];
    return {
      id,
      icon: PREP_ICON[id],
      name: def.nameAr,
      effect: def.summaryAr,
      drawback: def.drawbackAr,
      price: price(def.gold, free),
    };
  });

/** The preparations of a season with a battle plan: the side ambush too, where the ground has a way round. */
export const planPrepChoices = (free: number, ground: V6xTerrain): KitChoice<PrepChoice>[] => [
  ...prepChoices(free),
  ...(ambushClosedOn(ground)
    ? []
    : [
        {
          id: 'side_ambush' as const,
          icon: 'ambush' as const,
          name: BATTLE_KIT.ambush.nameAr,
          effect: BATTLE_KIT.ambush.summaryAr,
          drawback: BATTLE_KIT.ambush.drawbackAr,
          price: price(BATTLE_KIT.ambush.gold, free),
        },
      ]),
];

/** `placed`: the trap already paid for in this land has no price. */
export const trapChoices = (free = 0, placed: KitTrapId | null = null): KitChoice<KitTrapId>[] =>
  KIT_TRAP_IDS.map((id) => {
    const def = BATTLE_KIT.traps[id];
    return {
      id,
      icon: TRAP_ICON[id],
      name: def.nameAr,
      effect: def.summaryAr,
      drawback: def.drawbackAr,
      ...(id === placed ? {} : { price: price(def.gold, free) }),
    };
  });

/** What the player can pay with, beside the heading. */
export const purseText = (gold: number, free: number): string =>
  arDigits(`معاك ${Math.floor(gold)} دهب${free > 0 ? ` و${free} ببلاش` : ''}`);
