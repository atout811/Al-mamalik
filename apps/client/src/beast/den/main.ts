/** Trial page of its own (`den.html`): the bandits' den, stormed in turns. Nothing is saved. */
import Phaser from 'phaser';
import { PAINTED_ART_CONFIG } from '../../ui/gameArt.ts';
import { listenForAudioGestures } from '../../ui/sound.ts';
import { TrialScene } from './TrialScene.ts';

listenForAudioGestures(document.body);
// Drawing the bow is a long press: no browser menu over the fight.
document.addEventListener('contextmenu', (event) => event.preventDefault());

const start = () => {
  const el = document.getElementById('root');
  if (!el || el.firstChild) return;
  if (window.innerHeight < 100) {
    // The frame around the page has no size yet.
    window.setTimeout(start, 100);
    return;
  }
  // Upright always: on a wide screen it keeps the shape of a phone.
  const h = window.innerHeight;
  const w = Math.min(window.innerWidth, Math.round(h * 0.62));
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const scene = new TrialScene();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: el,
    scene,
    banner: false,
    ...PAINTED_ART_CONFIG,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: true, touch: true, gamepad: false },
    scale: {
      mode: Phaser.Scale.NONE,
      width: Math.round(w * ratio),
      height: Math.round(h * ratio),
      zoom: 1 / ratio,
    },
  });
  // The browser's bars come and go: the whole picture stays in view.
  window.addEventListener('resize', () => {
    const fit = Math.min(window.innerWidth / w, window.innerHeight / h, 1.6);
    el.style.width = `${w * fit}px`;
    el.style.height = `${h * fit}px`;
    game.scale.setZoom(fit / ratio);
  });
  // Read by the browser check of this trial.
  if (location.hash === '#test') Object.assign(window, { __den: { game, scene } });
};

void Promise.race([
  Promise.all([document.fonts.load('bold 18px Cairo', 'دورك'), document.fonts.load('22px Lalezar', 'دورك')]),
  new Promise((done) => window.setTimeout(done, 1500)),
]).then(start, start);
