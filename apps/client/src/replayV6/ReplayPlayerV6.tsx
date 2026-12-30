/**
 * Mounts the active combat replay scene full screen: Tactical Ranks (`sim_version` 13 to 15) via `ReplaySceneRanks`
 * and read-only historical Hex (`sim_version: 11/12`) via `ReplaySceneHex`. React only hosts the Phaser canvas
 * and owns the browser Web Share / clipboard copy action.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import { isCombatRanksLog, type AnyCombatV6Log, type BattleReplayView } from '@mamalik/shared';
import { api, shareUrl } from '../api.ts';
import { copyText } from '../share/text.ts';
import { destroyGame } from '../ui/gameLife.ts';
import { setBattleMusic } from '../ui/sound.ts';
import { PAINTED_ART_CONFIG } from '../ui/gameArt.ts';
import { ReplaySceneHex } from './ReplaySceneHex.ts';
import { ReplaySceneRanks, type ReplayGuest, type ReplayLive } from './ReplaySceneRanks.ts';
import { replayNames, resultCardV6, shareMessageV6, type ResultCardV6, type Viewer } from './resultV6.ts';

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

export function ReplayPlayerV6({
  battle,
  log,
  viewer,
  publicPage = false,
  shareToken,
  guest,
  live,
  card,
  onClose,
}: {
  battle: BattleReplayView;
  log: AnyCombatV6Log;
  viewer: Viewer;
  publicPage?: boolean;
  shareToken?: string;
  /** The scorpion trial: her layer, and a result card of her own. */
  guest?: ReplayGuest;
  /** Fought while it is shown. */
  live?: ReplayLive;
  card?: ResultCardV6;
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
    let scene: ReplaySceneRanks | ReplaySceneHex | null = null;
    const onShare = link
      ? () => {
          if (ready && typeof navigator.share === 'function') {
            navigator.share({ text: ready }).then(
              () => scene?.say('اتبعتت ✓', 'good'),
              () => undefined,
            );
            return;
          }
          void (link as Promise<string>)
            .then((url) => copyText(shareMessageV6(battle, log, url)))
            .then((ok) =>
              scene?.say(
                ok ? 'اللينك اتنسخ، الزقه في الجروب' : 'معرفناش ننسخ، جرّب تاني',
                ok ? 'good' : 'bad',
              ),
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
        card: card ?? resultCardV6(battle, log, viewer),
        place: battle.regionName ? `معركة ${battle.regionName}` : 'ساحة التدريب',
        names,
        viewer,
        onClose: () => close.current(),
        ...(onShare ? { onShare } : {}),
      };
      scene = isCombatRanksLog(log)
        ? new ReplaySceneRanks(
            { ...baseOpts, log, ...(guest ? { guest } : {}), ...(live ? { live } : {}) },
            ratio,
          )
        : new ReplaySceneHex({ ...baseOpts, log }, ratio);
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene,
        banner: false,
        ...PAINTED_ART_CONFIG,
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
  }, [battle, log, viewer, publicPage, shareToken, guest, live, card]);

  return createPortal(
    <div className="replay-overlay" role={publicPage ? 'main' : 'dialog'} aria-label="ساحة المعركة" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="img" aria-label="إعادة المعركة" />
    </div>,
    document.body,
  );
}
