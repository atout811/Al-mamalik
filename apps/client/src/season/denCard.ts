/** A den on the map: what holds this land and why there are so many of them, what waits at its door, and how it ended. */
import {
  den,
  isV6Unit,
  type AssaultView,
  type BattleReplayView,
  type DenView,
  type PowerId,
  type SeasonMapView,
} from '@mamalik/shared';
import { ENDS, HOLDS, lookOf, PLACE_NAMES, reasonFor } from '../beast/den/words.ts';
import { NAMES } from '../beast/turns/words.ts';
import { arDigits } from '../digits.ts';
import { powerBlocks } from '../powers/words.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { chipTime } from './marchView.ts';

const { DEN_SEASON, DEN_SQUAD, sizeOf } = den;

/** "الدخول: باب وزيت، الساحة: خيل"; a small one: "ساحة بس، وفيها خيل". */
function layout(v: DenView): string {
  const { places } = sizeOf(v.size);
  return places.length === 1
    ? `${HOLDS[0] ?? ''}، وفيها ${lookOf(v.shape, 'yard').note}`
    : places.map((p) => `${PLACE_NAMES[p]}: ${lookOf(v.shape, p).note}`).join('، ');
}

/** On the land's card: why there are so many. Before the army leaves: what is settled then. */
export const denCard = (v: DenView, leaving = false): Block => ({
  k: 'card',
  title: `وكر فيه ${arDigits(v.size)} من قطاع الطرق`,
  children: [
    { k: 'text', text: layout(v), size: 15 },
    leaving
      ? {
          k: 'text',
          text: 'شكل الوكر بيتغيّر كل يوم. اللي شايفه ساعة ما جيشك يطلع هو اللي هتقابله.',
          tone: 'muted',
          size: 14,
        }
      : { k: 'text', text: reasonFor(v.lands), tone: 'muted', size: 14 },
  ],
});

/** Before he opens a den that waits: it is one try, so nothing here is a surprise. */
export function denSheet(o: {
  map: SeasonMapView;
  view: AssaultView & { readonly den: DenView };
  now: number;
  busy: boolean;
  /** The kingdom's power that goes along. */
  power: PowerId | null;
  onPower: (id: PowerId | null) => void;
  onStart: () => void;
  onClose: () => void;
}): PanelModel {
  const { map, view } = o;
  const units = Object.entries(map.armies.find((a) => a.id === view.armyId)?.units ?? {});
  const list = units.flatMap(([u, n]) => (isV6Unit(u) && n ? [`${arDigits(n)} ${NAMES[DEN_SQUAD[u]]}`] : []));
  const say = (text: string, size = 16): Block => ({ k: 'text', text, size, center: true });
  return {
    onClose: o.onClose,
    blocks: [
      {
        k: 'title',
        text: `وكر ${map.regions.find((r) => r.id === view.regionId)?.name ?? 'قطاع الطرق'}`,
        color: 'red',
      },
      say(
        view.open
          ? 'المعركة لسه مفتوحة، واللي عملته فيها محفوظ.'
          : `جيشك قدام ${arDigits(view.den.size)} من قطاع الطرق.`,
      ),
      say(layout(view.den)),
      { k: 'card', title: 'جيشك', children: [{ k: 'text', text: list.join('، ') || 'مفيش جنود', size: 15 }] },
      ...(view.open
        ? []
        : [
            ...powerBlocks({
              corridors: map.corridors,
              place: 'den',
              picked: o.power,
              onPick: o.onPower,
            }),
            say(
              `لو مادخلتش هيهجموا لوحدهم بعد ${chipTime(view.dueAt - o.now)}، ومن غيرك فرصتهم أقل بكتير.`,
              15,
            ),
          ]),
      {
        k: 'text',
        text: `مرة واحدة بس، ومعاك ${arDigits(DEN_SEASON.openMs / 60_000)} دقيقة من ساعة ما تدخل. لو قفلت اللعبة ارجع كمّل، ولو مارجعتش بيتحسب اللي عملته. لو ماخدتش الإقليم هتخسر نص اللي فاضلين معاك.`,
        size: 14,
        tone: 'muted',
        center: true,
      },
    ],
    // Always in sight: with a power to pick, the page is longer than a phone.
    bottomBar: [
      {
        k: 'button',
        label: view.open ? 'كمّل المعركة' : 'اقتحم الوكر',
        color: 'red',
        onTap: () => !o.busy && o.onStart(),
      },
    ],
  };
}

/** A raid that is over, in a few lines: it is played, not watched. */
export function denResult(
  battle: BattleReplayView,
  log: den.DenLog,
  back: { label: string; go: () => void },
): PanelModel {
  const { setup, summary } = log;
  const army = setup.troops.reduce((n, t) => n + t.men, 0);
  const lost = Object.entries(summary.attacker.lost).flatMap(([u, n]) =>
    isV6Unit(u) && n ? [`${arDigits(n)} ${NAMES[DEN_SQUAD[u]]}`] : [],
  );
  const line = (text: string): Block => ({ k: 'text', text, size: 16, center: true });
  return {
    onClose: back.go,
    blocks: [
      {
        k: 'title',
        text: battle.regionName ? `وكر ${battle.regionName}` : 'وكر قطاع الطرق',
        color: 'red',
      },
      {
        k: 'text',
        text: ENDS[summary.end],
        tone: summary.won ? 'good' : 'bad',
        size: 22,
        center: true,
      },
      {
        k: 'card',
        title: battle.attacker.name ?? 'الجيش',
        children: [
          line(`${arDigits(army)} جندي قدام ${arDigits(setup.size)} من قطاع الطرق`),
          line(`وقّعوا ${arDigits(summary.felled)}، وفضل منهم ${arDigits(summary.left)}`),
          ...(lost.length ? [line(`الخساير: ${lost.join('، ')}`)] : []),
          line(`المعركة خدت ${arDigits(summary.turns)} دور`),
        ],
      },
      { k: 'button', label: back.label, onTap: back.go },
    ],
  };
}
