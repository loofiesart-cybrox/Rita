import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { getWalletPortfolio } from '@/services/solana';

export async function GET(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`wallet_get:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many wallet refresh requests. Please slow down.' },
        { status: 429 }
      );
    }

    if (!wallet) {
      return NextResponse.json(
        { error: 'No embedded Solana wallet found for user' },
        { status: 404 }
      );
    }

    const supabase = getSupabaseAdmin();
    const [portfolio, { data: transactions }] = await Promise.all([
      getWalletPortfolio(wallet.public_address),
      supabase
        .from('transactions')
        .select(
          'id, transaction_type, input_mint, output_mint, amount_in, amount_out, status, created_at'
        )
        .or(`user_id.eq.${profile.id},recipient_user_id.eq.${profile.id}`)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    return NextResponse.json({
      wallet: {
        id: wallet.id,
        user_id: wallet.user_id,
        public_address: wallet.public_address,
        network: wallet.network,
        created_at: wallet.created_at,
      },
      portfolio,
      transactions: transactions || [],
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load wallet');
  }
}
