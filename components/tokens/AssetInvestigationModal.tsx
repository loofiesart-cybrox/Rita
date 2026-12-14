'use client';

import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Building2,
  FileCheck2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  formatCompactUsd,
  formatPctChange,
  formatUsdPrice,
} from '@/lib/format';
import { TokenLogo } from '@/components/shared/TokenLogo';
import { CoinGeckoLink } from '@/components/ui/CoinGeckoLink';
import type { DiscoverAssetCard } from '@/types';

interface AssetInvestigationModalProps {
  asset: DiscoverAssetCard | null;
  onClose: () => void;
}

export function AssetInvestigationModal({
  asset,
  onClose,
}: AssetInvestigationModalProps) {
  useEffect(() => {
    if (!asset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asset, onClose]);

  if (!asset) return null;

  const positive = (asset.change24h ?? 0) >= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${asset.name} Investigation Report`}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#232B35] bg-[#0B0E11] text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b border-[#1F262E] bg-[#0F1318] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <TokenLogo
                logoUrl={asset.logoUrl}
                symbol={asset.symbol}
                size="md"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-white">
                    {asset.name}
                  </h2>
                  <span className="rounded bg-[#1B222B] px-1.5 py-0.5 text-xs font-semibold text-emerald-300">
                    {asset.symbol}
                  </span>
                  <span className="rounded border border-[#26303C] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {asset.assetClass}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <CoinGeckoLink coinId={asset.coingeckoId} />
                  <span>·</span>
                  <span>
                    {asset.vetting.evidence.classification === 'verified_fact'
                      ? 'Verified fact'
                      : 'Limited data'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="text-right tabular-nums">
                <div className="text-base font-bold text-white">
                  {formatUsdPrice(asset.priceUsd)}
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
                  {formatPctChange(asset.change24h)}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="ml-1 rounded-xl border border-[#242C35] bg-[#141920] p-2 text-slate-400 hover:text-white"
                aria-label="Close investigation modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-3 p-5 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
              <div className="text-[11px] text-slate-400">Market Cap</div>
              <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                {formatCompactUsd(asset.marketCapUsd)}
              </div>
            </div>
            <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3">
              <div className="text-[11px] text-slate-400">24h Volume</div>
              <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                {formatCompactUsd(asset.volume24hUsd)}
              </div>
            </div>
          </div>

          {asset.vetting.issuer && (
            <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Building2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Issuer & Structure</span>
              </div>
              <div className="mt-1 text-slate-300">{asset.vetting.issuer}</div>
              {asset.vetting.venueOrStructure && (
                <div className="mt-1 text-slate-400">
                  {asset.vetting.venueOrStructure}
                </div>
              )}
            </div>
          )}

          {asset.vetting.backingNote && (
            <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <FileCheck2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Backing & Legal Claim</span>
              </div>
              <p className="mt-1 leading-relaxed text-slate-300">
                {asset.vetting.backingNote}
              </p>
            </div>
          )}

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
            <div className="flex items-center gap-1.5 font-semibold text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Data Limitations</span>
            </div>
            <p className="mt-1 leading-relaxed text-amber-100/80">
              {asset.vetting.dataLimitation ||
                'Solana on-chain autopsy (holders, DEX pool depth, SPL authorities) is unavailable for non-Solana assets.'}
            </p>
          </div>

          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Source: {asset.vetting.evidence.source}
            </span>
            <span>
              Retrieved{' '}
              {new Date(asset.vetting.evidence.retrievedAt).toLocaleTimeString()}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
