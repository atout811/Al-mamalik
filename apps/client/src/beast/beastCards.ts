/** What the scorpion's screens are made of, in the trial and in a season: her picture, the choice of squads, the result. */
import {
  BEAST,
  V6X_TYPES,
  V6_UNIT_NAMES,
  type BattleReplayView,
  type BeastLog,
  type V6xType,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { lossRows, type ResultCardV6 } from '../replayV6/resultV6.ts';
import { markDirty } from '../ui/gameLife.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { beastArt } from './beastLayer.ts';

const FELL = { sweep: 'المقص', sting: 'اللسعة', dive: 'الغطس', brood: 'العيال' } as const;
export const FIRST: readonly V6xType[] = ['shieldbearer', 'halberdier', 'cavalry', 'archer'];

/** `season`: her whole health, shared by everybody; otherwise the trial's first phase. */
export function resultOf(health: number, log: BeastLog, season = false): ResultCardV6 {
  const { damage, fell, byUnit, beaten } = log.beast;
  const { attacker } = log.summary;
  const top = V6X_TYPES.reduce((a, b) => (byUnit[b] > byUnit[a] ? b : a));
  const worst = (Object.keys(FELL) as (keyof typeof FELL)[]).reduce((a, b) => (fell[b] > fell[a] ? b : a));
  const share = damage / BEAST.health;
  return {
    tone: beaten || share >= 0.2 ? 'good' : 'bad',
    headline: beaten
      ? season
        ? 'وقّعتها!'
        : 'درعها اتشقق!'
      : share >= 0.4
        ? 'وجعتها جامد!'
        : share >= 0.2
          ? 'وجعتها'
          : 'يا دوب خدش',
    detail: `${arDigits(Math.round(log.summary.durationMs / 1000))} ثانية`,
    terrain: 'plain',
    terrainName: beaten
      ? season
        ? 'أم العقارب خلصت'
        : 'خلصت المرحلة الأولى'
      : attacker.remaining
        ? 'الوقت خلص'
        : 'جيشك وقع كله',
    arrows: [],
    mine: { title: 'خسايرك', rows: lossRows(attacker), survivors: attacker.remaining },
    theirs: { title: 'نزل من دمها', rows: [], survivors: 0 },
    foe: { lost: damage, start: health },
    whyTitle: 'المعركة دي عملت إيه؟',
    whyLines: [
      ...(byUnit[top] > 0 ? [`أكتر نوع وجعها: ${V6_UNIT_NAMES[top].nameAr}`] : []),
      ...(fell[worst] > 0 ? [`أكتر حاجة وقّعت ناسك: ${FELL[worst]} (${arDigits(fell[worst])})`] : []),
    ],
    effectLines: [],
    objectiveLines: [],
  };
}

/** Her picture on the first screen. The panel does not know this file, so the block loads it itself. */
export const PORTRAIT: Block = {
  k: 'custom',
  h: 128,
  sig: 'beast',
  draw: ({ scene, parent, w }) => {
    const show = () => {
      if (!parent.active || !scene.textures.exists('pose')) return;
      parent.add(scene.add.image(w / 2, 64, 'pose').setDisplaySize(128, 128));
      markDirty(scene.game);
    };
    if (scene.textures.exists('pose')) return show();
    scene.load.setPath('');
    scene.load.image('pose', beastArt('pose'));
    scene.load.once('complete', show);
    scene.load.start();
  },
};

/** All seven kinds in one block; tapped ones go into the four places. */
const picker = (chosen: readonly V6xType[], onTap: (u: V6xType) => void): Block => {
  const cellH = 86;
  return {
    k: 'custom',
    h: cellH * 2,
    sig: `pick:${chosen.join()}`,
    draw: ({ scene, parent, w, scrolled }) => {
      V6X_TYPES.forEach((u, i) => {
        const inRow = i < 4 ? 4 : V6X_TYPES.length - 4;
        const cw = w / 4;
        const x = w / 2 + ((inRow - 1) / 2 - (i % 4)) * cw;
        const y = Math.floor(i / 4) * cellH;
        const on = chosen.includes(u);
        const box = scene.add
          .graphics()
          .fillStyle(on ? 0x1f6f66 : 0xd9c594, on ? 1 : 0.6)
          .fillRoundedRect(x - cw / 2 + 3, y + 3, cw - 6, cellH - 6, 10)
          .lineStyle(on ? 3 : 1.5, on ? 0xf2c14e : 0x8f6b3a, 1)
          .strokeRoundedRect(x - cw / 2 + 3, y + 3, cw - 6, cellH - 6, 10);
        const face = drawFighterToken(scene, u, 1, { r: 19, badge: false }).setPosition(x, y + 34);
        const name = kitText(scene, x, y + 68, V6_UNIT_NAMES[u].nameAr, {
          size: 13,
          bold: true,
          color: on ? COLORS.cream : COLORS.ink,
          align: 'center',
        }).setOrigin(0.5);
        if (name.width > cw - 12) name.setScale((cw - 12) / name.width);
        const hit = scene.add.zone(x, y + cellH / 2, cw, cellH).setInteractive({ useHandCursor: true });
        hit.on('pointerup', () => {
          if (!scrolled()) onTap(u);
        });
        parent.add([box, face, name, hit]);
      });
    },
  };
};

export const battleOf = (log: BeastLog): BattleReplayView => ({
  id: '',
  kind: 'training',
  regionName: 'أم العقارب',
  attacker: { name: 'إنت', color: 0 },
  defender: { name: 'أم العقارب', color: 1 },
  winner: 'defender',
  goal: 'occupy',
  effect: {},
  foughtAt: 0,
  log,
});

export const line = (
  t: string,
  more: { tone?: 'good' | 'bad' | 'muted' | 'gold'; size?: number; center?: boolean } = {},
): Block => ({ k: 'text', text: t, ...more });

/** Four squads out of seven, and what each one's skill does. */
export const pickBlocks = (
  units: readonly V6xType[],
  onUnits: (next: readonly V6xType[]) => void,
): Block[] => [
  line(`اختار ${arDigits(BEAST.squads)} فرق، كل فرقة ${arDigits(BEAST.menPerSquad)} جندي`, {
    center: true,
  }),
  picker(units, (u) =>
    onUnits(
      units.includes(u) ? units.filter((o) => o !== u) : units.length < BEAST.squads ? [...units, u] : units,
    ),
  ),
  // Always four lines, so the choices do not move under the finger.
  ...Array.from({ length: BEAST.squads }, (_, i) => {
    const u = units[i];
    return u
      ? line(`${V6_UNIT_NAMES[u].nameAr} · ${BEAST.skills[u].nameAr}: ${BEAST.skills[u].hintAr}`, {
          size: 13,
        })
      : line('مكان فاضي', { size: 13, tone: 'muted' });
  }),
];
