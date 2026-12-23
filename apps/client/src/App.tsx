import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api, type Me } from './api.ts';
import { DEMO } from './demo.ts';
import { arDigits } from './digits.ts';
import { errorMessage } from './format.ts';
import { PLAYTEST_CLIENT, playtestToken } from './playtest.ts';
import { Login } from './screens/Login.tsx';
import { Profile } from './screens/Profile.tsx';
import { Rooms } from './screens/Rooms.tsx';
import { supabase } from './supabase.ts';
import { useGameFiles } from './useGameFiles.ts';
import { PatchNotesAuto } from './updates/PatchNotesAuto.tsx';
import { LoadingScreen } from './ui/LoadingScreen.tsx';
import { PanelCanvas } from './ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from './ui/panel/shared.ts';

/** Full-screen frame used for auth, profile, and rooms: every screen is a Phaser panel. */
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
  const files = useGameFiles(!DEMO && !PLAYTEST_CLIENT);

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
      .then((m) => setMe(m))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

  const sessionKey = session === undefined ? undefined : (session?.access_token ?? null);
  useEffect(() => {
    if (playtestToken || sessionKey) loadMe();
    else setMe(null);
  }, [sessionKey, loadMe]);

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
  if (files.progress !== null) {
    const pct = arDigits(`${Math.round(files.progress * 100)}%`);
    return (
      <LoadingScreen
        text={files.canSkip ? `${pct} · دوس هنا تدخل والباقي بينزل` : `بننزّل اللعبة مرة واحدة · ${pct}`}
        progress={files.progress}
        {...(files.canSkip ? { onTap: files.skip } : {})}
      />
    );
  }
  return (
    <TitleScreen>
      <Rooms />
      <PatchNotesAuto />
    </TitleScreen>
  );
}
