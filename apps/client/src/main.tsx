import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { SharedReplay } from './share/SharedReplay.tsx';
import { registerServiceWorker } from './push.ts';
import './styles.css';

const shareToken = new URLSearchParams(location.search).get('share');
const root = document.getElementById('root');
if (!root) throw new Error('#root missing');

createRoot(root).render(
  <StrictMode>{shareToken ? <SharedReplay token={shareToken} /> : <App />}</StrictMode>,
);

void registerServiceWorker();
