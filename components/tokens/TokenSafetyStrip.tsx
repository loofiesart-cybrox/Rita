'use client';

import React from 'react';
import type { LaunchpadDetails } from '@/types';

interface TokenSafetyStripProps {
  gtVerified?: boolean | null;
  top10HoldersPct?: number | null;
  launchpadDetails?: LaunchpadDetails | null;
  isBondingCurve?: boolean;
  className?: string;
}

export function isUngraduatedLaunchpad(
  launchpadDetails?: LaunchpadDetails | null,
  isBondingCurve?: boolean
): boolean {
  if (isBondingCurve) return true;
  if (!launchpadDetails) return false;
  if (launchpadDetails.completed === false) return true;
  return (
    launchpadDetails.completed !== true &&
    typeof launchpadDetails.graduationPercentage === 'number' &&
    launchpadDetails.graduationPercentage < 100
  );
}

/**
 * Calm, compact "Safe or Sketchy?" metadata strip rendered on token cards
 * right above the Buy action row.
 */
export function TokenSafetyStrip({
  gtVerified,
  top10HoldersPct,
  launchpadDetails,
  isBondingCurve,
  className = '',
}: TokenSafetyStripProps) {
  const showBondingCurve = isUngraduatedLaunchpad(
    launchpadDetails,
    isBondingCurve
  );
  const hasTop10 =
    typeof top10HoldersPct === 'number' && Number.isFinite(top10HoldersPct);
  const highTop10 = hasTop10 && top10HoldersPct > 40;
  const formattedTop10 = hasTop10
    ? `${Number(top10HoldersPct.toFixed(1))}%`
    : null;

  const dotColorClass =
    gtVerified === true
      ? 'bg-accent'
      : gtVerified === false
      ? 'bg-warning/80'
      : 'bg-text-muted/60';

  const gradPct = launchpadDetails?.graduationPercentage;
  const bondingTitle =
    typeof gradPct === 'number' && Number.isFinite(gradPct)
      ? `Ungraduated launchpad token (${Math.round(gradPct)}% bonded)`
      : 'Ungraduated launchpad token';

  return (
    <div
      className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border border-border-hairline/80 bg-bg-surface/70 px-2.5 py-1.5 text-[11px] text-text-muted tabular-nums ${className}`}
    >
      <span className="inline-flex items-center gap-1.5 font-medium text-text-primary/85">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColorClass}`}
          aria-hidden="true"
        />
        <span>{gtVerified === true ? 'GT Verified' : 'Unverified'}</span>
      </span>

      {formattedTop10 !== null && (
        <span
          className={
            highTop10
              ? 'rounded-md bg-warning-soft px-1.5 py-0.5 font-medium text-warning'
              : 'text-text-muted'
          }
        >
          Top 10 hold {formattedTop10}
        </span>
      )}

      {showBondingCurve && (
        <span
          title={bondingTitle}
          className="rounded-md border border-border-hairline bg-bg-muted px-1.5 py-0.5 text-[10px] font-medium text-text-muted"
        >
          Bonding curve
        </span>
      )}
    </div>
  );
}
