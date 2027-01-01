import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  ProposeAgreementCommand,
  RespondAgreementCommand,
  ShareScoutCommand,
  RequestAidCommand,
  DispatchAidCommand,
  BuildSiteCommand,
  AttackArmyCommand,
  PreviewArmyAttackCommand,
  MoveArmyCommand,
  MoveTroopsCommand,
  RefillCommand,
  SplitArmyCommand,
  MergeArmyCommand,
  RenameArmyCommand,
  MarketTradeCommand,
  CastlePowerCommand,
  TrainBatchCommand,
  PickSkillCommand,
  UpgradeUnitCommand,
  BuildSlotCommand,
  DemolishSlotCommand,
  UpgradeCommand,
  CreateRoomCommand,
  JoinRoomCommand,
  PushSubscriptionCommand,
  PushLevelCommand,
  PushUnsubscribeCommand,
  PresenceCommand,
  STORAGE_HOURS,
  InboxSeenCommand,
  MESSAGES,
  ReadMessagesCommand,
  SendMessageCommand,
  ShieldCommand,
  ScoutCommand,
  ProposePactCommand,
  PactActionCommand,
  UpdateProfileCommand,
  CreateTemplateCommandAny,
  LinkTemplateCommandAny,
  SetAttackFormationCommandAny,
  PreviewMarchCommand,
  StartMarchCommand,
  SetFormationCommandAny,
  UpdateTemplateCommandAny,
  type UtcMillis,
  type PowerId,
} from '@mamalik/shared';
import {
  WaitingOrdersCommand,
  AssaultStartCommand,
  CampOrdersCommand,
  OpenCampCommand,
  SendExpeditionCommand,
  OpenCorridorCommand,
  CorridorOrdersCommand,
  BeastFinishCommand,
  BeastStartCommand,
  DefencePlanCommand,
  RegionKitCommand,
} from '@mamalik/shared';
import {
  finishAssault,
  readDefencePlans,
  saveAssault,
  saveDefencePlan,
  startAssault,
} from './services/assault.ts';
import { finishBeastFight, startBeastFight } from './services/beastEvent.ts';
import { setRegionKit } from './services/battleKit.ts';
import { z, ZodError } from 'zod';
import type { AuthUser, TokenVerifier } from './auth.ts';
import type { Db } from './db.ts';
import { ApiError, refusal } from './errors.ts';
import { getReplay, listBattles, newSeed } from './services/battles.ts';
import { cancelBuild, demolishSlot, orderBuild, readEconomy } from './services/build.ts';
import { marketTrade, readMarket } from './services/market.ts';
import { chooseCastlePower } from './services/landmarks.ts';
import { setRefill } from './services/warRules.ts';
import { mergeArmies, moveArmy, moveTroops, renameArmy, splitArmy } from './services/freeArmies.ts';
import {
  previewArmyAttack,
  previewMarch,
  previewReturnRedirect,
  recallArmy,
  redirectReturn,
  startMarch,
} from './services/march.ts';
import { cancelTrain, orderTrain } from './services/train.ts';
import { orderSkill } from './services/skills.ts';
import { orderUpgrade, readRunningUpgrade, readUnitLevels } from './services/unitLevels.ts';
import { openChest } from './services/chests.ts';
import { sendExpedition } from './services/expedition.ts';
import { finishCorridor, saveCorridor, startCorridor } from './services/corridor.ts';
import { finishCamp, saveCamp, startCamp } from './services/camps.ts';
import { assertClashReady, processDueEvents } from './services/events.ts';
import { proposeAgreement, respondToAgreement } from './services/agreements.ts';
import { shareScout } from './services/intel.ts';
import { requestAid, dispatchAid, withdrawAid } from './services/aid.ts';
import { changeShield, sendScout, proposePact, respondToPact } from './services/politics.ts';
import {
  createTemplate,
  deleteTemplate,
  getArmyFormation,
  getRegionFormation,
  linkRegionTemplate,
  listTemplates,
  setArmyFormation,
  setRegionFormation,
  updateTemplate,
} from './services/formations.ts';
import { listInbox, markInboxSeen } from './services/inbox.ts';
import { listMessages, listThreads, markMessagesRead, sendMessage } from './services/messages.ts';
import { ensureJournalScheduled, listJournals, seasonOfKingdom } from './services/journal.ts';
import {
  deleteSubscription,
  readPushLevel,
  saveSubscription,
  setPresence,
  setPushLevel,
} from './services/push.ts';
import {
  roomKingdom,
  openNextSeason,
  createRoom,
  getLobby,
  getSeasonMap,
  joinRoom,
  leaveRoom,
  listRooms,
  previewInvite,
  setSeasonSettings,
  startSeason,
} from './services/rooms.ts';
import type { MapMaker } from './services/seasonMap.ts';
import { PREVIEW_V6, previewV6, type PreviewV6Request } from './services/previewV6.ts';
import { createShare, getShared, previewHtml, rateLimiter, revokeShare } from './services/share.ts';
import { readBookOfKings, voteNextSeason } from './services/seasonEnd.ts';

// Schema v2 (step 1): the v1 game routes are gone. Rooms, map, build, train, formations and marches come
// back one step at a time (docs/progress.md, steps 2–10).
export interface AppDeps {
  readonly db: Db;
  readonly verifyToken: TokenVerifier;
  /** Injected clock; the server never reads time anywhere else. */
  readonly now?: () => UtcMillis;
  /** VAPID public key the browser needs to subscribe. Null/absent = push is switched off. */
  readonly vapidPublicKey?: string | null;
  /** Where the client lives, for share-link redirects. Default "" = same origin as the API proxy. */
  readonly appUrl?: string;
  /** Browser origins allowed to call the API cross-origin (the Pages site). Empty = same origin only. */
  readonly corsOrigins?: readonly string[];
  readonly logger?: boolean;
  /** Map maker for new seasons (tests inject a small one). Default: the step-2 placeholder. */
  readonly makeMap?: MapMaker;
  /** Opt-in integration/playtest only until the staged clash activation gates pass. */
  readonly dailyClash?: boolean;
  /** New seasons get the castle and towers instead of the old key sites. Real rooms: `LIVE_SEASON`. */
  readonly landmarks?: boolean;
  /** New seasons get the land, pact and castle eras. Real rooms: `LIVE_SEASON`. */
  readonly eras?: boolean;
  /** New seasons get buffs, paid traps and preparations. Real rooms: `LIVE_SEASON`. */
  readonly battleKit?: boolean;
  /** With `battleKit`: targets, newer cues, the side ambush, the scout in words. Real rooms: `LIVE_SEASON`. */
  readonly battlePlan?: boolean;
  /** New seasons get the war rules of 2026-12-29. Real rooms: `LIVE_SEASON`. */
  readonly warRules?: boolean;
  /** New seasons get battles played by hand on prepared land (2026-12-31). Real rooms: `LIVE_SEASON`. */
  readonly assault?: boolean;
  /** With `assault`: free land is held by dens stormed in turns (2026-12-31). Real rooms: `LIVE_SEASON`. */
  readonly den?: boolean;
  /** Resources come from playing (ECO-03, 2027-01-01). Real rooms: `LIVE_SEASON`. */
  readonly activeEconomy?: boolean;
  /** New seasons are visited by the scorpion and the rukh, fought in turns (2027-01-01). Real rooms: `LIVE_SEASON`. */
  readonly beasts?: boolean;
  /** With `assault`: corridors that end in a power for the kingdom (2027-01-01); true: all that are built. Real rooms: `LIVE_SEASON`. */
  readonly powers?: boolean | readonly PowerId[];
  /** Every kingdom starts with `ECONOMY_START.soldiers` in its capital (2027-01-01). Real rooms: `LIVE_SEASON`. */
  readonly startSoldiers?: boolean;
  /** With `assault`: each character keeps two skills of its own (2027-01-01). Real rooms: `LIVE_SEASON`. */
  readonly skills?: boolean;
  readonly mapSeed?: () => string;
  /** Secret battle seeds (tests inject a fixed one). */
  readonly newSeed?: () => string;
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
  const politicsLimit = rateLimiter(20, 60_000, now);
  const createLimit = rateLimiter(20, 60_000, now);
  const messageLimit = rateLimiter(MESSAGES.perMinute, 60_000, now);
  const previewV6Limit = rateLimiter(PREVIEW_V6.perMinute, 60_000, now);
  const seed = deps.newSeed ?? newSeed;
  const appUrl = (deps.appUrl ?? '').replace(/\/$/, '');

  const corsOrigins = new Set((deps.corsOrigins ?? []).map((o) => o.replace(/\/$/, '')));
  if (corsOrigins.size > 0) {
    app.addHook('onRequest', async (req, reply) => {
      const origin = req.headers.origin;
      if (!origin || !corsOrigins.has(origin)) return;
      reply
        .header('access-control-allow-origin', origin)
        .header('vary', 'Origin')
        .header('access-control-allow-headers', 'authorization, content-type')
        .header('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        .header('access-control-max-age', '86400');
      if (req.method === 'OPTIONS') return reply.status(204).send();
    });
  }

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
      `select k.id, k.season_id, k.name from kingdoms k join seasons s on s.id = k.season_id
       where k.player_id = $1 and s.status <> 'ended' order by k.created_at desc`,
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

  // Rooms (step 2). Commands are validated here; the rules live in services/rooms.ts.
  app.get('/rooms', async (req) => ({ rooms: await listRooms(deps.db, (await requireUser(req)).id) }));

  app.post('/rooms', async (req) => {
    const user = await requireUser(req);
    const body = CreateRoomCommand.parse(req.body);
    return { room: await createRoom(deps.db, user.id, body.name) };
  });

  /** A typed code that isn't a code at all gets the same answer as an unknown code. */
  const inviteCode = (raw: unknown): string => {
    const parsed = JoinRoomCommand.safeParse({ code: typeof raw === 'string' ? raw : '' });
    if (!parsed.success) throw new ApiError(404, 'room_not_found');
    return parsed.data.code;
  };

  app.get('/rooms/invite/:code', async (req) => {
    const user = await requireUser(req);
    const code = inviteCode((req.params as { code?: unknown }).code);
    return { invite: await previewInvite(deps.db, user.id, code) };
  });

  app.post('/rooms/join', async (req) => {
    const user = await requireUser(req);
    const code = inviteCode((req.body as { code?: unknown } | undefined)?.code);
    return { room: await joinRoom(deps.db, user.id, code) };
  });

  app.get('/rooms/:roomId', async (req) => ({
    room: await getLobby(deps.db, (await requireUser(req)).id, param(req, 'roomId')),
  }));

  app.post('/rooms/:roomId/leave', async (req, reply) => {
    const user = await requireUser(req);
    await leaveRoom(deps.db, user.id, param(req, 'roomId'));
    return reply.status(204).send();
  });

  app.post('/rooms/:roomId/settings', async (req) => {
    const user = await requireUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const pick = <T>(k: string, ok: (v: unknown) => v is T): T | undefined =>
      ok(body[k]) ? body[k] : undefined;
    const isNum = (v: unknown): v is number => typeof v === 'number';
    const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
    const patch = {
      days: pick('days', isNum),
      speed: pick('speed', isNum),
      truce: pick('truce', isBool),
      combatV6: pick('combatV6', isBool),
    };
    const bads = {
      days: 'bad_days',
      speed: 'bad_speed',
      truce: 'bad_truce',
      combatV6: 'bad_request',
    } as const;
    for (const k of ['days', 'speed', 'truce', 'combatV6'] as const)
      if (body[k] !== undefined && patch[k] === undefined) throw new ApiError(400, bads[k]);
    return { room: await setSeasonSettings(deps.db, user.id, param(req, 'roomId'), patch) };
  });

  app.post('/rooms/:roomId/start', async (req) => {
    const user = await requireUser(req);
    return {
      room: await startSeason(
        deps.db,
        user.id,
        param(req, 'roomId'),
        now(),
        deps.makeMap,
        deps.mapSeed,
        deps.dailyClash,
        deps.landmarks,
        deps.eras,
        deps.battleKit,
        deps.battlePlan,
        deps.warRules,
        deps.assault,
        deps.den,
        deps.activeEconomy,
        deps.beasts,
        deps.powers,
        deps.startSoldiers,
        deps.skills,
      ),
    };
  });

  app.post('/rooms/:roomId/seasons', async (req) => ({
    room: await openNextSeason(deps.db, (await requireUser(req)).id, param(req, 'roomId')),
  }));

  app.get('/rooms/:roomId/history', async (req) => ({
    book: await readBookOfKings(deps.db, param(req, 'roomId'), (await requireUser(req)).id),
  }));

  app.post('/rooms/:roomId/next-vote', async (req) => ({
    votes: await voteNextSeason(deps.db, param(req, 'roomId'), (await requireUser(req)).id),
  }));

  app.get('/rooms/:roomId/map', async (req) => {
    const user = await requireUser(req);
    const roomId = param(req, 'roomId');
    return { map: await getSeasonMap(deps.db, user.id, roomId, now()), serverNow: now() };
  });

  // Building (step 4). Each command first finishes the kingdom's due events, so the answer is current
  // even when the worker lags; it returns the owner's economy (stockpile + queue).
  async function settleSeason(kingdomId: string, at: UtcMillis) {
    const seasonId = await seasonOfKingdom(deps.db, kingdomId);
    await processDueEvents(deps.db, at, { seasonId });
  }

  async function buildRoute(req: FastifyRequest, run: (kingdomId: string, at: UtcMillis) => Promise<void>) {
    const user = await requireUser(req);
    const at = now();
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), at);
    await settleSeason(kingdomId, at);
    await assertClashReady(deps.db, kingdomId, at);
    await run(kingdomId, at);
    return { economy: await readEconomy(deps.db, kingdomId), serverNow: now() };
  }

  app.get('/rooms/:roomId/economy', async (req) => {
    const k = await roomKingdom(deps.db, (await requireUser(req)).id, param(req, 'roomId'));
    await settleSeason(k, now());
    return { economy: await readEconomy(deps.db, k), serverNow: now() };
  });

  async function politicsRoute<T>(
    req: FastifyRequest,
    run: (kingdomId: string, at: UtcMillis) => Promise<T>,
  ) {
    const user = await requireUser(req);
    if (!politicsLimit(user.id)) throw new ApiError(429, 'rate_limited');
    const at = now();
    const k = await roomKingdom(deps.db, user.id, param(req, 'roomId'), at);
    await settleSeason(k, at);
    return run(k, at);
  }

  app.post('/rooms/:roomId/region-kit', (req) =>
    politicsRoute(req, (k, at) => setRegionKit(deps.db, k, RegionKitCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/beast/start', (req) =>
    politicsRoute(req, (k, at) => startBeastFight(deps.db, k, BeastStartCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/beast/finish', (req) =>
    politicsRoute(req, (k, at) => finishBeastFight(deps.db, k, BeastFinishCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/assaults/start', (req) =>
    armyRoute(req, (k, at) => startAssault(deps.db, k, AssaultStartCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/assaults/orders', (req) =>
    armyRoute(req, (k, at) => saveAssault(deps.db, k, WaitingOrdersCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/assaults/finish', (req) =>
    armyRoute(req, (k, at) => finishAssault(deps.db, k, WaitingOrdersCommand.parse(req.body), at)),
  );
  app.get('/rooms/:roomId/defence', (req) => armyRoute(req, (k) => readDefencePlans(deps.db, k)));
  app.put('/rooms/:roomId/defence', (req) =>
    armyRoute(req, (k, at) => saveDefencePlan(deps.db, k, DefencePlanCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/shield', (req) =>
    politicsRoute(req, async (k, at) => {
      await changeShield(deps.db, k, ShieldCommand.parse(req.body).action, at);
      return { ok: true };
    }),
  );
  app.post('/rooms/:roomId/scout', (req) =>
    politicsRoute(req, async (k, at) => ({
      report: await sendScout(deps.db, k, ScoutCommand.parse(req.body).regionId, at),
    })),
  );
  app.post('/rooms/:roomId/agreements', (req) =>
    politicsRoute(req, async (k, at) => ({
      agreement: await proposeAgreement(deps.db, k, ProposeAgreementCommand.parse(req.body), at),
    })),
  );
  app.post('/rooms/:roomId/agreements/:agreementId', (req) =>
    politicsRoute(req, async (k, at) => ({
      agreement: await respondToAgreement(
        deps.db,
        k,
        param(req, 'agreementId'),
        RespondAgreementCommand.parse(req.body),
        at,
      ),
    })),
  );
  app.post('/rooms/:roomId/scout/share', (req) =>
    politicsRoute(req, async (k, at) => {
      const cmd = ShareScoutCommand.parse(req.body);
      await shareScout(deps.db, k, cmd.recipientId, cmd.regionId, at);
      return { ok: true };
    }),
  );
  app.post('/rooms/:roomId/aid/request', (req) =>
    politicsRoute(req, async (k, at) => {
      await requestAid(deps.db, k, RequestAidCommand.parse(req.body), at);
      return { ok: true };
    }),
  );
  app.post('/rooms/:roomId/aid/dispatch', (req) =>
    politicsRoute(req, async (k, at) => {
      await dispatchAid(deps.db, k, DispatchAidCommand.parse(req.body), at);
      return { ok: true };
    }),
  );
  app.post('/rooms/:roomId/aid/:aidId/withdraw', (req) =>
    politicsRoute(req, async (k, at) => {
      await withdrawAid(
        deps.db,
        k,
        z
          .string()
          .uuid()
          .parse((req.params as { aidId: string }).aidId),
        at,
      );
      return { ok: true };
    }),
  );
  app.post('/rooms/:roomId/pacts', (req) =>
    politicsRoute(req, async (k, at) => ({
      pactId: await proposePact(deps.db, k, ProposePactCommand.parse(req.body), at),
    })),
  );
  app.post('/rooms/:roomId/pacts/:pactId', (req) =>
    politicsRoute(req, async (k, at) => {
      await respondToPact(deps.db, k, param(req, 'pactId'), PactActionCommand.parse(req.body).action, at);
      return { ok: true };
    }),
  );

  app.post('/rooms/:roomId/build/site', (req) =>
    buildRoute(req, (k, at) =>
      orderBuild(deps.db, k, { command: 'build_site', ...BuildSiteCommand.parse(req.body) }, at),
    ),
  );

  app.post('/rooms/:roomId/build/slot', (req) =>
    buildRoute(req, (k, at) =>
      orderBuild(deps.db, k, { command: 'build_slot', ...BuildSlotCommand.parse(req.body) }, at),
    ),
  );

  app.post('/rooms/:roomId/build/upgrade', (req) =>
    buildRoute(req, (k, at) =>
      orderBuild(deps.db, k, { command: 'upgrade', ...UpgradeCommand.parse(req.body) }, at),
    ),
  );

  app.post('/rooms/:roomId/build/demolish', (req) =>
    buildRoute(req, (k, at) => demolishSlot(deps.db, k, DemolishSlotCommand.parse(req.body), at)),
  );

  app.post('/rooms/:roomId/build/:entryId/cancel', (req) =>
    buildRoute(req, (k, at) => cancelBuild(deps.db, k, param(req, 'entryId'), at)),
  );

  // Landmark seasons: the castle's holder announces today's power.
  app.post('/rooms/:roomId/landmarks/power', (req) =>
    buildRoute(req, (k, at) => chooseCastlePower(deps.db, k, CastlePowerCommand.parse(req.body).power, at)),
  );

  // Gold market: today's prices, and one buy or sell. Both answer with the economy and the new prices.
  app.get('/rooms/:roomId/market', async (req) => {
    const user = await requireUser(req);
    const at = now();
    const k = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    await settleSeason(k, at);
    return {
      market: await readMarket(deps.db, k, at),
      economy: await readEconomy(deps.db, k),
      serverNow: now(),
    };
  });

  app.post('/rooms/:roomId/market/trade', async (req) => {
    const user = await requireUser(req);
    const at = now();
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), at);
    await settleSeason(kingdomId, at);
    await assertClashReady(deps.db, kingdomId, at);
    const market = await marketTrade(deps.db, kingdomId, MarketTradeCommand.parse(req.body), at);
    return { market, economy: await readEconomy(deps.db, kingdomId), serverNow: now() };
  });

  // Training and garrisons (step 7): same shape as building, the answer is the owner's economy.
  app.post('/rooms/:roomId/train', (req) =>
    buildRoute(req, (k, at) => orderTrain(deps.db, k, TrainBatchCommand.parse(req.body), at)),
  );

  app.get('/rooms/:roomId/units/levels', async (req) => {
    const k = await roomKingdom(deps.db, (await requireUser(req)).id, param(req, 'roomId'));
    await settleSeason(k, now());
    return {
      levels: await readUnitLevels(deps.db, k),
      upgrade: await readRunningUpgrade(deps.db, k),
      serverNow: now(),
    };
  });

  // Combat V6: raise a unit type's kingdom-wide level by one (cost and time from config).
  app.post('/rooms/:roomId/units/upgrade', (req) =>
    buildRoute(req, (k, at) => orderUpgrade(deps.db, k, UpgradeUnitCommand.parse(req.body).unit, at)),
  );

  // One of a character's skills, for the rest of the season (BAL-02).
  app.post('/rooms/:roomId/units/skill', (req) =>
    politicsRoute(req, (k, at) => orderSkill(deps.db, k, PickSkillCommand.parse(req.body), at)),
  );

  // A prize that did not fit: the storehouse takes what it can now.
  app.post('/rooms/:roomId/chests/:chestId/open', (req) =>
    buildRoute(req, (k, at) => openChest(deps.db, k, param(req, 'chestId'), at)),
  );

  // The camps (ECO-03): private fights in turns that pay in resources.
  app.post('/rooms/:roomId/camps/start', (req) =>
    politicsRoute(req, (k, at) => startCamp(deps.db, k, OpenCampCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/camps/orders', (req) =>
    politicsRoute(req, (k, at) => saveCamp(deps.db, k, CampOrdersCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/camps/finish', (req) =>
    politicsRoute(req, (k, at) => finishCamp(deps.db, k, CampOrdersCommand.parse(req.body), at)),
  );

  app.post('/rooms/:roomId/expedition', (req) =>
    buildRoute(req, (k, at) => sendExpedition(deps.db, k, SendExpeditionCommand.parse(req.body), at)),
  );

  // The corridors: five fights that end in a power for the kingdom.
  app.post('/rooms/:roomId/corridors/start', (req) =>
    politicsRoute(req, (k, at) => startCorridor(deps.db, k, OpenCorridorCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/corridors/orders', (req) =>
    politicsRoute(req, (k, at) => saveCorridor(deps.db, k, CorridorOrdersCommand.parse(req.body), at)),
  );
  app.post('/rooms/:roomId/corridors/finish', (req) =>
    politicsRoute(req, (k, at) => finishCorridor(deps.db, k, CorridorOrdersCommand.parse(req.body), at)),
  );

  app.post('/rooms/:roomId/train/:entryId/cancel', (req) =>
    buildRoute(req, (k, at) => cancelTrain(deps.db, k, param(req, 'entryId'), at)),
  );

  async function armyRoute<T>(req: FastifyRequest, run: (kingdomId: string, at: UtcMillis) => Promise<T>) {
    const user = await requireUser(req);
    const at = now();
    const k = await roomKingdom(deps.db, user.id, param(req, 'roomId'), at);
    await settleSeason(k, at);
    return run(k, at);
  }

  app.post('/rooms/:roomId/regions/:regionId/refill', (req) =>
    armyRoute(req, (k, at) =>
      setRefill(deps.db, k, param(req, 'regionId'), RefillCommand.parse(req.body).on, at),
    ),
  );

  app.post('/rooms/:roomId/troops/move', async (req) => {
    const body = MoveTroopsCommand.parse(req.body);
    let move: Awaited<ReturnType<typeof moveTroops>> | undefined;
    const out = await buildRoute(req, async (k, at) => {
      move = await moveTroops(deps.db, k, body.fromRegionId, body.toRegionId, body.units, at);
    });
    return { ...out, move };
  });

  app.post('/rooms/:roomId/armies/:armyId/move', (req) =>
    armyRoute(req, (k, at) =>
      moveArmy(deps.db, k, param(req, 'armyId'), MoveArmyCommand.parse(req.body).targetRegionId, at),
    ),
  );
  app.post('/rooms/:roomId/armies/:armyId/redirect/preview', (req) =>
    armyRoute(req, (k, at) =>
      previewReturnRedirect(
        deps.db,
        k,
        param(req, 'armyId'),
        MoveArmyCommand.parse(req.body).targetRegionId,
        at,
      ),
    ),
  );
  app.post('/rooms/:roomId/armies/:armyId/redirect', async (req) => {
    const { targetRegionId } = MoveArmyCommand.parse(req.body);
    let move: Awaited<ReturnType<typeof redirectReturn>> | undefined;
    const out = await buildRoute(req, async (k, at) => {
      move = await redirectReturn(deps.db, k, param(req, 'armyId'), targetRegionId, at);
    });
    return { ...out, move };
  });
  app.post('/rooms/:roomId/armies/:armyId/split', (req) =>
    armyRoute(req, (k, at) =>
      splitArmy(deps.db, k, param(req, 'armyId'), SplitArmyCommand.parse(req.body).units, at),
    ),
  );
  app.post('/rooms/:roomId/armies/:armyId/merge', (req) =>
    armyRoute(req, (k, at) =>
      mergeArmies(deps.db, k, param(req, 'armyId'), MergeArmyCommand.parse(req.body).sourceArmyId, at),
    ),
  );
  app.post('/rooms/:roomId/armies/:armyId/rename', (req) =>
    armyRoute(req, (k, at) =>
      renameArmy(deps.db, k, param(req, 'armyId'), RenameArmyCommand.parse(req.body).name, at),
    ),
  );
  app.post('/rooms/:roomId/armies/:armyId/attack', async (req) => {
    const order = { ...AttackArmyCommand.parse(req.body), armyId: param(req, 'armyId') };
    let army: Awaited<ReturnType<typeof startMarch>> | undefined;
    const out = await buildRoute(req, async (k, at) => {
      army = await startMarch(deps.db, k, order, at);
    });
    return { ...out, army };
  });
  app.post('/rooms/:roomId/armies/:armyId/attack/preview', async (req) => {
    const { targetRegionId, redirect } = PreviewArmyAttackCommand.parse(req.body);
    const user = await requireUser(req);
    const k = await roomKingdom(deps.db, user.id, param(req, 'roomId'), now());
    return {
      preview: await previewArmyAttack(deps.db, k, param(req, 'armyId'), targetRegionId, now(), redirect),
    };
  });

  // March and battle (step 9). The answer carries the economy, since upkeep and garrisons changed.
  app.post('/rooms/:roomId/armies', async (req) => {
    const body = StartMarchCommand.parse(req.body);
    let army: Awaited<ReturnType<typeof startMarch>> | undefined;
    const out = await buildRoute(req, async (k, at) => {
      army = await startMarch(deps.db, k, body, at);
    });
    return { ...out, army };
  });

  app.post('/rooms/:roomId/armies/preview', async (req) => {
    const body = PreviewMarchCommand.parse(req.body);
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), now());
    return { preview: await previewMarch(deps.db, kingdomId, body, now()) };
  });

  app.post('/rooms/:roomId/armies/:armyId/recall', async (req) => {
    const armyId = param(req, 'armyId');
    let back: { arrivesAt: number } | undefined;
    const out = await buildRoute(req, async (k, at) => {
      back = await recallArmy(deps.db, k, armyId, at);
    });
    return { ...out, arrivesAt: back?.arrivesAt };
  });

  // Formations (step 8). Region routes answer with the region's formation view (templates included).
  async function formationRoute(
    req: FastifyRequest,
    run?: (kingdomId: string, at: UtcMillis) => Promise<void>,
  ) {
    const user = await requireUser(req);
    const at = now();
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), run ? at : undefined);
    await settleSeason(kingdomId, at);
    if (run) await assertClashReady(deps.db, kingdomId, at);
    if (run) await run(kingdomId, at);
    return kingdomId;
  }

  app.get('/rooms/:roomId/regions/:regionId/formation', async (req) => {
    const k = await formationRoute(req);
    return { formation: await getRegionFormation(deps.db, k, param(req, 'regionId')) };
  });

  app.put('/rooms/:roomId/regions/:regionId/formation', async (req) => {
    const regionId = param(req, 'regionId');
    const body = SetFormationCommandAny.parse(req.body);
    const k = await formationRoute(req, (k, at) => setRegionFormation(deps.db, k, regionId, body, at));
    return { formation: await getRegionFormation(deps.db, k, regionId) };
  });

  app.put('/rooms/:roomId/regions/:regionId/formation/template', async (req) => {
    const regionId = param(req, 'regionId');
    const { templateId } = LinkTemplateCommandAny.parse(req.body);
    const k = await formationRoute(req, (k, at) => linkRegionTemplate(deps.db, k, regionId, templateId, at));
    return { formation: await getRegionFormation(deps.db, k, regionId) };
  });

  app.get('/rooms/:roomId/formation-templates', async (req) => {
    const k = await formationRoute(req);
    return { templates: await listTemplates(deps.db, k) };
  });

  app.post('/rooms/:roomId/formation-templates', async (req) => {
    const body = CreateTemplateCommandAny.parse(req.body);
    let id = '';
    const k = await formationRoute(req, async (k, at) => {
      id = await createTemplate(deps.db, k, body, at);
    });
    return { id, templates: await listTemplates(deps.db, k) };
  });

  app.patch('/rooms/:roomId/formation-templates/:templateId', async (req) => {
    const templateId = param(req, 'templateId');
    const body = UpdateTemplateCommandAny.parse(req.body);
    const k = await formationRoute(req, (k, at) => updateTemplate(deps.db, k, templateId, body, at));
    return { templates: await listTemplates(deps.db, k) };
  });

  app.delete('/rooms/:roomId/formation-templates/:templateId', async (req) => {
    const templateId = param(req, 'templateId');
    const k = await formationRoute(req, (k, at) => deleteTemplate(deps.db, k, templateId, at));
    return { templates: await listTemplates(deps.db, k) };
  });

  app.get('/rooms/:roomId/armies/:armyId/formation', async (req) => {
    const k = await formationRoute(req);
    return { formation: await getArmyFormation(deps.db, k, param(req, 'armyId')) };
  });

  app.put('/rooms/:roomId/armies/:armyId/formation', async (req) => {
    const armyId = param(req, 'armyId');
    const body = SetAttackFormationCommandAny.parse(req.body);
    const k = await formationRoute(req, (k, at) => setArmyFormation(deps.db, k, armyId, body, at));
    return { formation: await getArmyFormation(deps.db, k, armyId) };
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

  app.get('/push/level', async (req) => ({
    level: await readPushLevel(deps.db, (await requireUser(req)).id),
  }));

  app.put('/push/level', async (req, reply) => {
    const user = await requireUser(req);
    await setPushLevel(deps.db, user.id, PushLevelCommand.parse(req.body).level);
    return reply.status(204).send();
  });

  app.put('/presence', async (req, reply) => {
    const user = await requireUser(req);
    const body = PresenceCommand.parse(req.body);
    await setPresence(deps.db, user.id, body.active, new Date(now()));
    return reply.status(204).send();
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

  /** A battle's replay (report + log) for one of the two sides. Never the seed. */
  app.get('/battles/:battleId', async (req) => {
    const user = await requireUser(req);
    return { battle: await getReplay(deps.db, user.id, param(req, 'battleId')) };
  });

  /** My latest battles in this room's running season, training included. */
  app.get('/rooms/:roomId/battles', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    return { battles: await listBattles(deps.db, kingdomId) };
  });

  /** My unseen results: battles, armies back with loot, armies heading for me (step 10). */
  app.get('/rooms/:roomId/inbox', async (req) => {
    const user = await requireUser(req);
    const at = now();
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    await settleSeason(kingdomId, at);
    return { inbox: await listInbox(deps.db, kingdomId, at), serverNow: at };
  });

  /** "تمام": mark some (ids) or all of my unseen results as seen. */
  app.post('/rooms/:roomId/inbox/seen', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    const body = InboxSeenCommand.parse(req.body ?? {});
    return { inbox: await markInboxSeen(deps.db, kingdomId, body.ids, now()) };
  });

  /** My private conversations. Only the two sides of a message can ever read it. */
  app.get('/rooms/:roomId/messages', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    return { messages: await listThreads(deps.db, kingdomId) };
  });

  /** One conversation, newest page first; `?before=<id>` loads older messages. */
  app.get('/rooms/:roomId/messages/:kingdomId', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    const raw = (req.query as Record<string, unknown>)['before'];
    const before = raw === undefined ? undefined : Number(raw);
    if (before !== undefined && !(Number.isSafeInteger(before) && before > 0))
      throw new ApiError(400, 'bad_request');
    return { page: await listMessages(deps.db, kingdomId, param(req, 'kingdomId'), before) };
  });

  app.post('/rooms/:roomId/messages/:kingdomId', async (req) => {
    const user = await requireUser(req);
    if (!messageLimit(user.id)) throw new ApiError(429, 'rate_limited');
    const at = now();
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), at);
    const body = SendMessageCommand.parse(req.body);
    return { message: await sendMessage(deps.db, kingdomId, param(req, 'kingdomId'), body, at) };
  });

  app.post('/rooms/:roomId/messages/:kingdomId/read', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    const { upTo } = ReadMessagesCommand.parse(req.body);
    return { messages: await markMessagesRead(deps.db, kingdomId, param(req, 'kingdomId'), upTo, now()) };
  });

  /** The room's daily journals, newest first. */
  app.get('/rooms/:roomId/journals', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'));
    const seasonId = await seasonOfKingdom(deps.db, kingdomId);
    await deps.db.transaction((tx) => ensureJournalScheduled(tx, seasonId, now()));
    await processDueEvents(deps.db, now(), { seasonId });
    return { journals: await listJournals(deps.db, seasonId, appUrl), serverNow: now() };
  });

  /** Combat V6 preview: win rate of my formation over a few throwaway seeds. Read-only; rate-limited per player. */
  app.post('/rooms/:roomId/preview-v6', async (req) => {
    const user = await requireUser(req);
    const kingdomId = await roomKingdom(deps.db, user.id, param(req, 'roomId'), now());
    const b = (req.body ?? {}) as Partial<PreviewV6Request>;
    if (!b.mine || !b.against) throw new ApiError(400, 'bad_request');
    if (!previewV6Limit(user.id)) throw new ApiError(429, 'rate_limited');
    const [k] = await deps.db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
      kingdomId,
    ]);
    if (!k) throw new ApiError(404, 'not_found');
    return {
      preview: await previewV6(deps.db, kingdomId, k.season_id, b as PreviewV6Request, seed()),
    };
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

  return app;
}
