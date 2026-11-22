import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  BuildCommand,
  MoveBuildingCommand,
  DemolishBuildingCommand,
  RoadCommand,
  FestivalCommand,
  PopularityCommand,
  ClaimQuestCommand,
  DismissCommand,
  FortCommand,
  GiftCommand,
  GarrisonCommand,
  JoinSeasonCommand,
  MarchCommand,
  SettleCommand,
  RepairCommand,
  MarketCommand,
  PushSubscriptionCommand,
  PushUnsubscribeCommand,
  RegionFieldCommand,
  SiteCommand,
  STORAGE_HOURS,
  TrainCommand,
  TradeOfferCommand,
  TreatyActionCommand,
  TreatyProposalCommand,
  UpdateProfileCommand,
  type UtcMillis,
} from '@mamalik/shared';
import { z, ZodError } from 'zod';
import type { AuthUser, TokenVerifier } from './auth.ts';
import type { Db } from './db.ts';
import { ApiError, refusal } from './errors.ts';
import {
  cancelTraining,
  dismissTroops,
  findOrder,
  marchArmy,
  recallArmy,
  startTraining,
} from './services/army.ts';
import { cancelBuild, startBuild } from './services/build.ts';
import { demolishBuilding, editRoads, moveBuilding } from './services/city-commands.ts';
import { cancelFortOrder, startFortify } from './services/fortify.ts';
import { setGarrison } from './services/garrison.ts';
import { assaultSiege } from './services/siege.ts';
import { RebellionCommand, StandingDefenceCommand } from '@mamalik/shared';
import { declareRebellion, previewRebellion } from './services/vassal.ts';
import { processDueEvents } from './services/events.ts';
import { startSettlement } from './services/settlements.ts';
import { listJournals } from './services/journal.ts';
import { getOwnKingdom } from './services/kingdoms.ts';
import { holdFestival, setPopularity } from './services/popularity.ts';
import { staffSite } from './services/sites.ts';
import { startRepair } from './services/raids.ts';
import { claimQuest } from './services/guidance.ts';
import { getSeasonMap } from './services/map.ts';
import { previewMarch, scoutRegion, sendBorderScout } from './services/scout.ts';
import { setRegionField } from './services/regionField.ts';
import { deleteSubscription, saveSubscription } from './services/push.ts';
import { joinSeason, listSeasons, startSeason } from './services/seasons.ts';
import { createShare, getShared, previewHtml, rateLimiter, revokeShare } from './services/share.ts';
import { getLiveBattle } from './services/live.ts';
import { politicsMember } from './services/politicsSupport.ts';
import { actOnTreaty, politicalKingdoms, proposeTreaty, treatyViews } from './services/treaties.ts';
import { actOnTrade, exchangeAtMarket, postTrade, sendGift, tradeViews } from './services/trade.ts';

export interface AppDeps {
  readonly db: Db;
  readonly verifyToken: TokenVerifier;
  /** Injected clock; the server never reads time anywhere else. */
  readonly now?: () => UtcMillis;
  /** VAPID public key the browser needs to subscribe. Null/absent = push is switched off. */
  readonly vapidPublicKey?: string | null;
  /** Where the client lives, for share-link redirects. Default "" = same origin as the API proxy. */
  readonly appUrl?: string;
  readonly logger?: boolean;
}

const Uuid = z.string().uuid();

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  const now = deps.now ?? (() => Date.now());

  async function requireUser(req: FastifyRequest): Promise<AuthUser> {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new ApiError(401, 'unauthorized');
    try {
      return await deps.verifyToken(token);
    } catch {
      throw new ApiError(401, 'unauthorized');
    }
  }

  const param = (req: FastifyRequest, key: string): string => {
    const parsed = Uuid.safeParse((req.params as Record<string, unknown>)[key]);
    if (!parsed.success) throw new ApiError(404, 'not_found');
    return parsed.data;
  };

  // Public share routes are open to the world: limited per IP. Creating links is limited per user.
  const publicLimit = rateLimiter(60, 60_000, now);
  const createLimit = rateLimiter(20, 60_000, now);
  const appUrl = (deps.appUrl ?? '').replace(/\/$/, '');

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: 'not_found', details: refusal('not_found') }),
  );
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError)
      return reply.status(err.status).send({ error: err.code, details: err.details });
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'bad_request',
        issues: err.issues.map((i) => i.path.join('.')),
        details: refusal('bad_request', { need: err.issues.map((i) => i.path.join('.')).filter(Boolean) }),
      });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500)
      return reply.status(status).send({ error: 'bad_request', details: refusal('bad_request') });
    req.log.error(err);
    return reply.status(500).send({ error: 'internal', details: refusal('internal') });
  });

  app.get('/health', () => ({ ok: true, storageHours: STORAGE_HOURS }));

  /** Who am I, and which kingdoms do I have. `player` is null until the profile is set. */
  app.get('/me', async (req) => {
    const user = await requireUser(req);
    const [player] = await deps.db.query<{ id: string; display_name: string }>(
      'select id, display_name from players where id = $1',
      [user.id],
    );
    const kingdoms = await deps.db.query<{ id: string; season_id: string; name: string }>(
      'select id, season_id, name from kingdoms where player_id = $1 and capital_region_id is not null order by created_at desc',
      [user.id],
    );
    return {
      player: player ? { id: player.id, displayName: player.display_name } : null,
      email: user.email ?? null,
      kingdoms: kingdoms.map((k) => ({ id: k.id, seasonId: k.season_id, name: k.name })),
    };
  });

  app.put('/me', async (req) => {
    const user = await requireUser(req);
    const body = UpdateProfileCommand.parse(req.body);
    await deps.db.query(
      `insert into players (id, display_name) values ($1, $2)
       on conflict (id) do update set display_name = excluded.display_name`,
      [user.id, body.displayName],
    );
    return { player: { id: user.id, displayName: body.displayName } };
  });

  app.get('/push/key', () => ({ publicKey: deps.vapidPublicKey ?? null }));

  app.put('/push/subscription', async (req, reply) => {
    const user = await requireUser(req);
    const body = PushSubscriptionCommand.parse(req.body);
    const [player] = await deps.db.query('select 1 from players where id = $1', [user.id]);
    if (!player) throw new ApiError(404, 'not_found');
    const ua = req.headers['user-agent'];
    await saveSubscription(deps.db, user.id, {
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: typeof ua === 'string' ? ua.slice(0, 300) : undefined,
    });
    return reply.status(204).send();
  });

  app.delete('/push/subscription', async (req, reply) => {
    const user = await requireUser(req);
    const body = PushUnsubscribeCommand.parse(req.body);
    await deleteSubscription(deps.db, user.id, body.endpoint);
    return reply.status(204).send();
  });

  app.get('/seasons', async (req) => {
    const user = await requireUser(req);
    return {
      seasons: await listSeasons(deps.db, user.id, now()),
      serverNow: now(),
      seasonAdmin: !!user.seasonAdmin,
    };
  });

  app.post('/seasons/:seasonId/join', async (req, reply) => {
    const user = await requireUser(req);
    const seasonId = param(req, 'seasonId');
    const body = JoinSeasonCommand.parse(req.body);
    const result = await joinSeason(deps.db, {
      userId: user.id,
      seasonId,
      kingdomName: body.kingdomName,
      now: now(),
    });
    return reply.status(201).send(result);
  });

  app.post('/admin/seasons/:seasonId/start', async (req) => {
    const user = await requireUser(req);
    if (!user.seasonAdmin) throw new ApiError(403, 'forbidden');
    return { result: await startSeason(deps.db, param(req, 'seasonId'), now()) };
  });

  app.get('/seasons/:seasonId/map', async (req) => {
    const user = await requireUser(req);
    const map = await getSeasonMap(deps.db, user.id, param(req, 'seasonId'), now());
    return { map, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/scout/:regionId', async (req) => {
    const user = await requireUser(req);
    return sendBorderScout(deps.db, {
      userId: user.id,
      kingdomId: param(req, 'kingdomId'),
      regionId: param(req, 'regionId'),
      now: now(),
    });
  });

  app.get('/kingdoms/:kingdomId/scout/:regionId', async (req) => {
    const user = await requireUser(req);
    const serverNow = now();
    const scout = await scoutRegion(
      deps.db,
      user.id,
      param(req, 'kingdomId'),
      param(req, 'regionId'),
      serverNow,
    );
    return { ...scout, serverNow };
  });

  app.get('/seasons/:seasonId/journals', async (req) => {
    const user = await requireUser(req);
    const journals = await listJournals(deps.db, user.id, param(req, 'seasonId'));
    return { journals, serverNow: now() };
  });

  app.post('/battles/:battleId/share', async (req) => {
    const user = await requireUser(req);
    if (!createLimit(user.id)) throw new ApiError(429, 'rate_limited');
    return { token: await createShare(deps.db, user.id, param(req, 'battleId')) };
  });

  app.delete('/battles/:battleId/share', async (req, reply) => {
    const user = await requireUser(req);
    await revokeShare(deps.db, user.id, param(req, 'battleId'));
    return reply.status(204).send();
  });

  /** A battle to watch: the log up to the clock while it runs, the whole replay once it is over. */
  app.get('/battles/:battleId/live', async (req, reply) => {
    const user = await requireUser(req);
    const serverNow = now();
    const battleId = param(req, 'battleId');
    await processDueEvents(deps.db, serverNow);
    const live = await getLiveBattle(deps.db, user.id, battleId, serverNow);
    return reply.header('cache-control', 'no-store').send({ ...live, serverNow });
  });

  /** Public, read-only, no login: the one battle behind an unguessable token. */
  app.get('/shared/:token', async (req, reply) => {
    if (!publicLimit(req.ip)) throw new ApiError(429, 'rate_limited');
    const battle = await getShared(deps.db, (req.params as { token: string }).token);
    return reply.header('cache-control', 'no-store').send({ battle });
  });

  /** The link people paste into WhatsApp: Open Graph preview, then on to the app's share page. */
  app.get('/s/:token', async (req, reply) => {
    if (!publicLimit(req.ip)) throw new ApiError(429, 'rate_limited');
    const token = (req.params as { token: string }).token;
    const battle = await getShared(deps.db, token);
    return reply
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(previewHtml(battle, appUrl, token));
  });

  app.get('/kingdoms/:kingdomId', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    // Finish anything due first, so the answer is never stale even if the worker is behind.
    const serverNow = now();
    await processDueEvents(deps.db, serverNow, { kingdomId });
    await deps.db.query(
      'update kingdoms set last_active_at = $3 where id = $1 and player_id = $2 and (last_active_at is null or last_active_at < $3)',
      [kingdomId, user.id, new Date(serverNow).toISOString()],
    );
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow };
  });

  const politicalInput = async (req: FastifyRequest) => ({
    userId: (await requireUser(req)).id,
    kingdomId: param(req, 'kingdomId'),
    now: now(),
  });

  app.get('/kingdoms/:kingdomId/politics', async (req) => {
    const input = await politicalInput(req);
    const seasonId = await politicsMember(deps.db, input);
    await processDueEvents(deps.db, input.now, { kingdomId: input.kingdomId });
    const [kingdoms, trade] = await Promise.all([
      politicalKingdoms(deps.db, seasonId, input.now),
      tradeViews(deps.db, seasonId, input.kingdomId),
    ]);
    const treaties = await treatyViews(deps.db, input, kingdoms);
    return { serverNow: input.now, kingdoms, treaties, ...trade };
  });

  app.post('/kingdoms/:kingdomId/politics/treaties', async (req, reply) => {
    const input = await politicalInput(req);
    const result = await proposeTreaty(deps.db, { ...input, ...TreatyProposalCommand.parse(req.body) });
    return reply.status(201).send(result);
  });

  app.post('/kingdoms/:kingdomId/politics/treaties/:treatyId', async (req) => {
    const input = await politicalInput(req);
    const { action } = TreatyActionCommand.parse(req.body);
    return actOnTreaty(deps.db, { ...input, treatyId: param(req, 'treatyId'), action });
  });

  app.post('/kingdoms/:kingdomId/politics/gifts', async (req, reply) => {
    const input = await politicalInput(req);
    const result = await sendGift(deps.db, { ...input, ...GiftCommand.parse(req.body) });
    return reply.status(201).send(result);
  });

  app.post('/kingdoms/:kingdomId/politics/trades', async (req, reply) => {
    const input = await politicalInput(req);
    const result = await postTrade(deps.db, { ...input, ...TradeOfferCommand.parse(req.body) });
    return reply.status(201).send(result);
  });

  app.post('/kingdoms/:kingdomId/politics/trades/:offerId', async (req) => {
    const input = await politicalInput(req);
    const { action } = z.strictObject({ action: z.enum(['accept', 'cancel']) }).parse(req.body);
    return actOnTrade(deps.db, { ...input, offerId: param(req, 'offerId'), action });
  });

  app.post('/kingdoms/:kingdomId/politics/market', async (req) => {
    const input = await politicalInput(req);
    return exchangeAtMarket(deps.db, { ...input, ...MarketCommand.parse(req.body) });
  });

  app.post('/kingdoms/:kingdomId/builds', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = BuildCommand.parse(req.body);
    await startBuild(deps.db, {
      userId: user.id,
      kingdomId,
      regionId: body.regionId,
      type: body.type,
      ...(body.col !== undefined && body.row !== undefined ? { col: body.col, row: body.row } : {}),
      now: now(),
    });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.post('/kingdoms/:kingdomId/building-moves', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = MoveBuildingCommand.parse(req.body);
    await moveBuilding(deps.db, { userId: user.id, kingdomId, ...body, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.post('/kingdoms/:kingdomId/building-demolitions', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = DemolishBuildingCommand.parse(req.body);
    await demolishBuilding(deps.db, { userId: user.id, kingdomId, ...body, now: now() });
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/roads', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = RoadCommand.parse(req.body);
    await editRoads(deps.db, { userId: user.id, kingdomId, ...body, now: now() });
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.put('/kingdoms/:kingdomId/popularity', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = PopularityCommand.parse(req.body);
    await setPopularity(deps.db, {
      userId: user.id,
      kingdomId,
      tax: body.tax,
      ration: body.ration,
      now: now(),
    });
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/festivals', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = FestivalCommand.parse(req.body);
    await holdFestival(deps.db, { userId: user.id, kingdomId, kind: body.kind, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.put('/kingdoms/:kingdomId/sites', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = SiteCommand.parse(req.body);
    await staffSite(deps.db, { userId: user.id, kingdomId, ...body, now: now() });
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/quest-claims', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const { quest } = ClaimQuestCommand.parse(req.body);
    await claimQuest(deps.db, { userId: user.id, kingdomId, quest, now: now() });
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.delete('/kingdoms/:kingdomId/builds/:queueId', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await cancelBuild(deps.db, { userId: user.id, kingdomId, queueId: param(req, 'queueId'), now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/fortifications', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const edit = FortCommand.parse(req.body);
    await startFortify(deps.db, { userId: user.id, kingdomId, edit, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.delete('/kingdoms/:kingdomId/fortifications/order', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await cancelFortOrder(deps.db, { userId: user.id, kingdomId, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.put('/kingdoms/:kingdomId/garrison', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const orders = GarrisonCommand.parse(req.body);
    await setGarrison(deps.db, { userId: user.id, kingdomId, orders, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.put('/kingdoms/:kingdomId/regions/:regionId/field', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const regionId = param(req, 'regionId');
    const orders = RegionFieldCommand.parse(req.body);
    await setRegionField(deps.db, { userId: user.id, kingdomId, regionId, orders, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/training', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = TrainCommand.parse(req.body);
    await startTraining(deps.db, {
      userId: user.id,
      kingdomId,
      unit: body.unit,
      count: body.count,
      now: now(),
    });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.delete('/kingdoms/:kingdomId/training/:queueId', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await cancelTraining(deps.db, { userId: user.id, kingdomId, queueId: param(req, 'queueId'), now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/marches/preview', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = MarchCommand.parse(req.body);
    const findEnough = (req.query as { enough?: string }).enough === '1';
    return previewMarch(
      deps.db,
      {
        userId: user.id,
        kingdomId,
        fromRegionId: body.fromRegionId,
        targetRegionId: body.targetRegionId,
        units: body.units,
        plan: body.plan,
        drops: body.drops,
        mode: body.mode,
        raidSite: body.raidSite,
        goal: body.goal,
        burnTarget: body.burnTarget,
        now: now(),
      },
      findEnough,
    );
  });

  app.post('/kingdoms/:kingdomId/dismissals', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = DismissCommand.parse(req.body);
    const result = await dismissTroops(deps.db, {
      userId: user.id,
      kingdomId,
      regionId: body.regionId,
      units: body.units,
      now: now(),
    });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now(), ...result });
  });

  app.get('/kingdoms/:kingdomId/orders/:prefix', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await processDueEvents(deps.db, now(), { kingdomId });
    // An order id or the start of one, as the bot prints it.
    const prefix = String((req.params as Record<string, unknown>)['prefix']);
    if (!/^[0-9a-f-]{4,36}$/i.test(prefix)) throw new ApiError(404, 'not_found');
    const order = await findOrder(deps.db, { userId: user.id, kingdomId, prefix });
    if (!order) throw new ApiError(404, 'not_found');
    return { order };
  });

  app.post('/kingdoms/:kingdomId/marches', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = MarchCommand.parse(req.body);
    await marchArmy(deps.db, {
      userId: user.id,
      kingdomId,
      fromRegionId: body.fromRegionId,
      targetRegionId: body.targetRegionId,
      units: body.units,
      mode: body.mode,
      breakPactId: body.breakPactId,
      raidSite: body.raidSite,
      goal: body.goal,
      burnTarget: body.burnTarget,
      plan: body.plan,
      drops: body.drops,
      now: now(),
    });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.post('/kingdoms/:kingdomId/settlements', async (req, reply) => {
    const user = await requireUser(req);
    const body = SettleCommand.parse(req.body);
    if (body.kingdomId !== param(req, 'kingdomId')) throw new ApiError(400, 'bad_request');
    await startSettlement(deps.db, { ...body, userId: user.id, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, body.kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now() });
  });

  app.post('/kingdoms/:kingdomId/repairs', async (req, reply) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const body = RepairCommand.parse(req.body);
    const result = await startRepair(deps.db, { userId: user.id, kingdomId, target: body, now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return reply.status(201).send({ kingdom, serverNow: now(), ...result });
  });

  app.post('/kingdoms/:kingdomId/marches/:armyId/recall', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await recallArmy(deps.db, { userId: user.id, kingdomId, armyId: param(req, 'armyId'), now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/sieges/:siegeId/assault', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await assaultSiege(deps.db, { userId: user.id, kingdomId, siegeId: param(req, 'siegeId'), now: now() });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/rebellion/preview', async (req) => {
    const user = await requireUser(req);
    return previewRebellion(deps.db, {
      ...RebellionCommand.parse(req.body),
      userId: user.id,
      kingdomId: param(req, 'kingdomId'),
      now: now(),
    });
  });

  app.put('/kingdoms/:kingdomId/standing-defence', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    const { enabled } = StandingDefenceCommand.parse(req.body);
    const [updated] = await deps.db.query(
      'update kingdoms set standing_defence = $3 where id = $1 and player_id = $2 and capital_region_id is not null returning id',
      [kingdomId, user.id, enabled],
    );
    if (!updated) throw new ApiError(404, 'not_found');
    return { kingdom: await getOwnKingdom(deps.db, user.id, kingdomId, now()), serverNow: now() };
  });

  app.post('/kingdoms/:kingdomId/rebellion', async (req) => {
    const user = await requireUser(req);
    const kingdomId = param(req, 'kingdomId');
    await declareRebellion(deps.db, {
      ...RebellionCommand.parse(req.body),
      userId: user.id,
      kingdomId,
      now: now(),
    });
    const kingdom = await getOwnKingdom(deps.db, user.id, kingdomId, now());
    return { kingdom, serverNow: now() };
  });

  return app;
}
