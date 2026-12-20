/**
 * Mounts the arena scene full screen over the game (or as the whole public share page). React only creates the
 * Phaser game and performs the share: the Web Share API on phones, else the clipboard (both browser-owned).
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import { destroyGame } from '../ui/gameLife.ts';
import { isAnyCombatV6Log, isSimV5Log, type BattleReplayView, type SimSideId, type TerrainId } from '@mamalik/shared';
import { api, shareUrl } from '../api.ts';
import { copyText } from '../share/text.ts';
import { setBattleMusic } from '../ui/sound.ts';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import type { BattleMood } from './arenaAtmosphere.ts';
import { ArenaScene } from './ArenaScene.ts';
import { ArenaSceneV5 } from './ArenaSceneV5.ts';
import { arenaShareMessage, replayNames } from './share.ts';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';

export function arenaDpr(): number {
  return Math.min(window.devicePixelRatio || 1, 2);
}

interface ArenaPlayerProps {
  battle: BattleReplayView;
  viewer: SimSideId | null;
  publicPage?: boolean;
  /** Public page: the token in the address (the link is shared as is). */
  shareToken?: string;
  visualV2?: boolean;
  hybrid?: boolean;
  onClose: () => void;
  onAgain?: () => void;
  /** Training: the same dummy army again (the why card's button). */
  onRetry?: () => void;
  /** The region's map terrain, for the arena's dressing. */
  mapTerrain?: TerrainId | null;
  /** Open on the result's why card (the inbox's "ليه؟"). */
  startWhy?: boolean;
  /** Optional DEV lighting mood override (`day` | `dusk` | `night`). */
  mood?: BattleMood | null;
}

/** V6 battles (`sim_version` 10 legacy and 11 Hex primary) play in their own scene; older versions keep the arena below. */
export function ArenaPlayer(props: ArenaPlayerProps) {
  const log = props.battle.log;
  return isAnyCombatV6Log(log) ? (
    <ReplayPlayerV6
      battle={props.battle}
      log={log}
      viewer={props.viewer === 'attacker' || props.viewer === 'defender' ? props.viewer : null}
      publicPage={props.publicPage ?? false}
      {...(props.shareToken ? { shareToken: props.shareToken } : {})}
      onClose={props.onClose}
    />
  ) : (
    <ArenaPlayerClassic {...props} />
  );
}

function ArenaPlayerClassic({
  battle,
  viewer,
  publicPage = false,
  shareToken,
  visualV2 = false,
  hybrid = false,
  onClose,
  onAgain,
  onRetry,
  mapTerrain = null,
  startWhy = false,
  mood = null,
}: ArenaPlayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<{
    toast: (text: string, kind?: 'info' | 'good' | 'bad') => void;
    scene: Phaser.Scenes.ScenePlugin;
  } | null>(null);
  const actions = useRef({ onClose, onAgain, onRetry });
  actions.current = { onClose, onAgain, onRetry };
  // Participants: make (or reuse) the link as soon as the replay opens, so the tap can share at once.
  const link = useRef<Promise<string> | null>(null);

  useEffect(() => {
    setBattleMusic(true);
    return () => setBattleMusic(false);
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (shareToken) link.current = Promise.resolve(shareUrl(shareToken));
    else if (!publicPage && battle.id) {
      link.current = api.shareBattle(battle.id).then(({ token }) => shareUrl(token));
      link.current.catch(() => undefined);
    }
    const names = replayNames(battle);
    const readyMessage = { current: null as string | null };
    void link.current
      ?.then((url) => (readyMessage.current = arenaShareMessage(battle, url)))
      .catch(() => undefined);
    const share = () => {
      const pending = link.current;
      if (!pending) return;
      const message = pending.then((url) => arenaShareMessage(battle, url));
      // Phones: the system share sheet (WhatsApp is one tap away). It needs the text now, inside the tap.
      const ready = readyMessage.current;
      if (ready && typeof navigator.share === 'function') {
        navigator.share({ text: ready }).then(
          () => scene.current?.toast('اتبعتت ✓', 'good'),
          () => undefined,
        );
        return;
      }
      void copyText(message).then((ok) =>
        scene.current?.toast(
          ok ? 'اللينك اتنسخ، الزقه في الجروب' : 'معرفناش ننسخ، جرّب تاني',
          ok ? 'good' : 'bad',
        ),
      );
    };

    const dpr = arenaDpr();
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const common = {
        title: battle.regionName ? `معركة ${battle.regionName}` : 'ساحة التدريب',
        place: battle.regionName ?? 'ساحة التدريب',
        attacker: { name: names.attacker, color: battle.attacker.color },
        defender: { name: names.defender, color: battle.defender.color },
        kind: battle.kind,
        effect: battle.effect,
        viewer,
        publicPage,
        visualV2: import.meta.env.DEV && visualV2,
        hybrid: import.meta.env.DEV && hybrid,
        onClose: () => actions.current.onClose(),
        onShare: share,
        onOpenGame: () => {
          location.href = '/';
        },
        ...(actions.current.onAgain ? { onAgain: () => actions.current.onAgain?.() } : {}),
        ...(actions.current.onRetry ? { onRetry: () => actions.current.onRetry?.() } : {}),
        mapTerrain,
        startWhy,
        foughtAt: battle.foughtAt,
        ...(mood ? { mood } : {}),
      };
      const log = battle.log;
      const s = isSimV5Log(log)
        ? new ArenaSceneV5({ ...common, log }, dpr)
        : new ArenaScene({ ...common, log }, dpr);
      scene.current = s;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        ...PIXEL_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: true, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * dpr)),
          height: Math.max(1, Math.round(el.clientHeight * dpr)),
        },
      });
      // DEV only: lets a headless check read the canvas and drive the replay (`window.__arena`).
      if (import.meta.env.DEV) (window as unknown as { __arena?: unknown }).__arena = { game, scene: s };
    };
    // Let Cairo and Lalezar load first so the canvas text is shaped with them.
    const timeout = window.setTimeout(start, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'الجولة'),
      document.fonts.load('22px Lalezar', 'الجولة'),
    ]).then(start, start);
    // A rotated phone or a resized window: start the scene again at the new size.
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!game) return;
        game.scale.resize(
          Math.max(1, Math.round(el.clientWidth * dpr)),
          Math.max(1, Math.round(el.clientHeight * dpr)),
        );
        scene.current?.scene.restart();
      }, 250);
    };
    window.addEventListener('resize', onResize);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publicPage) actions.current.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      scene.current = null;
      destroyGame(game);
    };
  }, [battle, viewer, publicPage, shareToken, visualV2, hybrid, mapTerrain, startWhy, mood]);

  return createPortal(
    <div className="replay-overlay" role={publicPage ? 'main' : 'dialog'} aria-label="ساحة المعركة" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="img" aria-label="إعادة المعركة" />
    </div>,
    document.body,
  );
}
