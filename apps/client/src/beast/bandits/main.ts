/** Trial page of its own (`bandits.html`): the canyon ambush against bandits. Nothing is saved. */
import Phaser from 'phaser';
import { PAINTED_ART_CONFIG } from '../../ui/gameArt.ts';
import { listenForAudioGestures } from '../../ui/sound.ts';
import { BanditScene } from './BanditScene.ts';

listenForAudioGestures(document.body);
// Holding the shield gate is a long press: no browser context menu over the fight.
document.addEventListener('contextmenu', (event) => event.preventDefault());

const start = () => {
  const el = document.getElementById('root');
  if (!el || el.firstChild) return;
  if (window.innerHeight < 100) {
    window.setTimeout(start, 100);
    return;
  }
  // Upright always: on a wide screen it keeps the shape of a phone.
  const h = window.innerHeight;
  const w = Math.min(window.innerWidth, Math.round(h * 0.62));
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const scene = new BanditScene();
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
  window.addEventListener('resize', () => {
    const fit = Math.min(window.innerWidth / w, window.innerHeight / h, 1.6);
    el.style.width = `${w * fit}px`;
    el.style.height = `${h * fit}px`;
    game.scale.setZoom(fit / ratio);
  });
  if (location.hash === '#test') Object.assign(window, { __bandits: { game, scene } });
};

void Promise.race([
  Promise.all([
    document.fonts.load('bold 18px Cairo', 'الممر'),
    document.fonts.load('22px Lalezar', 'الممر'),
  ]),
  new Promise((done) => window.setTimeout(done, 1500)),
]).then(start, start);
