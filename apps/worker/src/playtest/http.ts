const BASE = 'http://127.0.0.1:3100';

export function client(name?: string) {
  return async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (name !== undefined) headers['authorization'] = `Bearer playtest:${name}`;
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
      };
      const issues = error.issues?.filter(Boolean).join(', ');
      throw new Error(
        `${error.error ?? error.message ?? response.statusText}${issues ? ` (${issues})` : ''}`,
      );
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
}
