import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { getDiscoverCatalogue } from '@/services/coingecko/discover';

const discoverQuerySchema = z.object({
  tab: z
    .enum(['all', 'crypto', 'stocks', 'etfs', 'commodities', 'rwa', 'trending'])
    .default('all'),
  mode: z.enum(['trending', 'movers', 'new']).default('trending'),
  collection: z
    .enum([
      'all',
      'most_traded',
      'deep_liquidity',
      'new_arrivals',
      'emerging_crypto',
      'stock_spotlight',
      'commodity_watch',
    ])
    .default('all'),
  q: z.string().trim().max(64).default(''),
});

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`discover:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many Discover requests. Please slow down.' },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const parsed = discoverQuerySchema.parse({
      tab: searchParams.get('tab') || 'all',
      mode: searchParams.get('mode') || 'trending',
      collection: searchParams.get('collection') || 'all',
      q: searchParams.get('q') || '',
    });

    const result = await getDiscoverCatalogue(parsed);
    return NextResponse.json(result);
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load Discover catalogue');
  }
}
