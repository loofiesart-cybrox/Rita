'use client';

import { useCallback, useState } from 'react';
import bs58 from 'bs58';
import { VersionedTransaction } from '@solana/web3.js';
import {
  useSignAndSendTransaction,
  useSignTransaction,
  useWallets,
} from '@privy-io/react-auth/solana';
import { apiFetch } from '@/lib/auth/fetch';
import { useRitaSession } from '@/hooks/useRitaSession';
import type { MessageRecord, TransactionStatus } from '@/types';

export interface ExecutionResult {
  status: TransactionStatus;
  signature?: string;
  explorerUrl?: string;
  errorMessage?: string | null;
  expired?: boolean;
  timedOut?: boolean;
  needsDeposit?: boolean;
  receiptMessage?: MessageRecord | null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function isInsufficientBalanceError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /insufficient|not enough sol|add a small amount of sol|deposit/i.test(
    message
  );
}

export interface PrebuiltSolanaTx {
  mode: 'jupiter_v2' | 'solana_rpc';
  serializedTransactionBase64: string;
  requestId?: string;
}

export function useExecuteSolanaTx() {
  const { getAccessToken, wallet: dbWallet } = useRitaSession();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { signTransaction } = useSignTransaction();
  const [executingId, setExecutingId] = useState<string | null>(null);

  const executeTransaction = useCallback(
    async (
      transactionId: string,
      prebuilt?: PrebuiltSolanaTx,
      options?: { refresh?: boolean }
    ): Promise<ExecutionResult> => {
      const expectedAddress = dbWallet?.public_address;
      const targetWallet = expectedAddress
        ? wallets.find((w) => w.address === expectedAddress)
        : wallets[0];

      if (!targetWallet) {
        throw new Error(
          expectedAddress
            ? 'Your embedded Solana wallet does not match the active Privy wallet. Please refresh or reconnect.'
            : 'Your embedded Solana wallet is not ready yet. Please refresh or reconnect.'
        );
      }

      setExecutingId(transactionId);
      try {
        // Step 2: Use prebuilt unsigned serialized tx when already in quote preview,
        // otherwise request it from backend /api/transactions/build
        const hasPrebuilt =
          !options?.refresh &&
          Boolean(prebuilt?.serializedTransactionBase64) &&
          (prebuilt?.mode !== 'jupiter_v2' || Boolean(prebuilt?.requestId));

        const built = hasPrebuilt
          ? {
              mode: prebuilt!.mode,
              transactionId,
              serializedTransactionBase64: prebuilt!.serializedTransactionBase64,
              requestId: prebuilt!.requestId,
            }
          : await apiFetch<{
              mode: 'jupiter_v2' | 'solana_rpc';
              transactionId: string;
              serializedTransactionBase64: string;
              requestId?: string;
            }>('/api/transactions/build', getAccessToken, {
              method: 'POST',
              body: JSON.stringify({
                transactionId,
                ...(options?.refresh ? { refresh: true } : {}),
              }),
            });

        if (!built.serializedTransactionBase64) {
          return {
            status: 'failed',
            errorMessage: 'Swap transaction was not returned by Jupiter.',
            needsDeposit: true,
          };
        }

        const txBytes = base64ToUint8Array(built.serializedTransactionBase64);

        if (built.mode === 'jupiter_v2' && built.requestId) {
          // Validate base64 v0 transaction without modifying or rebuilding instructions
          VersionedTransaction.deserialize(txBytes);

          // Step 3 (Jupiter Swap V2): Partial-sign ONLY via Privy useSignTransaction; never signAndSendTransaction
          let signedTransactionBase64: string;
          try {
            const signed = await signTransaction({
              transaction: txBytes,
              wallet: targetWallet,
              chain: 'solana:mainnet',
            });
            // Validate signed v0 transaction and re-serialize to base64 without altering instructions or co-signer slots
            const signedTx = VersionedTransaction.deserialize(
              signed.signedTransaction
            );
            signedTransactionBase64 = uint8ArrayToBase64(signedTx.serialize());
          } catch (signErr) {
            console.error('[Swap] Privy signTransaction failed:', signErr);
            const msg =
              signErr instanceof Error ? signErr.message : 'Transaction rejected';
            await apiFetch('/api/transactions/verify', getAccessToken, {
              method: 'POST',
              body: JSON.stringify({
                transactionId,
                rejected: true,
                errorMessage: msg,
              }),
            }).catch(() => {});
            return { status: 'rejected', errorMessage: msg };
          }

          // Step 4: Submit to server-proxied POST /api/swap/execute -> Jupiter /swap/v2/execute
          const executed = await apiFetch<{
            transaction?: { transaction_signature?: string | null };
            signature?: string;
            status: TransactionStatus;
            explorerUrl?: string;
            errorMessage?: string | null;
            expired?: boolean;
            timedOut?: boolean;
            code?: number;
            receiptMessage?: MessageRecord | null;
          }>('/api/swap/execute', getAccessToken, {
            method: 'POST',
            body: JSON.stringify({
              transactionId,
              signedTransaction: signedTransactionBase64,
              requestId: built.requestId,
            }),
          });

          const signature =
            executed.signature ||
            executed.transaction?.transaction_signature ||
            undefined;
          if (signature) {
            console.info(
              '[Swap] Submitted tx signature:',
              signature,
              'status:',
              executed.status
            );
          }

          return {
            status: executed.status,
            signature,
            explorerUrl: executed.explorerUrl,
            errorMessage: executed.errorMessage,
            expired: Boolean(executed.expired || executed.status === 'expired'),
            timedOut: Boolean(executed.timedOut),
            needsDeposit: isInsufficientBalanceError(executed.errorMessage),
            receiptMessage: executed.receiptMessage,
          };
        }

        // Step 3 (P2P Transfer / Withdrawal): Sign via Privy useSignTransaction & broadcast via backend Solana RPC
        let signedTransferBase64: string;
        try {
          const signed = await signTransaction({
            transaction: txBytes,
            wallet: targetWallet,
            chain: 'solana:mainnet',
          });
          const signedTx = VersionedTransaction.deserialize(
            signed.signedTransaction
          );
          signedTransferBase64 = uint8ArrayToBase64(signedTx.serialize());
        } catch (signErr) {
          console.error('[SolanaTx] Privy signTransaction failed:', signErr);
          const msg =
            signErr instanceof Error ? signErr.message : 'Transaction rejected';
          await apiFetch('/api/transactions/verify', getAccessToken, {
            method: 'POST',
            body: JSON.stringify({
              transactionId,
              rejected: true,
              errorMessage: msg,
            }),
          }).catch(() => {});
          return { status: 'rejected', errorMessage: msg };
        }

        // Step 4: Broadcast & verify on-chain confirmation via backend Solana RPC
        const verified = await apiFetch<{
          status: TransactionStatus;
          signature?: string;
          explorerUrl?: string;
          errorMessage?: string | null;
          receiptMessage?: MessageRecord | null;
        }>('/api/transactions/verify', getAccessToken, {
          method: 'POST',
          body: JSON.stringify({
            transactionId,
            signedTransactionBase64: signedTransferBase64,
          }),
        });

        if (verified.signature) {
          console.info(
            '[SolanaTx] Submitted tx signature:',
            verified.signature,
            'status:',
            verified.status
          );
        }

        return {
          status: verified.status,
          signature: verified.signature,
          explorerUrl: verified.explorerUrl,
          errorMessage: verified.errorMessage,
          needsDeposit: isInsufficientBalanceError(verified.errorMessage),
          receiptMessage: verified.receiptMessage,
        };
      } finally {
        setExecutingId(null);
      }
    },
    [
      wallets,
      dbWallet?.public_address,
      getAccessToken,
      signAndSendTransaction,
      signTransaction,
    ]
  );

  const checkTransactionStatus = useCallback(
    async (
      transactionId: string,
      signature?: string
    ): Promise<ExecutionResult> => {
      const verified = await apiFetch<{
        status: TransactionStatus;
        signature?: string;
        explorerUrl?: string;
        errorMessage?: string | null;
        expired?: boolean;
        receiptMessage?: MessageRecord | null;
      }>('/api/transactions/verify', getAccessToken, {
        method: 'POST',
        body: JSON.stringify({
          transactionId,
          ...(signature ? { signature } : {}),
        }),
      });

      return {
        status: verified.status,
        signature: verified.signature || signature,
        explorerUrl: verified.explorerUrl,
        errorMessage: verified.errorMessage,
        expired: Boolean(verified.expired || verified.status === 'expired'),
        needsDeposit: isInsufficientBalanceError(verified.errorMessage),
        receiptMessage: verified.receiptMessage,
      };
    },
    [getAccessToken]
  );

  return { executeTransaction, checkTransactionStatus, executingId };
}
