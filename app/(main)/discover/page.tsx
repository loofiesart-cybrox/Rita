'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Flame,
  Info,
  Microscope,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useRitaSession } from '@/hooks/useRitaSession';
import { apiFetch } from '@/lib/auth/fetch';
import {
  formatCompactUsd,
  formatPctChange,
  formatRelativeTime,
  formatUsdPrice,
  shortenAddress,
} from '@/lib/format';
import { AppShell } from '@/components/shared/AppShell';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { AssetInvestigationModal } from '@/components/tokens/AssetInvestigationModal';
import { TokenAutopsyModal } from '@/components/tokens/TokenAutopsyModal';
import { TokenCompareOverlay } from '@/components/tokens/TokenCompareOverlay';
import { TokenDashboardOverlay } from '@/components/tokens/TokenDashboardOverlay';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type {
  DiscoverAssetCard,
  DiscoverCollection,
  DiscoverRankingMode,
  DiscoverTab,
  TokenSnapshot,
} from '@/types';

const ASSET_TABS: Array<{ id: DiscoverTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'etfs', label: 'ETFs' },
  { id: 'commodities', label: 'Commodities' },
  { id: 'rwa', label: 'RWA' },
  { id: 'trending', label: 'Trending' },
];

const RANKING_MODES: Array<{
  id: DiscoverRankingMode;
  label: string;
  badge: string;
  description: string;
}> = [
  {
    id: 'trending',
    label: 'Trending',
    badge: 'Rita Vetted',
    description:
      'Curated assets passing liquidity, authority, holder distribution, or issuer credibility checks.',
  },
  {
    id: 'movers',
    label: 'Market Movers',
    badge: 'Unfiltered',
    description:
      'Unusual 24h price & volume activity. Pure market data with no quality or trust filter.',
  },
  {
    id: 'new',
    label: 'Newly Listed',
    badge: 'Unvetted',
    description:
      'Recently created Solana DEX pools ranked by recency only. Explicitly unvetted.',
  },
];

const COLLECTIONS: Array<{ id: DiscoverCollection; label: string }> = [
  { id: 'all', label: 'All Collections' },
  { id: 'emerging_crypto', label: 'Emerging Crypto' },
];

export default function DiscoverPage() {
  const { getAccessToken, onboarded } = useRitaSession();

  const [activeTab, setActiveTab] = useState<DiscoverTab>('all');
  const [rankingMode, setRankingMode] =
    useState<DiscoverRankingMode>('trending');
  const [collection, setCollection] = useState<DiscoverCollection>('all');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');

  const [items, setItems] = useState<DiscoverAssetCard[]>([]);
  const [coverageNote, setCoverageNote] = useState<string>('');
  const [loadingFeed, setLoadingFeed] = useState(true);

  const [watchlistTokens, setWatchlistTokens] = useState<TokenSnapshot[]>([]);
  const [watchlistedMints, setWatchlistedMints] = useState<string[]>([]);

  // Trade / Dashboard Overlay
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] =
    useState<TokenSnapshot | null>(null);

  // Full Autopsy Modal (Solana) + Investigation Modal (Non-Solana)
  const [autopsyMint, setAutopsyMint] = useState<string | null>(null);
  const [autopsySnapshot, setAutopsySnapshot] =
    useState<TokenSnapshot | null>(null);
  const [investigatingAsset, setInvestigatingAsset] =
    useState<DiscoverAssetCard | null>(null);

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTokenA, setCompareTokenA] = useState<TokenSnapshot | null>(
    null
  );

  const effectiveMode: DiscoverRankingMode =
    activeTab === 'trending' ? 'trending' : rankingMode;

  const loadDiscoverFeed = useCallback(async () => {
    if (!onboarded) return;
    setLoadingFeed(true);
    try {
      const qs = new URLSearchParams({
        tab: activeTab,
        mode: effectiveMode,
        collection,
      });
      if (submittedQuery) qs.set('q', submittedQuery);

      const res = await apiFetch<{
        items: DiscoverAssetCard[];
        coverageNote?: string;
      }>(`/api/discover?${qs.toString()}`, getAccessToken);
      setItems(res.items || []);
      if (res.coverageNote) setCoverageNote(res.coverageNote);
    } catch {
      setItems([]);
    } finally {
      setLoadingFeed(false);
    }
  }, [onboarded, activeTab, effectiveMode, collection, submittedQuery, getAccessToken]);

  const loadWatchlist = useCallback(async () => {
    if (!onboarded) return;
    try {
      const res = await apiFetch<{ mints: string[]; tokens: TokenSnapshot[] }>(
        '/api/tokens/watchlist',
        getAccessToken
      );
      setWatchlistedMints(res.mints);
      setWatchlistTokens(res.tokens);
    } catch {
      // Ignore
    }
  }, [onboarded, getAccessToken]);

  useEffect(() => {
    void loadDiscoverFeed();
  }, [loadDiscoverFeed]);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedQuery(query.trim());
  };

  const openAutopsyForCard = (card: DiscoverAssetCard) => {
    if (card.mint) {
      setAutopsySnapshot(card.snapshot || null);
      setAutopsyMint(card.mint);
    } else {
      setInvestigatingAsset(card);
    }
  };

  const renderStatePill = (
    label: string,
    active: boolean | null,
    tone: 'green' | 'neutral' = 'green'
  ) => {
    if (active === null) return null;
    const style = active
      ? tone === 'green'
        ? 'border-accent/30 bg-accent-soft text-accent'
        : 'border-border-hairline bg-bg-primary text-text-primary'
      : 'border-border-hairline bg-bg-muted/60 text-text-muted opacity-70';
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${style}`}
      >
        {active && <CheckCircle2 className="h-2.5 w-2.5" />}
        <span>{label}</span>
      </span>
    );
  };

  const renderWatchlistRow = (t: TokenSnapshot) => {
    const pos = (t.change24h ?? 0) >= 0;
    return (
      <div
        key={t.mint}
        onClick={() => {
          setSelectedSnapshot(t);
          setSelectedMint(t.mint);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setSelectedSnapshot(t);
            setSelectedMint(t.mint);
          }
        }}
        className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-hairline bg-bg-surface px-4 py-3 transition-colors hover:border-accent"
      >
        <div className="flex min-w-0 items-center gap-3">
          <TokenLogo logoUrl={t.logoUrl} symbol={t.symbol} size="md" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-text-primary">
                {t.name}
              </span>
              <span className="rounded bg-bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-text-muted">
                ${t.symbol}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-text-muted tabular-nums">
              <span>MCap {formatCompactUsd(t.marketCapUsd)}</span>
              <span>·</span>
              <span className="font-mono">{shortenAddress(t.mint, 4)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="text-right tabular-nums">
            <div className="text-sm font-semibold text-text-primary">
              {formatUsdPrice(t.priceUsd)}
            </div>
            <div
              className={`inline-flex items-center gap-0.5 text-xs font-medium ${
                t.change24h === null
                  ? 'text-text-muted'
                  : pos
                  ? 'text-accent'
                  : 'text-danger'
              }`}
            >
              {t.change24h !== null &&
                (pos ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                ))}
              {formatPctChange(t.change24h)}
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAutopsySnapshot(t);
              setAutopsyMint(t.mint);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-white hover:bg-accent-hover"
          >
            <Microscope className="h-3.5 w-3.5" />
            Autopsy
          </button>
        </div>
      </div>
    );
  };

  const renderDiscoverCard = (card: DiscoverAssetCard) => {
    const pos = (card.change24h ?? 0) >= 0;
    const isCrypto = card.assetClass === 'crypto';
    const isVettedTrending =
      effectiveMode === 'trending' && card.vetting.qualified;
    const canBuyOnJupiter =
      card.states.solanaDeployed &&
      card.states.jupiterTradable &&
      Boolean(card.mint) &&
      Boolean(card.snapshot);

    const riskBadgeClass =
      card.vetting.riskTier === 'Healthy'
        ? 'bg-badge-green-bg text-badge-green-text border-accent/30'
        : card.vetting.riskTier === 'Watch'
        ? 'bg-warning-soft text-warning border-warning/30'
        : 'bg-danger-soft text-danger border-danger/30';

    return (
      <div
        key={card.id}
        className="flex flex-col justify-between gap-3 rounded-2xl border border-border-hairline bg-bg-surface p-4 transition-colors hover:border-accent"
      >
        <div className="space-y-2.5">
          {/* Card Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <TokenLogo
                logoUrl={card.logoUrl}
                symbol={card.symbol}
                size="md"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-text-primary">
                    {card.name}
                  </span>
                  <span className="rounded bg-bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-text-muted">
                    {card.symbol}
                  </span>
                  <span className="rounded border border-border-hairline px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    {card.assetClass}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-text-muted tabular-nums">
                  {card.mint ? (
                    <span className="font-mono">
                      {shortenAddress(card.mint, 4)}
                    </span>
                  ) : (
                    <span>{card.vetting.issuer || card.chain || 'Multi-chain'}</span>
                  )}
                  {card.listedAt && (
                    <span className="inline-flex items-center gap-0.5 text-warning">
                      <Clock className="h-3 w-3" />
                      {formatRelativeTime(card.listedAt)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="shrink-0 text-right tabular-nums">
              <div className="text-sm font-bold text-text-primary">
                {formatUsdPrice(card.priceUsd)}
              </div>
              <div
                className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                  card.change24h === null
                    ? 'text-text-muted'
                    : pos
                    ? 'text-accent'
                    : 'text-danger'
                }`}
              >
                {card.change24h !== null &&
                  (pos ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  ))}
                {formatPctChange(card.change24h)}
              </div>
            </div>
          </div>

          {/* 5 Asset State Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {renderStatePill(
              card.states.dataAvailable ? 'Data available' : 'Data limited',
              card.states.dataAvailable,
              'neutral'
            )}
            {renderStatePill('Tokenized', card.states.tokenized, 'neutral')}
            {card.states.issuerVerified !== null &&
              renderStatePill(
                card.states.issuerVerified ? 'Issuer verified' : 'Issuer unverified',
                card.states.issuerVerified
              )}
            {renderStatePill(
              card.states.solanaDeployed ? 'Solana deployed' : 'Off-Solana',
              card.states.solanaDeployed
            )}
            {renderStatePill(
              card.states.jupiterTradable ? 'Jupiter tradable' : 'No Jupiter route',
              card.states.jupiterTradable
            )}
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-bg-primary px-3 py-2 text-[11px] tabular-nums">
            <div className="min-w-0">
              <div className="text-[10px] text-text-muted">MCap</div>
              <div className="truncate font-semibold text-text-primary">
                {formatCompactUsd(card.marketCapUsd)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-text-muted">24h Vol</div>
              <div className="truncate font-semibold text-text-primary">
                {formatCompactUsd(card.volume24hUsd)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-text-muted">
                {isCrypto ? 'Liquidity' : 'Issuer'}
              </div>
              <div className="truncate font-semibold text-text-primary">
                {isCrypto
                  ? formatCompactUsd(card.liquidityUsd)
                  : card.vetting.issuer || 'Unavailable'}
              </div>
            </div>
          </div>

          {/* Vetting / Mode Explanation */}
          {isVettedTrending && card.vetting.whyTrending ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent-soft/50 px-3 py-2 text-[11px]">
              <div className="flex items-start gap-1.5 text-text-primary">
                <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                <span>{card.vetting.whyTrending}</span>
              </div>
              {card.vetting.riskTier && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${riskBadgeClass}`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {card.vetting.riskTier}
                  {typeof card.vetting.riskScore === 'number'
                    ? ` ${card.vetting.riskScore}`
                    : ''}
                </span>
              )}
            </div>
          ) : (
            card.vetting.dataLimitation && (
              <div className="flex items-start gap-1.5 rounded-xl border border-warning/25 bg-warning-soft px-3 py-2 text-[11px] text-text-muted">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                <span>{card.vetting.dataLimitation}</span>
              </div>
            )
          )}
        </div>

        {/* Card Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-border-hairline pt-2.5">
          <CoinGeckoLink
            coinId={card.coingeckoId}
            mintAddress={card.mint || undefined}
          />
          <div className="flex items-center gap-2">
            {/* Strictly only show Buy / Trade when an executable Jupiter route on Solana exists */}
            {canBuyOnJupiter && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSnapshot(card.snapshot!);
                  setSelectedMint(card.mint);
                }}
                className="rounded-xl border border-border-hairline bg-bg-primary px-3 py-1.5 text-xs font-semibold text-text-primary hover:border-accent hover:text-accent"
              >
                Buy
              </button>
            )}
            <button
              type="button"
              onClick={() => openAutopsyForCard(card)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-accent-hover"
            >
              <Microscope className="h-3.5 w-3.5" />
              Autopsy
            </button>
          </div>
        </div>
      </div>
    );
  };

  const activeModeMeta = RANKING_MODES.find((m) => m.id === effectiveMode)!;

  return (
    <AppShell>
      <div className="flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 md:px-8">
        <div className="mx-auto max-w-5xl min-w-0 space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-text-primary">
                Rita Discover
              </h1>
              <p className="mt-0.5 text-xs text-text-muted">
                Unified CoinGecko Pro catalogue across Crypto, Stocks, ETFs, Commodities & RWA with Jupiter route verification.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const firstCrypto = items.find((i) => i.snapshot)?.snapshot || null;
                setCompareTokenA(firstCrypto);
                setCompareOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-hairline bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary hover:border-accent hover:text-accent"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-accent" />
              Compare Tokens
            </button>
          </div>

          {/* One Unified Search Experience */}
          <form onSubmit={handleSearch} className="flex min-w-0 gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!e.target.value.trim()) setSubmittedQuery('');
                }}
                placeholder="Search across Crypto, Stocks, ETFs, Commodities, RWA, or Solana CA…"
                className="min-h-[44px] w-full min-w-0 rounded-2xl border border-border-hairline bg-bg-surface py-3 pl-10 pr-4 text-base text-text-primary outline-none focus:border-accent md:text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-white hover:bg-accent-hover sm:px-5"
            >
              Search
            </button>
          </form>

          {/* Asset Class Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border-hairline pb-3">
            {ASSET_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={activeTab === tab.id}
                onClick={() =>
                  setActiveTab((prev) => (prev === tab.id ? 'all' : tab.id))
                }
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? 'bg-accent text-white'
                    : 'border border-border-hairline bg-bg-surface text-text-muted hover:text-text-primary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Three Strictly Separate Ranking Modes */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RANKING_MODES.map((m) => {
                const selected = effectiveMode === m.id;
                const disabled = activeTab === 'trending' && m.id !== 'trending';
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setRankingMode(m.id)}
                    className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'border-accent bg-accent-soft/50'
                        : 'border-border-hairline bg-bg-surface hover:border-text-muted/40'
                    } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      {m.id === 'trending' ? (
                        <ShieldCheck className="h-4 w-4 text-accent" />
                      ) : m.id === 'movers' ? (
                        <Flame className="h-4 w-4 text-warning" />
                      ) : (
                        <Clock className="h-4 w-4 text-text-muted" />
                      )}
                      <span className="text-xs font-bold text-text-primary">
                        {m.label}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        m.id === 'trending'
                          ? 'bg-badge-green-bg text-badge-green-text'
                          : m.id === 'movers'
                          ? 'bg-warning-soft text-warning'
                          : 'bg-danger-soft text-danger'
                      }`}
                    >
                      {m.badge}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-text-muted">{activeModeMeta.description}</p>
          </div>

          {/* Collections Filter Row */}
          <div className="flex flex-wrap items-center gap-1.5">
            {COLLECTIONS.map((col) => (
              <button
                key={col.id}
                type="button"
                aria-pressed={collection === col.id}
                onClick={() =>
                  setCollection((prev) => (prev === col.id ? 'all' : col.id))
                }
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                  collection === col.id
                    ? 'bg-cta-bg text-cta-fg'
                    : 'border border-border-hairline bg-bg-surface text-text-muted hover:text-text-primary'
                }`}
              >
                {col.label}
              </button>
            ))}
          </div>

          {/* Coverage Limitation Notice for Non-Crypto / RWA */}
          {coverageNote && activeTab !== 'crypto' && (
            <div className="flex items-start gap-2 rounded-xl border border-border-hairline bg-bg-surface px-3.5 py-2.5 text-[11px] text-text-muted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              <span>{coverageNote}</span>
            </div>
          )}

          {/* Watchlist */}
          {watchlistTokens.length > 0 && !submittedQuery && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
                <Bookmark className="h-3.5 w-3.5 text-accent" />
                <span>Your Watchlist</span>
              </div>
              <div className="space-y-2">
                {watchlistTokens.map(renderWatchlistRow)}
              </div>
            </section>
          )}

          {/* Discover Cards Grid */}
          <section className="space-y-3">
            {loadingFeed ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-48 animate-pulse rounded-2xl border border-border-hairline bg-bg-surface"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-border-hairline bg-bg-surface p-8 text-center text-xs text-text-muted">
                No tracked assets matched your current filter or search query.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {items.map(renderDiscoverCard)}
              </div>
            )}
          </section>
        </div>
      </div>

      <TokenDashboardOverlay
        mint={selectedMint}
        initialToken={selectedSnapshot}
        watchlistedMints={watchlistedMints}
        onWatchlistChanged={loadWatchlist}
        onClose={() => setSelectedMint(null)}
        onCompare={(tok) => {
          setCompareTokenA(tok);
          setCompareOpen(true);
        }}
      />

      <TokenAutopsyModal
        mint={autopsyMint}
        initialToken={autopsySnapshot}
        onTrade={(tok) => {
          setSelectedSnapshot(tok);
          setSelectedMint(tok.mint);
        }}
        onClose={() => setAutopsyMint(null)}
      />

      <AssetInvestigationModal
        asset={investigatingAsset}
        onClose={() => setInvestigatingAsset(null)}
      />

      <TokenCompareOverlay
        open={compareOpen}
        initialTokenA={compareTokenA}
        onClose={() => setCompareOpen(false)}
      />
    </AppShell>
  );
}
