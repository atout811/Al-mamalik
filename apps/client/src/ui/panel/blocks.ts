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
  | { k: 'title'; text: string; color?: BannerColor }
  | {
      k: 'heading';
      text: string;
      tone?: Tone;
      /** A jump target for `PanelModel.scrollTo`. */ anchor?: string;
    }
  | { k: 'text'; text: string; size?: number; tone?: Tone; center?: boolean }
  | {
      k: 'row';
      title: string;
      subtitle?: string;
      value?: string;
      icon?: string;
      onTap?: () => void;
      h?: number;
      wrapTitle?: boolean;
    }
  | ({ k: 'button' } & ButtonSpec)
  | { k: 'buttons'; items: ButtonSpec[] }
  | {
      k: 'chips';
      tiles?: boolean;
      items: {
        label: string;
        icon?: string;
        symbol?: string;
        on?: boolean;
        disabled?: boolean;
        /** A small red dot on the chip's upper corner: something new behind it (today's decree). */
        dot?: boolean;
        onTap?: () => void;
      }[];
    }
  | { k: 'bar'; fill: number; label?: string }
  | { k: 'steps'; filled: number; total: number; label: string; tone?: Tone }
  | {
      k: 'stepper';
      label: string;
      value: number;
      min: number;
      max: number;
      step?: number;
      onChange: (n: number) => void;
    }
  | {
      k: 'input';
      id: string;
      label: string;
      value: string;
      type?: 'text' | 'email';
      maxLength?: number;
      /** Latin text such as an email: typed left-to-right. */
      ltr?: boolean;
      onChange: (v: string) => void;
      onEnter?: () => void;
    }
  | {
      k: 'tools';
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
  | { k: 'gap'; h?: number }
  | { k: 'card'; title?: string; children: Block[] }
  | {
      k: 'custom';
      h: number;
      /** Changes whenever the drawing must be redone. */
      sig: string;
      draw: (ctx: CustomCtx) => void;
    };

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
};

export type PanelModel = {
  /** Load the Tiny Swords tower and wall tiles used by an outpost card. */
  regionDefenceArt?: boolean;
  /** Load the pack sprites used for map sites (forest, quarry, pasture, gold vein). */
  siteArt?: boolean;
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
  /** Scroll the body to the heading with this anchor each time `n` changes. */
  scrollTo?: { id: string; n: number };
  onClose?: () => void;
  /** Float: briefly reveal a new world result. */
  entrance?: boolean;
};

/** Drawn pictures for the floating tool seals (same round seal as the tab bar). */
export type ToolGlyph = 'fit' | 'list' | 'map' | 'plus' | 'minus' | 'armies' | 'bell';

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
    if (k === 'draw' || typeof v === 'function') return undefined;
    // What is typed into a native input never needs a redraw.
    if (k === 'value' && this['k'] === 'input') return undefined;
    return v;
  });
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
