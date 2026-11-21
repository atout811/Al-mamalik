import { useEffect, useState } from 'react';
import { api, type JournalEntry } from '../api.ts';
import { errorMessage } from '../format.ts';
import { copyText } from '../share/text.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

/** The latest daily journals of the season, newest first. Copy-for-WhatsApp is a kit button, then the native clipboard. */
export function Journal({ seasonId }: { seasonId: string }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    api
      .journals(seasonId)
      .then((r) => live && setEntries(r.journals))
      .catch((err) => live && setError(errorMessage(err)));
    return () => {
      live = false;
    };
  }, [seasonId]);

  const copy = async (e: JournalEntry) => {
    const ok = await copyText(e.groupText);
    setCopied({ id: e.id, ok });
    setTimeout(() => setCopied(null), 2500);
  };
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const blocks: Block[] = [{ k: 'title', text: 'الجرنال', color: 'yellow' }];
  if (error) blocks.push({ k: 'card', children: [{ k: 'text', text: error, tone: 'bad' }] });
  else if (!entries) blocks.push({ k: 'text', text: 'بنحمّل', center: true, tone: 'cream' });
  else if (entries.length === 0)
    blocks.push({
      k: 'card',
      children: [
        { k: 'text', text: 'لسه مفيش جرنال. أول واحد بيطلع الساعة 9 الصبح بتوقيت القاهرة.', center: true },
      ],
    });
  else
    for (const e of entries) {
      const mine = open.has(e.id);
      const label = copied?.id === e.id ? (copied.ok ? 'اتنسخ ✓' : 'انسخه بإيدك') : 'انسخ للواتس';
      const children: Block[] = [
        { k: 'text', text: e.groupText, size: 15 },
        { k: 'button', label, onTap: () => void copy(e) },
      ];
      if (e.myText) {
        children.push({
          k: 'chips',
          items: [{ label: 'ملخص مملكتي (ليك إنت بس)', on: mine, onTap: () => toggle(e.id) }],
        });
        if (mine) children.push({ k: 'text', text: e.myText, size: 15 });
      }
      blocks.push({ k: 'card', title: `جرنال اليوم ${e.dayNumber}`, children });
    }
  return <PanelCanvas model={{ blocks }} label="الجرنال" />;
}
