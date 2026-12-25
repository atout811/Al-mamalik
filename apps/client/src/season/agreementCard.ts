import {
  AGREEMENTS,
  AID,
  ALL_SIM_UNITS,
  STOCK_RESOURCES,
  STOCK_RESOURCE_NAMES,
  nextClashAt,
  daySpeed,
  timedActive,
  type AgreementTerms,
  type AgreementView,
  type SeasonMapView,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { arrivalText } from './marchView.ts';
import { UNIT_NAME } from './trainView.ts';

const KIND: Record<AgreementTerms['kind'], string> = {
  trade: 'تجارة دورية',
  protection: 'حماية مدفوعة',
  passage: 'إذن مرور',
};
const PURPOSE = {
  trade: 'تجاري',
  defensive: 'دفاعي',
  offensive: 'هجومي',
  all: 'شامل',
} as const;
const STATUS: Record<AgreementView['status'], string> = {
  offered: 'في انتظار الرد',
  active: 'شغّال',
  declined: 'اترفض',
  expired: 'انتهى',
  fulfilled: 'اتنفّذ',
  refunded: 'الأجر رجع',
  partial: 'جزء من الأجر اتدفع والباقي رجع',
};
const SHIPMENT: Record<AgreementView['shipments'][number]['status'], string> = {
  traveling: 'في الطريق',
  delivered: 'وصلت',
  intercepted: 'اتقطعت',
  missed: 'الدفعة اتفوّتت',
};

/** "300 أكل + 150 خشب", in the game's usual resource order. */
function cargoText(cargo: StockCost): string {
  return STOCK_RESOURCES.filter((resource) => cargo[resource])
    .map((resource) => arDigits(cargo[resource] ?? 0) + ' ' + STOCK_RESOURCE_NAMES[resource])
    .join(' + ');
}

export function agreementDetail(terms: AgreementTerms, map: SeasonMapView, now: number): string {
  if (terms.kind === 'trade') {
    return (
      cargoText(terms.send) +
      (terms.want ? ' مقابل ' + cargoText(terms.want) : '') +
      ' · كل ' +
      arDigits(terms.intervalHours) +
      ' ساعة · الدفعات ' +
      arDigits(terms.installments)
    );
  }
  if (terms.kind === 'passage') {
    return (
      'مرور ' +
      PURPOSE[terms.purpose] +
      ' لمدة ' +
      arDigits(terms.hours) +
      ' ساعة · ' +
      arDigits(terms.price) +
      ' دهب'
    );
  }
  const region = map.regions.find((entry) => entry.id === terms.regionId)?.name ?? 'الإقليم';
  return (
    region +
    ' · ' +
    UNIT_NAME[terms.unit] +
    ' × ' +
    arDigits(terms.count) +
    ' · أول حسم ' +
    arrivalText(terms.clashAt, now) +
    ' · عدد مرات الحسم ' +
    arDigits(terms.clashes ?? 1) +
    ' · ' +
    arDigits(terms.price) +
    ' دهب لكل حسم'
  );
}

export function agreementTitle(terms: AgreementTerms): string {
  return KIND[terms.kind];
}

/** Amount a resource starts at when it is added to a caravan. */
const CARGO_START = 100;

export type AgreementEditor = { terms: AgreementTerms; counter?: AgreementView };

function choices<T extends string>(
  values: readonly T[],
  selected: T,
  name: (value: T) => string,
  change: (value: T) => void,
  busy: boolean,
): Block {
  return {
    k: 'chips',
    items: values.map((value) => ({
      label: name(value),
      on: selected === value,
      disabled: busy,
      onTap: () => change(value),
    })),
  };
}

export function agreementSheet(opts: {
  map: SeasonMapView;
  now: number;
  peerId: string;
  agreements: readonly AgreementView[];
  editor: AgreementEditor | null;
  busy: boolean;
  edit: (editor: AgreementEditor | null) => void;
  submit: (editor: AgreementEditor) => void;
  respond: (offer: AgreementView, action: 'accept' | 'decline') => void;
  close: () => void;
}): PanelModel {
  const { map, peerId, now, agreements, editor, busy, edit, submit, respond, close } = opts;
  const peer = map.kingdoms.find((entry) => entry.id === peerId);
  const title = 'اتفاقات مع ' + (peer?.name ?? 'المملكة');
  const clock = { startsAt: map.season.startsAt, speed: daySpeed(map.season.clock ?? { speed: 1 }) };
  const me = map.myKingdomId;
  const regions = map.regions.filter((region) => region.ownerId === (editor?.counter?.proposerId ?? me));
  const clashes: number[] = [];
  const pactEndsAt = (map.pacts ?? []).find(
    (pact) =>
      me &&
      pact.kingdoms.includes(me) &&
      pact.kingdoms.includes(peerId) &&
      (pact.kind === 'defensive' || pact.kind === 'full') &&
      timedActive(pact.endsAt, now),
  )?.endsAt;
  if (map.season.dailyClash && pactEndsAt) {
    let at = nextClashAt(now, clock);
    while (at < Math.min(map.season.endsAt, pactEndsAt) && clashes.length < AGREEMENTS.maxClashes) {
      clashes.push(at);
      at = nextClashAt(at, clock);
    }
  }

  const defaults = (kind: AgreementTerms['kind']): AgreementTerms => {
    if (kind === 'trade') return { kind, send: { food: CARGO_START }, intervalHours: 24, installments: 1 };
    if (kind === 'passage') return { kind, purpose: 'trade', hours: 24, price: 0 };
    return {
      kind,
      regionId: regions[0]?.id ?? '',
      unit: 'swordsman',
      count: 1,
      clashAt: clashes[0] ?? 0,
      clashes: 1,
      price: 1,
    };
  };
  if (!editor) {
    const blocks: Block[] = agreements.map((offer) => {
      const proposer = map.kingdoms.find((entry) => entry.id === offer.proposerId);
      const recipient = map.kingdoms.find((entry) => entry.id === offer.recipientId);
      const children: Block[] = [
        {
          k: 'text',
          text: 'من ' + (proposer?.name ?? 'المملكة') + ' إلى ' + (recipient?.name ?? 'المملكة'),
          size: 14,
        },
        { k: 'text', text: agreementDetail(offer.terms, map, now), size: 14 },
        { k: 'text', text: STATUS[offer.status], size: 14 },
      ];
      if (offer.shipments.length > 0) {
        children.push({
          k: 'text',
          text: offer.shipments
            .map((shipment, index) => arDigits(index + 1) + ' ' + SHIPMENT[shipment.status])
            .join(' · '),
          size: 14,
        });
      }
      if (offer.status === 'offered' && offer.expiresAt > now && offer.awaitingId === me) {
        if (offer.terms.kind === 'passage')
          children.push({
            k: 'text',
            text:
              offer.recipientId === me
                ? `لو قبلت، ${proposer?.name ?? 'مقدم العرض'} هيشوف أرضك واللي جنبها طول المدة.`
                : `لو قبلت، هتشوف أرض ${recipient?.name ?? 'المملكة'} واللي جنبها طول المدة.`,
            tone: 'gold',
            size: 14,
          });
        children.push(
          {
            k: 'buttons',
            items: [
              { label: 'اقبل', disabled: busy, onTap: () => respond(offer, 'accept') },
              { label: 'ارفض', color: 'grey', disabled: busy, onTap: () => respond(offer, 'decline') },
            ],
          },
          {
            k: 'button',
            label: 'عدّل العرض',
            disabled: busy,
            onTap: () => edit({ terms: offer.terms, counter: offer }),
          },
        );
      }
      return { k: 'card', title: KIND[offer.terms.kind], children };
    });
    for (const kind of ['trade', 'passage', 'protection'] as const) {
      if (kind === 'protection' && (!clashes.length || !regions.length)) continue;
      blocks.push({
        k: 'button',
        label: 'اعرض ' + KIND[kind],
        disabled: busy,
        onTap: () => edit({ terms: defaults(kind) }),
      });
    }
    return { title, maxHeight: 0.85, onClose: close, blocks };
  }

  const { terms } = editor;
  const update = (updated: AgreementTerms) => edit({ ...editor, terms: updated });
  const blocks: Block[] = [{ k: 'heading', text: KIND[terms.kind] }];
  const step = (label: string, value: number, min: number, max: number, onChange: (n: number) => void) => {
    blocks.push({ k: 'stepper', label, value, min, max, onChange });
    if (max !== AGREEMENTS.maxAmount) return;
    blocks.push({
      k: 'chips',
      items: [-1000, -100, 100, 1000].map((delta) => ({
        label: (delta < 0 ? '−' : '+') + arDigits(Math.abs(delta)),
        disabled: busy || (delta < 0 ? value === min : value === max),
        // From the minimum of 1, jump to round numbers (100, not 101).
        onTap: () => onChange(Math.max(min, Math.min(max, (value === 1 ? 0 : value) + delta))),
      })),
    });
  };
  /** Pick any mix of resources, then set each one's own amount. */
  const cargo = (
    heading: string,
    amountLabel: string,
    load: StockCost,
    change: (load: StockCost) => void,
  ) => {
    blocks.push(
      { k: 'heading', text: heading },
      {
        k: 'chips',
        items: STOCK_RESOURCES.map((resource) => ({
          label: STOCK_RESOURCE_NAMES[resource],
          on: Boolean(load[resource]),
          disabled: busy,
          onTap: () => {
            const { [resource]: picked, ...rest } = load;
            change(picked ? rest : { ...load, [resource]: CARGO_START });
          },
        })),
      },
    );
    for (const resource of STOCK_RESOURCES) {
      const value = load[resource];
      if (value)
        step(amountLabel + ' ال' + STOCK_RESOURCE_NAMES[resource], value, 1, AGREEMENTS.maxAmount, (n) =>
          change({ ...load, [resource]: n }),
        );
    }
  };

  if (terms.kind === 'trade') {
    blocks.push({
      k: 'text',
      text: 'مقدم العرض بيبعت الموارد في كل دفعة، والطرف التاني بيدفع المقابل المتفق عليه. اختار مورد أو أكتر، وحدد كمية كل واحد.',
      size: 14,
    });
    cargo('الموارد المرسلة في الدفعة', 'كمية', terms.send, (send) => update({ ...terms, send }));
    cargo('المقابل في الدفعة (اختياري)', 'المقابل من', terms.want ?? {}, (want) => {
      const updated = { ...terms, want };
      if (!Object.keys(want).length) delete (updated as Partial<typeof updated>).want;
      update(updated);
    });
    step('الساعات بين الدفعات', terms.intervalHours, 1, AGREEMENTS.maxHours, (intervalHours) =>
      update({ ...terms, intervalHours }),
    );
    step('عدد الدفعات', terms.installments, 1, AGREEMENTS.maxInstallments, (installments) =>
      update({ ...terms, installments }),
    );
  } else if (terms.kind === 'passage') {
    blocks.push(
      { k: 'text', text: 'اللي بيقبل بيسمح لمقدم العرض بالمرور في أرضه حسب النوع والمدة.', size: 14 },
      {
        k: 'text',
        text: 'وطول المدة مقدم العرض هيشوف أرض اللي قبل والأراضي اللي جنبها، مهما كان النوع. الجنود والتشكيلة والمباني بيفضلوا مستخبيين.',
        size: 14,
      },
      choices(
        Object.keys(PURPOSE) as AgreementTermsPassagePurpose[],
        terms.purpose,
        (purpose) => PURPOSE[purpose],
        (purpose) => update({ ...terms, purpose }),
        busy,
      ),
    );
    step('المدة بالساعات', terms.hours, 1, AGREEMENTS.maxHours, (hours) => update({ ...terms, hours }));
    step('الثمن بالدهب', terms.price, 0, AGREEMENTS.maxAmount, (price) => update({ ...terms, price }));
  } else {
    blocks.push(
      {
        k: 'text',
        text: 'مقدم العرض بيحجز الأجر لكل حسم. الأجر بيتدفع لو الفرقة جاهزة، وبيرجع لو النجدة ما وصلتش.',
        size: 14,
      },
      { k: 'heading', text: 'الإقليم' },
      choices(
        regions.map((r) => r.id),
        terms.regionId,
        (id) => regions.find((r) => r.id === id)?.name ?? 'إقليم',
        (regionId) => update({ ...terms, regionId }),
        busy,
      ),
      { k: 'heading', text: 'نوع الفرقة' },
      choices(
        ALL_SIM_UNITS,
        terms.unit,
        (unit) => UNIT_NAME[unit],
        (unit) => update({ ...terms, unit }),
        busy,
      ),
    );
    step('عدد الجنود', terms.count, 1, AID.maxTroops, (count) => update({ ...terms, count }));
    const start = clashes.indexOf(terms.clashAt);
    if (clashes.length > 0) {
      blocks.push({ k: 'text', text: 'أول حسم ' + arrivalText(terms.clashAt, now), size: 14 });
      step('اختار أول حسم', Math.max(1, start + 1), 1, clashes.length, (index) =>
        update({ ...terms, clashAt: clashes[index - 1] ?? terms.clashAt, clashes: 1 }),
      );
      step('عدد مرات الحسم', terms.clashes ?? 1, 1, clashes.length - Math.max(0, start), (count) =>
        update({ ...terms, clashes: count }),
      );
    }
    step('الأجر بالدهب لكل حسم', terms.price, 0, AGREEMENTS.maxAmount, (price) =>
      update({ ...terms, price }),
    );
  }

  blocks.push(
    {
      k: 'button',
      label: editor.counter ? 'ابعت العرض المعدّل' : 'ابعت العرض',
      disabled:
        busy ||
        (terms.kind === 'trade' && !Object.keys(terms.send).length) ||
        (terms.kind === 'protection' &&
          (!regions.some((region) => region.id === terms.regionId) || !clashes.includes(terms.clashAt))),
      onTap: () => submit(editor),
    },
    { k: 'button', label: 'ارجع للاتفاقات', color: 'grey', onTap: () => edit(null) },
  );
  return { title, maxHeight: 0.85, onClose: close, blocks };
}

type AgreementTermsPassagePurpose = Extract<AgreementTerms, { kind: 'passage' }>['purpose'];
