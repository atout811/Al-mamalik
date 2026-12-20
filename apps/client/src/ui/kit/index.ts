/**
 * In-game UI kit on Tiny Swords UI. Everything is a Phaser game object; nothing here touches the DOM.
 *
 *   preload():  loadTsAssets(this, { groups: ['ui'] })
 *   create():   prepareKit(this)            // once per game, cuts the nine-patch frames
 *   use:        kitPanel / kitBanner / kitButton / kitIconButton / kitRow / kitChip / kitBar /
 *               kitToast / kitModal / kitText (RTL aware)
 *
 * Coordinates are logical px of a ~390 px wide view (see `viewSize`). Text is created at the camera zoom.
 */
export { prepareKit, COLORS, FONTS, PATCHES, TYPE, PLAYER_COLORS, playerColor, WORLD } from './theme.ts';
export { Patch } from './patch.ts';
export { shade, gemKey, pedestalKey, selectRingKey, paintedTexture } from './paint.ts';
export {
  paintSeal,
  paintGlyph,
  glyphColor,
  glyphSeal,
  UI_GAME_CONFIG,
  type GlyphName,
  type SealState,
} from './glyphs.ts';
export {
  kitText,
  setKitText,
  isRtl,
  viewSize,
  poolKitTexts,
  recycleKitTexts,
  type TextOpts,
} from './text.ts';
export {
  kitPanel,
  PANEL_PAD,
  kitBanner,
  kitButton,
  KitButton,
  kitIconButton,
  kitRow,
  kitChip,
  kitBar,
  kitToast,
  kitModal,
  type PanelVariant,
  type BannerColor,
  type ButtonOpts,
  type RowOpts,
  type ChipHandle,
  type ToastKind,
  type ModalOpts,
  type ModalHandle,
} from './parts.ts';
