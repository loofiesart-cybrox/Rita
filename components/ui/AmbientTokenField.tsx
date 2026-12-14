import React from 'react';

interface TokenGlyphProps {
  symbol: 'SOL' | 'USDC' | 'BONK' | 'JUP';
  className?: string;
}

function TokenGlyph({ symbol, className = 'h-full w-full' }: TokenGlyphProps) {
  if (symbol === 'SOL') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className}>
        <circle
          cx="32"
          cy="32"
          r="29.5"
          fill="#181C1A"
          stroke="#FFFFFF"
          strokeOpacity="0.18"
          strokeWidth="1.5"
        />
        <path
          d="M19 41.2h23.8l3.2-4H22.2l-3.2 4zm0-9.2h23.8l3.2-4H22.2l-3.2 4zm3.2-13.2L19 22.8h23.8l3.2-4H22.2z"
          fill="url(#ambientSolGrad)"
        />
        <defs>
          <linearGradient
            id="ambientSolGrad"
            x1="19"
            y1="42"
            x2="46"
            y2="19"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#9945FF" />
            <stop offset="0.5" stopColor="#2CC9D6" />
            <stop offset="1" stopColor="#14F195" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (symbol === 'USDC') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className}>
        <circle cx="32" cy="32" r="30" fill="#2775CA" />
        <circle
          cx="32"
          cy="32"
          r="21"
          stroke="#FFFFFF"
          strokeOpacity="0.45"
          strokeWidth="2.5"
          strokeDasharray="24 10"
        />
        <path
          d="M33.8 20.5v2.7c3.3.6 5.4 2.5 5.6 5.2h-3.2c-.3-1.6-1.5-2.6-3.7-2.6-2.2 0-3.5 1-3.5 2.4 0 1.3 1 2.1 3.7 2.7l1.8.4c3.9.9 5.5 2.6 5.5 5.4 0 3.1-2.3 5.2-5.9 5.7v2.9h-2.9v-2.9c-3.7-.5-6-2.7-6.3-5.8h3.3c.3 1.9 1.8 3.1 4.2 3.1 2.5 0 4-1.1 4-2.6 0-1.4-1-2.2-3.7-2.8l-1.9-.5c-3.5-.8-5.3-2.5-5.3-5.2 0-2.8 2.2-4.9 5.6-5.4v-2.7h2.7z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (symbol === 'BONK') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className}>
        <circle cx="32" cy="32" r="30" fill="#F59E0B" />
        <circle cx="32" cy="32" r="23" fill="#FEF3C7" fillOpacity="0.22" />
        <path
          d="M22 40c0-8.5 4.2-15.5 10-15.5S42 31.5 42 40c0 2.5-2 4.5-4.5 4.5h-11C24 44.5 22 42.5 22 40z"
          fill="#FFFFFF"
        />
        <path
          d="M22 25l3.5-6.5L30 23M42 25l-3.5-6.5L34 23"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="28" cy="33" r="2" fill="#B45309" />
        <circle cx="36" cy="33" r="2" fill="#B45309" />
        <ellipse cx="32" cy="37.5" rx="2.8" ry="2" fill="#B45309" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64" fill="none" className={className}>
      <circle cx="32" cy="32" r="30" fill="url(#ambientJupGrad)" />
      <circle
        cx="32"
        cy="32"
        r="19"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="3"
      />
      <path
        d="M17 34c8.5 3.5 21.5 1 30-5.5"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <defs>
        <linearGradient
          id="ambientJupGrad"
          x1="10"
          y1="10"
          x2="54"
          y2="54"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#34D399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/**
 * Intentional asymmetrical blurred Solana ecosystem token field
 * rendered softly behind hero & sign-in surfaces without blocking clicks or causing overflow.
 */
export function AmbientTokenField({
  variant = 'hero',
}: {
  variant?: 'hero' | 'auth';
}) {
  const tokens =
    variant === 'hero'
      ? [
          {
            symbol: 'SOL' as const,
            pos: 'left-[3%] top-[10%]',
            size: 'h-12 w-12 sm:h-16 sm:w-16',
            blur: 'blur-[4px]',
            opacity: 'opacity-[0.26]',
            anim: 'animate-ambient-drift-a',
          },
          {
            symbol: 'USDC' as const,
            pos: 'left-[14%] bottom-[14%]',
            size: 'h-14 w-14 sm:h-[72px] sm:w-[72px]',
            blur: 'blur-[6px]',
            opacity: 'opacity-[0.22]',
            anim: 'animate-ambient-drift-b',
          },
          {
            symbol: 'BONK' as const,
            pos: 'left-[48%] top-[7%]',
            size: 'h-11 w-11 sm:h-14 sm:w-14',
            blur: 'blur-[5px]',
            opacity: 'opacity-[0.24]',
            anim: 'animate-ambient-drift-c',
          },
          {
            symbol: 'JUP' as const,
            pos: 'right-[6%] top-[24%]',
            size: 'h-16 w-16 sm:h-20 sm:w-20',
            blur: 'blur-[2.5px]',
            opacity: 'opacity-[0.34]',
            anim: 'animate-ambient-drift-b',
          },
          {
            symbol: 'SOL' as const,
            pos: 'right-[18%] bottom-[8%]',
            size: 'h-12 w-12 sm:h-16 sm:w-16',
            blur: 'blur-[7px]',
            opacity: 'opacity-[0.20]',
            anim: 'animate-ambient-drift-a',
          },
        ]
      : [
          {
            symbol: 'SOL' as const,
            pos: 'left-[6%] top-[12%]',
            size: 'h-14 w-14 sm:h-18 sm:w-18',
            blur: 'blur-[4px]',
            opacity: 'opacity-[0.28]',
            anim: 'animate-ambient-drift-a',
          },
          {
            symbol: 'BONK' as const,
            pos: 'left-[18%] bottom-[14%]',
            size: 'h-12 w-12 sm:h-14 sm:w-14',
            blur: 'blur-[6px]',
            opacity: 'opacity-[0.22]',
            anim: 'animate-ambient-drift-c',
          },
          {
            symbol: 'JUP' as const,
            pos: 'right-[10%] top-[18%]',
            size: 'h-14 w-14 sm:h-20 sm:w-20',
            blur: 'blur-[3px]',
            opacity: 'opacity-[0.30]',
            anim: 'animate-ambient-drift-b',
          },
          {
            symbol: 'USDC' as const,
            pos: 'right-[16%] bottom-[12%]',
            size: 'h-12 w-12 sm:h-16 sm:w-16',
            blur: 'blur-[5px]',
            opacity: 'opacity-[0.24]',
            anim: 'animate-ambient-drift-a',
          },
        ];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {tokens.map((t, idx) => (
        <div
          key={`${t.symbol}-${idx}`}
          className={`absolute ${t.pos} ${t.size} ${t.blur} ${t.opacity} ${t.anim}`}
        >
          <TokenGlyph symbol={t.symbol} />
        </div>
      ))}
    </div>
  );
}
