export const PLAYTEST_CLIENT = import.meta.env.DEV && import.meta.env.PLAYTEST === '1';

function readToken(): string | null {
  if (!PLAYTEST_CLIENT || typeof window === 'undefined') return null;
  const key = 'mamalik.playtest.token';
  const name = new URLSearchParams(location.search).get('playtest');
  if (name !== null) {
    const token = `playtest:${name}`;
    sessionStorage.setItem(key, token);
    return token;
  }
  return sessionStorage.getItem(key);
}

export const playtestToken = readToken();
