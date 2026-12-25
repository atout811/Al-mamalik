/**
 * Life cycle helpers for the many small Phaser games the client stacks (map, HUD, chips, seals, sheets).
 *
 * - `destroyGame` really frees a game's WebGL context. Phaser 4.2.1 never calls `loseContext()`, so a destroyed
 *   game kept its context until garbage collection; after a few sheets opened and closed the browser hit its
 *   live-context limit and dropped the OLDEST context, which is the map (the "map goes blank" report).
 * - `renderOnDemand` keeps a game's loop (timers, tweens, input) but only draws a frame when something may have
 *   changed. A still panel costs almost nothing instead of a full redraw at 60 fps.
 */
import Phaser from 'phaser';
import './decodeImages.ts';

type Ctl = { frames: number; last: number; asleep: boolean };
const controls = new WeakMap<Phaser.Game, Ctl>();
/** Frames drawn after the last sign of change (the final tween step, a pressed button's release). */
const AFTER = 2;
/** Safety net: an on-demand game still draws at least this often, in case a change slipped past the checks. */
const HEARTBEAT_MS = 500;

export type RenderOnDemandOpts = {
  /** Safety-net redraw interval in ms when idle (default 500; pass `Infinity` to disable). */
  heartbeatMs?: number;
  /** Override the default busy check (e.g. to ignore ambient idle loops so a scene can settle). */
  isBusy?: (game: Phaser.Game) => boolean;
};

/** Destroy a game and release its WebGL context straight away (not at the next garbage collection). */
export function destroyGame(game: Phaser.Game | null | undefined): void {
  if (!game) return;
  const release = () => {
    const gl = (game.renderer as { gl?: WebGLRenderingContext } | null)?.gl;
    // After Phaser's own teardown (it removes its context-lost listeners first).
    window.setTimeout(() => {
      try {
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        /* already gone */
      }
    }, 0);
  };
  if (game.isBooted) game.events.once(Phaser.Core.Events.DESTROY, release);
  else
    game.events.once(Phaser.Core.Events.READY, () => game.events.once(Phaser.Core.Events.DESTROY, release));
  const c = controls.get(game);
  if (c) c.asleep = false;
  game.destroy(true);
  // A sleeping loop would never reach the step that runs the destroy.
  if (game.isBooted) game.loop.wake();
}

/**
 * Ignore the compatibility mouse events a phone sends after a finger tap. A tap on the map opens a sheet within
 * the same touch, so its new canvas is already under the finger when the browser follows the touch with
 * mousedown/mouseup at that spot: Phaser read them as a tap on the sheet (outside it while it slides in, which
 * closed it again, or on whichever button sat there). Real touches still arrive as touch events.
 */
export function ignoreTouchMouse(canvas: HTMLCanvasElement): void {
  const fromTouch = (e: MouseEvent) =>
    (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } | null }).sourceCapabilities
      ?.firesTouchEvents === true;
  const stop = (e: MouseEvent) => {
    if (fromTouch(e)) e.stopImmediatePropagation();
  };
  // Capture listeners on the canvas run before Phaser's own (bubble) listeners on it.
  for (const type of ['mousedown', 'mouseup', 'mousemove'] as const)
    canvas.addEventListener(type, stop, { capture: true });
}

/** Something on this game's screen changed: draw the next frames. */
export function markDirty(game: Phaser.Game | null | undefined): void {
  const c = game && controls.get(game);
  if (c) c.frames = Math.max(c.frames, AFTER);
}

/** Stop the loop entirely (an idle pooled game, or a map hidden under a full-screen overlay). */
export function sleepGame(game: Phaser.Game | null | undefined): void {
  if (!game) return;
  const c = controls.get(game);
  if (c) c.asleep = true;
  if (game.isBooted) game.loop.sleep();
}

export function wakeGame(game: Phaser.Game | null | undefined): void {
  if (!game) return;
  const c = controls.get(game);
  if (c) {
    c.asleep = false;
    c.frames = Math.max(c.frames, AFTER);
  }
  if (game.isBooted) game.loop.wake();
}

export function isGameBusy(game: Phaser.Game): boolean {
  for (const s of game.scene.getScenes(true)) {
    if (s.tweens.getTweens().length > 0) return true;
    if (s.load.isLoading()) return true;
    for (const o of s.sys.updateList.getActive())
      if ((o as { anims?: Phaser.Animations.AnimationState }).anims?.isPlaying) return true;
  }
  return false;
}

/**
 * Run one part of a frame. Phaser asks for its next frame only after the current one ends well, so a single error
 * used to stop a game for good (a map that no longer moved under the finger). The error still reaches the browser's
 * log, once for each message, and the game goes on.
 */
function guarded(part: () => void, seen: Set<string>): void {
  try {
    part();
  } catch (e) {
    const what = String(e);
    if (seen.has(what)) return;
    seen.add(what);
    window.setTimeout(() => {
      throw e;
    }, 0);
  }
}

/** Wrap a scene clock so every timer callback (count-ups, delayed calls, toasts) draws a frame. */
export function drawOnTimers(scene: Phaser.Scene): void {
  const clock = scene.time;
  const add = clock.addEvent.bind(clock);
  clock.addEvent = ((config: Phaser.Time.TimerEvent | Phaser.Types.Time.TimerEventConfig) => {
    const ev = add(config);
    const cb = ev.callback as ((...a: unknown[]) => unknown) | undefined;
    if (cb && !(cb as { dirtyWrapped?: true }).dirtyWrapped) {
      const wrapped = function (this: unknown, ...args: unknown[]) {
        markDirty(scene.game);
        return cb.apply(this, args);
      };
      (wrapped as { dirtyWrapped?: true }).dirtyWrapped = true;
      ev.callback = wrapped;
    }
    return ev;
  }) as typeof clock.addEvent;
}

/**
 * Draw this game only when needed: after input on its canvas, a resize, a timer, a running tween, a loading
 * file, a playing sprite animation or an explicit `markDirty`. Updates (timers, tweens, input) still run every
 * frame, so nothing waits; only the GPU work is skipped. A WebGL canvas that is not drawn keeps showing its
 * last frame.
 */
export function renderOnDemand(game: Phaser.Game, opts: RenderOnDemandOpts = {}): void {
  const c: Ctl = { frames: AFTER, last: 0, asleep: false };
  controls.set(game, c);
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  const checkBusy = opts.isBusy ?? isGameBusy;
  const original = game.step.bind(game);
  const errors = new Set<string>();
  game.step = (time: number, delta: number) => {
    if ((game as unknown as { pendingDestroy: boolean }).pendingDestroy || game.isPaused) {
      original(time, delta);
      return;
    }
    if (c.asleep) {
      game.loop.sleep();
      return;
    }
    const ev = game.events;
    guarded(() => {
      ev.emit(Phaser.Core.Events.PRE_STEP, time, delta);
      ev.emit(Phaser.Core.Events.STEP, time, delta);
      game.scene.update(time, delta);
      ev.emit(Phaser.Core.Events.POST_STEP, time, delta);
    }, errors);
    if (checkBusy(game)) c.frames = Math.max(c.frames, AFTER);
    if (c.frames <= 0 && (heartbeatMs === Infinity || time - c.last < heartbeatMs)) return;
    c.frames = Math.max(0, c.frames - 1);
    c.last = time;
    const r = game.renderer;
    guarded(() => {
      r.preRender();
      ev.emit(Phaser.Core.Events.PRE_RENDER, r, time, delta);
      game.scene.render(r);
      r.postRender();
      ev.emit(Phaser.Core.Events.POST_RENDER, r, time, delta);
    }, errors);
  };
  const hook = () => {
    const dirty = () => markDirty(game);
    for (const type of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointerout',
      'pointercancel',
      'wheel',
      'touchstart',
      'touchend',
    ])
      game.canvas.addEventListener(type, dirty, { passive: true });
    game.scale.on(Phaser.Scale.Events.RESIZE, dirty);
  };
  if (game.isBooted) hook();
  else game.events.once(Phaser.Core.Events.BOOT, hook);
}
