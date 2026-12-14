import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { uuidSchema } from '@/lib/validation';
import {
  getJupiterOrder,
  isGaslessSwapEligible,
  mapJupiterOrderErrorCode,
} from '@/services/jupiter';
import { buildUnsignedTransferTransaction } from '@/services/solana';

const buildTxSchema = z.object({
  transactionId: uuidSchema,
  refresh: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const { profile, wallet } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`tx_build:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many transaction build requests. Please slow down.' },
        { status: 429 }
      );
    }

    if (!wallet || wallet.user_id !== profile.id) {
      return NextResponse.json(
        { error: 'Wallet ownership mismatch' },
        { status: 403 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const { transactionId, refresh } = buildTxSchema.parse(rawBody);

    const supabase = getSupabaseAdmin();
    const { data: tx } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', transactionId)
      .maybeSingle();

    if (!tx) {
      return NextResponse.json(
        { error: 'Transaction not found' },
        { status: 404 }
      );
    }

    if (tx.user_id !== profile.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (tx.status === 'confirmed') {
      return NextResponse.json(
        { error: 'Transaction is already confirmed' },
        { status: 409 }
      );
    }

    const meta = (tx.metadata || {}) as Record<string, unknown>;
    const isSwap = tx.transaction_type === 'buy' || tx.transaction_type === 'sell';
    const expiresAt = typeof meta.expiresAt === 'string' ? meta.expiresAt : null;
    if (
      (!isSwap || !refresh) &&
      expiresAt &&
      new Date(expiresAt).getTime() <= Date.now()
    ) {
      await supabase
        .from('transactions')
        .update({ status: 'expired', error_message: 'Quote expired' })
        .eq('id', tx.id);
      return NextResponse.json(
        { error: 'Quote expired. Please refresh the quote before signing.' },
        { status: 409 }
      );
    }

    if (tx.transaction_type === 'buy' || tx.transaction_type === 'sell') {
      let serializedTransactionBase64 =
        !refresh && typeof meta.transactionBase64 === 'string'
          ? meta.transactionBase64
          : '';
      let requestId =
        !refresh && typeof meta.requestId === 'string' ? meta.requestId : '';
      let signatureFeePayer =
        typeof meta.signatureFeePayer === 'string'
          ? meta.signatureFeePayer
          : null;
      let isGasless = Boolean(
        meta.isGasless ||
          (signatureFeePayer && signatureFeePayer !== wallet.public_address)
      );

      if (!serializedTransactionBase64 || !requestId) {
        if (meta.hasTransaction === false && meta.orderErrorCode != null) {
          const mapped = mapJupiterOrderErrorCode(
            Number(meta.orderErrorCode),
            tx.error_message
          );
          return NextResponse.json(
            {
              error: mapped.message,
              errorCode: Number(meta.orderErrorCode),
              needsDeposit: mapped.needsDeposit,
            },
            { status: 422 }
          );
        }

        const inputDecimals = Number(meta.inputDecimals ?? 6);
        const amountRaw = String(
          Math.floor(
            Number(
              (Number(tx.amount_in) * Math.pow(10, inputDecimals)).toPrecision(15)
            )
          )
        );
        const order = await getJupiterOrder({
          inputMint: tx.input_mint,
          outputMint: tx.output_mint,
          amountRaw,
          taker: wallet.public_address,
        });

        if (!order.transaction) {
          const mapped = mapJupiterOrderErrorCode(
            order.errorCode,
            order.errorMessage || order.error
          );
          await supabase
            .from('transactions')
            .update({
              status: 'failed',
              error_message: mapped.message,
              metadata: {
                ...meta,
                requestId: order.requestId,
                hasTransaction: false,
                orderErrorCode: order.errorCode ?? null,
                quoteResponse: order,
              },
            })
            .eq('id', tx.id);

          return NextResponse.json(
            {
              error: mapped.message,
              errorCode: order.errorCode ?? null,
              needsDeposit: mapped.needsDeposit,
            },
            { status: 422 }
          );
        }

        serializedTransactionBase64 = order.transaction;
        requestId = order.requestId;
        signatureFeePayer = order.signatureFeePayer ?? null;
        isGasless = isGaslessSwapEligible({
          order,
          takerAddress: wallet.public_address,
        });

        await supabase
          .from('transactions')
          .update({
            status: 'pending',
            metadata: {
              ...meta,
              requestId,
              transactionBase64: serializedTransactionBase64,
              signatureFeePayer,
              isGasless,
              hasTransaction: true,
              expiresAt: new Date(Date.now() + 20_000).toISOString(),
              quoteResponse: order,
            },
          })
          .eq('id', tx.id);
      } else {
        await supabase
          .from('transactions')
          .update({ status: 'pending' })
          .eq('id', tx.id);
      }

      return NextResponse.json({
        mode: 'jupiter_v2',
        transactionId: tx.id,
        serializedTransactionBase64,
        requestId,
        signatureFeePayer,
        isGasless,
      });
    }

    if (tx.status !== 'quoted') {
      return NextResponse.json(
        {
          error:
            tx.status === 'confirmed'
              ? 'Transaction is already confirmed'
              : 'Transaction is no longer active. Please prepare a fresh preview.',
        },
        { status: 409 }
      );
    }

    if (!tx.destination_address || !meta.amountRaw) {
      return NextResponse.json(
        { error: 'Missing transfer destination or raw amount' },
        { status: 400 }
      );
    }

    if (tx.transaction_type === 'p2p_transfer') {
      if (tx.input_mint !== NATIVE_SOL_MINT || tx.output_mint !== NATIVE_SOL_MINT) {
        return NextResponse.json(
          { error: 'P2P transfers only support native SOL' },
          { status: 400 }
        );
      }
      if (!tx.recipient_user_id || tx.recipient_user_id === profile.id) {
        return NextResponse.json(
          { error: 'Invalid P2P recipient' },
          { status: 400 }
        );
      }
      if (tx.destination_address === wallet.public_address) {
        return NextResponse.json(
          { error: 'Cannot send a transfer to yourself' },
          { status: 400 }
        );
      }

      // Verify stored recipient binding without re-resolving username
      const { data: recipientWallets, error: walletLookupErr } = await supabase
        .from('wallets')
        .select('user_id, public_address')
        .eq('user_id', tx.recipient_user_id);

      if (
        walletLookupErr ||
        !recipientWallets ||
        recipientWallets.length !== 1 ||
        recipientWallets[0].public_address !== tx.destination_address
      ) {
        await supabase
          .from('transactions')
          .update({
            status: 'failed',
            error_message:
              'Recipient wallet no longer matches the prepared transfer. Please prepare a fresh transfer.',
          })
          .eq('id', tx.id);
        return NextResponse.json(
          {
            error:
              'Recipient wallet no longer matches the prepared transfer. Please prepare a fresh transfer.',
          },
          { status: 409 }
        );
      }
    }

    const built = await buildUnsignedTransferTransaction({
      senderAddress: wallet.public_address,
      recipientAddress: tx.destination_address,
      mint: tx.input_mint,
      amountRaw: BigInt(String(meta.amountRaw)),
    });

    const { data: claimedBuild } = await supabase
      .from('transactions')
      .update({
        status: 'pending',
        metadata: {
          ...meta,
          blockhash: built.blockhash,
          lastValidBlockHeight: built.lastValidBlockHeight,
        },
      })
      .eq('id', tx.id)
      .eq('status', 'quoted')
      .select('id')
      .maybeSingle();

    if (!claimedBuild) {
      return NextResponse.json(
        { error: 'Transaction was already built or submitted. Please prepare a fresh transfer.' },
        { status: 409 }
      );
    }

    return NextResponse.json({
      mode: 'solana_rpc',
      transactionId: tx.id,
      serializedTransactionBase64: built.serializedTransactionBase64,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to build unsigned transaction');
  }
}
