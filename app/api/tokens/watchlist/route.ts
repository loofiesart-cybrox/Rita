import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import { getSolanaTokenByMint } from '@/services/coingecko';

const watchlistMintSchema = z.object({
  mint: solanaAddressSchema,
});

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`watchlist_get:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('token_watchlists')
      .select('id, token_mint, network, created_at')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Watchlist fetch failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to load watchlist' },
        { status: 500 }
      );
    }

    const mints = (data || []).map((r) => r.token_mint);
    const resolved = await Promise.allSettled(
      mints.map((m) => getSolanaTokenByMint(m))
    );
    const tokens = resolved
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((t) => t !== null);

    return NextResponse.json({ mints, tokens });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load watchlist');
  }
}

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`watchlist_post:${profile.id}`, 40, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many watchlist updates. Please slow down.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const { mint } = watchlistMintSchema.parse(rawBody);

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('token_watchlists').upsert(
      {
        user_id: profile.id,
        token_mint: mint,
        network: 'solana-mainnet',
      },
      { onConflict: 'user_id,token_mint,network' }
    );

    if (error) {
      console.error('Watchlist save failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to update watchlist' },
        { status: 500 }
      );
    }

    return NextResponse.json({ saved: true, mint });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to update watchlist');
  }
}

export async function DELETE(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`watchlist_delete:${profile.id}`, 40, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many watchlist updates. Please slow down.' },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const { mint } = watchlistMintSchema.parse({
      mint: searchParams.get('mint') || '',
    });

    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('token_watchlists')
      .delete()
      .eq('user_id', profile.id)
      .eq('token_mint', mint);

    if (error) {
      console.error('Watchlist delete failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to remove from watchlist' },
        { status: 500 }
      );
    }

    return NextResponse.json({ removed: true, mint });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to remove from watchlist');
  }
}
