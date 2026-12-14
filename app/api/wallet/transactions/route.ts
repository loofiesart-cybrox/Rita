import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { shortenAddress } from '@/lib/format';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { getExplorerUrl } from '@/services/solana';
import type { WalletTransactionItem } from '@/types';

export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`wallet_txs:${profile.id}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please slow down.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: rows, error } = await supabase
      .from('transactions')
      .select(
        `
        id, user_id, transaction_type, input_mint, output_mint, amount_in, amount_out,
        recipient_user_id, transaction_signature, status, metadata, created_at,
        sender:profiles!transactions_user_id_fkey(username),
        recipient:profiles!transactions_recipient_user_id_fkey(username)
      `
      )
      .or(`user_id.eq.${profile.id},recipient_user_id.eq.${profile.id}`)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      console.error('Wallet transactions fetch failed:', error.code);
      return NextResponse.json(
        { error: 'Failed to load transaction history' },
        { status: 500 }
      );
    }

    const items: WalletTransactionItem[] = (rows || []).map((row) => {
      const meta = (row.metadata || {}) as Record<string, unknown>;
      const senderObj = Array.isArray(row.sender) ? row.sender[0] : row.sender;
      const recipientObj = Array.isArray(row.recipient)
        ? row.recipient[0]
        : row.recipient;

      const isIncoming =
        row.transaction_type === 'p2p_transfer' &&
        row.recipient_user_id === profile.id &&
        row.user_id !== profile.id;

      const direction: WalletTransactionItem['direction'] = isIncoming
        ? 'received'
        : row.transaction_type === 'p2p_transfer'
        ? 'sent'
        : row.transaction_type;

      const estFee =
        typeof meta.estimatedFeeSol === 'number'
          ? meta.estimatedFeeSol +
            (typeof meta.ataRentSol === 'number' ? meta.ataRentSol : 0)
          : null;

      return {
        id: row.id,
        direction,
        input_mint: row.input_mint,
        output_mint: row.output_mint,
        inputSymbol: String(
          meta.inputSymbol || meta.symbol || shortenAddress(row.input_mint, 3)
        ),
        outputSymbol: String(
          meta.outputSymbol || meta.symbol || shortenAddress(row.output_mint, 3)
        ),
        amount_in: Number(row.amount_in),
        amount_out: row.amount_out !== null ? Number(row.amount_out) : null,
        counterpartyUsername: isIncoming
          ? senderObj?.username || null
          : recipientObj?.username ||
            (typeof meta.recipientUsername === 'string'
              ? meta.recipientUsername
              : null),
        networkFeeSol: estFee,
        status: row.status,
        transaction_signature: row.transaction_signature,
        explorerUrl: row.transaction_signature
          ? getExplorerUrl(row.transaction_signature)
          : null,
        created_at: row.created_at,
      };
    });

    return NextResponse.json({ transactions: items });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to load transaction history');
  }
}
