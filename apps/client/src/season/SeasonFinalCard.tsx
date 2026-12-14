import { useEffect, useState } from 'react';
import {
  SEASON_END_TITLE,
  type BookOfKingsView,
  type FinalStanding,
  type NextSeasonVotes,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { errorMessage } from '../format.ts';
import { formatFinaleShare, shareOrCopy } from '../share/text.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { bookOfKingsSheet, nextSeasonBlocks, storyBlocks } from './bookOfKings.ts';
import { finalStandingBlocks } from './journalCard.ts';

export function SeasonFinalCard({
  standings,
  story = [],
  nextSeason,
  roomId,
  roomName,
  isOwner,
  onLobby,
  onHome,
}: {
  standings: readonly FinalStanding[];
  story?: readonly string[];
  nextSeason?: NextSeasonVotes;
  roomId: string;
  roomName?: string;
  isOwner: boolean;
  onLobby: () => void;
  onHome: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareState, setShareState] = useState<'idle' | 'shared' | 'copied' | 'failed'>('idle');
  const [votes, setVotes] = useState(nextSeason);
  const [voting, setVoting] = useState(false);
  const [book, setBook] = useState<{ view: BookOfKingsView | null; error: string | null } | null>(null);
  useEffect(() => setVotes(nextSeason), [nextSeason]);

  function vote() {
    setVoting(true);
    void api
      .voteNextSeason(roomId)
      .then(({ votes: next }) => setVotes(next))
      .catch((err: unknown) => setError(errorMessage(err)))
      .finally(() => setVoting(false));
  }

  function openBook() {
    setBook({ view: null, error: null });
    void api
      .bookOfKings(roomId)
      .then(({ book: view }) => setBook({ view, error: null }))
      .catch((err: unknown) => setBook({ view: null, error: errorMessage(err) }));
  }
  useEffect(() => {
    let live = true;
    const timer = window.setInterval(() => {
      void api
        .room(roomId)
        .then(({ room }) => {
          if (live && room.season && room.season.status !== 'ended') onLobby();
        })
        .catch(() => undefined);
    }, 5000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [roomId, onLobby]);

  async function openLobby() {
    setBusy(true);
    setError(null);
    try {
      await api.openNextSeason(roomId);
      onLobby();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  function shareFinale() {
    const text = formatFinaleShare(standings, roomName, story);
    void shareOrCopy(text).then((outcome) => {
      if (outcome === 'cancelled') return;
      setShareState(outcome);
      window.setTimeout(() => setShareState('idle'), 2500);
    });
  }

  const shareLabel =
    shareState === 'shared'
      ? 'اتبعتت ✓'
      : shareState === 'copied'
        ? 'اتنسخ ✓'
        : shareState === 'failed'
          ? 'انسخه بإيدك'
          : 'ابعت للواتس';

  if (book)
    return (
      <PanelCanvas
        mode="modal"
        label="سجل الملوك"
        model={bookOfKingsSheet({ book: book.view, error: book.error, onClose: () => setBook(null) })}
      />
    );

  return (
    <PanelCanvas
      mode="modal"
      label={SEASON_END_TITLE}
      model={{
        title: SEASON_END_TITLE,
        onClose: onHome,
        maxHeight: 0.92,
        topBar: [
          ...(error ? [{ k: 'text' as const, text: error, tone: 'bad' as const }] : []),
          isOwner
            ? {
                k: 'button',
                label: busy ? 'بنفتح الموسم…' : 'موسم جديد',
                disabled: busy,
                onTap: () => void openLobby(),
              }
            : { k: 'text', text: 'مستنيين صاحب الغرفة', center: true },
        ],
        blocks: [
          ...finalStandingBlocks(standings),
          ...storyBlocks(story),
          ...nextSeasonBlocks(votes, voting, vote),
          {
            k: 'buttons',
            items: [
              { label: shareLabel, color: 'blue', onTap: shareFinale },
              { label: 'سجل الملوك', color: 'blue', onTap: openBook },
            ],
          },
        ],
      }}
    />
  );
}
