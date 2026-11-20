import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api, type Me } from './api.ts';
import { DEMO } from './demo.ts';
import { errorMessage } from './format.ts';
import { Kingdom } from './screens/Kingdom.tsx';
import { Login } from './screens/Login.tsx';
import { Journal } from './screens/Journal.tsx';
import { Notifications } from './screens/Notifications.tsx';
import { Account, Profile } from './screens/Profile.tsx';
import { Seasons } from './screens/Seasons.tsx';
import { supabase } from './supabase.ts';
import { BottomNav, Loading, Panel, ResourceBar, SoundToggle, type Tab } from './ui/Shell.tsx';
import { play } from './ui/sound.ts';
import { useKingdom } from './useKingdom.ts';
const CapitalScreen = lazy(() =>
  import('./screens/CapitalScreen.tsx').then((m) => ({ default: m.CapitalScreen })),
);
const WorldMapScreen = lazy(() =>
  import('./screens/WorldMapScreen.tsx').then((m) => ({ default: m.WorldMapScreen })),
);

/** Every press of an enabled button gives a small knock, without wiring each button. */
function useTapSound() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest('button, summary');
      if (b && !(b as HTMLButtonElement).disabled) play('tap');
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);
}

/** Full-screen frame used before the player has a kingdom (title screen look). */
function TitleScreen({ children }: { children: ReactNode }) {
  return (
    <main className="game title-screen">
      <div className="title-top">
        <SoundToggle />
      </div>
      <div className="title-emblem">
        <img src="/assets/map/citadel.svg" width={112} height={112} alt="" />
        <h1>الممالك</h1>
        <p>ابني مملكتك، واعقد أحلافك، واحذر من صاحبك</p>
      </div>
      <div className="screen title-body">{children}</div>
    </main>
  );
}

export function App() {
  useTapSound();
  const [session, setSession] = useState<Session | null | undefined>(DEMO ? ({} as Session) : undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kingdomId, setKingdomId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('kingdom');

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
    if (session) loadMe();
    else setMe(null);
  }, [session, loadMe]);

  const k = useKingdom(me?.player ? kingdomId : null);

  const openKingdom = (id: string) => {
    setKingdomId(id);
    setTab('kingdom');
  };
  const changeTab = (t: Tab) => {
    if (t !== tab) play('page');
    setTab(t);
  };

  if (!supabase && !DEMO) {
    return (
      <TitleScreen>
        <Panel>
          <p className="error">التطبيق مش متظبط: VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY ناقصين.</p>
        </Panel>
      </TitleScreen>
    );
  }
  if (session === undefined) return <TitleScreen>{<Loading />}</TitleScreen>;
  if (!session) {
    return (
      <TitleScreen>
        <Login />
      </TitleScreen>
    );
  }
  if (error) {
    return (
      <TitleScreen>
        <Panel>
          <p className="error">{error}</p>
          <button className="btn" onClick={loadMe}>
            جرب تاني
          </button>
        </Panel>
      </TitleScreen>
    );
  }
  if (!me) return <TitleScreen>{<Loading />}</TitleScreen>;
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

  let body: ReactNode;
  if (tab === 'map') {
    body = k.kingdom ? (
      <Suspense fallback={<Loading text="بنفرد الخريطة…" />}>
        <WorldMapScreen seasonId={k.kingdom.season.id} />
      </Suspense>
    ) : (
      <Loading />
    );
  } else if (tab === 'capital') {
    body = (
      <Suspense fallback={<Loading text="بنفرد العاصمة…" />}>
        <CapitalScreen kingdom={k.kingdom} />
      </Suspense>
    );
  } else if (tab === 'journal') {
    body = k.kingdom ? <Journal seasonId={k.kingdom.season.id} /> : <Loading />;
  } else if (tab === 'alerts') {
    body = <Notifications />;
  } else if (tab === 'profile') {
    body = <Account me={me} seasons={<Seasons onOpenKingdom={openKingdom} currentKingdomId={kingdomId} />} />;
  } else {
    body = <Kingdom state={k} kingdomId={kingdomId} />;
  }

  return (
    <main className="game">
      <ResourceBar kingdom={k.kingdom} now={k.now} />
      <div key={tab} className={`screen screen-${tab}`}>
        {body}
      </div>
      <BottomNav tab={tab} onChange={changeTab} />
    </main>
  );
}
