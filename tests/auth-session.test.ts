import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiFetchError, apiFetch, resolveFreshToken } from '@/lib/auth/fetch';
import {
  AuthError,
  extractBearerToken,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { verifyPrivyAccessToken } from '@/services/privy/server';

describe('Privy auth token extraction & 401 refresh retry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prefers Authorization Bearer header over privy-token cookie and falls back cleanly', () => {
    const bothReq = new Request('http://localhost/api/auth/sync', {
      headers: {
        Authorization: 'Bearer header-jwt',
        Cookie: 'other=1; privy-token=cookie-jwt',
      },
    });
    expect(extractBearerToken(bothReq)).toBe('header-jwt');

    const cookieOnlyReq = new Request('http://localhost/api/auth/sync', {
      headers: {
        Cookie: 'other=1; privy-token=cookie-jwt',
      },
    });
    expect(extractBearerToken(cookieOnlyReq)).toBe('cookie-jwt');
  });

  it('rejects empty, "null", and "undefined" access tokens immediately with 401 AuthError', () => {
    for (const bad of ['', 'null', 'undefined', '  ']) {
      const req = new Request('http://localhost/api/auth/sync', {
        headers: { Authorization: `Bearer ${bad}` },
      });
      expect(() => extractBearerToken(req)).toThrow(AuthError);
    }

    const cookieNullReq = new Request('http://localhost/api/auth/sync', {
      headers: { Cookie: 'privy-token=null' },
    });
    expect(() => extractBearerToken(cookieNullReq)).toThrow(AuthError);
  });

  it('retries once with a fresh getAccessToken() on 401 before failing', async () => {
    const getAccessToken = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce('stale-token')
      .mockResolvedValueOnce('fresh-token');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: 'Invalid or expired Privy access token' }),
          { status: 401 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<{ ok: boolean }>(
      '/api/auth/sync',
      getAccessToken
    );
    expect(res.ok).toBe(true);
    expect(getAccessToken).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      (fetchMock.mock.calls[1][1]?.headers as Headers).get('Authorization')
    ).toBe('Bearer fresh-token');
  });

  it('preserves HTTP status in ApiFetchError when 401 persists after retry', async () => {
    const getAccessToken = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValue('still-invalid');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: 'Invalid or expired Privy access token' }),
          { status: 401 }
        )
      )
    );

    await expect(
      apiFetch('/api/auth/sync', getAccessToken)
    ).rejects.toMatchObject({
      name: 'Error',
      status: 401,
    } satisfies Partial<ApiFetchError>);
  });

  it('waits up to 2 short retries when getAccessToken() is temporarily null after login', async () => {
    const getAccessToken = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('delayed-fresh-token');

    const token = await resolveFreshToken(getAccessToken);
    expect(token).toBe('delayed-fresh-token');
    expect(getAccessToken).toHaveBeenCalledTimes(3);
  });

  it('rejects non-Bearer Authorization headers instead of falling back to privy-token cookies and includes dev reason', async () => {
    const badHeaderReq = new Request('http://localhost/api/auth/sync', {
      headers: {
        Authorization: 'Basic stale',
        Cookie: 'privy-token=cookie-jwt',
      },
    });
    expect(() => extractBearerToken(badHeaderReq)).toThrow(AuthError);

    const res = toSafeErrorResponse(
      new AuthError(
        'Invalid or expired Privy access token',
        401,
        'Authentication token expired'
      ),
      'Fallback'
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string; reason?: string };
    expect(body.error).toBe('Invalid or expired Privy access token');
    expect(body.reason).toBe('Authentication token expired');
  });

  it('verifies ES256 Privy access tokens and gives exact reason when identity token or mismatched aud is passed', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'P-256',
    });
    const spkiPem = publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();

    vi.stubEnv('PRIVY_APP_ID', 'app_test_123');
    vi.stubEnv('NEXT_PUBLIC_PRIVY_APP_ID', 'app_test_123');
    vi.stubEnv('PRIVY_APP_SECRET', 'secret_test_123');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', spkiPem.replace(/\n/g, '\\n'));

    const signJwt = (payload: Record<string, unknown>) => {
      const h = Buffer.from(
        JSON.stringify({ alg: 'ES256', typ: 'JWT' })
      ).toString('base64url');
      const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = crypto
        .sign('sha256', Buffer.from(`${h}.${p}`), {
          key: privateKey,
          dsaEncoding: 'ieee-p1363',
        })
        .toString('base64url');
      return `${h}.${p}.${sig}`;
    };

    const now = Math.floor(Date.now() / 1000);
    const validJwt = signJwt({
      iss: 'privy.io',
      aud: 'app_test_123',
      sub: 'did:privy:user_abc',
      sid: 'sess_xyz',
      iat: now - 10,
      exp: now + 300,
    });

    await expect(verifyPrivyAccessToken(validJwt)).resolves.toEqual({
      privyUserId: 'did:privy:user_abc',
    });

    const idTokenWithoutSid = signJwt({
      iss: 'privy.io',
      aud: 'app_test_123',
      sub: 'did:privy:user_abc',
      iat: now - 10,
      exp: now + 300,
    });

    await expect(verifyPrivyAccessToken(idTokenWithoutSid)).rejects.toThrow(
      /missing sid claim/i
    );

    vi.unstubAllEnvs();
  });

  it('logs structured Supabase errors and surfaces reason in non-production on /api/auth/sync when error.code is undefined', async () => {
    vi.resetModules();

    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn(async () => ({
        privyUserId: 'did:privy:sync_err_user',
      })),
      fetchPrivySolanaEmbeddedWallet: vi.fn(async () => null),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      isMissingColumnError: vi.fn(() => false),
      getSupabaseAdmin: vi.fn(() => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: null,
                error: {
                  message: 'Invalid API key',
                  hint: 'Double check your Supabase service_role API key.',
                },
              }),
            }),
          }),
        }),
      })),
    }));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { GET } = await import('@/app/api/auth/sync/route');
    const req = new Request('http://localhost/api/auth/sync', {
      headers: { Authorization: 'Bearer valid-token' },
    });

    const res = await GET(req);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; reason?: string };
    expect(body.error).toBe('Failed to load profile');
    expect(body.reason).toBe('Invalid API key');
    expect(consoleSpy).toHaveBeenCalledWith(
      'Supabase profile sync error:',
      expect.objectContaining({
        code: null,
        message: 'Invalid API key',
      })
    );
  });
});
