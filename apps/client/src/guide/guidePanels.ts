/**
 * How the guide looks on top of the season's own panels: Sanad's strip pinned in a sheet, the bubble over the map,
 * and which control of the open sheet to light up. The sheets themselves know nothing about the guide.
 */
import {
  stockpileOf,
  V6_UNITS,
  V6_UNIT_NAMES,
  unitsAtSeasonTime,
  type EraSeason,
  type V6Unit,
} from '@mamalik/shared';
import type Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { everySecond } from '../season/buildUi.ts';
import { countdown } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { defenceLabel, regionTabsGeometry, type RegionTab } from '../season/regionBuildCard.ts';
import { seasonActive, seasonByHand } from '../season/seasonClock.ts';
import { gridRects } from '../season/trainCardV6.ts';
import { COLORS, WORLD, kitText, setKitText } from '../ui/kit/index.ts';
import type { Block, PanelModel, PanelSpot } from '../ui/panel/blocks.ts';
import { GUIDE_STEPS, unitWhy, type GuideStep } from './guideSteps.ts';
import type { GuideResult } from './guideState.ts';
import type { Tip } from './tips.ts';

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

type BubbleOpts = {
  sig: string;
  text: string;
  /** The small dark button at the far end. */
  side: { label: string; warn?: boolean; onTap: () => void };
  onTap: () => void;
  /** Filled progress dots; none for a tip. */
  dots?: number;
  note: (left: number) => string;
  until?: number | undefined;
};

/** Sanad over the map: one or two lines, a small note under them, and a way out. */
function bubble(o: BubbleOpts): Block {
  const h = 92;
  return {
    k: 'custom',
    h,
    sig: o.sig,
    draw: ({ scene, parent, w }) => {
      const skipW = 72;
      parent.add(paper(scene, w, h));
      parent.add(drawFighterToken(scene, 'shieldbearer', 1, { r: 19, badge: false }).setPosition(w - 34, 42));
      const right = w - 70;
      const room = right - skipW - 6;
      const say = kitText(scene, right, 33, o.text, { size: 13, bold: true, width: room }).setOrigin(1, 0.5);
      if (say.height > 54) say.setScale(54 / say.height);
      parent.add(say);

      const count = o.dots === undefined ? 0 : GUIDE_STEPS;
      const dots = scene.add.graphics();
      for (let i = 0; i < count; i++) {
        const x = right - 6 - i * 16;
        const on = i < (o.dots ?? 0);
        dots.fillStyle(on ? 0xc99a2e : 0x3a2210, on ? 1 : 0.2).fillCircle(x, 76, 5);
        dots.lineStyle(1.5, WORLD.ink, 0.8).strokeCircle(x, 76, 5);
      }
      parent.add(dots);
      const note = kitText(scene, right - count * 16 - (count ? 6 : 0), 76, '', {
        size: 12,
        bold: true,
        color: '#7a5208',
      }).setOrigin(1, 0.5);
      parent.add(note);
      const noteRoom = right - count * 16 - 12;
      const tick = () => {
        const text = o.note(o.until ? o.until - gameNow() : 0);
        if (note.text === text) return;
        setKitText(note, text);
        note.setScale(note.width > noteRoom ? noteRoom / note.width : 1);
      };
      tick();
      if (o.until) everySecond(scene, parent, tick);

      const g = scene.add.graphics();
      g.fillStyle(o.side.warn ? 0x7c251c : 0x39291e, 1).fillRoundedRect(8, 10, skipW - 8, 44, 8);
      g.lineStyle(1.4, 0xa9824e, 1).strokeRoundedRect(8, 10, skipW - 8, 44, 8);
      const label = kitText(scene, 8 + (skipW - 8) / 2, 32, o.side.label, {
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
      skip.on('pointerup', o.side.onTap);
      parent.add([g, label, main, skip]);
    },
  };
}

/** The guide over the map: what to do now and how far we are. */
export function guideBubble(
  step: GuideStep,
  o: { asking: boolean; onTap: () => void; onSkip: () => void; battle?: boolean },
): Block {
  return bubble({
    sig: `guide:${step.id}:${step.regionId}:${step.text}:${step.until ?? 0}:${o.asking ? 1 : 0}:${o.battle ? 1 : 0}`,
    text: o.asking ? 'نقفل الإرشاد؟ دوس «اقفل» تاني للتأكيد.' : step.text,
    side: { label: o.asking ? 'اقفل' : 'تخطّي', warn: o.asking, onTap: o.onSkip },
    onTap: o.onTap,
    dots: step.n,
    until: step.until,
    note: (left) => {
      const wait = left > 0 ? `باقي ${countdown(left)}` : '';
      return o.battle
        ? [wait, 'جرّب معركة تدريب ‹'].filter(Boolean).join(' · ')
        : wait || (step.until ? '' : step.id === 'result' ? 'يلا ‹' : 'وريني ‹');
    },
  });
}

/** A one-time tip: the same bubble without progress; closing it is enough to never see it again. */
export function tipBubble(tip: Tip, o: { onTap: () => void; onClose: () => void }): Block {
  return bubble({
    sig: `tip:${tip.id}:${tip.text}`,
    text: tip.text,
    side: { label: 'فهمت', onTap: o.onClose },
    onTap: o.onTap,
    note: () => 'نصيحة من سند · وريني ‹',
  });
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
  if (step.id.endsWith('_wait') || step.id === 'result') return null;
  const { blocks } = model;
  const at = (key: string, block: number, text: string, more: Partial<PanelSpot> = {}): Hint | null =>
    block < 0 ? null : { spot: { key: `${step.id}:${key}`, block, ...more }, text };

  if (step.id === 'attack') return at('attack', buttonAt(blocks, 'هاجم'), 'دوس «هاجم الأرض دي».');

  const tab: RegionTab =
    step.id === 'barracks' || step.id === 'site' ? 'build' : step.id === 'defence' ? 'army' : 'train';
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

  if (step.id === 'site') {
    const i = blocks.findIndex(
      (b) => b.k === 'custom' && b.sig.startsWith(`site:${step.regionId}:${step.site ?? 0}:`),
    );
    const b = blocks[i];
    // The upgrade button of the row (`siteRowBlock`).
    const h = b?.k === 'custom' ? b.h : 98;
    return at(
      'up',
      i,
      `دوس «رقّي». النجوم غنى الأرض، والمخزن بيشيل إنتاج ${arDigits(stockpileOf(seasonActive()).hours)} ساعة بس.`,
      {
        part: () => ({ x: 10, y: h - 46, w: 150, h: 40 }),
      },
    );
  }

  if (step.id === 'defence') {
    const label = defenceLabel(seasonByHand());
    return at('formation', buttonAt(blocks, label), `دوس «${label}».`);
  }

  const order = step.order;
  if (!order) return null;
  const name = V6_UNIT_NAMES[order.unit].nameAr;
  if (ui.unit !== order.unit) {
    const units = V6_UNITS.filter((u) => unitsAtSeasonTime(ui.season, ui.now).includes(u));
    const i = units.indexOf(order.unit);
    return at(
      `unit-${order.unit}`,
      blocks.findIndex((b) => b.k === 'custom' && b.sig.startsWith('v6grid:')),
      `اختار ${name}. ${unitWhy(order.unit)}`,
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

/** What to press next on the attack sheet: take the whole army, send it, and confirm the empty home. */
export function marchHint(
  model: PanelModel,
  sent: number,
  want: number,
  o: { confirming: boolean; beforeWar: boolean; prepGold: number | null },
): Hint | null {
  const { blocks } = model;
  const fill = blocks.findIndex((b) => b.k === 'chips' && b.liveKey === 'march-fill');
  if (sent < want && fill >= 0)
    return {
      spot: { key: 'march:fill', block: fill, item: 0 },
      text: 'خد الجيش كله. جيش أكبر يعني خسارة أقل.',
    };
  const block = (model.bottomBar ?? []).findIndex((b) => b.k === 'buttons' && b.liveKey === 'march-actions');
  if (block < 0) return null;
  return {
    // The same key on purpose: the confirmation is the same button, so the sheet must not jump.
    spot: { key: 'march:send', foot: true, block, item: 1 },
    text: o.confirming
      ? o.beforeWar
        ? 'بيتأكد عشان البيت هيفضى. عادي: الحرب بين الممالك لسه مافتحتش. دوس تاني.'
        : 'بيتأكد عشان البيت هيفضى. دوس تاني، وبعدها ندرّب حراس على طول.'
      : o.prepGold !== null
        ? `تحت: ميزة ببلاش ومختارة ليك، وتجهيزة بـ ${arDigits(o.prepGold)} دهب سيبها دلوقتي. ابعت الجيش.`
        : 'ابعت الجيش. هياخد وقت لحد ما يوصل، والمعركة بتحصل لوحدها.',
  };
}

/** After tapping a tip about another kingdom's land: the button it talked about. */
export function tipHint(model: PanelModel, id: Tip['id']): Hint | null {
  const [label, text] =
    id === 'pact'
      ? ['العهود', 'دوس «العهود».']
      : id === 'scout'
        ? ['ابعت كشّاف', 'دوس «ابعت كشّاف». التقرير بيظهر هنا في كارت الأرض.']
        : ['', ''];
  const block = label ? buttonAt(model.blocks, label) : -1;
  return block < 0 ? null : { spot: { key: `tip:${id}`, block }, text };
}

/** Lights the pact length that still holds after the war opens. */
export function pactHint(model: PanelModel, choice: number, beforeWar: boolean): Hint | null {
  const offers = model.blocks.flatMap((b, i) =>
    b.k === 'button' && b.label.startsWith('ابعت طلب') ? [i] : [],
  );
  const block = offers[Math.min(choice, offers.length - 1)];
  return block === undefined
    ? null
    : {
        spot: { key: 'pact:send', block },
        text: `${beforeWar ? 'المدة دي بتكمّل بعد ما الحرب تفتح. ' : ''}العهد بيبدأ لما الطرف التاني يوافق.`,
      };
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

/** The very first screen: what the game is about, then the training battle. Also the way out for old players. */
export function introSheet(o: { days?: number; onStart: () => void; onSkip: () => void }): PanelModel {
  const season = o.days ? `الموسم ${arDigits(o.days)} ${o.days <= 10 ? 'أيام' : 'يوم'}، واللي` : 'اللي';
  return {
    title: 'أهلًا بيك',
    maxHeight: 0.88,
    blocks: [
      sanadStrip('أنا سند، وهمشي معاك في الأول.'),
      { k: 'text', tone: 'gold', text: `${season} نقطه أعلى في الآخر هو الملك.`, size: 17 },
      { k: 'text', text: '• وسّع أرضك، واكسب معارك، واعمل عهود.', size: 15 },
      { k: 'text', text: '• البنا والجيش بيكمّلوا وانت قافل اللعبة.', size: 15 },
      { k: 'text', text: 'نبدأ بمعركة تدريب، أقل من دقيقتين ومفيش فيها خسارة.', size: 15 },
      { k: 'button', label: 'يلا نجرّب', w: 260, onTap: o.onStart },
      { k: 'button', label: 'عارف اللعبة، تخطّي', color: 'grey', w: 260, onTap: o.onSkip },
    ],
  };
}

/** After the first attack: what it brought, the battle to watch, and what comes next. */
export function resultSheet(
  result: GuideResult,
  o: { points: number | null; racePoints: number; onWatch: () => void; onNext: () => void },
): PanelModel {
  const { won, name, battleId } = result;
  const lines = won
    ? [
        ...(o.racePoints ? [`+${arDigits(o.racePoints)} نقط: من أول أراضي تاخدها في الموسم.`] : []),
        ...(o.points !== null ? [`نقطك دلوقتي ${arDigits(o.points)}. اللي أعلى في آخر الموسم يكسب.`] : []),
        'الأرض بتزوّد مواردك. أول كام ساعة بتنتج النص لحد ما تستقر.',
      ]
    : ['مفيش أرض راحت منك.', 'اتفرج على المعركة وشوف مين وقع الأول، وبعدها ندرّب جيش أقوى.'];
  return {
    title: won ? `كسبت ${name}!` : `خسرنا في ${name}`,
    maxHeight: 0.88,
    onClose: o.onNext,
    blocks: [
      sanadStrip(won ? 'أول أرض ليك! بص كسبت إيه.' : 'ولا يهمك، بنتعلم منها.'),
      ...lines.map((text): Block => ({ k: 'text', text: `• ${text}`, size: 15 })),
      ...(battleId
        ? [{ k: 'button', label: 'اتفرج على المعركة', w: 260, onTap: o.onWatch } satisfies Block]
        : []),
      {
        k: 'button',
        label: won ? 'الأرض الجاية' : 'نجهّز تاني',
        ...(battleId ? { color: 'grey' as const } : {}),
        w: 260,
        onTap: o.onNext,
      },
    ],
  };
}
