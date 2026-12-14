/**
 * Live "الديوان" (Standings + Diplomacy Hub): ranks kingdoms from the live `SeasonMapView` state
 * (owned regions, visible rich regions, points from map rank or latest journal ranking) and shows
 * each kingdom's owner colour dot, oathbreaker badge, absence shield badge, and pact status with the
 * current player. Pure data + custom Phaser row blocks for `PanelScene`.
 */
import { timedActive, type InboxView, type MapViewKingdom, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, WORLD } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { resolveKingdomHex } from './factionArt.ts';

export type DiwanPactStatus = 'active' | 'cancelling' | 'pending' | null;

export interface DiwanRow {
  readonly rank: number;
  readonly kingdom: MapViewKingdom;
  readonly isMe: boolean;
  readonly regionCount: number;
  readonly richRegionCount: number;
  readonly points: number | null;
  readonly pactStatus: DiwanPactStatus;
  readonly shieldActive: boolean;
  readonly oathbreaker: boolean;
  /** Capital region ID (if on the map) or first known region owned by this kingdom, for focusing/diplomacy. */
  readonly focusRegionId: string | null;
}

export interface DiwanSheetOpts {
  readonly map: SeasonMapView;
  readonly now: number;
  readonly inbox?: InboxView | null;
  readonly journalRanking?: readonly { readonly name: string; readonly points: number }[] | null;
  readonly onSelectKingdom: (row: DiwanRow) => void;
  readonly onClose: () => void;
  readonly onSwitchInbox?: () => void;
  readonly onSwitchJournal?: () => void;
  /** Opens the room's Book of Kings (past seasons). */
  readonly onBookOfKings?: () => void;
}

const ROW_H = 68;

/** Rank all kingdoms in the room and compute their live political status relative to the current player. */
export function rankDiwanKingdoms(
  map: SeasonMapView,
  now: number,
  inbox?: InboxView | null,
  journalRanking?: readonly { readonly name: string; readonly points: number }[] | null,
): DiwanRow[] {
  const myId = map.myKingdomId;
  const pacts = map.pacts ?? [];
  const regionsByOwner = new Map<string, { rich: number; firstId: string | null }>();
  const regionIds = new Set<string>();
  for (const r of map.regions) {
    regionIds.add(r.id);
    if (!r.ownerId) continue;
    const cur = regionsByOwner.get(r.ownerId) ?? { rich: 0, firstId: r.id };
    if (r.richness === 'rich') cur.rich += 1;
    regionsByOwner.set(r.ownerId, cur);
  }
  const pointsByName = new Map<string, number>();
  for (const r of journalRanking ?? []) pointsByName.set(r.name, r.points);

  const pendingOfferNames = new Set<string>();
  for (const item of inbox?.items ?? []) {
    if (item.kind === 'pact_offer' && item.data.expiresAt > now) {
      pendingOfferNames.add(item.data.proposerName);
    }
  }

  const raw = map.kingdoms.map((k) => {
    const isMe = myId !== null && k.id === myId;
    const stats = regionsByOwner.get(k.id);
    const richRegionCount = stats?.rich ?? 0;
    const points = pointsByName.get(k.name) ?? (isMe && map.rank ? map.rank.points : null);
    let pactStatus: DiwanPactStatus = null;
    if (myId && !isMe) {
      const pact = pacts.find(
        (p) => p.kingdoms.includes(myId) && p.kingdoms.includes(k.id) && timedActive(p.endsAt, now),
      );
      if (pact) pactStatus = pact.cancelling ? 'cancelling' : 'active';
      else if (pendingOfferNames.has(k.name)) pactStatus = 'pending';
    }
    const focusRegionId =
      k.capitalRegionId && regionIds.has(k.capitalRegionId) ? k.capitalRegionId : (stats?.firstId ?? null);
    return {
      kingdom: k,
      isMe,
      regionCount: k.regionCount,
      richRegionCount,
      points,
      pactStatus,
      shieldActive: timedActive(k.shieldUntil ?? null, now),
      oathbreaker: timedActive(k.betrayalUntil ?? null, now),
      focusRegionId,
    };
  });

  raw.sort((a, b) => {
    if (b.regionCount !== a.regionCount) return b.regionCount - a.regionCount;
    if (b.richRegionCount !== a.richRegionCount) return b.richRegionCount - a.richRegionCount;
    const ap = a.points ?? -1;
    const bp = b.points ?? -1;
    if (bp !== ap) return bp - ap;
    if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
    return a.kingdom.name.localeCompare(b.kingdom.name, 'ar');
  });

  return raw.map((entry, idx) => ({ rank: idx + 1, ...entry }));
}

export function diwanSubtitle(row: DiwanRow): string {
  const parts: string[] = [row.regionCount === 1 ? 'إقليم واحد' : `${arDigits(row.regionCount)} أقاليم`];
  if (row.richRegionCount > 0) parts.push(`${arDigits(row.richRegionCount)} غني`);
  if (row.points !== null) parts.push(`${arDigits(row.points)} نقطة`);
  if (row.pactStatus === 'active') parts.push('عهد قائم');
  else if (row.pactStatus === 'cancelling') parts.push('عهد بيتفسخ');
  else if (row.pactStatus === 'pending') parts.push('عرض معلق');
  if (row.shieldActive) parts.push('درع غياب');
  if (row.oathbreaker) parts.push('ناقض العهد');
  return parts.join(' · ');
}

function diwanRowBlock(row: DiwanRow, onTap: (() => void) | null): Block {
  const title = row.isMe ? `${row.kingdom.name} (إنت)` : row.kingdom.name;
  const subtitle = diwanSubtitle(row);
  const dotHex = resolveKingdomHex(row.kingdom.color);
  const subColor = row.oathbreaker
    ? COLORS.bad
    : row.pactStatus === 'active' || row.pactStatus === 'pending'
      ? COLORS.good
      : COLORS.inkSoft;
  return {
    k: 'custom',
    h: ROW_H,
    sig: `diwan:${row.kingdom.id}:${row.rank}:${row.regionCount}:${subtitle}:${onTap ? 1 : 0}`,
    data: onTap,
    draw: ({ scene, parent, w, latest }) => {
      const g = scene.add.graphics();
      g.fillStyle(row.isMe ? 0xf7ebd0 : WORLD.paper, 1).fillRoundedRect(0, 0, w, ROW_H, 12);
      g.lineStyle(row.isMe ? 2.5 : 1.5, WORLD.ink, row.isMe ? 1 : 0.75).strokeRoundedRect(0, 0, w, ROW_H, 12);
      // Rank badge + owner colour dot on the RTL start side.
      const rankX = w - 22;
      const rankY = ROW_H / 2;
      g.fillStyle(WORLD.ink, 0.12).fillCircle(rankX, rankY, 13);
      const dotX = w - 48;
      g.fillStyle(dotHex, 1).fillCircle(dotX, 24, 7);
      g.lineStyle(1.5, WORLD.ink, 1).strokeCircle(dotX, 24, 7);
      parent.add(g);

      const rankTxt = kitText(scene, rankX, rankY, arDigits(row.rank), {
        size: 13,
        bold: true,
        color: COLORS.ink,
        align: 'center',
      }).setOrigin(0.5);
      parent.add(rankTxt);

      const textRight = w - 64;
      const leftPad = onTap ? 30 : 14;
      const maxTextW = Math.max(80, textRight - leftPad);

      const nameTxt = kitText(scene, textRight, 24, title, {
        size: 15,
        bold: true,
        color: COLORS.ink,
      }).setOrigin(1, 0.5);
      if (nameTxt.width > maxTextW) nameTxt.setScale(maxTextW / nameTxt.width);
      parent.add(nameTxt);

      const subTxt = kitText(scene, textRight, 47, subtitle, {
        size: 12,
        bold: row.oathbreaker || row.pactStatus !== null,
        color: subColor,
      }).setOrigin(1, 0.5);
      if (subTxt.width > maxTextW) subTxt.setScale(maxTextW / subTxt.width);
      parent.add(subTxt);

      if (onTap) {
        const chev = kitText(scene, 16, ROW_H / 2, '‹', {
          size: 18,
          bold: true,
          color: COLORS.inkSoft,
          align: 'center',
        }).setOrigin(0.5);
        parent.add(chev);
        const zone = scene.add.zone(0, 0, w, ROW_H).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        zone.on('pointerdown', () => g.setAlpha(0.8));
        zone.on('pointerout', () => g.setAlpha(1));
        zone.on('pointerup', () => {
          g.setAlpha(1);
          const fn = latest().data as (() => void) | null | undefined;
          fn?.();
        });
        parent.add(zone);
      }
    },
    patch: () => true,
  };
}

/** Build the Diwan ("الديوان") sheet: live standings + diplomacy hub. */
export function diwanSheet(opts: DiwanSheetOpts): PanelModel {
  const rows = rankDiwanKingdoms(opts.map, opts.now, opts.inbox, opts.journalRanking);
  const blocks: Block[] = [];
  if (!rows.length) {
    blocks.push({
      k: 'card',
      children: [{ k: 'text', text: 'لسه مفيش ممالك في الغرفة.', center: true, tone: 'muted' }],
    });
  } else {
    const rankNote = opts.map.rank
      ? ` · ترتيبك ${arDigits(opts.map.rank.rank)} (${arDigits(opts.map.rank.points)} نقطة)`
      : '';
    blocks.push({
      k: 'text',
      size: 13,
      tone: 'muted',
      text: `الممالك (${arDigits(rows.length)})${rankNote} · دوس على أي مملكة تروح لعاصمتها أو تفتح الدبلوماسية.`,
    });
    for (const row of rows) {
      const tappable = row.focusRegionId !== null || row.pactStatus === 'pending';
      blocks.push(diwanRowBlock(row, tappable ? () => opts.onSelectKingdom(row) : null), { k: 'gap', h: 6 });
    }
  }
  if (opts.onBookOfKings)
    blocks.push(
      { k: 'gap', h: 4 },
      { k: 'button', label: 'سجل الملوك', color: 'blue', onTap: opts.onBookOfKings },
    );
  const hasTabs = !!(opts.onSwitchInbox || opts.onSwitchJournal);
  return {
    title: hasTabs ? 'الأخبار' : 'الديوان',
    maxHeight: 0.88,
    onClose: opts.onClose,
    ...(hasTabs
      ? {
          topBar: [
            {
              k: 'chips' as const,
              items: [
                ...(opts.onSwitchInbox ? [{ label: 'التقارير', on: false, onTap: opts.onSwitchInbox }] : []),
                ...(opts.onSwitchJournal
                  ? [{ label: 'الجرنال', on: false, onTap: opts.onSwitchJournal }]
                  : []),
                { label: 'الديوان', on: true },
              ],
            },
          ],
        }
      : {}),
    blocks,
  };
}
