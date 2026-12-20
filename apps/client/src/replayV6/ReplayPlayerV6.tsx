/**
 * Mounts the Combat V6 replay scene full screen (the V6 counterpart of `ArenaPlayer`). React only creates the Phaser
 * game and does the share (Web Share API on phones, else the clipboard: both browser-owned).
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import { isCombatHexLog, type AnyCombatV6Log, type BattleReplayView } from '@mamalik/shared';
import { api, shareUrl } from '../api.ts';
import { replayNames } from '../arena/share.ts';
import { copyText } from '../share/text.ts';
import { destroyGame } from '../ui/gameLife.ts';
import { setBattleMusic } from '../ui/sound.ts';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { ReplaySceneHex } from './ReplaySceneHex.ts';
import { ReplaySceneV6 } from './ReplaySceneV6.ts';
import { resultCardV6, shareMessageV6, type Viewer } from './resultV6.ts';

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

export function ReplayPlayerV6({
  battle,
  log,
  viewer,
  publicPage = false,
  shareToken,
  onClose,
}: {
  battle: BattleReplayView;
  log: AnyCombatV6Log;
  viewer: Viewer;
  publicPage?: boolean;
  shareToken?: string;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    setBattleMusic(true);
    return () => setBattleMusic(false);
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let link: Promise<string> | null = null;
    if (shareToken) link = Promise.resolve(shareUrl(shareToken));
    else if (!publicPage && battle.id) {
      link = api.shareBattle(battle.id).then(({ token }) => shareUrl(token));
      link.catch(() => undefined);
    }
    let ready: string | null = null;
    void link?.then((url) => (ready = shareMessageV6(battle, log, url))).catch(() => undefined);
    let scene: ReplaySceneV6 | ReplaySceneHex | null = null;
    const onShare = link
      ? () => {
          if (ready && typeof navigator.share === 'function') {
            navigator.share({ text: ready }).then(
              () => scene?.say('اتبعتت ✓', 'good'),
              () => undefined,
            );
            return;
          }
          void link!
            .then((url) => copyText(shareMessageV6(battle, log, url)))
            .then((ok) =>
              scene?.say(ok ? 'اللينك اتنسخ، الزقه في الجروب' : 'معرفناش ننسخ، جرّب تاني', ok ? 'good' : 'bad'),
            );
        }
      : undefined;
    const ratio = dpr();
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const names = replayNames(battle);
      const baseOpts = {
        card: resultCardV6(battle, log, viewer),
        place: battle.regionName ? `معركة ${battle.regionName}` : 'ساحة التدريب',
        names,
        onClose: () => close.current(),
        ...(onShare ? { onShare } : {}),
      };
      scene = isCombatHexLog(log)
        ? new ReplaySceneHex({ ...baseOpts, log }, ratio)
        : new ReplaySceneV6({ ...baseOpts, log }, ratio);
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene,
        banner: false,
        ...PIXEL_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: true, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * ratio)),
          height: Math.max(1, Math.round(el.clientHeight * ratio)),
        },
      });
    };
    const timeout = window.setTimeout(start, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'الجولة'),
      document.fonts.load('22px Lalezar', 'الجولة'),
    ]).then(start, start);
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!game) return;
        game.scale.resize(
          Math.max(1, Math.round(el.clientWidth * ratio)),
          Math.max(1, Math.round(el.clientHeight * ratio)),
        );
        scene?.scene.restart();
      }, 250);
    };
    window.addEventListener('resize', onResize);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publicPage) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      scene = null;
      destroyGame(game);
    };
  }, [battle, log, viewer, publicPage, shareToken]);

  return createPortal(
    <div className="replay-overlay" role={publicPage ? 'main' : 'dialog'} aria-label="ساحة المعركة" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="img" aria-label="إعادة المعركة" />
    </div>,
    document.body,
  );
}
