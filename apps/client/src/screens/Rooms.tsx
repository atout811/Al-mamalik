/**
 * The room flow (GDD §2, §14 "الغرفة"): my rooms, create, join by code or invite link, the lobby, and the
 * running season's map. Every screen is a Phaser panel; the only DOM is the name/code input.
 */
import { currentPushState, enablePush, type PushState } from '../push.ts';
import { pushCard } from '../season/pushView.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CreateRoomCommand,
  inviteLink,
  JoinRoomCommand,
  ROOM,
  SEASON_SETTINGS,
  type SeasonSettings,
} from '@mamalik/shared';
import { api, type InvitePreview, type RoomLobby, type RoomSummary, type SeasonMapView } from '../api.ts';
import { arDigits as ar } from '../digits.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { patchNotesRow, patchNotesSheet } from '../updates/patchNotesSheet.ts';
import { musicRow, TITLE_LEAD, useAudioPreferences } from '../ui/panel/shared.ts';
import { play } from '../ui/sound.ts';
import { SeasonMapScreen } from '../season/SeasonMapScreen.tsx';
import { stayInSeason } from '../season/seasonNav.ts';
import { setCombatV2, setCombatV3, setCombatV4, setCombatV5 } from '../rules.ts';
import { RULESET_LABEL, rulesetOf, rulesetPatch, type RulesetId } from './ruleset.ts';
import { v5api } from '../formation/v5api.ts';
import { syncGameClock } from '../season/gameClock.ts';
import { clip, emptySeats, memberRows } from './roomArt.ts';

type View =
  | { k: 'home' }
  | { k: 'create' }
  | { k: 'join'; code: string }
  | { k: 'lobby'; roomId: string }
  | { k: 'map'; roomId: string };

const LAST_ROOM = 'mamalik.room';
const NAV_KEY = 'mamalikView';
const navState = (v: View) => ({ ...(history.state as object | null), [NAV_KEY]: v });
const viewOf = (state: unknown): View | null =>
  ((state as Record<string, unknown> | null)?.[NAV_KEY] as View | undefined) ?? null;
const PENDING_JOIN = 'mamalik.join';
const LOBBY_POLL_MS = 4000;

const store = {
  get: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // private mode: the flow still works, it just won't remember
    }
  },
};

/**
 * Reads `?join=CODE` once at load and keeps it until used, so an invite link survives the email sign-in
 * round trip. The parameter is removed from the address bar so a reload doesn't join again.
 */
export function takeInviteFromUrl(): void {
  const url = new URL(location.href);
  const code = url.searchParams.get('join');
  if (!code) return;
  store.set(PENDING_JOIN, code);
  url.searchParams.delete('join');
  history.replaceState(history.state, '', url.toString());
}

const pendingInvite = (): string | null => store.get(PENDING_JOIN);

const seasonLine = (r: RoomSummary): string => {
  const players = `${ar(r.memberCount)} ${r.memberCount === 1 ? 'لاعب' : 'لاعيبة'}`;
  if (!r.season || r.season.status === 'ended') return `${players} · مستنيين الموسم الجاي`;
  if (r.season.status === 'lobby') return `${players} · مستنيين البداية`;
  return `${players} · الموسم ${ar(r.season.number)} شغال`;
};

/** Real-world length first: "الموسم كله 30 ساعة حقيقية بس (5 أيام جوه اللعبة)" (Arabic-Indic digits). */
export function seasonLengthText(s: SeasonSettings): string {
  const days = `${ar(s.days)} ${s.days === 1 ? 'يوم' : s.days <= 10 ? 'أيام' : 'يوم'}`;
  if (s.speed === 1) return `الموسم كله ${days} حقيقيين`;
  const hours = Math.round((s.days * 24) / s.speed);
  const real = hours >= 48 ? `${ar(Math.round(hours / 24))} يوم حقيقي` : `${ar(hours)} ساعة حقيقية`;
  return `الموسم كله ${real} بس (${days} جوه اللعبة)`;
}

/** When the season would end if it started now, on the Cairo clock. */
export function seasonEndIfNowText(s: SeasonSettings, now: number): string {
  return `لو بدأ دلوقتي هيخلص ${formatGameTime(now + (s.days * 24 * 3_600_000) / s.speed)}`;
}

function seasonPaceText(s: SeasonSettings): string {
  if (s.speed === 1) return s.truce ? 'موسم عادي.' : 'موسم عادي من غير هدنة الليل.';
  const cap = Math.round((12 / s.speed) * 60);
  const capText = cap >= 60 ? `${ar(Math.round(cap / 6) / 10)} ساعة` : `${ar(cap)} دقيقة`;
  return `كل حاجة أسرع ${ar(s.speed)} مرات: الإنتاج والبنا والمشي. المخزن يتملى في ${capText}.${s.truce ? ' الهدنة شغالة بالليل.' : ''}`;
}

/** The lobby line under the combat ruleset selector. */
const rulesetText = (r: RulesetId): string =>
  r === 'v5'
    ? 'معارك V5: كل فرقة تتحط في أي مكان على أرض الإقليم الحقيقية، والفرسان والمنجنيق من الأول.'
    : r === 'v4'
      ? 'معارك V4: كل الجنود بينزلوا الساحة من أول لحظة.'
      : r === 'v3'
        ? 'معارك V3: الفرسان التقيلة، قدرات مشحونة وتلاحم الصفوف.'
        : r === 'v2'
          ? 'القواعد التجريبية V2: الصف بينهار لو خسر تماسكه، وفيه منجنيق بيكسر الأسوار.'
          : `المعارك العادية (${ar(5)} وحدات).`;

const cardError = (text: string | null): Block[] => (text ? [{ k: 'text', text, tone: 'bad' }] : []);

export function Rooms() {
  const [view, setView] = useState<View | null>(null);
  const current = useRef<View | null>(null);
  // First screen: a pending invite, else the room you were last in (or your only room), else home.
  const [homeData, setBoot] = useState<{ rooms: RoomSummary[] } | { error: string } | null>(null);
  const loadHome = useCallback(async () => {
    setBoot(null);
    try {
      setBoot({ rooms: (await api.rooms()).rooms });
    } catch (err) {
      setBoot({ error: errorMessage(err) });
    }
  }, []);

  const show = useCallback(
    (next: View) => {
      const prev = current.current;
      current.current = next;
      if (next.k === 'lobby' || next.k === 'map') store.set(LAST_ROOM, next.roomId);
      if (next.k === 'home') store.set(LAST_ROOM, null);
      setView(next);
      // Coming back from a room/create/join: refresh the list so member counts and season states are current.
      if (next.k === 'home' && prev && prev.k !== 'home') void loadHome();
    },
    [loadHome],
  );
  /**
   * Phone back gesture stays in the game: home is the base entry, and every other screen sits one step above it
   * (moving between non-home screens replaces that step). Back from any screen returns home; back at home stays.
   */
  const go = useCallback(
    (next: View) => {
      play('page');
      const from = current.current;
      if (next.k === 'home' || from === null) history.replaceState(navState(next), '');
      else if (from.k === 'home') history.pushState(navState(next), '');
      else history.replaceState(navState(next), '');
      show(next);
    },
    [show],
  );
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const next = viewOf(e.state) ?? { k: 'home' };
      // Inside a running season back never leaves the map: only the menu's "غرفك" does (go home).
      if (stayInSeason(current.current, next)) {
        history.pushState(navState(current.current as View), '');
        return;
      }
      // Reaching home by back: add a step again so the next back doesn't leave the game.
      if (next.k === 'home') history.pushState(navState(next), '');
      show(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [show]);
  const boot = useCallback(
    (first: View) => {
      history.replaceState(navState({ k: 'home' }), '');
      current.current = { k: 'home' };
      if (first.k === 'home') history.pushState(navState(first), '');
      go(first);
    },
    [go],
  );

  useEffect(() => {
    let cancelled = false;
    const code = pendingInvite();
    if (code) {
      boot({ k: 'join', code });
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        const { rooms } = await api.rooms();
        if (cancelled) return;
        setBoot({ rooms });
        const last = store.get(LAST_ROOM);
        const pick = rooms.find((r) => r.id === last) ?? (rooms.length === 1 ? rooms[0] : undefined);
        boot(
          pick
            ? { k: pick.season && pick.season.status !== 'lobby' ? 'map' : 'lobby', roomId: pick.id }
            : { k: 'home' },
        );
      } catch (err) {
        if (cancelled) return;
        setBoot({ error: errorMessage(err) });
        boot({ k: 'home' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [boot]);

  if (!view) return <PanelCanvas model={{ blocks: [...TITLE_LEAD, loadingLine] }} label="الغرف" />;
  if (view.k === 'create') return <CreateRoom go={go} />;
  if (view.k === 'join') return <JoinRoom key={view.code} initial={view.code} go={go} />;
  if (view.k === 'lobby') return <Lobby key={view.roomId} roomId={view.roomId} go={go} />;
  if (view.k === 'map') return <SeasonMap key={view.roomId} roomId={view.roomId} go={go} />;
  return <Home boot={homeData} reload={loadHome} go={go} />;
}

type Go = (v: View) => void;
const loadingLine: Block = { k: 'text', text: 'بنحمّل…', center: true, tone: 'cream' };

function Home({
  boot,
  reload,
  go,
}: {
  boot: { rooms: RoomSummary[] } | { error: string } | null;
  reload: () => Promise<void>;
  go: Go;
}) {
  const audio = useAudioPreferences();
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const actions: Block = {
    k: 'buttons',
    items: [
      { label: 'اعمل غرفة', onTap: () => go({ k: 'create' }) },
      { label: 'ادخل بكود', onTap: () => go({ k: 'join', code: '' }) },
    ],
  };
  let body: Block[];
  if (!boot) body = [loadingLine];
  else if ('error' in boot)
    body = [
      {
        k: 'card',
        children: [
          { k: 'text', text: boot.error, tone: 'bad' },
          { k: 'button', label: 'جرب تاني', onTap: () => void reload() },
        ],
      },
    ];
  else if (boot.rooms.length === 0)
    body = [
      {
        k: 'card',
        title: 'لسه مالكش غرفة',
        children: [
          {
            k: 'text',
            text: 'الغرفة هي مكان شلتك. اعمل غرفة وابعت الكود لصحابك، أو ادخل غرفة صاحبك بالكود اللي بعتهولك.',
          },
          actions,
        ],
      },
    ];
  else
    body = [
      { k: 'heading', text: 'غرفك', tone: 'cream' },
      ...boot.rooms.map((r): Block => ({
        k: 'row',
        title: clip(r.name, 24),
        subtitle: seasonLine(r),
        ...(r.isOwner ? { value: 'صاحبها' } : {}),
        onTap: () => go({ k: r.season && r.season.status !== 'lobby' ? 'map' : 'lobby', roomId: r.id }),
      })),
      { k: 'gap', h: 4 },
      actions,
    ];
  return (
    <>
      <PanelCanvas
        model={{
          blocks: [
            ...TITLE_LEAD,
            ...body,
            { k: 'gap', h: 4 },
            musicRow(audio),
            patchNotesRow(() => setUpdatesOpen(true)),
          ],
        }}
        label="غرفك"
      />
      {updatesOpen && (
        <PanelCanvas mode="modal" label="إيه الجديد" model={patchNotesSheet(() => setUpdatesOpen(false))} />
      )}
    </>
  );
}

function CreateRoom({ go }: { go: Go }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (busy) return;
    const parsed = CreateRoomCommand.safeParse({ name });
    if (!parsed.success) return setError(`اسم الغرفة من ${ar(ROOM.nameMin)} لـ ${ar(ROOM.nameMax)} حرف.`);
    setBusy(true);
    setError(null);
    try {
      const { room } = await api.createRoom(parsed.data.name);
      await v5api.roomSettings(room.id, { combatV5: true }).catch(() => undefined);
      play('confirm');
      go({ k: 'lobby', roomId: room.id });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  const blocks: Block[] = [
    { k: 'gap', h: 12 },
    { k: 'title', text: 'غرفة جديدة', color: 'blue' },
    {
      k: 'card',
      children: [
        { k: 'text', text: 'سمّي الغرفة باسم شلتك. هتاخد كود تبعته لصحابك على الواتس.' },
        {
          k: 'input',
          id: 'room-name',
          label: 'اسم الغرفة',
          value: name,
          maxLength: ROOM.nameMax,
          onChange: (v) => {
            setName(v);
            setError(null);
          },
          onEnter: () => void submit(),
        },
        ...cardError(error),
        {
          k: 'buttons',
          items: [
            { label: busy ? 'بنعملها…' : 'اعمل الغرفة', disabled: busy, onTap: () => void submit() },
            { label: 'رجوع', color: 'grey', disabled: busy, onTap: () => go({ k: 'home' }) },
          ],
        },
      ],
    },
  ];
  return <PanelCanvas model={{ blocks }} label="غرفة جديدة" />;
}

function JoinRoom({ initial, go }: { initial: string; go: Go }) {
  const [code, setCode] = useState(initial);
  const [busy, setBusy] = useState<'preview' | 'join' | null>(initial ? 'preview' : null);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ code: string; preview: InvitePreview } | null>(null);

  const lookUp = useCallback(async (raw: string) => {
    const parsed = JoinRoomCommand.safeParse({ code: raw });
    if (!parsed.success) {
      setBusy(null);
      return setError(`الكود ${ar(6)} حروف وأرقام، زي K7M2PQ. اتأكد منه.`);
    }
    setBusy('preview');
    setError(null);
    try {
      const { invite: preview } = await api.invitePreview(parsed.data.code);
      setInvite({ code: parsed.data.code, preview });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }, []);

  // An invite link opens straight here with its code: show the room right away.
  useEffect(() => {
    if (initial) void lookUp(initial);
  }, [initial, lookUp]);

  const done = (next: View) => {
    store.set(PENDING_JOIN, null);
    go(next);
  };

  async function join() {
    if (!invite || busy) return;
    setBusy('join');
    setError(null);
    try {
      const { room } = await api.joinRoom(invite.code);
      play('confirm');
      done({ k: room.season && room.season.status !== 'lobby' ? 'map' : 'lobby', roomId: room.id });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  let card: Block;
  if (invite) {
    const p = invite.preview;
    const full = !p.alreadyMember && p.memberCount >= p.maxMembers;
    const closed = !p.alreadyMember && p.started;
    card = {
      k: 'card',
      title: clip(p.name, 28),
      children: [
        {
          k: 'text',
          text: `${p.ownerName} عازمك على الغرفة دي.\nفيها ${ar(p.memberCount)} من ${ar(p.maxMembers)} لاعيبة.`,
        },
        ...(closed
          ? [
              {
                k: 'text' as const,
                text: 'الموسم في الغرفة دي بدأ خلاص. استنى الموسم الجاي.',
                tone: 'bad' as const,
              },
            ]
          : full
            ? [{ k: 'text' as const, text: 'الغرفة اتملت، مفيهاش مكان.', tone: 'bad' as const }]
            : []),
        ...cardError(error),
        {
          k: 'buttons',
          items: [
            {
              label: busy === 'join' ? 'بندخل…' : p.alreadyMember ? 'افتح الغرفة' : 'ادخل الغرفة',
              disabled: busy !== null || full || closed,
              onTap: () => void join(),
            },
            {
              label: 'كود تاني',
              color: 'grey',
              disabled: busy === 'join',
              onTap: () => {
                setInvite(null);
                setCode('');
                setError(null);
              },
            },
          ],
        },
      ],
    };
  } else {
    card = {
      k: 'card',
      children: [
        { k: 'text', text: 'اكتب الكود اللي صاحبك بعتهولك، أو الصق لينك الدعوة.' },
        {
          k: 'input',
          id: 'room-code',
          label: 'كود الغرفة',
          value: code,
          ltr: true,
          maxLength: 300,
          onChange: (v) => {
            setCode(v);
            setError(null);
          },
          onEnter: () => void lookUp(code),
        },
        ...cardError(error),
        {
          k: 'buttons',
          items: [
            {
              label: busy === 'preview' ? 'بندوّر…' : 'دوّر',
              disabled: busy !== null,
              onTap: () => void lookUp(code),
            },
            { label: 'رجوع', color: 'grey', onTap: () => done({ k: 'home' }) },
          ],
        },
      ],
    };
  }
  const blocks: Block[] = [{ k: 'gap', h: 12 }, { k: 'title', text: 'ادخل غرفة', color: 'blue' }, card];
  return <PanelCanvas model={{ blocks }} label="ادخل غرفة" />;
}

/** Copy to the clipboard; true when it worked. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function Lobby({ roomId, go }: { roomId: string; go: Go }) {
  const [room, setRoom] = useState<RoomLobby | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'start' | 'leave' | null>(null);
  const [confirm, setConfirm] = useState<'start' | 'leave' | null>(null);
  const [copied, setCopied] = useState<'link' | 'code' | 'failed' | null>(null);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const audio = useAudioPreferences();
  useEffect(() => {
    void currentPushState()
      .then(setPushState)
      .catch(() => undefined);
  }, []);
  const confirmTimer = useRef<number | undefined>(undefined);
  const copiedTimer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      const { room: r } = await api.room(roomId);
      setCombatV2(r.season?.combatV2 === true);
      setCombatV3(r.season?.combatV3 === true);
      setCombatV4(r.season?.combatV4 === true);
      setCombatV5(r.season?.combatV5 === true);
      setRoom(r);
      setError(null);
      if (r.season?.status === 'active') go({ k: 'map', roomId });
    } catch (err) {
      // You left or were never in it: back home rather than an empty lobby.
      if ((err as { status?: number }).status === 404) go({ k: 'home' });
      else setError(errorMessage(err));
    }
  }, [roomId, go]);

  const minuteNowValue = () => Math.floor(Date.now() / 60_000) * 60_000;
  const [minuteNow, setMinuteNow] = useState<number>(minuteNowValue);
  useEffect(() => {
    const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const poll = () => {
      if (isVisible()) void refresh();
    };
    const tickMinute = () => {
      if (isVisible()) setMinuteNow(minuteNowValue());
    };
    poll();
    let pollTimer = isVisible() ? window.setInterval(poll, LOBBY_POLL_MS) : 0;
    let minuteTimer = isVisible() ? window.setInterval(tickMinute, 60_000) : 0;
    const onVisibility = () => {
      window.clearInterval(pollTimer);
      window.clearInterval(minuteTimer);
      pollTimer = 0;
      minuteTimer = 0;
      if (isVisible()) {
        setMinuteNow(minuteNowValue());
        void refresh();
        pollTimer = window.setInterval(poll, LOBBY_POLL_MS);
        minuteTimer = window.setInterval(tickMinute, 60_000);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(pollTimer);
      window.clearInterval(minuteTimer);
      window.clearTimeout(confirmTimer.current);
      window.clearTimeout(copiedTimer.current);
    };
  }, [refresh]);

  const ask = (what: 'start' | 'leave') => {
    setConfirm(what);
    setActionError(null);
    window.clearTimeout(confirmTimer.current);
    confirmTimer.current = window.setTimeout(() => setConfirm(null), 6000);
  };

  async function start() {
    setBusy('start');
    setActionError(null);
    try {
      const { room: r } = await api.startRoomSeason(roomId);
      play('confirm');
      setRoom(r);
      go({ k: 'map', roomId });
    } catch (err) {
      setActionError(errorMessage(err));
      setBusy(null);
      setConfirm(null);
      void refresh();
    }
  }

  async function leave() {
    setBusy('leave');
    setActionError(null);
    try {
      await api.leaveRoom(roomId);
      go({ k: 'home' });
    } catch (err) {
      setActionError(errorMessage(err));
      setBusy(null);
      setConfirm(null);
    }
  }

  async function saveSettings(
    patch: Partial<SeasonSettings> & {
      combatV2?: boolean;
      combatV3?: boolean;
      combatV4?: boolean;
      combatV5?: boolean;
    },
  ) {
    setActionError(null);
    try {
      const { room: r } = await v5api.roomSettings(roomId, patch);
      setCombatV2(r.season?.combatV2 === true);
      setCombatV3(r.season?.combatV3 === true);
      setCombatV4(r.season?.combatV4 === true);
      setCombatV5(r.season?.combatV5 === true);
      play('page');
      setRoom(r);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  async function copy(what: 'link' | 'code', text: string) {
    const ok = await copyText(text);
    play(ok ? 'confirm' : 'page');
    setCopied(ok ? what : 'failed');
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(null), 2500);
  }

  async function shareInvite(roomName: string, inviteCode: string, url: string) {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `الممالك — ${roomName}`,
          text: `ادخل غرفتنا "${roomName}" في الممالك بكود ${inviteCode}`,
          url,
        });
        play('confirm');
        return;
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
      }
    }
    await copy('link', url);
  }

  if (!room) {
    const blocks: Block[] = error
      ? [
          { k: 'gap', h: 12 },
          {
            k: 'card',
            children: [
              { k: 'text', text: error, tone: 'bad' },
              {
                k: 'buttons',
                items: [
                  { label: 'جرب تاني', onTap: () => void refresh() },
                  { label: 'غرفك', color: 'grey', onTap: () => go({ k: 'home' }) },
                ],
              },
            ],
          },
        ]
      : [{ k: 'gap', h: 40 }, loadingLine];
    return <PanelCanvas model={{ blocks }} label="اللوبي" />;
  }

  const link = inviteLink(location.origin, room.inviteCode);
  const count = room.members.length;
  const short = Math.max(0, room.minPlayers - count);
  const owner = room.members.find((m) => m.role === 'owner');
  const seatsShown = Math.min(room.maxMembers - count, Math.max(1, short));

  const settings = room.season?.settings ?? { days: ROOM.seasonDays, speed: 1, truce: true };
  const ruleset: RulesetId = rulesetOf(room.season);
  const startArea: Block[] = room.isOwner
    ? [
        {
          k: 'text',
          tone: short > 0 ? 'muted' : 'good',
          text:
            short > 0
              ? `محتاجين ${ar(short)} ${short === 1 ? 'لاعب' : 'لاعيبة'} كمان عشان تبدأ الموسم (أقل حاجة ${ar(room.minPlayers)}).`
              : confirm === 'start'
                ? 'بعد البداية محدش يقدر يدخل الغرفة لحد آخر الموسم. متأكد؟'
                : `جاهزين: ${ar(count)} لاعيبة للموسم ${ar(room.season?.number ?? 1)}. ${seasonLengthText(settings)}.`,
        },
        {
          k: 'button',
          label:
            busy === 'start' ? 'بنفرد الخريطة…' : confirm === 'start' ? 'أيوه، ابدأ الموسم' : 'ابدأ الموسم',
          color: 'red',
          w: 260,
          disabled: short > 0 || busy !== null,
          onTap: () => (confirm === 'start' ? void start() : ask('start')),
        },
      ]
    : [
        {
          k: 'text',
          tone: 'muted',
          text:
            short > 0
              ? `مستنيين ${ar(short)} ${short === 1 ? 'لاعب' : 'لاعيبة'} كمان، وبعدين ${owner?.name ?? 'صاحب الغرفة'} يبدأ الموسم.`
              : `مستنيين ${owner?.name ?? 'صاحب الغرفة'} يبدأ الموسم.`,
        },
      ];

  const blocks: Block[] = [
    { k: 'gap', h: 12 },
    { k: 'title', text: room.name, color: 'red' },
    {
      k: 'card',
      title: 'ادعي صحابك',
      children: [
        { k: 'text', text: 'كود الغرفة', tone: 'muted', center: true, size: 14 },
        { k: 'text', text: room.inviteCode.split('').join(' '), size: 32, center: true },
        {
          k: 'buttons',
          items: [
            {
              label:
                copied === 'link'
                  ? 'اتنسخ اللينك ✓'
                  : typeof navigator !== 'undefined' && typeof navigator.share === 'function'
                    ? 'شارك اللينك'
                    : 'انسخ اللينك',
              onTap: () => void shareInvite(room.name, room.inviteCode, link),
            },
            {
              label: copied === 'code' ? 'اتنسخ الكود ✓' : 'انسخ الكود',
              color: 'grey',
              onTap: () => void copy('code', room.inviteCode),
            },
          ],
        },
        ...(copied === 'failed'
          ? [
              {
                k: 'text' as const,
                tone: 'bad' as const,
                text: 'الموبايل منعنا ننسخ. اكتب الكود لصحابك بإيدك.',
              },
            ]
          : []),
      ],
    },
    {
      k: 'card',
      title: `اللاعيبة (${ar(count)} من ${ar(room.maxMembers)})`,
      children: [
        memberRows(room.members),
        ...(seatsShown > 0 ? [emptySeats(seatsShown)] : []),
        { k: 'gap', h: 4 },
        ...startArea,
        ...cardError(actionError ?? error),
      ],
    },
    {
      k: 'card',
      title: 'إعدادات الموسم',
      children: room.isOwner
        ? [
            {
              k: 'stepper',
              label: 'طول الموسم بأيام اللعبة',
              value: settings.days,
              min: SEASON_SETTINGS.days.min,
              max: SEASON_SETTINGS.days.max,
              onChange: (days) => void saveSettings({ days }),
            },
            { k: 'text', text: 'سرعة الوقت', tone: 'muted', size: 14 },
            {
              k: 'chips',
              items: SEASON_SETTINGS.speeds.map((speed) => ({
                label: speed === 1 ? 'عادي' : `×${ar(speed)}`,
                on: settings.speed === speed,
                disabled: busy !== null,
                // A fast season usually wants the night truce off; the owner can turn it back on.
                onTap: () =>
                  void saveSettings(speed > 1 && settings.speed === 1 ? { speed, truce: false } : { speed }),
              })),
            },
            { k: 'text', text: `هدنة الليل (من ${ar(1)} لـ ${ar(9)} الصبح)`, tone: 'muted', size: 14 },
            {
              k: 'chips',
              items: [
                { label: 'شغالة', on: settings.truce, onTap: () => void saveSettings({ truce: true }) },
                { label: 'مقفولة', on: !settings.truce, onTap: () => void saveSettings({ truce: false }) },
              ],
            },
            { k: 'text', text: 'قواعد المعارك', tone: 'muted', size: 14 },
            {
              k: 'chips',
              items: [
                ...(['v5', 'v4', 'v3', 'v2', 'default'] as const).map((id) => ({
                  label: id === 'v5' ? 'V5 (الجديد)' : RULESET_LABEL[id],
                  on: ruleset === id,
                  onTap: () => void saveSettings(rulesetPatch(id)),
                })),
              ],
            },
            { k: 'text', text: rulesetText(ruleset), tone: ruleset === 'default' ? 'muted' : 'gold' },
            {
              k: 'text',
              text: `${seasonLengthText(settings)}. ${seasonEndIfNowText(settings, minuteNow)}.`,
              tone: 'gold',
            },
            { k: 'text', text: seasonPaceText(settings), tone: 'muted' },
          ]
        : [
            {
              k: 'text',
              text: `${seasonLengthText(settings)}. ${seasonEndIfNowText(settings, minuteNow)}.`,
              tone: 'gold',
            },
            { k: 'text', text: seasonPaceText(settings), tone: 'muted' },
            ...(ruleset !== 'default'
              ? [{ k: 'text' as const, text: rulesetText(ruleset), tone: 'gold' as const }]
              : []),
          ],
    },
    pushCard(pushState, pushBusy, () => {
      setPushBusy(true);
      enablePush()
        .then(setPushState)
        .catch((err) => setActionError(errorMessage(err)))
        .finally(() => setPushBusy(false));
    }),
    musicRow(audio),
    {
      k: 'buttons',
      items: [
        { label: 'غرفك', color: 'grey', disabled: busy !== null, onTap: () => go({ k: 'home' }) },
        {
          label: busy === 'leave' ? 'بنخرج…' : confirm === 'leave' ? 'أيوه، اخرج' : 'اخرج من الغرفة',
          color: confirm === 'leave' ? 'red' : 'grey',
          disabled: busy !== null,
          onTap: () => (confirm === 'leave' ? void leave() : ask('leave')),
        },
      ],
    },
  ];
  return <PanelCanvas model={{ blocks }} label={`لوبي ${room.name}`} />;
}

function SeasonMap({ roomId, go }: { roomId: string; go: Go }) {
  const onLobby = useCallback(() => go({ k: 'lobby', roomId }), [go, roomId]);
  const [data, setData] = useState<{ map: SeasonMapView; room: RoomLobby } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const [{ map, serverNow }, { room }] = await Promise.all([api.roomMap(roomId), api.room(roomId)]);
      syncGameClock(serverNow);
      setCombatV2(room.season?.combatV2 === true);
      setCombatV3(room.season?.combatV3 === true);
      setCombatV4(room.season?.combatV4 === true);
      setCombatV5(room.season?.combatV5 === true);
      setData({ map, room });
    } catch (err) {
      if ((err as { code?: string }).code === 'season_not_started') go({ k: 'lobby', roomId });
      else if ((err as { status?: number }).status === 404) go({ k: 'home' });
      else setError(errorMessage(err));
    }
  }, [roomId, go]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    const blocks: Block[] = error
      ? [
          { k: 'gap', h: 12 },
          {
            k: 'card',
            children: [
              { k: 'text', text: error, tone: 'bad' },
              {
                k: 'buttons',
                items: [
                  { label: 'جرب تاني', onTap: () => void load() },
                  { label: 'غرفك', color: 'grey', onTap: () => go({ k: 'home' }) },
                ],
              },
            ],
          },
        ]
      : [
          { k: 'gap', h: 40 },
          { k: 'text', text: 'بنفرد الخريطة…', center: true, tone: 'cream' },
        ];
    return <PanelCanvas model={{ blocks }} label="الخريطة" />;
  }
  return (
    <SeasonMapScreen
      map={data.map}
      roomId={roomId}
      roomName={data.room.name}
      combatV2={data.room.season?.combatV2 === true}
      combatV3={data.room.season?.combatV3 === true}
      isOwner={data.room.isOwner}
      onLobby={onLobby}
      onHome={() => go({ k: 'home' })}
    />
  );
}
