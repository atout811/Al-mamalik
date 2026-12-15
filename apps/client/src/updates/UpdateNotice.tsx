import { useEffect, useState } from 'react';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { watchForUpdate } from './updateCheck.ts';

/**
 * The strip at the top of an outdated game: a tap reloads into the new build. It stays until then, one row high
 * so it never reaches the close button of a tall sheet.
 */
export function UpdateNotice() {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => watchForUpdate(() => setOutdated(true)), []);
  if (!outdated) return null;
  return (
    <PanelCanvas
      mode="float"
      className="update-notice"
      label="تحديث جديد"
      model={{
        entrance: true,
        blocks: [
          {
            k: 'row',
            title: 'فيه إصدار جديد',
            subtitle: 'دوس هنا، أو اقفل اللعبة وافتحها',
            value: 'حدّث',
            onTap: () => window.location.reload(),
          },
        ],
      }}
    />
  );
}
