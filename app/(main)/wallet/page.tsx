'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import {
  formatTokenAmount,
  formatUsdPrice,
  shortenAddress,
} from '@/lib/format';
import { sanitizeExplorerUrl } from '@/lib/security/sanitize';
import { AppShell } from '@/components/shared/AppShell';
import { CopyButton } from '@/components/shared/CopyButton';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { useToast } from '@/components/shared/ToastProvider';
import { TokenCompareOverlay } from '@/components/tokens/TokenCompareOverlay';
import { TokenDashboardOverlay } from '@/components/tokens/TokenDashboardOverlay';
import { TxPreviewCard } from '@/components/transactions/TransactionCards';
import { PrivateDepositSheet } from '@/components/wallet/PrivateDepositSheet';
import type {
  TokenSnapshot,
  TransferPreviewMetadata,
  WalletPortfolio,
  WalletTransactionItem,
} from '@/types';

export default function WalletPage() {
  const { getAccessToken, onboarded, wallet } = useRitaSession();
  const { toast } = useToast();

  const [portfolio, setPortfolio] = useState<WalletPortfolio | null>(null);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [depositOpen, setDepositOpen] = useState(false);

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawMint, setWithdrawMint] = useState(NATIVE_SOL_MINT);
  const [withdrawDest, setWithdrawDest] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [preparingWithdraw, setPreparingWithdraw] = useState(false);
  const [withdrawPreview, setWithdrawPreview] =
    useState<TransferPreviewMetadata | null>(null);

  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTokenA, setCompareTokenA] = useState<TokenSnapshot | null>(null);

  const loadWallet = useCallback(async () => {
    if (!onboarded) return;
    try {
      const [walletRes, txRes] = await Promise.all([
        apiFetch<{ portfolio: WalletPortfolio }>('/api/wallet', getAccessToken),
        apiFetch<{ transactions: WalletTransactionItem[] }>(
          '/api/wallet/transactions',
          getAccessToken
        ),
      ]);
      setPortfolio(walletRes.portfolio);
      setTransactions(txRes.transactions);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load wallet');
    } finally {
      setLoading(false);
    }
  }, [onboarded, getAccessToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadWallet();
    });
    return () => {
      active = false;
    };
  }, [loadWallet]);

  const handlePrepareWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreparingWithdraw(true);
    setWithdrawPreview(null);
    try {
      const res = await apiFetch<{ preview: TransferPreviewMetadata }>(
        '/api/transactions/prepare',
        getAccessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'withdrawal',
            mintAddress: withdrawMint,
            amount: Number(withdrawAmount),
            destinationAddress: withdrawDest.trim(),
          }),
        }
      );
      setWithdrawPreview(res.preview);
    } catch (err) {
      toast({
        variant: 'error',
        title: 'Withdrawal preview failed',
        description: err instanceof Error ? err.message : 'Check address and balance',
      });
    } finally {
      setPreparingWithdraw(false);
    }
  };

  const selectedHolding = portfolio?.holdings.find((h) => h.mint === withdrawMint);
  const isWalletEmpty =
    portfolio !== null &&
    portfolio.solBalance === 0 &&
    portfolio.holdings.every((h) => h.uiBalance === 0);

  return (
    <AppShell>
      <div className="flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 md:px-8">
        <div className="mx-auto max-w-3xl min-w-0 space-y-6">
          {/* Header & Balance Card */}
          <section className="rounded-3xl border border-border-hairline bg-bg-surface p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-text-muted">
                    Solana Mainnet Portfolio
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      void loadWallet();
                    }}
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-text-muted hover:bg-bg-muted hover:text-text-primary"
                    title="Refresh balances"
                    aria-label="Refresh balances"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
                <div className="mt-2 text-3xl font-semibold tracking-tight text-text-primary tabular-nums">
                  {portfolio ? (
                    formatUsdPrice(portfolio.totalUsdValue)
                  ) : loading ? (
                    <div className="h-9 w-36 animate-pulse rounded-xl bg-bg-muted" />
                  ) : (
                    'Price unavailable'
                  )}
                </div>
                {portfolio?.hasUnpricedTokens && (
                  <p className="mt-1 text-[11px] text-text-muted">
                    Some minor tokens have unavailable USD pricing and are excluded from total.
                  </p>
                )}
              </div>

              {wallet?.public_address && (
                <div className="flex items-center gap-2 rounded-xl border border-border-hairline bg-bg-primary px-3 py-1.5">
                  <span className="font-mono text-xs text-text-muted">
                    {shortenAddress(wallet.public_address, 6)}
                  </span>
                  <CopyButton value={wallet.public_address} />
                </div>
              )}
            </div>

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setDepositOpen(true)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                <ArrowDownToLine className="h-4 w-4" />
                Deposit
              </button>
              <button
                type="button"
                onClick={() => {
                  setWithdrawPreview(null);
                  setWithdrawOpen(true);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl border border-border-hairline bg-bg-primary px-4 py-3 text-sm font-semibold text-text-primary transition-colors hover:bg-bg-muted"
              >
                <ArrowUpFromLine className="h-4 w-4" />
                Withdraw
              </button>
            </div>

            <div className="mt-4 flex items-center justify-end border-t border-border-hairline pt-3">
              <Link
                href="/profile#security"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted transition-colors hover:text-accent"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Self-custody &amp; Export Private Key</span>
              </Link>
            </div>
          </section>

          {isWalletEmpty && (
            <section className="rounded-2xl border border-border-hairline bg-bg-surface p-5">
              <h2 className="text-sm font-semibold text-text-primary">
                Fund your Rita wallet to start swapping &amp; sending
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                Send SOL (for network fees &amp; swaps) or USDC on Solana Mainnet to
                your embedded address.
              </p>
              <button
                type="button"
                onClick={() => setDepositOpen(true)}
                className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent-soft px-4 py-2 text-xs font-semibold text-accent hover:bg-accent hover:text-white"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                Deposit SOL or USDC
              </button>
            </section>
          )}

          {errorMsg && (
            <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger">
              {errorMsg}
            </div>
          )}

          {/* Holdings */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Holdings
            </h2>
            <div className="divide-y divide-border-hairline overflow-hidden rounded-2xl border border-border-hairline bg-bg-surface">
              {!portfolio ? (
                loading ? (
                  <div className="space-y-2 p-4">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-12 animate-pulse rounded-xl bg-bg-muted/60"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-text-muted">
                    No holdings data available
                  </div>
                )
              ) : (
                portfolio.holdings.map((h) => (
                  <button
                    key={h.mint}
                    type="button"
                    onClick={() => setSelectedMint(h.mint)}
                    className="flex min-h-[56px] w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-bg-muted/60"
                  >
                    <div className="flex items-center gap-3">
                      <TokenLogo
                        logoUrl={h.logoUrl}
                        symbol={h.symbol}
                        size="md"
                      />
                      <div>
                        <div className="text-sm font-semibold text-text-primary">
                          {h.name}
                        </div>
                        <div className="text-xs text-text-muted tabular-nums">
                          {formatTokenAmount(h.uiBalance)} {h.symbol}
                        </div>
                      </div>
                    </div>

                    <div className="text-right tabular-nums">
                      <div className="text-sm font-semibold text-text-primary">
                        {h.valueUsd !== null
                          ? formatUsdPrice(h.valueUsd)
                          : 'Price unavailable'}
                      </div>
                      <div className="text-xs text-text-muted">
                        {h.priceUsd !== null
                          ? `${formatUsdPrice(h.priceUsd)} / ${h.symbol}`
                          : 'Price unavailable'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Private Transaction History (full on-chain proof stays strictly in Wallet) */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Transaction History
            </h2>
            <div className="divide-y divide-border-hairline overflow-hidden rounded-2xl border border-border-hairline bg-bg-surface">
              {transactions.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">
                  No swaps or transfers yet.
                </div>
              ) : (
                transactions.map((tx) => {
                  const title =
                    tx.direction === 'received'
                      ? `Received ${tx.amount_in} ${tx.inputSymbol}${
                          tx.counterpartyUsername
                            ? ` from @${tx.counterpartyUsername}`
                            : ''
                        }`
                      : tx.direction === 'sent'
                      ? `Sent ${tx.amount_in} ${tx.inputSymbol}${
                          tx.counterpartyUsername
                            ? ` to @${tx.counterpartyUsername}`
                            : ''
                        }`
                      : tx.direction === 'withdrawal'
                      ? `Withdrew ${tx.amount_in} ${tx.inputSymbol}`
                      : `${tx.direction === 'buy' ? 'Bought' : 'Sold'} ${
                          tx.amount_in
                        } ${tx.inputSymbol} → ~${tx.amount_out ?? ''} ${
                          tx.outputSymbol
                        }`;

                  return (
                    <div
                      key={tx.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-text-primary tabular-nums">
                          {title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-text-muted tabular-nums">
                          <span>{new Date(tx.created_at).toLocaleString()}</span>
                          {tx.networkFeeSol !== null && (
                            <span>· Fee ~{tx.networkFeeSol.toFixed(5)} SOL</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                            tx.status === 'confirmed'
                              ? 'bg-accent-soft text-accent'
                              : tx.status === 'failed' ||
                                tx.status === 'rejected' ||
                                tx.status === 'expired'
                              ? 'bg-danger-soft text-danger'
                              : 'bg-bg-muted text-text-muted'
                          }`}
                        >
                          {tx.status}
                        </span>
                        {sanitizeExplorerUrl(tx.explorerUrl) && (
                          <a
                            href={sanitizeExplorerUrl(tx.explorerUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[36px] items-center gap-1 text-[11px] font-medium text-text-muted hover:text-accent"
                          >
                            <span>Verify on-chain</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Private Deposit Sheet */}
      <PrivateDepositSheet
        open={depositOpen}
        onClose={() => {
          setDepositOpen(false);
          void loadWallet();
        }}
      />

      {/* Withdraw Modal */}
      {withdrawOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
            onClick={() => setWithdrawOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-border-hairline bg-bg-surface p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-text-primary">
                Withdraw to External Solana Address
              </h2>
              <button
                type="button"
                onClick={() => setWithdrawOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted"
                aria-label="Close withdraw modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handlePrepareWithdraw} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-text-muted">
                  Asset
                </label>
                <select
                  value={withdrawMint}
                  onChange={(e) => {
                    setWithdrawMint(e.target.value);
                    setWithdrawPreview(null);
                  }}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary outline-none focus:border-accent md:text-sm"
                >
                  {(portfolio?.holdings || []).map((h) => (
                    <option key={h.mint} value={h.mint}>
                      {h.symbol} — {formatTokenAmount(h.uiBalance)} available
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-muted">
                  Destination Solana Address
                </label>
                <input
                  type="text"
                  value={withdrawDest}
                  onChange={(e) => setWithdrawDest(e.target.value)}
                  placeholder="Solana base58 address…"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 font-mono text-base text-text-primary outline-none focus:border-accent md:text-xs"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-text-muted">
                    Amount
                  </label>
                  {selectedHolding && (
                    <button
                      type="button"
                      onClick={() => {
                        const max = selectedHolding.isNativeSol
                          ? Math.max(0, selectedHolding.uiBalance - 0.002)
                          : selectedHolding.uiBalance;
                        setWithdrawAmount(String(Number(max.toFixed(6))));
                      }}
                      className="min-h-[36px] px-2 text-xs font-semibold text-accent hover:underline"
                    >
                      Max
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  min="0.000001"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary px-3 py-2 text-base text-text-primary tabular-nums outline-none focus:border-accent md:text-sm"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={preparingWithdraw}
                className="min-h-[44px] w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
              >
                {preparingWithdraw ? 'Validating…' : 'Review Withdrawal'}
              </button>
            </form>

            {withdrawPreview && (
              <div className="mt-3">
                <TxPreviewCard
                  preview={withdrawPreview}
                  onConfirmed={() => {
                    setWithdrawOpen(false);
                    loadWallet();
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <TokenDashboardOverlay
        mint={selectedMint}
        onClose={() => setSelectedMint(null)}
        onCompare={(tok) => {
          setCompareTokenA(tok);
          setCompareOpen(true);
        }}
      />

      <TokenCompareOverlay
        open={compareOpen}
        initialTokenA={compareTokenA}
        onClose={() => setCompareOpen(false)}
      />
    </AppShell>
  );
}
