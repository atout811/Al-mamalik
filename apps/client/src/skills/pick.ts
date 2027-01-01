/** A character's two skills: the two places on its card in the upgrade sheet, and the page where one is picked. */
import type Phaser from 'phaser';
import {
  SKILL_PICKS,
  UNIT_SKILLS,
  picksOf,
  type SkillId,
  type SkillPicks,
  type V6Unit,
} from '@mamalik/shared';
import { NAMES } from '../assault/words.ts';
import { arDigits } from '../digits.ts';
import { rowButton } from '../season/buildUi.ts';
import { frame } from '../season/trainCardV6.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { SKILL_ABOUT, SKILL_NAME, skillIcon } from './words.ts';

/** What the two places need under a character's row. */
export const SLOTS_H = 62;
export const hasSkills = (unit: V6Unit): boolean => !!UNIT_SKILLS[unit];

export function drawSlots(
  scene: Phaser.Scene,
  o: {
    picks: readonly (SkillId | null)[];
    level: number;
    w: number;
    y: number;
    scrolled: () => boolean;
    onTap: (slot: number) => void;
  },
): Phaser.GameObjects.Container {
  const all = scene.add.container(0, o.y);
  const wide = (o.w - 36) / 2;
  o.picks.forEach((id, slot) => {
    const need = SKILL_PICKS.opensAt[slot] ?? 0;
    const open = o.level >= need;
    // The first is on the right.
    const x = o.w - 14 - wide - slot * (wide + 8);
    const g = scene.add.graphics();
    const line = id ? 0x1f5f8a : open ? 0xc9922e : 0xa08a66;
    g.fillStyle(id ? 0xdfe9ee : open ? 0xffefc2 : 0xe6d8b8, 1).fillRoundedRect(x, 0, wide, 52, 10);
    g.lineStyle(open && !id ? 3 : 2, line, 1).strokeRoundedRect(x, 0, wide, 52, 10);
    all.add(g);
    if (id) all.add(scene.add.image(x + wide - 26, 26, skillIcon(id)).setDisplaySize(44, 44));
    const words = kitText(
      scene,
      id ? x + wide - 54 : x + wide / 2,
      26,
      id ? SKILL_NAME[id] : open ? 'اختار مهارة' : arDigits(`مهارة بمستوى ${need}`),
      {
        size: 14,
        bold: true,
        align: id ? 'start' : 'center',
        color: open ? COLORS.ink : COLORS.inkSoft,
      },
    );
    const room = id ? wide - 62 : wide - 12;
    if (words.width > room) words.setScale(room / words.width);
    if (id) words.setOrigin(1, 0.5);
    const hit = scene.add.zone(x, -2, wide, 56).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => {
      if (!o.scrolled()) o.onTap(slot);
    });
    all.add([words, hit]);
  });
  return all;
}

export interface SkillSheetOpts {
  readonly unit: V6Unit;
  readonly slot: number;
  readonly level: number;
  readonly all: readonly SkillPicks[];
  /** Touched once: the next touch on it is the choice. */
  readonly sure: SkillId | null;
  readonly busy: boolean;
  readonly onSure: (id: SkillId) => void;
  readonly onPick: (id: SkillId) => void;
  readonly close: () => void;
}

/** What may be done with this place now, in words, and whether anything may. */
function standing(o: SkillSheetOpts): { text: string; label: string | null } {
  const mine = picksOf(o.all, o.unit);
  const name = NAMES[o.unit];
  const need = SKILL_PICKS.opensAt[o.slot] ?? 0;
  const has = mine.picks[o.slot];
  if (o.level < need) return { text: `المكان ده بيفتح لما ${name} يوصل مستوى ${need}.`, label: null };
  const fixed = mine.changes >= SKILL_PICKS.changes;
  if (!has)
    return {
      text: `اللي تختارها تفضل مع ${name} لآخر الموسم${fixed ? '.' : '، وليك تبديل واحد بس.'}`,
      label: 'خدها',
    };
  if (fixed) return { text: `بدّلت مهارة قبل كده، فمهارات ${name} ثابتة لآخر الموسم.`, label: null };
  return { text: `معاك هنا «${SKILL_NAME[has]}». ليك تبديل واحد بس، وبعده المهارتين ثابتين.`, label: 'بدّل' };
}

const CARD_H = 128;
function skillCard(o: SkillSheetOpts, id: SkillId, label: string | null): Block {
  const has = picksOf(o.all, o.unit).picks.includes(id);
  const sure = o.sure === id;
  const can = !has && label !== null;
  return {
    k: 'custom',
    h: CARD_H,
    sig: `skill:${id}:${has ? 1 : 0}:${sure ? 1 : 0}:${can ? label : ''}:${o.busy ? 1 : 0}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const card = frame(scene, 0, w, CARD_H, has);
      card.add(scene.add.image(w - 36, 34, skillIcon(id)).setDisplaySize(54, 54));
      card.add(
        kitText(scene, w - 70, 30, SKILL_NAME[id], { size: 19, bold: true, color: COLORS.ink }).setOrigin(
          1,
          0.5,
        ),
      );
      if (can)
        card.add(
          rowButton(scene, {
            x: 8,
            y: 8,
            w: 104,
            label: sure ? 'متأكد؟' : label,
            color: sure ? 'red' : 'blue',
            dim: o.busy,
            scrolled,
            onTap: () => {
              if (o.busy) return;
              if (sure) o.onPick(id);
              else o.onSure(id);
            },
          }),
        );
      else if (has)
        card.add(
          kitText(scene, 60, 30, 'معاك ✓', { size: 15, bold: true, align: 'center', color: '#2e6a3a' }),
        );
      const about = SKILL_ABOUT[id];
      [`على الأرض: ${about.land}`, `في الوكر: ${about.den}`].forEach((text, i) => {
        const t = kitText(scene, w - 12, 79 + i * 28, arDigits(text), {
          size: 14,
          bold: true,
          color: COLORS.ink,
        }).setOrigin(1, 0.5);
        if (t.width > w - 24) t.setScale((w - 24) / t.width);
        card.add(t);
      });
      parent.add(card);
    },
  };
}

export function skillSheet(o: SkillSheetOpts): PanelModel {
  const { text, label } = standing(o);
  return {
    title: `مهارات ${NAMES[o.unit]}`,
    maxHeight: 0.9,
    scrollKey: `skills:${o.unit}`,
    onClose: o.close,
    blocks: [
      { k: 'text', text: arDigits(text), size: 15, center: true },
      ...(UNIT_SKILLS[o.unit] ?? []).map((id) => skillCard(o, id, label)),
      {
        k: 'text',
        text: 'بتشتغل لوحدها في الأراضي والأوكار والمعسكرات، مش قدام الوحوش.',
        size: 13,
        tone: 'muted',
        center: true,
      },
    ],
  };
}
