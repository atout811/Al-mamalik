/**
 * Smart Next-Step Advisor Pill: computes the single highest-priority next action from current kingdom state
 * without blocking the player. Guides new players through barracks -> first squad -> first bandit attack,
 * and reminds returning players about near-full stockpiles or idle builders.
 */
import type Phaser from 'phaser';
import type { MapViewRegion, SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { siteAction, slotAction, slotEntry, stockNow } from './economyView.ts';
import { activeWarnings } from './marchView.ts';
import { FIRST_ARMY } from '../guide/guideSteps.ts';
import type { RegionTab } from './regionBuildCard.ts';
import { countTotal } from './trainView.ts';

export type NextAction = {
  id: string;
  text: string;
  tone: 'gold' | 'info';
  target:
    | { kind: 'region'; regionId: string; tab: RegionTab; slot?: number }
    | { kind: 'bandit'; regionId: string }
    /** An army stands at a border: mine to lead, or somebody else's at my own land. */
    | { kind: 'assault'; regionId: string; assaultId: string }
    | { kind: 'defend'; regionId: string };
};

function findAffordableBuildRegion(map: SeasonMapView, now: number): MapViewRegion | null {
  const economy = map.economy;
  if (!economy) return null;
  const mine = map.regions.filter((r) => r.ownerId === map.myKingdomId && r.fog !== 'unseen');
  for (const r of mine) {
    const sites = r.sites ?? [];
    for (let i = 0; i < sites.length; i++) {
      const a = siteAction(r, i, economy, now);
      if (a.ok && a.short.length === 0) return r;
    }
    const slots = r.slots ?? [];
    for (let i = 0; i < slots.length; i++) {
      if (slots[i]?.building) {
        const a = slotAction(r, i, economy, now);
        if (a.ok && a.short.length === 0) return r;
      }
    }
  }
  return null;
}

export function computeNextAction(
  map: SeasonMapView,
  now: number,
  dismissed?: ReadonlySet<string>,
): NextAction | null {
  const economy = map.economy;
  const myId = map.myKingdomId;
  if (!economy || !myId) return null;
  for (const a of map.assaults ?? []) {
    if (dismissed?.has(`assault:${a.id}`)) continue;
    const place = map.regions.find((r) => r.id === a.regionId)?.name ?? 'الأرض';
    const by = map.kingdoms.find((k) => k.id === a.otherKingdomId)?.name ?? '';
    return a.role === 'attacker'
      ? {
          id: `assault:${a.id}`,
          text: a.open
            ? `معركة ${place} لسه مفتوحة: كمّلها`
            : a.den
              ? `جيشك على باب وكر ${place}: ادخل اقتحم`
              : `جيشك على باب ${place}: ادخل اهجم`,
          tone: 'gold',
          target: { kind: 'assault', regionId: a.regionId, assaultId: a.id },
        }
      : {
          id: `assault:${a.id}`,
          text: `جيش ${by} على باب ${place}: راجع دفاعك`,
          tone: 'gold',
          target: { kind: 'defend', regionId: a.regionId },
        };
  }
  if (activeWarnings(map, now).length > 0) return null;

  const ownRegions = map.regions.filter((r) => r.ownerId === myId && r.fog !== 'unseen');
  if (!ownRegions.length) return null;

  const capital = ownRegions.find((r) => r.isCapital) ?? ownRegions[0];
  if (!capital) return null;
  const barracksRegion = ownRegions.find((r) =>
    (r.slots ?? []).some((s) => s.building === 'barracks' && s.level >= 1),
  );
  const queuedBarracks = economy.queue.find((q) => q.target === 'slot' && q.building === 'barracks');
  const totalSoldiers =
    ownRegions.reduce((n, r) => n + countTotal(r.garrison ?? {}), 0) +
    map.armies.filter((a) => a.mine).reduce((n, a) => n + countTotal(a.units ?? {}), 0);
  const trainingCount = economy.training.length;

  const candidates: NextAction[] = [];

  // The castle's power waits for its holder and lasts only until the next reading.
  const castle = map.landmarks?.places.find((p) => p.kind === 'castle');
  if (castle?.powerHolderId === myId && !castle.power && (castle.powerUntil ?? 0) > now)
    candidates.push({
      id: `castle:${castle.powerUntil}`,
      text: 'القلعة معاك — اختار قوة النهارده',
      tone: 'gold',
      target: { kind: 'region', regionId: castle.regionId, tab: 'build' },
    });

  // Step 1/3: No barracks finished and none queued/building
  if (!barracksRegion && !queuedBarracks) {
    const targetRegion =
      ownRegions.find((r) =>
        (r.slots ?? []).some((s, pos) => !s.building && !slotEntry(economy, r.id, pos)),
      ) ?? capital;
    const emptyPos = (targetRegion.slots ?? []).findIndex(
      (s, pos) => !s.building && !slotEntry(economy, targetRegion.id, pos),
    );
    const place = targetRegion.name ?? 'عاصمتك';
    const full = totalSoldiers > 0 && stockNow(economy, now).some((s) => s.full);
    candidates.push({
      id: 'onboard:barracks',
      // A kingdom that already has soldiers is not starting its army; a full store is what costs it now.
      text: full
        ? `المخزون مليان والإنتاج واقف: ابني ثكنة في ${place}`
        : totalSoldiers > 0
          ? `ابني ثكنة في ${place} عشان تدرّب جنود جديدة`
          : `خطوة ${arDigits(1)}/${arDigits(3)}: ابني ثكنة في ${place} عشان تبدأ جيشك`,
      tone: 'gold',
      target: {
        kind: 'region',
        regionId: targetRegion.id,
        tab: 'train',
        ...(emptyPos >= 0 ? { slot: emptyPos } : {}),
      },
    });
  }

  // Step 2/3: Barracks standing, 0 soldiers and 0 training
  if (barracksRegion && totalSoldiers === 0 && trainingCount === 0) {
    candidates.push({
      id: 'onboard:train',
      text: `خطوة ${arDigits(2)}/${arDigits(3)}: درّب أول فرقة جنود في ${barracksRegion.name ?? 'أرضك'}`,
      tone: 'gold',
      target: { kind: 'region', regionId: barracksRegion.id, tab: 'train' },
    });
  }

  // Step 3/3: Early kingdom (<= 3 regions), enough troops to win, no marching armies -> attack adjacent bandits
  const marching = map.armies.some((a) => a.mine && (a.status === 'marching' || a.status === 'fighting'));
  if (ownRegions.length <= 3 && totalSoldiers >= 10 && !marching) {
    const ownSet = new Set(ownRegions.map((r) => r.id));
    const adjIds = new Set<string>();
    for (const [a, b] of map.roads) {
      if (ownSet.has(a) && !ownSet.has(b)) adjIds.add(b);
      if (ownSet.has(b) && !ownSet.has(a)) adjIds.add(a);
    }
    const rankRichness = { poor: 0, normal: 1, rich: 2 } as const;
    const bandit = map.regions
      .filter((r) => adjIds.has(r.id) && r.ownerId === null && r.fog !== 'unseen')
      .sort(
        (a, b) => (rankRichness[a.richness ?? 'normal'] ?? 1) - (rankRichness[b.richness ?? 'normal'] ?? 1),
      )[0];
    if (
      bandit &&
      totalSoldiers >= (bandit.den?.size ?? countTotal(FIRST_ARMY[bandit.richness ?? 'normal']))
    ) {
      candidates.push({
        id: `onboard:expand:${bandit.id}`,
        text: `خطوة ${arDigits(3)}/${arDigits(3)}: وسّع مملكتك — هاجم ${bandit.name ?? 'أرض قطاع الطرق'}`,
        tone: 'gold',
        target: { kind: 'bandit', regionId: bandit.id },
      });
    }
  }

  // Returning player: stockpile near/at cap (>= 90%) + affordable build
  const nearCap = stockNow(economy, now).some((s) => s.near);
  const buildTarget = findAffordableBuildRegion(map, now);
  if (nearCap && buildTarget) {
    candidates.push({
      id: `econ:cap:${buildTarget.id}`,
      text: `المخزون قرب يتملى — استثمره في ${buildTarget.name ?? 'أرضك'}`,
      tone: 'gold',
      target: { kind: 'region', regionId: buildTarget.id, tab: 'build' },
    });
  }

  // Returning player: idle builder + affordable upgrade
  const mainFree = economy.lanes.main.active < economy.lanes.main.maxActive;
  if (mainFree && buildTarget) {
    candidates.push({
      id: `econ:idle:${buildTarget.id}`,
      text: `عمّال فاضيين (${arDigits(economy.lanes.main.active)}/${arDigits(economy.lanes.main.maxActive)}) — طوّر ${buildTarget.name ?? 'أرضك'}`,
      tone: 'info',
      target: { kind: 'region', regionId: buildTarget.id, tab: 'build' },
    });
  }

  for (const c of candidates) {
    if (!dismissed?.has(c.id)) return c;
  }
  return null;
}

type AdvisorData = { action: NextAction; onTap: () => void; onDismiss: () => void };
type AdvisorHandle = {
  g: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  w: number;
  maxTxtW: number;
  tone: 'gold' | 'info';
  text: string;
};
const advisorHandles = new WeakMap<Phaser.GameObjects.Container, AdvisorHandle>();

export function advisorPillBlock(action: NextAction, onTap: () => void, onDismiss: () => void): Block {
  const h = 46;
  const data: AdvisorData = { action, onTap, onDismiss };
  return {
    k: 'custom',
    h,
    sig: 'adv',
    data,
    draw: ({ scene, parent, w, latest }) => {
      const bgColor = action.tone === 'gold' ? 0xfff3cc : WORLD.paper;
      const borderColor = action.tone === 'gold' ? 0xc99a2e : WORLD.ink;
      const g = scene.add.graphics();
      g.fillStyle(bgColor, 0.96).fillRoundedRect(0, 0, w, h, 14);
      g.lineStyle(2.5, borderColor, 1).strokeRoundedRect(0, 0, w, h, 14);
      parent.add(g);

      // Dismiss X on far left (RTL end)
      const dismissW = 42;
      const xTxt = kitText(scene, dismissW / 2, h / 2, '✕', {
        size: 14,
        bold: true,
        color: COLORS.inkSoft,
        align: 'center',
      }).setOrigin(0.5);
      parent.add(xTxt);

      // Main label + arrow
      const txtRight = w - 14;
      const maxTxtW = w - dismissW - 34;
      const label = kitText(scene, txtRight, h / 2, action.text, {
        size: 13,
        bold: true,
        color: COLORS.ink,
      }).setOrigin(1, 0.5);
      if (label.width > maxTxtW) label.setScale(maxTxtW / label.width);
      const arrow = kitText(scene, dismissW + 6, h / 2, '‹', {
        size: 18,
        bold: true,
        color: '#7a5208',
      }).setOrigin(0, 0.5);
      parent.add([label, arrow]);

      const mainHit = scene.add
        .zone(dismissW, 0, w - dismissW, h)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      mainHit.on('pointerdown', () => g.setAlpha(0.8));
      mainHit.on('pointerout', () => g.setAlpha(1));
      mainHit.on('pointerup', () => {
        g.setAlpha(1);
        ((latest().data as AdvisorData | undefined) ?? data).onTap();
      });

      const closeHit = scene.add
        .zone(0, 0, dismissW, h)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      closeHit.on('pointerup', () => ((latest().data as AdvisorData | undefined) ?? data).onDismiss());
      parent.add([mainHit, closeHit]);
      advisorHandles.set(parent, { g, label, w, maxTxtW, tone: action.tone, text: action.text });
    },
    patch: ({ parent, latest }) => {
      const ah = advisorHandles.get(parent);
      if (!ah) return false;
      const d = (latest().data as AdvisorData | undefined) ?? data;
      if (d.action.tone !== ah.tone) {
        ah.tone = d.action.tone;
        const bgColor = ah.tone === 'gold' ? 0xfff3cc : WORLD.paper;
        const borderColor = ah.tone === 'gold' ? 0xc99a2e : WORLD.ink;
        ah.g.clear();
        ah.g.fillStyle(bgColor, 0.96).fillRoundedRect(0, 0, ah.w, h, 14);
        ah.g.lineStyle(2.5, borderColor, 1).strokeRoundedRect(0, 0, ah.w, h, 14);
      }
      if (d.action.text !== ah.text) {
        ah.text = d.action.text;
        setKitText(ah.label, ah.text);
        ah.label.setScale(ah.label.width > ah.maxTxtW ? ah.maxTxtW / ah.label.width : 1);
      }
      return true;
    },
  };
}
