/**
 * A running season's home screen: the world map (Phaser), the HUD bar (five resources), the season chip, two map
 * seals (far/close zoom, back to your rooms) and the region card sheet. All of it is Phaser; React only stacks the
 * canvases and sends the build commands.
 *
 * The open card is one history step above the map, so the phone's back gesture (or Escape) closes the card
 * first; on the map itself, back keeps the rooms navigation from step 2.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  truceAt,
  seasonDayInfo,
  decreeMultiplier,
  seasonDayEndsAt,
  shieldRemaining,
  timedActive,
  maxBatch,
  warTrainFactor,
  unitUnlocked,
  type BattleReplayView,
  type DailyDecree,
  type InboxView,
  formatGroupJournal,
  type FormationTemplateViewRanks,
  cleanCountsV6,
  FORMATION_V6,
  ambushClosedOn,
  lineWithout,
  scoutSaw,
  v6BattleTerrain,
  type MapArmyView,
  type MapWarningView,
  type SimSideId,
  type StartMarchCommand,
  type AttackArmyCommand,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MarketResource,
  type MarketSide,
  type MarketView,
  STOCK_RESOURCE_NAMES,
  type BookOfKingsView,
  type CastlePower,
  type PushLevel,
  type SeasonMapView,
  type SimCounts,
  type SimUnit,
  type V6Unit,
  V6_UNIT_NAMES,
  type TrainingEntryView,
  SLOT_BUILDING_DEFS,
  DEFAULT_MARCH_KIT,
  type RegionKit,
  AID,
  BATTLE_KIT,
  ERA_RULES,
  fixedHoursMs,
  assault,
  den,
  type AssaultView,
} from '@mamalik/shared';
import { api, ApiRequestError, getPlaytestClock, shareUrl, type JournalEntry } from '../api.ts';
import { shareOrCopy } from '../share/text.ts';
import { PLAYTEST_CLIENT } from '../playtest.ts';
import { arDigits } from '../digits.ts';
import { isCombatV6, rosterUnits } from '../rules.ts';
import { errorMessage } from '../format.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { dropPooled, PanelCanvas, warmPanelPool } from '../ui/panel/PanelCanvas.tsx';
import { sleepGame, wakeGame } from '../ui/gameLife.ts';
import { play } from '../ui/sound.ts';
import type { SfxName } from '../ui/gameArt.ts';
import { detectNewIds, toastSfx } from './seasonSfx.ts';
import { audioRows, useAudioPreferences } from '../ui/panel/shared.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import { hudBlock, setSeasonTimersPaused, stockSheet } from './buildUi.ts';
import { gameNow, realDelay, syncGameClock } from './gameClock.ts';
import type { BuildTarget, RingOption } from './buildRing.ts';
import { durationText, entryName, slotAction } from './economyView.ts';
import { CASTLE_POWER_TEXT, landmarkCard } from './landmarkCard.ts';
import { regionCardModel, warmRegionCard, type BuildUi, type OwnRegionTabsUi } from './regionCard.ts';
import { demolishKey, type RegionTab } from './regionBuildCard.ts';
import { bottomNavBlock, type BottomNavTab } from './bottomNav.ts';
import { myArmiesSheet } from './myArmiesCard.ts';
import {
  computeExpeditionCharges,
  eraOfSeason,
  eraOpenings,
  type EraOpening,
  RUIN_DETACHMENT,
  RUIN_LEVELS,
  autoFormationRanks,
  type RanksFormationSquad,
  type ExpeditionCommand,
  type RuinPuzzleDef,
} from '@mamalik/shared';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import { ruinsSheet, ruinPlan } from './ruinsCard.ts';
import { AssaultGame } from '../assault/AssaultGame.tsx';
import { denResult, denSheet } from './denCard.ts';
import { assaultSheet } from '../assault/assaultSheet.ts';
import { useAssault } from '../assault/useAssault.ts';
import { BeastEvent, beastCovers, type BeastPhase } from '../beast/BeastEvent.tsx';
import { beastRow } from '../beast/beastSheet.ts';
import { beastNew, beastSeen, markBeastSeen, omenShown } from '../beast/beastState.ts';
import type { HomeUiState } from './mapHomeUi.ts';
import { buildableRegions, freeBuilders, tourPager, tourStep } from './buildTour.ts';
import { bundlesText, marketSheet } from './marketCard.ts';
import { advisorPillBlock, computeNextAction } from './nextAction.ts';
import {
  guideBubble,
  introSheet,
  marchHint,
  pactHint,
  regionHint,
  replayGuideRow,
  resultSheet,
  tipBubble,
  tipHint,
  withHint,
} from '../guide/guidePanels.ts';
import { guideBookRow, guideBookSheet, type BookPage } from '../guide/guideBook.ts';
import { beforeWar, computeGuideStep, startLands, type GuideStep } from '../guide/guideSteps.ts';
import {
  forSeason,
  guideResult,
  resultSeen,
  startGuide,
  useGuide,
  type GuideState,
} from '../guide/guideState.ts';
import { nextTip, pactChoice, type Tip, type TipId } from '../guide/tips.ts';
import { TrainingBattle } from '../guide/TrainingBattle.tsx';
import { kingdomPolitics, pactSheet, scoutBlocks, shieldSheet, type PactKind } from './politicsCard.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { agreementDetail, agreementSheet, agreementTitle, type AgreementEditor } from './agreementCard.ts';
import {
  aidCallText,
  aidCalls,
  aidRow,
  aidSheet,
  aidStatus,
  attackPartners,
  canAskForArmy,
  defensivePartners,
  type AidDraft,
  type AidUi,
} from './aidCard.ts';
import type { TrainUi } from './trainCard.ts';
import { UNIT_PLURAL, barracksLevel, countTotal, foodWarning } from './trainView.ts';
import { SeasonMapScene } from './SeasonMapScene.ts';
import { boardReport, latestReport } from './scoutText.ts';
import { FormationEditorV6, type AttackSourceV6 } from '../formation/FormationEditorV6.tsx';
import { levelsState, refreshLevels, subscribeLevels } from '../formation/levelsV6.ts';
import { v6api } from '../formation/v6api.ts';
import { upgradeSheetV6 } from './upgradeCardV6.ts';
import { BARRACKS_MAX, fitCounts, regionRoom } from './trainV6.ts';
import {
  ambushText,
  armySheet,
  goldInStock,
  marchBlocker,
  marchSheet,
  warningBanner,
  warningSheet,
  type MarchDraft,
} from './marchCard.ts';
import { mergeSheet, movePanel, moveTroopsSheet, renameSheet, roomLine, splitSheet } from './armyCard.ts';
import {
  halfSplit,
  mergePartners,
  moveTargets,
  movePreview,
  regionMovePreview,
  regionMoveTargets,
  redirectTargets,
  type ArmyRingId,
} from './armyView.ts';
import { seasonClock } from './seasonClock.ts';
import { inboxSheet, inboxStack } from './inboxCard.ts';
import { currentPushState, disablePush, enablePush, type PushState } from '../push.ts';
import { PUSH_PROMPT_KEY, pushIsOff, pushRow, pushSheet, shouldPromptPush } from './pushView.ts';
import {
  buildAway,
  readSnapshot,
  snapshotOf,
  writeSnapshot,
  type AwayRow,
  type AwaySummary,
} from './awayView.ts';
import { heldBack, landChanges, readOwners, writeOwners } from './landChanges.ts';
import {
  eraBlocks,
  eraSheet,
  eraSoonText,
  markOpeningsSeen,
  nextOpening,
  unseenOpenings,
} from './eraCard.ts';
import { awaySheet } from './awayCard.ts';
import { patchNotesRow, patchNotesSheet } from '../updates/patchNotesSheet.ts';
import { bellBadge } from './inboxView.ts';
import { journalSheet } from './journalCard.ts';
import { diwanSheet, type DiwanRow } from './diwanCard.ts';
import { bookOfKingsSheet } from './bookOfKings.ts';
import { SeasonFinalCard } from './SeasonFinalCard.tsx';
import {
  activeWarnings,
  arrivalText,
  attackOption,
  availableAttackRegions,
  goalsFor,
  leavesEmpty,
  marchTargets,
  safeSend,
  withMapDefaults,
} from './marchView.ts';
import { SeasonNav, type OverlayId } from './seasonNav.ts';
import { chatSheet, messagesSheet } from './messagesCard.ts';
import { useMessages } from './useMessages.ts';
import { COLOR_FACTION } from './siteArt.ts';
import {
  decreeNoteBlock,
  decreeUnseen,
  markDecreeSeen,
  seasonInfoSheet,
  seasonChipText,
  seasonMenuSubtitle,
} from './seasonInfo.ts';

/** How long today's decree card stays under the HUD before it folds away by itself. */
const DECREE_NOTE_MS = 7000;
const HIDDEN_FLOAT_STYLE: CSSProperties = { visibility: 'hidden', pointerEvents: 'none' };
const EMPTY_PANEL_MODEL: PanelModel = { blocks: [] };

const safeStorage = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

/** One army order being set up (v2.1): a move waits for a region tap, the others are small sheets. */
type ArmyOrder =
  | { kind: 'moveTroops'; fromId: string; toId: string | null; counts: SimCounts }
  | { kind: 'redirectReturn'; armyId: string; toId: string | null }
  | { kind: 'move'; armyId: string; to: string | null }
  | { kind: 'split'; armyId: string; counts: SimCounts }
  | { kind: 'merge'; armyId: string; picked: string | null }
  | { kind: 'rename'; armyId: string; name: string };

type RegionPicker = 'transfer' | 'attack-source' | 'attack-target' | 'redirect' | 'redirect-attack';

const TOAST_MS = 2500;
type Toast = NonNullable<PanelModel['toast']>;

/** The phone's own bars, in px: the panels take them from CSS, the map scene draws on a canvas and has to ask. */
function safeInset(side: 'top' | 'bottom'): number {
  const el = document.querySelector(side === 'top' ? '.season-hud-host' : '.season-bottom-nav-host');
  if (!el) return 0;
  const css = getComputedStyle(el);
  return Number.parseFloat(side === 'top' ? css.top : css.paddingBottom) || 0;
}

const roleIn = (b: BattleReplayView, me: string | undefined) =>
  b.attacker.name === me ? 'attacker' : b.defender.name === me ? 'defender' : null;

export function SeasonMapScreen({
  map: rawMap,
  roomId,
  roomName,
  isOwner,
  onLobby,
  onHome,
}: {
  map: SeasonMapView;
  roomId: string;
  roomName: string;
  isOwner: boolean;
  onLobby: () => void;
  onHome: () => void;
}) {
  // An older or partial payload gets empty armies and warnings instead of crashing the map.
  const initialMap = useMemo(() => withMapDefaults(rawMap), [rawMap]);
  const scene = useRef<SeasonMapScene | null>(null);
  const [map, setMap] = useState(initialMap);
  const [selected, setSelected] = useState<string | null>(null);
  const [castlePick, setCastlePick] = useState<CastlePower | null>(null);
  const [regionTab, setRegionTab] = useState<RegionTab>('build');
  const [expandedSlot, setExpandedSlot] = useState<number | null>(null);
  const [armiesOpen, setArmiesOpen] = useState(false);
  /** The regions the "ابني" button walks through, kept as they were when it was pressed. */
  const [buildTour, setBuildTour] = useState<readonly string[] | null>(null);
  const [dismissedAdvice, setDismissedAdvice] = useState<Set<string>>(() => new Set());
  const [cardJump, setCardJump] = useState<{ id: string; n: number } | undefined>(undefined);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState<SimUnit | null>(null);
  const [count, setCount] = useState(5);
  /** Combat V6: the type picked in the training tab, the upgrade sheet, and the shared levels source. */
  const [unitV6, setUnitV6] = useState<V6Unit>('shieldbearer');
  const [upgradesOpen, setUpgradesOpen] = useState(false);
  const [levelsV6, setLevelsV6] = useState(levelsState);
  /** One army order being set up on the map (v2.1): move (pick a region), split, merge or rename. */
  const [armyOrder, setArmyOrder] = useState<ArmyOrder | null>(null);
  const [regionPicker, setRegionPicker] = useState<RegionPicker | null>(null);
  const [redirectPreview, setRedirectPreview] = useState<{ arrivesAt: number } | null>(null);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // The "خلص" chip under the HUD lives TOAST_MS, like the toasts. Its timer is a ref, not an effect cleanup:
  // the reload right after a completion changes `economy`, which used to cancel the timer and leave the chip up.
  const doneTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(doneTimer.current), []);
  const [now, setNow] = useState(() => gameNow());
  const syncNowIfStale = useCallback(() => {
    const g = gameNow();
    setNow((cur) => (g - cur > 2000 ? g : cur));
  }, []);
  const [deadlineRetry, setDeadlineRetry] = useState(0);
  const [stockOpen, setStockOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [ruinsOpen, setRuinsOpen] = useState(false);
  const [ruinEditor, setRuinEditor] = useState<RuinPuzzleDef | null>(null);
  const [puzzle, setPuzzle] = useState<RuinPuzzleDef | null>(null);
  const [ruinDraft, setRuinDraft] = useState<readonly RanksFormationSquad[]>(() =>
    autoFormationRanks(RUIN_DETACHMENT, 'plain'),
  );
  const expedition = map.expedition;
  const chargeState = expedition
    ? computeExpeditionCharges(expedition.charges, expedition.updatedAtMs, gameNow())
    : null;
  const hasRuins = map.season.ruins !== false;
  const [market, setMarket] = useState<MarketView | null>(null);
  const [marketQty, setMarketQty] = useState(1);
  const [arenaOpen, setArenaOpen] = useState(false);
  // New-player guide: what this device remembers, scoped to the season being played.
  const [guideStored, setGuide] = useGuide();
  const guide = useMemo(() => forSeason(guideStored, map.season.id), [guideStored, map.season.id]);
  const guideRef = useRef(guide);
  guideRef.current = guide;
  const markGuide = useCallback(
    (patch: Partial<GuideState>) => setGuide({ ...guideRef.current, ...patch }),
    [setGuide],
  );
  const [askGuideOff, setAskGuideOff] = useState(false);
  const [replayGuide, setReplayGuide] = useState(false);
  /** The first battle's report, open over the map. */
  const [resultOpen, setResultOpen] = useState(false);
  /** "دليل اللعبة": closed, its list of pages, or one page. */
  const [guideBook, setGuideBook] = useState<BookPage | 'list' | null>(null);
  /** One tip a visit: which one it is, and whether this visit's turn is over. */
  const [visitTip, setVisitTip] = useState<TipId | null>(null);
  const [tipSpent, setTipSpent] = useState(false);
  /** The tip the player followed: its sheet lights the button it talked about. */
  const [tipFollowed, setTipFollowed] = useState<Tip | null>(null);
  /** The land the guide points at; the map scene boots after the first render and picks it up then. */
  const guideRegionRef = useRef<string | null>(null);
  const [formationFor, setFormationFor] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const audio = useAudioPreferences();
  const [shieldOpen, setShieldOpen] = useState(false);
  const [agreementPeer, setAgreementPeer] = useState<string | null>(null);
  const [agreementEditor, setAgreementEditor] = useState<AgreementEditor | null>(null);
  const [aidDraft, setAidDraft] = useState<AidDraft | null>(null);
  const [aidConfirm, setAidConfirm] = useState<string | null>(null);
  const [pactKind, setPactKind] = useState<PactKind>('nonAggression');
  const [pactRegionId, setPactRegionId] = useState<string | null>(null);
  const [decreeOpen, setDecreeOpen] = useState(false);
  // Today's decree, announced once per game day under the HUD (the full info is in the menu's "الموسم" row).
  const [decreeNote, setDecreeNote] = useState<DailyDecree | null>(null);
  const decreeNoteTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(decreeNoteTimer.current), []);
  const dismissDecreeNote = useCallback(() => {
    window.clearTimeout(decreeNoteTimer.current);
    setDecreeNote(null);
  }, []);
  const [politicsBusy, setPoliticsBusy] = useState(false);
  const politicsPending = useRef(false);
  // Batch 1: push notifications and the away card.
  const [pushState, setPushState] = useState<PushState | null>(null);
  const pushStateRef = useRef<PushState | null>(null);
  pushStateRef.current = pushState;
  const [pushMode, setPushMode] = useState<'prompt' | 'menu' | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushLevel, setPushLevel] = useState<PushLevel | null>(null);
  const [eraCard, setEraCard] = useState<readonly EraOpening[] | null>(null);
  /** The away card had its turn (shown, or nothing to show): the era card may follow it. */
  const [awaySettled, setAwaySettled] = useState(false);
  const [away, setAway] = useState<AwaySummary | null>(null);
  const awayChecked = useRef(false);
  const mapForSnap = useRef(map);
  mapForSnap.current = map;
  /** The open formation editor's answer to the back gesture (false = unsaved, it asks first). */
  const editorBack = useRef<(() => boolean) | null>(null);
  const toastId = useRef(0);
  // One toast at a time, each about 2.5 s; the rest wait in line (never stacked, never left behind).
  const toastQueue = useRef<Toast[]>([]);
  const toastShowing = useRef(false);
  const pump = useRef<() => void>(() => undefined);
  pump.current = () => {
    if (toastShowing.current) return;
    const next = toastQueue.current.shift();
    if (!next) return;
    toastShowing.current = true;
    setToast(next);
    window.setTimeout(() => {
      setToast(null);
      toastShowing.current = false;
      pump.current();
    }, TOAST_MS);
  };
  const say = useCallback((text: string, kind: Toast['kind'] = 'info', sfx?: SfxName | false) => {
    const cue = toastSfx(kind, sfx);
    if (cue) play(cue);
    if (toastQueue.current.some((t) => t.text === text)) return;
    toastId.current += 1;
    toastQueue.current.push({ id: toastId.current, text, kind });
    pump.current();
  }, []);
  const showDone = useCallback(
    (text: string) => {
      setDone(text);
      say(text, 'good');
      window.clearTimeout(doneTimer.current);
      doneTimer.current = window.setTimeout(() => setDone(null), TOAST_MS);
    },
    [say],
  );

  // ---------------------------------------------------------------- step 9: marches, armies, results
  const fetchedAt = useRef(gameNow());
  const [march, setMarch] = useState<MarchDraft | null>(null);
  const [previewRevision, reloadPreview] = useState(0);
  const marchRef = useRef<MarchDraft | null>(null);
  marchRef.current = march;
  /** Drop the march on screen (no history move): the popstate of a back gesture lands here. */
  const quitMarch = useRef<() => void>(() => undefined);
  quitMarch.current = () => {
    marchRef.current = null;
    setMarch(null);
    setAttackEdit(null);
    scene.current?.setTargets(null);
  };
  const [templates, setTemplates] = useState<FormationTemplateViewRanks[]>([]);
  const [armyIds, setArmyIds] = useState<string[] | null>(null);
  const [warningId, setWarningId] = useState<string | null>(null);
  const [confirmRecall, setConfirmRecall] = useState<string | null>(null);
  const [attackEdit, setAttackEdit] = useState<{ armyId: string | null } | null>(null);
  const [replay, setReplay] = useState<{
    battle: BattleReplayView;
    viewer: SimSideId | null;
    /** Opened from the inbox's "ليه؟": start on the why card. */
    why?: boolean;
  } | null>(null);
  // Step 10: the results inbox (sticky battle cards + the bell's sheet) and the journal.
  const [inbox, setInbox] = useState<InboxView | null>(null);
  const [inboxLoaded, setInboxLoaded] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [diwanOpen, setDiwanOpen] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  /** The open conversation came from the list, so closing it goes back there. */
  const chatFromList = useRef(false);
  const kingdomName = (id: string) => mapRef.current.kingdoms.find((k) => k.id === id)?.name ?? 'المملكة';
  const messages = useMessages(
    roomId,
    (ids) => {
      const id = ids[0];
      if (id) say(ids.length > 1 ? 'وصلتك رسايل جديدة' : `رسالة جديدة من ${kingdomName(id)}`, 'info', false);
    },
    (text) => say(text, 'bad'),
  );
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [beastPhase, setBeastPhase] = useState<BeastPhase | null>(null);
  /** The last stage of the scorpion event shown on this device. */
  const [beastTold, setBeastTold] = useState(() => beastSeen(safeStorage()));
  // The Book of Kings opens inside the Diwan sheet (same nav entry), so back returns to the Diwan.
  const [book, setBook] = useState<{ view: BookOfKingsView | null; error: string | null } | null>(null);
  const openBook = () => {
    setBook({ view: null, error: null });
    void api
      .bookOfKings(roomId)
      .then(({ book: view }) => setBook({ view, error: null }))
      .catch((err: unknown) => setBook({ view: null, error: errorMessage(err) }));
  };
  const [journals, setJournals] = useState<JournalEntry[] | null>(null);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [journalUnfolded, setJournalUnfolded] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<{ id: string; ok: boolean; shared?: boolean } | null>(null);
  /** Cards already announced with a toast in this visit; the first load only fills the stack. */
  const announced = useRef<Set<string> | null>(null);
  const openJournal = useRef<() => void>(() => undefined);
  const openChat = useRef<(kingdomId: string) => void>(() => undefined);

  /** Unseen results from the server. A card that shows up after the first load also gets a short toast. */
  const checkInbox = useCallback(async () => {
    const { inbox: fresh } = await api.roomInbox(roomId);
    setInbox(fresh);
    setInboxLoaded(true);
    const { next, added } = detectNewIds(
      announced.current,
      fresh.items.map((i) => i.id),
    );
    announced.current = next;
    if (!added.length) return;
    const addedSet = new Set(added);
    const newBattles = fresh.items.filter((i) => i.kind === 'battle' && addedSet.has(i.id));
    if (newBattles.length) play('arrival');
    for (const i of newBattles)
      if (i.kind === 'battle') say(`معركة خلصت في ${i.data.regionName}`, i.data.won ? 'good' : 'bad', false);
  }, [roomId, say]);

  /** Incoming attack warnings already seen this visit; a newly spotted march plays the arrival alert. */
  const seenWarnings = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = activeWarnings(map, gameNow()).map((w) => w.armyId);
    const { next, added } = detectNewIds(seenWarnings.current, ids);
    seenWarnings.current = next;
    if (added.length) play('arrival');
  }, [map]);

  /** Reload the map (levels, rates, queue, armies) and re-anchor the game clock. */
  const reload = useCallback(
    () =>
      api.roomMap(roomId).then(({ map: fresh, serverNow }) => {
        syncGameClock(serverNow);
        fetchedAt.current = serverNow;
        setNow(serverNow);
        setMap(withMapDefaults(fresh));
        void checkInbox().catch(() => undefined);
      }),
    [roomId, checkInbox],
  );

  async function runPolitics(
    command: () => Promise<unknown>,
    message: string,
    done?: () => void,
    sfx?: SfxName,
  ) {
    if (politicsPending.current) return;
    politicsPending.current = true;
    setPoliticsBusy(true);
    try {
      await command();
      if (sfx) play(sfx);
      done?.();
      say(message, 'good');
      await reload();
    } catch (err) {
      say(errorMessage(err), 'bad');
    } finally {
      politicsPending.current = false;
      setPoliticsBusy(false);
    }
  }

  async function sendExpedition(action: ExpeditionCommand['action']) {
    if (!expedition || politicsPending.current) return;
    politicsPending.current = true;
    setPoliticsBusy(true);
    try {
      const { battleId } = await api.expedition(roomId, { revision: expedition.revision, action });
      if (battleId) {
        setPuzzle(null);
        openReplay(battleId, 'attacker');
      } else say('اتحفظ التجهيز', 'good');
    } catch (err) {
      say(errorMessage(err), 'bad');
    } finally {
      await reload().catch(() => undefined);
      politicsPending.current = false;
      setPoliticsBusy(false);
    }
  }

  /** Set on every render below, where the map and the navigation are known. */
  const assaultRef = useRef<{
    open: (assaultId: string) => void;
    watch: (battle: BattleReplayView, role: 'attacker' | 'defender' | null) => void;
    defend: (regionId: string) => void;
    practise: (army: assault.Army) => void;
  } | null>(null);
  const openReplay = useCallback(
    (battleId: string, viewer?: SimSideId, why = false) => {
      api
        .replay(battleId)
        .then(({ battle }) => {
          const me = initialMap.kingdoms.find((k) => k.id === initialMap.myKingdomId)?.name;
          if (assault.isAssaultLog(battle.log)) return assaultRef.current?.watch(battle, roleIn(battle, me));
          setReplay({
            battle,
            viewer:
              viewer ??
              (battle.attacker.name === me ? 'attacker' : battle.defender.name === me ? 'defender' : null),
            why,
          });
          navRef.current?.open('replay');
        })
        .catch((err) => say(errorMessage(err), 'bad'));
    },
    [initialMap, say],
  );

  const openSharedReplay = useCallback(
    (token: string) => {
      api
        .sharedReplay(token)
        .then(({ battle }) => {
          const me = initialMap.kingdoms.find((k) => k.id === initialMap.myKingdomId)?.name;
          if (assault.isAssaultLog(battle.log)) return assaultRef.current?.watch(battle, roleIn(battle, me));
          setReplay({
            battle,
            viewer:
              battle.attacker.name === me ? 'attacker' : battle.defender.name === me ? 'defender' : null,
          });
          navRef.current?.open('replay');
        })
        .catch((err) => say(errorMessage(err), 'bad'));
    },
    [initialMap, say],
  );

  // A push opens "/?battle=<id>": play that replay once, then drop the parameter.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const id = params.get('battle');
    if (id) {
      params.delete('battle');
      const q = params.toString();
      history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
      openReplay(id);
    }
    if (params.get('journal')) {
      params.delete('journal');
      const q = params.toString();
      history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
      openJournal.current();
    }
    // An army that arrived opens "/?assault=<id>".
    const waits = params.get('assault');
    if (waits) {
      params.delete('assault');
      const q = params.toString();
      history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
      assaultRef.current?.open(waits);
    }
    // A message push opens "/?chat=<kingdom>".
    const chatWith = params.get('chat');
    if (chatWith) {
      params.delete('chat');
      const q = params.toString();
      history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
      if (mapRef.current.kingdoms.some((k) => k.id === chatWith)) openChat.current(chatWith);
    }
    void checkInbox().catch(() => undefined);
  }, [openReplay, checkInbox]);

  // The playtest clock runs faster than the wall clock (and can pause): follow its speed.
  useEffect(() => {
    if (!PLAYTEST_CLIENT) return;
    const pull = () =>
      void getPlaytestClock()
        .then((c) => {
          syncGameClock(c.gameNow, { speed: c.speed, paused: c.paused });
          setNow(c.gameNow);
        })
        .catch(() => undefined);
    pull();
    const t = window.setInterval(pull, 20_000);
    return () => window.clearInterval(t);
  }, []);

  const drop = useCallback(() => {
    setSelected(null);
    setBuildTour(null);
    setExpandedSlot(null);
    setConfirmCancel(null);
    setUnit(null);
    scene.current?.clearSelection();
  }, []);
  // One navigation stack for every overlay on the map (seasonNav.ts): the back gesture closes the top one,
  // and nothing ever goes back further than it pushed.
  const backHandlers = useRef<(id: OverlayId) => boolean>(() => true);
  const navRef = useRef<SeasonNav | null>(null);
  navRef.current ??= new SeasonNav(window.history, (id) => backHandlers.current(id));
  const nav = navRef.current;
  const dropWarning = useCallback(() => {
    setWarningId(null);
    scene.current?.clearWarningFocus();
  }, []);
  const close = useCallback(() => {
    drop();
    nav.close('card');
  }, [drop, nav]);
  const open = useCallback(
    (id: string | null, opts?: 'train' | { tab?: RegionTab; slot?: number }) => {
      if (id === null) {
        close();
        return;
      }
      const resolved = typeof opts === 'string' ? { tab: opts } : (opts ?? {});
      const r = mapRef.current.regions.find((x) => x.id === id);
      const bl = r ? barracksLevel(r) : 0;
      const defaultUnit = rosterUnits().find((cand) => unitUnlocked(cand, Math.max(1, bl))) ?? 'levy';
      nav.open('card');
      scene.current?.closeRing();
      setConfirmCancel(null);
      setRegionTab(resolved.tab ?? 'build');
      setExpandedSlot(resolved.slot ?? null);
      setUnit(defaultUnit);
      setToast(null);
      setCardJump(resolved.tab === 'train' ? { id: 'train', n: Date.now() } : undefined);
      setBuildTour(null);
      syncNowIfStale();
      setSelected(id);
    },
    [close, nav, syncNowIfStale],
  );
  /** One stop of the build tour: fly there, open its build tab, keep the pager. */
  const openTourStop = useCallback(
    (ids: readonly string[], id: string) => {
      scene.current?.focusRegion(id);
      open(id, { tab: 'build' });
      setBuildTour(ids);
    },
    [open],
  );
  const homeTap = useRef({ build: () => {}, season: () => {} });
  /** What the map scene needs the moment it exists: the effects below run before the canvas is ready. */
  const homeUiRef = useRef<HomeUiState | null>(null);
  const dockOffsetRef = useRef(74);
  const openRef = useRef(open);
  openRef.current = open;
  const clearRegionPicker = () => {
    setRegionPicker(null);
    scene.current?.setTargets(null);
    scene.current?.clearSelection();
  };
  const closeRegionPicker = (then?: () => void) => {
    clearRegionPicker();
    nav.close('regionpicker', then);
  };
  const openRegionPicker = (picker: RegionPicker) => {
    if (busy || nav.isOpen('regionpicker')) return;
    setRegionPicker(picker);
    nav.open('regionpicker');
  };
  const select = useRef(open);
  select.current = (id: string | null) => {
    const order = armyOrderRef.current;
    const m = marchRef.current;
    const currentMap = mapRef.current;
    if (regionPicker) {
      scene.current?.clearSelection();
      if (!id) return;
      if (regionPicker === 'redirect' || regionPicker === 'redirect-attack') {
        const armyId = order?.kind === 'redirectReturn' ? order.armyId : m?.armyId;
        const army = currentMap.armies.find((a) => a.id === armyId);
        if (!army || !redirectTargets(currentMap, army, regionPicker === 'redirect-attack').includes(id))
          return say('اختار إقليم منوّر بالدهبي', 'bad');
        const owned = currentMap.regions.some((r) => r.id === id && r.ownerId === currentMap.myKingdomId);
        if (order?.kind === 'redirectReturn' && owned) {
          if (order.toId !== id) {
            setRedirectPreview(null);
            setRedirectError(null);
            setArmyOrder({ ...order, toId: id });
          }
        } else if (order?.kind === 'redirectReturn') {
          closeRegionPicker(() => {
            setArmyOrder(null);
            beginMarch(
              { ...draftFor(army.from, id), armyId: army.id, counts: army.units ?? {}, redirect: true },
              'armyorder',
            );
          });
          return;
        } else if (m && m.target !== id) {
          setMarch(withAttackTarget(m, id));
        }
      } else if (regionPicker === 'transfer' && order?.kind === 'moveTroops') {
        if (!regionMoveTargets(currentMap, order.fromId).includes(id))
          return say('اختار إقليم منوّر بالدهبي', 'bad');
        const { room } = regionRoom(currentMap, id);
        // A full region still opens the sheet: the picker's own panel would cover the reason here.
        const counts = room > 0 ? fitCounts(order.counts, room) : order.counts;
        if (room <= 0) say(roomLine(currentMap, id), 'bad');
        else if (countTotal(counts) < countTotal(order.counts))
          say(`المكان الفاضي يكفي ${arDigits(room)}، فظبطنا العدد عليه.`);
        setArmyOrder({ ...order, toId: id, counts });
      } else if (regionPicker === 'attack-source' && m?.target) {
        const source = availableAttackRegions(currentMap, m.target).find((region) => region.id === id);
        if (!source) return say('اختار إقليم منوّر بالدهبي', 'bad');
        if (m.from !== id || m.armyId) {
          const counts: SimCounts = {};
          for (const unit of rosterUnits()) {
            const count = Math.min(m.counts[unit] ?? 0, source.garrison?.[unit] ?? 0);
            if (count > 0) counts[unit] = count;
          }
          setMarch({
            ...draftFor(id, m.target),
            counts,
            goal: m.goal,
            raidAction: m.raidAction,
            burn: m.burn,
          });
        }
      } else if (regionPicker === 'attack-target' && m) {
        if (!marchTargets(currentMap, m.from).includes(id)) return say('اختار إقليم منوّر بالدهبي', 'bad');
        if (m.target !== id) setMarch(withAttackTarget(m, id));
      }
      closeRegionPicker();
      return;
    }
    if (order?.kind === 'move') {
      if (!id) return;
      const a = mapRef.current.armies.find((x) => x.id === order.armyId);
      if (!a || !moveTargets(mapRef.current, a).includes(id)) {
        say('الإقليم ده مش على طريق من أرضك', 'bad');
        return;
      }
      scene.current?.clearSelection();
      scene.current?.setPicked(id);
      setArmyOrder({ ...order, to: id });
      return;
    }
    if (order) return;
    if (m?.target) return;
    if (m && !m.target) {
      if (!id) return;
      scene.current?.clearSelection();
      if (!marchTargets(currentMap, m.from).includes(id)) {
        say('الأرض دي مش على طريق من أرضك هنا', 'bad');
        return;
      }
      scene.current?.setTargets(null);
      setMarch(withAttackTarget(m, id));
      return;
    }
    open(id);
  };
  const mapRef = useRef(map);
  mapRef.current = map;
  const armyOrderRef = useRef<ArmyOrder | null>(null);
  armyOrderRef.current = armyOrder;
  const armyTap = useRef<(ids: string[]) => void>(() => undefined);
  armyTap.current = (ids) => {
    if (marchRef.current || armyOrderRef.current) return;
    setConfirmRecall(null);
    setArmyIds(ids);
    nav.open('army');
  };

  useEffect(() => {
    const onPop = () => nav.landed();
    const onKey = (e: KeyboardEvent) => {
      // Escape works like the back gesture: the top overlay closes (the editor asks first).
      if (e.key !== 'Escape') return;
      const top = nav.top();
      if (top && top !== 'editor' && backHandlers.current(top)) nav.close(top);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [nav]);

  // Schedule boundary checks for season end & warning expiries instead of 5s state churn (countdowns tick inside Phaser).
  useEffect(() => {
    if (map.finalStandings) return;
    const delay = realDelay(map.season.endsAt - gameNow());
    if (delay <= 0) {
      void reload().catch(() => undefined);
      return;
    }
    const t = window.setTimeout(
      () => void reload().catch(() => undefined),
      Math.min(2_147_000_000, delay + 100),
    );
    return () => window.clearTimeout(t);
  }, [map.finalStandings, map.season.endsAt, reload]);

  useEffect(() => {
    const t0 = gameNow();
    const nextExp = map.warnings.reduce(
      (min, w) => (w.arrivesAt > t0 && w.arrivesAt < min ? w.arrivesAt : min),
      Infinity,
    );
    if (!Number.isFinite(nextExp)) return;
    const t = window.setTimeout(
      () => setNow(gameNow()),
      Math.min(2_147_000_000, realDelay(nextExp - t0) + 50),
    );
    return () => window.clearTimeout(t);
  }, [map.warnings, now]);

  // The map shows who is building where (a pawn hammering at the site).
  const economy = map.economy;
  useEffect(() => {
    const from = fetchedAt.current;
    const clock = map.season.clock ?? { speed: 1, truce: true };
    const { day, total } = seasonDayInfo(map.season, from);
    const dayBoundary =
      map.decree && day < total ? seasonDayEndsAt(clock, map.season.startsAt, day) : Infinity;
    const deadlines = [
      dayBoundary,
      ...(map.season.eraPlan ? eraOpenings(map.season.eraPlan).map((o) => o.at) : []),
      ...map.kingdoms.flatMap((k) => [k.shieldUntil ?? Infinity, k.betrayalUntil ?? Infinity]),
      ...(map.pacts ?? []).map((p) => p.endsAt),
      // Land that settles goes back to full output: its chip goes and its rates change.
      ...map.regions.map((r) => r.stabilizingUntil ?? Infinity),
      ...(map.aid ?? []).flatMap((aid) => [
        aid.arrivesAt ?? Infinity,
        aid.expiresAt ?? Infinity,
        aid.battleAt ?? Infinity,
      ]),
      ...(map.agreements ?? []).map((offer) =>
        offer.status === 'offered' ? offer.expiresAt : (offer.endsAt ?? Infinity),
      ),
    ];
    const next = Math.min(...deadlines.filter((at) => at > from));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(
      () => void reload().catch(() => undefined),
      Math.min(2_147_000_000, realDelay(next - gameNow()) + 100),
    );
    return () => window.clearTimeout(timer);
  }, [map.aid, map.agreements, map.decree, map.kingdoms, map.pacts, map.regions, map.season, reload]);
  useEffect(() => {
    scene.current?.setMap(map, fetchedAt.current);
  }, [map]);
  const warningActive = map.warnings.some((w) => w.armyId === warningId && w.arrivesAt > now);
  useEffect(() => {
    if (warningId && !warningActive) scene.current?.clearWarningFocus();
  }, [warningActive, warningId]);

  // When the next running order is due, reload the map (levels, rates, queue) and celebrate what finished.
  const queueRef = useRef<BuildQueueEntryView[]>(economy?.queue ?? []);
  useEffect(() => {
    const due = [
      ...(economy?.queue ?? []).filter((q) => q.status === 'in_progress'),
      ...(economy?.training ?? []).filter((t) => t.status === 'in_progress'),
    ].map((q) => q.completesAt ?? Infinity);
    const arrivals = (economy?.moves ?? []).map((m) => m.arrivesAt);
    // Armies: the end of each leg (the marker turns onto the next road), arrivals and returns, warnings.
    const t0 = gameNow();
    const roads = map.armies.flatMap((a) => [a.legEndsAt, a.arrivesAt ?? Infinity]);
    const attacks = map.warnings.map((w) => w.arrivesAt);
    const all = [...due, ...arrivals, ...[...roads, ...attacks].filter((t) => t > t0)].filter((t) =>
      Number.isFinite(t),
    );
    if (!all.length) return;
    const next = Math.min(...all);
    const t = window.setTimeout(
      () => {
        reload().catch(() => {
          // A missed refresh only delays the timer; retry on the next tick.
          setDeadlineRetry((n) => n + 1);
        });
      },
      Math.min(2_147_000_000, realDelay(next - gameNow()) + 800),
    );
    return () => window.clearTimeout(t);
  }, [economy, map.armies, map.warnings, reload, deadlineRetry]);
  useEffect(() => {
    const before = queueRef.current;
    const after = economy?.queue ?? [];
    queueRef.current = after;
    const finished = before.filter(
      (q) =>
        q.status === 'in_progress' &&
        (q.completesAt ?? Infinity) <= gameNow() &&
        !after.some((a) => a.id === q.id),
    );
    if (!finished.length) return;
    for (const q of finished) scene.current?.buildDone(q);
    const q = finished[0];
    if (!q) return;
    play('buildDone');
    const text = `خلص: ${entryName(q)} مستوى ${arDigits(q.targetLevel)}`;
    showDone(text);
  }, [economy, showDone]);

  // Affordability in an open region sheet follows the same live clock as the resource HUD.
  useEffect(() => {
    if (!selected) return;
    const tick = () => setNow(gameNow());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [selected]);

  // Mobile browsers suspend timers in the background; refresh authoritative stock on return.
  useEffect(() => {
    const resume = () => {
      if (!document.hidden) void reload().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [reload]);

  // Soldiers eat all the time and starvation happens on the server: while any soldier stands, look again each minute.
  // Armies march and warnings go out on the server: look again each minute while the map is open.
  useEffect(() => {
    const t = window.setInterval(() => void reload().catch(() => undefined), 60_000);
    return () => window.clearInterval(t);
  }, [reload]);

  // A training batch that vanished from the running list because it ended: say so under the HUD.
  const trainRef = useRef<TrainingEntryView[]>(economy?.training ?? []);
  useEffect(() => {
    const before = trainRef.current;
    const after = economy?.training ?? [];
    trainRef.current = after;
    const ended = before.find(
      (t) =>
        t.status === 'in_progress' &&
        (t.completesAt ?? Infinity) <= gameNow() &&
        !after.some((a) => a.id === t.id),
    );
    if (!ended) return;
    play('buildDone');
    const text = `خلص تدريب ${arDigits(ended.count)} ${UNIT_PLURAL[ended.unit]}`;
    scene.current?.trainDone(ended);
    showDone(text);
  }, [economy, showDone]);

  const run = useCallback(
    async (
      call: () => Promise<{ economy: KingdomEconomyView; serverNow: number }>,
      ok: (e: KingdomEconomyView) => string,
    ): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        const { economy: next, serverNow } = await call();
        syncGameClock(serverNow);
        setNow(serverNow);
        setMap((m) => ({ ...m, economy: next }));
        setConfirmCancel(null);
        say(ok(next), 'good');
        return true;
      } catch (err) {
        say(errorMessage(err), 'bad');
        // The server knows best: reload so the card shows what is true now.
        void reload().catch(() => undefined);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, reload, say],
  );

  // Combat V6: kingdom unit levels (training tab, upgrade sheet and formation editor read the same store).
  useEffect(() => {
    if (!isCombatV6()) return;
    const unsub = subscribeLevels(() => setLevelsV6(levelsState()));
    void refreshLevels(roomId).catch(() => undefined);
    return unsub;
  }, [roomId]);
  // When the running upgrade is due, ask the server again: every screen on the store updates.
  const upgradeDue = levelsV6.upgrade?.completesAt ?? null;
  useEffect(() => {
    if (upgradeDue === null) return;
    const t = window.setTimeout(
      () => void refreshLevels(roomId).catch(() => undefined),
      Math.min(2_147_000_000, Math.max(0, realDelay(upgradeDue - gameNow())) + 1500),
    );
    return () => window.clearTimeout(t);
  }, [roomId, upgradeDue]);
  const startUpgrade = (u: V6Unit) =>
    void run(
      () => v6api.upgrade(roomId, u),
      () => `بدأ تطوير ${V6_UNIT_NAMES[u].nameAr}`,
    ).then(() => {
      // Refresh either way: on a refusal the server knows best (another upgrade may already run).
      void refreshLevels(roomId).catch(() => undefined);
    });
  const openUpgrades = () => {
    setUpgradesOpen(true);
    nav.open('upgrades');
    void refreshLevels(roomId).catch(() => undefined);
  };
  const closeUpgrades = () => {
    setUpgradesOpen(false);
    nav.close('upgrades');
  };

  const started = (e: KingdomEconomyView, regionId: string, target: 'site' | 'slot', position: number) => {
    const q = e.queue.find((x) => x.regionId === regionId && x.target === target && x.position === position);
    if (!q) return 'اتحجز';
    return q.status === 'in_progress'
      ? `بدأ بنا ${entryName(q)}، ${durationText(q.durationMs)}`
      : `${entryName(q)} مستني في الطابور (${arDigits(q.queuePosition ?? 1)})`;
  };

  const openMarket = useCallback(() => {
    syncNowIfStale();
    setMarketOpen(true);
    setMarket(null);
    nav.open('market');
    api
      .market(roomId)
      .then(({ market: m, economy: e, serverNow }) => {
        syncGameClock(serverNow);
        setMarket(m);
        setMap((cur) => ({ ...cur, economy: e }));
      })
      .catch((err) => {
        say(errorMessage(err), 'bad');
        setMarketOpen(false);
        nav.close('market');
      });
  }, [nav, roomId, say, syncNowIfStale]);
  const closeMarket = () => {
    setMarketOpen(false);
    nav.close('market');
  };
  const tradeAtMarket = (resource: MarketResource, side: MarketSide, quantity: number, gold: number) => {
    let result: MarketView | null = null;
    void run(
      () =>
        api
          .marketTrade(roomId, { resource, side, quantity, ...(side === 'buy' ? { maxGold: gold } : {}) })
          .then((r) => {
            result = r.market;
            setMarket(r.market);
            return r;
          }),
      () => {
        const l = (result as MarketView | null)?.lines.find((x) => x.resource === resource);
        const what = `${bundlesText(quantity)} ${STOCK_RESOURCE_NAMES[resource]}`;
        return side === 'buy'
          ? `اشتريت ${what}. الرزمة الجاية بـ${arDigits(l?.buyPrice ?? 0)} دهب`
          : `بعت ${what}. الرزمة الجاية بتدّي ${arDigits(l?.sellPayout ?? 0)} دهب`;
      },
    ).then((ok) => {
      if (ok) play('coin');
      // Refused: another kingdom's conquest may have moved the price, so show the current one.
      else
        void api
          .market(roomId)
          .then((r) => setMarket(r.market))
          .catch(() => undefined);
    });
  };

  const armyAction = useRef<(id: ArmyRingId | 'rename', armyId: string) => void>(() => undefined);
  const orderTap = useRef<(t: BuildTarget, o: RingOption) => void>(() => undefined);
  const cancelBuildTap = useRef<(q: BuildQueueEntryView) => void>(() => undefined);
  const explainTap = useRef<(text: string) => void>(() => undefined);
  explainTap.current = (text) => say(text, 'bad');
  const spotlightTrainTap = useRef<(regionId: string) => void>(() => undefined);
  spotlightTrainTap.current = (id) => open(id, 'train');
  const spotlightFormationTap = useRef<(regionId: string) => void>(() => undefined);
  spotlightFormationTap.current = (id) => openEditor(id);
  const mapCoveredRef = useRef(!!initialMap.finalStandings);
  /** Nothing is open over the map: a land changing hands would be seen. */
  const mapClearRef = useRef(false);
  const [landShowing, setLandShowing] = useState(false);
  const beastTap = useRef<() => void>(() => undefined);
  const omen = map.finalStandings ? null : omenShown(map.beast, beastTold);
  const omenRef = useRef(omen);
  omenRef.current = omen;
  useEffect(() => {
    // Sanad raises it himself while he tells it.
    if (beastPhase !== 'telling') scene.current?.setOmen(omen);
  }, [omen, beastPhase]);
  const makeScene = useCallback(
    (host: HTMLDivElement, dpr: number) => {
      // Lands that changed hands since this device last showed the map start with their old owners.
      const kingdom = initialMap.finalStandings ? null : initialMap.myKingdomId;
      const seen = kingdom ? readOwners(safeStorage(), kingdom) : null;
      const waiting = seen ? landChanges(seen, initialMap) : [];
      const s = new SeasonMapScene(host, dpr, heldBack(initialMap, waiting), (id) => select.current(id));
      if (kingdom) {
        s.mayShow = () => mapClearRef.current;
        s.onShowing = setLandShowing;
        s.onOwners = (owners) => writeOwners(safeStorage(), kingdom, owners);
        s.setMap(initialMap, fetchedAt.current);
      }
      s.setOmen(omenRef.current);
      s.onOmen = () => beastTap.current();
      s.onArmy = (g) => armyTap.current(g.armies.map((a) => a.id));
      s.onArmyAction = (id, armyId) => armyAction.current(id, armyId);
      s.onOrder = (t, o) => orderTap.current(t, o);
      s.onCancelBuild = (q) => cancelBuildTap.current(q);
      s.onExplain = (text) => explainTap.current(text);
      s.onOpenRegion = (id, opts) => openRef.current(id, opts);
      s.onHomeUi = {
        onBuild: () => homeTap.current.build(),
        onWorld: () => scene.current?.toggleFar(),
        onSeason: () => homeTap.current.season(),
      };
      s.setGuideRegion(guideRegionRef.current);
      s.setDockBottomOffset(dockOffsetRef.current);
      if (homeUiRef.current) s.setHomeUi(homeUiRef.current);
      s.onSpotlightTrain = (id) => spotlightTrainTap.current(id);
      s.onSpotlightFormation = (id) => spotlightFormationTap.current(id);
      s.events?.once?.('create', () => {
        if (mapCoveredRef.current) {
          s.game?.events?.once?.('postrender', () => {
            if (mapCoveredRef.current) sleepGame(s.game);
          });
        }
      });
      return s;
    },
    [initialMap],
  );
  // One sheet game booted ahead (after the map has its turn), so the first card or menu opens at once. It draws
  // my capital's card once off screen (inert: nothing on it can be tapped), so that card, the art of my colour
  // and the texts most cards share are ready before the first tap.
  useEffect(() => {
    const t = window.setTimeout(() => {
      // The rooms pages are behind us: free their canvas before adding another.
      dropPooled('page');
      warmPanelPool('modal', warmRegionCard(mapRef.current, gameNow()));
    }, 2500);
    return () => window.clearTimeout(t);
  }, []);
  const { day, total: totalDays } = seasonDayInfo(map.season, gameNow());
  // First visit on a new game day: show the decree once and mark the day seen at once, so a reload or a
  // second visit that day stays quiet. The timer is a ref (not an effect cleanup): map reloads must not
  // cancel it and leave the card up.
  const todayDecree = map.decree ?? null;
  useEffect(() => {
    if (!decreeUnseen(safeStorage(), map.season.id, day, !!todayDecree)) return;
    markDecreeSeen(safeStorage(), map.season.id, day);
    setDecreeNote(todayDecree);
    window.clearTimeout(decreeNoteTimer.current);
    decreeNoteTimer.current = window.setTimeout(() => setDecreeNote(null), DECREE_NOTE_MS);
    // Keyed on the day and the decree's title, not the object: every map reload hands over a new object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.season.id, day, todayDecree?.title]);
  const mine = map.kingdoms.find((k) => k.id === map.myKingdomId);
  const build: (BuildUi & { now: number }) | undefined =
    economy && selected
      ? {
          economy,
          durationMultiplier: decreeMultiplier(map.decree, 'build'),
          now,
          faction: COLOR_FACTION[(mine?.color ?? 0) % COLOR_FACTION.length] ?? 'blue',
          busy,
        }
      : undefined;
  // Building happens on the map: the scene's ring menu reports an order or a confirmed cancel here.
  orderTap.current = (t, o) => {
    const a = o.action;
    if (!a) return;
    void run(
      () =>
        t.target === 'site'
          ? a.command === 'upgrade'
            ? api.upgradeBuild(roomId, { regionId: t.regionId, target: 'site', position: t.position })
            : api.buildSite(roomId, { regionId: t.regionId, position: t.position })
          : a.command === 'upgrade' || !a.building
            ? api.upgradeBuild(roomId, { regionId: t.regionId, target: 'slot', position: t.position })
            : api.buildSlot(roomId, { regionId: t.regionId, position: t.position, building: a.building }),
      (e) => started(e, t.regionId, t.target, t.position),
    ).then((ok) => {
      if (!ok) return;
      play('buildStart');
      scene.current?.paid(a.cost, t);
      maybePromptPush();
    });
  };
  cancelBuildTap.current = (q) =>
    void run(
      () => api.cancelRoomBuild(roomId, q.id),
      () =>
        q.status === 'in_progress'
          ? `اتلغى ${entryName(q)}، رجعلك نص التكلفة`
          : `اتلغى ${entryName(q)}، رجعلك كل اللي دفعته`,
    );
  const region = selected ? map.regions.find((r) => r.id === selected) : undefined;
  const level = region ? barracksLevel(region) : 0;
  const batchCap = isCombatV6() ? BARRACKS_MAX : maxBatch(level) || 1;
  const otherBarracksRegion = map.regions.find(
    (r) =>
      r.id !== selected &&
      r.ownerId === map.myKingdomId &&
      (r.slots ?? []).some((s) => s.building === 'barracks' && s.level >= 1),
  );
  const activeUnit =
    unit && unitUnlocked(unit, Math.max(1, level))
      ? unit
      : (rosterUnits().find((cand) => unitUnlocked(cand, Math.max(1, level))) ?? 'levy');
  const train: TrainUi | undefined =
    economy && selected && build
      ? {
          economy,
          durationMultiplier:
            decreeMultiplier(map.decree, 'train') *
            (map.season.warRules ? warTrainFactor(region?.economy?.supplied !== false) : 1),
          buildDurationMultiplier: decreeMultiplier(map.decree, 'build'),
          color: mine?.color ?? 0,
          faction: build.faction,
          now,
          busy,
          unit: activeUnit,
          count: Math.min(count, batchCap),
          confirmCancel,
          confirmBuildCancel: confirmCancel,
          onExplain: (text) => say(text, 'bad'),
          onFormation: () => openEditor(selected),
          ...(isCombatV6()
            ? {
                v6: {
                  season: map.season,
                  unit: unitV6,
                  count,
                  levels: levelsV6.levels,
                  upgrade: levelsV6.upgrade,
                  onPick: setUnitV6,
                  onCount: (n: number) => setCount(Math.max(1, Math.min(BARRACKS_MAX, n))),
                  onTrain: (u: V6Unit, n: number) => {
                    void run(
                      () => api.trainUnits(roomId, { regionId: selected, unit: u, count: n }),
                      () => `بدأ تدريب ${arDigits(n)} ${V6_UNIT_NAMES[u].pluralAr}`,
                    ).then((ok) => {
                      if (ok) play('train');
                    });
                  },
                  onUpgrades: openUpgrades,
                },
              }
            : {}),
          onPick: (u) => setUnit(u),
          onCount: (n) => setCount(Math.max(1, Math.min(batchCap, n))),
          onTrain: (pickedUnit) => {
            const targetUnit = pickedUnit ?? activeUnit;
            if (!targetUnit) return;
            const n = Math.min(count, batchCap);
            void run(
              () => api.trainUnits(roomId, { regionId: selected, unit: targetUnit, count: n }),
              () => `بدأ تدريب ${arDigits(n)} ${UNIT_PLURAL[targetUnit]}`,
            ).then((ok) => {
              if (ok) play('train');
            });
          },
          onCancel: (t) => {
            if (t.status === 'in_progress' && confirmCancel !== t.id) {
              setConfirmCancel(t.id);
              return;
            }
            void run(
              () => api.cancelTrain(roomId, t.id),
              () =>
                t.status === 'in_progress'
                  ? 'اتلغى التدريب، رجعلك نص التكلفة'
                  : 'اتلغى التدريب، رجعلك كل اللي دفعته',
            );
          },
          onBuildBarracks: (slotPosition) => {
            if (!region) return;
            const act = slotAction(region, slotPosition, economy, now, 'barracks');
            if (!act.ok) return;
            orderTap.current(
              { regionId: selected, target: 'slot', position: slotPosition },
              {
                id: 'build:barracks',
                kind: 'build',
                label: 'ثكنة',
                building: 'barracks',
                cost: act.cost,
                short: act.short,
                durationMs: act.durationMs * decreeMultiplier(map.decree, 'build'),
                action: act,
              },
            );
          },
          onUpgradeBarracks: (slotPosition) => {
            if (!region) return;
            const act = slotAction(region, slotPosition, economy, now);
            if (!act.ok) return;
            orderTap.current(
              { regionId: selected, target: 'slot', position: slotPosition },
              {
                id: 'upgrade',
                kind: 'upgrade',
                label: 'رقّي',
                cost: act.cost,
                short: act.short,
                durationMs: act.durationMs * decreeMultiplier(map.decree, 'build'),
                action: act,
              },
            );
          },
          onCancelBuild: (q) => {
            if (q.status === 'in_progress' && confirmCancel !== q.id) {
              setConfirmCancel(q.id);
              return;
            }
            cancelBuildTap.current(q);
          },
          otherBarracks: otherBarracksRegion
            ? { regionId: otherBarracksRegion.id, name: otherBarracksRegion.name ?? 'أرضك' }
            : null,
          onGoOtherBarracks: (rid) => {
            scene.current?.focusRegion(rid);
            open(rid, { tab: 'train' });
          },
        }
      : undefined;
  // Each overlay closes on screen first, then gives back its own history entry (never more).
  const closeArmy = () => {
    setArmyIds(null);
    nav.close('army');
  };
  const closeArmies = () => {
    setArmiesOpen(false);
    nav.close('armies');
  };
  const closeStock = () => {
    setStockOpen(false);
    nav.close('stock');
  };
  const closeMenu = () => {
    setMenuOpen(false);
    nav.close('menu');
  };
  const closeArena = () => {
    setArenaOpen(false);
    nav.close('arena');
  };
  const closeReplay = () => {
    setReplay(null);
    nav.close('replay');
  };
  const closeInbox = () => {
    setInboxOpen(false);
    nav.close('inbox');
  };
  const closeJournal = () => {
    setJournalOpen(false);
    nav.close('journal');
  };
  /** Mark cards seen (all when no ids): the list updates at once, then from the server's answer. */
  const markSeen = useCallback(
    (ids?: string[]) => {
      setInbox((cur) => {
        if (!cur) return cur;
        const items = ids ? cur.items.filter((i) => !ids.includes(i.id)) : [];
        return { items, unseen: Math.max(0, cur.unseen - (cur.items.length - items.length)) };
      });
      api
        .markInboxSeen(roomId, ids)
        .then(({ inbox: fresh }) => {
          setInbox(fresh);
          announced.current = new Set(fresh.items.map((i) => i.id));
        })
        .catch((err) => {
          say(errorMessage(err), 'bad');
          void checkInbox().catch(() => undefined);
        });
    },
    [roomId, say, checkInbox],
  );
  const loadJournals = useCallback(() => {
    setJournalError(null);
    api
      .roomJournals(roomId)
      .then(({ journals: list }) => {
        setJournals(list);
        // Today's entry is open, the older days are folded.
        setJournalUnfolded(new Set(list[0] ? [list[0].id] : []));
      })
      .catch((err) => setJournalError(errorMessage(err)));
  }, [roomId]);
  openJournal.current = () => {
    setJournalOpen(true);
    nav.open('journal');
    loadJournals();
  };
  const copyJournal = (e: JournalEntry) => {
    // The text is rebuilt with this device's link base so the replay links open the same app.
    const text = formatGroupJournal(e, shareUrl('x').slice(0, -'/s/x'.length));
    void shareOrCopy(text).then((outcome) => {
      if (outcome === 'cancelled') return;
      setCopied({ id: e.id, ok: outcome !== 'failed', shared: outcome === 'shared' });
      window.setTimeout(() => setCopied(null), 2500);
    });
  };
  openChat.current = (kingdomId) => {
    chatFromList.current = false;
    messages.open(kingdomId);
    setMessagesOpen(true);
    nav.open('messages');
  };
  const closeMessages = () => {
    messages.close();
    setMessagesOpen(false);
    nav.close('messages');
  };
  const closeChat = () => {
    if (!chatFromList.current) return closeMessages();
    messages.close();
    void messages.refresh().catch(() => undefined);
  };
  /** From another tab of الأخبار: same history entry. */
  const switchToMessages = (from: 'inbox' | 'journal' | 'diwan') => {
    setInboxOpen(false);
    setJournalOpen(false);
    setDiwanOpen(false);
    setMessagesOpen(true);
    nav.swap(from, 'messages');
    void messages.refresh().catch(() => undefined);
  };
  const closeDiwan = () => {
    setBook(null);
    setDiwanOpen(false);
    nav.close('diwan');
  };
  const closeGuideBook = () => {
    setGuideBook(null);
    nav.close('guidebook');
  };
  const closeUpdates = () => {
    setUpdatesOpen(false);
    nav.close('updates');
  };
  const onSelectDiwanKingdom = (row: DiwanRow) => {
    if (row.pactStatus === 'pending') {
      setDiwanOpen(false);
      setInboxOpen(true);
      nav.swap('diwan', 'inbox');
      void checkInbox().catch(() => undefined);
      return;
    }
    if (!row.focusRegionId) return;
    const rid = row.focusRegionId;
    nav.close('diwan', () => {
      setDiwanOpen(false);
      scene.current?.focusRegion(rid);
      open(rid);
    });
  };
  // ---------------------------------------------------------------- push notifications
  useEffect(() => {
    void currentPushState()
      .then(setPushState)
      .catch(() => undefined);
  }, []);
  const closePush = () => {
    setPushMode(null);
    nav.close('push');
  };
  const openPush = (mode: 'prompt' | 'menu') => {
    setPushMode(mode);
    nav.open('push');
    if (mode === 'menu')
      void api
        .pushLevel()
        .then((r) => setPushLevel(r.level))
        .catch((err) => say(errorMessage(err), 'bad'));
  };
  /** Once, right after the first build order: offer to be warned about attacks. */
  const maybePromptPush = () => {
    let asked = false;
    try {
      asked = localStorage.getItem(PUSH_PROMPT_KEY) === '1';
    } catch {
      asked = true;
    }
    if (!shouldPromptPush(pushStateRef.current, asked)) return;
    try {
      localStorage.setItem(PUSH_PROMPT_KEY, '1');
    } catch {
      // Asked again next time at worst.
    }
    openPush('prompt');
  };
  const turnOnPush = () => {
    setPushBusy(true);
    enablePush()
      .then((s) => {
        setPushState(s);
        if (s === 'on') {
          closePush();
          say('الإشعارات شغّالة', 'good');
        } else if (s === 'denied') say('المتصفح مانع الإشعارات', 'bad');
      })
      .catch((err) => say(errorMessage(err), 'bad'))
      .finally(() => setPushBusy(false));
  };
  const turnOffPush = () => {
    setPushBusy(true);
    disablePush()
      .then((s) => {
        setPushState(s);
        say('الإشعارات اتقفلت', 'info');
      })
      .catch((err) => say(errorMessage(err), 'bad'))
      .finally(() => setPushBusy(false));
  };
  const pickPushLevel = (level: PushLevel) => {
    setPushBusy(true);
    // The permission question comes first: iPhone allows it only right after the tap.
    (pushStateRef.current === 'on' ? Promise.resolve<PushState>('on') : enablePush())
      .then(async (s) => {
        setPushState(s);
        await api.setPushLevel(level);
        setPushLevel(level);
        if (s === 'on') say(level === 'all' ? 'هيوصلك كل حاجة' : 'هيوصلك المهم بس', 'good');
        else if (s === 'denied') say('المتصفح مانع الإشعارات', 'bad');
      })
      .catch((err) => say(errorMessage(err), 'bad'))
      .finally(() => setPushBusy(false));
  };

  // ---------------------------------------------------------------- away card
  const kid = map.myKingdomId;
  useEffect(() => {
    if (!kid || !inboxLoaded || awayChecked.current) return;
    awayChecked.current = true;
    const snap = readSnapshot(kid);
    const t0 = gameNow();
    const save = () => writeSnapshot(kid, snapshotOf(mapForSnap.current.economy, gameNow()));
    const finish = (newJournals: number) => {
      const summary = buildAway({
        now: t0,
        snap,
        economy: mapForSnap.current.economy,
        regions: mapForSnap.current.regions,
        inbox: (inbox?.items ?? []).filter((i) => i.kind !== 'warning'),
        newJournals,
      });
      // The guide tells the first battle itself.
      if (summary && !guideRef.current.result && !guideResult(inbox, guideRef.current)) {
        setAway(summary);
        nav.open('away');
      }
      setAwaySettled(true);
      save();
    };
    if (!snap || t0 - snap.at < 60 * 60_000) {
      setAwaySettled(true);
      save();
      return;
    }
    api
      .roomJournals(roomId)
      .then(({ journals: list }) => finish(list.filter((j) => j.publishedAt > snap.at).length))
      .catch(() => finish(0));
  }, [kid, inboxLoaded, inbox, nav, roomId]);
  // Remember the orders that run, so the next visit knows what finished meanwhile.
  useEffect(() => {
    if (!kid) return;
    const save = () => {
      if (awayChecked.current && document.hidden)
        writeSnapshot(kid, snapshotOf(mapForSnap.current.economy, gameNow()));
    };
    const leave = () => writeSnapshot(kid, snapshotOf(mapForSnap.current.economy, gameNow()));
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', leave);
      if (awayChecked.current) leave();
    };
  }, [kid]);
  // What opened since the last visit: one card, after the away card and never over another sheet.
  const quietSay = useCallback((text: string, kind?: Toast['kind']) => say(text, kind, false), [say]);
  /** The battle that waits, on its sheet; the battle itself and the defence editor are `assaults.shown`. */
  const [assaultId, setAssaultId] = useState<string | null>(null);
  const assaults = useAssault({
    roomId,
    map,
    say: quietSay,
    reload,
    opened: () => {
      if (nav.top() !== 'assault') nav.open('assault');
    },
    closed: (tried) => {
      // Training was opened from the sheet, which is still there.
      if (tried && assaultId) return;
      setAssaultId(null);
      nav.close('assault');
    },
  });
  const openAssault = (id: string) => {
    if (!mapRef.current.assaults?.some((a) => a.id === id && a.role === 'attacker'))
      return say('المعركة دي خلصت.', 'info');
    setAssaultId(id);
    nav.open('assault');
  };
  assaultRef.current = {
    open: openAssault,
    watch: assaults.watch,
    defend: (id) => void assaults.defend(id),
    practise: assaults.practise,
  };
  const assaultView = map.assaults?.find((a) => a.id === assaultId && a.role === 'attacker');
  const waitingSheet = (view: AssaultView) => {
    const both = {
      map,
      now,
      busy: assaults.busy,
      onStart: () => void assaults.start(view.id),
      onClose: () => {
        setAssaultId(null);
        nav.close('assault');
      },
    };
    return view.den
      ? denSheet({ ...both, view: { ...view, den: view.den } })
      : assaultSheet({ ...both, view, onPractise: assaults.practise });
  };
  // It was fought meanwhile (the hour passed): the sheet has nothing to open.
  useEffect(() => {
    if (!assaultId || assaultView || assaults.shown) return;
    setAssaultId(null);
    nav.close('assault');
  }, [assaultId, assaultView, assaults.shown, nav]);
  const beastSay = useCallback((text: string, kind?: Toast['kind']) => say(text, kind, false), [say]);
  const openBeast = (phase: BeastPhase) => {
    setBeastPhase(phase);
    nav.open('beast');
  };
  const closeBeast = () => {
    setBeastPhase(null);
    nav.close('beast');
  };
  const beastWasSeen = () => map.beast && setBeastTold(markBeastSeen(safeStorage(), map.beast));
  const openBeastRef = useRef(openBeast);
  openBeastRef.current = openBeast;
  beastTap.current = () => {
    if (map.beast?.stage === 'omen') say('الظاهر إن في حاجة هتحصل هنا', 'info', false);
    else if (map.beast) openBeast(beastNew(beastTold, map.beast) ? 'telling' : 'sheet');
  };
  const seasonId = map.season.id;
  const eraPlan = map.season.eraPlan;
  const closeEra = () => {
    setEraCard(null);
    nav.close('era');
  };
  const closeAway = () => {
    const ids = away?.seenIds ?? [];
    setAway(null);
    nav.close('away');
    if (ids.length) markSeen(ids);
  };
  const goAway = (r: AwayRow) => {
    const ids = away?.seenIds ?? [];
    setAway(null);
    nav.close('away', () => {
      if (ids.length) markSeen(ids);
      const tg = r.target;
      if (tg.kind === 'region') {
        scene.current?.focusRegion(tg.regionId);
        open(tg.regionId);
      } else if (tg.kind === 'replay') openReplay(tg.battleId);
      else if (tg.kind === 'journal') openJournal.current();
      else if (tg.kind === 'inbox') {
        setInboxOpen(true);
        nav.open('inbox');
      } else if (economy) {
        setStockOpen(true);
        nav.open('stock');
      }
    });
  };

  const closeEditor = () => {
    editorBack.current = null;
    setFormationFor(null);
    setRuinEditor(null);
    setAttackEdit(null);
    nav.close('editor');
  };
  const openEditor = (regionId: string) => {
    // Seasons without the board of plans have no lesson on the board itself: opening it is enough.
    const g = guideRef.current;
    const { battlePlan, assault: byHand } = mapRef.current.season;
    if ((!battlePlan || byHand) && g.intro === 'yes' && !g.done) markGuide({ defended: true });
    if (byHand) return assaultRef.current?.defend(regionId);
    setFormationFor(regionId);
    nav.open('editor');
  };
  const closeAwayBack = () => {
    const ids = away?.seenIds ?? [];
    setAway(null);
    if (ids.length) markSeen(ids);
  };
  /** The back gesture closed this overlay (its entry is already gone): update the screen to match. */
  backHandlers.current = (id) => {
    switch (id) {
      case 'card':
        drop();
        return true;
      case 'regionpicker':
        clearRegionPicker();
        return true;
      case 'march':
        quitMarch.current();
        return true;
      case 'army':
        setArmyIds(null);
        return true;
      case 'armies':
        setArmiesOpen(false);
        return true;
      case 'armyorder':
        setArmyOrder(null);
        scene.current?.setTargets(null);
        return true;
      case 'warning':
        dropWarning();
        return true;
      case 'stock':
        setStockOpen(false);
        return true;
      case 'market':
        setMarketOpen(false);
        return true;
      case 'assault': {
        const { shown } = assaults;
        // A battle is left by its own button, never by a slip of the thumb.
        if (shown && 'fight' in shown && shown.fight.mode === 'play') return false;
        if (!shown) setAssaultId(null);
        else {
          assaults.close();
          return !assaultId;
        }
        return true;
      }
      case 'beast':
        // Back from the squads or the fight is her sheet; nothing goes back into Sanad's news.
        if (beastPhase === 'pick' || beastCovers(beastPhase)) {
          if (beastPhase === 'pick') setBeastPhase('sheet');
          return false;
        }
        if (beastPhase === 'telling') beastWasSeen();
        setBeastPhase(null);
        return true;
      case 'ruins':
        if (puzzle) {
          setPuzzle(null);
          return false;
        }
        setRuinsOpen(false);
        return true;
      case 'menu':
        setMenuOpen(false);
        return true;
      case 'shield':
        setShieldOpen(false);
        return true;
      case 'upgrades':
        setUpgradesOpen(false);
        return true;
      case 'agreement':
        setAgreementPeer(null);
        setAgreementEditor(null);
        return true;
      case 'aid':
        setAidDraft(null);
        return true;
      case 'pact':
        setPactRegionId(null);
        return true;
      case 'decree':
        setDecreeOpen(false);
        return true;
      case 'arena':
        setArenaOpen(false);
        return true;
      case 'replay':
        setReplay(null);
        return true;
      case 'inbox':
        setInboxOpen(false);
        return true;
      case 'journal':
        setJournalOpen(false);
        return true;
      case 'diwan':
        if (book) {
          setBook(null);
          return false;
        }
        setDiwanOpen(false);
        return true;
      case 'messages':
        if (messages.chat && chatFromList.current) {
          messages.close();
          return false;
        }
        messages.close();
        setMessagesOpen(false);
        return true;
      case 'era':
        setEraCard(null);
        return true;
      case 'updates':
        setUpdatesOpen(false);
        return true;
      case 'guidebook':
        // Back from a page is the list first.
        if (guideBook && guideBook !== 'list') {
          setGuideBook('list');
          return false;
        }
        setGuideBook(null);
        return true;
      case 'guideresult':
        setResultOpen(false);
        guideResultDone();
        return true;
      case 'push':
        setPushMode(null);
        return true;
      case 'away':
        closeAwayBack();
        return true;
      case 'editor': {
        const ask = editorBack.current;
        if (ask && !ask()) return false;
        editorBack.current = null;
        setRuinEditor(null);
        setFormationFor(null);
        setAttackEdit(null);
        return true;
      }
    }
  };

  // ---------------------------------------------------------------- march flow
  const loadTemplates = () =>
    void api
      .formationTemplates(roomId)
      .then(({ templates: t }) => setTemplates(t))
      .catch(() => undefined);
  const draftFor = (from: string, target: string | null): MarchDraft => {
    const garrison = map.regions.find((r) => r.id === from)?.garrison ?? {};
    const goals = target ? goalsFor(map, target) : null;
    return {
      from,
      target,
      counts: safeSend(garrison),
      formation: { kind: 'auto' },
      goal: goals ? (goals.occupy ? 'occupy' : goals.raid ? 'raid' : null) : null,
      raidAction: 'loot',
      burn: null,
      preview: null,
      previewFailed: null,
      ...(map.season.battleKit ? { kit: DEFAULT_MARCH_KIT } : {}),
    };
  };
  const withAttackTarget = (draft: MarchDraft, target: string): MarchDraft => {
    const goals = goalsFor(mapRef.current, target);
    const ground = v6BattleTerrain(mapRef.current.regions.find((r) => r.id === target)?.terrain);
    const noAmbush = !!draft.ambush && ambushClosedOn(ground);
    return {
      ...draft,
      ...(noAmbush && draft.kit
        ? {
            ambush: false,
            kit: { buff: draft.kit.buff, prep: null },
            ...(draft.formation.kind === 'squads' ? { formation: { kind: 'auto' as const } } : {}),
          }
        : {}),
      target,
      road: undefined,
      goal: goals.occupy ? 'occupy' : goals.raid ? 'raid' : null,
      raidAction: 'loot',
      burn: null,
      confirmEmpty: false,
      preview: null,
      previewFailed: null,
    };
  };
  useEffect(() => {
    if (!regionPicker) return;
    const order = armyOrderRef.current;
    const draft = marchRef.current;
    if (regionPicker === 'redirect' || regionPicker === 'redirect-attack') {
      const armyId = order?.kind === 'redirectReturn' ? order.armyId : draft?.armyId;
      const army = map.armies.find((a) => a.id === armyId);
      scene.current?.setTargets(army ? redirectTargets(map, army, regionPicker === 'redirect-attack') : []);
      scene.current?.setPicked(army?.targetRegionId ?? null);
    } else if (regionPicker === 'transfer' && order?.kind === 'moveTroops') {
      scene.current?.setTargets(regionMoveTargets(map, order.fromId));
      scene.current?.setPicked(order.fromId);
    } else if (regionPicker === 'attack-source' && draft?.target) {
      scene.current?.setTargets(availableAttackRegions(map, draft.target).map((region) => region.id));
      scene.current?.setPicked(draft.target);
    } else if (regionPicker === 'attack-target' && draft) {
      scene.current?.setTargets(marchTargets(map, draft.from));
      scene.current?.setPicked(draft.from);
    }
  }, [map, regionPicker]);
  const endMarch = () => {
    quitMarch.current();
    nav.close('march');
  };
  const beginMarch = (d: MarchDraft, from: 'card' | 'armyorder' = 'card') => {
    marchRef.current = d;
    // The card's history entry becomes the march's: nothing popped, the address never changes.
    nav.swap(from, 'march');
    drop();
    loadTemplates();
    setMarch(d);
  };
  /** From my region's card: the card closes and the lands it can reach glow on the map. */
  const attackFrom = (from: string) => {
    const targets = marchTargets(map, from);
    if (!targets.length) {
      say('مفيش أرض على طريق من هنا تقدر تهجم عليها', 'bad');
      return;
    }
    if (marchRef.current) return;
    const region = map.regions.find((r) => r.id === from);
    if (!region || countTotal(region.garrison ?? {}) <= 0) return;
    beginMarch(draftFor(from, null));
    scene.current?.setTargets(targets);
  };
  /** From a foreign or bandit card: straight to the setup sheet, from my best region that reaches it. */
  const attackAt = (target: string) => {
    const src = availableAttackRegions(map, target)[0];
    if (!src || marchRef.current) return;
    beginMarch(draftFor(src.id, target));
  };

  // The arrival time, asked from the server whenever the road or the soldiers change.
  const previewKingdom = map.regions.find((r) => r.id === march?.target)?.ownerId;
  const previewTargetShield = map.kingdoms.find((k) => k.id === previewKingdom)?.shieldUntil;
  const previewOwnShield = mine?.shieldUntil;
  const previewDecree = map.decree?.title;
  const previewPact = map.pacts?.find(
    (p) => p.kingdoms.some((id) => id === map.myKingdomId) && p.kingdoms.some((id) => id === previewKingdom),
  )?.id;
  const previewKey = march?.target
    ? JSON.stringify([
        march.armyId,
        march.redirect ? map.armies.find((a) => a.id === march.armyId)?.legEndsAt : undefined,
        march.from,
        march.target,
        march.counts,
        previewTargetShield,
        previewOwnShield,
        previewDecree,
        previewPact,
      ])
    : null;
  useEffect(() => {
    const m = marchRef.current;
    if (!previewKey || !m?.target || countTotal(m.counts) <= 0) return;
    const body = { fromRegionId: m.from, targetRegionId: m.target, units: m.counts };
    let stale = false;
    const t = window.setTimeout(() => {
      (m.armyId
        ? api.previewArmyAttack(roomId, m.armyId, body.targetRegionId, m.redirect)
        : api.previewMarch(roomId, body)
      )
        .then(
          ({ preview }) =>
            !stale &&
            setMarch((x) =>
              x && x.from === body.fromRegionId && x.target === body.targetRegionId
                ? {
                    ...x,
                    preview,
                    road: preview.legs,
                    previewFailed: null,
                  }
                : x,
            ),
        )
        .catch((err) => {
          if (!stale) setMarch((x) => (x ? { ...x, preview: null, previewFailed: errorMessage(err) } : x));
        });
    }, 300);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [previewKey, previewRevision, roomId]);

  const sending = useRef(false);
  const regionNameOf = (id: string) => mapRef.current.regions.find((r) => r.id === id)?.name ?? '';
  const askForArmy = (armyId: string, regionId: string | null) => {
    if (!regionId) return;
    setAidDraft({
      mode: 'request',
      armyId,
      regionId,
      regionName: regionNameOf(regionId),
      unit: 'swordsman',
      count: AID.maxTroops,
    });
    nav.open('aid');
  };
  const sendArmy = () => {
    const m = march;
    if (!m?.target || !m.goal || !m.preview || busy || sending.current) return;
    const blocker = marchBlocker(m, mapRef.current);
    if (blocker) return say(blocker, 'bad');
    const home = map.regions.find((r) => r.id === m.from)?.garrison ?? {};
    if (!m.armyId && leavesEmpty(home, m.counts) && !m.confirmEmpty) {
      setMarch({ ...m, confirmEmpty: true });
      say('ده هيفضّي الإقليم من جنودك. دوس تاني للتأكيد', 'bad');
      return;
    }
    sending.current = true;
    const body: StartMarchCommand = {
      fromRegionId: m.from,
      targetRegionId: m.target,
      previewPactId: m.preview.pactId ?? null,
      units: m.counts as StartMarchCommand['units'],
      goal: m.goal,
      ...(m.goal === 'raid'
        ? { raidAction: m.raidAction, ...(m.raidAction === 'burn' && m.burn ? { burnTarget: m.burn } : {}) }
        : {}),
      ...(m.formation.kind === 'template'
        ? { formation: { templateId: m.formation.id } }
        : m.formation.kind === 'squads'
          ? { formation: { squads: m.formation.squads } }
          : {}),
      ...(m.kit ? { kit: m.kit } : {}),
    };
    const armyBody: AttackArmyCommand = {
      targetRegionId: body.targetRegionId,
      ...(m.redirect ? { redirect: true } : {}),
      previewPactId: body.previewPactId,
      goal: body.goal,
      ...(body.raidAction ? { raidAction: body.raidAction } : {}),
      ...(body.burnTarget ? { burnTarget: body.burnTarget } : {}),
      ...(body.formation ? { formation: body.formation } : {}),
      ...(body.kit ? { kit: body.kit } : {}),
    };
    setBusy(true);
    (m.armyId ? api.armyAttack(roomId, m.armyId, armyBody) : api.startMarch(roomId, body))
      .then(({ economy: next, serverNow, army }) => {
        play('march');
        syncGameClock(serverNow);
        setMap((x) => ({ ...x, economy: next }));
        if (!guideRef.current.attacked) markGuide({ attacked: true, attackedAt: serverNow });
        endMarch();
        say(army ? `الجيش طلع، يوصل ${arrivalText(army.arrivesAt, serverNow)}` : 'الجيش طلع', 'good');
        // An ally can still join this attack: ask now, while there is time.
        if (
          army &&
          !m.redirect &&
          army.arrivesAt - serverNow > fixedHoursMs(seasonClock(), AID.joinBeforeHours) &&
          attackPartners(mapRef.current, body.targetRegionId, serverNow).length
        )
          askForArmy(army.armyId, body.targetRegionId);
        return reload();
      })
      .catch((err: unknown) => {
        if (
          err instanceof ApiRequestError &&
          (err.code === 'pact_confirmation_required' ||
            err.code === 'own_shield_active' ||
            err.code === 'target_shield_active')
        ) {
          setMarch((draft) => (draft ? { ...draft, preview: null, previewFailed: null } : draft));
          reloadPreview((n) => n + 1);
        }
        say(errorMessage(err), 'bad');
        void reload().catch(() => undefined);
      })
      .finally(() => {
        sending.current = false;
        setBusy(false);
      });
  };

  const sheetArmy = march?.armyId ? map.armies.find((a) => a.id === march.armyId) : undefined;
  const setupSheet =
    march?.target && !attackEdit
      ? marchSheet({
          map,
          draft: march,
          canChangeSource:
            !march.redirect &&
            availableAttackRegions(map, march.target).some(
              (region) => region.id !== march.from || !!march.armyId,
            ),
          canChangeTarget: (march.redirect && sheetArmy
            ? redirectTargets(map, sheetArmy, true)
            : marchTargets(map, march.from)
          ).some((id) => id !== march.target),
          ...(sheetArmy ? { army: sheetArmy } : {}),
          templates,
          now,
          busy,
          onChooseSource: () => openRegionPicker('attack-source'),
          onChooseTarget: () => openRegionPicker(march.redirect ? 'redirect-attack' : 'attack-target'),
          onFill: (counts) =>
            setMarch((m) =>
              m
                ? {
                    ...m,
                    counts,
                    confirmEmpty: false,
                    preview: null,
                    formation: m.formation.kind === 'squads' ? { kind: 'auto' } : m.formation,
                    ...(m.kit?.ambush ? { kit: { buff: m.kit.buff, prep: null } } : {}),
                  }
                : m,
            ),
          onCount: (u, n) =>
            setMarch((m) =>
              m
                ? {
                    ...m,
                    counts: { ...m.counts, [u]: n },
                    confirmEmpty: false,
                    preview: null,
                    formation: m.formation.kind === 'squads' ? { kind: 'auto' } : m.formation,
                    ...(m.kit?.ambush ? { kit: { buff: m.kit.buff, prep: null } } : {}),
                  }
                : m,
            ),
          onFormation: (f) => setMarch((m) => (m ? { ...m, formation: f } : m)),
          onKit: (kit, kitSeen, ambush) => {
            // Soldiers who were hiding are back in the line.
            const back = !!march.kit?.ambush && !kit.ambush && march.formation.kind === 'squads';
            if (back) say('فرقة الكمين رجعت للصف، والتشكيلة بقت تلقائي', 'info');
            setMarch((m) =>
              m ? { ...m, kit, kitSeen, ambush, ...(back ? { formation: { kind: 'auto' } } : {}) } : m,
            );
          },
          onEditFormation: () => {
            setAttackEdit({ armyId: null });
            nav.open('editor');
          },
          onGoal: (g) => setMarch((m) => (m ? { ...m, goal: g } : m)),
          onRaidAction: (a) => setMarch((m) => (m ? { ...m, raidAction: a } : m)),
          onBurn: (b) => setMarch((m) => (m ? { ...m, burn: b } : m)),
          onExplain: (text) => say(text, 'bad'),
          onSend: sendArmy,
          onClose: endMarch,
        })
      : null;

  // The attack formation editor: for the march being planned, or for an army already on its road.
  /** The scout's words on the board, in the seasons whose report has them. */
  const scoutOn = (regionId: string): Pick<AttackSourceV6, 'report' | 'saw'> => {
    const region = map.regions.find((r) => r.id === regionId);
    const report = latestReport(region?.scout, region?.sharedScout);
    const mix = report?.mix;
    return report && mix ? { report: boardReport(report, now), saw: (t) => scoutSaw(mix, t) } : {};
  };
  let attackSourceV6: AttackSourceV6 | null = null;
  if (attackEdit && attackEdit.armyId === null && march?.target) {
    const m = march;
    const target = m.target as string;
    attackSourceV6 = {
      combat: 'v6',
      title: `هجوم على ${map.regions.find((r) => r.id === m.target)?.name ?? ''}`,
      terrain: v6BattleTerrain(map.regions.find((r) => r.id === target)?.terrain),
      armyId: null,
      templates,
      ...(m.kit ? { kit: m.kit } : {}),
      load: () => {
        const units = cleanCountsV6(m.counts);
        const targetTerrain = v6BattleTerrain(map.regions.find((r) => r.id === target)?.terrain);
        // Before the ambush is picked nobody is split: a kind of 12 stays one squad that can hide.
        const room = !m.ambush ? FORMATION_V6.maxSquads : m.kit?.ambush ? FORMATION_V6.maxSquads - 1 : 1;
        const line = lineWithout(units, m.kit?.ambush);
        return Promise.resolve({
          units,
          squads:
            m.formation.kind === 'squads'
              ? m.formation.squads
              : autoFormationRanks(line, targetTerrain, undefined, room),
        });
      },
      ...scoutOn(target),
      ...(m.ambush ? { ambush: { squad: m.kit?.ambush ?? null } } : {}),
      save: (squads, ambush) => {
        setMarch((x) =>
          x
            ? {
                ...x,
                formation: { kind: 'squads', squads: [...squads] },
                ...(x.ambush && x.kit
                  ? { kit: { buff: x.kit.buff, prep: null, ...(ambush ? { ambush } : {}) } }
                  : {}),
              }
            : x,
        );
        return Promise.resolve(squads);
      },
    };
  } else if (attackEdit?.armyId) {
    const armyId = attackEdit.armyId;
    const a = map.armies.find((x) => x.id === armyId);
    attackSourceV6 = {
      combat: 'v6',
      title: a?.targetRegionId
        ? `${a.name ?? 'جيشك'} على ${map.regions.find((r) => r.id === a.targetRegionId)?.name ?? 'الطريق'}`
        : `تشكيلة ${a?.name ?? 'الجيش'}`,
      terrain: v6BattleTerrain(map.regions.find((r) => r.id === (a?.targetRegionId ?? a?.regionId))?.terrain),
      armyId,
      scoutedRegionId: a?.targetRegionId ?? null,
      templates,
      ...(a?.kit ? { kit: a.kit } : {}),
      ...(a?.targetRegionId ? scoutOn(a.targetRegionId) : {}),
      ...(a?.kit?.ambush ? { fixedNote: ambushText(a.kit.ambush) } : {}),
      load: () =>
        v6api.armyFormation(roomId, armyId).then(({ formation }) => ({
          units: formation.units,
          squads: formation.squads,
        })),
      save: (squads) =>
        v6api.saveArmyFormation(roomId, armyId, squads).then(({ formation }) => formation.squads),
    };
  }

  if (ruinEditor) {
    attackSourceV6 = {
      combat: 'v6',
      title: ruinEditor.nameAr,
      terrain: ruinEditor.terrain,
      armyId: null,
      practiceLevels: RUIN_LEVELS,
      templates: [],
      enemyPreview: {
        squads: ruinEditor.guardianSquads,
        ...(ruinEditor.trap ? { trap: ruinEditor.trap } : {}),
      },
      load: async () => ({ units: ruinEditor.playerRoster, squads: ruinDraft }),
      save: async (squads) => {
        setRuinDraft([...squads]);
        return squads;
      },
    };
  }
  const attackSource = attackSourceV6;

  const liveAid = (map.aid ?? []).filter((aid) => aid.status !== 'requested' || (aid.expiresAt ?? 0) > now);
  const closeAid = () => {
    setAidDraft(null);
    nav.close('aid');
  };
  const openAid = (draft: AidDraft) => {
    setAidDraft(draft);
    nav.open('aid');
  };
  const aidUi: AidUi = {
    busy: politicsBusy,
    confirmId: aidConfirm,
    send: (aid) =>
      openAid({
        mode: 'dispatch',
        regionId: aid.targetRegionId,
        regionName: aid.regionName,
        ...(aid.armyId ? { armyId: aid.armyId } : {}),
        unit: aid.unit,
        count: aid.count,
      }),
    withdraw: (aid) => {
      const asked = aid.status === 'requested';
      if (!asked && aidConfirm !== aid.id) return setAidConfirm(aid.id);
      setAidConfirm(null);
      void runPolitics(() => api.withdrawRoomAid(roomId, aid.id), asked ? 'الطلب اتقفل' : 'الجنود راجعين');
    },
  };

  // A tapped army marker.
  const sheetArmies = (armyIds ?? [])
    .map((id) => map.armies.find((a) => a.id === id))
    .filter((a): a is MapArmyView => !!a);
  const armyModel = armyIds
    ? armySheet({
        map,
        armies: sheetArmies,
        now,
        busy,
        confirmRecall,
        onRecall: (a) => {
          if (confirmRecall !== a.id) {
            setConfirmRecall(a.id);
            return;
          }
          setBusy(true);
          api
            .recallArmy(roomId, a.id)
            .then(({ serverNow, arrivesAt }) => {
              syncGameClock(serverNow);
              closeArmy();
              say(arrivesAt ? `الجيش راجع، يوصل ${arrivalText(arrivesAt, serverNow)}` : 'الجيش راجع', 'good');
              return reload();
            })
            .catch((err) => say(errorMessage(err), 'bad'))
            .finally(() => {
              setBusy(false);
              setConfirmRecall(null);
            });
        },
        onRedirect: (a) => {
          if (!redirectTargets(map, a).length) return say('مفيش إقليم متاح من الطريق ده', 'bad');
          setArmyIds(null);
          setRedirectPreview(null);
          setRedirectError(null);
          setArmyOrder({ kind: 'redirectReturn', armyId: a.id, toId: null });
          nav.swap('army', 'armyorder');
          openRegionPicker('redirect');
        },
        allied: (a) => [
          ...liveAid.filter((aid) => aid.armyId === a.id).flatMap((aid) => aidRow(aid, map, now, aidUi)),
          ...(canAskForArmy(map, a, now)
            ? [
                {
                  k: 'button' as const,
                  label: 'اطلب جنود من حليف',
                  color: 'blue' as const,
                  onTap: () => {
                    closeArmy();
                    askForArmy(a.id, a.targetRegionId);
                  },
                },
              ]
            : []),
        ],
        onFormation: (a) => {
          loadTemplates();
          closeArmy();
          setAttackEdit({ armyId: a.id });
          nav.open('editor');
        },
        onClose: closeArmy,
      })
    : null;

  // ---------------------------------------------------------------- free armies (v2.1): ring orders
  const closeOrder = () => {
    setArmyOrder(null);
    scene.current?.setTargets(null);
    nav.close('armyorder');
  };
  const openOrder = (o: ArmyOrder) => {
    setArmyOrder(o);
    nav.open('armyorder');
  };
  /** Send an order, close the sheet, say what happened and look at the map again. */
  const orderRun = async <T,>(call: () => Promise<T>, ok: (r: T) => string, sfx?: SfxName) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await call();
      if (sfx) play(sfx);
      closeOrder();
      say(ok(r), 'good');
      await reload();
    } catch (err) {
      say(errorMessage(err), 'bad');
      void reload().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  armyAction.current = (id, armyId) => {
    const a = mapRef.current.armies.find((x) => x.id === armyId && x.mine);
    if (!a || marchRef.current || armyOrderRef.current) return;
    switch (id) {
      case 'move': {
        const targets = moveTargets(mapRef.current, a);
        if (!targets.length) return say('مفيش إقليم تاني من أرضك على طريق من هنا', 'bad');
        openOrder({ kind: 'move', armyId, to: null });
        scene.current?.setTargets(targets);
        return;
      }
      case 'attack': {
        const targets = a.regionId ? marchTargets(mapRef.current, a.regionId) : [];
        if (!a.regionId || !targets.length) return say('مفيش أرض على طريق من هنا تقدر تهجم عليها', 'bad');
        beginMarch({ ...draftFor(a.regionId, null), armyId, counts: a.units ?? {} });
        scene.current?.setTargets(targets);
        return;
      }
      case 'split':
        return openOrder({ kind: 'split', armyId, counts: halfSplit(a.units ?? {}) });
      case 'merge': {
        const partners = mergePartners(mapRef.current, a);
        return openOrder({
          kind: 'merge',
          armyId,
          picked: partners.length === 1 ? (partners[0]?.id ?? null) : null,
        });
      }
      case 'formation':
        loadTemplates();
        setAttackEdit({ armyId });
        nav.open('editor');
        return;
      case 'rename':
        return openOrder({ kind: 'rename', armyId, name: a.name ?? '' });
    }
  };
  const orderArmy =
    armyOrder && armyOrder.kind !== 'moveTroops'
      ? map.armies.find((a) => a.id === armyOrder.armyId && a.mine)
      : undefined;
  const redirectArmyId = armyOrder?.kind === 'redirectReturn' ? armyOrder.armyId : null;
  const redirectTo = armyOrder?.kind === 'redirectReturn' ? armyOrder.toId : null;
  const redirectLegEnd = redirectArmyId && orderArmy?.legEndsAt;
  useEffect(() => {
    if (!redirectArmyId || !redirectTo) return;
    let stale = false;
    setRedirectPreview(null);
    setRedirectError(null);
    api
      .previewReturnRedirect(roomId, redirectArmyId, redirectTo)
      .then((preview) => {
        if (!stale) setRedirectPreview(preview);
      })
      .catch((err: unknown) => {
        if (!stale) setRedirectError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [roomId, redirectArmyId, redirectTo, redirectLegEnd]);

  const orderModel = (() => {
    if (!armyOrder) return null;
    if (armyOrder.kind === 'redirectReturn') {
      const target = map.regions.find((r) => r.id === redirectTo);
      const eligible = orderArmy?.status === 'returning';
      const ready = eligible && !!redirectPreview && target?.ownerId === map.myKingdomId;
      return {
        onClose: closeOrder,
        blocks: [
          { k: 'title', text: 'غيّر وجهة الجيش', color: 'blue' },
          {
            k: 'text',
            text: !eligible
              ? 'الجيش مش راجع على الطريق دلوقتي.'
              : !target
                ? 'اختار الوجهة من الخريطة.'
                : (redirectError ??
                  (redirectPreview
                    ? `الجيش راجع لـ ${target.name ?? 'الإقليم'}، يوصل ${arrivalText(redirectPreview.arrivesAt, now)}`
                    : 'بنحسب وقت الوصول…')),
          },
          ...(eligible
            ? [
                {
                  k: 'button' as const,
                  label: 'اختار الإقليم من الخريطة',
                  color: 'blue' as const,
                  onTap: () => openRegionPicker('redirect'),
                },
              ]
            : []),
          {
            k: 'buttons',
            items: [
              { label: 'إلغاء', color: 'grey', onTap: closeOrder },
              {
                label: 'أكّد تغيير الوجهة',
                color: ready ? 'blue' : 'grey',
                disabled: busy || !ready,
                onTap: () => {
                  if (!ready || !redirectTo) return;
                  void orderRun(
                    () => api.redirectReturn(roomId, armyOrder.armyId, redirectTo),
                    (r) =>
                      r.move
                        ? `الوجهة اتغيّرت، الجيش يوصل ${arrivalText(r.move.arrivesAt, r.serverNow)}`
                        : 'الوجهة اتغيّرت',
                    'march',
                  );
                },
              },
            ],
          },
        ],
      } satisfies PanelModel;
    }
    if (armyOrder.kind === 'moveTroops') {
      const targets = regionMoveTargets(map, armyOrder.fromId);
      const preview =
        armyOrder.toId && countTotal(armyOrder.counts) > 0
          ? regionMovePreview(map, armyOrder.fromId, armyOrder.toId, armyOrder.counts, seasonClock(), now)
          : null;
      return moveTroopsSheet({
        map,
        fromRegionId: armyOrder.fromId,
        canChooseTarget: targets.length > 0,
        toRegionId: armyOrder.toId,
        counts: armyOrder.counts,
        preview,
        now,
        busy,
        onChooseTarget: () => openRegionPicker('transfer'),
        onCount: (u, n) =>
          setArmyOrder((o) => (o?.kind === 'moveTroops' ? { ...o, counts: { ...o.counts, [u]: n } } : o)),
        onSetAll: (counts) => setArmyOrder((o) => (o?.kind === 'moveTroops' ? { ...o, counts } : o)),
        onExplain: (text) => say(text, 'bad'),
        onConfirm: () => {
          const toId = armyOrder.toId;
          if (!toId) return;
          void orderRun(
            async () => {
              const r = await api.moveTroops(roomId, {
                fromRegionId: armyOrder.fromId,
                toRegionId: toId,
                units: armyOrder.counts,
              });
              syncGameClock(r.serverNow);
              setMap((x) => ({ ...x, economy: r.economy }));
              if (r.move) scene.current?.noteMoveStart(r.move.armyId, r.move.departsAt);
              return r;
            },
            (r) =>
              r.move ? `القوات اتحركت، توصل ${arrivalText(r.move.arrivesAt, gameNow())}` : 'القوات اتحركت',
            'march',
          );
        },
        onClose: closeOrder,
      });
    }
    if (!orderArmy) return null;
    if (armyOrder.kind === 'split')
      return splitSheet({
        map,
        army: orderArmy,
        counts: armyOrder.counts,
        busy,
        onCount: (u, n) =>
          setArmyOrder((o) => (o?.kind === 'split' ? { ...o, counts: { ...o.counts, [u]: n } } : o)),
        onExplain: (text) => say(text, 'bad'),
        onConfirm: () =>
          void orderRun(
            () => api.splitArmy(roomId, orderArmy.id, armyOrder.counts),
            () => 'اتعمل جيش جديد',
          ),
        onClose: closeOrder,
      });
    if (armyOrder.kind === 'merge')
      return mergeSheet({
        army: orderArmy,
        partners: mergePartners(map, orderArmy),
        picked: armyOrder.picked,
        busy,
        onPick: (id) => setArmyOrder((o) => (o?.kind === 'merge' ? { ...o, picked: id } : o)),
        onExplain: (text) => say(text, 'bad'),
        onConfirm: () => {
          const source = armyOrder.picked;
          if (source)
            void orderRun(
              () => api.mergeArmies(roomId, orderArmy.id, source),
              () => 'الجيشين اندمجوا',
            );
        },
        onClose: closeOrder,
      });
    if (armyOrder.kind === 'rename')
      return renameSheet({
        army: orderArmy,
        name: armyOrder.name,
        busy,
        onName: (name) => setArmyOrder((o) => (o?.kind === 'rename' ? { ...o, name } : o)),
        onSave: () =>
          void orderRun(
            () => api.renameArmy(roomId, orderArmy.id, armyOrder.name.trim()),
            (r) => `الجيش اسمه دلوقتي ${r.name}`,
          ),
        onClose: closeOrder,
      });
    return null;
  })();
  const moveOrderPanel =
    armyOrder?.kind === 'move' && orderArmy
      ? movePanel({
          map,
          army: orderArmy,
          target: armyOrder.to,
          preview: armyOrder.to ? movePreview(map, orderArmy, armyOrder.to, seasonClock(), now) : null,
          now,
          busy,
          onConfirm: () => {
            const to = armyOrder.to;
            if (to)
              void orderRun(
                async () => {
                  const r = await api.moveArmy(roomId, orderArmy.id, to);
                  scene.current?.noteMoveStart(orderArmy.id, r.departsAt);
                  return r;
                },
                (r) => `${orderArmy.name ?? 'الجيش'} ماشي، يوصل ${arrivalText(r.arrivesAt, gameNow())}`,
                'march',
              );
          },
          onClose: closeOrder,
        })
      : null;

  // The region card: attack from my land, or at land I can reach; the danger line when an army comes.
  const warnHere = selected
    ? map.warnings
        .filter((w) => w.regionId === selected && w.arrivesAt > now)
        .sort((a, b) => a.arrivesAt - b.arrivesAt)[0]
    : undefined;
  const selRegion = selected ? map.regions.find((r) => r.id === selected) : undefined;
  const isMine = !!selRegion && selRegion.ownerId === map.myKingdomId;
  const owner = map.kingdoms.find((k) => k.id === selRegion?.ownerId);
  const pacts = map.pacts ?? [];
  const pactOwnerId = map.regions.find((r) => r.id === pactRegionId)?.ownerId;
  const pactOwner = map.kingdoms.find((k) => k.id === pactOwnerId);
  const myKingdomId = map.myKingdomId;
  const myPact =
    myKingdomId && pactOwner
      ? pacts.find(
          (p) =>
            p.kingdoms.includes(myKingdomId) &&
            p.kingdoms.includes(pactOwner.id) &&
            timedActive(p.endsAt, now),
        )
      : undefined;
  const canScout =
    !selRegion?.den &&
    !!map.myKingdomId &&
    map.roads.some(([a, b]) => {
      const other = a === selected ? b : b === selected ? a : null;
      return other !== null && map.regions.some((r) => r.id === other && r.ownerId === map.myKingdomId);
    });
  const politics = kingdomPolitics(owner, map.kingdoms, pacts, now);
  const allies = defensivePartners(map, now);
  const regionAid = liveAid.filter((aid) => aid.targetRegionId === selected);
  const aidBlocks: Block[] = [];
  const openAgreements = (peer: string) => {
    setAgreementPeer(peer);
    setAgreementEditor(null);
    nav.open('agreement');
  };
  const closeAgreements = () => {
    setAgreementPeer(null);
    setAgreementEditor(null);
    nav.close('agreement');
  };
  const agreements = map.agreements ?? [];
  const agreementPartner = (offer: (typeof agreements)[number]) =>
    offer.proposerId === myKingdomId ? offer.recipientId : offer.proposerId;
  if (selected && myKingdomId) {
    for (const aid of regionAid) aidBlocks.push(...aidRow(aid, map, now, aidUi));
    const guarded = regionAid.some((aid) => aid.side === 'defence' && aid.status !== 'returning');
    if (!guarded && (isMine ? allies.length > 0 : owner && allies.includes(owner.id)))
      aidBlocks.push({
        k: 'button',
        label: isMine ? 'اطلب جنود من حليف' : 'ابعت جنود تدافع هنا',
        color: 'blue',
        onTap: () =>
          openAid({
            mode: isMine ? 'request' : 'dispatch',
            regionId: selected,
            regionName: selRegion?.name ?? '',
            unit: 'swordsman',
            count: AID.maxTroops,
          }),
      });
  }
  if (selected && !isMine && map.myKingdomId) {
    politics.push(
      ...scoutBlocks(
        selRegion?.scout,
        canScout,
        now,
        politicsBusy,
        () =>
          void runPolitics(
            () => api.sendRoomScout(roomId, selected),
            'تقرير الكشّاف وصل',
            undefined,
            'confirm',
          ),
      ),
    );
    if (selRegion?.sharedScout) {
      politics.push(...scoutBlocks(selRegion.sharedScout, false, now, politicsBusy, () => {}, 'تقرير حليف'));
    }
    if (selRegion?.scout) {
      const recipients = map.kingdoms.filter(
        (kingdom) =>
          kingdom.id !== myKingdomId &&
          pacts.some(
            (pact) =>
              myKingdomId &&
              pact.kingdoms.includes(myKingdomId) &&
              pact.kingdoms.includes(kingdom.id) &&
              timedActive(pact.endsAt, now),
          ),
      );
      if (recipients.length) {
        politics.push({
          k: 'card',
          title: 'شارك تقريرك',
          children: recipients.map((kingdom) => ({
            k: 'button',
            label: kingdom.name,
            disabled: politicsBusy,
            onTap: () =>
              void runPolitics(
                () => api.shareRoomScout(roomId, selected, kingdom.id),
                'التقرير اتبعت',
                undefined,
                'confirm',
              ),
          })),
        });
      }
    }
    if (owner)
      politics.push({
        k: 'button',
        label: 'العهود',
        onTap: () => {
          setPactKind('nonAggression');
          setPactRegionId(selected);
          nav.open('pact');
        },
      });
  }
  if (selected && !isMine && myKingdomId && owner) {
    politics.push({
      k: 'button',
      label: 'رسالة خاصة',
      onTap: () => openChat.current(owner.id),
    });
    politics.push({
      k: 'button',
      label: 'الاتفاقات',
      onTap: () => openAgreements(owner.id),
    });
  }
  const foreign = selected && !isMine ? attackOption(map, selected) : null;
  const selTroops = countTotal(selRegion?.garrison ?? {});
  const selMoveTargets = selected && isMine ? regionMoveTargets(map, selected) : [];
  const war =
    selected && map.myKingdomId
      ? {
          ...(isMine && selTroops > 0 && selMoveTargets.length > 0
            ? {
                onMove: () => {
                  const counts = { ...(selRegion?.garrison ?? {}) };
                  drop();
                  setArmyOrder({
                    kind: 'moveTroops',
                    fromId: selected,
                    toId: null,
                    counts,
                  });
                  nav.swap('card', 'armyorder');
                },
              }
            : {}),
          ...(isMine && selTroops > 0 ? { onAttack: () => attackFrom(selected) } : {}),
          ...(foreign
            ? {
                foreign: {
                  option: foreign,
                  truce:
                    truceAt(seasonClock(), now) && (!map.season.clock?.paced || selRegion?.ownerId != null),
                  pacedTruce: map.season.clock?.paced === true,
                  onAttack: () => attackAt(selected),
                  onArmies: () => {
                    drop();
                    nav.swap('card', 'armies');
                    setArmiesOpen(true);
                  },
                  onTrain: () => {
                    if (foreign.kind !== 'no_troops') return;
                    scene.current?.focusRegion(foreign.trainAt);
                    open(foreign.trainAt, { tab: 'train' });
                  },
                },
              }
            : {}),
          ...(warnHere
            ? {
                danger: `⚠ جيش ${map.kingdoms.find((k) => k.id === warnHere.attackerKingdomId)?.name ?? ''} جاي: يوصل ${arrivalText(warnHere.arrivesAt, now)}`,
              }
            : {}),
        }
      : undefined;
  const chooseWarning = useCallback(
    (w: MapWarningView) => {
      syncNowIfStale();
      setWarningId(w.armyId);
      scene.current?.focusWarning(w);
      nav.open('warning');
    },
    [nav, syncNowIfStale],
  );
  const banner = useMemo(() => warningBanner(map, now, chooseWarning), [map, now, chooseWarning]);
  const warningModel = warningId
    ? warningSheet(map, warningId, now, {
        choose: chooseWarning,
        close: () => {
          dropWarning();
          nav.close('warning');
        },
        askAlly:
          defensivePartners(map, now).some(
            (id) => id !== map.warnings.find((w) => w.armyId === warningId)?.attackerKingdomId,
          ) &&
          !(map.aid ?? []).some(
            (aid) =>
              aid.side === 'defence' &&
              (aid.status === 'marching' || aid.status === 'defending') &&
              aid.targetRegionId === map.warnings.find((w) => w.armyId === warningId)?.regionId,
          )
            ? (w) => {
                dropWarning();
                nav.close('warning');
                openAid({
                  mode: 'request',
                  regionId: w.regionId,
                  regionName: regionNameOf(w.regionId),
                  unit: 'swordsman',
                  count: AID.maxTroops,
                });
              }
            : null,
        defend: (w) => {
          if (w.arrivesAt <= gameNow()) {
            setNow(gameNow());
            return;
          }
          if (
            map.myKingdomId &&
            map.regions.some((r) => r.id === w.regionId && r.ownerId === map.myKingdomId)
          )
            openEditor(w.regionId);
        },
      })
    : null;
  const watchFromStack = useCallback(
    (battleId: string, _itemId: string, why?: boolean) => openReplay(battleId, undefined, why),
    [openReplay],
  );
  const markSeenOne = useCallback((itemId: string) => markSeen([itemId]), [markSeen]);
  const openInboxFromStack = useCallback(() => {
    syncNowIfStale();
    setInboxOpen(true);
    nav.open('inbox');
  }, [nav, syncNowIfStale]);
  const regionIds = useMemo(() => map.regions.map((r) => r.id), [map.regions]);
  const focusOpenRegion = useCallback(
    (regionId: string) => {
      scene.current?.focusRegion(regionId);
      open(regionId);
    },
    [open],
  );
  // The guide tells the first battle; its card does not repeat it on the map.
  const guideResultId = guide.result?.id;
  const stackInbox = useMemo(() => {
    const items = inbox?.items.filter((i) => i.id !== guideResultId);
    return inbox && items
      ? { items, unseen: Math.max(0, inbox.unseen - (inbox.items.length - items.length)) }
      : inbox;
  }, [inbox, guideResultId]);
  const stack = useMemo(
    () => inboxStack(stackInbox, watchFromStack, markSeenOne, openInboxFromStack, regionIds, focusOpenRegion),
    [stackInbox, watchFromStack, markSeenOne, openInboxFromStack, regionIds, focusOpenRegion],
  );

  const ownTabs: OwnRegionTabsUi | undefined =
    selected && isMine && build && economy
      ? {
          tab: regionTab,
          onTab: (t) => {
            syncNowIfStale();
            setConfirmCancel(null);
            setExpandedSlot(null);
            setRegionTab(t);
          },
          ...(map.season.warRules
            ? {
                onRefill: (on: boolean) => {
                  if (busy) return;
                  setBusy(true);
                  api
                    .setRefill(roomId, selected, on)
                    .then(() => reload())
                    .then(() =>
                      say(on ? 'جنود من جوه هيكمّلوا الإقليم ده' : 'الإقليم ده مش هيجيله جنود لوحده', 'good'),
                    )
                    .catch((err: unknown) => say(errorMessage(err), 'bad'))
                    .finally(() => setBusy(false));
                },
              }
            : {}),
          buildUi: {
            suggestedSlot: (() => {
              const a = computeNextAction(map, now, dismissedAdvice);
              return a?.id === 'onboard:barracks' &&
                a.target.kind === 'region' &&
                a.target.regionId === selected
                ? (a.target.slot ?? null)
                : null;
            })(),
            economy,
            durationMultiplier: build.durationMultiplier ?? 1,
            faction: build.faction,
            color: mine?.color ?? 0,
            now,
            busy,
            expandedSlot,
            confirmCancel,
            onExpandSlot: (pos) => setExpandedSlot(pos),
            onOrder: (t, o) => orderTap.current(t, o),
            onCancelBuild: (q) => {
              if (q.status === 'in_progress' && confirmCancel !== q.id) {
                setConfirmCancel(q.id);
                return;
              }
              cancelBuildTap.current(q);
            },
            underAttack: map.warnings.some((w) => w.regionId === selected && w.arrivesAt > now),
            onDemolish: (t) => {
              const key = demolishKey(t.regionId, t.position);
              if (confirmCancel !== key) {
                setConfirmCancel(key);
                return;
              }
              void run(
                () => api.demolishSlot(roomId, { regionId: t.regionId, position: t.position }),
                () => `اتهدم: ${SLOT_BUILDING_DEFS[t.building].nameAr}. الخانة فضيت`,
              ).then((ok) => {
                // The order answers with the economy only; the empty slot comes with the map.
                if (ok) void reload().catch(() => undefined);
              });
            },
            onExplain: (text) => say(text, 'bad'),
            onOpenTrain: () => setRegionTab('train'),
          },
        }
      : undefined;

  const card = selected
    ? regionCardModel(
        map,
        selected,
        close,
        build,
        train,
        war,
        {
          ...(cardJump ? { scrollTo: cardJump } : {}),
          onJump: (id) => setCardJump((j) => ({ id, n: (j?.n ?? 0) + 1 })),
          onNoTroops: () => say('مفيش جنود هنا تهجم بيهم. درّب الأول', 'bad'),
        },
        politics,
        ownTabs,
        aidBlocks,
        landmarkCard({
          map,
          regionId: selected,
          now,
          picked: castlePick,
          busy,
          onPick: setCastlePick,
          onAnnounce: (power) =>
            void run(
              () => api.chooseCastlePower(roomId, power),
              () => `أعلنت ${CASTLE_POWER_TEXT[power].name} للكل`,
            ).then((ok) => {
              setCastlePick(null);
              if (ok) void reload().catch(() => undefined);
            }),
        }),
      )
    : null;
  if (card && selected && buildTour && buildTour.length > 1 && buildTour.includes(selected))
    card.topBar = [
      ...(card.topBar ?? []),
      tourPager(buildTour, selected, (step) => {
        const next = tourStep(buildTour, selected, step);
        if (next) openTourStop(buildTour, next);
      }),
    ];
  const food = economy ? foodWarning(economy, now) : null;
  const eraSoon = map.finalStandings ? null : eraSoonText(map.season.eraPlan, now);
  const aidCall = aidCallText(map, now);
  const noteChips = useMemo(
    () => [
      ...(aidCall ? [{ label: aidCall, on: true, onTap: openInboxFromStack }] : []),
      ...(done ? [{ label: done, on: true }] : []),
      ...(food ? [{ label: food, on: true }] : []),
      ...(eraSoon ? [{ label: eraSoon }] : []),
    ],
    [aidCall, openInboxFromStack, done, food, eraSoon],
  );
  const openSeasonInfo = () => {
    setMenuOpen(false);
    setDecreeOpen(true);
    nav.swap('menu', 'decree');
  };

  // ---------------------------------------------------------------- overlays and the back gesture
  const armiesModel = armiesOpen
    ? myArmiesSheet({
        map,
        now,
        onFocusArmy: (a) => {
          closeArmies();
          if (a.status === 'idle' && a.regionId) {
            scene.current?.focusRegion(a.regionId);
            open(a.regionId, { tab: 'army' });
          } else {
            const loc = a.targetRegionId ?? a.to ?? a.regionId;
            if (loc) scene.current?.focusRegion(loc);
          }
        },
        onAssault: (id) => {
          closeArmies();
          openAssault(id);
        },
        onFocusRegion: (rid, tab) => {
          closeArmies();
          scene.current?.focusRegion(rid);
          open(rid, { tab });
        },
        onFocusWarning: (w) => {
          closeArmies();
          chooseWarning(w);
        },
        onClose: closeArmies,
      })
    : null;

  const menuModel = menuOpen
    ? {
        title: 'المزيد',
        maxHeight: 0.65,
        onClose: closeMenu,
        blocks: [
          {
            k: 'row' as const,
            title: `الموسم · ${roomName}`,
            subtitle: seasonMenuSubtitle(day, totalDays, map.rank, map.scoreV6?.points),
            value: '‹',
            h: 64,
            onTap: openSeasonInfo,
          },
          ...(map.beast && map.beast.stage !== 'omen' && !map.finalStandings
            ? [
                {
                  k: 'row' as const,
                  title: 'أم العقارب',
                  subtitle: beastRow(map.beast, now),
                  value: '‹',
                  h: 64,
                  onTap: () => {
                    closeMenu();
                    beastTap.current();
                  },
                },
              ]
            : []),
          ...(chargeState && !map.finalStandings
            ? [
                {
                  k: 'row' as const,
                  title: hasRuins ? 'الأطلال والعصور' : 'العصور',
                  subtitle: hasRuins
                    ? `${eraOfSeason(map.season, gameNow()).era.nameAr} · شحنات ${arDigits(chargeState.charges)} / 2`
                    : eraOfSeason(map.season, gameNow()).era.nameAr,
                  value: '‹',
                  h: 64,
                  onTap: () => {
                    closeMenu();
                    setRuinsOpen(true);
                    nav.open('ruins');
                  },
                },
              ]
            : []),
          {
            k: 'row' as const,
            title: 'المخزون',
            subtitle: 'الموارد، الإنتاج والأكل',
            value: '‹',
            h: 64,
            onTap: () => {
              closeMenu();
              if (!economy) return;
              setStockOpen(true);
              nav.open('stock');
            },
          },
          {
            k: 'row' as const,
            title: 'السوق',
            subtitle: 'اشتري وبيع موارد بالدهب',
            value: '‹',
            h: 64,
            onTap: () => {
              closeMenu();
              if (economy) openMarket();
            },
          },
          ...(mine
            ? [
                {
                  k: 'row' as const,
                  title: 'درع الغياب',
                  subtitle: timedActive(mine.shieldUntil ?? null, now) ? 'الدرع شغّال' : 'شغّله لو هتغيب',
                  value: '‹',
                  h: 64,
                  onTap: () => {
                    setMenuOpen(false);
                    setShieldOpen(true);
                    nav.swap('menu', 'shield');
                  },
                },
              ]
            : []),
          {
            k: 'row' as const,
            title: 'الإشعارات',
            subtitle: pushRow(pushState).subtitle,
            value: pushRow(pushState).value,
            h: 64,
            onTap: () => {
              closeMenu();
              openPush('menu');
            },
          },
          // Player feedback: music and sound effects switch here, in place (the menu stays open).
          ...audioRows(audio, 64),
          guideBookRow(() => {
            setMenuOpen(false);
            setGuideBook('list');
            nav.swap('menu', 'guidebook');
          }),
          replayGuideRow(() => {
            closeMenu();
            setReplayGuide(true);
          }),
          {
            k: 'row' as const,
            title: 'معركة تدريب',
            subtitle: 'اتعلم ترتّب جيشك مع سند، من غير خسارة',
            value: '‹',
            h: 64,
            onTap: () => {
              closeMenu();
              setArenaOpen(true);
              nav.open('arena');
            },
          },
          patchNotesRow(() => {
            setMenuOpen(false);
            setUpdatesOpen(true);
            nav.swap('menu', 'updates');
          }, 64),
          {
            k: 'row' as const,
            title: 'غرفك',
            subtitle: 'اخرج من الموسم لقايمة الغرف',
            value: '‹',
            h: 64,
            onTap: () => {
              // The only way out of the season: after the menu's own entry is gone, go to the rooms.
              setMenuOpen(false);
              nav.close('menu', onHome);
            },
          },
        ],
      }
    : null;

  // A full-screen opaque overlay (SeasonFinalCard, formation board, battle replay, training arena) hides
  // the map completely: stop its loop so the phone draws one scene, not two. Translucent modal sheets keep
  // the map awake so spotlight/camera flights stay smooth, then M2's renderOnDemand settles to idle.
  const mapCovered = !!(
    map.finalStandings ||
    attackSource ||
    formationFor ||
    replay ||
    arenaOpen ||
    assaults.shown ||
    beastCovers(beastPhase)
  );
  mapCoveredRef.current = mapCovered;
  useEffect(() => {
    setSeasonTimersPaused(mapCovered);
    if (!mapCovered) return;
    const sc = scene.current;
    const g = sc?.game;
    if (g) sleepGame(g);
    return () => {
      setSeasonTimersPaused(false);
      wakeGame(g ?? sc?.game);
    };
  }, [mapCovered]);

  // The ring's order buttons go off while a command is on its way; the work dock steps aside for sheets.
  useEffect(() => {
    scene.current?.setBusy(busy);
  }, [busy]);
  const dockHidden = !!(
    card ||
    march ||
    setupSheet ||
    armyModel ||
    armiesModel ||
    warningModel ||
    attackSource ||
    replay ||
    assaultId ||
    assaults.shown ||
    beastPhase ||
    armyOrder
  );
  useEffect(() => {
    scene.current?.setDockHidden(dockHidden);
  }, [dockHidden]);

  const anyModalOpen = !!(
    dockHidden ||
    menuOpen ||
    stockOpen ||
    marketOpen ||
    ruinsOpen ||
    shieldOpen ||
    decreeOpen ||
    pushMode ||
    away ||
    eraCard ||
    inboxOpen ||
    journalOpen ||
    diwanOpen ||
    messagesOpen ||
    updatesOpen ||
    guideBook ||
    resultOpen ||
    pactRegionId ||
    agreementPeer ||
    aidDraft
  );
  const rawAdvisorAction = useMemo(
    () => computeNextAction(map, now, dismissedAdvice),
    [map, now, dismissedAdvice],
  );
  // Only the automatic invitation is limited to starting kingdoms.
  const ownCount = map.regions.filter((r) => r.ownerId && r.ownerId === map.myKingdomId).length;
  const introVisible =
    (replayGuide || (guide.intro === null && !!economy && ownCount <= 3 && inboxLoaded)) &&
    !mapCovered &&
    !anyModalOpen;
  const eraClear = !mapCovered && !anyModalOpen && !introVisible && awaySettled;
  mapClearRef.current = eraClear;
  useEffect(() => {
    if (!eraClear) return;
    const t = window.setTimeout(() => scene.current?.showWaiting(), 400);
    return () => window.clearTimeout(t);
  }, [eraClear]);
  const eraNext = nextOpening(eraPlan, now)?.at ?? 0;
  useEffect(() => {
    if (!eraClear || !kid || map.finalStandings) return;
    const opened = unseenOpenings(safeStorage(), seasonId, eraPlan, gameNow());
    if (!opened.length) return;
    let t = 0;
    const show = () => {
      // Lands changing hands go first; the card would cover them.
      if (scene.current?.showingLand) {
        t = window.setTimeout(show, 500);
        return;
      }
      markOpeningsSeen(safeStorage(), seasonId, gameNow());
      setEraCard(opened);
      nav.open('era');
    };
    t = window.setTimeout(show, 900);
    return () => window.clearTimeout(t);
  }, [eraClear, eraNext, eraPlan, kid, map.finalStandings, nav, seasonId]);
  // News of the scorpion reaches the inbox before the map's own refresh: fetch the map as soon as it does.
  const beastNews = inbox?.items.find((i) => i.kind === 'beast')?.id;
  useEffect(() => {
    if (beastNews) void reload().catch(() => undefined);
  }, [beastNews, reload]);
  // The storm, her arrival and the end interrupt once each, when nothing else is on the screen.
  const beastFresh = !!kid && !map.finalStandings && beastNew(beastTold, map.beast);
  const beastStage = map.beast?.stage;
  useEffect(() => {
    if (!eraClear || !beastFresh || landShowing) return;
    const t = window.setTimeout(() => {
      const told = beastStage === 'omen' || beastStage === 'here';
      if (!told)
        setBeastTold(markBeastSeen(safeStorage(), mapRef.current.beast as NonNullable<typeof map.beast>));
      openBeastRef.current(told ? 'telling' : 'sheet');
    }, 1200);
    return () => window.clearTimeout(t);
  }, [eraClear, beastFresh, beastStage, landShowing]);
  // The first battle's report is kept from the inbox, so it is not lost when its card is marked read.
  useEffect(() => {
    const result = guideResult(inbox, guide);
    if (result) markGuide({ result });
  }, [inbox, guide, markGuide]);
  // An army at a border waits an hour: its line comes before any lesson or tip.
  const atBorder = rawAdvisorAction?.target.kind === 'assault' || rawAdvisorAction?.target.kind === 'defend';
  const lesson = useMemo<GuideStep | null>(() => computeGuideStep(map, guide, now), [map, guide, now]);
  const guideStep = atBorder ? null : lesson;
  // After the steps: one tip a visit, and never in the visit the steps were part of. The castle's power and a kingdom
  // still without an army come first.
  useEffect(() => {
    if (guideStep) setTipSpent(true);
  }, [!!guideStep]);
  const tip = useMemo<Tip | null>(
    () =>
      tipSpent ||
      atBorder ||
      guideStep ||
      !awaySettled ||
      /^(castle|onboard:(barracks|train)$)/.test(rawAdvisorAction?.id ?? '')
        ? null
        : nextTip(map, guide, {
            clock: seasonClock(),
            now,
            charges: hasRuins ? (chargeState?.charges ?? 0) : 0,
            only: visitTip,
          }),
    [
      tipSpent,
      atBorder,
      guideStep,
      awaySettled,
      rawAdvisorAction,
      map,
      guide,
      now,
      chargeState?.charges,
      hasRuins,
      visitTip,
    ],
  );
  const advisorVisible =
    !mapCovered && !anyModalOpen && !introVisible && !!(guideStep || tip || rawAdvisorAction);
  useEffect(() => {
    if (advisorVisible && tip) setVisitTip(tip.id);
  }, [advisorVisible, tip?.id]);
  const bubbleOn = !!(guideStep || tip);
  useEffect(() => {
    // The bars stand above the phone's home indicator, so the dock and the buttons clear it too.
    dockOffsetRef.current = (advisorVisible ? (bubbleOn ? 170 : 124) : 74) + safeInset('bottom');
    scene.current?.setDockBottomOffset(dockOffsetRef.current);
  }, [advisorVisible, bubbleOn]);
  const buildable = useMemo(() => buildableRegions(map, now), [map, now]);
  const seasonChip = seasonChipText(map.rank?.rank ?? null, map.season.endsAt - now);
  homeTap.current = {
    build: () => {
      const first = buildable[0];
      if (first) openTourStop(buildable, first);
    },
    season: () => {
      setDecreeOpen(true);
      nav.open('decree');
    },
  };
  const homeBuilders = economy && buildable.length && !guideStep ? freeBuilders(economy) : 0;
  useEffect(() => {
    homeUiRef.current = {
      builders: homeBuilders,
      season: map.finalStandings ? null : seasonChip,
      top: (economy ? 54 : 0) + safeInset('top'),
    };
    scene.current?.setHomeUi(homeUiRef.current);
  }, [homeBuilders, seasonChip, map.finalStandings, !!economy]);
  const guideRegion = advisorVisible && guideStep && !guideStep.until ? guideStep.regionId : null;
  guideRegionRef.current = guideRegion;
  useEffect(() => {
    scene.current?.setGuideRegion(guideRegion);
  }, [guideRegion]);
  // Nothing left to teach: the guide says goodbye once and the usual advisor takes over.
  const guideFinished =
    guide.intro === 'yes' && !guide.done && !lesson && guide.defended && !!economy && !map.finalStandings;
  useEffect(() => {
    if (!guideFinished) return;
    markGuide({ done: true });
    say('خلصت أول خطواتك. أي سؤال؟ «دليل اللعبة» في «المزيد».', 'good');
  }, [guideFinished]);
  useEffect(() => {
    if (!askGuideOff) return;
    const t = window.setTimeout(() => setAskGuideOff(false), 4000);
    return () => window.clearTimeout(t);
  }, [askGuideOff]);

  const activeBottomTab: BottomNavTab =
    menuOpen ||
    stockOpen ||
    marketOpen ||
    ruinsOpen ||
    shieldOpen ||
    decreeOpen ||
    pushMode ||
    updatesOpen ||
    guideBook ||
    arenaOpen
      ? 'more'
      : diwanOpen
        ? 'diwan'
        : inboxOpen || journalOpen || messagesOpen
          ? 'news'
          : armiesOpen
            ? 'armies'
            : 'map';

  const unreadMessages = messages.view?.unread ?? 0;
  const unreadRef = useRef(unreadMessages);
  unreadRef.current = unreadMessages;
  const inboxRef = useRef(inbox);
  inboxRef.current = inbox;
  const handleBottomTab = useCallback(
    (tab: BottomNavTab) => {
      if (tab === 'map') {
        scene.current?.goHome();
        return;
      }
      syncNowIfStale();
      if (tab === 'diwan') {
        setDiwanOpen(true);
        nav.open('diwan');
        return;
      }
      if (tab === 'armies') {
        setArmiesOpen(true);
        nav.open('armies');
        return;
      }
      if (tab === 'news') {
        if (bellBadge(inboxRef.current) + aidCalls(mapRef.current, gameNow()).length > 0) {
          setInboxOpen(true);
          nav.open('inbox');
          void checkInbox().catch(() => undefined);
        } else if (unreadRef.current > 0) {
          setMessagesOpen(true);
          nav.open('messages');
        } else {
          openJournal.current();
        }
        return;
      }
      setMenuOpen(true);
      nav.open('menu');
    },
    [checkInbox, nav, syncNowIfStale],
  );

  const openStock = useCallback(() => {
    syncNowIfStale();
    setStockOpen(true);
    nav.open('stock');
  }, [nav, syncNowIfStale]);
  const hudModel = useMemo<PanelModel | null>(
    () => (economy ? { blocks: [hudBlock(economy, openStock)] } : null),
    [economy, openStock],
  );

  const pickingRegion = !!(regionPicker || (march && !march.target) || armyOrder?.kind === 'move');
  const noteVisible =
    !mapCovered &&
    !pickingRegion &&
    !warningId &&
    // While a land changes hands its ribbon has this place; the news follows it.
    !landShowing &&
    (noteChips.length > 0 || !!decreeNote || !!banner || (stack.length > 0 && !anyModalOpen));
  const noteModel = useMemo<PanelModel>(
    () => ({
      ...(done ? { entrance: true } : {}),
      blocks: [
        // Only short-lived notes here; the season, day, rank and decree live in the menu (player feedback).
        ...(noteChips.length ? [{ k: 'chips' as const, items: noteChips }] : []),
        ...(decreeNote ? [decreeNoteBlock(decreeNote, dismissDecreeNote)] : []),
        ...(banner ? [banner] : []),
        ...(anyModalOpen ? [] : stack),
      ],
    }),
    [done, noteChips, decreeNote, dismissDecreeNote, banner, stack, anyModalOpen],
  );
  const everHadNote = useRef(false);
  if (noteVisible) everHadNote.current = true;
  const lastNoteModel = useRef<PanelModel>(EMPTY_PANEL_MODEL);
  if (noteVisible) lastNoteModel.current = noteModel;

  const advisorActionRef = useRef(rawAdvisorAction);
  advisorActionRef.current = rawAdvisorAction;
  const onAdvisorTap = useCallback(() => {
    const act = advisorActionRef.current;
    if (!act) return;
    const tg = act.target;
    scene.current?.focusRegion(tg.regionId);
    if (tg.kind === 'assault') return assaultRef.current?.open(tg.assaultId);
    if (tg.kind === 'defend') return assaultRef.current?.defend(tg.regionId);
    if (tg.kind === 'region') {
      open(tg.regionId, {
        tab: tg.tab,
        ...(tg.slot !== undefined ? { slot: tg.slot } : {}),
      });
    } else {
      open(tg.regionId);
    }
  }, [open]);
  const onAdvisorDismiss = useCallback(() => {
    const act = advisorActionRef.current;
    if (!act) return;
    setDismissedAdvice((prev) => {
      const next = new Set(prev);
      next.add(act.id);
      return next;
    });
  }, []);
  const guideStepRef = useRef(guideStep);
  guideStepRef.current = guideStep;
  const openTraining = useCallback(() => {
    if (mapRef.current.season.assault) {
      markGuide({ battle: true });
      assaultRef.current?.practise(assault.ARMY);
      return;
    }
    setArenaOpen(true);
    nav.open('arena');
  }, [nav, markGuide]);
  const onGuideTap = useCallback(() => {
    const step = guideStepRef.current;
    if (!step) return;
    if (step.id.endsWith('_wait') && !guideRef.current.battle) {
      openTraining();
      return;
    }
    scene.current?.focusRegion(step.regionId);
    if (step.id === 'march_wait') return;
    if (step.id === 'result') {
      setResultOpen(true);
      nav.open('guideresult');
      return;
    }
    if (step.id === 'attack') open(step.regionId);
    else
      open(step.regionId, {
        tab:
          step.id.startsWith('barracks') || step.id === 'site'
            ? 'build'
            : step.id === 'defence'
              ? 'army'
              : 'train',
        ...(step.slot !== undefined ? { slot: step.slot } : {}),
      });
  }, [open, openTraining, nav]);
  /** The report was read: a win leads to the next land, a loss back to the barracks. */
  const guideResultDone = () => {
    const { result } = guideRef.current;
    if (!result) return;
    markGuide(resultSeen(result));
    if (inboxRef.current?.items.some((i) => i.id === result.id)) markSeen([result.id]);
  };
  const closeResult = () => {
    setResultOpen(false);
    nav.close('guideresult');
    guideResultDone();
  };
  const tipRef = useRef(tip);
  tipRef.current = tip;
  const onTipClose = useCallback(() => {
    const t = tipRef.current;
    setTipSpent(true);
    if (t) markGuide({ tips: [...guideRef.current.tips, t.id] });
  }, [markGuide]);
  const openMarketRef = useRef(openMarket);
  openMarketRef.current = openMarket;
  const onTipTap = useCallback(() => {
    const t = tipRef.current;
    if (!t) return;
    onTipClose();
    setTipFollowed(t);
    if (t.id === 'market') openMarketRef.current();
    else if (t.id === 'ruins') {
      setRuinsOpen(true);
      nav.open('ruins');
    } else if (t.id === 'shield') {
      setShieldOpen(true);
      nav.open('shield');
    } else if (t.regionId) {
      scene.current?.focusRegion(t.regionId);
      open(t.regionId, t.id === 'trap' ? { tab: 'army' } : undefined);
    }
  }, [nav, onTipClose, open]);
  const askGuideOffRef = useRef(askGuideOff);
  askGuideOffRef.current = askGuideOff;
  const onGuideSkip = useCallback(() => {
    if (!askGuideOffRef.current) {
      setAskGuideOff(true);
      return;
    }
    setAskGuideOff(false);
    // Its battle card goes back to the usual place.
    markGuide({ done: true, result: null });
  }, [markGuide]);
  const advisorModel = useMemo<PanelModel>(
    () =>
      guideStep
        ? {
            blocks: [
              guideBubble(guideStep, {
                asking: askGuideOff,
                battle: guideStep.id.endsWith('_wait') && !guide.battle,
                onTap: onGuideTap,
                onSkip: onGuideSkip,
              }),
            ],
          }
        : tip
          ? { blocks: [tipBubble(tip, { onTap: onTipTap, onClose: onTipClose })] }
          : rawAdvisorAction
            ? { blocks: [advisorPillBlock(rawAdvisorAction, onAdvisorTap, onAdvisorDismiss)] }
            : EMPTY_PANEL_MODEL,
    [
      guideStep,
      tip,
      onTipTap,
      onTipClose,
      askGuideOff,
      guide.battle,
      onGuideTap,
      onGuideSkip,
      rawAdvisorAction,
      onAdvisorTap,
      onAdvisorDismiss,
    ],
  );
  const everHadAdvisor = useRef(false);
  const hasAdvice = !!(guideStep || tip || rawAdvisorAction);
  if (hasAdvice) everHadAdvisor.current = true;
  const lastAdvisorModel = useRef<PanelModel>(EMPTY_PANEL_MODEL);
  if (hasAdvice) lastAdvisorModel.current = advisorModel;
  // While a guide step is on, the open sheet shows Sanad's line and lights the control to press.
  const guidedCard =
    card && guideStep && selected === guideStep.regionId && !busy
      ? withHint(
          card,
          regionHint(card, guideStep, {
            tab: regionTab,
            expandedSlot,
            unit: unitV6,
            count,
            season: map.season,
            now,
          }),
        )
      : card && tipFollowed && selected === tipFollowed.regionId && !busy
        ? withHint(card, tipHint(card, tipFollowed.id))
        : card;
  const guidedPact = (m: PanelModel): PanelModel =>
    tipFollowed?.id === 'pact' && pactRegionId === tipFollowed.regionId && !politicsBusy
      ? withHint(m, pactHint(m, pactChoice(map, seasonClock(), now), beforeWar(map, now)))
      : m;
  const guidedSetup =
    setupSheet && guideStep?.id === 'attack' && march?.target === guideStep.regionId && !busy
      ? withHint(
          setupSheet,
          marchHint(setupSheet, countTotal(march.counts), guideStep.send ?? 0, {
            confirming: !!march.confirmEmpty,
            beforeWar: beforeWar(map, now),
            prepGold: map.season.battleKit ? BATTLE_KIT.preps.war_drums.gold : null,
          }),
        )
      : setupSheet;

  const activeWarnCount = activeWarnings(map, now).length;
  const newsBadge = bellBadge(inbox) + aidCalls(map, now).length + unreadMessages;
  const pushOff = pushIsOff(pushState);
  const bottomNavModel = useMemo<PanelModel>(
    () => ({
      blocks: [
        bottomNavBlock({
          active: activeBottomTab,
          warningCount: activeWarnCount,
          newsBadge,
          pushOff,
          onTab: handleBottomTab,
        }),
      ],
    }),
    [activeBottomTab, activeWarnCount, newsBadge, pushOff, handleBottomTab],
  );

  return (
    <div className="world-map-wrap season-map">
      <AtlasCanvas
        makeScene={makeScene}
        sceneRef={scene}
        label={map.finalStandings ? roomName : `خريطة ${roomName}`}
      />
      {map.finalStandings ? (
        <SeasonFinalCard
          standings={map.finalStandings}
          {...(map.finalStory ? { story: map.finalStory } : {})}
          {...(map.nextSeason ? { nextSeason: map.nextSeason } : {})}
          roomId={roomId}
          roomName={roomName}
          isOwner={isOwner}
          onLobby={onLobby}
          onHome={onHome}
        />
      ) : (
        <>
          {hudModel && (
            <div style={mapCovered ? HIDDEN_FLOAT_STYLE : undefined}>
              <PanelCanvas mode="float" className="season-hud-host" label="المخزون" model={hudModel} />
            </div>
          )}
          {everHadNote.current && (
            <div style={noteVisible ? undefined : HIDDEN_FLOAT_STYLE}>
              <PanelCanvas
                mode="float"
                className={`map-note-host${economy ? ' under-hud' : ''}${seasonChip ? ' under-season' : ''}`}
                label="الموسم"
                model={noteVisible ? noteModel : lastNoteModel.current}
              />
            </div>
          )}
          {everHadAdvisor.current && (
            <div style={advisorVisible ? undefined : HIDDEN_FLOAT_STYLE}>
              <PanelCanvas
                mode="float"
                className="season-advisor-host"
                label="الخطوة الجاية"
                model={hasAdvice ? advisorModel : lastAdvisorModel.current}
              />
            </div>
          )}
          <div style={mapCovered || pickingRegion ? HIDDEN_FLOAT_STYLE : undefined}>
            <PanelCanvas
              mode="float"
              className="season-bottom-nav-host"
              label="شريط التنقل"
              model={bottomNavModel}
            />
          </div>
          {(regionPicker || (march && !march.target)) && (
            <PanelCanvas
              mode="float"
              className="map-dock-host region-picker-host"
              label="اختار الإقليم من الخريطة"
              model={{
                ...(toast ? { toast } : {}),
                blocks: [
                  {
                    k: 'card',
                    children: [
                      {
                        k: 'text',
                        text:
                          regionPicker === 'transfer'
                            ? 'اختار من الخريطة إقليم منوّر بالدهبي تنقل له القوات.'
                            : regionPicker === 'attack-source'
                              ? 'اختار من الخريطة إقليم منوّر بالدهبي تطلّع منه القوات.'
                              : regionPicker === 'redirect'
                                ? 'اختار إقليم منوّر ترجع له أو تهجم عليه.'
                                : 'اختار على الخريطة الأرض اللي هتهجم عليها (المنوّرة بالدهبي).',
                        size: 15,
                      },
                    ],
                  },
                  {
                    k: 'row',
                    title: regionPicker ? 'رجوع' : 'إلغاء الهجوم',
                    value: '‹',
                    h: 44,
                    onTap: regionPicker ? () => closeRegionPicker() : endMarch,
                  },
                ],
              }}
            />
          )}
          {moveOrderPanel && (
            <PanelCanvas mode="float" className="map-dock-host" label="تحريك الجيش" model={moveOrderPanel} />
          )}
          {!regionPicker && orderModel && (
            <PanelCanvas mode="modal" label="الجيش" model={{ ...orderModel, ...(toast ? { toast } : {}) }} />
          )}
          {introVisible && (
            <PanelCanvas
              mode="modal"
              label="أهلًا بيك"
              model={introSheet({
                days: totalDays,
                onStart: () => {
                  const next = startGuide(guide, replayGuide);
                  setReplayGuide(false);
                  setGuide(next);
                  if (!next.battle) openTraining();
                },
                onSkip: () => {
                  if (replayGuide) setReplayGuide(false);
                  else markGuide({ intro: 'skip' });
                },
              })}
            />
          )}
          {arenaOpen && (
            <TrainingBattle
              nextLabel="كمّل"
              onClose={() => {
                markGuide({ battle: true });
                closeArena();
              }}
            />
          )}
          {!regionPicker && guidedSetup && (
            <PanelCanvas mode="modal" label="هجوم" model={{ ...guidedSetup, ...(toast ? { toast } : {}) }} />
          )}
          {armyModel && !card && (
            <PanelCanvas mode="modal" label="الجيش" model={{ ...armyModel, ...(toast ? { toast } : {}) }} />
          )}
          {warningModel && <PanelCanvas mode="modal" label="إنذار الهجوم" model={warningModel} />}
          {attackSource && (
            <FormationEditorV6
              key={attackEdit?.armyId ?? 'draft'}
              roomId={roomId}
              regionId={attackEdit?.armyId ?? 'attack'}
              color={mine?.color ?? 0}
              attack={attackSource}
              battlePlan={!!map.season.battlePlan}
              navBack={(fn) => (editorBack.current = fn)}
              onClose={closeEditor}
              onBarracks={closeEditor}
            />
          )}
          {assaults.shown ? (
            <AssaultGame shown={assaults.shown} />
          ) : (
            assaultView && (
              <PanelCanvas
                mode="modal"
                label="المعركة"
                model={{
                  ...waitingSheet(assaultView),
                  ...(toast ? { toast } : {}),
                }}
              />
            )
          )}
          {replay && den.isDenLog(replay.battle.log) ? (
            <PanelCanvas
              mode="modal"
              label="نتيجة الاقتحام"
              model={denResult(replay.battle, replay.battle.log, { label: 'تمام', go: closeReplay })}
            />
          ) : null}
          {replay && !assault.isAssaultLog(replay.battle.log) && !den.isDenLog(replay.battle.log) && (
            <ReplayPlayerV6
              battle={replay.battle}
              log={replay.battle.log}
              viewer={replay.viewer === 'attacker' || replay.viewer === 'defender' ? replay.viewer : null}
              onClose={closeReplay}
            />
          )}
          {formationFor && (
            <FormationEditorV6
              roomId={roomId}
              regionId={formationFor}
              battlePlan={!!map.season.battlePlan}
              color={mine?.color ?? 0}
              {...(expedition && map.season.battleKit
                ? {
                    defenceKit: {
                      gold: () => goldInStock(map, gameNow()),
                      free: expedition.freeKits ?? 0,
                      onSave: async (rId: string, kit: RegionKit) => {
                        await api.expedition(roomId, {
                          revision: mapRef.current.expedition?.revision ?? expedition.revision,
                          action: { kind: 'defence_kit', regionId: rId, kit },
                        });
                        await reload().catch(() => undefined);
                      },
                    },
                  }
                : {})}
              {...(expedition && !map.season.battleKit
                ? {
                    defenceTrap: {
                      open: eraOfSeason(map.season, gameNow()).era.trapsAndRelicsOpen,
                      charges: expedition.trapCharges,
                      onPlace: async (rId, trap) => {
                        await sendExpedition({ kind: 'place_trap', regionId: rId, trap });
                      },
                    },
                  }
                : {})}
              {...(guideStep?.id === 'defence' && guideStep.regionId === formationFor
                ? { onGuided: () => markGuide({ defended: true }) }
                : {})}
              navBack={(fn) => (editorBack.current = fn)}
              onClose={closeEditor}
              onBarracks={() => {
                closeEditor();
                say('الثكنة في كارت الإقليم: درّب من هنا', 'info');
              }}
            />
          )}
          {armiesModel && (
            <PanelCanvas mode="modal" label="جيوشك" model={{ ...armiesModel, ...(toast ? { toast } : {}) }} />
          )}
          {menuModel && <PanelCanvas mode="modal" label="المزيد" model={menuModel} />}
          {upgradesOpen && isCombatV6() && map.economy && (
            <PanelCanvas
              mode="modal"
              className="panel-above"
              label="تطوير الجنود"
              model={{
                ...upgradeSheetV6({
                  season: map.season,
                  economy: map.economy,
                  now,
                  levels: levelsV6.levels,
                  upgrade: levelsV6.upgrade,
                  busy,
                  color: mine?.color ?? 0,
                  onStart: startUpgrade,
                  onExplain: (text) => say(text, 'bad'),
                  close: closeUpgrades,
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {shieldOpen && mine && (
            <PanelCanvas
              mode="modal"
              label="درع الغياب"
              model={{
                ...shieldSheet(
                  mine.shieldUntil,
                  map.shieldHoursLeft ?? shieldRemaining(0, seasonClock()),
                  now,
                  politicsBusy,
                  (action) =>
                    void runPolitics(
                      () => api.changeShield(roomId, action),
                      action === 'activate' ? 'درع الغياب اشتغل' : 'درع الغياب انتهى',
                      undefined,
                      action === 'activate' ? 'confirm' : undefined,
                    ),
                  () => {
                    setShieldOpen(false);
                    nav.close('shield');
                  },
                ),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {agreementPeer && (
            <PanelCanvas
              mode="modal"
              label="الاتفاقات"
              model={{
                ...agreementSheet({
                  map,
                  now,
                  peerId: agreementPeer,
                  agreements: agreements.filter((offer) => agreementPartner(offer) === agreementPeer),
                  editor: agreementEditor,
                  busy: politicsBusy,
                  edit: setAgreementEditor,
                  close: closeAgreements,
                  submit: ({ terms, counter }) =>
                    void runPolitics(
                      () =>
                        counter
                          ? api.respondToRoomAgreement(roomId, counter.id, {
                              action: 'counter',
                              terms,
                              revision: counter.revision,
                            })
                          : api.proposeRoomAgreement(roomId, { otherKingdomId: agreementPeer, terms }),
                      'العرض اتبعت',
                      () => setAgreementEditor(null),
                      'confirm',
                    ),
                  respond: (offer, action) =>
                    void runPolitics(
                      () =>
                        api.respondToRoomAgreement(roomId, offer.id, { action, revision: offer.revision }),
                      action === 'accept' ? 'الاتفاق اتقبل' : 'العرض اترفض',
                      undefined,
                      'confirm',
                    ),
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {aidDraft && (
            <PanelCanvas
              mode="modal"
              label="جنود الحليف"
              model={{
                ...aidSheet(
                  aidDraft,
                  map,
                  now,
                  politicsBusy,
                  setAidDraft,
                  (order) => {
                    const force = {
                      ...(order.armyId ? { armyId: order.armyId } : { targetRegionId: order.regionId }),
                      unit: order.unit,
                      count: order.count,
                    };
                    void runPolitics(
                      () =>
                        order.mode === 'request'
                          ? api.requestRoomAid(roomId, { ...force, allyId: order.partyId })
                          : api.dispatchRoomAid(roomId, { ...force, fromRegionId: order.partyId }),
                      order.mode === 'request' ? 'الطلب وصل لحليفك' : 'جنودك في الطريق لحليفك',
                      closeAid,
                      'confirm',
                    );
                  },
                  closeAid,
                ),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {pactRegionId && pactOwner && (
            <PanelCanvas
              mode="modal"
              label="العهود"
              model={{
                ...guidedPact(
                  pactSheet(
                    pactOwner.name,
                    myPact,
                    now,
                    politicsBusy,
                    pactKind,
                    setPactKind,
                    (hours, kind) =>
                      void runPolitics(
                        () => api.offerRoomPact(roomId, { regionId: pactRegionId, hours, kind }),
                        'طلب العهد اتبعت',
                        () => {
                          setTipFollowed(null);
                          setPactRegionId(null);
                          nav.close('pact');
                        },
                        'confirm',
                      ),
                    () => {
                      if (myPact)
                        void runPolitics(
                          () => api.actOnRoomPact(roomId, myPact.id, 'cancel'),
                          'إخطار الفسخ اتبعت',
                        );
                    },
                    () => {
                      setPactRegionId(null);
                      nav.close('pact');
                    },
                  ),
                ),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {decreeOpen && (
            <PanelCanvas
              mode="modal"
              label="الموسم"
              model={seasonInfoSheet({
                roomName,
                day,
                totalDays,
                rank: map.rank ?? null,
                scoreV6: map.scoreV6 ?? null,
                landmarks: !!map.landmarks,
                decree: map.decree ?? null,
                era: map.finalStandings ? [] : eraBlocks(map.season, now),
                onClose: () => {
                  setDecreeOpen(false);
                  nav.close('decree');
                },
              })}
            />
          )}
          {pushMode && (
            <PanelCanvas
              mode="modal"
              label="الإشعارات"
              model={{
                ...pushSheet({
                  state: pushState,
                  busy: pushBusy,
                  prompt: pushMode === 'prompt',
                  level: pushLevel,
                  onEnable: turnOnPush,
                  onLevel: pickPushLevel,
                  onDisable: turnOffPush,
                  onLater: closePush,
                  onClose: closePush,
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {eraCard && (
            <PanelCanvas
              mode="modal"
              label="العصر الجديد"
              model={eraSheet(eraCard, map.season, now, closeEra)}
            />
          )}
          {away && (
            <PanelCanvas
              mode="modal"
              label="وإنت غايب"
              model={awaySheet(away, { onGo: goAway, onClose: closeAway })}
            />
          )}
          {inboxOpen && (
            <PanelCanvas
              mode="modal"
              label="الواردات"
              model={{
                ...inboxSheet(inbox, inboxLoaded, {
                  watch: (battleId, _itemId, why) =>
                    nav.close('inbox', () => (setInboxOpen(false), openReplay(battleId, undefined, why))),
                  ok: (itemId) => markSeen([itemId]),
                  okAll: () => markSeen(),
                  now,
                  politicsBusy,
                  actions: [
                    ...agreements
                      .filter(
                        (offer) =>
                          offer.status === 'offered' &&
                          offer.expiresAt > now &&
                          offer.awaitingId === myKingdomId,
                      )
                      .map((offer) => ({
                        title: agreementTitle(offer.terms),
                        detail: agreementDetail(offer.terms),
                        label: 'راجع العرض',
                        open: () =>
                          nav.close('inbox', () => {
                            setInboxOpen(false);
                            openAgreements(agreementPartner(offer));
                          }),
                      })),
                    // A request needs an answer; soldiers already sent are followed in جيوشي and on the land.
                    ...aidCalls(map, now).map((aid) => ({
                      title: `${map.kingdoms.find((k) => k.id === aid.recipientId)?.name ?? 'حليفك'} بيطلب جنودك`,
                      detail: aidStatus(aid, map, now),
                      label: 'ابعت جنود',
                      open: () =>
                        nav.close('inbox', () => {
                          setInboxOpen(false);
                          aidUi.send(aid);
                        }),
                      refuse: () => aidUi.withdraw(aid),
                    })),
                  ],
                  actOnPact: (id, action) =>
                    void runPolitics(
                      () => api.actOnRoomPact(roomId, id, action),
                      action === 'accept' ? 'العهد اتعمل' : 'طلب العهد اترفض',
                      undefined,
                      action === 'accept' ? 'confirm' : undefined,
                    ),
                  onClose: closeInbox,
                  onSwitchJournal: () => {
                    setInboxOpen(false);
                    setJournalOpen(true);
                    nav.swap('inbox', 'journal');
                    loadJournals();
                  },
                  unreadMessages,
                  onSwitchMessages: () => switchToMessages('inbox'),
                  regionIds: map.regions.map((r) => r.id),
                  warningArmyIds: map.warnings.filter((w) => w.arrivesAt > now).map((w) => w.armyId),
                  goWarning: (armyId) =>
                    nav.close('inbox', () => {
                      setInboxOpen(false);
                      const warning = mapRef.current.warnings.find(
                        (w) => w.armyId === armyId && w.arrivesAt > gameNow(),
                      );
                      if (warning) chooseWarning(warning);
                    }),
                  goRegion: (regionId) =>
                    nav.close('inbox', () => {
                      setInboxOpen(false);
                      scene.current?.focusRegion(regionId);
                      open(regionId);
                    }),
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {journalOpen && (
            <PanelCanvas
              mode="modal"
              label="الجرنال"
              model={{
                ...journalSheet(journals, journalError, {
                  open: journalUnfolded,
                  copied,
                  toggle: (id) =>
                    setJournalUnfolded((cur) => {
                      const next = new Set(cur);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    }),
                  watch: (token) => openSharedReplay(token),
                  copy: copyJournal,
                  onClose: closeJournal,
                  onSwitchInbox: () => {
                    setJournalOpen(false);
                    setInboxOpen(true);
                    nav.swap('journal', 'inbox');
                    void checkInbox().catch(() => undefined);
                  },
                  unreadMessages,
                  onSwitchMessages: () => switchToMessages('journal'),
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {messagesOpen && (
            <PanelCanvas
              mode="modal"
              label={messages.chat ? 'محادثة خاصة' : 'الرسايل'}
              model={{
                ...(messages.chat
                  ? chatSheet({
                      name: kingdomName(messages.chat.peerId),
                      chat: messages.chat,
                      now: gameNow(),
                      draft: messages.draft,
                      sending: messages.sending,
                      onDraft: messages.setDraft,
                      onSend: messages.send,
                      onOlder: messages.older,
                      onRetry: () => messages.chat && messages.retry(messages.chat.peerId),
                      onClose: closeChat,
                    })
                  : messagesSheet({
                      kingdoms: map.kingdoms,
                      myId: myKingdomId,
                      view: messages.view,
                      now: gameNow(),
                      onOpen: (id) => {
                        chatFromList.current = true;
                        messages.open(id);
                      },
                      onClose: closeMessages,
                      onSwitchInbox: () => {
                        setMessagesOpen(false);
                        setInboxOpen(true);
                        nav.swap('messages', 'inbox');
                        void checkInbox().catch(() => undefined);
                      },
                      onSwitchJournal: () => {
                        setMessagesOpen(false);
                        setJournalOpen(true);
                        nav.swap('messages', 'journal');
                        loadJournals();
                      },
                      onSwitchDiwan: () => {
                        setMessagesOpen(false);
                        setDiwanOpen(true);
                        nav.swap('messages', 'diwan');
                      },
                    })),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {guideBook && (
            <PanelCanvas
              mode="modal"
              label="دليل اللعبة"
              model={guideBookSheet({
                map,
                now,
                page: guideBook === 'list' ? null : guideBook,
                tipsOn: !guide.tipsOff,
                onPage: (p) => setGuideBook(p ?? 'list'),
                onTips: () => markGuide({ tipsOff: !guideRef.current.tipsOff }),
                onClose: closeGuideBook,
              })}
            />
          )}
          {resultOpen && guide.result && !replay && (
            <PanelCanvas
              mode="modal"
              label="نتيجة معركتك"
              model={resultSheet(guide.result, {
                points: map.scoreV6?.points ?? null,
                racePoints: beforeWar(map, now) && ownCount > startLands(map) ? ERA_RULES.landRace.points : 0,
                onWatch: () => {
                  if (guide.result?.battleId) openReplay(guide.result.battleId);
                },
                onNext: closeResult,
              })}
            />
          )}
          {updatesOpen && (
            <PanelCanvas mode="modal" label="إيه الجديد" model={patchNotesSheet(closeUpdates)} />
          )}
          {diwanOpen && (
            <PanelCanvas
              mode="modal"
              label={book ? 'سجل الملوك' : 'الديوان'}
              model={{
                ...(book
                  ? bookOfKingsSheet({ book: book.view, error: book.error, onClose: () => setBook(null) })
                  : diwanSheet({
                      map,
                      now,
                      inbox,
                      journalRanking: journals?.[0]?.ranking ?? null,
                      onSelectKingdom: onSelectDiwanKingdom,
                      onClose: closeDiwan,
                      onBookOfKings: openBook,
                    })),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {economy && stockOpen && !card && (
            <PanelCanvas
              mode="modal"
              label="المخزون"
              model={stockSheet(economy, closeStock, () => {
                closeStock();
                openMarket();
              })}
            />
          )}
          <BeastEvent
            roomId={roomId}
            view={map.beast}
            phase={beastPhase}
            onPhase={setBeastPhase}
            onSeen={beastWasSeen}
            onClose={closeBeast}
            scene={scene}
            me={map.myKingdomId}
            nameOf={kingdomName}
            say={beastSay}
            reload={reload}
            {...(toast ? { toast } : {})}
          />
          {ruinsOpen && !card && !replay && !ruinEditor && expedition && chargeState && (
            <PanelCanvas
              mode="modal"
              label={hasRuins ? 'الأطلال والعصور' : 'العصور'}
              model={{
                ...(puzzle
                  ? ruinPlan(
                      puzzle,
                      ruinDraft,
                      () => {
                        setRuinEditor(puzzle);
                        nav.open('editor');
                      },
                      () =>
                        void sendExpedition({ kind: 'fight', puzzleId: puzzle.id, squads: [...ruinDraft] }),
                      () => setPuzzle(null),
                      politicsBusy || !chargeState.charges,
                      map.season.battleKit,
                    )
                  : ruinsSheet({
                      eraState: eraOfSeason(map.season, gameNow()),
                      ...(map.season.battleKit ? { kit: { free: expedition.freeKits ?? 0 } } : {}),
                      charges: chargeState,
                      ruins: hasRuins,
                      unlockedRelics: expedition.unlockedRelics,
                      selectedRelic: expedition.selectedRelic,
                      clearedRuins: expedition.clearedRuins,
                      onSelectRelic: (relic) => void sendExpedition({ kind: 'equip', relic }),
                      onAttackRuin: (p) => {
                        setPuzzle(p);
                        setRuinDraft(autoFormationRanks(p.playerRoster, p.terrain));
                      },
                      onClose: () => {
                        setRuinsOpen(false);
                        nav.close('ruins');
                      },
                    })),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {economy && marketOpen && !card && (
            <PanelCanvas
              mode="modal"
              label="السوق"
              model={{
                ...marketSheet({
                  economy,
                  market,
                  now: gameNow(),
                  quantity: marketQty,
                  busy,
                  setQuantity: setMarketQty,
                  trade: tradeAtMarket,
                  onClose: closeMarket,
                }),
                ...(toast ? { toast } : {}),
              }}
            />
          )}
          {card && !messagesOpen && !agreementPeer && !aidDraft && !(pactRegionId && pactOwner) && (
            <PanelCanvas
              mode="modal"
              model={{ ...(guidedCard ?? card), ...(toast ? { toast } : {}) }}
              label={card.blocks[0]?.k === 'title' ? card.blocks[0].text : 'الإقليم'}
            />
          )}
        </>
      )}
    </div>
  );
}
