'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Microscope,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import {
  formatCompactUsd,
  formatPctChange,
  formatUsdPrice,
} from '@/lib/format';
import { PriceChart } from '@/components/shared/PriceChart';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { TokenSafetyStrip } from '@/components/tokens/TokenSafetyStrip';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type { MarketChartPoint, TokenChartData, TokenSnapshot } from '@/types';

interface ChatTokenCardProps {
  token: TokenSnapshot;
  onTrade: (token: TokenSnapshot) => void;
  onOpenAutopsy: (mint: string, snapshot?: TokenSnapshot) => void;
  isOwnMessage?: boolean;
}

export function ChatTokenCard({
  token,
  onTrade,
  onOpenAutopsy,
  isOwnMessage = false,
}: ChatTokenCardProps) {
  const { getAccessToken } = useRitaSession();
  const [points, setPoints] = useState<MarketChartPoint[] | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ chart: TokenChartData }>(
      `/api/tokens/${encodeURIComponent(token.mint)}/chart?days=1`,
      getAccessToken
    )
      .then((res) => {
        if (active) setPoints(res.chart?.points || []);
      })
      .catch(() => {
        if (active) setPoints([]);
      });
    return () => {
      active = false;
    };
  }, [token.mint, getAccessToken]);

  const change = token.change24h ?? 0;
  const positive = change >= 0;

  return (
    <div
      className={`mt-2 w-full min-w-[260px] max-w-[340px] rounded-2xl border p-3 text-left transition-colors ${
        isOwnMessage
          ? 'border-white/20 bg-bg-primary/95 text-text-primary shadow-sm'
          : 'border-border-hairline bg-bg-primary text-text-primary'
      }`}
    >
      {/* Header: Logo, Symbol, Price, 24h Change */}
      <div className="flex items-start justify-between gap-2.5">
        <button
          type="button"
          onClick={() => onTrade(token)}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <TokenLogo
            logoUrl={token.logoUrl}
            symbol={token.symbol}
            size="sm"
            isNsfw={token.isNsfw}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-text-primary">
                ${token.symbol}
              </span>
              <span className="rounded bg-bg-muted px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
                SOL
              </span>
            </div>
            <div className="truncate text-xs text-text-muted">{token.name}</div>
          </div>
        </button>

        <div className="shrink-0 text-right tabular-nums">
          <div className="text-sm font-bold text-text-primary">
            {formatUsdPrice(token.priceUsd)}
          </div>
          <div
            className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
              positive ? 'text-accent' : 'text-danger'
            }`}
          >
            {positive ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            {formatPctChange(token.change24h)}
          </div>
        </div>
      </div>

      {/* Normal 24h Chart */}
      <div className="mt-2.5">
        {points === null ? (
          <div className="h-[72px] w-full animate-pulse rounded-xl bg-bg-muted/60" />
        ) : points.length >= 2 ? (
          <PriceChart
            mode="single"
            points={points}
            positive={positive}
            height={78}
          />
        ) : (
          <div className="flex h-[56px] items-center justify-center rounded-xl border border-dashed border-border-hairline text-[11px] text-text-muted">
            24h chart unavailable
          </div>
        )}
      </div>

      {/* Basic Market Stats */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-bg-surface/70 px-2.5 py-1.5 text-[11px] tabular-nums">
        <div>
          <div className="text-[10px] text-text-muted">MCap</div>
          <div className="font-semibold text-text-primary">
            {formatCompactUsd(token.marketCapUsd ?? token.fdvUsd)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-text-muted">24h Vol</div>
          <div className="font-semibold text-text-primary">
            {formatCompactUsd(token.volume24hUsd)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-text-muted">Liquidity</div>
          <div className="font-semibold text-text-primary">
            {formatCompactUsd(token.liquidityUsd)}
          </div>
        </div>
      </div>

      {(token.gtVerified !== undefined ||
        token.top10HoldersPct !== undefined ||
        token.isBondingCurve) && (
        <TokenSafetyStrip
          gtVerified={token.gtVerified}
          top10HoldersPct={token.top10HoldersPct}
          launchpadDetails={token.launchpadDetails}
          isBondingCurve={token.isBondingCurve}
          className="mt-2"
        />
      )}

      {/* Action Row: In-chat Buy/Trade + Bright Prominent Autopsy Button */}
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onTrade(token)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border-hairline bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-accent hover:text-accent"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Buy / Trade
        </button>
        <button
          type="button"
          onClick={() => onOpenAutopsy(token.mint, token)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-3 py-2 text-xs font-bold text-slate-950 shadow-sm shadow-emerald-500/25 transition-all hover:brightness-110 active:scale-[0.98]"
        >
          <Microscope className="h-3.5 w-3.5" />
          Autopsy
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-border-hairline/70 pt-1.5 text-[10px] text-text-muted">
        <span>24h Market Snapshot</span>
        <CoinGeckoLink
          coinId={token.coingeckoId}
          mintAddress={token.mint}
        />
      </div>
    </div>
  );
}
