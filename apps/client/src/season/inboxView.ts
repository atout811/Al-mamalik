/** What the results inbox shows (step 10), as plain data. The Phaser cards are in inboxCard.ts. */
import type { InboxItemView, InboxView } from '@mamalik/shared';

/** The most battle cards the sticky stack shows; the rest wait behind a "+N" chip that opens the sheet. */
export const STACK_MAX = 2;

export const isBattle = (i: InboxItemView): i is Extract<InboxItemView, { kind: 'battle' }> =>
  i.kind === 'battle';

/** Only trust an explicit ID that is present on this season's map. */
export const battleRegion = (i: InboxItemView, regionIds: readonly string[]): string | null =>
  (isBattle(i) || i.kind === 'landmark') && i.data.regionId && regionIds.includes(i.data.regionId)
    ? i.data.regionId
    : null;

/** A warning is actionable only while its army is still in the map's live warnings. */
export const activeWarning = (i: InboxItemView, warningArmyIds: readonly string[]): boolean =>
  i.kind === 'warning' && warningArmyIds.includes(i.data.armyId);

/** The unseen battles that sit in the sticky stack, newest first, and how many more items wait in the bell. */
export function stackOf(inbox: InboxView | null): { shown: InboxItemView[]; more: number } {
  const shown = (inbox?.items ?? []).filter(isBattle).slice(0, STACK_MAX);
  return { shown, more: Math.max(0, (inbox?.unseen ?? 0) - shown.length) };
}

/** Count on the bell (0 = no badge). */
export const bellBadge = (inbox: InboxView | null): number => inbox?.unseen ?? 0;

/** The sheet: still loading, empty, or a list (with "تمام على الكل" once there is more than one card). */
export function sheetPlan(
  inbox: InboxView | null,
  loaded: boolean,
): { state: 'loading' | 'empty' | 'list'; items: readonly InboxItemView[]; showAll: boolean } {
  const items = inbox?.items ?? [];
  if (!loaded) return { state: 'loading', items, showAll: false };
  if (items.length === 0) return { state: 'empty', items, showAll: false };
  return { state: 'list', items, showAll: items.length > 1 };
}
