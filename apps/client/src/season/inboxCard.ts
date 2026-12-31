/**
 * The results inbox on the season map (step 10), built only from the panel kit:
 * - a sticky stack of result cards under the HUD for unseen battles ("شوف المعركة" / "تمام"),
 * - the inbox sheet the HUD bell opens (every unseen item, "تمام على الكل", an empty state),
 */
import { inboxText, type InboxItemView, type InboxView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, WORLD } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { activeWarning, battleRegion, isBattle, sheetPlan, stackOf } from './inboxView.ts';
import { arrivalText } from './marchView.ts';
import { newsTabs } from './newsTabs.ts';
import { seasonByHand } from './seasonClock.ts';

const CARD_H = 112;
const BTN_H = 44;
/** The "ليه؟" pill's width. */
const WHY_W = 56;

function pill(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  x: number,
  y: number,
  w: number,
  label: string,
  primary: boolean,
  onTap: () => void,
) {
  const g = scene.add.graphics();
  g.fillStyle(primary ? WORLD.ink : 0xe3d3a8, 1).fillRoundedRect(x, y, w, BTN_H, BTN_H / 2);
  g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(x, y, w, BTN_H, BTN_H / 2);
  const t = kitText(scene, x + w / 2, y + BTN_H / 2, label, {
    size: 14,
    bold: true,
    color: primary ? COLORS.cream : COLORS.ink,
    align: 'center',
  }).setOrigin(0.5);
  if (t.width > w - 16) t.setScale((w - 16) / t.width);
  const zone = scene.add.zone(x, y, w, BTN_H).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', () => g.setAlpha(0.75));
  zone.on('pointerout', () => g.setAlpha(1));
  zone.on('pointerup', () => {
    g.setAlpha(1);
    onTap();
  });
  parent.add([g, t, zone]);
}

type ResultCardData = {
  onWatch: (() => void) | null;
  onOk: () => void;
  onRegion: (() => void) | null;
  onWarning: (() => void) | null;
  onWhy: (() => void) | null;
};

/** One result card: headline, detail line, then the buttons (two for a battle, one for the rest). */
export function resultCard(
  item: InboxItemView,
  onWatch: (() => void) | null,
  onOk: () => void,
  onRegion: (() => void) | null = null,
  onWarning: (() => void) | null = null,
  onWhy: (() => void) | null = null,
): Block {
  const warningActive = !!onWarning;
  const text = inboxText(item);
  const title =
    item.kind === 'warning' && !warningActive ? `الإنذار انتهى · ${item.data.regionName}` : text.title;
  const detail = item.kind === 'warning' && !warningActive ? 'الهجوم ده مبقاش جاي' : text.detail;
  const tone =
    item.kind === 'battle' || (item.kind === 'aid' && item.data.event === 'battle')
      ? item.data.won
        ? COLORS.good
        : COLORS.bad
      : (item.kind === 'warning' && warningActive) || item.kind === 'wages' || item.kind === 'siege'
        ? COLORS.bad
        : COLORS.ink;
  const data: ResultCardData = { onWatch, onOk, onRegion, onWarning, onWhy };
  return {
    k: 'custom',
    h: CARD_H,
    sig: `result:${item.id}:${title}:${detail}:${onWatch ? 1 : 0}:${onRegion ? 1 : 0}:${onWarning ? 1 : 0}:${onWhy ? 1 : 0}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      const g = scene.add.graphics();
      g.fillStyle(WORLD.paper, 1).fillRoundedRect(0, 0, w, CARD_H, 14);
      g.lineStyle(3, WORLD.ink, 1).strokeRoundedRect(0, 0, w, CARD_H, 14);
      parent.add(g);
      const room = w - 28;
      const head = kitText(scene, w - 14, 22, title, { size: 16, bold: true, color: tone }).setOrigin(1, 0.5);
      if (head.width > room) head.setScale(room / head.width);
      parent.add(head);
      const sub = kitText(scene, w - 14, 46, detail, { size: 13, color: COLORS.ink }).setOrigin(1, 0.5);
      if (sub.width > room) sub.setScale(room / sub.width);
      parent.add(sub);
      const y = CARD_H - BTN_H - 10;
      const buttons: { label: string; tap: (d: ResultCardData) => void; w?: number }[] = [
        ...(onWatch ? [{ label: 'شوف المعركة', tap: (d: ResultCardData) => d.onWatch?.() }] : []),
        // "ليه كسبت / ليه خسرت": the replay opens on its why card. A short pill, so the others keep 12 px+.
        ...(onWhy ? [{ label: 'ليه؟', tap: (d: ResultCardData) => d.onWhy?.(), w: WHY_W }] : []),
        ...(onRegion ? [{ label: 'روح للإقليم', tap: (d: ResultCardData) => d.onRegion?.() }] : []),
        ...(onWarning ? [{ label: 'شوف الإنذار', tap: (d: ResultCardData) => d.onWarning?.() }] : []),
        { label: 'تمام', tap: (d: ResultCardData) => d.onOk() },
      ];
      const fixed = buttons.reduce((n, b) => n + (b.w ?? 0), 0);
      const flex = buttons.filter((b) => !b.w).length;
      const bw = (room - fixed - (buttons.length - 1) * 6) / Math.max(1, flex);
      let x = w - 14;
      buttons.forEach((button, index) => {
        const bwi = button.w ?? bw;
        x -= bwi;
        pill(scene, parent, x, y, bwi, button.label, index === 0 && !!(onWatch || onWarning), () => {
          if (!scrolled()) button.tap((latest().data as ResultCardData | undefined) ?? data);
        });
        x -= 6;
      });
    },
    patch: () => true,
  };
}

/** The sticky stack: unseen battle cards, plus a chip with how many more wait in the bell. */
export function inboxStack(
  inbox: InboxView | null,
  watch: (battleId: string, itemId: string, why?: boolean) => void,
  ok: (itemId: string) => void,
  openSheet: () => void,
  regionIds: readonly string[],
  goRegion: (regionId: string) => void,
): Block[] {
  const { shown, more } = stackOf(inbox);
  const out: Block[] = shown.map((i) => {
    const region = battleRegion(i, regionIds);
    return resultCard(
      i,
      isBattle(i) && i.data.battleId ? () => watch(i.data.battleId as string, i.id) : null,
      () => ok(i.id),
      region ? () => goRegion(region) : null,
      null,
      isBattle(i) && i.data.battleId && !seasonByHand()
        ? () => watch(i.data.battleId as string, i.id, true)
        : null,
    );
  });
  if (more > 0) {
    // With no card above it the chip says what happened: "وفيه 1 كمان" alone tells the player nothing.
    const first = shown.length ? undefined : inbox?.items[0];
    const rest = more - 1;
    const label = first
      ? `${inboxText(first).title}${rest ? ` (+${arDigits(rest)})` : ''} ‹`
      : shown.length
        ? `وفيه ${arDigits(more)} كمان ‹`
        : `عندك ${arDigits(more)} أخبار جديدة ‹`;
    out.push({ k: 'chips', items: [{ label, onTap: openSheet }] });
  }
  return out;
}

/** The sheet the bell opens: every unseen item, newest first. */
export function inboxSheet(
  inbox: InboxView | null,
  loaded: boolean,
  handlers: {
    watch: (battleId: string, itemId: string, why?: boolean) => void;
    ok: (itemId: string) => void;
    okAll: () => void;
    onClose: () => void;
    regionIds: readonly string[];
    warningArmyIds: readonly string[];
    goWarning: (armyId: string) => void;
    goRegion: (regionId: string) => void;
    now?: number;
    politicsBusy?: boolean;
    actions?: readonly {
      title: string;
      detail: string;
      label: string;
      open: () => void;
      refuse?: () => void;
    }[];
    actOnPact?: (id: string, action: 'accept' | 'decline') => void;
    onSwitchJournal?: () => void;
    onSwitchDiwan?: () => void;
    onSwitchMessages?: () => void;
    unreadMessages?: number;
  },
): PanelModel {
  const plan = sheetPlan(inbox, loaded);
  const blocks: Block[] = (handlers.actions ?? []).map((action) => ({
    k: 'card',
    title: action.title,
    children: [
      { k: 'text', text: action.detail, size: 14 },
      action.refuse
        ? {
            k: 'buttons' as const,
            items: [
              { label: action.label, disabled: !!handlers.politicsBusy, onTap: action.open },
              {
                label: 'ارفض',
                color: 'grey' as const,
                disabled: !!handlers.politicsBusy,
                onTap: action.refuse,
              },
            ],
          }
        : { k: 'button' as const, label: action.label, onTap: action.open },
    ],
  }));
  if (plan.state === 'loading') blocks.push({ k: 'text', text: 'بنحمّل', center: true, tone: 'muted' });
  else if (plan.state === 'empty' && blocks.length === 0)
    blocks.push({
      k: 'card',
      children: [{ k: 'text', text: 'مفيش جديد. كل النتايج اتقرت ✓', center: true }],
    });
  else {
    const items = [...plan.items].sort(
      (a, b) =>
        Number(activeWarning(b, handlers.warningArmyIds)) - Number(activeWarning(a, handlers.warningArmyIds)),
    );
    for (const i of items) {
      if (i.kind === 'pact_offer' && handlers.actOnPact) {
        const { treatyId, expiresAt } = i.data;
        const text = inboxText(i);
        const now = handlers.now ?? Date.now();
        const expired = expiresAt <= now;
        blocks.push(
          {
            k: 'card',
            title: text.title,
            children: [
              { k: 'text', text: text.detail, tone: i.data.marked ? 'bad' : 'ink', size: 14 },
              {
                k: 'text',
                text: expired ? 'ميعاد الطلب خلص' : `الطلب بينتهي ${arrivalText(expiresAt, now)}`,
                size: 14,
              },
              {
                k: 'buttons',
                items: [
                  {
                    label: 'اقبل العهد',
                    disabled: expired || !!handlers.politicsBusy,
                    onTap: () => handlers.actOnPact?.(treatyId, 'accept'),
                  },
                  {
                    label: 'ارفض الطلب',
                    color: 'grey',
                    disabled: expired || !!handlers.politicsBusy,
                    onTap: () => handlers.actOnPact?.(treatyId, 'decline'),
                  },
                ],
              },
            ],
          },
          { k: 'gap', h: 8 },
        );
        continue;
      }
      const region = battleRegion(i, handlers.regionIds);
      const warning =
        i.kind === 'warning' && activeWarning(i, handlers.warningArmyIds) ? i.data.armyId : null;
      blocks.push(
        resultCard(
          i,
          (isBattle(i) || i.kind === 'aid') && i.data.battleId
            ? () => handlers.watch(i.data.battleId as string, i.id)
            : null,
          () => handlers.ok(i.id),
          region ? () => handlers.goRegion(region) : null,
          warning ? () => handlers.goWarning(warning) : null,
          isBattle(i) && i.data.battleId && !seasonByHand()
            ? () => handlers.watch(i.data.battleId as string, i.id, true)
            : null,
        ),
        { k: 'gap', h: 8 },
      );
    }
    if (plan.showAll && items.some((i) => i.kind !== 'pact_offer'))
      blocks.push({ k: 'button', label: 'تمام على الكل', color: 'grey', onTap: handlers.okAll });
  }
  return {
    title: handlers.onSwitchJournal || handlers.onSwitchDiwan ? 'الأخبار' : 'الواردات',
    maxHeight: 0.8,
    onClose: handlers.onClose,
    ...(handlers.onSwitchJournal || handlers.onSwitchDiwan
      ? {
          topBar: newsTabs('inbox', handlers),
        }
      : {}),
    blocks,
  };
}
