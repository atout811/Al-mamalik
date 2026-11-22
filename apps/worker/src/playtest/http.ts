import type { RefusalDetails, RefusalValue } from '@mamalik/shared';

const describe = (value: RefusalValue | undefined) =>
  value === undefined
    ? ''
    : typeof value !== 'object'
      ? String(value)
      : Array.isArray(value)
        ? value.join(', ')
        : Object.entries(value)
            .map(([key, n]) => `${key} ${Math.round(Number(n) * 10) / 10}`)
            .join(', ');

const BASE = `http://127.0.0.1:${process.env.PLAYTEST_API_PORT ?? 3100}`;

export function client(name?: string, runner = false) {
  return async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (name !== undefined) headers['authorization'] = `Bearer playtest:${name}`;
    if (runner) headers['x-playtest-runner'] = '1';
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new Error(`Cannot reach ${BASE}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        issues?: string[];
        details?: RefusalDetails;
      };
      if (error.details) {
        const { code, need, have, hint, storage } = error.details;
        throw new Error(
          [
            code,
            need === undefined ? '' : `need ${describe(need)}`,
            have === undefined ? '' : `have ${describe(have)}`,
            storage
              ? `Storage room for ${storage.resource}: ${Math.floor(storage.room)} free, ${storage.incoming} incoming`
              : '',
            hint,
          ]
            .filter(Boolean)
            .join(' | '),
        );
      }
      const issues = error.issues?.filter(Boolean).join(', ');
      throw new Error(
        `${error.error ?? error.message ?? response.statusText}${issues ? ` (${issues})` : ''}`,
      );
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
}
