'use client';

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { isValidSolanaAddress } from '@/lib/validation';

interface CoinGeckoLinkProps {
  coinId?: string | null;
  mintAddress?: string | null;
  label?: string;
  compact?: boolean;
  className?: string;
}

const VALID_COINGECKO_ID = /^[a-z0-9][a-z0-9-]{0,98}[a-z0-9]$/i;

/**
 * Tiny clickable CoinGecko asset deep-link badge.
 * Links to CoinGecko when `coinId` is present, or falls back to the
 * GeckoTerminal Solana token page when a valid `mintAddress` is provided.
 */
export function CoinGeckoLink({
  coinId,
  mintAddress,
  label,
  compact = false,
  className = '',
}: CoinGeckoLinkProps) {
  const cleanId = typeof coinId === 'string' ? coinId.trim() : '';
  const hasValidCoinId = Boolean(cleanId && VALID_COINGECKO_ID.test(cleanId));
  const cleanMint = typeof mintAddress === 'string' ? mintAddress.trim() : '';
  const hasValidMint = Boolean(cleanMint && isValidSolanaAddress(cleanMint));

  if (!hasValidCoinId && !hasValidMint) {
    return null;
  }

  const href = hasValidCoinId
    ? `https://www.coingecko.com/en/coins/${encodeURIComponent(cleanId)}`
    : `https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(cleanMint)}`;

  const sourceName = hasValidCoinId ? 'CoinGecko' : 'GeckoTerminal';
  const text = label ? `${label} · ${sourceName}` : sourceName;
  const targetLabel = label || (hasValidCoinId ? cleanId : cleanMint);

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={`View ${targetLabel} on ${sourceName}`}
      aria-label={`View ${targetLabel} on ${sourceName}`}
      className={`inline-flex items-center gap-1 rounded-full border border-border-hairline bg-bg-surface/90 text-[10px] font-medium text-text-muted transition-colors hover:border-[#8DC63F] hover:text-text-primary ${
        compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="h-3 w-3 shrink-0"
      >
        <circle cx="12" cy="12" r="10" fill="#8DC63F" />
        <circle cx="13.5" cy="9.5" r="2.2" fill="#FFFFFF" />
        <circle cx="14" cy="9.5" r="1" fill="#111827" />
        <path
          d="M6.5 14.5c1.8 2.2 5.4 3 8.8 1.8"
          stroke="#1F8A5B"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
      {!compact && <span>{text}</span>}
      <ArrowUpRight className="h-2.5 w-2.5 shrink-0 opacity-75" />
    </a>
  );
}
