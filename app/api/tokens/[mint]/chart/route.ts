import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import { getTokenMarketChart } from '@/services/coingecko';

const chartQuerySchema = z.object({
  days: z.enum(['1', '7', '30']).default('1'),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`token_chart:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many chart requests. Please slow down.' },
        { status: 429 }
      );
    }

    const { mint } = await context.params;
    const cleanMint = solanaAddressSchema.parse(
      decodeURIComponent(mint || '')
    );

    const { searchParams } = new URL(req.url);
    const { days } = chartQuerySchema.parse({
      days: searchParams.get('days') || '1',
    });

    const chart = await getTokenMarketChart(cleanMint, days);
    if (!chart) {
      return NextResponse.json(
        { error: 'Market chart unavailable for this token' },
        { status: 404 }
      );
    }

    return NextResponse.json({ chart });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to fetch chart');
  }
}
