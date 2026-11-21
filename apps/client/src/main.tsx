import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { App } from './App.tsx';
import { DEMO } from './demo.ts';
import { SharedReplay } from './share/SharedReplay.tsx';
import { registerServiceWorker } from './push.ts';
import { PLAYTEST_CLIENT } from './playtest.ts';
import { listenForAudioGestures } from './ui/sound.ts';
import './styles.css';

const KitDemo = lazy(() => import('./ui/kit/KitDemo.tsx').then((m) => ({ default: m.KitDemo })));
const BattleDemo = lazy(() => import('./replay/BattleDemo.tsx').then((m) => ({ default: m.BattleDemo })));
const battleDemo = import.meta.env.DEV ? new URLSearchParams(location.search).get('battledemo') : null;
const kitDemo = DEMO && new URLSearchParams(location.search).has('kit');
const shareToken = new URLSearchParams(location.search).get('share');
const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
listenForAudioGestures(root);

createRoot(root).render(
  <StrictMode>
    {battleDemo ? (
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
      <App />
    )}
  </StrictMode>,
);

if (!PLAYTEST_CLIENT) void registerServiceWorker();
