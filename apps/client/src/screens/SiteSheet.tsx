import { useState } from 'react';
import {
  currentAmount,
  DAMAGE,
  damageFactor,
  repairQuote,
  RESOURCES,
  SITE_DEFS,
  SITE_RAID,
  SITES,
  siteRatePerHour,
  toolsCost,
  type ResourceCost,
} from '@mamalik/shared';
import { api, type MapRegion, type MapSite, type MapView } from '../api.ts';
import { formatDuration, formatPerHour } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { KingdomState } from '../useKingdom.ts';

const resourceName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';
const costText = (cost: ResourceCost) =>
  Object.entries(cost)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([r, n]) => `${n} ${resourceName(r)}`)
    .join(' + ');

/** The compact sheet for one world site: your own (staff, unstaff, tools) or someone else's (what a raid would take). */
export function SiteSheet({
  state,
  map,
  region,
  site,
  onChanged,
  onRaid,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  region: MapRegion;
  site: MapSite;
  /** A crew or tools changed: reload the map. */
  onChanged: () => void;
  /** Start a march to raid this site. */
  onRaid: (regionId: string, siteKey: string) => void;
  onClose: () => void;
}) {
  const { kingdom, busy, now, run } = state;
  const def = SITE_DEFS[site.kind];
  const mine = region.ownerKingdomId === map.myKingdomId;
  const [draft, setDraft] = useState<number | null>(null);
  const idle = site.idleUntil !== null && site.idleUntil > now;
  const title = `${def.nameAr} · ${region.name}`;
  const blocks: Block[] = [];

  if (!mine) {
    const staffed = site.workers > 0;
    blocks.push({
      k: 'text',
      tone: 'muted',
      text: `${def.nameAr} بيطلّع ${resourceName(def.resource)}. صاحبه: ${region.ownerName ?? 'محدش'}.`,
    });
    blocks.push({
      k: 'text',
      tone: staffed ? 'ink' : 'muted',
      text: idle
        ? `واقف بعد غارة، هيرجع يشتغل كمان ${formatDuration((site.idleUntil ?? now) - now)}.`
        : staffed
          ? `${site.workers} شغّالين فيه${site.tools ? ' بأدوات' : ''}.`
          : 'مفيش حد شغّال فيه، فمفيش حاجة تتنهب.',
    });
    const owner = region.ownerKingdomId;
    if (owner && !kingdom?.vassals.some((v) => v.id === owner) && kingdom?.vassalage?.overlordId !== owner) {
      const raidable = staffed && !idle && !region.isCapital;
      blocks.push({
        k: 'button',
        label: raidable ? 'غارة على الموقع' : 'مفيش غارة دلوقتي',
        color: 'red',
        disabled: !raidable,
        onTap: () => onRaid(region.id, site.key),
      });
      if (raidable)
        blocks.push({
          k: 'text',
          size: 13,
          tone: 'muted',
          text: `الجيش بيحارب حامية الإقليم الأول. لو كسب، بياخد حوالي ${SITE_RAID.stealHours} ساعات من إنتاجه والموقع بيقف ${SITE_RAID.idleHours} ساعات. الإقليم نفسه ما بيتحتلش.`,
        });
    }
    return <PanelCanvas mode="sheet" model={{ title, onClose, blocks }} label={title} />;
  }

  const headroom = kingdom?.people.recruitHeadroom ?? 0;
  const maxCrew = Math.min(def.maxWorkers, site.workers + Math.max(0, headroom));
  const crew = Math.min(draft ?? site.workers, maxCrew);
  const rate = siteRatePerHour(site.kind, { workers: crew, tools: site.tools, damage: site.damage ?? 0 });
  const hurt = site.damage ?? 0;
  const repairing = !!site.repairUntil && site.repairUntil > now;
  const quote = repairQuote(hurt, !!kingdom?.bonuses?.catchUp);
  const firstEquipped = !map.regions.some(
    (r) => r.ownerKingdomId === map.myKingdomId && r.sites?.some((s) => s.tools),
  );
  const price = toolsCost(site.kind, firstEquipped);
  const have = (id: string) => {
    const r = kingdom?.resources[id as keyof NonNullable<typeof kingdom>['resources']];
    return r ? currentAmount(r, now) : 0;
  };
  const canPay = Object.entries(price).every(([r, n]) => have(r) >= (n ?? 0));
  const changed = crew !== site.workers;
  const save = (tools: boolean) =>
    void run(() => api.staffSite(kingdom?.id ?? '', region.id, site.key, crew, tools), false).then((ok) => {
      if (ok) {
        setDraft(null);
        onChanged();
      }
    });

  if (hurt > 0)
    blocks.push({
      k: 'text',
      tone: 'bad',
      text: repairing
        ? `بيتصلّح، يخلص كمان ${formatDuration((site.repairUntil ?? now) - now)}.`
        : `${DAMAGE.nameAr[hurt] ?? ''}: بيطلّع ${Math.round(damageFactor(hurt) * 100)}% بس لحد ما تصلّحه.`,
    });
  blocks.push({
    k: 'text',
    tone: idle ? 'bad' : 'ink',
    text: idle
      ? `الموقع واقف بعد غارة، بيرجع يشتغل كمان ${formatDuration((site.idleUntil ?? now) - now)}.`
      : `${crew > 0 ? formatPerHour(rate) : '0'} ${resourceName(def.resource)} في الساعة${crew > 0 ? '' : ' (فاضي)'}. بيفضل يشتغل وإنت بعيد.`,
  });
  if (hurt > 0 && !repairing)
    blocks.push({
      k: 'button',
      label: `صلّح · ${costText(quote.cost)} · ${formatDuration(quote.hours * 3_600_000)}`,
      color: 'red',
      disabled: busy || !Object.entries(quote.cost).every(([r, n]) => have(r) >= (n ?? 0)),
      onTap: () =>
        void run(
          () => api.repair(kingdom?.id ?? '', { kind: 'site', regionId: region.id, siteKey: site.key }),
          false,
        ).then((ok) => ok && onChanged()),
    });
  blocks.push({
    k: 'stepper',
    label: `العمّال (أقصى ${def.maxWorkers}، فاضل ${Math.max(0, headroom)} من الناس)`,
    value: crew,
    min: 0,
    max: maxCrew,
    onChange: setDraft,
  });
  if (maxCrew < def.maxWorkers && headroom <= 0)
    blocks.push({
      k: 'text',
      size: 13,
      tone: 'muted',
      text: 'مفيش ناس فاضية. العمّال بيطلعوا من شعبك زي الجنود، فارفع الرضا أو ابني بيوت.',
    });
  blocks.push({
    k: 'button',
    label: crew === 0 ? 'رجّع العمّال' : changed ? 'شغّل' : 'تمام',
    disabled: busy || !changed,
    onTap: () => save(false),
  });
  if (site.tools)
    blocks.push({ k: 'text', size: 14, tone: 'good', text: `الأدوات جاهزة: الإنتاج ×${SITES.toolsBoost}.` });
  else
    blocks.push(
      {
        k: 'button',
        label: `جيب الأدوات ×${SITES.toolsBoost} · ${costText(price)}`,
        color: 'red',
        disabled: busy || !canPay,
        onTap: () => save(true),
      },
      {
        k: 'text',
        size: 13,
        tone: canPay ? 'muted' : 'bad',
        text: firstEquipped
          ? 'أول موقع بتجهّزه بنصف السعر. الأدوات بتفضل حتى لو رجّعت العمّال.'
          : 'الأدوات بتتشترى مرة واحدة وبتفضل حتى لو رجّعت العمّال.',
      },
    );
  blocks.push({
    k: 'text',
    size: 13,
    tone: 'muted',
    text: 'لو عدو غلب حاميتك ممكن ينهب الموقع: بياخد جزء من الإنتاج والموقع بيقف شوية.',
  });
  return <PanelCanvas mode="sheet" model={{ title, onClose, blocks }} label={title} />;
}
