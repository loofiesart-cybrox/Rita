'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Bookmark,
  Send,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { isInsufficientBalanceError } from '@/hooks/useExecuteSolanaTx';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import { NATIVE_SOL_MINT, USDC_MINT } from '@/lib/constants/tokens';
import {
  formatCompactUsd,
  formatPctChange,
  formatUsdPrice,
  shortenAddress,
} from '@/lib/format';
import { CopyButton } from '@/components/shared/CopyButton';
import { PriceChart } from '@/components/shared/PriceChart';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { useToast } from '@/components/shared/ToastProvider';
import { TokenSafetyStrip } from '@/components/tokens/TokenSafetyStrip';
import { TxPreviewCard } from '@/components/transactions/TransactionCards';
import { PrivateDepositSheet } from '@/components/wallet/PrivateDepositSheet';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type {
  SwapPreviewMetadata,
  TokenChartData,
  TokenSnapshot,
  TransferPreviewMetadata,
  WalletPortfolio,
} from '@/types';

interface TokenDashboardOverlayProps {
  mint: string | null;
  initialToken?: TokenSnapshot | null;
  conversationId?: string | null;
  watchlistedMints?: string[];
  onWatchlistChanged?: () => void;
  onClose: () => void;
  onCompare: (token: TokenSnapshot) => void;
  onShareToChat?: (token: TokenSnapshot) => void;
}

export function TokenDashboardOverlay(props: TokenDashboardOverlayProps) {
  if (!props.mint) return null;
  return <TokenDashboardInner key={props.mint} {...props} mint={props.mint} />;
}

function TokenDashboardInner({
  mint,
  initialToken,
  conversationId,
  watchlistedMints = [],
  onWatchlistChanged,
  onClose,
  onCompare,
  onShareToChat,
}: Omit<TokenDashboardOverlayProps, 'mint'> & { mint: string }) {
  const { getAccessToken } = useRitaSession();
  const { toast } = useToast();

  const [token, setToken] = useState<TokenSnapshot | null>(initialToken || null);
  const [chart, setChart] = useState<TokenChartData | null>(null);
  const [days, setDays] = useState<'1' | '7' | '30'>('1');
  const [loading, setLoading] = useState(true);
  const [tradeMode, setTradeMode] = useState<'buy' | 'sell' | null>(null);
  const [payWith, setPayWith] = useState<'sol' | 'usdc'>(() =>
    mint === NATIVE_SOL_MINT ? 'usdc' : 'sol'
  );
  const [amountInput, setAmountInput] = useState('10');
  const [sellPct, setSellPct] = useState<number>(50);
  const [preparing, setPreparing] = useState(false);
  const [preview, setPreview] = useState<
    SwapPreviewMetadata | TransferPreviewMetadata | null
  >(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [tradeNeedsDeposit, setTradeNeedsDeposit] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [portfolio, setPortfolio] = useState<WalletPortfolio | null>(null);

  const isWatchlisted = token ? watchlistedMints.includes(token.mint) : false;

  const loadPortfolio = useCallback(async () => {
    try {
      const res = await apiFetch<{ portfolio: WalletPortfolio }>(
        '/api/wallet',
        getAccessToken
      );
      setPortfolio(res.portfolio);
    } catch {
      // Non-fatal balance hint
    }
  }, [getAccessToken]);

  const fetchToken = useCallback(async () => {
    try {
      const res = await apiFetch<{ token: TokenSnapshot }>(
        `/api/tokens/${encodeURIComponent(mint)}`,
        getAccessToken
      );
      setToken(res.token);
    } catch {
      // Keep last known snapshot
    }
  }, [mint, getAccessToken]);

  const fetchChart = useCallback(async () => {
    try {
      const res = await apiFetch<{ chart: TokenChartData }>(
        `/api/tokens/${encodeURIComponent(mint)}/chart?days=${days}`,
        getAccessToken
      );
      setChart(res.chart);
    } catch {
      setChart(null);
    }
  }, [mint, days, getAccessToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => Promise.all([fetchToken(), fetchChart()]))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchToken, fetchChart]);

  // Vercel-safe polled live updates every 10s while drawer is open & tab visible
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchToken();
      }
    }, 10_000);
    return () => clearInterval(interval);
  }, [fetchToken]);

  const handleToggleWatchlist = async () => {
    if (!token) return;
    try {
      if (isWatchlisted) {
        await apiFetch(
          `/api/tokens/watchlist?mint=${encodeURIComponent(token.mint)}`,
          getAccessToken,
          { method: 'DELETE' }
        );
        toast({ title: `Removed ${token.symbol} from watchlist` });
      } else {
        await apiFetch('/api/tokens/watchlist', getAccessToken, {
          method: 'POST',
          body: JSON.stringify({ mint: token.mint }),
        });
        toast({ title: `Saved ${token.symbol} to watchlist`, variant: 'success' });
      }
      onWatchlistChanged?.();
    } catch (err) {
      toast({
        variant: 'error',
        title: err instanceof Error ? err.message : 'Watchlist update failed',
      });
    }
  };

  useEffect(() => {
    if (tradeMode !== 'buy' && tradeMode !== 'sell') return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadPortfolio();
    });
    return () => {
      active = false;
    };
  }, [tradeMode, loadPortfolio]);

  const effectivePayWith: 'sol' | 'usdc' =
    mint === NATIVE_SOL_MINT
      ? 'usdc'
      : mint === USDC_MINT
      ? 'sol'
      : payWith;

  const handlePrepareTrade = async (mode: 'buy' | 'sell') => {
    if (!token) return;
    setPreparing(true);
    setPreview(null);
    setTradeError(null);
    setTradeNeedsDeposit(false);
    try {
      const payload =
        mode === 'buy'
          ? {
              action: 'buy',
              conversationId: conversationId || null,
              mintAddress: token.mint,
              amount: Number(amountInput),
              amountUnit: 'usd',
              inputMint:
                effectivePayWith === 'usdc' ? USDC_MINT : NATIVE_SOL_MINT,
            }
          : {
              action: 'sell',
              conversationId: conversationId || null,
              mintAddress: token.mint,
              percentage: sellPct,
            };

      const res = await apiFetch<{
        preview: SwapPreviewMetadata | TransferPreviewMetadata;
      }>('/api/transactions/prepare', getAccessToken, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setPreview(res.preview);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to prepare swap';
      setTradeError(msg);
      setTradeNeedsDeposit(isInsufficientBalanceError(msg));
      toast({
        variant: 'error',
        title: 'Quote unavailable',
        description: msg,
      });
    } finally {
      setPreparing(false);
    }
  };

  const solBalance =
    portfolio?.holdings.find((h) => h.mint === NATIVE_SOL_MINT)?.uiBalance ??
    null;
  const usdcBalance =
    portfolio?.holdings.find((h) => h.mint === USDC_MINT)?.uiBalance ?? null;
  const requestedUsd = Number(amountInput) || 0;
  const isBuyBalanceInsufficient =
    portfolio !== null &&
    (portfolio.totalUsdValue === 0 ||
      (effectivePayWith === 'usdc'
        ? (usdcBalance ?? 0) < requestedUsd
        : (solBalance ?? 0) <= 0.01));

  const changePositive = (token?.change24h ?? 0) >= 0;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-end md:items-stretch">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/25 backdrop-blur-[1px] transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Bottom sheet (max 85dvh) on mobile, right-side contextual panel on desktop */}
      <aside className="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border-hairline bg-bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl transition-transform duration-200 md:h-full md:max-h-none md:max-w-[440px] md:rounded-none md:border-l md:border-t-0 md:pb-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border-hairline px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <TokenLogo
              logoUrl={token?.logoUrl}
              symbol={token?.symbol || '?'}
              size="md"
              isNsfw={token?.isNsfw}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-base font-semibold text-text-primary">
                  {token?.name || 'Loading token…'}
                </h2>
                <span className="rounded-md bg-bg-muted px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                  Solana
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-text-muted">
                <span className="font-semibold text-text-primary">
                  {token?.symbol || '—'}
                </span>
                <span>·</span>
                <span className="font-mono">{shortenAddress(mint, 5)}</span>
                <CopyButton value={mint} />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {token && (
              <button
                type="button"
                onClick={handleToggleWatchlist}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                  isWatchlisted
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-muted hover:bg-bg-muted hover:text-text-primary'
                }`}
                aria-label="Toggle watchlist"
                title={isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'}
              >
                <Bookmark className="h-4 w-4" fill={isWatchlisted ? 'currentColor' : 'none'} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
              aria-label="Close token dashboard"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Price Banner */}
          <div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-semibold tracking-tight text-text-primary tabular-nums">
                {token?.priceUsd !== null && token?.priceUsd !== undefined
                  ? formatUsdPrice(token.priceUsd)
                  : loading
                  ? '—'
                  : 'Price unavailable'}
              </span>
              {token?.change24h !== null && token?.change24h !== undefined && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                    changePositive
                      ? 'bg-accent-soft text-accent'
                      : 'bg-danger-soft text-danger'
                  }`}
                >
                  {changePositive ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {formatPctChange(token.change24h)} (24h)
                </span>
              )}
            </div>
            {token?.lastUpdated && (
              <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                Market data by CoinGecko · Updated{' '}
                {new Date(token.lastUpdated).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </p>
            )}
            {token?.isNsfw && (
              <div className="mt-2 rounded-xl border border-border-hairline bg-bg-muted/70 px-3 py-2 text-[11px] text-text-muted">
                Unvetted token image &amp; description hidden
              </div>
            )}
          </div>

          {/* Chart & Timeframe */}
          <div className="rounded-2xl border border-border-hairline bg-bg-primary p-3.5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted">Price History</span>
              <div className="flex gap-1 rounded-lg bg-bg-muted p-0.5">
                {(['1', '7', '30'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setDays(tf)}
                    className={`min-h-[36px] rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      days === tf
                        ? 'bg-bg-surface text-text-primary shadow-xs'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    {tf === '1' ? '24H' : tf === '7' ? '7D' : '30D'}
                  </button>
                ))}
              </div>
            </div>

            {loading && !chart ? (
              <div className="h-[170px] w-full animate-pulse rounded-xl bg-bg-muted/70" />
            ) : (
              <PriceChart
                mode="single"
                points={chart?.points || []}
                positive={changePositive}
                height={170}
              />
            )}

            <div className="mt-2 flex justify-end">
              <CoinGeckoLink
                coinId={token?.coingeckoId}
                mintAddress={token?.mint ?? mint}
              />
            </div>
          </div>

          {/* Market Metrics */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-border-hairline bg-bg-primary p-3">
              <div className="text-[11px] text-text-muted">
                {token?.marketCapUsd === null && token?.fdvUsd != null
                  ? 'FDV'
                  : 'Market Cap'}
              </div>
              <div className="mt-1 text-sm font-semibold text-text-primary tabular-nums">
                {formatCompactUsd(token?.marketCapUsd ?? token?.fdvUsd)}
              </div>
            </div>
            <div className="rounded-xl border border-border-hairline bg-bg-primary p-3">
              <div className="text-[11px] text-text-muted">24h Volume</div>
              <div className="mt-1 text-sm font-semibold text-text-primary tabular-nums">
                {formatCompactUsd(token?.volume24hUsd)}
              </div>
            </div>
            <div className="rounded-xl border border-border-hairline bg-bg-primary p-3">
              <div className="text-[11px] text-text-muted">Liquidity</div>
              <div className="mt-1 text-sm font-semibold text-text-primary tabular-nums">
                {formatCompactUsd(token?.liquidityUsd)}
              </div>
            </div>
          </div>

          {token && (
            <TokenSafetyStrip
              gtVerified={token.gtVerified}
              top10HoldersPct={token.top10HoldersPct}
              launchpadDetails={token.launchpadDetails}
              isBondingCurve={token.isBondingCurve}
            />
          )}

          {/* Direct Actions */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setTradeMode(tradeMode === 'buy' ? null : 'buy');
                setPreview(null);
                setTradeError(null);
                setTradeNeedsDeposit(false);
              }}
              className={`min-h-[44px] rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                tradeMode === 'buy'
                  ? 'bg-accent text-white'
                  : 'bg-accent-soft text-accent hover:bg-accent hover:text-white'
              }`}
            >
              Buy
            </button>
            <button
              type="button"
              onClick={() => {
                setTradeMode(tradeMode === 'sell' ? null : 'sell');
                setPreview(null);
                setTradeError(null);
                setTradeNeedsDeposit(false);
              }}
              className={`min-h-[44px] rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                tradeMode === 'sell'
                  ? 'bg-text-primary text-bg-surface'
                  : 'border border-border-hairline bg-bg-primary text-text-primary hover:bg-bg-muted'
              }`}
            >
              Sell
            </button>
            <button
              type="button"
              disabled={!token}
              onClick={() => token && onCompare(token)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-hairline bg-bg-primary px-3 py-2.5 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-muted disabled:opacity-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Compare
            </button>
          </div>

          {onShareToChat && token && (
            <button
              type="button"
              onClick={() => onShareToChat(token)}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-hairline px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:bg-bg-muted hover:text-text-primary"
            >
              <Send className="h-3.5 w-3.5" />
              Share ${token.symbol} into conversation
            </button>
          )}

          {/* Inline Buy / Sell Flow */}
          {tradeMode === 'buy' && token && (
            <div className="space-y-3 rounded-2xl border border-border-hairline bg-bg-primary p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Buy {token.symbol} (USD)
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-bg-muted p-0.5">
                  <button
                    type="button"
                    disabled={mint === NATIVE_SOL_MINT}
                    onClick={() => {
                      setPayWith('sol');
                      setPreview(null);
                      setTradeError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      effectivePayWith === 'sol'
                        ? 'bg-bg-surface text-text-primary shadow-xs'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    SOL{solBalance !== null ? ` (${solBalance.toFixed(3)})` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={mint === USDC_MINT}
                    onClick={() => {
                      setPayWith('usdc');
                      setPreview(null);
                      setTradeError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      effectivePayWith === 'usdc'
                        ? 'bg-bg-surface text-text-primary shadow-xs'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    USDC{usdcBalance !== null ? ` ($${usdcBalance.toFixed(2)})` : ''}
                  </button>
                </div>
              </div>
              <div className="flex gap-1.5">
                {['5', '10', '25', '50'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(preset)}
                    className={`min-h-[40px] flex-1 rounded-lg py-1.5 text-xs font-medium tabular-nums ${
                      amountInput === preset
                        ? 'bg-accent text-white'
                        : 'border border-border-hairline bg-bg-surface text-text-primary'
                    }`}
                  >
                    ${preset}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full rounded-xl border border-border-hairline bg-bg-surface px-3 py-2 text-base text-text-primary tabular-nums outline-none focus:border-accent md:text-sm"
                  placeholder="Amount in USD"
                />
                <button
                  type="button"
                  onClick={() => handlePrepareTrade('buy')}
                  disabled={preparing}
                  className="min-h-[44px] shrink-0 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {preparing ? 'Quoting…' : 'Get Quote'}
                </button>
              </div>
              {tradeError && (
                <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
                  {tradeError}
                </div>
              )}
              {(isBuyBalanceInsufficient || tradeNeedsDeposit) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border-hairline bg-bg-surface px-3 py-2 text-xs">
                  <span className="text-text-muted">Need funds?</span>
                  <button
                    type="button"
                    onClick={() => setDepositOpen(true)}
                    className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>Deposit</span>
                  </button>
                </div>
              )}
              {preview && (
                <TxPreviewCard
                  key={preview.transactionId}
                  preview={preview}
                  conversationId={conversationId}
                  onConfirmed={() => {
                    setPreview(null);
                    void loadPortfolio();
                  }}
                  onOpenDeposit={() => setDepositOpen(true)}
                />
              )}
            </div>
          )}

          {tradeMode === 'sell' && token && (
            <div className="space-y-3 rounded-2xl border border-border-hairline bg-bg-primary p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">
                  Sell {token.symbol}
                </span>
                <span className="text-[11px] text-text-muted">
                  {mint === USDC_MINT ? 'Swaps to SOL' : 'Swaps to USDC'}
                </span>
              </div>
              <div className="flex gap-1.5">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setSellPct(pct)}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-medium tabular-nums ${
                      sellPct === pct
                        ? 'bg-accent text-white'
                        : 'border border-border-hairline bg-bg-surface text-text-primary'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handlePrepareTrade('sell')}
                disabled={preparing}
                className="w-full rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
              >
                {preparing ? 'Quoting…' : `Preview Sell ${sellPct}%`}
              </button>
              {tradeError && (
                <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
                  {tradeError}
                </div>
              )}
              {(isBuyBalanceInsufficient || tradeNeedsDeposit) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border-hairline bg-bg-surface px-3 py-2 text-xs">
                  <span className="text-text-muted">Need funds?</span>
                  <button
                    type="button"
                    onClick={() => setDepositOpen(true)}
                    className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>Deposit</span>
                  </button>
                </div>
              )}
              {preview && (
                <TxPreviewCard
                  key={preview.transactionId}
                  preview={preview}
                  conversationId={conversationId}
                  onConfirmed={() => {
                    setPreview(null);
                    void loadPortfolio();
                  }}
                  onOpenDeposit={() => setDepositOpen(true)}
                />
              )}
            </div>
          )}
        </div>
      </aside>
      <PrivateDepositSheet
        open={depositOpen}
        onClose={() => {
          setDepositOpen(false);
          void loadPortfolio();
        }}
      />
    </div>
  );
}
