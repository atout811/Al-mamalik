/**
 * How the guide looks on top of the season's own panels: Sanad's strip pinned in a sheet, the bubble over the map,
 * and which control of the open sheet to light up. The sheets themselves know nothing about the guide.
 */
import { V6_UNITS, V6_UNIT_NAMES, unitsAtSeasonTime, type EraSeason, type V6Unit } from '@mamalik/shared';
import type Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { everySecond } from '../season/buildUi.ts';
import { countdown } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { regionTabsGeometry, type RegionTab } from '../season/regionBuildCard.ts';
import { gridRects } from '../season/trainCardV6.ts';
import { COLORS, WORLD, kitText, setKitText } from '../ui/kit/index.ts';
import type { Block, PanelModel, PanelSpot } from '../ui/panel/blocks.ts';
import { GUIDE_STEPS, type GuideStep } from './guideSteps.ts';

type Hint = { spot: PanelSpot; text: string };

function paper(scene: Phaser.Scene, w: number, h: number): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(0xfff3cc, 0.98).fillRoundedRect(0, 0, w, h, 14);
  g.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(0, 0, w, h, 14);
  return g;
}

/** Sanad says one line, pinned at the top of a sheet. */
export function sanadStrip(text: string): Block {
  const h = 56;
  return {
    k: 'custom',
    h,
    sig: `sanad:${text}`,
    draw: ({ scene, parent, w }) => {
      parent.add(paper(scene, w, h));
      parent.add(drawFighterToken(scene, 'shieldbearer', 1, { r: 15, badge: false }).setPosition(w - 30, 34));
      const t = kitText(scene, w - 60, h / 2, text, { size: 14, bold: true, width: w - 74 }).setOrigin(
        1,
        0.5,
      );
      if (t.height > h - 8) t.setScale((h - 8) / t.height);
      parent.add(t);
    },
  };
}

/** The guide over the map: what to do now, how far we are, and a way out. */
export function guideBubble(
  step: GuideStep,
  o: { asking: boolean; onTap: () => void; onSkip: () => void; battle?: boolean },
): Block {
  const h = 92;
  return {
    k: 'custom',
    h,
    sig: `guide:${step.id}:${step.regionId}:${step.text}:${step.until ?? 0}:${o.asking ? 1 : 0}:${o.battle ? 1 : 0}`,
    draw: ({ scene, parent, w }) => {
      const skipW = 72;
      parent.add(paper(scene, w, h));
      parent.add(drawFighterToken(scene, 'shieldbearer', 1, { r: 19, badge: false }).setPosition(w - 34, 42));
      const right = w - 70;
      const room = right - skipW - 6;
      const say = kitText(scene, right, 32, o.asking ? 'نقفل الإرشاد؟ دوس «اقفل» تاني للتأكيد.' : step.text, {
        size: 13,
        bold: true,
        width: room,
      }).setOrigin(1, 0.5);
      if (say.height > 50) say.setScale(50 / say.height);
      parent.add(say);

      const dots = scene.add.graphics();
      for (let i = 0; i < GUIDE_STEPS; i++) {
        const x = right - 6 - i * 16;
        const on = i < step.n;
        dots.fillStyle(on ? 0xc99a2e : 0x3a2210, on ? 1 : 0.2).fillCircle(x, 76, 5);
        dots.lineStyle(1.5, WORLD.ink, 0.8).strokeCircle(x, 76, 5);
      }
      parent.add(dots);
      const note = kitText(scene, right - GUIDE_STEPS * 16 - 6, 76, '', {
        size: 12,
        bold: true,
        color: '#7a5208',
      }).setOrigin(1, 0.5);
      parent.add(note);
      const noteRoom = right - GUIDE_STEPS * 16 - 12;
      const tick = () => {
        const left = step.until ? step.until - gameNow() : 0;
        const wait = left > 0 ? `باقي ${countdown(left)}` : '';
        const text = o.battle
          ? [wait, 'جرّب معركة تدريب ‹'].filter(Boolean).join(' · ')
          : wait || (step.until ? '' : 'وريني ‹');
        if (note.text === text) return;
        setKitText(note, text);
        note.setScale(note.width > noteRoom ? noteRoom / note.width : 1);
      };
      tick();
      if (step.until) everySecond(scene, parent, tick);

      const g = scene.add.graphics();
      g.fillStyle(o.asking ? 0x7c251c : 0x39291e, 1).fillRoundedRect(8, 10, skipW - 8, 44, 8);
      g.lineStyle(1.4, 0xa9824e, 1).strokeRoundedRect(8, 10, skipW - 8, 44, 8);
      const label = kitText(scene, 8 + (skipW - 8) / 2, 32, o.asking ? 'اقفل' : 'تخطّي', {
        size: 13,
        bold: true,
        color: COLORS.cream,
        align: 'center',
      }).setOrigin(0.5);
      const main = scene.add
        .zone(skipW, 0, w - skipW, h)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      main.on('pointerup', o.onTap);
      const skip = scene.add.zone(0, 0, skipW, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
      skip.on('pointerup', o.onSkip);
      parent.add([g, label, main, skip]);
    },
  };
}

const buttonAt = (blocks: readonly Block[], starts: string): number =>
  blocks.findIndex((b) => b.k === 'button' && b.label.startsWith(starts));

/** What to press next on a region's card. Blocks are numbered as the sheet lists them. */
export function regionHint(
  model: PanelModel,
  step: GuideStep,
  ui: {
    tab: RegionTab;
    expandedSlot: number | null;
    unit: V6Unit;
    count: number;
    season: EraSeason;
    now: number;
  },
): Hint | null {
  if (step.id.endsWith('_wait')) return null;
  const { blocks } = model;
  const at = (key: string, block: number, text: string, more: Partial<PanelSpot> = {}): Hint | null =>
    block < 0 ? null : { spot: { key: `${step.id}:${key}`, block, ...more }, text };

  if (step.id === 'attack') return at('attack', buttonAt(blocks, 'هاجم'), 'دوس «هاجم الأرض دي».');
  if (step.id === 'pact') return at('pact', buttonAt(blocks, 'العهود'), 'دوس «العهود».');

  const tab: RegionTab = step.id === 'barracks' ? 'build' : step.id === 'defence' ? 'army' : 'train';
  if (ui.tab !== tab) {
    const name = { build: 'الأرض والبناء', train: 'التدريب', army: 'الجيش' }[tab];
    return at(`tab-${tab}`, 0, `افتح «${name}» من فوق.`, {
      bar: true,
      part: (w) => regionTabsGeometry(w).find((r) => r.id === tab) ?? { x: 0, y: 0, w, h: 44 },
    });
  }

  if (step.id === 'barracks') {
    const slot = step.slot ?? 0;
    if (ui.expandedSlot !== slot)
      return at(
        'slot',
        blocks.findIndex((b) => b.k === 'row' && b.title === `خانة فاضية ${arDigits(slot + 1)}`),
        'دي خانة فاضية. دوس عليها عشان تبني.',
      );
    const grid = blocks.findIndex((b) => b.k === 'custom' && b.sig.startsWith('sgrid:'));
    const b = blocks[grid];
    const options =
      b?.k === 'custom' ? (b.data as { options?: readonly { building?: string }[] }).options : undefined;
    const i = options?.findIndex((o) => o.building === 'barracks') ?? -1;
    if (i < 0) return null;
    return at('barracks', grid, 'اختار «ثكنة». التكلفة والوقت مكتوبين عليها.', {
      part: (w) => {
        const cw = Math.floor((w - 8) / 2);
        return { x: i % 2 === 0 ? w - cw : 0, y: Math.floor(i / 2) * 122, w: cw, h: 114 };
      },
    });
  }

  if (step.id === 'defence')
    return at('formation', buttonAt(blocks, 'رتّب تشكيلة الدفاع'), 'دوس «رتّب تشكيلة الدفاع».');

  const order = step.order;
  if (!order) return null;
  const name = V6_UNIT_NAMES[order.unit].nameAr;
  if (ui.unit !== order.unit) {
    const units = V6_UNITS.filter((u) => unitsAtSeasonTime(ui.season, ui.now).includes(u));
    const i = units.indexOf(order.unit);
    return at(
      `unit-${order.unit}`,
      blocks.findIndex((b) => b.k === 'custom' && b.sig.startsWith('v6grid:')),
      `اختار ${name}.`,
      {
        part: (w) => gridRects(w, units.length)[i] ?? { x: 0, y: 0, w, h: 78 },
      },
    );
  }
  if (ui.count !== order.count) {
    const label = `+${arDigits(order.count)}`;
    const chips = blocks.findIndex((b) => b.k === 'chips' && b.items.some((it) => it.label === label));
    const b = blocks[chips];
    const item = b?.k === 'chips' ? b.items.findIndex((it) => it.label === label) : -1;
    if (item >= 0) return at(`count-${order.unit}`, chips, `خلي العدد ${arDigits(order.count)}.`, { item });
  }
  return at(`train-${order.unit}`, buttonAt(blocks, 'درّب '), `دوس «درّب». ${name} هيدخلوا الثكنة.`);
}

/** What to press next on the attack sheet: take the whole army, then send it. */
export function marchHint(model: PanelModel, sent: number, want: number): Hint | null {
  const { blocks } = model;
  const fill = blocks.findIndex((b) => b.k === 'chips' && b.liveKey === 'march-fill');
  if (sent < want && fill >= 0)
    return {
      spot: { key: 'march:fill', block: fill, item: 0 },
      text: 'خد الجيش كله: لو بعت نصّه هيخسر.',
    };
  const block = (model.bottomBar ?? []).findIndex((b) => b.k === 'buttons' && b.liveKey === 'march-actions');
  if (block < 0) return null;
  return {
    spot: { key: 'march:send', foot: true, block, item: 1 },
    text: 'ابعت الجيش. هياخد وقت لحد ما يوصل، والمعركة بتحصل لوحدها.',
  };
}

export function pactHint(model: PanelModel): Hint | null {
  const block = buttonAt(model.blocks, 'ابعت طلب');
  return block < 0
    ? null
    : { spot: { key: 'pact:send', block }, text: 'اختار مدة وابعت. العهد بيبدأ لما الطرف التاني يوافق.' };
}

/** The sheet with Sanad's line pinned on top and the wanted control lit. */
export function withHint(model: PanelModel, hint: Hint | null): PanelModel {
  if (!hint) return model;
  const { spot } = hint;
  return {
    ...model,
    topBar: [sanadStrip(hint.text), ...(model.topBar ?? [])],
    spot: spot.bar ? { ...spot, block: spot.block + 1 } : spot,
  };
}

export function replayGuideRow(onTap: () => void): Block {
  return {
    k: 'row',
    title: 'إعادة الشرح',
    subtitle: 'معركة التدريب وخطوات مملكتك مع سند',
    value: '‹',
    h: 64,
    onTap,
  };
}

/** The very first question; also the way out for people who already know the game. */
export function introSheet(o: { onStart: () => void; onSkip: () => void }): PanelModel {
  return {
    title: 'أهلًا بيك',
    maxHeight: 0.88,
    blocks: [
      sanadStrip('أنا سند، وهمشي معاك في الأول.'),
      { k: 'text', text: 'نبدأ بمعركة تدريب صغيرة، أقل من دقيقتين. مفيش فيها مكسب ولا خسارة.', size: 16 },
      { k: 'text', text: 'وبعدها هوريك أول خطوات مملكتك على الخريطة.', size: 16 },
      { k: 'button', label: 'يلا نجرّب', w: 260, onTap: o.onStart },
      { k: 'button', label: 'عارف اللعبة، تخطّي', color: 'grey', w: 260, onTap: o.onSkip },
    ],
  };
}
