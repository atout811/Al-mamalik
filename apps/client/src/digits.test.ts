import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Source keeps ASCII digits and never formats with an Arabic locale. v2 screens show Arabic-Indic digits by
 * converting at display time with `arDigits` (docs/visual-language.md; v1's Western-digits rule is archived).
 */
const DEFAULT_EGYPTIAN_LOCALE = /['"`]ar-EG['"`]/i;
const ARABIC_NUMBER_FORMAT =
  /(?:toLocaleString|Intl\.NumberFormat)\s*\(\s*\[?\s*['"`]ar(?=['"`-])(?![\w-]*-u-nu-latn\b)/i;
const ARABIC_INDIC = /[\u0660-\u066a\u06f0-\u06f9]/u;
const sources = ['./', '../../../packages/shared/src/'].flatMap((path) => {
  const dir = fileURLToPath(new URL(path, import.meta.url));
  return readdirSync(dir, { encoding: 'utf8', recursive: true })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
    .map((file) => ({ file, source: readFileSync(join(dir, file), 'utf8') }));
});

describe('ASCII digits in source', () => {
  it('never formats numbers with an Arabic locale', () => {
    const offenders = sources.filter(
      ({ source }) => DEFAULT_EGYPTIAN_LOCALE.test(source) || ARABIC_NUMBER_FORMAT.test(source),
    );
    expect(offenders.map(({ file }) => file)).toEqual([]);
  });
  it('has no Arabic-Indic digits or percent signs in source', () => {
    expect(sources.filter(({ source }) => ARABIC_INDIC.test(source)).map(({ file }) => file)).toEqual([]);
  });
});

describe('arDigits', () => {
  it('converts every ASCII digit and leaves the rest', async () => {
    const { arDigits } = await import('./digits.ts');
    const out = arDigits('الموسم 12 · 0-9');
    expect([...out].filter((c) => /[0-9]/.test(c))).toEqual([]);
    expect(out.codePointAt(7)).toBe(0x0661);
    expect(arDigits(2026).length).toBe(4);
  });
});
