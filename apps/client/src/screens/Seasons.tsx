import { useEffect, useState, type FormEvent } from 'react';
import { JoinSeasonCommand, KINGDOM_NAME_MAX, KINGDOM_NAME_MIN } from '@mamalik/shared';
import { api, type SeasonSummary } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';

export function Seasons({ onOpenKingdom }: { onOpenKingdom: (kingdomId: string) => void }) {
  const [seasons, setSeasons] = useState<SeasonSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .seasons()
      .then((r) => setSeasons(r.seasons))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!seasons) return <p className="muted">بنحمّل…</p>;
  if (seasons.length === 0) return <p className="card">مفيش موسم مفتوح دلوقتي. استنى الأدمن يفتح موسم.</p>;

  return (
    <div className="stack">
      <h2>المواسم</h2>
      {seasons.map((s) => (
        <SeasonCard key={s.id} season={s} onOpenKingdom={onOpenKingdom} />
      ))}
    </div>
  );
}

function SeasonCard({
  season,
  onOpenKingdom,
}: {
  season: SeasonSummary;
  onOpenKingdom: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = season.playerCount >= season.maxPlayers;

  async function join(e: FormEvent) {
    e.preventDefault();
    const parsed = JoinSeasonCommand.safeParse({ kingdomName: name });
    if (!parsed.success) return setError(`اسم المملكة من ${KINGDOM_NAME_MIN} لـ ${KINGDOM_NAME_MAX} حرف.`);
    setBusy(true);
    setError(null);
    try {
      const { kingdomId } = await api.join(season.id, parsed.data.kingdomName);
      onOpenKingdom(kingdomId);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3>{season.name}</h3>
      <p className="muted">
        بيبدأ {formatGameTime(season.startsAt)}
        <br />
        بيخلص {formatGameTime(season.endsAt)}
        <br />
        اللاعيبة: {season.playerCount} من {season.maxPlayers}
      </p>
      {season.myKingdomId ? (
        <button onClick={() => onOpenKingdom(season.myKingdomId as string)}>افتح مملكتك</button>
      ) : full ? (
        <p className="muted">الموسم اتملى.</p>
      ) : (
        <form onSubmit={join}>
          <label>
            اسم مملكتك
            <input
              value={name}
              maxLength={KINGDOM_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={busy}>
            {busy ? 'بنأسس…' : 'أسّس مملكتك'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </section>
  );
}
