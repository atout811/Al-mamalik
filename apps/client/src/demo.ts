/** Offline demo mode flag (production & playtest always talk to the live API). */
export const DEMO = false;
export function demoRequest<T>(_method: string, _path: string, _body?: unknown): Promise<T> {
  return Promise.reject(new Error('demo_disabled'));
}
