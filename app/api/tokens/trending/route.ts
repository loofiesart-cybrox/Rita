import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { getTrendingSolanaTokens } from '@/services/coingecko';

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`tokens_trending:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const tokens = await getTrendingSolanaTokens();
    return NextResponse.json({ tokens });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load trending tokens');
  }
}
