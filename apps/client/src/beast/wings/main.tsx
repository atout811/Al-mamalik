import { createRoot } from 'react-dom/client';
import { listenForAudioGestures } from '../../ui/sound.ts';
import { WingsTrial } from './WingsTrial.tsx';
import '../../styles.css';

listenForAudioGestures(document.body);
const root = document.getElementById('root');
if (root) createRoot(root).render(<WingsTrial />);
