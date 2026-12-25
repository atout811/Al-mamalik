import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { takeInviteFromUrl } from './screens/Rooms.tsx';
import { DEMO } from './demo.ts';
import { SharedReplay } from './share/SharedReplay.tsx';
import { registerServiceWorker, startPresence } from './push.ts';
import { PLAYTEST_CLIENT } from './playtest.ts';
import { listenForAudioGestures } from './ui/sound.ts';
import { LoadingScreen } from './ui/LoadingScreen.tsx';
import { UpdateNotice } from './updates/UpdateNotice.tsx';
import './styles.css';

const KitDemo = lazy(() => import('./ui/kit/KitDemo.tsx').then((m) => ({ default: m.KitDemo })));
const FormationDemoV6 = lazy(() =>
  import('./formation/FormationDemoV6.tsx').then((m) => ({ default: m.FormationDemoV6 })),
);
const formationDemo = import.meta.env.DEV && new URLSearchParams(location.search).has('formation');
const ReplayDemoV6 = lazy(() =>
  import('./replayV6/ReplayDemoV6.tsx').then((m) => ({ default: m.ReplayDemoV6 })),
);
const replayDemoV6 = import.meta.env.DEV && new URLSearchParams(location.search).has('replayv6');
const TrialBattle = lazy(() =>
  import('./replayV6/TrialBattle.tsx').then((m) => ({ default: m.TrialBattle })),
);
const trialBattle = import.meta.env.DEV && new URLSearchParams(location.search).has('trial');
const BeastTrial = lazy(() => import('./beast/BeastTrial.tsx').then((m) => ({ default: m.BeastTrial })));
const beastTrial = import.meta.env.DEV && new URLSearchParams(location.search).has('beast');
const TrainDemoV6 = lazy(() => import('./season/TrainDemoV6.tsx').then((m) => ({ default: m.TrainDemoV6 })));
const trainDemoV6 = import.meta.env.DEV && new URLSearchParams(location.search).has('trainv6');
const loadingDemo = import.meta.env.DEV && new URLSearchParams(location.search).has('loading');
const kitDemo = DEMO && new URLSearchParams(location.search).has('kit');
const shareToken = new URLSearchParams(location.search).get('share');
const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
listenForAudioGestures(document.body);
takeInviteFromUrl();
try {
  void (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
    .lock?.('portrait')
    .catch(() => undefined);
} catch {
  /* not supported */
}

createRoot(root).render(
  <StrictMode>
    {loadingDemo ? (
      <LoadingScreen text={new URLSearchParams(location.search).get('text') || 'بنحمّل'} />
    ) : trialBattle ? (
      <Suspense fallback={null}>
        <TrialBattle />
      </Suspense>
    ) : beastTrial ? (
      <Suspense fallback={null}>
        <BeastTrial />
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
        <FormationDemoV6 params={new URLSearchParams(location.search)} />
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
