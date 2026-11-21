import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DIPLOMACY,
  MERCHANT,
  MERCHANT_INPUTS,
  MERCHANT_OUTPUTS,
  RESOURCES,
  merchantQuote,
  pactFee,
  type Cargo,
  type MarketCommand,
  type PoliticsView,
  type ResourceId,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { DEMO } from '../demo.ts';
import { errorMessage, formatAmount, formatDuration, formatGameTime } from '../format.ts';
import { playtestToken } from '../playtest.ts';
import { play } from '../ui/sound.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { Block } from '../ui/panel/blocks.ts';

const resourceName = (id: ResourceId) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';
const cargoText = ({ amount, resource }: Cargo) => `${formatAmount(amount)} ${resourceName(resource)}`;
const treatyLabels = {
  pending: 'مستني الرد',
  active: 'ساري',
  rejected: 'مرفوض',
  broken: 'اتنقض',
  ended: 'انتهى',
};
const offerLabels = { open: 'مفتوح', accepted: 'اتقبل', cancelled: 'اتلغى' };
const caravanLabels = { travelling: 'في الطريق', delivered: 'وصلت', raided: 'اتنهبت' };

function resourceChips<R extends ResourceId>(ids: readonly R[], current: R, pick: (id: R) => void): Block {
  return {
    k: 'chips',
    items: ids.map((id) => ({ label: resourceName(id), on: current === id, onTap: () => pick(id) })),
  };
}

function cargoBlocks(label: string, cargo: Cargo, change: (v: Cargo) => void): Block[] {
  return [
    { k: 'heading', text: label },
    resourceChips(
      RESOURCES.map((r) => r.id),
      cargo.resource,
      (resource) => change({ ...cargo, resource }),
    ),
    {
      k: 'stepper',
      label: 'الكمية',
      value: cargo.amount,
      min: 1,
      max: DIPLOMACY.maxQuantity,
      step: 25,
      onChange: (amount) => change({ ...cargo, amount }),
    },
  ];
}

export function Politics({
  kingdomId,
  initialRival,
  refresh,
}: {
  kingdomId: string;
  initialRival: string | null;
  refresh: () => Promise<void>;
}) {
  const [rivalId, setRivalId] = useState(initialRival);
  const [tab, setTab] = useState<'pacts' | 'trade' | 'merchant'>('pacts');
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState<'pact' | 'gift' | 'offer' | null>(null);
  const [hours, setHours] = useState<number>(DIPLOMACY.pactHours.default);
  const [give, setGive] = useState<Cargo>({ resource: 'wood', amount: 100 });
  const [want, setWant] = useState<Cargo>({ resource: 'iron', amount: 25 });
  const [market, setMarket] = useState<MarketCommand>({ sell: 'food', buy: 'gold', lots: 1 });
  const [data, setData] = useState<PoliticsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const load = useCallback(async () => {
    const result = await api.politics(kingdomId);
    setData((current) => (current && current.serverNow > result.serverNow ? current : result));
  }, [kingdomId]);
  useEffect(() => {
    let live = true;
    const poll = () =>
      void load().catch((err) => {
        if (live) setError(errorMessage(err));
      });
    poll();
    const timer = window.setInterval(poll, playtestToken ? 3_000 : 15_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const act = async (action: () => Promise<unknown>, success: string) => {
    if (submitting.current || DEMO) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      setForm(null);
      play('confirm');
      await Promise.all([load(), refresh()]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const button = (label: string, action: () => Promise<unknown>, success: string, red = false): Block => ({
    k: 'button',
    label,
    color: red ? 'red' : 'blue',
    disabled: busy || DEMO,
    onTap: () => void act(action, success),
  });

  const rivals = data?.kingdoms.filter((k) => k.id !== kingdomId) ?? [];
  const rival = rivals.find((k) => k.id === rivalId);
  const name = (id: string) => data?.kingdoms.find((k) => k.id === id)?.name ?? 'مملكة';
  const nameplate = (k: PoliticsView['kingdoms'][number]) =>
    k.oathbreakerUntil ? `${k.name} · ناقض العهد` : k.name;
  const matchesRival = (a: string, b: string | null) => !rival || [a, b].includes(rival.id);
  const blocks: Block[] = [
    { k: 'title', text: 'العهود والسوق', color: 'blue' },
    {
      k: 'chips',
      items: (
        [
          ['pacts', 'العهود'],
          ['trade', 'تجارة اللاعبين'],
          ['merchant', 'تاجر اللعبة'],
        ] as const
      ).map(([id, label]) => ({
        label,
        on: tab === id,
        onTap: () => {
          setTab(id);
          setForm(null);
          setChoosing(false);
          setError(null);
          setNotice(null);
        },
      })),
    },
  ];
  if (DEMO) blocks.push({ k: 'text', text: 'الاتفاقات متاحة لما تلعب في موسم.', tone: 'muted' });
  if (error) blocks.push({ k: 'text', tone: 'bad', text: error });
  if (notice) blocks.push({ k: 'text', tone: 'good', text: notice });
  if (tab === 'merchant') {
    const quote = merchantQuote(market.sell, market.buy, market.lots);
    blocks.push(
      { k: 'heading', text: 'بدّل فائض المخزن' },
      { k: 'text', text: 'هتدفع' },
      resourceChips(MERCHANT_INPUTS, market.sell, (sell) =>
        setMarket({ ...market, sell, buy: sell === market.buy ? market.sell : market.buy }),
      ),
      { k: 'text', text: 'هتاخد' },
      resourceChips(
        MERCHANT_OUTPUTS.filter((resource) => resource !== market.sell),
        market.buy,
        (buy) => setMarket({ ...market, buy }),
      ),
      {
        k: 'stepper',
        label: `دفعات من ${MERCHANT.unitsPerLot}`,
        value: market.lots,
        min: 1,
        max: MERCHANT.maxLots,
        onChange: (lots) => setMarket({ ...market, lots }),
      },
      {
        k: 'text',
        text: `${cargoText(quote.give)} مقابل ${cargoText(quote.receive)} بعد خصم رسوم ${MERCHANT.feePct}%.`,
      },
      button('بدّل دلوقتي', () => api.market(kingdomId, market), `استلمت ${cargoText(quote.receive)}.`),
    );
  } else if (!data) {
    if (!error) blocks.push({ k: 'text', text: 'بنفتح الدفاتر…' });
  } else if (choosing) {
    blocks.push({
      k: 'row',
      title: 'كل الممالك',
      onTap: () => {
        setRivalId(null);
        setChoosing(false);
      },
    });
    for (const k of rivals)
      blocks.push({
        k: 'row',
        title: nameplate(k),
        ...(k.oathbreakerUntil ? { subtitle: `لحد ${formatGameTime(k.oathbreakerUntil)}` } : {}),
        onTap: () => {
          setRivalId(k.id);
          setChoosing(false);
        },
      });
  } else {
    const me = data.kingdoms.find((k) => k.id === kingdomId);
    blocks.push({
      k: 'row',
      title: rival ? nameplate(rival) : 'كل الممالك',
      value: 'اختار',
      onTap: () => {
        setChoosing(true);
        setForm(null);
      },
    });
    if (tab === 'pacts') {
      if (me?.oathbreakerUntil)
        blocks.push({
          k: 'text',
          tone: 'bad',
          text: `أنت ناقض العهد لحد ${formatGameTime(me.oathbreakerUntil)}. رضا الشعب ${me.satisfaction}%.`,
        });
      const treaties = data.treaties.filter((t) => matchesRival(t.proposerId, t.recipientId));
      if (form === 'pact' && rival) {
        blocks.push(
          {
            k: 'stepper',
            label: 'مدة العهد بالساعات',
            min: DIPLOMACY.pactHours.min,
            max: DIPLOMACY.pactHours.max,
            value: hours,
            step: 12,
            onChange: setHours,
          },
          {
            k: 'text',
            text: `كل طرف هيدفع ${pactFee(!!(me?.oathbreakerUntil || rival.oathbreakerUntil))} دهب عند القبول. كل مدة تكمل بسلام بتكافئ الطرفين بـ ${DIPLOMACY.keptPactGoldReward} دهب حسب مساحة المخزن.`,
          },
          button('ابعث العرض', () => api.proposePact(kingdomId, rival.id, hours), 'عرض العهد اتبعت.'),
        );
      } else if (rival && !treaties.some((t) => t.status === 'pending' || t.status === 'active')) {
        blocks.push({ k: 'button', label: 'اعرض عهد عدم اعتداء', onTap: () => setForm('pact') });
      }
      if (!treaties.length && form !== 'pact')
        blocks.push({
          k: 'text',
          text: rival
            ? 'لسه مفيش عهد بينكم. اعرض عهد عدم اعتداء عشان تأمّن حدودك.'
            : 'اختار مملكة من فوق عشان تعرض عليها عهد عدم اعتداء.',
          tone: 'muted',
        });
      for (const t of treaties) {
        const otherName = name(t.proposerId === kingdomId ? t.recipientId : t.proposerId);
        const children: Block[] = [
          {
            k: 'text',
            text: `${treatyLabels[t.status]} · ${t.durationHours} ساعة${t.status === 'pending' ? ` · ${t.feeGold} دهب لكل طرف` : ''}`,
          },
        ];
        const deadline = t.status === 'pending' ? t.offerExpiresAt : t.endsAt;
        if (deadline) {
          const left = deadline - data.serverNow;
          const soon = t.status === 'active' && left <= DIPLOMACY.endWarningHours * 3_600_000;
          children.push({
            k: 'text',
            text: `${t.noticeBy ? 'إنذار إنهاء · ' : ''}${t.status === 'active' ? 'ينتهي ' : ''}${formatGameTime(deadline)}${left > 0 && t.status !== 'ended' ? ` (بعد ${formatDuration(left)})` : ''}`,
            tone: soon ? 'bad' : 'muted',
          });
        }
        if (t.brokenBy) children.push({ k: 'text', text: `${name(t.brokenBy)} نقض العهد.`, tone: 'bad' });
        if (t.status === 'ended')
          children.push(
            button(
              'جدّد العهد (عرض جديد بنفس الشروط)',
              () => api.treatyAction(kingdomId, t.id, 'renew'),
              'عرض التجديد اتبعت.',
            ),
          );
        if (t.status === 'active' && !t.noticeBy) {
          if (t.renewalBy === kingdomId)
            children.push({ k: 'text', tone: 'muted', text: 'طلبت التجديد. مستنيين رد الطرف التاني.' });
          else
            children.push(
              {
                k: 'text',
                size: 14,
                tone: 'muted',
                text: 'العهد مبيتجددش لوحده. التجديد بيضيف نفس المدة ورسوم كل طرف.',
              },
              button(
                t.renewalBy ? 'وافق على التجديد' : 'جدّد العهد',
                () => api.treatyAction(kingdomId, t.id, 'renew'),
                t.renewalBy ? 'العهد اتجدد.' : 'طلب التجديد اتبعت.',
              ),
            );
        }
        if (t.status === 'pending' && t.recipientId === kingdomId) {
          children.push(
            button('اقبل العهد', () => api.treatyAction(kingdomId, t.id, 'accept'), 'العهد بقى ساري.'),
            button('ارفض العرض', () => api.treatyAction(kingdomId, t.id, 'reject'), 'العرض اترفض.', true),
          );
        }
        if (t.status === 'active' && !t.noticeBy)
          children.push(
            button(
              `ابعث إنذار إنهاء (${DIPLOMACY.noticeHours} ساعة)`,
              () => api.treatyAction(kingdomId, t.id, 'break'),
              'الإنذار اتبعت. العهد ساري لحد موعد انتهائه.',
              true,
            ),
          );
        blocks.push({ k: 'card', title: otherName, children });
      }
    } else {
      blocks.push({
        k: 'text',
        tone: 'muted',
        text: 'القوافل ممكن تتنهب في أرض طرف تالت. اللي يزيد عن سعة مخزن المستلم بيضيع.',
      });
      blocks.push({
        k: 'chips',
        items: [
          { label: 'عرض عام', on: form === 'offer', onTap: () => setForm(form === 'offer' ? null : 'offer') },
          ...(rival
            ? [{ label: 'هدية', on: form === 'gift', onTap: () => setForm(form === 'gift' ? null : 'gift') }]
            : []),
        ],
      });
      if (form === 'gift' && rival)
        blocks.push(
          ...cargoBlocks(`هدية لـ ${rival.name}`, give, setGive),
          button('ابعث القافلة', () => api.sendGift(kingdomId, rival.id, give), 'قافلة الهدية طلعت.'),
        );
      if (form === 'offer') {
        blocks.push(...cargoBlocks('هتبيع', give, setGive), ...cargoBlocks('عايز في المقابل', want, setWant));
        blocks.push(
          give.resource === want.resource
            ? { k: 'text', text: 'اختار مورد مختلف للمقابل.', tone: 'bad' }
            : button('انشر العرض لكل الممالك', () => api.offerTrade(kingdomId, give, want), 'العرض اتنشر.'),
        );
      }
      const offers = data.offers.filter((o) => matchesRival(o.makerId, o.takerId));
      blocks.push({ k: 'heading', text: 'عروض السوق' });
      if (!offers.length)
        blocks.push({
          k: 'text',
          text: rival ? 'اعرض تبدّل معاهم حاجة من مخزنك.' : 'اختار مملكة من فوق عشان تعرض عليها صفقة.',
          tone: 'muted',
        });
      for (const o of offers) {
        const own = o.makerId === kingdomId;
        const children: Block[] = [
          {
            k: 'text',
            text: `بيع ${cargoText(o.give)} مقابل ${cargoText(o.want)} · ${offerLabels[o.status]}`,
          },
        ];
        if (o.status === 'open')
          children.push(
            own
              ? button('الغي عرضك', () => api.tradeAction(kingdomId, o.id, 'cancel'), 'العرض اتلغى.', true)
              : button(
                  `ادفع ${cargoText(o.want)} واقبل`,
                  () => api.tradeAction(kingdomId, o.id, 'accept'),
                  'قوافل الصفقة طلعت.',
                ),
          );
        blocks.push({ k: 'card', title: name(o.makerId), children });
      }
      const caravans = data.caravans.filter((c) => matchesRival(c.senderId, c.recipientId));
      if (caravans.length) blocks.push({ k: 'heading', text: 'قوافلك' });
      for (const c of caravans) {
        const lost = c.delivered === null ? 0 : c.cargo.amount - c.delivered;
        const details =
          c.delivered === null
            ? `توصل ${formatGameTime(c.arrivesAt)}`
            : c.status === 'raided'
              ? 'اتنهبت في الطريق والبضاعة كلها ضاعت'
              : `المستلم أخد ${formatAmount(c.delivered)}${lost >= 1 ? ` والباقي (${formatAmount(lost)}) ضاع لأن مخزنه كان مليان` : ''}`;
        blocks.push({
          k: 'row',
          h: 78,
          title: `${name(c.senderId)} ← ${name(c.recipientId)}`,
          subtitle: `${cargoText(c.cargo)} · ${caravanLabels[c.status]} · ${details}`,
        });
      }
    }
  }
  return <PanelCanvas model={{ blocks }} label="العهود والسوق" />;
}
