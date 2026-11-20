import { useEffect, useState, type ReactNode } from 'react';
import { currentAmount, RESOURCES } from '@mamalik/shared';
import type { KingdomView } from '../api.ts';
import { formatAmount, formatRate } from '../format.ts';
import { Icon, type IconName } from './Icon.tsx';
import { isMuted, onMutedChange, setMuted } from './sound.ts';

/** A parchment panel with the gold geometric frame. */
export function Panel({
  title,
  children,
  className = '',
}: {
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {title && <h3 className="panel-title">{title}</h3>}
      {children}
    </section>
  );
}

export function SoundToggle() {
  const [muted, set] = useState(isMuted);
  useEffect(() => onMutedChange(set), []);
  return (
    <button
      className="icon-btn"
      aria-label={muted ? 'شغّل الصوت' : 'اكتم الصوت'}
      aria-pressed={!muted}
      onClick={() => setMuted(!muted)}
    >
      <Icon name={muted ? 'sound-off' : 'sound-on'} size={22} />
    </button>
  );
}

/** Kingdom name and the six resources, always on screen. */
export function ResourceBar({ kingdom, now }: { kingdom: KingdomView | null; now: number }) {
  return (
    <header className="hud">
      <div className="hud-title">
        <span className="hud-name">{kingdom?.name ?? 'الممالك'}</span>
        {kingdom && (
          <span className="hud-pop" title="السكان">
            <Icon name="house" size={16} /> {kingdom.population}/{kingdom.populationCap}
          </span>
        )}
        <SoundToggle />
      </div>
      {kingdom && (
        <ul className="res-bar">
          {RESOURCES.map((r) => {
            const state = kingdom.resources[r.id];
            const have = currentAmount(state, now);
            const fill = state.cap > 0 ? Math.min(1, have / state.cap) : 0;
            return (
              <li
                key={r.id}
                className={fill >= 1 ? 'full' : ''}
                title={`${r.nameAr} ${formatRate(state.ratePerHour)}`}
              >
                <Icon name={r.id} size={22} label={r.nameAr} />
                <span className="res-num">
                  <b>{formatAmount(have)}</b>
                  <small>/{formatAmount(state.cap)}</small>
                </span>
                <i className="res-fill" style={{ inlineSize: `${fill * 100}%` }} />
              </li>
            );
          })}
        </ul>
      )}
    </header>
  );
}

export type Tab = 'kingdom' | 'capital' | 'map' | 'journal' | 'alerts' | 'profile';

const TABS: { id: Tab; icon: IconName; label: string }[] = [
  { id: 'kingdom', icon: 'kingdom', label: 'المملكة' },
  { id: 'capital', icon: 'house', label: 'العاصمة' },
  { id: 'map', icon: 'map', label: 'الخريطة' },
  { id: 'journal', icon: 'scroll', label: 'الجرنال' },
  { id: 'alerts', icon: 'bell', label: 'الإشعارات' },
  { id: 'profile', icon: 'profile', label: 'حسابي' },
];

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="bottom-nav">
      {TABS.map((t) => (
        <button
          key={t.id}
          className={t.id === tab ? 'active' : ''}
          aria-current={t.id === tab ? 'page' : undefined}
          onClick={() => onChange(t.id)}
        >
          <span className="nav-medal">
            <Icon name={t.icon} size={30} />
          </span>
          <span className="nav-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function Loading({ text = 'بنحمّل…' }: { text?: string }) {
  return (
    <div className="loading">
      <Icon name="star" size={48} />
      <p>{text}</p>
    </div>
  );
}
