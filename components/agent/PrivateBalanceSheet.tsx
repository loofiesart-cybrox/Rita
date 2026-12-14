'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Coins, Lock, X } from 'lucide-react';
import { formatTokenAmount, formatUsdPrice } from '@/lib/format';
import { TokenLogo } from '@/components/shared/TokenLogo';
import type { WalletPortfolio } from '@/types';

interface PrivateBalanceSheetProps {
  open: boolean;
  loading: boolean;
  portfolio: WalletPortfolio | null;
  summaryText: string | null;
  onClose: () => void;
}

export function PrivateBalanceSheet({
  open,
  loading,
  portfolio,
  summaryText,
  onClose,
}: PrivateBalanceSheetProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Private wallet balance"
        className="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-border-hairline bg-bg-surface shadow-xl md:max-w-md md:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-border-hairline px-5 py-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              <Lock className="h-3 w-3" />
              Only visible to you
            </span>
            <h2 className="text-base font-semibold text-text-primary">
              Your Solana Portfolio
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close private balance"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-bg-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {loading ? (
            <div className="space-y-3">
              <div className="h-16 animate-pulse rounded-2xl border border-border-hairline bg-bg-primary" />
              <div className="h-14 animate-pulse rounded-2xl border border-border-hairline bg-bg-primary" />
              <div className="h-14 animate-pulse rounded-2xl border border-border-hairline bg-bg-primary" />
            </div>
          ) : !portfolio ? (
            <div className="rounded-2xl border border-border-hairline bg-bg-primary p-4 text-xs text-text-muted">
              {summaryText ||
                'Your embedded Solana wallet balance is temporarily unavailable.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-2xl border border-border-hairline bg-bg-primary px-4 py-3.5">
                <div className="flex items-center gap-2 text-xs font-medium text-text-muted">
                  <Coins className="h-4 w-4 text-accent" />
                  <span>Total Portfolio Value</span>
                </div>
                <span className="text-xl font-semibold text-text-primary tabular-nums">
                  {formatUsdPrice(portfolio.totalUsdValue)}
                </span>
              </div>

              {summaryText && (
                <p className="text-xs text-text-muted">{summaryText}</p>
              )}

              <div className="space-y-2">
                {portfolio.holdings.slice(0, 8).map((h) => (
                  <div
                    key={h.mint}
                    className="flex items-center justify-between rounded-2xl border border-border-hairline bg-bg-primary px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <TokenLogo
                        logoUrl={h.logoUrl}
                        symbol={h.symbol}
                        size="sm"
                      />
                      <div>
                        <div className="font-semibold text-text-primary">
                          {h.symbol}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          {h.name}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-medium text-text-primary">
                        {formatTokenAmount(h.uiBalance, h.decimals)} {h.symbol}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {h.valueUsd !== null
                          ? formatUsdPrice(h.valueUsd)
                          : 'Price unavailable'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] flex-1 rounded-xl border border-border-hairline bg-bg-primary px-4 py-2 text-xs font-semibold text-text-primary hover:bg-bg-muted"
            >
              Close
            </button>
            <Link
              href="/wallet"
              onClick={onClose}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <span>Open Wallet</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
