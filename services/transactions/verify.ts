import bs58 from 'bs58';
import { VersionedTransaction } from '@solana/web3.js';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { sanitizeChatMessage } from '@/lib/security/sanitize';
import {
  executeJupiterOrder,
  mapJupiterExecuteErrorCode,
} from '@/services/jupiter';
import { broadcastRealtimeEvent } from '@/services/messaging/realtime';
import {
  decodeAndVerifySignedSolTransfer,
  getExplorerUrl,
  getSolanaConnection,
  verifySolanaTransactionOnChain,
  type ExpectedNativeSolTransfer,
} from '@/services/solana';
import type {
  MessageRecord,
  Profile,
  TransactionReceiptMetadata,
  TransactionStatus,
  WalletRecord,
} from '@/types';

function extractNonZeroPrimarySignature(signedTransactionBase64: string): {
  signature: string;
  rawBytes: Buffer;
} | null {
  try {
    const rawBytes = Buffer.from(signedTransactionBase64, 'base64');
    const decoded = VersionedTransaction.deserialize(rawBytes);
    const sig0 = decoded.signatures[0];
    if (!sig0 || sig0.every((b) => b === 0)) {
      return null;
    }
    return { signature: bs58.encode(sig0), rawBytes };
  } catch {
    return null;
  }
}

function isDeterministicBroadcastRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const errObj = err as { logs?: unknown; message?: unknown };
  if (Array.isArray(errObj.logs) && errObj.logs.length > 0) {
    return true;
  }
  const msg = typeof errObj.message === 'string' ? errObj.message : '';
  if (!msg) return false;
  if (/already\s*processed/i.test(msg)) {
    return false;
  }
  return /transaction simulation failed|simulation failed|custom program error|insufficient lamports|insufficient funds|attempt to debit an account|signature verification failed|blockhash not found|transaction too large|invalid account/i.test(
    msg
  );
}

async function reconcilePendingWithBlockhash(params: {
  signature: string;
  expectedSigner?: string;
  expectedTransfer?: ExpectedNativeSolTransfer;
  lastValidBlockHeight: number | null;
}): Promise<{
  status: TransactionStatus;
  errorMessage: string | null;
  expired: boolean;
}> {
  const onChain = await verifySolanaTransactionOnChain(
    params.signature,
    params.expectedSigner,
    { maxAttempts: 1, expectedTransfer: params.expectedTransfer }
  ).catch(() => ({
    status: 'pending' as const,
    confirmationStatus: undefined,
    errorMessage: null,
  }));

  if (onChain.status !== 'pending' || onChain.confirmationStatus === 'processed') {
    return {
      status: onChain.status,
      errorMessage: onChain.errorMessage,
      expired: false,
    };
  }

  if (params.lastValidBlockHeight !== null) {
    try {
      const conn = getSolanaConnection();
      const rawBlockHeight = await conn
        .getBlockHeight('confirmed')
        .catch(() => null);
      const currentBlockHeight =
        rawBlockHeight !== null ? Number(rawBlockHeight) : null;
      if (
        typeof currentBlockHeight === 'number' &&
        Number.isFinite(currentBlockHeight) &&
        currentBlockHeight > params.lastValidBlockHeight
      ) {
        const recheck = await verifySolanaTransactionOnChain(
          params.signature,
          params.expectedSigner,
          { maxAttempts: 1, expectedTransfer: params.expectedTransfer }
        ).catch(() => ({
          status: 'pending' as const,
          confirmationStatus: undefined,
          errorMessage: null,
        }));

        if (recheck.status !== 'pending') {
          return {
            status: recheck.status,
            errorMessage: recheck.errorMessage,
            expired: false,
          };
        }
        if (recheck.confirmationStatus !== 'processed') {
          return {
            status: 'expired',
            errorMessage: 'Transaction blockhash expired before confirmation',
            expired: true,
          };
        }
      }
    } catch {
      // Non-fatal: keep pending if block height check fails
    }
  }

  return {
    status: 'pending',
    errorMessage: null,
    expired: false,
  };
}

export async function sendPrivateFailureNotice(params: {
  conversationId: string;
  userId: string;
  text: string;
}) {
  const supabase = getSupabaseAdmin();
  const { data: saved } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.conversationId,
      sender_id: null,
      message_type: 'agent_response',
      content: params.text,
      metadata: { kind: 'agent_response', toolUsed: 'tx_notice' },
      visible_to_user_id: params.userId,
    })
    .select(
      'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at'
    )
    .single();

  if (saved) {
    const clean = sanitizeChatMessage({ ...saved, sender: null });
    await broadcastRealtimeEvent(`user:${params.userId}`, 'private_message', {
      message: clean,
    });
  }
}

export async function verifyAndRecordTransaction(params: {
  profile: Profile;
  wallet: WalletRecord | null;
  transactionId: string;
  signature?: string;
  signedTransactionBase64?: string;
  requestId?: string;
  rejected?: boolean;
  errorMessage?: string;
}): Promise<{
  httpStatus: number;
  body: {
    error?: string;
    transaction?: Record<string, unknown> | null;
    status?: TransactionStatus;
    signature?: string;
    errorMessage?: string | null;
    code?: number;
    expired?: boolean;
    timedOut?: boolean;
    explorerUrl?: string;
    receiptMessage?: MessageRecord | null;
  };
}> {
  const supabase = getSupabaseAdmin();
  const { data: tx } = await supabase
    .from('transactions')
    .select('*')
    .eq('id', params.transactionId)
    .maybeSingle();

  if (!tx) {
    return { httpStatus: 404, body: { error: 'Transaction not found' } };
  }
  if (tx.user_id !== params.profile.id) {
    return { httpStatus: 403, body: { error: 'Forbidden' } };
  }
  if (tx.status === 'confirmed') {
    return {
      httpStatus: 409,
      body: { error: 'Transaction is already confirmed' },
    };
  }

  const meta = (tx.metadata || {}) as Record<string, unknown>;
  const symbolIn = String(meta.inputSymbol || meta.symbol || 'TOKEN');

  const expectedP2PTransfer: ExpectedNativeSolTransfer | undefined =
    tx.transaction_type === 'p2p_transfer' &&
    params.wallet?.public_address &&
    tx.destination_address &&
    meta.amountRaw
      ? {
          kind: 'native_sol',
          senderAddress: params.wallet.public_address,
          recipientAddress: tx.destination_address,
          lamports: BigInt(String(meta.amountRaw)),
        }
      : undefined;

  if (params.rejected) {
    if (
      tx.transaction_signature ||
      (tx.status !== 'quoted' && tx.status !== 'pending')
    ) {
      return {
        httpStatus: 409,
        body: {
          error:
            'Transaction has already been submitted or finalized and cannot be rejected',
          status: tx.status,
          signature: tx.transaction_signature || undefined,
        },
      };
    }

    const reason = params.errorMessage || 'Rejected in wallet';
    const { data: updated } = await supabase
      .from('transactions')
      .update({ status: 'rejected', error_message: reason })
      .eq('id', tx.id)
      .in('status', ['quoted', 'pending'])
      .is('transaction_signature', null)
      .select('id, transaction_type, status, amount_in, amount_out, created_at')
      .maybeSingle();

    if (!updated) {
      return {
        httpStatus: 409,
        body: {
          error: 'Transaction state changed concurrently and cannot be rejected',
        },
      };
    }

    if (tx.conversation_id) {
      await sendPrivateFailureNotice({
        conversationId: tx.conversation_id,
        userId: params.profile.id,
        text: `Transaction cancelled (${tx.amount_in} ${symbolIn}). Nothing was sent.`,
      });
    }

    return {
      httpStatus: 200,
      body: { transaction: updated, status: 'rejected' },
    };
  }

  let signature = params.signature || tx.transaction_signature || '';
  let finalStatus: TransactionStatus = 'failed';
  let errorMessage: string | null = null;
  let executeCode = 0;
  let expired = false;
  let timedOut = false;

  if (params.signedTransactionBase64 && params.requestId) {
    // Prevent duplicate submission if this transaction already has a broadcast signature
    if (tx.status === 'pending' && tx.transaction_signature) {
      signature = tx.transaction_signature;
      const onChain = await verifySolanaTransactionOnChain(
        signature,
        params.wallet?.public_address,
        { maxAttempts: 1 }
      ).catch(() => ({ status: 'pending' as const, errorMessage: null }));
      finalStatus = onChain.status;
      errorMessage = onChain.errorMessage;
    } else {
      const localTx = extractNonZeroPrimarySignature(
        params.signedTransactionBase64
      );
      const exec = await executeJupiterOrder({
        signedTransactionBase64: params.signedTransactionBase64,
        requestId: params.requestId,
      });

      executeCode = exec.code;
      signature = exec.signature?.trim() || signature || localTx?.signature || '';
      if (signature) {
        console.info('[Swap] Tracking tx signature:', signature, 'txId:', tx.id);
      }

      const execStatus = (exec.status || '').toLowerCase();
      if (exec.timedOut) {
        timedOut = true;
        if (localTx && typeof getSolanaConnection === 'function') {
          try {
            const conn = getSolanaConnection();
            await conn
              .sendRawTransaction(localTx.rawBytes, {
                skipPreflight: true,
                maxRetries: BigInt(2),
              })
              .catch(() => null);
          } catch {
            // Non-fatal: signature is still preserved for RPC status polling
          }
        }
        if (signature) {
          const onChain = await verifySolanaTransactionOnChain(
            signature,
            params.wallet?.public_address,
            { maxAttempts: 1 }
          ).catch(() => ({ status: 'pending' as const, errorMessage: null }));
          finalStatus = onChain.status;
          errorMessage = onChain.errorMessage;
        } else {
          finalStatus = 'pending';
          errorMessage = null;
        }
      } else if (execStatus === 'success' && exec.code === 0 && signature) {
        // Primary result from Jupiter /execute: immediately mark confirmed
        finalStatus = 'confirmed';
        errorMessage = null;
      } else if (execStatus === 'failed' || exec.code !== 0) {
        // Primary result from Jupiter /execute: immediately mark failed/expired with error
        const mapped = mapJupiterExecuteErrorCode(exec.code, exec.error);
        expired = mapped.expired;
        finalStatus = mapped.expired ? 'expired' : 'failed';
        errorMessage = mapped.expired
          ? mapped.message
          : exec.error?.trim() || mapped.message;
      } else if (signature) {
        // Unclear /execute status with a signature: verify via getSignatureStatuses
        const onChain = await verifySolanaTransactionOnChain(
          signature,
          params.wallet?.public_address,
          { maxAttempts: 2, pollIntervalMs: 1500 }
        ).catch(() => ({ status: 'pending' as const, errorMessage: null }));
        finalStatus =
          onChain.status === 'failed'
            ? 'failed'
            : onChain.status === 'confirmed'
            ? 'confirmed'
            : 'pending';
        errorMessage = onChain.errorMessage;
      } else {
        finalStatus = 'pending';
        errorMessage = null;
      }
    }
  } else if (params.signedTransactionBase64) {
    // P2P Transfer / Withdrawal: strict validation, duplicate protection, and broadcast
    if (
      tx.status === 'failed' ||
      tx.status === 'expired' ||
      tx.status === 'rejected'
    ) {
      return {
        httpStatus: 409,
        body: {
          error: 'Transaction is no longer active. Please prepare a new transfer.',
          status: tx.status,
        },
      };
    }

    if (tx.transaction_signature) {
      return {
        httpStatus: 409,
        body: {
          error: 'Duplicate transaction submission: this transfer has already been broadcast.',
          signature: tx.transaction_signature,
          status: tx.status,
        },
      };
    }

    const expiresAt = typeof meta.expiresAt === 'string' ? meta.expiresAt : null;
    if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
      await supabase
        .from('transactions')
        .update({ status: 'expired', error_message: 'Quote expired' })
        .eq('id', tx.id);
      return {
        httpStatus: 409,
        body: {
          error: 'Quote expired. Please prepare a new transfer.',
          expired: true,
          status: 'expired',
        },
      };
    }

    let localTx: { signature: string; rawBytes: Buffer } | null = null;

    if (tx.transaction_type === 'p2p_transfer') {
      if (tx.input_mint !== NATIVE_SOL_MINT || tx.output_mint !== NATIVE_SOL_MINT) {
        await supabase
          .from('transactions')
          .update({
            status: 'failed',
            error_message: 'P2P transfers only support native SOL',
          })
          .eq('id', tx.id);
        return {
          httpStatus: 400,
          body: { error: 'P2P transfers only support native SOL', status: 'failed' },
        };
      }

      if (
        !params.wallet?.public_address ||
        !tx.recipient_user_id ||
        !tx.destination_address ||
        !meta.amountRaw ||
        tx.recipient_user_id === params.profile.id ||
        tx.destination_address === params.wallet.public_address
      ) {
        await supabase
          .from('transactions')
          .update({
            status: 'failed',
            error_message: 'Invalid P2P transfer parameters',
          })
          .eq('id', tx.id);
        return {
          httpStatus: 400,
          body: { error: 'Invalid P2P transfer parameters', status: 'failed' },
        };
      }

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
        return {
          httpStatus: 409,
          body: {
            error:
              'Recipient wallet no longer matches the prepared transfer. Please prepare a fresh transfer.',
            status: 'failed',
          },
        };
      }

      try {
        localTx = decodeAndVerifySignedSolTransfer(params.signedTransactionBase64, {
          kind: 'native_sol',
          senderAddress: params.wallet.public_address,
          recipientAddress: tx.destination_address,
          lamports: BigInt(String(meta.amountRaw)),
        });
      } catch (verifyErr) {
        const msg =
          verifyErr instanceof Error
            ? verifyErr.message
            : 'Signed transaction does not match prepared transfer';
        await supabase
          .from('transactions')
          .update({ status: 'failed', error_message: msg })
          .eq('id', tx.id);
        return {
          httpStatus: 400,
          body: { error: msg, status: 'failed' },
        };
      }
    } else {
      localTx = extractNonZeroPrimarySignature(params.signedTransactionBase64);
    }

    if (!localTx) {
      finalStatus = 'failed';
      errorMessage = 'Signed transaction is missing a valid signature';
    } else {
      signature = localTx.signature;

      // Atomically claim the broadcast slot so concurrent requests cannot double-send
      const { data: claimed, error: claimError } = await supabase
        .from('transactions')
        .update({
          transaction_signature: signature,
          status: 'pending',
          error_message: null,
        })
        .eq('id', tx.id)
        .in('status', ['quoted', 'pending'])
        .is('transaction_signature', null)
        .select('id')
        .maybeSingle();

      if (claimError?.code === '23505') {
        return {
          httpStatus: 409,
          body: {
            error:
              'Duplicate transaction signature: this signed transaction has already been submitted.',
            signature,
          },
        };
      }

      if (claimError || !claimed) {
        return {
          httpStatus: 409,
          body: {
            error:
              'Duplicate transaction submission: this transfer is already being processed.',
            status: 'pending',
          },
        };
      }

      console.info('[SolanaTx] Broadcast tx signature:', signature, 'txId:', tx.id);
      try {
        const conn = getSolanaConnection();
        await conn.sendRawTransaction(localTx.rawBytes, {
          skipPreflight: false,
          maxRetries: BigInt(0),
        });
        const onChain = await verifySolanaTransactionOnChain(
          signature,
          params.wallet?.public_address,
          {
            maxAttempts: 2,
            pollIntervalMs: 1000,
            expectedTransfer: expectedP2PTransfer,
          }
        ).catch(() => ({ status: 'pending' as const, errorMessage: null }));
        finalStatus = onChain.status;
        errorMessage = onChain.errorMessage;
      } catch (rpcErr) {
        if (isDeterministicBroadcastRejection(rpcErr)) {
          finalStatus = 'failed';
          errorMessage =
            rpcErr instanceof Error
              ? rpcErr.message
              : 'Transaction rejected by Solana RPC preflight';
        } else {
          // Uncertain RPC outcome (timeout / connection reset / 5xx): reconcile via signature, never mark failed blindly
          timedOut = true;
          const reconciled = await reconcilePendingWithBlockhash({
            signature,
            expectedSigner: params.wallet?.public_address,
            expectedTransfer: expectedP2PTransfer,
            lastValidBlockHeight:
              typeof meta.lastValidBlockHeight === 'number'
                ? meta.lastValidBlockHeight
                : null,
          });
          finalStatus = reconciled.status;
          errorMessage = reconciled.errorMessage;
          expired = reconciled.expired;
        }
      }
    }
  } else if (signature) {
    const reconciled = await reconcilePendingWithBlockhash({
      signature,
      expectedSigner: params.wallet?.public_address,
      expectedTransfer: expectedP2PTransfer,
      lastValidBlockHeight:
        typeof meta.lastValidBlockHeight === 'number'
          ? meta.lastValidBlockHeight
          : null,
    });
    finalStatus = reconciled.status;
    errorMessage = reconciled.errorMessage;
    expired = reconciled.expired;
  } else if (tx.status === 'pending') {
    // Submission outcome was unknown (e.g. /execute timed out before returning a signature)
    finalStatus = 'pending';
    errorMessage = null;
  } else {
    errorMessage = params.errorMessage || 'Transaction failed before broadcast';
  }

  const { data: updated, error: updateError } = await supabase
    .from('transactions')
    .update({
      transaction_signature: signature || null,
      status: finalStatus,
      error_message: errorMessage,
    })
    .eq('id', tx.id)
    .select(
      'id, transaction_type, status, amount_in, amount_out, transaction_signature, created_at'
    )
    .single();

  if (updateError) {
    console.error('Transaction verify update failed:', updateError.code);
    return {
      httpStatus: 500,
      body: { error: 'Failed to update transaction status' },
    };
  }

  if ((finalStatus === 'failed' || finalStatus === 'expired') && tx.conversation_id) {
    await sendPrivateFailureNotice({
      conversationId: tx.conversation_id,
      userId: params.profile.id,
      text: `Your ${tx.transaction_type.replace('_', ' ')} of ${tx.amount_in} ${symbolIn} did not confirm (${errorMessage || finalStatus}).`,
    });
  }

  let receiptMessage: MessageRecord | null = null;
  if (finalStatus === 'confirmed' && signature && tx.conversation_id) {
    const isP2P = tx.transaction_type === 'p2p_transfer';

    const { data: conv } = await supabase
      .from('conversations')
      .select('type')
      .eq('id', tx.conversation_id)
      .maybeSingle();

    // Strictly omit signature, explorerUrl, and wallet addresses from chat metadata
    const receiptMeta: TransactionReceiptMetadata = {
      kind: 'tx_receipt',
      transactionId: tx.id,
      transactionType: tx.transaction_type,
      inputMint: tx.input_mint,
      inputSymbol: symbolIn,
      inputAmountUi: String(tx.amount_in),
      outputMint: tx.output_mint,
      outputSymbol: String(meta.outputSymbol || meta.symbol || 'TOKEN'),
      outputAmountUi: tx.amount_out !== null ? String(tx.amount_out) : null,
      senderUsername: params.profile.username,
      recipientUserId: tx.recipient_user_id || undefined,
      recipientUsername:
        typeof meta.recipientUsername === 'string'
          ? meta.recipientUsername
          : undefined,
      status: 'confirmed',
      confirmedAt: new Date().toISOString(),
    };

    const content = isP2P
      ? `@${params.profile.username} sent ${tx.amount_in} ${receiptMeta.inputSymbol} to @${
          receiptMeta.recipientUsername || 'recipient'
        }`
      : tx.transaction_type === 'buy'
      ? `Bought ~${tx.amount_out ?? ''} ${receiptMeta.outputSymbol} with ${
          tx.amount_in
        } ${receiptMeta.inputSymbol}`
      : `Sold ${tx.amount_in} ${receiptMeta.inputSymbol} for ~${
          tx.amount_out ?? ''
        } ${receiptMeta.outputSymbol}`;

    const visibleToUserId =
      isP2P || conv?.type !== 'group' ? null : params.profile.id;

    // Always post confirmation cleanly from @Rita (sender_id = null)
    const { data: savedReceipt } = await supabase
      .from('messages')
      .insert({
        conversation_id: tx.conversation_id,
        sender_id: null,
        message_type: 'tx_receipt',
        content,
        metadata: receiptMeta,
        visible_to_user_id: visibleToUserId,
      })
      .select(
        'id, conversation_id, sender_id, message_type, content, metadata, visible_to_user_id, reply_to_message_id, created_at'
      )
      .single();

    if (savedReceipt) {
      receiptMessage = sanitizeChatMessage({
        ...savedReceipt,
        sender: null,
      }) as MessageRecord;

      if (visibleToUserId) {
        await broadcastRealtimeEvent(
          `user:${visibleToUserId}`,
          'private_message',
          { message: receiptMessage }
        );
      } else {
        await broadcastRealtimeEvent(
          `conversation:${tx.conversation_id}`,
          'new_message',
          { message: receiptMessage }
        );
      }

      if (isP2P && tx.recipient_user_id) {
        await broadcastRealtimeEvent(
          `user:${tx.recipient_user_id}`,
          'incoming_payment',
          {
            amount: String(tx.amount_in),
            symbol: receiptMeta.inputSymbol,
            fromUsername: params.profile.username,
            conversationId: tx.conversation_id,
          }
        );
      }
    }
  }

  return {
    httpStatus: 200,
    body: {
      transaction: updated,
      status: finalStatus,
      signature: signature || undefined,
      errorMessage,
      code: executeCode,
      expired,
      timedOut,
      explorerUrl: signature ? getExplorerUrl(signature) : undefined,
      receiptMessage,
    },
  };
}
