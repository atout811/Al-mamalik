import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api, type Me } from './api.ts';
import { errorMessage } from './format.ts';
import { Kingdom } from './screens/Kingdom.tsx';
import { Login } from './screens/Login.tsx';
import { Notifications } from './screens/Notifications.tsx';
import { Profile } from './screens/Profile.tsx';
import { Seasons } from './screens/Seasons.tsx';
import { supabase } from './supabase.ts';
const WorldMapScreen = lazy(() =>
  import('./screens/WorldMapScreen.tsx').then((m) => ({ default: m.WorldMapScreen })),
);

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kingdomId, setKingdomId] = useState<string | null>(null);
  const [mapSeasonId, setMapSeasonId] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const loadMe = useCallback(() => {
    setError(null);
    api
      .me()
      .then(setMe)
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (session) loadMe();
    else setMe(null);
  }, [session, loadMe]);

  let body;
  if (!supabase) {
    body = <p className="card error">التطبيق مش متظبط: VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY ناقصين.</p>;
  } else if (session === undefined) {
    body = <p className="muted">بنحمّل…</p>;
  } else if (!session) {
    body = <Login />;
  } else if (error) {
    body = (
      <div className="card">
        <p className="error">{error}</p>
        <button onClick={loadMe}>جرب تاني</button>
      </div>
    );
  } else if (!me) {
    body = <p className="muted">بنحمّل…</p>;
  } else if (!me.player) {
    body = <Profile onSaved={loadMe} />;
  } else if (kingdomId && mapSeasonId) {
    body = (
      <Suspense fallback={<p className="muted">بنحمّل…</p>}>
        <WorldMapScreen seasonId={mapSeasonId} onBack={() => setMapSeasonId(null)} />
      </Suspense>
    );
  } else if (kingdomId) {
    body = <Kingdom kingdomId={kingdomId} onBack={() => setKingdomId(null)} onOpenMap={setMapSeasonId} />;
  } else {
    body = <Seasons onOpenKingdom={setKingdomId} />;
  }

  return (
    <main className="app">
      <header className="topbar">
        <h1>الممالك</h1>
        {me?.player && (
          <span className="who">
            {me.player.displayName}
            <button className="link" onClick={() => supabase?.auth.signOut()}>
              خروج
            </button>
          </span>
        )}
      </header>
      {body}
      {me?.player && <Notifications />}
    </main>
  );
}
