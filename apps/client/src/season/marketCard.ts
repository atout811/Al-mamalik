/**
 * The gold market sheet (السوق): one card per resource with what you hold, the price of the next bundle and the
 * payout for selling one, and a buy and a sell button. Pure data for `PanelScene`; the server re-checks every trade
 * with the same shared rules (`planMarketTrade`), this only decides what looks tappable and why not.
 */
import {
  MARKET,
  MARKET_REFUSAL_AR,
  MARKET_RESOURCES,
  STOCK_RESOURCE_NAMES,
  planMarketTrade,
  quoteBundles,
  type KingdomEconomyView,
  type MarketCounters,
  type MarketRefusal,
  type MarketResource,
  type MarketSide,
  type MarketView,
  type StockAmounts,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { RESOURCE_ICONS } from '../ui/tsAssets.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { stockNow } from './economyView.ts';
import { arrivalText } from './marchView.ts';

/** Bundles per tap the player can pick. */
export const MARKET_QUANTITIES = [1, 5, 10] as const;

export const bundlesText = (n: number): string => (n === 1 ? 'رزمة' : `${arDigits(n)} رزم`);

export function countersOf(market: MarketView): MarketCounters {
  return Object.fromEntries(
    MARKET_RESOURCES.map((r) => {
      const l = market.lines.find((x) => x.resource === r);
      return [r, { bought: l?.bought ?? 0, sold: l?.sold ?? 0 }];
    }),
  ) as MarketCounters;
}

export type TradeLook = {
  resource: MarketResource;
  side: MarketSide;
  quantity: number;
  /** Gold paid or received for the whole quantity. */
  gold: number;
  units: number;
  ok: boolean;
  /** Arabic reason when not tappable. */
  why: string | null;
};

/** What one tap on a buy or sell button would do now. */
export function tradeLook(
  economy: KingdomEconomyView,
  market: MarketView,
  now: number,
  resource: MarketResource,
  side: MarketSide,
  quantity: number,
): TradeLook {
  const lines = stockNow(economy, now);
  const have = Object.fromEntries(lines.map((l) => [l.id, l.amount])) as StockAmounts;
  const cap = Object.fromEntries(lines.map((l) => [l.id, l.cap])) as StockAmounts;
  const counters = countersOf(market);
  // A server from before size pricing sends no factor.
  const sizeFactor = market.sizeFactor ?? 1;
  const pace = market.pace ?? 1;
  const plan = planMarketTrade({ side, resource, quantity, counters, have, cap, sizeFactor, pace });
  const c = counters[resource];
  const quote = quoteBundles(side, resource, side === 'buy' ? c.bought : c.sold, quantity, sizeFactor, pace);
  return {
    resource,
    side,
    quantity,
    gold: quote.total,
    units: MARKET.bundle[resource] * quantity,
    ok: plan.ok,
    why: plan.ok ? null : MARKET_REFUSAL_AR[(plan as { error: MarketRefusal }).error],
  };
}

/** Why this kingdom's buy prices differ from the others', or null when they don't. */
export function sizeNote(sizeFactor: number): string | null {
  const percent = Math.round(Math.abs(sizeFactor - 1) * 100);
  if (percent === 0) return null;
  return sizeFactor > 1
    ? `أراضيك أكتر من متوسط الممالك، فالشرا أغلى عليك ${arDigits(percent)}%.`
    : `أراضيك أقل من متوسط الممالك، فالشرا أرخص ليك ${arDigits(percent)}%.`;
}

export type MarketSheetOpts = {
  economy: KingdomEconomyView;
  market: MarketView | null;
  now: number;
  /** Bundles per tap, one of `MARKET_QUANTITIES`. */
  quantity: number;
  busy: boolean;
  setQuantity: (n: number) => void;
  /** `gold` is the total shown on the button. */
  trade: (resource: MarketResource, side: MarketSide, quantity: number, gold: number) => void;
  onClose: () => void;
};

export function marketSheet(o: MarketSheetOpts): PanelModel {
  const { economy, market, now, quantity, busy } = o;
  const base: PanelModel = { title: 'السوق', maxHeight: 0.85, onClose: o.onClose, blocks: [] };
  if (!market) return { ...base, blocks: [{ k: 'text', text: 'بنفتح السوق...', center: true }] };
  const lines = stockNow(economy, now);
  const gold = lines.find((l) => l.id === 'gold');
  const note = sizeNote(market.sizeFactor ?? 1);
  const blocks: Block[] = [
    {
      k: 'text',
      size: 14,
      text: `الأسعار بتغلى مع كل رزمة بتشتريها وبتنزل مع كل رزمة بتبيعها، وبترجع لأولها ${arrivalText(market.resetsAt, now)}.`,
    },
    ...(note ? [{ k: 'text' as const, size: 14, text: note }] : []),
    {
      k: 'row',
      title: 'دهبك',
      value: gold ? `${arDigits(Math.floor(gold.amount))} من ${arDigits(Math.floor(gold.cap))}` : '',
      icon: RESOURCE_ICONS.gold,
      h: 56,
    },
    {
      k: 'chips',
      items: MARKET_QUANTITIES.map((n) => ({
        label: bundlesText(n),
        on: n === quantity,
        onTap: () => o.setQuantity(n),
      })),
    },
  ];
  for (const resource of MARKET_RESOURCES) {
    const line = market.lines.find((l) => l.resource === resource);
    const stock = lines.find((l) => l.id === resource);
    if (!line || !stock) continue;
    const buy = tradeLook(economy, market, now, resource, 'buy', quantity);
    const sell = tradeLook(economy, market, now, resource, 'sell', quantity);
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'row',
          title: `${STOCK_RESOURCE_NAMES[resource]} · الرزمة ${arDigits(line.bundle)}`,
          subtitle: `عندك ${arDigits(Math.floor(stock.amount))} من ${arDigits(Math.floor(stock.cap))}`,
          icon: RESOURCE_ICONS[resource],
          h: 60,
        },
        // Its own line: next to the title it runs into the resource name on a phone.
        {
          k: 'text',
          text: `سعر الرزمة: شراء ${arDigits(line.buyPrice)} · بيع ${arDigits(line.sellPayout)}`,
          size: 15,
          tone: 'good',
          center: true,
        },
        {
          k: 'buttons',
          items: [
            {
              label: `اشتري ب${arDigits(buy.gold)} دهب`,
              color: 'blue',
              disabled: busy || !buy.ok,
              onTap: () => o.trade(resource, 'buy', quantity, buy.gold),
            },
            {
              label: `بيع ب${arDigits(sell.gold)} دهب`,
              color: 'blue',
              disabled: busy || !sell.ok,
              onTap: () => o.trade(resource, 'sell', quantity, sell.gold),
            },
          ],
        },
        ...(buy.why || sell.why
          ? [
              {
                k: 'text' as const,
                text:
                  buy.why && sell.why
                    ? buy.why === sell.why
                      ? buy.why
                      : `${buy.why} · ${sell.why}`
                    : (buy.why ?? sell.why ?? ''),
                size: 13,
                tone: 'muted' as const,
              },
            ]
          : []),
      ],
    });
  }
  return { ...base, blocks };
}
