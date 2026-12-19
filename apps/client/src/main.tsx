import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { App } from './App.tsx';
import { takeInviteFromUrl } from './screens/Rooms.tsx';
import { DEMO } from './demo.ts';
import { SharedReplay } from './share/SharedReplay.tsx';
import { registerServiceWorker, startPresence } from './push.ts';
import { PLAYTEST_CLIENT } from './playtest.ts';
import { listenForAudioGestures } from './ui/sound.ts';
import { UpdateNotice } from './updates/UpdateNotice.tsx';
import './styles.css';

const KitDemo = lazy(() => import('./ui/kit/KitDemo.tsx').then((m) => ({ default: m.KitDemo })));
const BattleDemo = lazy(() => import('./replay/BattleDemo.tsx').then((m) => ({ default: m.BattleDemo })));
const ArenaDemo = lazy(() => import('./arena/ArenaDemo.tsx').then((m) => ({ default: m.ArenaDemo })));
const arenaDemo =
  import.meta.env.DEV &&
  (new URLSearchParams(location.search).has('arena') ||
    new URLSearchParams(location.search).get('demo') === 'v5');
const FormationDemo = lazy(() =>
  import('./formation/FormationDemo.tsx').then((m) => ({ default: m.FormationDemo })),
);
const formationDemo = import.meta.env.DEV && new URLSearchParams(location.search).has('formation');
const battleDemo = import.meta.env.DEV ? new URLSearchParams(location.search).get('battledemo') : null;
const ReplayDemoV6 = lazy(() => import('./replayV6/ReplayDemoV6.tsx').then((m) => ({ default: m.ReplayDemoV6 })));
const replayDemoV6 = import.meta.env.DEV && new URLSearchParams(location.search).has('replayv6');
const TrainDemoV6 = lazy(() => import('./season/TrainDemoV6.tsx').then((m) => ({ default: m.TrainDemoV6 })));
const trainDemoV6 = import.meta.env.DEV && new URLSearchParams(location.search).has('trainv6');
const kitDemo = DEMO && new URLSearchParams(location.search).has('kit');
const Gallery =
  import.meta.env.DEV && new URLSearchParams(location.search).has('gallery')
    ? lazy(() => import('./gallery/Gallery.tsx'))
    : null;
const Diorama =
  import.meta.env.DEV && new URLSearchParams(location.search).has('diorama')
    ? lazy(() => import('./diorama/Diorama.tsx'))
    : null;
const shareToken = new URLSearchParams(location.search).get('share');
const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
// The formation editor and battle replay mount through portals on the body.
listenForAudioGestures(document.body);
// An invite link (?join=CODE) is kept until the player is signed in and lands on the join screen.
takeInviteFromUrl();
// Portrait only (the manifest says so too; this covers installed apps that ignore it). Browsers may refuse: fine.
try {
  void (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
    .lock?.('portrait')
    .catch(() => undefined);
} catch {
  /* not supported */
}

createRoot(root).render(
  <StrictMode>
    {Gallery ? (
      <Suspense fallback={null}>
        <Gallery />
      </Suspense>
    ) : Diorama ? (
      <Suspense fallback={null}>
        <Diorama />
      </Suspense>
    ) : trainDemoV6 ? (
      <Suspense fallback={null}>
        <TrainDemoV6 params={new URLSearchParams(location.search)} />
      </Suspense>
    ) : replayDemoV6 ? (
      <Suspense fallback={null}>
        <ReplayDemoV6 params={new URLSearchParams(location.search)} />
      </Suspense>
    ) : formationDemo ? (
      <Suspense fallback={null}>
        <FormationDemo params={new URLSearchParams(location.search)} />
      </Suspense>
    ) : arenaDemo ? (
      <Suspense fallback={null}>
        <ArenaDemo params={new URLSearchParams(location.search)} />
      </Suspense>
    ) : battleDemo ? (
      <Suspense fallback={null}>
        <BattleDemo kind={battleDemo} />
      </Suspense>
    ) : kitDemo ? (
      <Suspense fallback={null}>
        <KitDemo />
      </Suspense>
    ) : shareToken ? (
      <SharedReplay token={shareToken} />
    ) : (
      <>
        <App />
        <UpdateNotice />
      </>
    )}
  </StrictMode>,
);

if (!PLAYTEST_CLIENT) void registerServiceWorker();
if (!DEMO) startPresence();
