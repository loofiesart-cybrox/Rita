import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { searchSolanaTokens } from '@/services/coingecko';

const tokenSearchQuerySchema = z.object({
  q: z.string().trim().max(64).default(''),
});

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`tokens_search:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many token searches. Please slow down.' },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const { q } = tokenSearchQuerySchema.parse({
      q: searchParams.get('q') || '',
    });

    if (!q) {
      return NextResponse.json({ tokens: [] });
    }

    const tokens = await searchSolanaTokens(q);
    return NextResponse.json({ tokens });
  } catch (err) {
    return toSafeErrorResponse(err, 'Token search failed');
  }
}
