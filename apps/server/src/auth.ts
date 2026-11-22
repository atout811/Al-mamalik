import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AuthUser {
  /** Supabase auth user id (= players.id). */
  readonly id: string;
  readonly email?: string;
  readonly seasonAdmin?: boolean;
}

/** Turns a bearer token into a user, or throws. Injected so tests don't need Supabase. */
export type TokenVerifier = (token: string) => Promise<AuthUser>;

/**
 * Verifies Supabase Auth access tokens. Uses the project's JWKS (asymmetric signing keys) unless a
 * legacy shared secret is given, in which case HS256 tokens are checked against it.
 */
export function supabaseVerifier(opts: {
  supabaseUrl: string;
  jwtSecret?: string | undefined;
}): TokenVerifier {
  const base = opts.supabaseUrl.replace(/\/+$/, '');
  const issuer = `${base}/auth/v1`;
  const key: JWTVerifyGetKey | Uint8Array = opts.jwtSecret
    ? new TextEncoder().encode(opts.jwtSecret)
    : createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  return async (token) => {
    const verifyOpts = { issuer, audience: 'authenticated' };
    const { payload } =
      key instanceof Uint8Array
        ? await jwtVerify(token, key, verifyOpts)
        : await jwtVerify(token, key, verifyOpts);
    if (typeof payload.sub !== 'string' || payload.sub === '') throw new Error('token has no subject');
    const email = typeof payload['email'] === 'string' ? payload['email'] : undefined;
    const metadata = payload['app_metadata'];
    const seasonAdmin =
      !!metadata && typeof metadata === 'object' && 'role' in metadata && metadata.role === 'admin';
    return { id: payload.sub, ...(email ? { email } : {}), ...(seasonAdmin ? { seasonAdmin } : {}) };
  };
}
