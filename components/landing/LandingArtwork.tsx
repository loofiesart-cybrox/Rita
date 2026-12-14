import React from 'react';

export type LandingTokenSymbol = 'SOL' | 'BONK' | 'JUP' | 'USDC';

export interface LandingTokenSample {
  symbol: LandingTokenSymbol;
  name: string;
  priceFormatted: string;
  change24h: number;
  marketCapFormatted: string;
  coingeckoUrl: string;
  analysisNote: string;
  points: number[];
}

export const DEMO_TOKENS: Record<LandingTokenSymbol, LandingTokenSample> = {
  SOL: {
    symbol: 'SOL',
    name: 'Solana',
    priceFormatted: '$184.20',
    change24h: 6.4,
    marketCapFormatted: '$88.4B',
    coingeckoUrl: 'https://www.coingecko.com/en/coins/solana',
    analysisNote:
      'SOL is trading at $184.20 with steady spot buying pressure across Solana DEXs.',
    points: [168, 171, 169, 174, 173, 177, 176, 180, 179, 182, 181, 184.2],
  },
  BONK: {
    symbol: 'BONK',
    name: 'Bonk',
    priceFormatted: '$0.000031',
    change24h: 11.2,
    marketCapFormatted: '$2.3B',
    coingeckoUrl: 'https://www.coingecko.com/en/coins/bonk',
    analysisNote:
      'BONK is gaining +11.2% over 24h alongside strong Solana community trading activity.',
    points: [24, 25, 24.5, 26, 25.8, 27.5, 27, 28.4, 29, 29.5, 30.2, 31],
  },
  JUP: {
    symbol: 'JUP',
    name: 'Jupiter',
    priceFormatted: '$1.14',
    change24h: -2.8,
    marketCapFormatted: '$1.5B',
    coingeckoUrl: 'https://www.coingecko.com/en/coins/jupiter-exchange-solana',
    analysisNote:
      'JUP is pulling back -2.8% on the day while holding near weekly swap-volume support.',
    points: [1.21, 1.2, 1.19, 1.2, 1.18, 1.17, 1.18, 1.16, 1.15, 1.16, 1.15, 1.14],
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin',
    priceFormatted: '$1.00',
    change24h: 0.01,
    marketCapFormatted: '$56.2B',
    coingeckoUrl: 'https://www.coingecko.com/en/coins/usd-coin',
    analysisNote:
      'USDC holds tight at $1.00 peg on Solana with instant settlement for chat transfers.',
    points: [
      0.9997, 0.9999, 1.0, 0.9998, 1.0001, 1.0, 0.9999, 1.0, 1.0001, 1.0,
      1.0001, 1.0001,
    ],
  },
};

export function RitaLogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="40" height="40" rx="12" fill="url(#ritaLogoGradient)" />
      <path
        d="M11.5 14.5C11.5 12.2909 13.2909 10.5 15.5 10.5H25.5C27.7091 10.5 29.5 12.2909 29.5 14.5V22C29.5 24.2091 27.7091 26 25.5 26H18L13 29.5V26C12.1716 26 11.5 25.3284 11.5 24.5V14.5Z"
        fill="#FFFFFF"
        fillOpacity="0.96"
      />
      <circle cx="17" cy="18.25" r="1.4" fill="#1F8A5B" />
      <circle cx="20.75" cy="18.25" r="1.4" fill="#1F8A5B" />
      <circle cx="24.5" cy="18.25" r="1.4" fill="#1F8A5B" />
      <defs>
        <linearGradient
          id="ritaLogoGradient"
          x1="4"
          y1="4"
          x2="36"
          y2="36"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#22C55E" />
          <stop offset="1" stopColor="#1F8A5B" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function SolanaTokenBadge({
  symbol,
  size = 'md',
}: {
  symbol: LandingTokenSymbol;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'sm' ? 'h-5 w-5 text-[9px]' : 'h-7 w-7 text-[10px]';

  if (symbol === 'SOL') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#181C1A] text-white ring-1 ring-white/15 ${dim}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none">
          <path
            d="M5 13.4h8.6l1.4-1.6H6.4L5 13.4zm0-3.4h8.6L15 8.4H6.4L5 10zm1.4-5L5 6.6h8.6L15 5H6.4z"
            fill="url(#solBadgeGrad)"
          />
          <defs>
            <linearGradient
              id="solBadgeGrad"
              x1="5"
              y1="14"
              x2="15"
              y2="5"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#9945FF" />
              <stop offset="1" stopColor="#14F195" />
            </linearGradient>
          </defs>
        </svg>
      </span>
    );
  }

  if (symbol === 'BONK') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-amber-100 font-bold text-amber-800 ring-1 ring-amber-200 ${dim}`}
        aria-hidden="true"
      >
        B
      </span>
    );
  }

  if (symbol === 'JUP') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800 ring-1 ring-emerald-200 ${dim}`}
        aria-hidden="true"
      >
        J
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#2775CA] font-bold text-white ${dim}`}
      aria-hidden="true"
    >
      $
    </span>
  );
}

const AVATAR_TONES: Record<
  string,
  { bg: string; fg: string; initials: string }
> = {
  Alex: {
    bg: 'bg-emerald-500/15',
    fg: 'text-[#1F8A5B] dark:text-[#6EE7B7]',
    initials: 'AX',
  },
  Maya: {
    bg: 'bg-blue-500/15',
    fg: 'text-blue-700 dark:text-blue-300',
    initials: 'MY',
  },
  Jordan: {
    bg: 'bg-amber-500/15',
    fg: 'text-amber-700 dark:text-amber-300',
    initials: 'JD',
  },
  'Crypto Crew': {
    bg: 'bg-emerald-500/15',
    fg: 'text-[#15803D] dark:text-[#6EE7B7]',
    initials: 'CC',
  },
  'Web3 Builders': {
    bg: 'bg-bg-muted',
    fg: 'text-text-primary',
    initials: 'WB',
  },
};

export function PersonAvatar({
  name,
  size = 'md',
  className = '',
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const tone = AVATAR_TONES[name] ?? {
    bg: 'bg-bg-muted',
    fg: 'text-text-primary',
    initials: name.slice(0, 2).toUpperCase(),
  };

  const sizeClass =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-7 w-7 text-[11px]'
        : 'h-8 w-8 text-xs';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${tone.bg} ${tone.fg} ${sizeClass} ${className}`}
      aria-hidden="true"
    >
      {tone.initials}
    </span>
  );
}

/**
 * Clean SVG sparkline whose stroke/fill color and plotted slope
 * always stay aligned with changePercent (>= 0 green, < 0 red).
 */
export function SparklineChart({
  points,
  changePercent,
  height = 44,
  idSuffix = 'spark',
}: {
  points: number[];
  changePercent: number;
  height?: number;
  idSuffix?: string;
}) {
  const width = 200;
  const padX = 4;
  const padY = 5;
  const isPositive = changePercent >= 0;
  const strokeColor = isPositive ? '#16A34A' : '#DC2626';

  const safePoints = points.length >= 2 ? points : [1, 1];
  const min = Math.min(...safePoints);
  const max = Math.max(...safePoints);
  const span = max - min || 1;

  const coords = safePoints.map((val, idx) => {
    const x =
      padX + (idx / Math.max(1, safePoints.length - 1)) * (width - padX * 2);
    const y =
      height -
      padY -
      ((val - min) / span) * Math.max(8, height - padY * 2);
    return { x, y };
  });

  const linePath = coords
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height} L${coords[0].x.toFixed(1)},${height} Z`;
  const gradId = `spark-grad-${idSuffix}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CoinGeckoIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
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
  );
}
