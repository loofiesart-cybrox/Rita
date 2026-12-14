import crypto from 'node:crypto';
import https from 'node:https';
import { PrivyClient, verifyAccessToken } from '@privy-io/node';
import { ensureIpv4Networking } from '@/lib/network/ipv4';

let privyClientInstance: PrivyClient | null = null;

interface PrivyJwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  kid?: string;
  use?: string;
  alg?: string;
}

interface CachedJwks {
  appId: string;
  fetchedAt: number;
  keys: PrivyJwk[];
}

let cachedIpv4Jwks: CachedJwks | null = null;
const JWKS_CACHE_TTL_MS = 15 * 60 * 1000;

function resolvePrivyConfig() {
  const serverAppId = (process.env.PRIVY_APP_ID || '').trim();
  const publicAppId = (process.env.NEXT_PUBLIC_PRIVY_APP_ID || '').trim();

  if (serverAppId && publicAppId && serverAppId !== publicAppId) {
    console.error('[Privy Config Mismatch]', {
      message: 'PRIVY_APP_ID does not match NEXT_PUBLIC_PRIVY_APP_ID',
    });
    throw new Error('PRIVY_APP_ID and NEXT_PUBLIC_PRIVY_APP_ID mismatch');
  }

  const appId = serverAppId || publicAppId;
  const appSecret = (process.env.PRIVY_APP_SECRET || '').trim();
  const rawKey = (process.env.PRIVY_VERIFICATION_KEY || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
  const jwtVerificationKey = rawKey ? rawKey.replace(/\\n/g, '\n') : undefined;

  return { appId, appSecret, jwtVerificationKey };
}

function decodeJwtPart<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function diagnoseJwtMismatch(
  cleanToken: string,
  expectedAppId: string
): string | null {
  const parts = cleanToken.split('.');
  if (parts.length !== 3) return 'Malformed JWT structure';

  const header = decodeJwtPart<{ alg?: string; typ?: string; kid?: string }>(
    parts[0]
  );
  const payload = decodeJwtPart<{
    aud?: string;
    iss?: string;
    exp?: number;
    sid?: string;
  }>(parts[1]);

  if (!header || !payload) return 'Unparseable JWT header or payload';
  if (payload.iss && payload.iss !== 'privy.io') {
    return `Unexpected token issuer (${payload.iss})`;
  }
  if (payload.aud && payload.aud !== expectedAppId) {
    return `Privy App ID mismatch (token aud=${payload.aud} vs server=${expectedAppId})`;
  }
  if (!payload.sid) {
    return 'Token missing sid claim (identity token passed instead of access token)';
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
    return `Access token expired ${nowSec - payload.exp}s ago`;
  }
  if (header.alg && header.alg !== 'ES256') {
    return `Unexpected JWT algorithm (${header.alg})`;
  }
  return null;
}

function fetchJwksOverIpv4(appId: string): Promise<PrivyJwk[]> {
  if (
    cachedIpv4Jwks &&
    cachedIpv4Jwks.appId === appId &&
    Date.now() - cachedIpv4Jwks.fetchedAt < JWKS_CACHE_TTL_MS
  ) {
    return Promise.resolve(cachedIpv4Jwks.keys);
  }

  return new Promise((resolve, reject) => {
    const req = https.get(
      `https://api.privy.io/v1/apps/${encodeURIComponent(appId)}/jwks.json`,
      {
        family: 4,
        timeout: 6000,
        headers: {
          Accept: 'application/json',
          'privy-app-id': appId,
        },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(
              new Error(`Privy JWKS HTTP ${res.statusCode}`)
            );
            return;
          }
          try {
            const parsed = JSON.parse(body) as { keys?: PrivyJwk[] };
            const keys = Array.isArray(parsed.keys) ? parsed.keys : [];
            if (keys.length === 0) {
              reject(new Error('Privy JWKS returned 0 keys'));
              return;
            }
            cachedIpv4Jwks = { appId, fetchedAt: Date.now(), keys };
            resolve(keys);
          } catch (parseErr) {
            reject(parseErr);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Privy JWKS IPv4 request timed out'));
    });
    req.on('error', reject);
  });
}

async function verifyViaIpv4JwksFallback(
  cleanToken: string,
  appId: string
): Promise<{ privyUserId: string }> {
  const parts = cleanToken.split('.');
  const header = decodeJwtPart<{ kid?: string }>(parts[0]);
  const keys = await fetchJwksOverIpv4(appId);

  const orderedKeys = header?.kid
    ? [
        ...keys.filter((k) => k.kid === header.kid),
        ...keys.filter((k) => k.kid !== header.kid),
      ]
    : keys;

  let lastErr: unknown = null;
  for (const jwk of orderedKeys) {
    try {
      const spkiPem = crypto
        .createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' })
        .export({ type: 'spki', format: 'pem' })
        .toString();

      const claims = await verifyAccessToken({
        access_token: cleanToken,
        app_id: appId,
        verification_key: spkiPem,
      });

      if (!claims.user_id || !claims.session_id) {
        throw new Error('Token missing required Privy access token claims');
      }
      return { privyUserId: claims.user_id };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('Privy JWKS verification failed');
}

export function getPrivyServerClient(): PrivyClient {
  if (typeof window !== 'undefined') {
    throw new Error('getPrivyServerClient cannot be called in the browser');
  }
  ensureIpv4Networking();
  if (privyClientInstance) return privyClientInstance;

  const { appId, appSecret, jwtVerificationKey } = resolvePrivyConfig();

  if (!appId || !appSecret) {
    throw new Error(
      'Missing PRIVY_APP_ID (or NEXT_PUBLIC_PRIVY_APP_ID) or PRIVY_APP_SECRET'
    );
  }

  privyClientInstance = new PrivyClient({
    appId,
    appSecret,
    ...(jwtVerificationKey ? { jwtVerificationKey } : {}),
  });

  return privyClientInstance;
}

export async function verifyPrivyAccessToken(
  token: string
): Promise<{ privyUserId: string }> {
  ensureIpv4Networking();

  const cleanToken = token.trim();
  if (!cleanToken || cleanToken === 'null' || cleanToken === 'undefined') {
    throw new Error('Empty or literal null Privy access token');
  }

  if (cleanToken.split('.').length !== 3) {
    throw new Error('Malformed Privy access token (expected ES256 JWT)');
  }

  const { appId, jwtVerificationKey } = resolvePrivyConfig();
  const privy = getPrivyServerClient();

  try {
    // Strictly verify an access token (never an identity token)
    const claims = await privy.utils().auth().verifyAccessToken(cleanToken);
    if (!claims.user_id || !claims.session_id) {
      throw new Error('Token missing required Privy access token claims');
    }
    return { privyUserId: claims.user_id };
  } catch (primaryErr) {
    const claimHint = diagnoseJwtMismatch(cleanToken, appId);
    if (claimHint) {
      console.error('[Privy Verify Error]', {
        name: (primaryErr as Error)?.name || 'Error',
        reason: claimHint,
      });
      throw new Error(claimHint);
    }

    // Bypass Node Happy-Eyeballs / remote JWKS cooldown if no static override key was pinned
    if (!jwtVerificationKey) {
      try {
        return await verifyViaIpv4JwksFallback(cleanToken, appId);
      } catch (fallbackErr) {
        const errObj = fallbackErr as {
          name?: string;
          code?: string | number;
          message?: string;
        };
        const msg = errObj?.message || 'Failed to verify authentication token';
        console.error('[Privy Verify Fallback Error]', {
          name: errObj?.name || 'Error',
          code: errObj?.code ?? null,
          message: msg,
        });
        throw new Error(msg);
      }
    }

    const errObj = primaryErr as {
      name?: string;
      code?: string | number;
      message?: string;
    };
    console.error('[Privy Verify Error]', {
      name: errObj?.name || 'Error',
      code: errObj?.code ?? null,
      message: errObj?.message || 'Verification failed',
    });
    throw primaryErr;
  }
}

export interface PrivySolanaWalletInfo {
  walletId: string | null;
  address: string;
}

export async function fetchPrivySolanaEmbeddedWallet(
  privyUserId: string
): Promise<PrivySolanaWalletInfo | null> {
  const privy = getPrivyServerClient();
  const user = await privy.users()._get(privyUserId);

  for (const account of user.linked_accounts || []) {
    if (
      account.type === 'wallet' &&
      'chain_type' in account &&
      account.chain_type === 'solana' &&
      'wallet_client_type' in account &&
      account.wallet_client_type === 'privy' &&
      'address' in account &&
      typeof account.address === 'string'
    ) {
      return {
        walletId:
          'id' in account && typeof account.id === 'string' ? account.id : null,
        address: account.address,
      };
    }
  }

  // Fallback to any Solana wallet linked if embedded wallet client type differs
  for (const account of user.linked_accounts || []) {
    if (
      account.type === 'wallet' &&
      'chain_type' in account &&
      account.chain_type === 'solana' &&
      'address' in account &&
      typeof account.address === 'string'
    ) {
      return {
        walletId:
          'id' in account && typeof account.id === 'string' ? account.id : null,
        address: account.address,
      };
    }
  }

  return null;
}
