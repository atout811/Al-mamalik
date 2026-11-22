import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { currentAmount, describeLateGame, POINTS, RESOURCES, type ResourceId } from '@mamalik/shared';
import { api, type MapView, type Me } from './api.ts';
import { DEMO } from './demo.ts';
import { errorMessage, formatCompact } from './format.ts';
import { PLAYTEST_CLIENT, playtestToken } from './playtest.ts';
import type { ArmySheet } from './screens/Army.tsx';
import { Command } from './screens/Command.tsx';
import { Login } from './screens/Login.tsx';
import { Journal } from './screens/Journal.tsx';
import { Notifications } from './screens/Notifications.tsx';
import { Account, Profile } from './screens/Profile.tsx';
import { Seasons } from './screens/Seasons.tsx';
import { supabase } from './supabase.ts';
import { HudCanvas, type HudData, type HudView } from './ui/hud/HudCanvas.tsx';
import { LoadingScreen } from './ui/LoadingScreen.tsx';
import { PanelCanvas } from './ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from './ui/panel/shared.ts';
import { play } from './ui/sound.ts';
import { useKingdom } from './useKingdom.ts';
import { ResourceDetails } from './screens/Guidance.tsx';
import { MomentNotice } from './ui/MomentNotice.tsx';
import { useMoments } from './ui/useMoments.ts';
import { TabBar, type TabId } from './ui/nav/TabBar.tsx';
import { ReturnCard } from './ui/ReturnCard.tsx';
import { useAway } from './ui/useAway.ts';
import { summaryFromMoments, type AwayTarget } from './ui/away.ts';
import { LiveBattle } from './replay/LiveBattle.tsx';
import { ReplayPlayer } from './replay/ReplayPlayer.tsx';
import { isSiegeLog } from './replay/state.ts';
import type { MapCommand, MapSheet } from './screens/WorldMapScreen.tsx';
import type { CapitalSheet } from './screens/CapitalScreen.tsx';
const CapitalScreen = lazy(() =>
  import('./screens/CapitalScreen.tsx').then((m) => ({ default: m.CapitalScreen })),
);
const WorldMapScreen = lazy(() =>
  import('./screens/WorldMapScreen.tsx').then((m) => ({ default: m.WorldMapScreen })),
);
const Politics = lazy(() => import('./screens/Politics.tsx').then((m) => ({ default: m.Politics })));

type Overlay =
  | { kind: 'menu' | 'pull' }
  | { kind: 'resource'; id: ResourceId }
  | { kind: 'map'; sheet: MapSheet }
  | { kind: 'capital'; sheet: CapitalSheet }
  | { kind: 'command'; sheet: ArmySheet }
  | { kind: 'replay' | 'live'; battleId: string };

/** Full-screen frame used before the player has a kingdom: the screen itself is a Phaser panel. */
function TitleScreen({ children }: { children: ReactNode }) {
  return (
    <main className="game title-screen">
      <div className="stage">
        <div className="screen page">{children}</div>
      </div>
    </main>
  );
}

/** A title-screen message card (errors, missing setup) with an optional retry button. */
function TitleNote({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <PanelCanvas
      model={{
        blocks: [
          ...TITLE_LEAD,
          {
            k: 'card',
            children: [
              { k: 'text', text, tone: 'bad' },
              ...(retry ? [{ k: 'button' as const, label: 'جرب تاني', onTap: retry }] : []),
            ],
          },
        ],
      }}
    />
  );
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(DEMO ? ({} as Session) : undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kingdomId, setKingdomId] = useState<string | null>(null);
  const [view, setView] = useState<HudView>(() => {
    // Playtest media capture and the demo open a screen directly: ?playtest=bot1&view=capital, ?demo&view=capital
    const wanted = PLAYTEST_CLIENT || DEMO ? new URLSearchParams(location.search).get('view') : null;
    return wanted === 'capital' ? 'capital' : 'map';
  });
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [mapCommand, setMapCommand] = useState<MapCommand | null>(null);
  const [politicalRival, setPoliticalRival] = useState<string | null>(null);
  const [mapData, setMapData] = useState<MapView | null>(null);
  const [mapDrawn, setMapDrawn] = useState(false);
  const [townDrawn, setTownDrawn] = useState(false);
  /** The capital scene is built on the first visit and then kept in memory (hidden), like the map. */
  const [townKept, setTownKept] = useState(false);

  useEffect(() => {
    if (!supabase || DEMO) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const loadMe = useCallback(() => {
    setError(null);
    api
      .me()
      .then((m) => {
        setMe(m);
        setKingdomId((id) => id ?? m.kingdoms[0]?.id ?? null);
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (playtestToken || session) loadMe();
    else setMe(null);
  }, [session, loadMe]);

  const k = useKingdom(me?.player ? kingdomId : null);
  const {
    active: moment,
    dismiss: dismissMoment,
    burst,
    clearBurst,
  } = useMoments(k.kingdom, mapData, k.serverNow);
  const burstSummary = useMemo(
    () => (burst && k.kingdom ? summaryFromMoments(burst, k.kingdom) : null),
    [burst, k.kingdom],
  );
  const away = useAway(k.kingdom, k.readNow, burstSummary, clearBurst);
  const setMapSheet = useCallback((sheet: MapSheet) => {
    setOverlay({ kind: 'map', sheet });
  }, []);
  const closeOverlay = () => setOverlay((current) => (current === overlay ? null : current));
  const goAway = (target: AwayTarget) => {
    if (target.kind === 'capital') go('capital');
    else if (target.kind === 'command') go('command');
    else if (target.kind === 'replay' || target.kind === 'live') setOverlay(target);
    else {
      go('map');
      if (target.kind === 'region') setMapCommand((c) => ({ regionId: target.regionId, n: (c?.n ?? 0) + 1 }));
      else setMapSheet({ kind: 'moves' });
    }
  };

  const openKingdom = (id: string) => {
    setKingdomId(id);
    setView('map');
    setMapDrawn(false);
    setMapData(null);
    setOverlay(null);
  };
  const go = (v: HudView) => {
    if (view !== v) play('page');
    setView(v);
    setOverlay(null);
  };
  const onDrawn = useCallback(() => setMapDrawn(true), []);
  const onTownDrawn = useCallback(() => setTownDrawn(true), []);
  // The capital is built on the first visit (loading screen until its first frame, never longer than 12 s)
  // and stays in memory afterwards, so coming back is instant.
  useEffect(() => {
    if (view !== 'capital') return;
    setTownKept(true);
    const t = window.setTimeout(() => setTownDrawn(true), 12_000);
    return () => window.clearTimeout(t);
  }, [view]);

  // Never leave the player on the loading screen if the map is slow or fails.
  useEffect(() => {
    if (mapDrawn || !kingdomId) return;
    const t = window.setTimeout(() => setMapDrawn(true), 25_000);
    return () => window.clearTimeout(t);
  }, [mapDrawn, kingdomId]);

  const kingdom = k.kingdom;
  const hud: HudData | null = useMemo(() => {
    if (!kingdom) return null;
    const mine = mapData?.scores.find((s) => s.kingdomId === mapData.myKingdomId);
    const daysLeft = mapData ? Math.max(0, Math.ceil((mapData.season.endsAt - k.now) / 86_400_000)) : 0;
    const late =
      mapData?.lateGame && mine
        ? describeLateGame(mapData.lateGame, mine, mapData.scores.length, mapData.myKingdomId, k.now)
        : null;
    return {
      name: kingdom.name,
      scoreLine:
        mapData && mine
          ? `المركز ${mine.rank} من ${mapData.scores.length} · ${mine.points} نقطة · باقي ${daysLeft} يوم${
              mine.catchUp ? ' · مساعدة آخر الترتيب شغالة' : mine.leader ? ' · انت المتصدر' : ''
            }`
          : '',
      population: `السكان ${kingdom.population}/${kingdom.populationCap}`,
      scoreHelp: [
        'إزاي بتتكسب النقط',
        `عاصمتك مستقلة آخر الموسم: ${POINTS.independentCapital}`,
        `كل تابع عندك: ${POINTS.perVassal}`,
        `إقليم نادر (دهب، خيول، حديد): ${POINTS.rareRegion}`,
        `إقليم عادي: ${POINTS.ordinaryRegion}`,
        `كل معركة تكسبها: ${POINTS.battleWon} (${Math.round(POINTS.battleWon * (mapData?.lateGame?.leaderBountyMultiplier ?? 1.5))} لو كسبت المتصدر)`,
        `كل ساعة تمسك فيها القلعة الكبرى: ${POINTS.citadelHour} (${POINTS.citadelHourLate} في آخر ${POINTS.citadelLateDays} أيام)`,
        ...(late
          ? [
              '',
              late.phase.ar,
              ...[late.citadel, late.catchUp, late.leader].flatMap((l) => (l ? [l.ar] : [])),
            ]
          : []),
        ...(mapData ? ['', ...mapData.scores.map((s) => `${s.rank}. ${s.name} — ${s.points}`)] : []),
      ].join('\n'),
      incoming: kingdom.incoming.length,
      resources: RESOURCES.map((r) => {
        const st = kingdom.resources[r.id];
        const have = currentAmount(st, k.now);
        return { id: r.id, have, cap: st.cap, label: formatCompact(have) };
      }),
      view,
    };
  }, [kingdom, mapData, k.now, view]);

  if (PLAYTEST_CLIENT && !playtestToken) {
    return <LoadingScreen text="Open a bot URL printed by the playtest runner" />;
  }
  if (!supabase && !DEMO && !playtestToken) {
    return (
      <TitleScreen>
        <TitleNote text="اللعبة مش جاهزة للدخول دلوقتي. جرّب تاني بعد شوية." />
      </TitleScreen>
    );
  }
  if (!playtestToken && session === undefined) return <LoadingScreen />;
  if (!playtestToken && !session) {
    return (
      <TitleScreen>
        <Login />
      </TitleScreen>
    );
  }
  if (error) {
    return (
      <TitleScreen>
        <TitleNote text={error} retry={loadMe} />
      </TitleScreen>
    );
  }
  if (!me) return <LoadingScreen />;
  if (!me.player) {
    return (
      <TitleScreen>
        <Profile onSaved={loadMe} />
      </TitleScreen>
    );
  }
  if (!kingdomId) {
    return (
      <TitleScreen>
        <Seasons onOpenKingdom={openKingdom} />
      </TitleScreen>
    );
  }

  const loadingText = !kingdom
    ? 'بنحمّل'
    : view === 'map' && !mapDrawn
      ? 'بنفرد الخريطة'
      : view === 'capital' && !townDrawn
        ? 'بنبني العاصمة'
        : null;
  const dismissVisibleReturn = () => {
    if (away.card && !loadingText && !overlay) away.dismiss();
  };
  const openHud = (kind: 'menu' | 'pull', open: boolean) => {
    if (open) dismissVisibleReturn();
    setOverlay(open ? { kind } : null);
  };
  const actions = {
    onBack: () => go('map'),
    onOpen: (next: HudView) => {
      if (next === 'politics') setPoliticalRival(null);
      go(next);
    },
    onMenu: (open: boolean) => openHud('menu', open),
    onPull: (open: boolean) => openHud('pull', open),
    onResource: (id: ResourceId) => {
      dismissVisibleReturn();
      setOverlay((current) =>
        current?.kind === 'resource' && current.id === id ? null : { kind: 'resource', id },
      );
    },
  };
  const onTab = (tab: TabId) => {
    if (tab === 'more') openHud('menu', true);
    else go(tab);
  };
  const menu = overlay?.kind === 'menu';
  const pull = overlay?.kind === 'pull';
  const replayId = overlay?.kind === 'replay' ? overlay.battleId : null;
  const liveId = overlay?.kind === 'live' ? overlay.battleId : null;
  const replaying = replayId ? kingdom?.battles.find((b) => b.id === replayId) : null;
  const mapMoment = moment && 'regionId' in moment ? moment : null;
  const capitalMoment =
    mapMoment?.kind === 'build' && mapMoment.regionId === kingdom?.capitalRegionId ? mapMoment : null;
  const sourceHidden = mapMoment && view !== 'map' && !(view === 'capital' && capitalMoment);

  return (
    <main className="game">
      <div className="hud-slot">
        {hud && (
          <HudCanvas data={{ ...hud, errorToast: k.actionError }} actions={actions} menu={menu} pull={pull} />
        )}
      </div>
      <div className="stage">
        {kingdom && (
          <div className={`screen screen-map${view === 'map' ? '' : ' is-hidden'}`}>
            <Suspense fallback={null}>
              <WorldMapScreen
                seasonId={kingdom.season.id}
                state={k}
                onOpenCapital={(type) => {
                  go('capital');
                  if (type) setOverlay({ kind: 'capital', sheet: { kind: 'build', type } });
                }}
                onOpenCommand={() => go('command')}
                onOpenPolitics={(rivalId) => {
                  setPoliticalRival(rivalId);
                  go('politics');
                }}
                onMapData={setMapData}
                onDrawn={onDrawn}
                moment={view === 'map' ? mapMoment : null}
                command={mapCommand}
                sheet={overlay?.kind === 'map' && view === 'map' ? overlay.sheet : null}
                setSheet={setMapSheet}
                closeSheet={closeOverlay}
              />
            </Suspense>
          </div>
        )}
        {kingdom && townKept && (
          <div className={`screen screen-capital page${view === 'capital' ? '' : ' is-hidden'}`}>
            <Suspense fallback={null}>
              <CapitalScreen
                state={k}
                onDrawn={onTownDrawn}
                moment={capitalMoment}
                sheet={overlay?.kind === 'capital' ? overlay.sheet : null}
                setSheet={(sheet) => setOverlay({ kind: 'capital', sheet })}
                closeSheet={closeOverlay}
                active={view === 'capital'}
              />
            </Suspense>
          </div>
        )}
        {view !== 'map' && view !== 'capital' && (
          <div key={view} className={`screen screen-${view} page`}>
            <Suspense fallback={<LoadingScreen text="بنفرد المشهد" />}>
              {view === 'command' && kingdom && (
                <Command
                  state={k}
                  kingdomId={kingdom.id}
                  sheet={overlay?.kind === 'command' ? overlay.sheet : null}
                  setSheet={(sheet) => setOverlay({ kind: 'command', sheet })}
                  closeSheet={closeOverlay}
                />
              )}
              {view === 'journal' && kingdom && <Journal seasonId={kingdom.season.id} />}
              {view === 'politics' && kingdom && (
                <Politics
                  key={kingdom.id}
                  kingdomId={kingdom.id}
                  initialRival={politicalRival}
                  refresh={k.refresh}
                />
              )}
              {view === 'alerts' && <Notifications />}
              {view === 'profile' && (
                <Account me={me} onOpenKingdom={openKingdom} currentKingdomId={kingdomId} />
              )}
            </Suspense>
          </div>
        )}
        <div key={`fade-${view}`} className="scene-fade" aria-hidden />
        <LoadingOverlay text={loadingText} />
        {kingdom && moment && !loadingText && (
          <MomentNotice
            key={moment.id}
            kingdom={kingdom}
            moment={moment}
            onClose={dismissMoment}
            {...(sourceHidden ? { onShowSource: () => go(capitalMoment ? 'capital' : 'map') } : {})}
          />
        )}
        {kingdom && away.card && !loadingText && !overlay && (
          <ReturnCard summary={away.card} onGo={goAway} onClose={away.dismiss} />
        )}
        {kingdom && overlay?.kind === 'resource' && (
          <ResourceDetails kingdom={kingdom} resource={overlay.id} now={k.now} onClose={closeOverlay} />
        )}
      </div>
      <div className="tab-slot">
        {kingdom && (
          <TabBar data={{ view, incoming: kingdom.incoming.length, more: menu }} actions={{ onTab }} />
        )}
      </div>
      {liveId && (
        <LiveBattle
          battleId={liveId}
          role={kingdom?.liveBattles.find((b) => b.id === liveId)?.role ?? 'defender'}
          onClose={closeOverlay}
        />
      )}
      {replaying && isSiegeLog(replaying.log) && (
        <ReplayPlayer
          key={replaying.id}
          log={replaying.log}
          neutralDefender={replaying.role === 'attacker' && replaying.opponentName === null}
          role={replaying.role}
          title={replaying.regionName}
          onClose={closeOverlay}
        />
      )}
    </main>
  );
}

/** Keeps the loading screen up for a moment after it is done so it fades out instead of cutting. */
function LoadingOverlay({ text }: { text: string | null }) {
  const [shown, setShown] = useState<string | null>(text);
  useEffect(() => {
    if (text) {
      setShown(text);
      return;
    }
    const t = window.setTimeout(() => setShown(null), 450);
    return () => window.clearTimeout(t);
  }, [text]);
  if (!shown) return null;
  return <LoadingScreen text={shown} leaving={!text} />;
}
