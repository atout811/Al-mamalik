import { useEffect, useState } from 'react';
import { api, type JournalEntry } from '../api.ts';
import { errorMessage } from '../format.ts';
import { Loading, Panel } from '../ui/Shell.tsx';

/** Plain text goes to the clipboard so WhatsApp keeps the emojis and line breaks. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function JournalCard({ entry }: { entry: JournalEntry }) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const copy = async () => {
    setCopied((await copyText(entry.groupText)) ? 'ok' : 'fail');
    setTimeout(() => setCopied(null), 2500);
  };
  return (
    <Panel title={`جرنال اليوم ${entry.dayNumber}`}>
      <pre className="journal-text">{entry.groupText}</pre>
      <button className="btn" onClick={copy}>
        {copied === 'ok' ? 'اتنسخ ✓' : copied === 'fail' ? 'مقدرتش أنسخ، انسخه بإيدك' : 'انسخ للواتس'}
      </button>
      {entry.myText && (
        <details className="journal-mine">
          <summary>ملخص مملكتي (ليك إنت بس)</summary>
          <pre className="journal-text">{entry.myText}</pre>
        </details>
      )}
    </Panel>
  );
}

/** The latest daily journals of the season, newest first. */
export function Journal({ seasonId }: { seasonId: string }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (error) {
    return (
      <Panel>
        <p className="error">{error}</p>
      </Panel>
    );
  }
  if (!entries) return <Loading />;
  if (entries.length === 0) {
    return (
      <Panel title="الجرنال">
        <p className="center">لسه مفيش جرنال. أول واحد بيطلع الساعة 9 الصبح بتوقيت القاهرة.</p>
      </Panel>
    );
  }
  return (
    <>
      {entries.map((e) => (
        <JournalCard key={e.id} entry={e} />
      ))}
    </>
  );
}
