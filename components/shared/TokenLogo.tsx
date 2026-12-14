'use client';

import React, { useState } from 'react';
import { EyeOff } from 'lucide-react';
import { sanitizeImageUrl } from '@/lib/security/sanitize';

interface TokenLogoProps {
  logoUrl?: string | null;
  symbol: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isNsfw?: boolean | null;
}

const SIZE_MAP = {
  xs: 'h-4 w-4 text-[9px]',
  sm: 'h-6 w-6 text-[10px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
};

const ICON_SIZE_MAP = {
  xs: 'h-2.5 w-2.5',
  sm: 'h-3 w-3',
  md: 'h-4 w-4',
  lg: 'h-5 w-5',
};

export function TokenLogo({
  logoUrl,
  symbol,
  size = 'md',
  isNsfw = false,
}: TokenLogoProps) {
  const [errored, setErrored] = useState(false);
  const label = (symbol || '?').slice(0, 3).toUpperCase();
  const safeLogoUrl = isNsfw ? null : sanitizeImageUrl(logoUrl);

  if (isNsfw) {
    return (
      <div
        title="Token image hidden (unvetted NSFW)"
        aria-label={`${symbol} image hidden`}
        className={`inline-flex shrink-0 items-center justify-center rounded-full border border-border-hairline bg-bg-muted text-text-muted ${SIZE_MAP[size]}`}
      >
        <EyeOff className={ICON_SIZE_MAP[size]} />
      </div>
    );
  }

  if (!safeLogoUrl || errored) {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center rounded-full border border-border-hairline bg-bg-muted font-semibold text-text-primary ${SIZE_MAP[size]}`}
      >
        {label}
      </div>
    );
  }

  return (
    <img
      src={safeLogoUrl}
      alt={symbol}
      onError={() => setErrored(true)}
      className={`shrink-0 rounded-full border border-border-hairline bg-bg-surface object-cover ${SIZE_MAP[size]}`}
    />
  );
}
