'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  isInsufficientBalanceError,
  useExecuteSolanaTx,
} from '@/hooks/useExecuteSolanaTx';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { shortenAddress } from '@/lib/format';
import { useToast } from '@/components/shared/ToastProvider';
import { PrivateDepositSheet } from '@/components/wallet/PrivateDepositSheet';
import type {
  MessageRecord,
  SwapPreviewMetadata,
  TransactionReceiptMetadata,
  TransactionStatus,
  TransferPreviewMetadata,
} from '@/types';

interface TxPreviewCardProps {
  preview: SwapPreviewMetadata | TransferPreviewMetadata;
  conversationId?: string | null;
  onConfirmed?: (receipt?: MessageRecord | null) => void;
  onRefreshed?: (
    nextPreview: SwapPreviewMetadata | TransferPreviewMetadata
  ) => void;
  onOpenDeposit?: () => void;
}

function getSafetyWarnings(preview: SwapPreviewMetadata): string[] {
  const warnings = new Set<string>(preview.tokenSafety?.warnings || []);
  const safety = preview.tokenSafety;
  if (safety?.audit?.isSus) {
    warnings.add('Flagged for unusual token activity on Jupiter.');
  }
  if (safety && safety.isVerified === false) {
    warnings.add("Token is not on Jupiter's verified list.");
  }
  if (safety?.audit?.freezeAuthorityDisabled === false) {
    warnings.add('Freeze authority is enabled on this token.');
  }
  if (
    typeof safety?.audit?.topHoldersPercentage === 'number' &&
    safety.audit.topHoldersPercentage > 40
  ) {
    warnings.add(
      `Top holders control ${safety.audit.topHoldersPercentage.toFixed(1)}% of supply.`
    );
  }
  if (preview.priceImpactPct !== null && Math.abs(preview.priceImpactPct) > 3) {
    warnings.add(
      `High price impact (~${Math.abs(preview.priceImpactPct).toFixed(2)}%) on this trade.`
    );
  }
  return Array.from(warnings);
}

export function TxPreviewCard(props: TxPreviewCardProps) {
  return (
    <TxPreviewCardInner key={props.preview.transactionId} {...props} />
  );
}

function TxPreviewCardInner({
  preview: initialPreview,
  conversationId,
  onConfirmed,
  onRefreshed,
  onOpenDeposit,
}: TxPreviewCardProps) {
  const { getAccessToken, wallet, embeddedWalletAddress } = useRitaSession();
  const { executeTransaction, checkTransactionStatus, executingId } =
    useExecuteSolanaTx();
  const { toast } = useToast();

  const [preview, setPreview] = useState(initialPreview);
  const [status, setStatus] = useState<TransactionStatus>(initialPreview.status);
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(
      0,
      Math.ceil((new Date(initialPreview.expiresAt).getTime() - Date.now()) / 1000)
    )
  );
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    initialPreview.kind === 'swap_preview' && initialPreview.hasTransaction === false
      ? initialPreview.orderErrorMessage || 'Cannot build swap transaction'
      : null
  );
  const [needsDeposit, setNeedsDeposit] = useState<boolean>(
    initialPreview.kind === 'swap_preview' &&
      Boolean(initialPreview.needsDeposit)
  );
  const [riskConfirmed, setRiskConfirmed] = useState(false);
  const [localDepositOpen, setLocalDepositOpen] = useState(false);
  const [pendingSignature, setPendingSignature] = useState<string | null>(null);
  const [pendingExplorerUrl, setPendingExplorerUrl] = useState<string | null>(null);
  const [pollingPending, setPollingPending] = useState(false);
  const [pendingTimedOut, setPendingTimedOut] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const takerAddress = wallet?.public_address || embeddedWalletAddress || null;

  useEffect(() => {
    if (status !== 'quoted') return;
    const interval = setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(preview.expiresAt).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
    }, 500);
    return () => clearInterval(interval);
  }, [preview.expiresAt, status]);

  const safetyWarnings = useMemo(() => {
    if (preview.kind !== 'swap_preview') return [];
    return getSafetyWarnings(preview);
  }, [preview]);

  const hasSafetyRisk = safetyWarnings.length > 0;
  const hasTransaction =
    preview.kind !== 'swap_preview' || preview.hasTransaction !== false;
  const isGasless =
    preview.kind === 'swap_preview' && Boolean(preview.isGasless);

  const isExpired =
    status === 'expired' || (status === 'quoted' && secondsLeft <= 0);
  const isBusy = executingId === preview.transactionId || refreshing;

  const openDeposit = () => {
    if (onOpenDeposit) {
      onOpenDeposit();
    } else {
      setLocalDepositOpen(true);
    }
  };

  const handleRefreshQuote = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    setNeedsDeposit(false);
    setRiskConfirmed(false);
    try {
      const payload =
        preview.kind === 'swap_preview'
          ? preview.action === 'buy'
            ? {
                action: 'buy',
                conversationId,
                mintAddress: preview.outputMint,
                amount: Number(preview.inputAmountUi),
                amountUnit: preview.inputSymbol === 'USDC' ? 'usdc' : 'sol',
                inputMint: preview.inputMint,
              }
            : {
                action: 'sell',
                conversationId,
                mintAddress: preview.inputMint,
                amount: Number(preview.inputAmountUi),
                outputMint: preview.outputMint,
              }
          : preview.transferKind === 'p2p_transfer'
          ? {
              action: 'p2p_transfer',
              conversationId,
              mintAddress: preview.mint,
              amount: Number(preview.amountUi),
              recipientUsername: preview.recipientUsername,
            }
          : {
              action: 'withdrawal',
              conversationId,
              mintAddress: preview.mint,
              amount: Number(preview.amountUi),
              destinationAddress: preview.destinationAddress,
            };

      const res = await apiFetch<{
        preview: SwapPreviewMetadata | TransferPreviewMetadata;
      }>('/api/transactions/prepare', getAccessToken, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setPreview(res.preview);
      setStatus(res.preview.status);
      setSecondsLeft(
        Math.max(
          0,
          Math.ceil(
            (new Date(res.preview.expiresAt).getTime() - Date.now()) / 1000
          )
        )
      );
      if (
        res.preview.kind === 'swap_preview' &&
        res.preview.hasTransaction === false
      ) {
        setErrorMsg(
          res.preview.orderErrorMessage || 'Cannot build swap transaction'
        );
        setNeedsDeposit(Boolean(res.preview.needsDeposit));
      }
      onRefreshed?.(res.preview);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to refresh quote';
      setErrorMsg(msg);
      setNeedsDeposit(isInsufficientBalanceError(msg));
    } finally {
      setRefreshing(false);
    }
  };

  const applyExecutionResult = async (result: {
    status: TransactionStatus;
    signature?: string;
    explorerUrl?: string;
    errorMessage?: string | null;
    expired?: boolean;
    needsDeposit?: boolean;
    receiptMessage?: MessageRecord | null;
  }) => {
    if (!mountedRef.current) return;
    if (result.signature) {
      setPendingSignature(result.signature);
    }
    if (result.explorerUrl) {
      setPendingExplorerUrl(result.explorerUrl);
    }
    setStatus(result.status);
    if (result.status === 'confirmed') {
      setPollingPending(false);
      setPendingTimedOut(false);
      toast({
        variant: 'success',
        title: 'Transaction confirmed',
        description: 'Verified on Solana Mainnet',
      });
      onConfirmed?.(result.receiptMessage);
    } else if (result.status === 'rejected') {
      setPollingPending(false);
      setPendingTimedOut(false);
      const rawMsg = result.errorMessage?.trim() || '';
      const isUserCancel =
        !rawMsg || /user\s*(rejected|cancelled|canceled)|declined|denied/i.test(rawMsg);
      setErrorMsg(isUserCancel ? 'Signature cancelled in wallet' : rawMsg);
    } else if (result.expired || result.status === 'expired') {
      setPollingPending(false);
      setPendingTimedOut(false);
      await handleRefreshQuote();
      setErrorMsg('Quote expired — fetched a fresh quote, ready to confirm');
    } else if (result.status === 'failed' || result.errorMessage) {
      setPollingPending(false);
      setPendingTimedOut(false);
      if (result.errorMessage) {
        setErrorMsg(result.errorMessage);
        setNeedsDeposit(
          Boolean(
            result.needsDeposit ||
              isInsufficientBalanceError(result.errorMessage)
          )
        );
      }
    }
  };

  const pollPendingStatus = async (
    transactionId: string,
    signature?: string
  ) => {
    setPollingPending(true);
    setPendingTimedOut(false);
    const maxAttempts = 30; // 45s total at 1.5s intervals
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (!mountedRef.current) return;
      try {
        const res = await checkTransactionStatus(transactionId, signature);
        if (!mountedRef.current) return;
        if (res.signature) setPendingSignature(res.signature);
        if (res.explorerUrl) setPendingExplorerUrl(res.explorerUrl);
        if (res.status !== 'pending') {
          await applyExecutionResult(res);
          return;
        }
      } catch {
        // Transient network/rate-limit error during polling — keep bounded window going
      }
    }
    if (mountedRef.current) {
      setPollingPending(false);
      setPendingTimedOut(true);
    }
  };

  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    setErrorMsg(null);
    try {
      const res = await checkTransactionStatus(
        preview.transactionId,
        pendingSignature || undefined
      );
      if (res.status === 'pending') {
        if (res.signature) setPendingSignature(res.signature);
        if (res.explorerUrl) setPendingExplorerUrl(res.explorerUrl);
        setPendingTimedOut(true);
      } else {
        await applyExecutionResult(res);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to check transaction status';
      setErrorMsg(msg);
    } finally {
      if (mountedRef.current) {
        setCheckingStatus(false);
      }
    }
  };

  const handleConfirm = async () => {
    if (!hasTransaction) return;
    if (hasSafetyRisk && !riskConfirmed) return;

    setErrorMsg(null);
    setNeedsDeposit(false);
    setPendingSignature(null);
    setPendingExplorerUrl(null);
    setPendingTimedOut(false);
    setStatus('pending');
    try {
      const quoteObj =
        preview.kind === 'swap_preview' &&
        preview.quoteResponse &&
        typeof preview.quoteResponse === 'object'
          ? (preview.quoteResponse as {
              transaction?: unknown;
              requestId?: unknown;
            })
          : null;
      const prebuilt =
        quoteObj &&
        typeof quoteObj.transaction === 'string' &&
        quoteObj.transaction.length > 0 &&
        typeof quoteObj.requestId === 'string' &&
        quoteObj.requestId.length > 0
          ? {
              mode: 'jupiter_v2' as const,
              serializedTransactionBase64: quoteObj.transaction,
              requestId: quoteObj.requestId,
            }
          : undefined;
      const shouldRefreshOrder =
        preview.kind === 'swap_preview' && secondsLeft < 15;
      const result = await executeTransaction(
        preview.transactionId,
        shouldRefreshOrder ? undefined : prebuilt,
        shouldRefreshOrder ? { refresh: true } : undefined
      );
      if (result.status === 'pending') {
        if (result.signature) setPendingSignature(result.signature);
        if (result.explorerUrl) setPendingExplorerUrl(result.explorerUrl);
        setStatus('pending');
        if (result.timedOut && !result.signature) {
          setPendingTimedOut(true);
        } else {
          void pollPendingStatus(preview.transactionId, result.signature);
        }
        return;
      }
      await applyExecutionResult(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transaction failed';
      if (/expired/i.test(msg)) {
        await handleRefreshQuote();
        setErrorMsg('Quote expired — fetched a fresh quote, ready to confirm');
      } else {
        setStatus('failed');
        setErrorMsg(msg);
        setNeedsDeposit(isInsufficientBalanceError(msg));
      }
    }
  };

  return (
    <div className="mt-2 w-full max-w-sm rounded-2xl border border-border-hairline bg-bg-surface p-3.5 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-accent" />
          <span>
            {preview.kind === 'swap_preview'
              ? preview.action === 'buy'
                ? 'Swap Preview · Buy'
                : 'Swap Preview · Sell'
              : preview.transferKind === 'p2p_transfer'
              ? 'Transfer Preview'
              : 'Withdrawal Preview'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isGasless && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
              <Sparkles className="h-3 w-3" />
              Gasless swap
            </span>
          )}
          {(status === 'quoted' || isExpired) && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                isExpired
                  ? 'bg-danger-soft text-danger'
                  : 'bg-accent-soft text-accent'
              }`}
            >
              <Clock className="h-3 w-3" />
              {isExpired ? 'Expired' : `${secondsLeft}s`}
            </span>
          )}
        </div>
      </div>

      {preview.kind === 'swap_preview' ? (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-center justify-between rounded-xl bg-bg-muted/70 px-3 py-2 text-sm">
            <div>
              <div className="text-[11px] text-text-muted">You pay</div>
              <div className="font-semibold text-text-primary tabular-nums">
                {preview.inputAmountUi} {preview.inputSymbol}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-text-muted" />
            <div className="text-right">
              <div className="text-[11px] text-text-muted">Est. receive</div>
              <div className="font-semibold text-accent tabular-nums">
                {preview.expectedOutputUi} {preview.outputSymbol}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs text-text-muted tabular-nums">
            <div>Slippage: {(preview.slippageBps / 100).toFixed(2)}%</div>
            <div className="text-right">
              Impact:{' '}
              {preview.priceImpactPct !== null
                ? `${preview.priceImpactPct.toFixed(2)}%`
                : 'Low'}
            </div>
            <div className="col-span-2 truncate font-mono text-[11px]">
              Token Mint: {shortenAddress(preview.outputMint, 6)}
            </div>
          </div>

          {hasSafetyRisk && hasTransaction && status !== 'confirmed' && (
            <div className="space-y-2 rounded-xl border border-warning/30 bg-warning-soft p-3 text-xs text-warning">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    Review token checks before signing
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                    {safetyWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg-surface/80 px-2.5 py-2 text-[11px] font-medium text-text-primary">
                <input
                  type="checkbox"
                  checked={riskConfirmed}
                  onChange={(e) => setRiskConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-border-hairline accent-[var(--accent)]"
                />
                <span>I understand these checks and want to proceed</span>
              </label>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          <div className="rounded-xl bg-bg-muted/70 px-3 py-2 text-sm">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-text-muted">Amount</span>
              <span className="font-semibold text-text-primary tabular-nums">
                {preview.amountUi} {preview.symbol}
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between text-xs">
              <span className="text-text-muted">Recipient</span>
              <span className="font-medium text-text-primary">
                {preview.recipientUsername
                  ? `@${preview.recipientUsername}`
                  : preview.destinationAddress
                  ? shortenAddress(preview.destinationAddress, 6)
                  : 'Verified recipient'}
              </span>
            </div>
            {preview.destinationAddress && (
              <div className="mt-1 flex items-baseline justify-between text-[11px]">
                <span className="text-text-muted">Verified wallet</span>
                <span
                  className="font-mono text-text-primary"
                  title={preview.destinationAddress}
                >
                  {shortenAddress(preview.destinationAddress, 6)}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-0.5 text-xs text-text-muted tabular-nums">
            <div className="flex justify-between">
              <span>Est. network fee</span>
              <span>~{preview.estimatedFeeSol.toFixed(6)} SOL</span>
            </div>
            {preview.requiresAtaCreation && (
              <div className="flex justify-between text-warning">
                <span>First-time token account rent</span>
                <span>~{preview.ataRentSol.toFixed(5)} SOL</span>
              </div>
            )}
            {preview.symbol === 'SOL' && (
              <div className="flex justify-between font-medium text-text-primary">
                <span>Total SOL debit</span>
                <span>
                  {(
                    preview.totalDebitSol ??
                    Number(preview.amountUi) + preview.estimatedFeeSol
                  ).toFixed(6)}{' '}
                  SOL
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="mt-2 space-y-2 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
          <div className="flex items-start gap-1.5">
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          {(pendingExplorerUrl || pendingSignature) && status === 'failed' && (
            <a
              href={
                pendingExplorerUrl ||
                `https://solscan.io/tx/${pendingSignature}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium underline"
            >
              <span>View on Solscan</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {needsDeposit && (
            <button
              type="button"
              onClick={openDeposit}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-hover"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Deposit</span>
            </button>
          )}
        </div>
      )}

      {status === 'confirmed' ? (
        <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-accent-soft px-3 py-2 text-xs font-medium text-accent">
          <CheckCircle2 className="h-4 w-4" />
          <span>Confirmed</span>
        </div>
      ) : !hasTransaction ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={openDeposit}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={handleRefreshQuote}
            disabled={isBusy}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-hairline text-xs text-text-muted hover:bg-bg-muted hover:text-text-primary"
            title="Refresh quote"
            aria-label="Refresh quote"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      ) : status === 'pending' && pendingTimedOut ? (
        <div className="mt-3 space-y-2 rounded-xl border border-border-hairline bg-bg-muted/60 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
            <Clock className="h-3.5 w-3.5 shrink-0 text-warning" />
            <span>Unconfirmed</span>
          </div>
          {pendingSignature && (
            <div className="truncate font-mono text-[11px] text-text-muted">
              Signature: {shortenAddress(pendingSignature, 8)}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCheckStatus}
              disabled={checkingStatus}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`}
              />
              <span>{checkingStatus ? 'Checking…' : 'Check Status'}</span>
            </button>
            {(pendingExplorerUrl || pendingSignature) && (
              <a
                href={
                  pendingExplorerUrl ||
                  `https://solscan.io/tx/${pendingSignature}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-border-hairline bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-muted"
              >
                <span>View on Solscan</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      ) : isExpired ? (
        <button
          type="button"
          onClick={handleRefreshQuote}
          disabled={isBusy}
          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-hairline bg-bg-muted px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-border-hairline/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing quote…' : 'Refresh Quote'}
        </button>
      ) : (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={handleConfirm}
            disabled={
              isBusy ||
              status === 'pending' ||
              (hasSafetyRisk && !riskConfirmed)
            }
            className="min-h-[44px] flex-1 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {status === 'pending' ? 'Signing & verifying…' : 'Confirm & Sign'}
          </button>
          {status !== 'pending' && (
            <button
              type="button"
              onClick={handleRefreshQuote}
              disabled={isBusy}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-hairline text-xs text-text-muted hover:bg-bg-muted hover:text-text-primary"
              title="Refresh quote"
              aria-label="Refresh quote"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      )}

      {!onOpenDeposit && (
        <PrivateDepositSheet
          open={localDepositOpen}
          onClose={() => {
            setLocalDepositOpen(false);
            void handleRefreshQuote();
          }}
        />
      )}
    </div>
  );
}

/**
 * Minimal confirmed-only status line in chat.
 * Contains zero signatures, zero Solscan URLs, and zero raw wallet addresses.
 */
export function TxReceiptCard({ receipt }: { receipt: TransactionReceiptMetadata }) {
  const isP2P = receipt.transactionType === 'p2p_transfer';

  return (
    <div className="mt-1.5 flex items-center justify-between gap-3 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-xs tabular-nums">
      <span className="inline-flex items-center gap-1.5 font-medium text-accent">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>
          {isP2P
            ? 'Confirmed'
            : receipt.transactionType === 'buy'
            ? 'Swap Confirmed'
            : 'Sell Confirmed'}
        </span>
      </span>
      <span className="text-text-muted">
        {isP2P
          ? `${receipt.inputAmountUi} ${receipt.inputSymbol}`
          : `${receipt.inputAmountUi} ${receipt.inputSymbol} → ${receipt.outputAmountUi || ''} ${receipt.outputSymbol}`}
      </span>
    </div>
  );
}
