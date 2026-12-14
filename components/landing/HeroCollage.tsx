'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, Flame } from 'lucide-react';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import {
  DEMO_TOKENS,
  PersonAvatar,
  RitaLogoMark,
  SolanaTokenBadge,
  SparklineChart,
} from './LandingArtwork';

export function HeroCollage() {
  const sol = DEMO_TOKENS.SOL;
  const bonk = DEMO_TOKENS.BONK;

  const scrollToProduct = () => {
    const el = document.getElementById('product');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      {/* Mobile / tablet structured layout (< lg) */}
      <div className="grid gap-3 lg:hidden">
        {/* 1. Alex bubble */}
        <div className="rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.16)]">
          <div className="flex items-start gap-2.5">
            <PersonAvatar name="Alex" size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Alex
                </span>
                <span className="text-[10px] text-text-muted">9:41 AM</span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                What do you think about SOL right now?
              </p>
            </div>
          </div>
        </div>

        {/* 2. Rita AI reply + reaction + CoinGecko link */}
        <div className="rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.2)]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <RitaLogoMark className="h-7 w-7 shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-text-primary">
                    Rita
                  </span>
                  <span className="rounded-full bg-badge-green-bg px-1.5 py-0.5 text-[10px] font-semibold text-badge-green-text">
                    AI
                  </span>
                </div>
                <p className="mt-1 text-xs leading-snug text-text-muted tabular-nums">
                  SOL is trading at {sol.priceFormatted} ·{' '}
                  <span className="font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                    ↑ {sol.change24h}%
                  </span>{' '}
                  in the last 24h.
                </p>
              </div>
            </div>
            <SolanaTokenBadge symbol="SOL" size="sm" />
          </div>
          <div className="mt-2.5 rounded-xl bg-bg-primary px-2 pt-1">
            <SparklineChart
              points={sol.points}
              changePercent={sol.change24h}
              height={42}
              idSuffix="hero-mob-reply"
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-text-muted">9:41 AM</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border-hairline bg-bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-primary">
                <Flame className="h-3 w-3 text-amber-500" />
                12
              </span>
            </div>
            <CoinGeckoLink coinId="solana" />
          </div>
        </div>

        {/* 3 + 6 paired compact row on mobile */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col justify-between rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.18)]">
            <div>
              <div className="flex items-center gap-2">
                <SolanaTokenBadge symbol="SOL" size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-text-primary">SOL</p>
                  <p className="text-[10px] text-text-muted">Solana</p>
                </div>
              </div>
              <p className="mt-2.5 text-lg font-bold tracking-tight text-text-primary tabular-nums">
                {sol.priceFormatted}
              </p>
              <p className="text-[11px] font-semibold text-[#16A34A] dark:text-[#4ADE80] tabular-nums">
                ↑ {sol.change24h}% (24h)
              </p>
              <div className="mt-1.5">
                <SparklineChart
                  points={sol.points}
                  changePercent={sol.change24h}
                  height={32}
                  idSuffix="hero-mob-sol"
                />
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-border-hairline pt-2">
              <button
                type="button"
                onClick={scrollToProduct}
                className="text-[11px] font-semibold text-text-primary hover:text-accent"
              >
                Details →
              </button>
              <CoinGeckoLink coinId="solana" compact />
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3">
            <div className="rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.18)]">
              <div className="flex items-start justify-between gap-1">
                <div>
                  <p className="text-[10px] font-medium text-text-muted">
                    You sent
                  </p>
                  <p className="text-base font-bold text-text-primary tabular-nums">
                    5 SOL
                  </p>
                </div>
                <SolanaTokenBadge symbol="SOL" size="sm" />
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] text-text-muted">
                <span>to Maya</span>
                <span>9:42 AM</span>
              </div>
              <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-badge-green-bg px-2 py-0.5 text-[10px] font-semibold text-badge-green-text">
                Completed
                <CheckCircle2 className="h-3 w-3" />
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-2xl border border-border-hairline bg-bg-surface px-3 py-2.5 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.16)]">
              <div className="flex -space-x-1.5">
                <PersonAvatar
                  name="Alex"
                  size="xs"
                  className="ring-2 ring-bg-surface"
                />
                <PersonAvatar
                  name="Maya"
                  size="xs"
                  className="ring-2 ring-bg-surface"
                />
                <PersonAvatar
                  name="Jordan"
                  size="xs"
                  className="ring-2 ring-bg-surface"
                />
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-badge-green-bg text-[9px] font-bold text-badge-green-text ring-2 ring-bg-surface">
                  +3
                </span>
              </div>
              <div className="min-w-0">
                <p className="truncate text-[10px] text-text-muted">
                  Discussing in
                </p>
                <p className="truncate text-[11px] font-semibold text-text-primary">
                  Crypto Crew
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Maya green tint bubble */}
        <div className="rounded-2xl border border-bubble-mint-border bg-bubble-mint-bg p-3.5 shadow-[0_12px_30px_-14px_rgba(22,163,74,0.16)]">
          <div className="flex items-start gap-2.5">
            <PersonAvatar name="Maya" size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Maya
                </span>
                <span className="text-[10px] text-text-muted">9:42 AM</span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-bubble-mint-text">
                Nice analysis Rita! What about BONK vs SOL?
              </p>
            </div>
          </div>
        </div>

        {/* 5. Rita AI comparison card */}
        <div className="rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-2">
            <RitaLogoMark className="h-7 w-7 shrink-0" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-text-primary">
                  Rita
                </span>
                <span className="rounded-full bg-badge-green-bg px-1.5 py-0.5 text-[10px] font-semibold text-badge-green-text">
                  AI
                </span>
              </div>
              <p className="text-[11px] text-text-muted">Quick comparison</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-x-2 border-t border-border-hairline pt-2.5 text-[11px] tabular-nums">
            <span className="text-text-muted" />
            <span className="flex items-center gap-1 font-semibold text-text-primary">
              <SolanaTokenBadge symbol="SOL" size="sm" />
              SOL
            </span>
            <span className="flex items-center gap-1 font-semibold text-text-primary">
              <SolanaTokenBadge symbol="BONK" size="sm" />
              BONK
            </span>

            <span className="mt-2 text-text-muted">Price</span>
            <span className="mt-2 font-semibold text-text-primary">
              {sol.priceFormatted}
            </span>
            <span className="mt-2 font-semibold text-text-primary">
              {bonk.priceFormatted}
            </span>

            <span className="mt-1.5 text-text-muted">24h</span>
            <span className="mt-1.5 font-semibold text-[#16A34A] dark:text-[#4ADE80]">
              ↑ {sol.change24h}%
            </span>
            <span className="mt-1.5 font-semibold text-[#16A34A] dark:text-[#4ADE80]">
              ↑ {bonk.change24h}%
            </span>

            <span className="mt-1.5 text-text-muted">Market Cap</span>
            <span className="mt-1.5 font-medium text-text-primary">
              {sol.marketCapFormatted}
            </span>
            <span className="mt-1.5 font-medium text-text-primary">
              {bonk.marketCapFormatted}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-2.5">
            <div className="flex items-center gap-1.5">
              <CoinGeckoLink coinId="solana" label="SOL" />
              <CoinGeckoLink coinId="bonk" label="BONK" />
            </div>
            <button
              type="button"
              onClick={scrollToProduct}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:text-accent-hover"
            >
              <span>See chat flow</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop balanced structured collage (lg+) */}
      <div className="relative hidden grid-cols-12 items-start gap-3.5 lg:grid">
        {/* Left conversation track (7 cols) */}
        <div className="col-span-7 space-y-3">
          {/* 1. Alex prompt */}
          <div className="animate-rita-float rounded-2xl border border-border-hairline bg-bg-surface p-3.5 shadow-[0_14px_38px_-14px_rgba(0,0,0,0.16)]">
            <div className="flex items-start gap-2.5">
              <PersonAvatar name="Alex" size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text-primary">
                    Alex
                  </span>
                  <span className="text-[10px] text-text-muted">9:41 AM</span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                  What do you think about SOL right now?
                </p>
              </div>
            </div>
          </div>

          {/* 2. Rita AI SOL analysis reply */}
          <div className="animate-rita-float-delayed ml-3 rounded-2xl border border-border-hairline bg-bg-surface p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.2)]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <RitaLogoMark className="h-7 w-7 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-text-primary">
                      Rita
                    </span>
                    <span className="rounded-full bg-badge-green-bg px-1.5 py-0.5 text-[10px] font-semibold text-badge-green-text">
                      AI
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-snug text-text-muted tabular-nums">
                    SOL is trading at {sol.priceFormatted} ·{' '}
                    <span className="font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                      ↑ {sol.change24h}%
                    </span>{' '}
                    in the last 24h.
                  </p>
                </div>
              </div>
              <SolanaTokenBadge symbol="SOL" size="sm" />
            </div>

            <div className="mt-2.5 rounded-xl bg-bg-primary px-2 pt-1">
              <SparklineChart
                points={sol.points}
                changePercent={sol.change24h}
                height={42}
                idSuffix="hero-desk-reply"
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-text-muted">9:41 AM</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-border-hairline bg-bg-primary px-2 py-0.5 text-[10px] font-semibold text-text-primary">
                  <Flame className="h-3 w-3 text-amber-500" />
                  12
                </span>
              </div>
              <CoinGeckoLink coinId="solana" />
            </div>
          </div>

          {/* 4. Maya green tint follow-up */}
          <div className="animate-rita-float rounded-2xl border border-bubble-mint-border bg-bubble-mint-bg p-3.5 shadow-[0_14px_34px_-14px_rgba(22,163,74,0.16)]">
            <div className="flex items-start gap-2.5">
              <PersonAvatar name="Maya" size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text-primary">
                    Maya
                  </span>
                  <span className="text-[10px] text-text-muted">9:42 AM</span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-bubble-mint-text">
                  Nice analysis Rita! What about BONK vs SOL?
                </p>
              </div>
            </div>
          </div>

          {/* 5. Rita AI comparison card */}
          <div className="animate-rita-float-delayed ml-3 rounded-2xl border border-border-hairline bg-bg-surface p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RitaLogoMark className="h-7 w-7 shrink-0" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-text-primary">
                      Rita
                    </span>
                    <span className="rounded-full bg-badge-green-bg px-1.5 py-0.5 text-[10px] font-semibold text-badge-green-text">
                      AI
                    </span>
                  </div>
                  <p className="text-[11px] text-text-muted">
                    Quick comparison
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={scrollToProduct}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-accent hover:text-accent-hover"
              >
                <span>In chat</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-x-2 border-t border-border-hairline pt-2.5 text-[11px] tabular-nums">
              <span className="text-text-muted" />
              <span className="flex items-center gap-1 font-semibold text-text-primary">
                <SolanaTokenBadge symbol="SOL" size="sm" />
                SOL
              </span>
              <span className="flex items-center gap-1 font-semibold text-text-primary">
                <SolanaTokenBadge symbol="BONK" size="sm" />
                BONK
              </span>

              <span className="mt-2 text-text-muted">Price</span>
              <span className="mt-2 font-semibold text-text-primary">
                {sol.priceFormatted}
              </span>
              <span className="mt-2 font-semibold text-text-primary">
                {bonk.priceFormatted}
              </span>

              <span className="mt-1.5 text-text-muted">24h</span>
              <span className="mt-1.5 font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                ↑ {sol.change24h}%
              </span>
              <span className="mt-1.5 font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                ↑ {bonk.change24h}%
              </span>

              <span className="mt-1.5 text-text-muted">Market Cap</span>
              <span className="mt-1.5 font-medium text-text-primary">
                {sol.marketCapFormatted}
              </span>
              <span className="mt-1.5 font-medium text-text-primary">
                {bonk.marketCapFormatted}
              </span>
            </div>

            <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-border-hairline pt-2.5">
              <CoinGeckoLink coinId="solana" label="SOL" />
              <CoinGeckoLink coinId="bonk" label="BONK" />
            </div>
          </div>
        </div>

        {/* Right card track (5 cols, subtly staggered vertically) */}
        <div className="col-span-5 mt-5 space-y-3.5">
          {/* 3. Floating SOL token card */}
          <div className="animate-rita-float rounded-2xl border border-border-hairline bg-bg-surface p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.2)]">
            <div className="flex items-center gap-2">
              <SolanaTokenBadge symbol="SOL" />
              <div>
                <p className="text-xs font-bold text-text-primary">SOL</p>
                <p className="text-[10px] text-text-muted">Solana</p>
              </div>
            </div>

            <p className="mt-3 text-xl font-bold tracking-tight text-text-primary tabular-nums">
              {sol.priceFormatted}
            </p>
            <p className="text-[11px] font-semibold text-[#16A34A] dark:text-[#4ADE80] tabular-nums">
              ↑ {sol.change24h}% (24h)
            </p>

            <div className="mt-2">
              <SparklineChart
                points={sol.points}
                changePercent={sol.change24h}
                height={38}
                idSuffix="hero-desk-sol"
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-hairline pt-2.5">
              <button
                type="button"
                onClick={scrollToProduct}
                className="cursor-pointer text-xs font-semibold text-text-primary hover:text-accent"
              >
                View in chat →
              </button>
              <CoinGeckoLink coinId="solana" compact />
            </div>
          </div>

          {/* 6. Transfer receipt card */}
          <div className="animate-rita-float-delayed rounded-2xl border border-border-hairline bg-bg-surface p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.2)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium text-text-muted">
                  You sent
                </p>
                <p className="mt-0.5 text-xl font-bold tracking-tight text-text-primary tabular-nums">
                  5 SOL
                </p>
              </div>
              <SolanaTokenBadge symbol="SOL" />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-text-muted">
              <span>to Maya</span>
              <span className="text-[10px] text-text-muted">9:42 AM</span>
            </div>
            <div className="mt-3 border-t border-border-hairline pt-2.5 text-center">
              <span className="inline-flex items-center gap-1 rounded-full bg-badge-green-bg px-2.5 py-0.5 text-[11px] font-semibold text-badge-green-text">
                Completed
                <CheckCircle2 className="h-3.5 w-3.5" />
              </span>
            </div>
          </div>

          {/* 7. Stacked avatar pill */}
          <div className="animate-rita-float flex items-center gap-2.5 rounded-2xl border border-border-hairline bg-bg-surface px-3.5 py-3 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.18)]">
            <div className="flex -space-x-2">
              <PersonAvatar
                name="Alex"
                size="xs"
                className="ring-2 ring-bg-surface"
              />
              <PersonAvatar
                name="Maya"
                size="xs"
                className="ring-2 ring-bg-surface"
              />
              <PersonAvatar
                name="Jordan"
                size="xs"
                className="ring-2 ring-bg-surface"
              />
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-badge-green-bg text-[10px] font-bold text-badge-green-text ring-2 ring-bg-surface">
                +3
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-text-muted">Discussing in</p>
              <p className="truncate text-xs font-semibold text-text-primary">
                Crypto Crew
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
