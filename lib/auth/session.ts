import { NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { verifyPrivyAccessToken } from '@/services/privy/server';
import type { Profile, WalletRecord } from '@/types';

export class AuthError extends Error {
  status: number;
  reason?: string;
  constructor(message: string, status = 401, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

/**
 * Expected business/validation errors whose concise message is safe to return to the caller.
 */
export class SafeDomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isNextPrerenderBailoutError(err: unknown): err is Error {
  return (
    err instanceof Error &&
    err.message.includes('needs to bail out of prerendering')
  );
}

export function toSafeErrorResponse(
  err: unknown,
  fallbackMessage: string,
  fallbackStatus = 500
): NextResponse {
  // Next uses this internal error to stop static rendering when a route reads
  // request-bound data. Let Next handle the bailout instead of turning it into
  // a misleading API error during the build.
  if (isNextPrerenderBailoutError(err)) {
    throw err;
  }

  if (err instanceof AuthError) {
    return NextResponse.json(
      {
        error: err.message,
        ...(process.env.NODE_ENV !== 'production' && err.reason
          ? { reason: err.reason }
          : {}),
      },
      { status: err.status }
    );
  }
  if (err instanceof SafeDomainError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0]?.message || 'Invalid request input';
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }
  console.error(
    `[API Error] ${fallbackMessage}:`,
    err instanceof Error ? err.message : 'Unknown error'
  );
  return NextResponse.json({ error: fallbackMessage }, { status: fallbackStatus });
}

export interface AuthenticatedContext {
  privyUserId: string;
  profile: Profile;
  wallet: WalletRecord | null;
}

function isUsableTokenString(token: string | null | undefined): token is string {
  if (!token) return false;
  const trimmed = token.trim();
  return Boolean(trimmed && trimmed !== 'null' && trimmed !== 'undefined');
}

function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const rawVal = pair.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
}

export function extractBearerToken(req: Request | NextRequest): string {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== null) {
    if (!authHeader.toLowerCase().startsWith('bearer ')) {
      throw new AuthError(
        'Invalid Authorization header format',
        401,
        'Expected Authorization: Bearer <token>'
      );
    }
    const bearerToken = authHeader.slice(7).trim();
    if (!isUsableTokenString(bearerToken)) {
      throw new AuthError(
        'Missing or invalid Privy access token',
        401,
        'Authorization Bearer token is empty or literal null/undefined'
      );
    }
    return bearerToken;
  }

  const cookieToken = readCookieValue(req.headers.get('cookie'), 'privy-token');
  if (isUsableTokenString(cookieToken)) {
    return cookieToken.trim();
  }

  throw new AuthError(
    'Missing Authorization Bearer token',
    401,
    'Neither Authorization header nor privy-token cookie was present'
  );
}

export async function requirePrivyAuth(
  req: Request | NextRequest
): Promise<{ privyUserId: string }> {
  const token = extractBearerToken(req);
  try {
    return await verifyPrivyAccessToken(token);
  } catch (err) {
    const errObj = err as { name?: string; code?: string | number; message?: string };
    const reason = errObj?.message || 'Token verification failed';
    console.error('[Auth 401] Privy access token rejected:', {
      name: errObj?.name || 'Error',
      code: errObj?.code ?? null,
      message: reason,
    });
    throw new AuthError(
      'Invalid or expired Privy access token',
      401,
      reason
    );
  }
}

export async function requireAuthenticatedUser(
  req: Request | NextRequest
): Promise<AuthenticatedContext> {
  const { privyUserId } = await requirePrivyAuth(req);
  const supabase = getSupabaseAdmin();

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('privy_user_id', privyUserId)
    .maybeSingle();

  if (profileError) {
    console.error('Profile lookup failed:', {
      code: profileError.code || null,
      message: profileError.message || null,
      details: profileError.details || null,
      hint: profileError.hint || null,
    });
    throw new AuthError('Unable to verify user profile', 500, profileError.message || undefined);
  }

  if (!profile) {
    throw new AuthError('User onboarding incomplete', 403);
  }

  const { data: wallet, error: walletError } = await supabase
    .from('wallets')
    .select('*')
    .eq('user_id', profile.id)
    .maybeSingle();

  if (walletError) {
    console.error('Wallet lookup failed:', {
      code: walletError.code || null,
      message: walletError.message || null,
      details: walletError.details || null,
      hint: walletError.hint || null,
    });
    throw new AuthError('Unable to verify user wallet', 500, walletError.message || undefined);
  }

  return {
    privyUserId,
    profile: profile as Profile,
    wallet: (wallet as WalletRecord) || null,
  };
}
