/**
 * Combat V6 unit upgrade sheet (modal, opened from the capital card and from the training tab): seven rows, level
 * pips with the next step ghosted, next cost and time, what the level adds now and in total, and the one upgrade that
 * runs at a time with its countdown (the other rows say why they wait). Kingdom-wide, so it is a sheet of its own and
 * not a region tab.
 */
import {
  V6_UNIT_NAMES,
  picksOf,
  unitsAtSeasonTime,
  type EraSeason,
  realMs,
  type KingdomEconomyView,
  type SkillPicks,
  type StockResource,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import type { RunningUpgradeV6, UnitLevelsV6 } from '../formation/levelsV6.ts';
import { SLOTS_H, drawSlots, hasSkills } from '../skills/pick.ts';
import { kitText, setKitText } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { costLine, everySecond, rowButton } from './buildUi.ts';
import { countdown, shortOf, stockNow } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { seasonClock } from './seasonClock.ts';
import { drawPips, frame, timeText } from './trainCardV6.ts';
import {
  upgradeBlocker,
  upgradeGainText,
  upgradeIntroText,
  upgradeRows,
  upgradeTotalText,
  type UpgradeRow,
} from './trainV6.ts';

export interface UpgradeSheetOpts {
  economy: KingdomEconomyView;
  now: number;
  season?: EraSeason;
  levels: UnitLevelsV6;
  upgrade: RunningUpgradeV6 | null;
  busy: boolean;
  color?: number;
  /** Only in a season whose characters learn: what is picked, and the way to a place. */
  skills?: { readonly all: readonly SkillPicks[]; readonly open: (unit: V6Unit, slot: number) => void };
  onStart: (unit: V6Unit) => void;
  onExplain: (text: string) => void;
  close: () => void;
}

const ROW_H = 132;
const GAP = 8;

function rows(o: UpgradeSheetOpts): Block {
  const have = Object.fromEntries(stockNow(o.economy, o.now).map((s) => [s.id, s.amount])) as Record<
    StockResource,
    number
  >;
  const units = unitsAtSeasonTime(o.season, o.now);
  const list = upgradeRows(o.levels, o.upgrade, have, o.now).filter((row) => units.includes(row.unit));
  const { skills } = o;
  const learns = (r: UpgradeRow) => !!skills && hasSkills(r.unit);
  const tall = list.map((r) => ROW_H + (learns(r) ? SLOTS_H : 0));
  const top = tall.map((_, i) => tall.slice(0, i).reduce((n, h) => n + h + GAP, 0));
  const picked = skills?.all.map((p) => `${p.unit}${p.picks.join('.')}${p.changes}`).join() ?? '-';
  const runName = o.upgrade ? V6_UNIT_NAMES[o.upgrade.unit].nameAr : null;
  return {
    k: 'custom',
    h: tall.reduce((n, h) => n + h + GAP, -GAP),
    sig: `v6up:${list.map((r) => `${r.unit}${r.level}${r.state}`).join()}:${o.upgrade?.completesAt ?? 0}:${o.busy ? 1 : 0}:${picked}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const ticks: (() => void)[] = [];
      list.forEach((r: UpgradeRow, i) => {
        const card = frame(scene, top[i] ?? 0, w, tall[i] ?? ROW_H, r.state === 'running');
        if (skills && learns(r))
          card.add(
            drawSlots(scene, {
              picks: picksOf(skills.all, r.unit).picks,
              level: r.level,
              w,
              y: ROW_H - 8,
              scrolled,
              onTap: (slot) => skills.open(r.unit, slot),
            }),
          );
        const tok = drawFighterToken(scene, r.unit, r.level, { r: 17, badge: false });
        tok.setPosition(w - 30, 34);
        card.add(tok);
        const tx = w - 58;
        card.add(
          kitText(scene, tx, 20, V6_UNIT_NAMES[r.unit].nameAr, { size: 16, bold: true }).setOrigin(1, 0.5),
        );
        card.add(drawPips(scene, 124, 20, r.level, 5, r.toLevel));
        const infoW = tx - 124;
        const info = kitText(scene, tx, 68, '', { size: 12, bold: true, color: '#7a5208' }).setOrigin(1, 0.5);
        card.add(info);
        const most = r.state === 'max';
        const total = kitText(scene, most ? tx : w - 14, most ? 70 : 109, upgradeTotalText(r), {
          size: 12,
          bold: true,
        }).setOrigin(1, 0.5);
        if (total.width > w - 28) total.setScale((w - 28) / total.width);
        card.add(total);
        if (r.state === 'max') {
          card.add(
            kitText(scene, tx, 46, `مستوى ${arDigits(r.level)}: أعلى مستوى ✓`, {
              size: 13,
              bold: true,
              color: '#2e6a3a',
            }).setOrigin(1, 0.5),
          );
        } else if (r.state === 'running') {
          card.add(
            kitText(scene, tx, 46, `بيتطور لمستوى ${arDigits(r.toLevel)}`, {
              size: 13,
              bold: true,
            }).setOrigin(1, 0.5),
          );
          let last = '';
          ticks.push(() => {
            const t = `باقي ${countdown((r.completesAt ?? 0) - gameNow())}`;
            if (t !== last) {
              last = t;
              setKitText(info, t);
            }
          });
        } else {
          const short = shortOf(o.economy, r.cost, o.now);
          card.add(costLine(scene, tx, 46, r.cost, new Set(short.map((s) => s.id)), tx - 12));
          setKitText(info, r.opensAt ? `بيفتح بعد ${countdown(r.opensAt - o.now)}` : upgradeGainText(r.unit));
          card.add(
            kitText(scene, tx, 88, `المدة: ${timeText(realMs(seasonClock(), r.baseMs))}`, {
              size: 12,
            }).setOrigin(1, 0.5),
          );
          if (info.width > infoW) info.setScale(infoW / info.width);
        }
        if (r.state !== 'max') {
          const why = upgradeBlocker(r, runName);
          card.add(
            rowButton(scene, {
              x: 8,
              y: 54,
              w: 108,
              label: r.state === 'running' ? 'شغال' : r.state === 'locked' ? 'مقفول' : 'طوّر',
              color: 'blue',
              dim: o.busy || !!why,
              scrolled,
              onTap: () => {
                if (o.busy) return;
                if (why) o.onExplain(why);
                else o.onStart(r.unit);
              },
            }),
          );
        }
        parent.add(card);
      });
      if (ticks.length) everySecond(scene, parent, () => ticks.forEach((f) => f()));
    },
  };
}

export function upgradeSheetV6(o: UpgradeSheetOpts): PanelModel {
  return {
    title: 'تطوير الجنود',
    maxHeight: 0.9,
    onClose: o.close,
    blocks: [
      {
        k: 'text',
        text: 'المستوى للمملكة كلها: كل جنود النوع ده في كل الأقاليم بياخدوه. تطوير واحد بس في المرة.',
        tone: 'muted',
        size: 13,
      },
      { k: 'text', text: upgradeIntroText(), tone: 'muted', size: 13 },
      rows(o),
    ],
  };
}
