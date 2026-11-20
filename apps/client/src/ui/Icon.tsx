import type { ResourceId } from '@mamalik/shared';

export type IconName =
  | ResourceId
  | 'kingdom'
  | 'map'
  | 'bell'
  | 'profile'
  | 'sound-on'
  | 'sound-off'
  | 'house'
  | 'storehouse'
  | 'sword'
  | 'scroll'
  | 'star';

/** A hand-drawn icon from `public/assets/ui`. Decorative unless given a label. */
export function Icon({ name, size = 24, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <img
      className="icon"
      src={`/assets/ui/${name}.svg`}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
    />
  );
}

const BUILDING_ICON: Record<string, IconName> = {
  castle: 'kingdom',
  houses: 'house',
  storehouse: 'storehouse',
  granary: 'storehouse',
  farm: 'food',
  woodcutter: 'wood',
  quarry: 'stone',
  mine: 'iron',
  stud_farm: 'horses',
  barracks: 'sword',
  archery_range: 'sword',
  stable: 'horses',
};

export const buildingIcon = (type: string): IconName => BUILDING_ICON[type] ?? 'kingdom';
