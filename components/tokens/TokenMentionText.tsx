'use client';

import React from 'react';
import { formatPctChange, shortenAddress } from '@/lib/format';
import { parseMessageSegments } from '@/lib/tokens/mentions';

export interface InlineTokenPriceBadge {
  change24h?: number | null;
  priceUsd?: number | null;
}

interface TokenMentionTextProps {
  text: string;
  onSelectSymbol: (symbol: string) => void;
  onSelectMint: (mint: string) => void;
  tokenBadges?: Record<string, InlineTokenPriceBadge>;
  isOwnMessage?: boolean;
}

export function TokenMentionText({
  text,
  onSelectSymbol,
  onSelectMint,
  tokenBadges,
  isOwnMessage = false,
}: TokenMentionTextProps) {
  const segments = parseMessageSegments(text);

  return (
    <span className="whitespace-pre-wrap break-words">
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }

        if (seg.type === 'cashtag') {
          const badge = tokenBadges?.[seg.symbol.toUpperCase()];
          const hasPct =
            badge?.change24h !== null && badge?.change24h !== undefined;
          const pos = (badge?.change24h ?? 0) >= 0;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectSymbol(seg.symbol)}
              className={`mx-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold transition-colors duration-150 ${
                isOwnMessage
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-accent-soft text-accent hover:bg-accent/20'
              }`}
            >
              <span>{seg.raw}</span>
              {hasPct && (
                <span
                  className={`text-[10px] font-medium tabular-nums ${
                    isOwnMessage
                      ? 'text-white/90'
                      : pos
                      ? 'text-accent'
                      : 'text-danger'
                  }`}
                >
                  {formatPctChange(badge!.change24h)}
                </span>
              )}
            </button>
          );
        }

        if (seg.type === 'mint') {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectMint(seg.address)}
              className={`mx-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-medium transition-colors duration-150 ${
                isOwnMessage
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-bg-muted text-text-primary hover:bg-border-hairline'
              }`}
              title={seg.address}
            >
              {shortenAddress(seg.address, 5)}
            </button>
          );
        }

        return (
          <span
            key={idx}
            className={`font-semibold ${
              seg.isRita
                ? isOwnMessage
                  ? 'text-white underline decoration-white/60 underline-offset-2'
                  : 'text-accent'
                : ''
            }`}
          >
            @{seg.username}
          </span>
        );
      })}
    </span>
  );
}
