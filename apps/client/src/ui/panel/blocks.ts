/**
 * The panel model: a screen describes itself as a list of blocks, `PanelScene` draws them with the kit.
 * Screens stay plain data + callbacks, so the same code makes a page, a bottom sheet or a modal.
 */
import type Phaser from 'phaser';
import type { BannerColor } from '../kit/index.ts';

export type Tone = 'ink' | 'muted' | 'good' | 'bad' | 'gold' | 'cream';
export type ButtonSpec = {
  label: string;
  color?: 'blue' | 'red' | 'grey';
  disabled?: boolean;
  onTap?: () => void;
  w?: number;
  holdMs?: number;
};

export type Block =
  | { k: 'title'; liveKey?: string; text: string; color?: BannerColor }
  | {
      k: 'heading';
      liveKey?: string;
      text: string;
      tone?: Tone;
      /** A jump target for `PanelModel.scrollTo`. */ anchor?: string;
    }
  | { k: 'text'; liveKey?: string; text: string; size?: number; tone?: Tone; center?: boolean }
  | {
      k: 'row';
      liveKey?: string;
      title: string;
      subtitle?: string;
      value?: string;
      icon?: string;
      onTap?: () => void;
      h?: number;
      wrapTitle?: boolean;
    }
  | ({ k: 'button'; liveKey?: string } & ButtonSpec)
  | { k: 'buttons'; liveKey?: string; items: ButtonSpec[] }
  | {
      k: 'chips';
      liveKey?: string;
      tiles?: boolean;
      /** One row of equal chips across the width (sheet tabs). */
      even?: boolean;
      items: {
        label: string;
        /** A red count on the corner. 0 or missing: none. */
        badge?: number;
        icon?: string;
        symbol?: string;
        on?: boolean;
        disabled?: boolean;
        onTap?: () => void;
      }[];
    }
  | { k: 'bar'; liveKey?: string; fill: number; label?: string }
  | { k: 'steps'; liveKey?: string; filled: number; total: number; label: string; tone?: Tone }
  | {
      k: 'stepper';
      liveKey?: string;
      label: string;
      value: number;
      min: number;
      max: number;
      step?: number;
      onChange: (n: number) => void;
    }
  | {
      k: 'input';
      liveKey?: string;
      id: string;
      label: string;
      value: string;
      type?: 'text' | 'email';
      maxLength?: number;
      /** Latin text such as an email: typed left-to-right. */
      ltr?: boolean;
      onChange: (v: string) => void;
      onEnter?: () => void;
      /** One row without a heading: the label shows inside the empty field, with this button beside it. */
      action?: { label: string; disabled?: boolean; onTap: () => void };
    }
  /** A message on a narrow paper card: mine on the start side, the other player's on the end side. */
  | { k: 'bubble'; liveKey?: string; text: string; meta: string; mine: boolean }
  | {
      k: 'tools';
      liveKey?: string;
      items: {
        label?: string;
        icon?: string;
        glyph?: ToolGlyph;
        /** A red count on the seal (the inbox bell). 0 or missing: no badge. */
        badge?: number;
        /** A small slashed marker on the seal (the bell while push is off). */
        off?: boolean;
        onTap: () => void;
      }[];
    }
  | { k: 'gap'; liveKey?: string; h?: number }
  | { k: 'card'; liveKey?: string; title?: string; children: Block[] }
  | {
      k: 'custom';
      liveKey?: string;
      h: number;
      /** Changes whenever the drawing must be redone (or patched in place via `patch`). */
      sig: string;
      draw: (ctx: CustomCtx) => void;
      /**
       * Optional in-place updater called instead of `PanelScene.rebuild()` when the surrounding panel
       * structure matches. Return `true` if `ctx.parent` was updated in place, or `false` to rebuild.
       */
      patch?: (ctx: CustomPatchCtx) => boolean;
      /** Optional payload for `draw`/`patch` read via `ctx.latest().data` (ignored by `modelSig`). */
      data?: unknown;
    };

export type CustomBlock = Extract<Block, { k: 'custom' }>;

export type CustomCtx = {
  scene: Phaser.Scene;
  parent: Phaser.GameObjects.Container;
  w: number;
  /** Stop the page scrolling while a finger drags something inside this block. */
  lockScroll: (on: boolean) => void;
  /** True when the last gesture moved far enough to be a scroll, so a tap should be ignored. */
  scrolled: () => boolean;
  /** Pointer position in this block's own coordinates (follows the page scroll). */
  toLocal: (p: Phaser.Input.Pointer) => { x: number; y: number };
  /** Ask the owner to rebuild (after the block's own drag changed something it keeps itself). */
  tick: () => void;
  /** Live accessor returning the latest `custom` block at this slot (fresh closures & `data` after patching). */
  latest: () => CustomBlock;
};

export type CustomPatchCtx = CustomCtx & {
  /** The previous `custom` block at this slot before the current update. */
  prev: CustomBlock;
};

export type PanelModel = {
  /** Load the Tiny Swords tower and wall tiles used by an outpost card. */
  regionDefenceArt?: boolean;
  /** Load the pack sprites used for map sites (forest, quarry, pasture, gold vein). */
  siteArt?: boolean;
  /** Load the painted buff and trap icons. */
  buffArt?: boolean;
  /** Load the castle and tower of a landmark season. */
  landmarkArt?: boolean;
  /** Load the pack buildings of this faction (slot buildings on a region card). */
  buildingArt?: 'blue' | 'red' | 'yellow' | 'purple' | 'black';
  /** Load the idle pose of every pack unit of this faction (unit cards in the train panel). */
  unitArt?: 'blue' | 'red' | 'yellow' | 'purple' | 'black';
  /** A short ribbon toast over the panel; shown once per new `id`. */
  toast?: { id: number; text: string; kind?: 'info' | 'good' | 'bad' };
  /** Sheet and modal: the tallest the sheet may be, as a share of the screen (the dimmed world stays visible above). */
  maxHeight?: number;
  /** Sheet and modal: heading beside the close button. */
  title?: string;
  blocks: Block[];
  /** Sheet and modal: blocks pinned under the title, outside the scroll (e.g. a row of jump buttons). */
  topBar?: Block[];
  /** Sheet and modal: blocks pinned under the scroll (a message field). */
  bottomBar?: Block[];
  /** Opens at the end and stays there while new content arrives, unless the player scrolled up. */
  stickToEnd?: boolean;
  /** Scroll the body to the heading with this anchor each time `n` changes. */
  scrollTo?: { id: string; n: number };
  /** Reset scroll to the top whenever this key changes (e.g. switching region tabs). */
  scrollKey?: string;
  onClose?: () => void;
  /** New-player guide: the control to light up. */
  spot?: PanelSpot;
  /** Float: briefly reveal a new world result. */
  entrance?: boolean;
};

/** One control of a panel: a top-level block, and optionally one button or chip in it, or a part of a custom block. */
export type PanelSpot = {
  /** Changes when the guide moves on: the panel then scrolls to the control once. */
  key: string;
  /** In `topBar`. */
  bar?: boolean;
  /** In `bottomBar`. */
  foot?: boolean;
  block: number;
  item?: number;
  part?: (w: number) => { x: number; y: number; w: number; h: number };
};

/** Drawn pictures for the floating tool seals (same round seal as the tab bar). */
export type ToolGlyph = 'fit' | 'banner' | 'list' | 'map' | 'plus' | 'minus' | 'armies' | 'bell';

/** page: fills the stage and scrolls; sheet: docked at the bottom; modal: sheet with a dim; float: no frame, sized to its content. */
export type PanelMode = 'page' | 'sheet' | 'modal' | 'float';

/** What the scene tells the DOM host about the native inputs it must lay over the canvas (CSS px, host-relative). */
export type InputRect = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  visible: boolean;
};

/** Signature of a model without its functions: equal signatures mean nothing visible changed. */
export function modelSig(m: PanelModel): string {
  return JSON.stringify(m, function (this: Record<string, unknown>, k: string, v: unknown) {
    if (k === 'draw' || k === 'patch' || k === 'data' || typeof v === 'function') return undefined;
    // What is typed into a native input never needs a redraw.
    if (k === 'value' && this['k'] === 'input') return undefined;
    return v;
  });
}

function customSigs(blocks?: readonly Block[]): string {
  if (!blocks?.length) return '';
  return blocks
    .map((b) => (b.k === 'custom' ? b.sig : b.k === 'card' ? customSigs(b.children) : ''))
    .join('');
}

/** Combined structural + custom signature for a `PanelModel`. */
export function panelSignature(m: PanelModel): string {
  return `${modelSig(m)}|${customSigs(m.topBar)}|${customSigs(m.blocks)}|${customSigs(m.bottomBar)}`;
}

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameJsonValue(a[i], b[i])) return false;
    return true;
  }
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  const ka = Object.keys(oa);
  const kb = Object.keys(ob);
  const isInput = oa['k'] === 'input' || ob['k'] === 'input';
  const ignored = (obj: Record<string, unknown>, k: string): boolean => {
    if (k === 'draw' || k === 'patch' || k === 'data') return true;
    if (isInput && k === 'value') return true;
    const v = obj[k];
    return v === undefined || typeof v === 'function';
  };
  for (const k of ka) {
    if (ignored(oa, k)) continue;
    if (ignored(ob, k) || !sameJsonValue(oa[k], ob[k])) return false;
  }
  for (const k of kb) {
    if (ignored(ob, k)) continue;
    if (ignored(oa, k)) return false;
  }
  return true;
}

/**
 * Fast allocation-free equality check matching `panelSignature(a) === panelSignature(b)`
 * without running `JSON.stringify` on unchanged renders.
 */
export function samePanelModel(a: PanelModel, b: PanelModel): boolean {
  if (a === b) return true;
  return sameJsonValue(a, b);
}

type Path = readonly (string | number)[];

/** Walk a block path (e.g. [3, 'items', 1]) to the latest version of that block. */
export function resolveBlock(blocks: readonly Block[], path: Path): Record<string, unknown> | undefined {
  let cur: unknown = blocks[path[0] as number];
  for (let i = 1; i < path.length; i += 2) {
    const list = (cur as Record<string, unknown> | undefined)?.[path[i] as string] as unknown[] | undefined;
    cur = list?.[path[i + 1] as number];
  }
  return cur as Record<string, unknown> | undefined;
}
