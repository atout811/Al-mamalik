import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { LoadingScreen } from './LoadingScreen.tsx';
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

/** Painted loading screen that fills the page (the pages that wait for data use this instead of a spinner). */
export function Loading({ text = 'بنحمّل' }: { text?: string }) {
  return (
    <div className="loading-fill">
      <LoadingScreen text={text} />
    </div>
  );
}
