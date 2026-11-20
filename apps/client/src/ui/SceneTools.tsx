import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

export function SceneTools({
  zoomBy,
  fitLabel,
  children,
}: {
  zoomBy: (factor: number) => void;
  fitLabel: string;
  children?: ReactNode;
}) {
  return (
    <div className="map-tools" role="group" aria-label="تحريك اللوحة">
      <button className="icon-btn" aria-label="تكبير" onClick={() => zoomBy(1.45)}>
        +
      </button>
      <button className="icon-btn" aria-label="تصغير" onClick={() => zoomBy(1 / 1.45)}>
        −
      </button>
      <button className="icon-btn" aria-label={fitLabel} onClick={() => zoomBy(0)}>
        <Icon name="map" size={20} />
      </button>
      {children}
    </div>
  );
}

export function SceneTitle({
  icon,
  title,
  subtitle,
}: {
  icon: 'map' | 'kingdom';
  title: string;
  subtitle: string;
}) {
  return (
    <header className="atlas-title">
      <span className="atlas-seal">
        <Icon name={icon} size={25} />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
    </header>
  );
}
