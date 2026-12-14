'use client';

import React from 'react';
import {
  ArrowLeftRight,
  BarChart2,
  Coins,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  formatCompactUsd,
  formatPctChange,
  formatTokenAmount,
  formatUsdPrice,
} from '@/lib/format';
import { PriceChart } from '@/components/shared/PriceChart';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { TokenSafetyStrip } from '@/components/tokens/TokenSafetyStrip';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type {
  DiscussedTokenItem,
  TokenComparisonPayload,
  TokenSnapshot,
  TokenTechnicalAnalysis,
  WalletPortfolio,
} from '@/types';

function MiniAnalysisChart({
  analysis,
}: {
  analysis: TokenTechnicalAnalysis;
}) {
  const candles = analysis.candles;
  if (!candles || candles.length < 2) return null;

  const width = 340;
  const height = 110;
  const padX = 6;
  const padY = 10;

  const allValues = [
    ...candles.map((c) => c.low),
    ...candles.map((c) => c.high),
  ];
  if (analysis.supportZone) {
    allValues.push(analysis.supportZone.low, analysis.supportZone.high);
  }
  if (analysis.resistanceZone) {
    allValues.push(analysis.resistanceZone.low, analysis.resistanceZone.high);
  }

  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const range = max - min || max * 0.01 || 1;
  const yOf = (val: number) =>
    padY + (1 - (val - min) / range) * (height - padY * 2);

  const linePath = candles
    .map((c, i) => {
      const x = padX + (i / (candles.length - 1)) * (width - padX * 2);
      const y = yOf(c.close);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const supportTop = analysis.supportZone ? yOf(analysis.supportZone.high) : null;
  const supportBottom = analysis.supportZone ? yOf(analysis.supportZone.low) : null;
  const resTop = analysis.resistanceZone ? yOf(analysis.resistanceZone.high) : null;
  const resBottom = analysis.resistanceZone ? yOf(analysis.resistanceZone.low) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible rounded-xl border border-border-hairline bg-bg-primary/60"
      style={{ height }}
    >
      {resTop !== null && resBottom !== null && (
        <rect
          x={padX}
          y={resTop}
          width={width - padX * 2}
          height={Math.max(4, resBottom - resTop)}
          fill="var(--danger)"
          fillOpacity="0.1"
          rx="2"
        />
      )}
      {supportTop !== null && supportBottom !== null && (
        <rect
          x={padX}
          y={supportTop}
          width={width - padX * 2}
          height={Math.max(4, supportBottom - supportTop)}
          fill="var(--accent)"
          fillOpacity="0.12"
          rx="2"
        />
      )}
      <path
        d={linePath}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AgentAnalysisCard({
  token,
  analysis,
  onOpenToken,
  onCompare,
}: {
  token?: TokenSnapshot;
  analysis: TokenTechnicalAnalysis;
  onOpenToken: (mint: string, snap?: TokenSnapshot) => void;
  onCompare: (token: TokenSnapshot) => void;
}) {
  const biasStyle =
    analysis.bias === 'Bullish'
      ? 'bg-accent-soft text-accent'
      : analysis.bias === 'Bearish'
      ? 'bg-danger-soft text-danger'
      : 'bg-bg-muted text-text-muted';

  const snap: TokenSnapshot = token || {
    mint: analysis.mint,
    symbol: analysis.symbol,
    name: analysis.name,
    logoUrl: null,
    coingeckoId: analysis.coingeckoId ?? null,
    network: 'solana',
    decimals: null,
    priceUsd: analysis.priceUsd,
    change24h: analysis.change24h,
    change7d: analysis.change7d,
    marketCapUsd: analysis.marketCapUsd,
    volume24hUsd: analysis.volume24hUsd,
    liquidityUsd: null,
    lastUpdated: analysis.lastUpdated,
  };
  const coinId = snap.coingeckoId ?? analysis.coingeckoId ?? null;
  const isNsfw = Boolean(snap.isNsfw ?? analysis.isNsfw);
  const gtVerified = analysis.gtVerified ?? snap.gtVerified ?? null;
  const top10HoldersPct =
    analysis.top10HoldersPct ?? snap.top10HoldersPct ?? null;
  const launchpadDetails =
    analysis.launchpadDetails ?? snap.launchpadDetails ?? null;
  const isBondingCurve =
    analysis.isBondingCurve ?? snap.isBondingCurve ?? false;
  const hasTechnicals =
    analysis.ma7d !== null ||
    analysis.rsi14 !== null ||
    analysis.supportZone !== null ||
    analysis.resistanceZone !== null;
  const valuationUsd = analysis.marketCapUsd ?? analysis.fdvUsd ?? snap.fdvUsd ?? null;
  const valuationLabel = analysis.marketCapUsd !== null ? 'MCap' : 'FDV';
  const liquidityUsd = analysis.liquidityUsd ?? snap.liquidityUsd ?? null;

  return (
    <div className="mt-2.5 w-full max-w-md space-y-3 rounded-2xl border border-border-hairline bg-bg-primary p-3.5 text-left">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenToken(snap.mint, snap)}
          className="flex min-w-0 items-center gap-2 text-left hover:opacity-85"
        >
          <TokenLogo
            logoUrl={snap.logoUrl}
            symbol={analysis.symbol}
            size="sm"
            isNsfw={isNsfw}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-text-primary">
                {analysis.name}
              </span>
              <span className="text-xs font-semibold text-text-muted">
                ${analysis.symbol}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <span className="font-semibold text-text-primary">
                {formatUsdPrice(analysis.priceUsd)}
              </span>
              <span
                className={
                  (analysis.change24h ?? 0) >= 0 ? 'text-accent' : 'text-danger'
                }
              >
                {formatPctChange(analysis.change24h)}
              </span>
            </div>
          </div>
        </button>

        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${biasStyle}`}
        >
          {analysis.bias}
        </span>
      </div>

      {isNsfw && (
        <div className="rounded-xl border border-border-hairline bg-bg-muted/70 px-2.5 py-1.5 text-[11px] text-text-muted">
          Unvetted token image &amp; description hidden
        </div>
      )}

      <MiniAnalysisChart analysis={analysis} />

      {hasTechnicals ? (
        <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums sm:grid-cols-4">
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-text-muted">MA 7D</div>
            <div className="font-semibold text-text-primary">
              {formatUsdPrice(analysis.ma7d)}
            </div>
          </div>
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-text-muted">RSI 14</div>
            <div className="font-semibold text-text-primary">
              {analysis.rsi14 !== null ? analysis.rsi14 : 'Unavailable'}
            </div>
          </div>
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-accent">Support</div>
            <div className="truncate font-semibold text-text-primary">
              {analysis.supportZone
                ? `${formatUsdPrice(analysis.supportZone.low)}`
                : 'Unavailable'}
            </div>
          </div>
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-danger">Resistance</div>
            <div className="truncate font-semibold text-text-primary">
              {analysis.resistanceZone
                ? `${formatUsdPrice(analysis.resistanceZone.high)}`
                : 'Unavailable'}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums">
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-text-muted">{valuationLabel}</div>
            <div className="font-semibold text-text-primary">
              {formatCompactUsd(valuationUsd)}
            </div>
          </div>
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-text-muted">Liquidity</div>
            <div className="font-semibold text-text-primary">
              {formatCompactUsd(liquidityUsd)}
            </div>
          </div>
          <div className="rounded-lg bg-bg-surface px-2 py-1.5">
            <div className="text-text-muted">24h Vol</div>
            <div className="font-semibold text-text-primary">
              {formatCompactUsd(analysis.volume24hUsd)}
            </div>
          </div>
        </div>
      )}

      <ul className="space-y-1.5 text-xs leading-relaxed text-text-primary">
        {analysis.bullets.map((bullet, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span>{bullet}</span>
          </li>
        ))}
      </ul>

      <TokenSafetyStrip
        gtVerified={gtVerified}
        top10HoldersPct={top10HoldersPct}
        launchpadDetails={launchpadDetails}
        isBondingCurve={isBondingCurve}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-medium text-text-muted tabular-nums">
            NFA •{' '}
            {new Date(analysis.lastUpdated).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          <CoinGeckoLink coinId={coinId} mintAddress={snap.mint} />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenToken(snap.mint, snap)}
            className="min-h-[44px] rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => onCompare(snap)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border-hairline bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary hover:border-accent"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Compare
          </button>
        </div>
      </div>
    </div>
  );
}

export function AgentBalanceCard({
  balances,
  onOpenToken,
}: {
  balances: WalletPortfolio;
  onOpenToken: (mint: string) => void;
}) {
  return (
    <div className="mt-2.5 w-full max-w-sm space-y-2.5 rounded-2xl border border-border-hairline bg-bg-primary p-3.5 text-left">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted">
          <Coins className="h-3.5 w-3.5 text-accent" />
          Your Solana Portfolio
        </span>
        <span className="text-sm font-semibold text-text-primary tabular-nums">
          {formatUsdPrice(balances.totalUsdValue)}
        </span>
      </div>

      <div className="divide-y divide-border-hairline rounded-xl border border-border-hairline bg-bg-surface">
        {balances.holdings.slice(0, 6).map((h) => (
          <button
            key={h.mint}
            type="button"
            onClick={() => onOpenToken(h.mint)}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-bg-muted/50"
          >
            <div className="flex items-center gap-2">
              <TokenLogo logoUrl={h.logoUrl} symbol={h.symbol} size="xs" />
              <span className="font-semibold text-text-primary">{h.symbol}</span>
            </div>
            <div className="text-right tabular-nums">
              <div className="font-medium text-text-primary">
                {formatTokenAmount(h.uiBalance)}
              </div>
              <div className="text-[11px] text-text-muted">
                {h.valueUsd !== null ? formatUsdPrice(h.valueUsd) : 'Unavailable'}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function AgentCompareCard({
  comparison,
  onOpenToken,
  onOpenFullCompare,
}: {
  comparison: TokenComparisonPayload;
  onOpenToken: (mint: string, snap?: TokenSnapshot) => void;
  onOpenFullCompare: (tokenA: TokenSnapshot, tokenB: TokenSnapshot) => void;
}) {
  const { tokenA, tokenB, chartA, chartB } = comparison;

  return (
    <div className="mt-2.5 w-full max-w-md space-y-3 rounded-2xl border border-border-hairline bg-bg-primary p-3.5 text-left">
      <div className="grid grid-cols-2 gap-2">
        {[tokenA, tokenB].map((t) => (
          <button
            key={t.mint}
            type="button"
            onClick={() => onOpenToken(t.mint, t)}
            className="flex items-center gap-2 rounded-xl border border-border-hairline bg-bg-surface p-2 text-left hover:border-accent"
          >
            <TokenLogo
              logoUrl={t.logoUrl}
              symbol={t.symbol}
              size="sm"
              isNsfw={t.isNsfw}
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-text-primary">
                ${t.symbol}
              </div>
              <div className="text-[11px] text-text-muted tabular-nums">
                {formatUsdPrice(t.priceUsd)}
              </div>
            </div>
          </button>
        ))}
      </div>

      {chartA?.points.length && chartB?.points.length ? (
        <PriceChart
          mode="compare"
          series={[
            { label: tokenA.symbol, color: '#1F8A5B', points: chartA.points },
            { label: tokenB.symbol, color: '#2563EB', points: chartB.points },
          ]}
          height={120}
        />
      ) : null}

      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border-hairline bg-bg-surface p-2.5 text-[11px] tabular-nums">
        <div className="text-text-muted">Metric</div>
        <div className="font-semibold text-text-primary">${tokenA.symbol}</div>
        <div className="font-semibold text-text-primary">${tokenB.symbol}</div>

        <div className="text-text-muted">24h</div>
        <div className={(tokenA.change24h ?? 0) >= 0 ? 'text-accent' : 'text-danger'}>
          {formatPctChange(tokenA.change24h)}
        </div>
        <div className={(tokenB.change24h ?? 0) >= 0 ? 'text-accent' : 'text-danger'}>
          {formatPctChange(tokenB.change24h)}
        </div>

        <div className="text-text-muted">MCap</div>
        <div>{formatCompactUsd(tokenA.marketCapUsd)}</div>
        <div>{formatCompactUsd(tokenB.marketCapUsd)}</div>

        <div className="text-text-muted">24h Vol</div>
        <div>{formatCompactUsd(tokenA.volume24hUsd)}</div>
        <div>{formatCompactUsd(tokenB.volume24hUsd)}</div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <CoinGeckoLink
          coinId={tokenA.coingeckoId}
          mintAddress={tokenA.mint}
          label={tokenA.symbol}
        />
        <CoinGeckoLink
          coinId={tokenB.coingeckoId}
          mintAddress={tokenB.mint}
          label={tokenB.symbol}
        />
      </div>

      <button
        type="button"
        onClick={() => onOpenFullCompare(tokenA, tokenB)}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-border-hairline bg-bg-surface py-1.5 text-xs font-semibold text-text-primary hover:border-accent hover:text-accent"
      >
        <ArrowLeftRight className="h-3.5 w-3.5" />
        Open Full Comparison
      </button>
    </div>
  );
}

export function AgentDiscussedCard({
  items,
  onOpenToken,
}: {
  items: DiscussedTokenItem[];
  onOpenToken: (mint: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <div className="mt-2.5 w-full max-w-sm space-y-2 rounded-2xl border border-border-hairline bg-bg-primary p-3.5 text-left">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-text-muted">
        <BarChart2 className="h-3.5 w-3.5 text-accent" />
        <span>Tokens Discussed in This Chat</span>
      </div>

      <div className="divide-y divide-border-hairline rounded-xl border border-border-hairline bg-bg-surface">
        {items.map((item) => {
          const pos = (item.change24h ?? 0) >= 0;
          return (
            <div
              key={item.mint}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-bg-muted/50"
            >
              <button
                type="button"
                onClick={() => onOpenToken(item.mint)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <TokenLogo
                    logoUrl={item.logoUrl}
                    symbol={item.symbol}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <span className="font-semibold text-text-primary">
                      ${item.symbol}
                    </span>
                    <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent tabular-nums">
                      {item.mentionCount}×
                    </span>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-medium text-text-primary">
                    {formatUsdPrice(item.priceUsd)}
                  </div>
                  {item.change24h !== null && (
                    <div
                      className={`inline-flex items-center gap-0.5 text-[10px] ${
                        pos ? 'text-accent' : 'text-danger'
                      }`}
                    >
                      {pos ? (
                        <TrendingUp className="h-2.5 w-2.5" />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5" />
                      )}
                      {formatPctChange(item.change24h)}
                    </div>
                  )}
                </div>
              </button>
              <CoinGeckoLink
                coinId={item.coingeckoId}
                mintAddress={item.mint}
                compact
                className="shrink-0"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
