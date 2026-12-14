'use client';

import React, { useState } from 'react';
import { sanitizeImageUrl } from '@/lib/security/sanitize';

export interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isBot?: boolean;
  allowBlobPreview?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-20 w-20 text-xl',
};

function resolveSafeAvatarSrc(
  avatarUrl: string | null | undefined,
  allowBlobPreview: boolean
): string | null {
  if (!avatarUrl) return null;
  if (allowBlobPreview && avatarUrl.startsWith('blob:')) {
    return avatarUrl;
  }
  return sanitizeImageUrl(avatarUrl);
}

export function UserAvatar({
  name,
  avatarUrl,
  color = '#1F8A5B',
  size = 'md',
  isBot = false,
  allowBlobPreview = false,
  className = '',
}: UserAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const safeSrc = isBot
    ? null
    : resolveSafeAvatarSrc(avatarUrl, allowBlobPreview);
  const showImage = Boolean(safeSrc && failedSrc !== safeSrc);

  const clean = (name || '?').replace(/^@/, '').trim();
  const initials = isBot
    ? 'R'
    : clean
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase() || '?';

  if (showImage && safeSrc) {
    return (
      <img
        src={safeSrc}
        alt={name || 'User avatar'}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(safeSrc)}
        className={`shrink-0 rounded-full border border-border-hairline bg-bg-muted object-cover ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none ${SIZE_CLASSES[size]} ${className}`}
      style={{ backgroundColor: isBot ? '#1F8A5B' : color || '#1F8A5B' }}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}
