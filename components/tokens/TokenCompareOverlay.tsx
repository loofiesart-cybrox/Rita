'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import {
  formatCompactUsd,
  formatPctChange,
  formatUsdPrice,
} from '@/lib/format';
import { PriceChart } from '@/components/shared/PriceChart';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type { TokenChartData, TokenSnapshot } from '@/types';

interface TokenCompareOverlayProps {
  open: boolean;
  initialTokenA: TokenSnapshot | null;
  initialTokenB?: TokenSnapshot | null;
  onClose: () => void;
}

export function TokenCompareOverlay(props: TokenCompareOverlayProps) {
  if (!props.open) return null;
  return (
    <TokenCompareInner
      key={`${props.initialTokenA?.mint || 'none'}-${props.initialTokenB?.mint || 'none'}`}
      {...props}
    />
  );
}

function TokenCompareInner({
  initialTokenA,
  initialTokenB,
  onClose,
}: TokenCompareOverlayProps) {
  const { getAccessToken } = useRitaSession();
  const [tokenA, setTokenA] = useState<TokenSnapshot | null>(initialTokenA);
  const [tokenB, setTokenB] = useState<TokenSnapshot | null>(initialTokenB || null);
  const [chartA, setChartA] = useState<TokenChartData | null>(null);
  const [chartB, setChartB] = useState<TokenChartData | null>(null);
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TokenSnapshot[]>([]);
  const [pickingFor, setPickingFor] = useState<'A' | 'B'>('B');

  // Load default Token B (SOL or BONK) if not chosen yet
  useEffect(() => {
    if (tokenB) return;
    apiFetch<{ tokens: TokenSnapshot[] }>('/api/tokens/trending', getAccessToken)
      .then((res) => {
        const candidate = res.tokens.find((t) => t.mint !== tokenA?.mint);
        if (candidate) setTokenB(candidate);
      })
      .catch(() => {});
  }, [tokenB, tokenA?.mint, getAccessToken]);

  const loadCharts = useCallback(async () => {
    const tasks: Promise<void>[] = [];
    if (tokenA) {
      tasks.push(
        apiFetch<{ chart: TokenChartData }>(
          `/api/tokens/${encodeURIComponent(tokenA.mint)}/chart?days=${days}`,
          getAccessToken
        )
          .then((r) => setChartA(r.chart))
          .catch(() => setChartA(null))
      );
    }
    if (tokenB) {
      tasks.push(
        apiFetch<{ chart: TokenChartData }>(
          `/api/tokens/${encodeURIComponent(tokenB.mint)}/chart?days=${days}`,
          getAccessToken
        )
          .then((r) => setChartB(r.chart))
          .catch(() => setChartB(null))
      );
    }
    await Promise.all(tasks);
  }, [tokenA, tokenB, days, getAccessToken]);

  useEffect(() => {
    void loadCharts();
  }, [loadCharts]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    try {
      const res = await apiFetch<{ tokens: TokenSnapshot[] }>(
        `/api/tokens/search?q=${encodeURIComponent(query.trim())}`,
        getAccessToken
      );
      setSearchResults(res.tokens);
    } catch {
      setSearchResults([]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border-hairline bg-bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl transition-transform duration-200 md:h-full md:max-h-none md:max-w-[480px] md:rounded-none md:border-l md:border-t-0 md:pb-0">
        <div className="flex items-center justify-between border-b border-border-hairline px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              Compare Two Tokens
            </h2>
            <p className="text-xs text-text-muted">
              Side-by-side Solana metrics · Market data by CoinGecko
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
            aria-label="Close comparison"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Selector cards */}
          <div className="grid grid-cols-2 gap-3">
            {[
              { slot: 'A' as const, token: tokenA, color: '#1F8A5B' },
              { slot: 'B' as const, token: tokenB, color: '#2563EB' },
            ].map(({ slot, token, color }) => (
              <button
                key={slot}
                type="button"
                onClick={() => setPickingFor(slot)}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                  pickingFor === slot
                    ? 'border-accent bg-accent-soft/40'
                    : 'border-border-hairline bg-bg-primary hover:bg-bg-muted'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                {token ? (
                  <>
                    <TokenLogo
                      logoUrl={token.logoUrl}
                      symbol={token.symbol}
                      size="sm"
                      isNsfw={token.isNsfw}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-text-primary">
                        {token.symbol}
                      </div>
                      <div className="truncate text-xs text-text-muted">
                        {token.name}
                      </div>
                    </div>
                  </>
                ) : (
                  <span className="text-xs text-text-muted">
                    Select Token {slot}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Quick token search to swap A or B */}
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Change Token ${pickingFor} (symbol or Solana mint)…`}
                className="min-h-[44px] w-full rounded-xl border border-border-hairline bg-bg-primary py-2 pl-8 pr-3 text-base text-text-primary outline-none focus:border-accent md:text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl border border-border-hairline bg-bg-primary px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-muted"
            >
              Find
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {searchResults.slice(0, 6).map((item) => (
                <button
                  key={item.mint}
                  type="button"
                  onClick={() => {
                    if (pickingFor === 'A') setTokenA(item);
                    else setTokenB(item);
                    setSearchResults([]);
                    setQuery('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border-hairline bg-bg-primary px-2.5 py-1 text-xs font-medium text-text-primary hover:border-accent"
                >
                  <TokenLogo
                    logoUrl={item.logoUrl}
                    symbol={item.symbol}
                    size="xs"
                    isNsfw={item.isNsfw}
                  />
                  <span>{item.symbol}</span>
                </button>
              ))}
            </div>
          )}

          {/* Normalized comparison chart */}
          <div className="rounded-2xl border border-border-hairline bg-bg-primary p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-text-muted">
                Normalized Performance
              </span>
              <div className="flex gap-1 rounded-lg bg-bg-muted p-0.5">
                {(['1', '7', '30'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setDays(tf)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      days === tf
                        ? 'bg-bg-surface text-text-primary'
                        : 'text-text-muted'
                    }`}
                  >
                    {tf === '1' ? '24H' : tf === '7' ? '7D' : '30D'}
                  </button>
                ))}
              </div>
            </div>

            {tokenA && tokenB && chartA?.points.length && chartB?.points.length ? (
              <PriceChart
                mode="compare"
                series={[
                  { label: tokenA.symbol, color: '#1F8A5B', points: chartA.points },
                  { label: tokenB.symbol, color: '#2563EB', points: chartB.points },
                ]}
                height={180}
              />
            ) : (
              <div className="flex h-[180px] items-center justify-center text-xs text-text-muted">
                Select two tokens to compare performance
              </div>
            )}

            {(tokenA || tokenB) && (
              <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                <CoinGeckoLink
                  coinId={tokenA?.coingeckoId}
                  mintAddress={tokenA?.mint}
                  label={tokenA?.symbol}
                />
                <CoinGeckoLink
                  coinId={tokenB?.coingeckoId}
                  mintAddress={tokenB?.mint}
                  label={tokenB?.symbol}
                />
              </div>
            )}
          </div>

          {/* Comparison metrics table */}
          {tokenA && tokenB && (
            <div className="overflow-hidden rounded-2xl border border-border-hairline">
              <table className="w-full text-left text-xs">
                <thead className="bg-bg-muted/70 text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Metric</th>
                    <th className="px-4 py-2.5 font-semibold text-text-primary">
                      {tokenA.symbol}
                    </th>
                    <th className="px-4 py-2.5 font-semibold text-text-primary">
                      {tokenB.symbol}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline tabular-nums">
                  <tr>
                    <td className="px-4 py-2.5 text-text-muted">Price</td>
                    <td className="px-4 py-2.5 font-medium">
                      {formatUsdPrice(tokenA.priceUsd)}
                    </td>
                    <td className="px-4 py-2.5 font-medium">
                      {formatUsdPrice(tokenB.priceUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-text-muted">24h Change</td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        (tokenA.change24h ?? 0) >= 0
                          ? 'text-accent'
                          : 'text-danger'
                      }`}
                    >
                      {formatPctChange(tokenA.change24h)}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        (tokenB.change24h ?? 0) >= 0
                          ? 'text-accent'
                          : 'text-danger'
                      }`}
                    >
                      {formatPctChange(tokenB.change24h)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-text-muted">Market Cap</td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenA.marketCapUsd)}
                    </td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenB.marketCapUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-text-muted">24h Volume</td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenA.volume24hUsd)}
                    </td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenB.volume24hUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-text-muted">Liquidity</td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenA.liquidityUsd)}
                    </td>
                    <td className="px-4 py-2.5">
                      {formatCompactUsd(tokenB.liquidityUsd)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
