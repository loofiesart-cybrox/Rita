'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  BellOff,
  ChevronDown,
  ChevronRight,
  Droplets,
  Info,
  Microscope,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  X,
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
import { CopyButton } from '@/components/shared/CopyButton';
import { PriceChart } from '@/components/shared/PriceChart';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type {
  EvidenceMeta,
  HolderChartPoint,
  LiveStreamUpdate,
  RiskTier,
  TokenAutopsyReport,
  TokenChartData,
  TokenSnapshot,
  TokenTradeItem,
} from '@/types';

type AutopsyTab =
  | 'overview'
  | 'autopsy'
  | 'holders'
  | 'liquidity'
  | 'security'
  | 'activity';

interface TokenAutopsyModalProps {
  mint: string | null;
  initialToken?: TokenSnapshot | null;
  isTracked?: boolean;
  onToggleTrack?: (token: TokenSnapshot, report?: TokenAutopsyReport | null) => void;
  onTrade?: (token: TokenSnapshot) => void;
  onClose: () => void;
}

function EvidenceBadge({
  evidence,
  compact = false,
}: {
  evidence: EvidenceMeta;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  const badgeStyle =
    evidence.classification === 'verified_fact'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
      : evidence.classification === 'inferred_pattern'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
      : 'border-slate-600/50 bg-slate-800/70 text-slate-400';

  const label =
    evidence.classification === 'verified_fact'
      ? 'Verified fact'
      : evidence.classification === 'inferred_pattern'
      ? 'Inferred pattern'
      : 'Unavailable';

  return (
    <div className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setExpanded((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-90 ${badgeStyle}`}
        title={`${evidence.source} · ${evidence.confidence} confidence · ${new Date(
          evidence.retrievedAt
        ).toLocaleTimeString()}`}
      >
        <span>{label}</span>
        {!compact && (
          <span className="text-[9px] opacity-70">
            · {evidence.confidence}
          </span>
        )}
        <Info className="h-2.5 w-2.5 opacity-70" />
      </button>
      {expanded && (
        <div className="mt-1.5 rounded-lg border border-[#242C35] bg-[#0B0E11] px-2.5 py-1.5 text-[10px] text-slate-300">
          <div>
            <span className="text-slate-500">Source:</span> {evidence.source}
          </div>
          <div>
            <span className="text-slate-500">Retrieved:</span>{' '}
            {new Date(evidence.retrievedAt).toLocaleString()}
          </div>
          <div>
            <span className="text-slate-500">Confidence:</span>{' '}
            {evidence.confidence}
          </div>
          {evidence.limitations && (
            <div className="mt-0.5 text-slate-400">
              <span className="text-slate-500">Note:</span>{' '}
              {evidence.limitations}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RiskChip({ tier, score }: { tier: RiskTier; score: number }) {
  const styles =
    tier === 'Healthy'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : tier === 'Watch'
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-rose-500/40 bg-rose-500/15 text-rose-300';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${styles}`}
    >
      {tier === 'Healthy' ? (
        <ShieldCheck className="h-3.5 w-3.5" />
      ) : (
        <ShieldAlert className="h-3.5 w-3.5" />
      )}
      <span>{tier}</span>
      <span className="opacity-80">{score}/100</span>
    </span>
  );
}

function CollapsibleSection({
  title,
  subtitle,
  defaultOpen = false,
  badge,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-[#1F262E] bg-[#11161C]">
      <div className="flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-[#161C24]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
          aria-expanded={open}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">{title}</div>
            {subtitle && (
              <div className="mt-0.5 text-[11px] text-slate-400">
                {subtitle}
              </div>
            )}
          </div>
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      {open && (
        <div className="border-t border-[#1F262E] px-4 py-3">{children}</div>
      )}
    </div>
  );
}

function HoldersSparkline({ points }: { points: HolderChartPoint[] }) {
  if (points.length < 2) return null;
  const width = 460;
  const height = 100;
  const pad = 8;
  const counts = points.map((p) => p.count);
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  const range = max - min || 1;

  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (p.count - min) / range) * (height - pad * 2);
    return { x, y, p };
  });

  const path = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const area = `${path} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;

  return (
    <div className="space-y-1.5">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[100px] w-full">
        <defs>
          <linearGradient id="holdersGrad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#holdersGrad)" />
        <path
          d={path}
          fill="none"
          stroke="#10B981"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex justify-between text-[10px] text-slate-400 tabular-nums">
        <span>Start: {points[0].count.toLocaleString()}</span>
        <span>Latest: {points[points.length - 1].count.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function TokenAutopsyModal(props: TokenAutopsyModalProps) {
  if (!props.mint) return null;
  return <TokenAutopsyInner key={props.mint} {...props} mint={props.mint} />;
}

function TokenAutopsyInner({
  mint,
  initialToken,
  isTracked = false,
  onToggleTrack,
  onTrade,
  onClose,
}: Omit<TokenAutopsyModalProps, 'mint'> & { mint: string }) {
  const { getAccessToken } = useRitaSession();
  const [report, setReport] = useState<TokenAutopsyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AutopsyTab>('overview');
  const [chartDays, setChartDays] = useState<'1' | '7' | '30'>('1');
  const [extendedChart, setExtendedChart] = useState<TokenChartData | null>(null);
  const [streamSource, setStreamSource] = useState<string>('Connecting…');
  const [livePrice, setLivePrice] = useState<number | null>(
    initialToken?.priceUsd ?? null
  );
  const [liveChange24h, setLiveChange24h] = useState<number | null>(
    initialToken?.change24h ?? null
  );
  const [liveVolume24h, setLiveVolume24h] = useState<number | null>(
    initialToken?.volume24hUsd ?? null
  );
  const [liveLiquidity, setLiveLiquidity] = useState<number | null>(
    initialToken?.liquidityUsd ?? null
  );
  const [liveTrades, setLiveTrades] = useState<TokenTradeItem[]>([]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Escape key closes immediately without confirmation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Intercept mobile/WebView hardware Back button so it closes the modal instead of leaving /chats
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let closedByPopstate = false;
    window.history.pushState({ ritaAutopsyModal: true }, '');

    const handlePopState = () => {
      closedByPopstate = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (
        !closedByPopstate &&
        (window.history.state as { ritaAutopsyModal?: boolean } | null)
          ?.ritaAutopsyModal
      ) {
        window.history.back();
      }
    };
  }, []);

  const loadAutopsy = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ report: TokenAutopsyReport }>(
        `/api/tokens/${encodeURIComponent(mint)}/autopsy`,
        getAccessToken
      );
      setReport(res.report);
      setLivePrice(res.report.snapshot.priceUsd);
      setLiveChange24h(res.report.snapshot.change24h);
      setLiveVolume24h(res.report.snapshot.volume24hUsd);
      setLiveLiquidity(res.report.snapshot.liquidityUsd);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load Autopsy dossier'
      );
    } finally {
      setLoading(false);
    }
  }, [mint, getAccessToken]);

  useEffect(() => {
    void loadAutopsy();
  }, [loadAutopsy]);

  // Fetch 7d / 30d chart on demand when user switches timeframe
  useEffect(() => {
    if (chartDays === '1') {
      setExtendedChart(null);
      return;
    }
    let active = true;
    apiFetch<{ chart: TokenChartData }>(
      `/api/tokens/${encodeURIComponent(mint)}/chart?days=${chartDays}`,
      getAccessToken
    )
      .then((res) => {
        if (active) setExtendedChart(res.chart);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mint, chartDays, getAccessToken]);

  // Live CoinGecko Pro WebSocket-backed SSE stream while modal is open
  useEffect(() => {
    if (!report) return;
    const controller = new AbortController();
    let active = true;

    const connect = async () => {
      try {
        const token = await getAccessToken();
        if (!token || !active) return;

        const params = new URLSearchParams();
        const pool =
          report.snapshot.topPoolAddress ||
          report.liquidityAndFlow.pools.value?.[0]?.address;
        if (pool) params.set('pool', pool);
        if (report.snapshot.coingeckoId) {
          params.set('cgId', report.snapshot.coingeckoId);
        }

        const res = await fetch(
          `/api/tokens/${encodeURIComponent(mint)}/stream?${params.toString()}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }
        );
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(6)) as LiveStreamUpdate;
              setStreamSource(evt.source);
              if (evt.data.priceUsd !== undefined && evt.data.priceUsd !== null) {
                setLivePrice(evt.data.priceUsd);
              }
              if (evt.data.change24h !== undefined && evt.data.change24h !== null) {
                setLiveChange24h(evt.data.change24h);
              }
              if (evt.data.volume24hUsd !== undefined && evt.data.volume24hUsd !== null) {
                setLiveVolume24h(evt.data.volume24hUsd);
              }
              if (evt.data.liquidityUsd !== undefined && evt.data.liquidityUsd !== null) {
                setLiveLiquidity(evt.data.liquidityUsd);
              }
              if (evt.data.trade) {
                setLiveTrades((prev) => [evt.data.trade!, ...prev].slice(0, 15));
              }
            } catch {
              // ignore malformed SSE frame
            }
          }
        }
      } catch {
        if (active) setStreamSource('CoinGecko REST Cache');
      }
    };

    void connect();

    return () => {
      active = false;
      controller.abort();
    };
  }, [mint, report, getAccessToken]);

  const snap = report?.snapshot || initialToken || null;
  const chartPoints = useMemo(() => {
    if (chartDays !== '1' && extendedChart?.points) {
      return extendedChart.points;
    }
    return report?.overview.chart24h || [];
  }, [chartDays, extendedChart, report]);

  const mergedTrades = useMemo(() => {
    const restTrades = report?.activity.recentTrades.value || [];
    const seen = new Set<string>();
    const combined: TokenTradeItem[] = [];
    for (const t of [...liveTrades, ...restTrades]) {
      const key = t.txHash || `${t.timestamp}-${t.volumeUsd}-${t.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(t);
    }
    return combined.slice(0, 20);
  }, [liveTrades, report]);

  const tabs: Array<{ id: AutopsyTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <TrendingUp className="h-3.5 w-3.5" /> },
    { id: 'autopsy', label: 'Autopsy', icon: <Microscope className="h-3.5 w-3.5" /> },
    { id: 'holders', label: 'Holders', icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'liquidity', label: 'Liquidity', icon: <Droplets className="h-3.5 w-3.5" /> },
    { id: 'security', label: 'Security', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
    { id: 'activity', label: 'Activity', icon: <Activity className="h-3.5 w-3.5" /> },
  ];

  const positive = (liveChange24h ?? 0) >= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Rita Intelligence Token Autopsy"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#232B35] bg-[#0B0E11] text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Dossier Header */}
        <div className="shrink-0 border-b border-[#1F262E] bg-[#0F1318] px-4 py-3.5 sm:px-6">
          <div className="flex flex-nowrap items-start justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <TokenLogo
                logoUrl={snap?.logoUrl}
                symbol={snap?.symbol || mint.slice(0, 4)}
                size="md"
                isNsfw={snap?.isNsfw}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-base font-bold text-white sm:text-lg">
                    {snap?.name || 'Solana Token'}
                  </h2>
                  <span className="rounded-md bg-[#1B222B] px-1.5 py-0.5 text-xs font-semibold text-emerald-300">
                    ${snap?.symbol || mint.slice(0, 4)}
                  </span>
                  <span className="rounded-md border border-[#26303C] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    Solana
                  </span>
                  {report && (
                    <RiskChip
                      tier={report.risk.tier}
                      score={report.risk.score}
                    />
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300">
                    {shortenAddress(mint, 6)}
                    <CopyButton value={mint} label="Copy CA" />
                  </span>
                  <CoinGeckoLink
                    coinId={snap?.coingeckoId}
                    mintAddress={mint}
                  />
                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                    <Radio
                      className={`h-3 w-3 ${
                        streamSource.includes('WS')
                          ? 'animate-pulse text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    />
                    {streamSource}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="text-right tabular-nums">
                <div className="text-base font-bold text-white sm:text-lg">
                  {formatUsdPrice(livePrice)}
                </div>
                <div
                  className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                    positive ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {positive ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {formatPctChange(liveChange24h)} (24h)
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="ml-1 inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#3B4756] bg-[#1E2631] px-2.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:border-slate-400 hover:bg-[#2A3544]"
                aria-label="Close Autopsy modal"
              >
                <X className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Close</span>
              </button>
            </div>
          </div>

          {/* Action Bar + Tabs */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1C222B] pt-3">
            <div className="flex flex-wrap items-center gap-1">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400 hover:bg-[#181E26] hover:text-slate-200'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {snap && onToggleTrack && (
                <button
                  type="button"
                  onClick={() => onToggleTrack(snap, report)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    isTracked
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#252E38] bg-[#141920] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {isTracked ? (
                    <>
                      <Bell className="h-3.5 w-3.5" />
                      <span>Tracked</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="h-3.5 w-3.5" />
                      <span>Track in Chat</span>
                    </>
                  )}
                </button>
              )}

              {snap && onTrade && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onTrade(snap);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Buy / Trade</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable Dossier Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="h-24 animate-pulse rounded-xl bg-[#13181F]" />
              <div className="h-44 animate-pulse rounded-xl bg-[#13181F]" />
              <div className="h-28 animate-pulse rounded-xl bg-[#13181F]" />
            </div>
          ) : error || !report ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-center">
              <p className="text-sm font-semibold text-rose-200">
                {error || 'Token dossier unavailable'}
              </p>
              <button
                type="button"
                onClick={loadAutopsy}
                className="mt-3 rounded-lg bg-[#1A212B] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#232C39]"
              >
                Retry Research
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* 1. OVERVIEW TAB */}
              {activeTab === 'overview' && (
                <>
                  {/* Key Market Metrics */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">Market Cap</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                        {formatCompactUsd(snap?.marketCapUsd ?? snap?.fdvUsd)}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={{
                            classification:
                              snap?.marketCapUsd || snap?.fdvUsd
                                ? 'verified_fact'
                                : 'unavailable',
                            source: 'CoinGecko Pro',
                            retrievedAt: report.generatedAt,
                            confidence: 'high',
                          }}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">24h Volume</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                        {formatCompactUsd(liveVolume24h)}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.liquidityAndFlow.volume24hUsd.evidence}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">DEX Liquidity</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                        {formatCompactUsd(liveLiquidity)}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.liquidityAndFlow.totalLiquidityUsd.evidence}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">Holders</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                        {report.overview.holdersCount.value !== null
                          ? report.overview.holdersCount.value.toLocaleString()
                          : 'Unavailable'}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.overview.holdersCount.evidence}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Chart */}
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        Price Action
                      </span>
                      <div className="flex gap-1">
                        {(['1', '7', '30'] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setChartDays(d)}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              chartDays === d
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {d === '1' ? '24H' : d === '7' ? '7D' : '30D'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {chartPoints.length >= 2 ? (
                      <PriceChart
                        mode="single"
                        points={chartPoints}
                        positive={positive}
                        height={155}
                      />
                    ) : (
                      <div className="flex h-32 items-center justify-center text-xs text-slate-500">
                        Historical price series unavailable for this mint.
                      </div>
                    )}
                  </div>

                  {/* Launchpad / Bonding Curve Status */}
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-200">
                          Launchpad & Bonding Curve Status
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {report.overview.launchpadStatus.value ? (
                            report.overview.launchpadStatus.value.completed ? (
                              'Graduated from launchpad bonding curve to open DEX liquidity.'
                            ) : (
                              `Active bonding curve (${Math.round(
                                report.overview.launchpadStatus.value
                                  .graduationPercentage ?? 0
                              )}% bonded).`
                            )
                          ) : (
                            'Standard SPL token (no active launchpad bonding curve metadata).'
                          )}
                        </div>
                      </div>
                      <EvidenceBadge
                        evidence={report.overview.launchpadStatus.evidence}
                      />
                    </div>
                  </div>

                  {/* Collapsible Token Description */}
                  <CollapsibleSection
                    title="Token Profile & Metadata"
                    subtitle="CoinGecko description and dossier provenance"
                    defaultOpen={false}
                  >
                    <div className="space-y-2 text-xs text-slate-300">
                      <p className="leading-relaxed">
                        {report.overview.description.value ||
                          'No project description returned by CoinGecko.'}
                      </p>
                      <EvidenceBadge
                        evidence={report.overview.description.evidence}
                      />
                    </div>
                  </CollapsibleSection>
                </>
              )}

              {/* 2. AUTOPSY TIMELINE TAB */}
              {activeTab === 'autopsy' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Token Autopsy Timeline
                      </h3>
                      <p className="text-xs text-slate-400">
                        Chronological reconstruction of launch, liquidity, holder, and authority signals.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {report.autopsyTimeline.map((ev) => {
                      const dotColor =
                        ev.severity === 'positive'
                          ? 'bg-emerald-400'
                          : ev.severity === 'warning'
                          ? 'bg-amber-400'
                          : ev.severity === 'critical'
                          ? 'bg-rose-400'
                          : 'bg-sky-400';

                      return (
                        <div
                          key={ev.id}
                          className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <span
                                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`}
                              />
                              <div>
                                <div className="text-xs font-semibold text-white">
                                  {ev.title}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                                  {ev.description}
                                </p>
                              </div>
                            </div>
                            {ev.timestamp && (
                              <span className="shrink-0 font-mono text-[10px] text-slate-500">
                                {formatRelativeTime(ev.timestamp)}
                              </span>
                            )}
                          </div>
                          <div className="mt-2 pl-4">
                            <EvidenceBadge evidence={ev.evidence} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. HOLDERS & OWNERSHIP TAB */}
              {activeTab === 'holders' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Top 10 Concentration
                      </div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-white">
                        {report.holders.top10Pct.value !== null
                          ? `${report.holders.top10Pct.value.toFixed(1)}%`
                          : 'Unavailable'}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.holders.top10Pct.evidence}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Total Holders
                      </div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-white">
                        {report.holders.totalHolders.value !== null
                          ? report.holders.totalHolders.value.toLocaleString()
                          : 'Unavailable'}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.holders.totalHolders.evidence}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Developer Holdings
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-300">
                        {report.holders.developerHoldingsPct.value !== null
                          ? `${report.holders.developerHoldingsPct.value.toFixed(1)}%`
                          : 'Unavailable'}
                      </div>
                      <div className="mt-1">
                        <EvidenceBadge
                          compact
                          evidence={report.holders.developerHoldingsPct.evidence}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Holders Chart */}
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        7d Holder Count Trend
                      </span>
                      <EvidenceBadge
                        compact
                        evidence={report.holders.holdersChart.evidence}
                      />
                    </div>
                    {report.holders.holdersChart.value &&
                    report.holders.holdersChart.value.length >= 2 ? (
                      <HoldersSparkline
                        points={report.holders.holdersChart.value}
                      />
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-500">
                        Historical holder chart unavailable for this token.
                      </div>
                    )}
                  </div>

                  {/* Top Holders List (Collapsible) */}
                  <CollapsibleSection
                    title="Top Holders Breakdown"
                    subtitle="Only verified CoinGecko entity tags are shown — unlabeled wallets are never guessed"
                    defaultOpen={true}
                    badge={
                      <EvidenceBadge
                        compact
                        evidence={report.holders.topHolders.evidence}
                      />
                    }
                  >
                    {report.holders.topHolders.value &&
                    report.holders.topHolders.value.length > 0 ? (
                      <div className="divide-y divide-[#1D242C]">
                        {report.holders.topHolders.value.map((h) => (
                          <div
                            key={`${h.rank}-${h.address}`}
                            className="flex items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="w-5 font-mono text-[11px] text-slate-500">
                                #{h.rank}
                              </span>
                              <span className="font-mono text-slate-200">
                                {shortenAddress(h.address, 5)}
                              </span>
                              <CopyButton value={h.address} />
                              <span className="rounded bg-[#192028] px-1.5 py-0.5 text-[10px] text-slate-400">
                                {h.label || 'Unlabeled'}
                              </span>
                            </div>
                            <span className="font-semibold tabular-nums text-white">
                              {h.percentage !== null
                                ? `${h.percentage.toFixed(2)}%`
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">
                        {report.holders.topHolders.evidence.limitations ||
                          'Top holders list unavailable.'}
                      </div>
                    )}
                  </CollapsibleSection>
                </div>
              )}

              {/* 4. LIQUIDITY & FLOW TAB */}
              {activeTab === 'liquidity' && (
                <div className="space-y-3">
                  {/* Buy / Sell Pressure */}
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        24h Buy / Sell Order Pressure
                      </span>
                      <EvidenceBadge
                        compact
                        evidence={report.liquidityAndFlow.buySellPressure.evidence}
                      />
                    </div>
                    {report.liquidityAndFlow.buySellPressure.value ? (
                      <div className="mt-2.5 space-y-1.5">
                        <div className="flex justify-between text-xs tabular-nums">
                          <span className="text-emerald-400">
                            Buys:{' '}
                            {report.liquidityAndFlow.buySellPressure.value.buys24h.toLocaleString()}{' '}
                            (
                            {
                              report.liquidityAndFlow.buySellPressure.value
                                .buyRatioPct
                            }
                            %)
                          </span>
                          <span className="text-rose-400">
                            Sells:{' '}
                            {report.liquidityAndFlow.buySellPressure.value.sells24h.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-rose-500/40">
                          <div
                            className="bg-emerald-400"
                            style={{
                              width: `${report.liquidityAndFlow.buySellPressure.value.buyRatioPct}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 text-xs text-slate-500">
                        24h pool buy/sell counts unavailable.
                      </div>
                    )}
                  </div>

                  {/* Pool Depth & Volume by Pool */}
                  <CollapsibleSection
                    title="Volume & Depth by DEX Pool"
                    subtitle={`${
                      report.liquidityAndFlow.pools.value?.length || 0
                    } tracked pool(s)`}
                    defaultOpen={true}
                    badge={
                      <EvidenceBadge
                        compact
                        evidence={report.liquidityAndFlow.pools.evidence}
                      />
                    }
                  >
                    {report.liquidityAndFlow.pools.value &&
                    report.liquidityAndFlow.pools.value.length > 0 ? (
                      <div className="space-y-2">
                        {report.liquidityAndFlow.pools.value.map((pool) => (
                          <div
                            key={pool.address}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1C232B] bg-[#0D1116] px-3 py-2 text-xs"
                          >
                            <div>
                              <div className="font-semibold text-white">
                                {pool.name}
                              </div>
                              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                                {pool.dex} · {shortenAddress(pool.address, 4)}
                              </div>
                            </div>
                            <div className="flex items-center gap-4 text-right tabular-nums">
                              <div>
                                <div className="text-[10px] text-slate-500">
                                  Reserve
                                </div>
                                <div className="font-semibold text-slate-200">
                                  {formatCompactUsd(pool.reserveUsd)}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-500">
                                  24h Vol
                                </div>
                                <div className="font-semibold text-slate-200">
                                  {formatCompactUsd(pool.volume24hUsd)}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">
                        No DEX pool breakdown available.
                      </div>
                    )}
                  </CollapsibleSection>

                  {/* Top Traders (Collapsed by default) */}
                  <CollapsibleSection
                    title="Top Traders"
                    subtitle="Realized flow & volume by top addresses (if provided by CoinGecko Pro)"
                    defaultOpen={false}
                    badge={
                      <EvidenceBadge
                        compact
                        evidence={report.liquidityAndFlow.topTraders.evidence}
                      />
                    }
                  >
                    {report.liquidityAndFlow.topTraders.value &&
                    report.liquidityAndFlow.topTraders.value.length > 0 ? (
                      <div className="divide-y divide-[#1D242C]">
                        {report.liquidityAndFlow.topTraders.value.map((tr) => (
                          <div
                            key={tr.address}
                            className="flex items-center justify-between py-2 text-xs tabular-nums"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-slate-200">
                                {shortenAddress(tr.address, 5)}
                              </span>
                              <span className="rounded bg-[#192028] px-1.5 py-0.5 text-[10px] text-slate-400">
                                {tr.label || 'Unlabeled'}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-emerald-400">
                                +{formatCompactUsd(tr.boughtUsd)}
                              </span>{' '}
                              <span className="text-slate-500">/</span>{' '}
                              <span className="text-rose-400">
                                -{formatCompactUsd(tr.soldUsd)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">
                        {report.liquidityAndFlow.topTraders.evidence
                          .limitations || 'Top traders data unavailable.'}
                      </div>
                    )}
                  </CollapsibleSection>
                </div>
              )}

              {/* 5. SECURITY TAB */}
              {activeTab === 'security' && (
                <div className="space-y-3">
                  {/* Risk Summary Banner */}
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <RiskChip
                        tier={report.risk.tier}
                        score={report.risk.score}
                      />
                      <EvidenceBadge evidence={report.risk.evidence} />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-300">
                      {report.risk.summary}
                    </p>
                  </div>

                  {/* On-chain Authority Signals */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Mint Authority
                      </div>
                      <div
                        className={`mt-1 text-xs font-bold ${
                          report.security.mintAuthority
                            ? 'text-rose-400'
                            : report.security.isMintAccount
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {report.security.isMintAccount
                          ? report.security.mintAuthority
                            ? `Active (${shortenAddress(report.security.mintAuthority, 4)})`
                            : 'Renounced'
                          : 'Unavailable'}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Freeze Authority
                      </div>
                      <div
                        className={`mt-1 text-xs font-bold ${
                          report.security.freezeAuthority
                            ? 'text-amber-400'
                            : report.security.isMintAccount
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {report.security.isMintAccount
                          ? report.security.freezeAuthority
                            ? `Active (${shortenAddress(report.security.freezeAuthority, 4)})`
                            : 'Disabled'
                          : 'Unavailable'}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
                      <div className="text-[11px] text-slate-400">
                        Honeypot / Freeze Signal
                      </div>
                      <div className="mt-1 text-xs font-bold text-slate-200">
                        {report.security.honeypotSignal === 'none_detected'
                          ? 'No freeze/honeypot flag'
                          : report.security.honeypotSignal === 'elevated_risk'
                          ? 'Elevated control flag'
                          : 'Unavailable'}
                      </div>
                    </div>
                  </div>

                  {/* Rules-Based Factors Breakdown */}
                  <div className="space-y-2">
                    {report.risk.factors.map((f) => {
                      const statusPill =
                        f.status === 'pass'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : f.status === 'warn'
                          ? 'bg-amber-500/15 text-amber-300'
                          : f.status === 'fail'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-slate-800 text-slate-400';

                      return (
                        <div
                          key={f.id}
                          className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusPill}`}
                              >
                                {f.status}
                              </span>
                              <span className="text-xs font-semibold text-white">
                                {f.label}
                              </span>
                            </div>
                            <EvidenceBadge compact evidence={f.evidence} />
                          </div>
                          <p className="mt-1.5 text-xs text-slate-300">
                            {f.detail}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 6. ACTIVITY TAB */}
              {activeTab === 'activity' && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        Capital Movement Summary
                      </span>
                      <EvidenceBadge
                        compact
                        evidence={report.activity.capitalFlowSummary.evidence}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-300">
                      {report.activity.capitalFlowSummary.value ||
                        report.activity.capitalFlowSummary.evidence.limitations}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        Recent Notable Trades
                      </span>
                      <EvidenceBadge
                        compact
                        evidence={report.activity.recentTrades.evidence}
                      />
                    </div>

                    {mergedTrades.length > 0 ? (
                      <div className="divide-y divide-[#1D242C]">
                        {mergedTrades.map((tr, i) => (
                          <div
                            key={`${tr.txHash || i}-${tr.timestamp}`}
                            className="flex items-center justify-between gap-2 py-2 text-xs tabular-nums"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-10 rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase ${
                                  tr.kind === 'buy'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : tr.kind === 'sell'
                                    ? 'bg-rose-500/15 text-rose-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {tr.kind}
                              </span>
                              <span className="font-semibold text-white">
                                {formatCompactUsd(tr.volumeUsd)}
                              </span>
                              {tr.makerAddress && (
                                <span className="font-mono text-[11px] text-slate-400">
                                  {shortenAddress(tr.makerAddress, 4)}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400">
                              <span>{formatUsdPrice(tr.priceUsd)}</span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {formatRelativeTime(tr.timestamp)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No recent DEX trades returned for this token.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
