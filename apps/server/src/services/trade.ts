import {
  addAwakeTime,
  caravanRaided,
  DIPLOMACY,
  findRoute,
  merchantQuote,
  MS_PER_HOUR,
  RESOURCES,
  settle,
  type CaravanView,
  type Cargo,
  type MarketCommand,
  type TerrainId,
  type TradeView,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom } from './build.ts';
import { resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import {
  changeStock,
  iso,
  politicalCommand,
  politicalNotice,
  politicsLine,
  politicsMember,
  requireStock,
  schedulePoliticalEvent,
  settledStock,
  type PoliticalInput,
} from './politicsSupport.ts';

interface OfferRow {
  id: string;
  maker_id: string;
  taker_id: string | null;
  give: Cargo;
  want: Cargo;
  status: TradeView['status'];
}

interface CaravanRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  offer_id: string | null;
  cargo: Cargo;
  delivered: number | null;
  path: string[];
  raid_risk: string[];
  arrives_at: Date;
  status: CaravanView['status'];
}

export const cargoText = ({ resource, amount }: Cargo) =>
  `${amount} ${RESOURCES.find((r) => r.id === resource)?.nameAr ?? resource}`;

async function dispatchCaravan(
  tx: Queryable,
  sender: KingdomRow,
  recipient: KingdomRow,
  cargo: Cargo,
  at: number,
  offerId: string | null,
) {
  if (!sender.capital_region_id || !recipient.capital_region_id) throw new ApiError(409, 'no_route');
  const regions = await tx.query<{ id: string; terrain: TerrainId; owner_kingdom_id: string | null }>(
    'select id, terrain, owner_kingdom_id from regions where season_id = $1',
    [sender.season_id],
  );
  const edges = await tx.query<{ a: string; b: string; crossesRiver: boolean }>(
    'select region_a as a, region_b as b, crosses_river as "crossesRiver" from region_adjacency where season_id = $1',
    [sender.season_id],
  );
  const route = findRoute(regions, edges, sender.capital_region_id, recipient.capital_region_id);
  if (!route || route.path.length < 2) throw new ApiError(409, 'no_route');
  const arrivesAt = addAwakeTime(at, Math.round((route.hours * MS_PER_HOUR) / DIPLOMACY.caravanSpeed));
  if (arrivesAt >= sender.ends_at.getTime()) throw new ApiError(409, 'caravan_after_season');
  const crossed = new Set(route.path);
  const danger = new Set(
    regions.flatMap(({ id, owner_kingdom_id: owner }) =>
      owner && owner !== sender.id && owner !== recipient.id && crossed.has(id) ? [owner] : [],
    ),
  );
  const [caravan] = await tx.query<{ id: string }>(
    `insert into caravans (season_id, sender_id, recipient_id, offer_id, cargo, path, raid_risk, arrives_at)
     values ($1, $2, $3, $4, $5::jsonb, $6::uuid[], $7::uuid[], $8) returning id`,
    [
      sender.season_id,
      sender.id,
      recipient.id,
      offerId,
      JSON.stringify(cargo),
      route.path,
      [...danger].sort(),
      iso(arrivesAt),
    ],
  );
  if (!caravan) throw new Error('caravan insert returned nothing');
  await schedulePoliticalEvent(
    tx,
    sender.season_id,
    'caravan_arrive',
    { kingdomId: recipient.id, caravanId: caravan.id },
    arrivesAt,
    `caravan_arrive:${caravan.id}`,
  );
  return { id: caravan.id, arrivesAt };
}

/**
 * Refuses a shipment that would be lost: when it arrives, the receiver's storage for that resource would
 * not hold all of it (counting what they will produce by then). Goods over the cap vanish, so say so first.
 */
function requireRoom(receiver: KingdomRow, cargo: Cargo, arrivesAt: number, mine: boolean) {
  const state = resourcesFromRow(receiver)[cargo.resource];
  const room = Math.max(0, state.cap - settle(state, arrivesAt).amount);
  if (room >= cargo.amount) return;
  const name = RESOURCES.find((r) => r.id === cargo.resource)?.nameEn.toLowerCase() ?? cargo.resource;
  throw new ApiError(409, 'trade_receiver_full', {
    need: { [cargo.resource]: cargo.amount },
    have: { [cargo.resource]: Math.floor(room) },
    hint: mine
      ? `Your ${name} storage will have room for only ${Math.floor(room)} when this arrives (cap ${Math.floor(state.cap)}), so ${Math.ceil(cargo.amount - room)} would be lost. Spend some ${name}, upgrade the storehouse or granary, or ask for a smaller amount.`
      : `${receiver.name}'s ${name} storage will have room for only ${Math.floor(room)} when this arrives (cap ${Math.floor(state.cap)}), so ${Math.ceil(cargo.amount - room)} would be lost. Try a smaller amount, or wait until they have space.`,
  });
}

export async function sendGift(db: Db, input: PoliticalInput & { recipientId: string; cargo: Cargo }) {
  return politicalCommand(db, input, input.recipientId, async (tx, sender, recipient) => {
    if (!recipient) throw new ApiError(404, 'not_found');
    const { resource, amount } = input.cargo;
    const stock = settledStock(sender, input.now);
    requireStock(stock.amounts, { [resource]: amount });
    const receipt = await dispatchCaravan(tx, sender, recipient, input.cargo, input.now, null);
    requireRoom(recipient, input.cargo, receipt.arrivesAt, false);
    await changeStock(tx, sender, stock, { [resource]: -amount });
    await politicalNotice(
      tx,
      recipient.player_id,
      'هدية في الطريق',
      `مملكة ${sender.name} بعتت لك ${cargoText(input.cargo)}.`,
    );
    return receipt;
  });
}

export async function postTrade(db: Db, input: PoliticalInput & { give: Cargo; want: Cargo }) {
  return politicalCommand(db, input, null, async (tx, mine) => {
    const [{ count } = { count: 0 }] = await tx.query<{ count: number }>(
      "select count(*)::int as count from trade_offers where maker_id = $1 and status = 'open'",
      [mine.id],
    );
    if (count >= DIPLOMACY.maxOpenOffers) throw new ApiError(409, 'trade_limit', { have: count });
    const { resource, amount } = input.give;
    requireStock(settledStock(mine, input.now).amounts, { [resource]: amount });
    const [offer] = await tx.query<{ id: string }>(
      `insert into trade_offers (season_id, maker_id, give, want, created_at)
       values ($1, $2, $3::jsonb, $4::jsonb, $5) returning id`,
      [mine.season_id, mine.id, JSON.stringify(input.give), JSON.stringify(input.want), iso(input.now)],
    );
    if (!offer) throw new Error('trade insert returned nothing');
    return offer;
  });
}

export async function actOnTrade(
  db: Db,
  input: PoliticalInput & { offerId: string; action: 'accept' | 'cancel' },
) {
  const seasonId = await politicsMember(db, input);
  const [offer] = await db.query<OfferRow>('select * from trade_offers where id = $1 and season_id = $2', [
    input.offerId,
    seasonId,
  ]);
  if (!offer || (input.action === 'cancel' && offer.maker_id !== input.kingdomId))
    throw new ApiError(404, 'not_found');

  return politicalCommand(
    db,
    input,
    input.action === 'accept' ? offer.maker_id : null,
    async (tx, mine, maker) => {
      const [current] = await tx.query<OfferRow>('select * from trade_offers where id = $1', [offer.id]);
      if (!current || current.status !== 'open') throw new ApiError(409, 'trade_unavailable');
      if (input.action === 'cancel') {
        await tx.query("update trade_offers set status = 'cancelled' where id = $1", [offer.id]);
        return { id: offer.id };
      }
      if (!maker) throw new ApiError(404, 'not_found');
      const myStock = settledStock(mine, input.now);
      const makerStock = settledStock(maker, input.now);
      requireStock(myStock.amounts, { [offer.want.resource]: offer.want.amount });
      if (makerStock.amounts[offer.give.resource] < offer.give.amount) {
        throw new ApiError(409, 'trade_maker_cannot_pay');
      }
      const sent = await dispatchCaravan(tx, mine, maker, offer.want, input.now, offer.id);
      const incoming = await dispatchCaravan(tx, maker, mine, offer.give, input.now, offer.id);
      // The whole deal is refused (and rolled back) if either side's goods would be lost on arrival.
      requireRoom(mine, offer.give, incoming.arrivesAt, true);
      requireRoom(maker, offer.want, sent.arrivesAt, false);
      await changeStock(tx, mine, myStock, { [offer.want.resource]: -offer.want.amount });
      await changeStock(tx, maker, makerStock, { [offer.give.resource]: -offer.give.amount });
      await tx.query("update trade_offers set status = 'accepted', taker_id = $2 where id = $1", [
        offer.id,
        mine.id,
      ]);
      const line = `مملكة ${maker.name} ومملكة ${mine.name} اتفقوا على صفقة تجارية وبعتوا القوافل.`;
      await politicsLine(tx, mine.season_id, input.now, line);
      await politicalNotice(tx, maker.player_id, 'عرضك اتقبل', line);
      return { id: offer.id, caravans: [sent, incoming] };
    },
  );
}

export async function exchangeAtMarket(db: Db, input: PoliticalInput & MarketCommand) {
  return politicalCommand(db, input, null, async (tx, mine) => {
    const quote = merchantQuote(input.sell, input.buy, input.lots);
    const stock = settledStock(mine, input.now);
    requireStock(stock.amounts, { [input.sell]: quote.give.amount });
    const room = Math.max(0, stock.resources[input.buy].cap - stock.amounts[input.buy]);
    if (room < quote.receive.amount)
      throw new ApiError(409, 'market_storage_full', {
        need: { [input.buy]: quote.receive.amount },
        have: { [input.buy]: room },
      });
    await changeStock(tx, mine, stock, {
      [input.sell]: -quote.give.amount,
      [input.buy]: quote.receive.amount,
    });
    return quote;
  });
}

export async function caravanArrive(tx: Queryable, payload: Record<string, unknown>, at: number) {
  const recipient = await lockKingdom(tx, String(payload['kingdomId']));
  if (!recipient) return;
  const [caravan] = await tx.query<CaravanRow & { sender_name: string; sender_player: string }>(
    `select c.*, k.name as sender_name, k.player_id as sender_player from caravans c
     join kingdoms k on k.id = c.sender_id
     where c.id = $1 and c.recipient_id = $2 and c.status = 'travelling' and c.arrives_at = $3`,
    [String(payload['caravanId']), recipient.id, iso(at)],
  );
  if (!caravan) return;

  const raided = caravanRaided(caravan.id, caravan.raid_risk);
  const { resource, amount } = caravan.cargo;
  const stock = settledStock(recipient, at);
  const delivered = raided
    ? 0
    : Math.min(amount, Math.max(0, stock.resources[resource].cap - stock.amounts[resource]));
  if (delivered > 0) await changeStock(tx, recipient, stock, { [resource]: delivered });
  await tx.query('update caravans set status = $2, delivered = $3 where id = $1', [
    caravan.id,
    raided ? 'raided' : 'delivered',
    delivered,
  ]);
  const route = `من مملكة ${caravan.sender_name} لمملكة ${recipient.name}`;
  const title = raided ? 'قافلة اتنهبت' : 'قافلة وصلت';
  const line = raided
    ? `اتنهبت قافلة ${route} في الطريق.`
    : `وصلت قافلة ${caravan.offer_id ? 'التجارة' : 'الهدية'} ${route}.`;
  const lost = Math.round((amount - delivered) * 100) / 100;
  const detail = raided
    ? line
    : `${line} المستلم أخد ${cargoText({ resource, amount: Math.round(delivered * 100) / 100 })} من ${cargoText(caravan.cargo)}${lost > 0 ? ` والباقي (${cargoText({ resource, amount: lost })}) ضاع لأن المخزن كان مليان` : ''}.`;
  await politicsLine(tx, recipient.season_id, at, line);
  await politicalNotice(tx, recipient.player_id, title, detail);
  await politicalNotice(tx, caravan.sender_player, title, detail);
}

export async function tradeViews(db: Queryable, seasonId: string, kingdomId: string) {
  const offers = await db.query<OfferRow>(
    `select * from trade_offers where season_id = $1
       and (status = 'open' or $2 in (maker_id, taker_id))
     order by (status = 'open') desc, created_at desc, id`,
    [seasonId, kingdomId],
  );
  const caravans = await db.query<CaravanRow>(
    `select * from caravans where season_id = $1 and $2 in (sender_id, recipient_id)
     order by (status = 'travelling') desc, arrives_at desc, id limit 50`,
    [seasonId, kingdomId],
  );
  return {
    offers: offers.map((o): TradeView => ({
      id: o.id,
      makerId: o.maker_id,
      takerId: o.taker_id,
      give: o.give,
      want: o.want,
      status: o.status,
    })),
    caravans: caravans.map((c): CaravanView => ({
      id: c.id,
      senderId: c.sender_id,
      recipientId: c.recipient_id,
      offerId: c.offer_id,
      cargo: c.cargo,
      delivered: c.delivered,
      path: c.path,
      arrivesAt: c.arrives_at.getTime(),
      status: c.status,
    })),
  };
}
