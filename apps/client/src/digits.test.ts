import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** Players read Western digits everywhere (user decision). This fails if Arabic-Indic digits sneak back in. */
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

describe('Western digits only', () => {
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
