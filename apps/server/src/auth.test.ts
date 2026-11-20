import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { supabaseVerifier } from './auth.ts';

const URL = 'https://example.supabase.co';
const SECRET = 'test-secret-that-is-long-enough-for-hs256';
const verify = supabaseVerifier({ supabaseUrl: `${URL}/`, jwtSecret: SECRET });

async function token(claims: { sub?: string; iss?: string; aud?: string; exp?: string } = {}) {
  const jwt = new SignJWT({ email: 'a@b.test' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(claims.iss ?? `${URL}/auth/v1`)
    .setAudience(claims.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '1h');
  if (claims.sub !== '') jwt.setSubject(claims.sub ?? 'user-1');
  return jwt.sign(new TextEncoder().encode(SECRET));
}

describe('supabaseVerifier (legacy secret)', () => {
  it('accepts a valid Supabase access token', async () => {
    expect(await verify(await token())).toEqual({ id: 'user-1', email: 'a@b.test' });
  });

  it('rejects the wrong issuer, audience, expired tokens and missing subjects', async () => {
    await expect(verify(await token({ iss: 'https://evil.test/auth/v1' }))).rejects.toThrow();
    await expect(verify(await token({ aud: 'anon' }))).rejects.toThrow();
    await expect(verify(await token({ exp: '-1m' }))).rejects.toThrow();
    await expect(verify(await token({ sub: '' }))).rejects.toThrow();
  });

  it('rejects a token signed with another secret', async () => {
    const other = supabaseVerifier({ supabaseUrl: URL, jwtSecret: 'another-secret-another-secret-123' });
    await expect(other(await token())).rejects.toThrow();
  });
});
